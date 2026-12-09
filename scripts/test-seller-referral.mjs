import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isSellerReferralToken,
  isActiveSellerReferral,
  readSellerReferral,
  saveSellerReferral,
  SELLER_REFERRAL_DURATION_MS,
  SELLER_REFERRAL_STORAGE_KEY,
} from '../src/lib/seller-referral.ts';

function createStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}

test('a seller link is valid for exactly 15 days', () => {
  const storage = createStorage();
  const token = 'a'.repeat(43);
  const started = 100000;
  saveSellerReferral(storage, token);
  const expiry = started + SELLER_REFERRAL_DURATION_MS;
  assert.equal(isActiveSellerReferral(expiry, expiry - 1), true);
  assert.equal(isActiveSellerReferral(expiry, expiry), false);
  assert.equal(readSellerReferral(storage), token);
});

test('a newly opened seller link replaces the prior reference', () => {
  const storage = createStorage();
  saveSellerReferral(storage, 'a'.repeat(43));
  saveSellerReferral(storage, 'b'.repeat(43));
  assert.equal(readSellerReferral(storage), 'b'.repeat(43));
});

test('invalid or malformed references are not used', () => {
  const storage = createStorage();
  assert.equal(isSellerReferralToken('../seller'), false);
  assert.throws(() => saveSellerReferral(storage, '../seller'));
  storage.setItem(SELLER_REFERRAL_STORAGE_KEY, '{broken');
  assert.equal(readSellerReferral(storage), null);
  assert.equal(isActiveSellerReferral('invalid'), false);
});
