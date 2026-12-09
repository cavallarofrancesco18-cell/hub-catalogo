import { NextRequest, NextResponse } from 'next/server';

import { getAdminDb } from '@/lib/server/firebase-admin';
import { isActiveSellerReferral, isSellerReferralToken } from '@/lib/seller-referral';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const body: { token?: unknown } = await request.json();
    if (!isSellerReferralToken(body.token)) {
      return NextResponse.json({ error: 'INVALID_REFERRAL' }, { status: 400 });
    }
    const db = getAdminDb();
    const link = await db.collection('sellerReferralLinks').doc(body.token).get();
    const data = link.data();
    const sellerId = data?.sellerId;
    if (!link.exists || typeof sellerId !== 'string' || !sellerId || sellerId.length > 128 || sellerId.includes('/')) {
      return NextResponse.json({ status: 'unavailable' });
    }
    const seller = await db.collection('seller').doc(sellerId).get();
    if (!seller.exists || seller.data()?.status === 'disabled' || seller.data()?.status === 'pending') {
      return NextResponse.json({ status: 'unavailable' });
    }
    return NextResponse.json({
      status: isActiveSellerReferral(data?.expiresAt) ? 'active' : 'expired',
      expiresAt: typeof data?.expiresAt === 'number' ? data.expiresAt : null,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Verifica link seller fallita:', error);
    return NextResponse.json({ error: 'REFERRAL_STATUS_FAILED' }, { status: 500 });
  }
}
