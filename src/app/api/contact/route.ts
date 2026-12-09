import { NextRequest, NextResponse } from 'next/server';

import { getAdminDb } from '@/lib/server/firebase-admin';
import { sendTransactionalEmail } from '@/lib/server/mailer';
import { siteConfig } from '@/lib/site';
import { isActiveSellerReferral, isSellerReferralToken } from '@/lib/seller-referral';

export const runtime = 'nodejs';

type ContactRequestBody = {
  nome?: string;
  cognome?: string;
  telefono?: string;
  email?: string;
  messaggio?: string;
  privacyAccepted?: boolean;
  vehicleId?: string;
  requestType?: 'information' | 'whatsapp_video_call' | 'seller_whatsapp';
  sellerReferral?: string;
};

function clean(value?: string) {
  return value?.trim() || '';
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function getWhatsAppNumber(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const phone = value.trim();
  if (!/^\+?[\d\s().-]+$/.test(phone)) return null;
  const digits = phone.replace(/\D/g, '');
  const international = phone.startsWith('+') || digits.startsWith('00') || /^39[03]\d{5,11}$/.test(digits);
  const number = phone.startsWith('+') || (international && !digits.startsWith('00'))
    ? digits
    : digits.startsWith('00') ? digits.slice(2) : `39${digits}`;
  if (!international && !/^[03]\d{5,11}$/.test(digits)) return null;
  return /^[1-9]\d{7,14}$/.test(number) ? number : null;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as ContactRequestBody;
    const nome = clean(body.nome);
    const cognome = clean(body.cognome);
    const telefono = clean(body.telefono);
    const email = clean(body.email).toLowerCase();
    const messaggio = clean(body.messaggio);
    const vehicleId = clean(body.vehicleId);
    const requestType = body.requestType || 'information';
    const sellerReferral = body.sellerReferral;

    if (!body.privacyAccepted || nome.length < 2 || cognome.length < 2 || telefono.length < 6 || !isValidEmail(email) || messaggio.length < 20
      || !['information', 'whatsapp_video_call', 'seller_whatsapp'].includes(requestType)
      || (sellerReferral !== undefined && !isSellerReferralToken(sellerReferral))
      || (requestType === 'seller_whatsapp' && (!vehicleId || !sellerReferral))
      || (requestType === 'whatsapp_video_call' && sellerReferral !== undefined)
      || (vehicleId && (nome.length > 80 || cognome.length > 80 || telefono.length > 40 || email.length > 254 || messaggio.length > 3000
        || vehicleId.length > 128 || vehicleId.includes('/') || vehicleId === '.' || vehicleId === '..'))) {
      return NextResponse.json({ error: 'INVALID_PAYLOAD' }, { status: 400 });
    }

    const db = getAdminDb();
    let vehicleDetails: { name: string; url: string } | null = null;
    if (vehicleId) {
      const vehicleSnapshot = await db.collection('vehicles').doc(vehicleId).get();
      const vehicle = vehicleSnapshot.data();
      if (!vehicleSnapshot.exists || vehicle?.adminOnly !== false || !['In vendita', 'In arrivo'].includes(vehicle.stato)) {
        return NextResponse.json({ error: 'VEHICLE_UNAVAILABLE' }, { status: 409 });
      }
      vehicleDetails = {
        name: [vehicle.marca, vehicle.modello, vehicle.versione].filter(Boolean).join(' '),
        url: `${siteConfig.domain}/auto/${encodeURIComponent(vehicle.slug || vehicleId)}`,
      };
    }
    let seller: { id: string; email: string; name: string; whatsappNumber: string | null } | null = null;
    if (vehicleDetails && requestType !== 'whatsapp_video_call' && sellerReferral) {
      const referral = await db.collection('sellerReferralLinks').doc(sellerReferral).get();
      if (referral.exists && !isActiveSellerReferral(referral.data()?.expiresAt)) {
        return NextResponse.json({ error: 'REFERRAL_EXPIRED' }, { status: 409 });
      }
      const sellerId = referral.data()?.sellerId;
      if (typeof sellerId === 'string' && sellerId.length <= 128 && !sellerId.includes('/') && sellerId !== '.' && sellerId !== '..') {
        const sellerSnapshot = await db.collection('seller').doc(sellerId).get();
        const data = sellerSnapshot.data();
        const sellerEmail = typeof data?.email === 'string' ? data.email.trim() : '';
        if (sellerSnapshot.exists && data?.status !== 'disabled' && data?.status !== 'pending' && isValidEmail(sellerEmail)) {
          seller = {
            id: sellerId,
            email: sellerEmail,
            name: [data?.nome, data?.name].find(value => typeof value === 'string' && value.trim())?.trim() || 'Seller',
            whatsappNumber: getWhatsAppNumber(data?.phone),
          };
        }
      }
      if (!seller) console.warn('Riferimento seller non disponibile per la richiesta veicolo.');
    }
    if (vehicleDetails && requestType !== 'whatsapp_video_call' && sellerReferral && !seller) {
      return NextResponse.json({ error: 'REFERRAL_UNAVAILABLE' }, { status: 409 });
    }
    if (requestType === 'seller_whatsapp' && !seller?.whatsappNumber) {
      return NextResponse.json({ error: 'SELLER_WHATSAPP_UNAVAILABLE' }, { status: 422 });
    }
    const createdAt = new Date().toISOString();
    const contactRef = db.collection('contacts').doc();

    await contactRef.set({
      id: contactRef.id,
      nome,
      cognome,
      telefono,
      email,
      messaggio,
      requestType,
      ...(vehicleDetails ? { vehicleId, vehicleName: vehicleDetails.name, vehicleUrl: vehicleDetails.url } : {}),
      ...(seller ? { sellerId: seller.id, sellerName: seller.name, sellerEmail: seller.email } : {}),
      privacyAccepted: true,
      source: vehicleDetails ? 'public-vehicle-contact-form' : 'public-contact-form',
      status: 'new',
      createdAt,
      updatedAt: createdAt,
      userAgent: request.headers.get('user-agent') || null,
    });

    const subject = vehicleDetails
      ? `${requestType === 'whatsapp_video_call' ? 'Richiesta videochiamata WhatsApp' : 'Richiesta informazioni veicolo'} - ${vehicleDetails.name}`
      : `Nuova richiesta contatto da ${nome} ${cognome}`;
    const text = [
      ...(requestType === 'whatsapp_video_call' ? ['Tipo richiesta: videochiamata WhatsApp'] : []),
      ...(requestType === 'seller_whatsapp' ? ['Tipo richiesta: contatto WhatsApp con il seller'] : []),
      `Nome: ${nome} ${cognome}`,
      `Telefono: ${telefono}`,
      `Email: ${email}`,
      ...(vehicleDetails ? [`Veicolo: ${vehicleDetails.name}`, `Scheda: ${vehicleDetails.url}`] : []),
      ...(seller ? [`Seller di riferimento: ${seller.name}`, `Email seller: ${seller.email}`] : []),
      '',
      messaggio,
      '',
      `Titolare: ${siteConfig.companyName}`,
    ].join('\n');

    const html = `
      <div style="font-family:Arial,sans-serif;background:#f4f7fb;padding:24px;color:#0f172a;">
        <div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #dbe3ef;border-radius:24px;overflow:hidden;">
          <div style="padding:28px 32px;background:linear-gradient(135deg,#0f172a 0%,#1d4ed8 100%);color:#ffffff;">
            <div style="font-size:12px;letter-spacing:0.18em;text-transform:uppercase;opacity:.78;">AutoTrade HUB</div>
            <h1 style="margin:10px 0 0;font-size:30px;line-height:1.15;">${requestType === 'whatsapp_video_call' ? 'Richiesta videochiamata WhatsApp' : 'Nuova richiesta contatto'}</h1>
          </div>
          <div style="padding:28px 32px;">
            <p style="margin:0 0 18px;font-size:16px;line-height:1.7;">${escapeHtml(nome)} ${escapeHtml(cognome)} ha compilato il form ${vehicleDetails ? 'informazioni veicolo' : 'contatti'} del sito.${requestType === 'seller_whatsapp' ? ' Ha richiesto un contatto WhatsApp con il seller.' : ''}</p>
            <table role="presentation" style="width:100%;border-collapse:collapse;">
              <tr><td style="padding:10px 0;color:#64748b;width:120px;">Telefono</td><td style="padding:10px 0;font-weight:600;">${escapeHtml(telefono)}</td></tr>
              <tr><td style="padding:10px 0;color:#64748b;width:120px;">Email</td><td style="padding:10px 0;font-weight:600;">${escapeHtml(email)}</td></tr>
              ${vehicleDetails ? `<tr><td style="padding:10px 0;color:#64748b;width:120px;">Veicolo</td><td style="padding:10px 0;font-weight:600;"><a href="${escapeHtml(vehicleDetails.url)}">${escapeHtml(vehicleDetails.name)}</a></td></tr>` : ''}
              ${seller ? `<tr><td style="padding:10px 0;color:#64748b;width:120px;">Seller</td><td style="padding:10px 0;font-weight:600;">${escapeHtml(seller.name)}</td></tr>` : ''}
              ${seller ? `<tr><td style="padding:10px 0;color:#64748b;width:120px;">Email seller</td><td style="padding:10px 0;font-weight:600;">${escapeHtml(seller.email)}</td></tr>` : ''}
            </table>
            <div style="margin-top:22px;padding:18px;border-radius:18px;background:#f8fafc;border:1px solid #e2e8f0;">
              <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;margin-bottom:8px;">Messaggio</div>
              <div style="white-space:pre-line;line-height:1.7;">${escapeHtml(messaggio)}</div>
            </div>
          </div>
        </div>
      </div>
    `;

    let emailSent = false;

    try {
      const email = {
        from: process.env.SMTP_FROM || `AutoTrade HUB <${siteConfig.email}>`,
        subject,
        text,
        html,
      };
      const deliveries = await Promise.allSettled([
        sendTransactionalEmail({
          ...email,
          to: seller ? 'hubcatalogo.notifiche@gmail.com' : vehicleDetails ? 'francis.sassone@hubmobility.it' : siteConfig.email,
          ...(vehicleDetails && !seller ? { cc: 'hubcatalogo.notifiche@gmail.com' } : {}),
        }),
        ...(seller && requestType === 'information' ? [sendTransactionalEmail({ ...email, to: seller.email })] : []),
      ]);
      const failed = deliveries.filter(result => result.status === 'rejected');
      if (failed.length) {
        failed.forEach(result => console.warn('Invio email contatto fallito:', result.reason));
        throw new Error('EMAIL_SEND_FAILED');
      }
      emailSent = true;
    } catch (error) {
      console.warn('Invio email contatto non disponibile:', error);
      if (vehicleDetails) {
        return NextResponse.json({ error: 'EMAIL_SEND_FAILED' }, { status: 502 });
      }
    }

    const whatsappUrl = requestType === 'seller_whatsapp' && seller?.whatsappNumber && vehicleDetails
      ? `https://wa.me/${seller.whatsappNumber}?text=${encodeURIComponent(`Buongiorno, vorrei informazioni sul veicolo ${vehicleDetails.name}.\n${vehicleDetails.url}`)}`
      : undefined;
    return NextResponse.json({ success: true, id: contactRef.id, emailSent, ...(whatsappUrl ? { whatsappUrl } : {}) });
  } catch (error) {
    console.error('Creazione contatto fallita:', error);
    return NextResponse.json({ error: 'CONTACT_CREATE_FAILED' }, { status: 500 });
  }
}
