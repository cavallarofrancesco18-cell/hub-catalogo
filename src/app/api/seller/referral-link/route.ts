import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

import { getAdminAuth, getAdminDb } from '@/lib/server/firebase-admin';
import { isSellerReferralShortCode, isSellerReferralToken, SELLER_REFERRAL_DURATION_MS } from '@/lib/seller-referral';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const authorization = request.headers.get('authorization');
  const idToken = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!idToken) return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });

  let uid: string;
  try {
    uid = (await getAdminAuth().verifyIdToken(idToken, true)).uid;
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
    if (['auth/id-token-expired', 'auth/id-token-revoked', 'auth/argument-error', 'auth/user-disabled'].includes(String(code))) {
      return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
    }
    console.error('Verifica autenticazione seller fallita:', error);
    return NextResponse.json({ error: 'AUTH_UNAVAILABLE' }, { status: 503 });
  }

  try {
    const db = getAdminDb();
    const sellerRef = db.collection('seller').doc(uid);
    const sellerTokenRef = db.collection('sellerReferralAccounts').doc(uid);
    const link = await db.runTransaction(async transaction => {
      const [seller, existing] = await Promise.all([
        transaction.get(sellerRef),
        transaction.get(sellerTokenRef),
      ]);
      const data = seller.data();
      if (!seller.exists || data?.status === 'disabled' || data?.status === 'pending') {
        return null;
      }
      if (typeof data?.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim())) {
        return { error: 'SELLER_EMAIL_INVALID' as const };
      }
      const existingData = existing.data();
      const existingToken = existingData?.token;
      const token = isSellerReferralToken(existingToken) ? existingToken : randomBytes(32).toString('base64url');
      const existingLink = isSellerReferralToken(existingToken)
        ? await transaction.get(db.collection('sellerReferralLinks').doc(token))
        : null;
      if (existingLink?.exists && existingLink.data()?.sellerId !== uid) {
        throw new Error('REFERRAL_OWNER_MISMATCH');
      }

      const existingCode = isSellerReferralToken(existingToken) && isSellerReferralShortCode(existingData?.shortCode)
        ? existingData.shortCode
        : null;
      const shortCode = existingCode || randomBytes(12).toString('base64url');
      const shortRef = db.collection('sellerReferralShortLinks').doc(shortCode);
      const shortLink = existingCode ? await transaction.get(shortRef) : null;
      if (shortLink?.exists && shortLink.data()?.token !== token) {
        throw new Error('REFERRAL_SHORT_LINK_MISMATCH');
      }

      const currentExpiry = existingLink?.data()?.expiresAt;
      const expiresAt = typeof currentExpiry === 'number' && Number.isFinite(currentExpiry)
        ? currentExpiry
        : Date.now() + SELLER_REFERRAL_DURATION_MS;
      if (!existingLink?.exists || currentExpiry !== expiresAt) {
        transaction.set(db.collection('sellerReferralLinks').doc(token), { sellerId: uid, expiresAt }, { merge: true });
      }
      if (!shortLink?.exists) transaction.create(shortRef, { token });
      if (!existingCode || !isSellerReferralToken(existingToken)) {
        transaction.set(sellerTokenRef, { token, shortCode }, { merge: true });
      }
      return { token, shortCode, expiresAt };
    });

    if (!link) return NextResponse.json({ error: 'SELLER_REQUIRED' }, { status: 403 });
    if ('error' in link) return NextResponse.json({ error: link.error }, { status: 422 });
    return NextResponse.json(link);
  } catch (error) {
    console.error('Creazione link seller fallita:', error);
    return NextResponse.json({ error: 'REFERRAL_LINK_FAILED' }, { status: 500 });
  }
}
