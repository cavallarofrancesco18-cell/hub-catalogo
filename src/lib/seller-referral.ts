export const SELLER_REFERRAL_PARAMETER = 'sellerRef';
export const SELLER_REFERRAL_STORAGE_KEY = 'autotrade-seller-referral';
export const SELLER_REFERRAL_DURATION_MS = 15 * 24 * 60 * 60 * 1000;

export function isSellerReferralToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function isSellerReferralShortCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16}$/.test(value);
}

export function saveSellerReferral(storage: Storage, token: string) {
  if (!isSellerReferralToken(token)) throw new Error('INVALID_SELLER_REFERRAL');
  storage.setItem(SELLER_REFERRAL_STORAGE_KEY, JSON.stringify({ token }));
}

export function readSellerReferral(storage: Storage): string | null {
  const raw = storage.getItem(SELLER_REFERRAL_STORAGE_KEY);
  if (!raw) return null;

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    storage.removeItem(SELLER_REFERRAL_STORAGE_KEY);
    return null;
  }
  if (
    typeof value !== 'object' || value === null ||
    !('token' in value) || !isSellerReferralToken(value.token)
  ) {
    storage.removeItem(SELLER_REFERRAL_STORAGE_KEY);
    return null;
  }
  return value.token;
}

export function isActiveSellerReferral(expiresAt: unknown, now = Date.now()): expiresAt is number {
  return typeof expiresAt === 'number' && Number.isFinite(expiresAt) && expiresAt > now;
}
