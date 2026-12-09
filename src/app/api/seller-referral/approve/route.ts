import { NextRequest, NextResponse } from 'next/server';

import { getAdminAuth, getAdminDb } from '@/lib/server/firebase-admin';
import { isActiveSellerReferral, isSellerReferralToken, SELLER_REFERRAL_DURATION_MS } from '@/lib/seller-referral';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const authorization = request.headers.get('authorization');
  const idToken = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!idToken) return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  let uid: string;
  try {
    uid = (await getAdminAuth().verifyIdToken(idToken, true)).uid;
  } catch (error) {
    console.error('Verifica autenticazione riconvalida fallita:', error);
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    const isInvalidToken = ['auth/id-token-expired', 'auth/id-token-revoked', 'auth/argument-error', 'auth/user-disabled'].includes(code);
    return NextResponse.json({ error: isInvalidToken ? 'UNAUTHORIZED' : 'AUTH_UNAVAILABLE' }, { status: isInvalidToken ? 401 : 503 });
  }
  try {
    const body: { requestId?: unknown } = await request.json();
    if (typeof body.requestId !== 'string' || !/^[A-Za-z0-9]{20}$/.test(body.requestId)) {
      return NextResponse.json({ error: 'INVALID_REQUEST' }, { status: 400 });
    }
    const db = getAdminDb();
    const requestRef = db.collection('sellerReferralRequests').doc(body.requestId);
    const result = await db.runTransaction(async transaction => {
      const renewal = await transaction.get(requestRef);
      const data = renewal.data();
      if (!renewal.exists || data?.sellerId !== uid || !isSellerReferralToken(data?.token)) return null;
      const linkRef = db.collection('sellerReferralLinks').doc(data.token);
      const [link, seller] = await Promise.all([
        transaction.get(linkRef),
        transaction.get(db.collection('seller').doc(uid)),
      ]);
      if (!link.exists || link.data()?.sellerId !== uid || !seller.exists || seller.data()?.status === 'disabled' || seller.data()?.status === 'pending') return null;
      if (data.status === 'approved') {
        if (!isActiveSellerReferral(link.data()?.expiresAt)) return { error: 'APPROVAL_ALREADY_USED' as const };
        return { expiresAt: link.data()?.expiresAt };
      }
      if (data.status !== 'pending') return null;
      const now = Date.now();
      const expiresAt = isActiveSellerReferral(link.data()?.expiresAt, now)
        ? link.data()!.expiresAt
        : now + SELLER_REFERRAL_DURATION_MS;
      transaction.update(linkRef, { expiresAt });
      transaction.update(requestRef, { status: 'approved', approvedAt: now });
      return { expiresAt };
    });
    if (!result) return NextResponse.json({ error: 'REQUEST_UNAVAILABLE' }, { status: 404 });
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: 409 });
    return NextResponse.json({ success: true, expiresAt: result.expiresAt });
  } catch (error) {
    console.error('Approvazione riconvalida fallita:', error);
    return NextResponse.json({ error: 'APPROVAL_FAILED' }, { status: 500 });
  }
}
