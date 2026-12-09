import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import * as referral from '../src/lib/seller-referral.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

function createHarness() {
  let now = 100000;
  const records = new Map([
    ['seller/seller-1', { email: 'seller@example.test', status: 'active' }],
  ]);
  const deliveries = [];
  let sequence = 0;
  const db = {
    collection(name) {
      return {
        doc(id = String(++sequence).padStart(20, '0')) {
          return { path: `${name}/${id}`, id };
        },
      };
    },
    async runTransaction(fn) {
      const tx = {
        get: async ref => {
          const value = records.get(ref.path);
          return { exists: value !== undefined, data: () => value && { ...value } };
        },
        create: (ref, value) => {
          if (records.has(ref.path)) throw new Error('Already exists');
          records.set(ref.path, { ...value });
        },
        set: (ref, value, options) => records.set(ref.path, {
          ...(options?.merge ? records.get(ref.path) : {}),
          ...value,
        }),
        update: (ref, value) => {
          if (!records.has(ref.path)) throw new Error('Missing document');
          records.set(ref.path, { ...records.get(ref.path), ...value });
        },
      };
      return fn(tx);
    },
  };
  const baseCollection = db.collection;
  db.collection = name => {
    const collection = baseCollection(name);
    return {
      doc: id => {
        const ref = collection.doc(id);
        return {
          ...ref,
          get: async () => {
            const value = records.get(ref.path);
            return { exists: value !== undefined, data: () => value && { ...value } };
          },
        };
      },
    };
  };
  const modules = {
    crypto: require('crypto'),
    'next/server': { NextResponse: {
      json: (body, options) => ({ body, status: options?.status ?? 200 }),
      redirect: (url, status) => ({ url: url.toString(), status, headers: new Map() }),
    } },
    '@/lib/server/firebase-admin': {
      getAdminDb: () => db,
      getAdminAuth: () => ({ verifyIdToken: async token => ({ uid: token }) }),
    },
    '@/lib/server/mailer': { sendTransactionalEmail: async message => deliveries.push(message) },
    '@/lib/site': { siteConfig: { domain: 'https://example.test', email: 'admin@example.test' } },
    '@/lib/seller-referral': {
      ...referral,
      isActiveSellerReferral: (expiresAt, at = now) => referral.isActiveSellerReferral(expiresAt, at),
    },
  };
  class Clock extends Date {
    static now() { return now; }
  }
  function load(path, method = 'POST') {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
    const exports = {};
    vm.runInNewContext(compiled, {
      exports, Date: Clock, URL, process: { env: {} }, console: { error() {}, warn() {} },
      require: name => {
        if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
        return modules[name];
      },
    });
    return exports[method];
  }
  return {
    create: load('../src/app/api/seller/referral-link/route.ts'),
    status: load('../src/app/api/seller-referral/status/route.ts'),
    request: load('../src/app/api/seller-referral/request-renewal/route.ts'),
    approve: load('../src/app/api/seller-referral/approve/route.ts'),
    redirect: load('../src/app/s/[code]/route.ts', 'GET'),
    deliveries,
    records,
    setNow: value => { now = value; },
  };
}

function request(body, uid = '') {
  return {
    json: async () => body,
    headers: { get: () => uid ? `Bearer ${uid}` : null },
    nextUrl: { origin: 'http://localhost:3001', hostname: 'localhost', protocol: 'http:' },
  };
}

test('seller link expires in 15 days and requires its owner to approve renewal', async () => {
  const h = createHarness();
  const created = await h.create(request({}, 'seller-1'));
  assert.equal(created.status, 200);
  const { token, shortCode, expiresAt } = created.body;
  assert.match(shortCode, /^[A-Za-z0-9_-]{16}$/);
  assert.equal(expiresAt, 100000 + referral.SELLER_REFERRAL_DURATION_MS);
  const copiedAgain = await h.create(request({}, 'seller-1'));
  assert.equal(copiedAgain.body.token, token);
  assert.equal(copiedAgain.body.shortCode, shortCode);
  assert.equal(copiedAgain.body.expiresAt, expiresAt);
  const redirect = await h.redirect({ url: 'https://example.test/s/example' }, { params: Promise.resolve({ code: shortCode }) });
  const destination = new URL(redirect.url);
  assert.equal(redirect.status, 307);
  assert.equal(redirect.headers.get('Cache-Control'), 'no-store');
  assert.equal(destination.searchParams.get('sellerRef'), token);
  assert.equal(destination.hash, '#catalogo');
  assert.equal((await h.status(request({ token }))).body.status, 'active');

  h.setNow(expiresAt);
  assert.equal((await h.status(request({ token }))).body.status, 'expired');
  const renewal = await h.request(request({ token, email: 'client@example.test', privacyAccepted: true }));
  assert.equal(renewal.status, 200);
  assert.equal(h.deliveries.length, 1);
  assert.equal(h.deliveries[0].to, 'seller@example.test');
  assert.match(h.deliveries[0].text, /client@example\.test/);
  assert.equal((await h.request(request({ token, email: 'another@example.test', privacyAccepted: true }))).status, 429);
  const id = h.deliveries[0].text.match(/referral-requests\/([A-Za-z0-9]{20})/)[1];
  assert.equal((await h.approve(request({ requestId: id }, 'other-seller'))).status, 404);
  assert.equal((await h.status(request({ token }))).body.status, 'expired');

  const approved = await h.approve(request({ requestId: id }, 'seller-1'));
  assert.equal(approved.status, 200);
  assert.equal(approved.body.expiresAt, expiresAt + referral.SELLER_REFERRAL_DURATION_MS);
  assert.equal((await h.status(request({ token }))).body.status, 'active');
  h.setNow(expiresAt + 1000);
  const repeat = await h.approve(request({ requestId: id }, 'seller-1'));
  assert.equal(repeat.body.expiresAt, approved.body.expiresAt);
  h.setNow(approved.body.expiresAt);
  const reused = await h.approve(request({ requestId: id }, 'seller-1'));
  assert.equal(reused.status, 409);
  assert.equal(reused.body.error, 'APPROVAL_ALREADY_USED');
});

test('a short link preserves an existing expired seller link and its expiry', async () => {
  const h = createHarness();
  const token = 'a'.repeat(43);
  h.records.set('sellerReferralAccounts/seller-1', { token });
  h.records.set(`sellerReferralLinks/${token}`, { sellerId: 'seller-1', expiresAt: 50000 });
  const created = await h.create(request({}, 'seller-1'));
  assert.equal(created.status, 200);
  assert.equal(created.body.token, token);
  assert.equal(created.body.expiresAt, 50000);
  assert.match(created.body.shortCode, /^[A-Za-z0-9_-]{16}$/);
  assert.equal((await h.status(request({ token }))).body.status, 'expired');
  assert.equal((await h.redirect({ url: 'https://example.test/s/bad' }, { params: Promise.resolve({ code: 'bad' }) })).status, 404);
  assert.equal((await h.redirect({ url: 'https://example.test/s/missing' }, { params: Promise.resolve({ code: 'b'.repeat(16) }) })).status, 404);
});
