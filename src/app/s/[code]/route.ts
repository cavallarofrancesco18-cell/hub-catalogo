import { NextRequest, NextResponse } from 'next/server';

import { isSellerReferralShortCode, isSellerReferralToken, SELLER_REFERRAL_PARAMETER } from '@/lib/seller-referral';
import { getAdminDb } from '@/lib/server/firebase-admin';

export const runtime = 'nodejs';

export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!isSellerReferralShortCode(code)) {
    return NextResponse.json({ error: 'INVALID_REFERRAL_LINK' }, { status: 404 });
  }
  try {
    const snapshot = await getAdminDb().collection('sellerReferralShortLinks').doc(code).get();
    const token = snapshot.data()?.token;
    if (!snapshot.exists || !isSellerReferralToken(token)) {
      return NextResponse.json({ error: 'REFERRAL_LINK_NOT_FOUND' }, { status: 404 });
    }
    const destination = new URL('/', request.url);
    destination.searchParams.set(SELLER_REFERRAL_PARAMETER, token);
    destination.hash = 'catalogo';
    const response = NextResponse.redirect(destination, 307);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    console.error('Apertura link seller fallita:', error);
    return NextResponse.json({ error: 'REFERRAL_LINK_UNAVAILABLE' }, { status: 503 });
  }
}
