import { NextRequest, NextResponse } from 'next/server';

import { getAdminDb } from '@/lib/server/firebase-admin';
import { sendTransactionalEmail } from '@/lib/server/mailer';
import { siteConfig } from '@/lib/site';
import { isActiveSellerReferral, isSellerReferralToken } from '@/lib/seller-referral';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const body: { token?: unknown; email?: unknown; privacyAccepted?: unknown } = await request.json();
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!isSellerReferralToken(body.token) || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || body.privacyAccepted !== true) {
      return NextResponse.json({ error: 'INVALID_PAYLOAD' }, { status: 400 });
    }
    const token = body.token;
    const db = getAdminDb();
    const linkRef = db.collection('sellerReferralLinks').doc(token);
    const requestRef = db.collection('sellerReferralRequests').doc();
    const now = Date.now();
    const result = await db.runTransaction(async transaction => {
      const link = await transaction.get(linkRef);
      const data = link.data();
      const sellerId = data?.sellerId;
      if (!link.exists || typeof sellerId !== 'string' || !sellerId || sellerId.length > 128 || sellerId.includes('/')) return { error: 'REFERRAL_UNAVAILABLE' };
      if (isActiveSellerReferral(data?.expiresAt, now)) return { error: 'REFERRAL_ACTIVE' };
      if (typeof data?.lastRenewalRequestAt === 'number' && now - data.lastRenewalRequestAt < 60_000) return { error: 'RATE_LIMITED' };
      const seller = await transaction.get(db.collection('seller').doc(sellerId));
      const sellerData = seller.data();
      const sellerEmail = typeof sellerData?.email === 'string' ? sellerData.email.trim() : '';
      if (!seller.exists || sellerData?.status === 'disabled' || sellerData?.status === 'pending' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sellerEmail)) {
        return { error: 'REFERRAL_UNAVAILABLE' };
      }
      transaction.update(linkRef, { lastRenewalRequestAt: now });
      transaction.create(requestRef, { sellerId, token, email, status: 'pending', createdAt: now, privacyAccepted: true });
      return { sellerEmail };
    });

    if ('error' in result) {
      const status = result.error === 'RATE_LIMITED' ? 429 : 409;
      return NextResponse.json({ error: result.error }, { status });
    }
    const requestOrigin = request.nextUrl.origin;
    const isLocalDevelopment = process.env.NODE_ENV === 'development' &&
      request.nextUrl.hostname === 'localhost' && request.nextUrl.protocol === 'http:';
    const approvalUrl = `${isLocalDevelopment ? requestOrigin : siteConfig.domain}/seller/referral-requests/${requestRef.id}`;
    await sendTransactionalEmail({
      from: process.env.SMTP_FROM || `AutoTrade HUB <${siteConfig.email}>`,
      to: result.sellerEmail,
      subject: 'Richiesta di riconvalida del link catalogo',
      text: `Il cliente ${email} richiede la riconvalida del tuo link catalogo.\n\nAccedi e approva la richiesta: ${approvalUrl}\n\nLa riconvalida riattiverà lo stesso link per tutti i suoi destinatari per 15 giorni.`,
      html: `<p>Un cliente richiede la riconvalida del tuo link catalogo.</p><p>Email cliente: ${email.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')}</p><p><a href="${approvalUrl}">Accedi e approva la richiesta</a></p><p>La riconvalida riattiverà lo stesso link per tutti i suoi destinatari per 15 giorni.</p>`,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Richiesta riconvalida seller fallita:', error);
    return NextResponse.json({ error: 'RENEWAL_REQUEST_FAILED' }, { status: 500 });
  }
}
