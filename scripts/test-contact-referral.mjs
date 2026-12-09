import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { isActiveSellerReferral, isSellerReferralToken } from '../src/lib/seller-referral.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = readFileSync(new URL('../src/app/api/contact/route.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const token = 'a'.repeat(43);

function createRoute({ sellerStatus = 'active', sellerType = 'standard', sellerPhone = '333 123 4567', failSeller = false, failAdmin = false, expiresAt = Date.now() + 100000 } = {}) {
  const sent = [];
  const contacts = [];
  const records = {
    vehicles: { car: { adminOnly: false, stato: 'In vendita', marca: 'Test', modello: 'Auto', slug: 'test-auto' } },
    sellerReferralLinks: { [token]: { sellerId: 'seller-1', expiresAt } },
    seller: { 'seller-1': { email: 'seller@example.test', name: 'Venditore', status: sellerStatus, sellerType, phone: sellerPhone } },
  };
  const db = {
    collection(name) {
      return {
        doc(id) {
          if (name === 'contacts') return { id: 'contact-1', set: async value => contacts.push(value) };
          return {
            get: async () => {
              const data = records[name]?.[id];
              return { exists: Boolean(data), data: () => data };
            },
          };
        },
      };
    },
  };
  const modules = {
    'next/server': { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } },
    '@/lib/server/firebase-admin': { getAdminDb: () => db },
    '@/lib/server/mailer': {
      sendTransactionalEmail: async message => {
        sent.push(message);
        if (failSeller && message.to === 'seller@example.test') throw new Error('test delivery failure');
        if (failAdmin && message.to === 'hubcatalogo.notifiche@gmail.com') throw new Error('test delivery failure');
      },
    },
    '@/lib/site': { siteConfig: { domain: 'https://example.test', email: 'admin@example.test', companyName: 'Test' } },
    '@/lib/seller-referral': { isSellerReferralToken, isActiveSellerReferral },
  };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: name => {
      if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
      return modules[name];
    },
    process: { env: {} },
    console: { warn() {}, error() {} },
    Date,
  });
  return { post: exports.POST, sent, contacts };
}

function request(requestType = 'information', sellerReferral = token) {
  return {
    json: async () => ({
      nome: 'Mario', cognome: 'Rossi', telefono: '123456789', email: 'cliente@example.test',
      messaggio: 'Richiesta informazioni sul veicolo', privacyAccepted: true, vehicleId: 'car',
      requestType, sellerReferral,
    }),
    headers: { get: () => null },
  };
}

test('a vehicle information request reaches the referred seller and the administration', async () => {
  const { post, sent, contacts } = createRoute();
  const response = await post(request());
  assert.equal(response.status, 200);
  assert.equal(contacts[0].sellerId, 'seller-1');
  assert.deepEqual(sent.map(message => message.to).sort(), ['hubcatalogo.notifiche@gmail.com', 'seller@example.test']);
  assert.ok(sent.every(message => !message.cc));
  const adminEmail = sent.find(message => message.to === 'hubcatalogo.notifiche@gmail.com');
  assert.match(adminEmail.text, /Seller di riferimento: Venditore/);
  assert.match(adminEmail.text, /Email seller: seller@example\.test/);
  assert.match(adminEmail.html, /Venditore/);
  assert.match(adminEmail.html, /seller@example\.test/);
});

test('a HUB seller receives requests from their own link, not an extra administrative copy', async () => {
  const { post, sent } = createRoute({ sellerType: 'HUB' });
  const response = await post(request());
  assert.equal(response.status, 200);
  assert.deepEqual(sent.map(message => message.to).sort(), ['hubcatalogo.notifiche@gmail.com', 'seller@example.test']);
  assert.ok(sent.every(message => !message.cc));
});

test('an expired link cannot be used to submit a vehicle request', async () => {
  const { post, sent, contacts } = createRoute({ expiresAt: Date.now() - 1 });
  const response = await post(request());
  assert.equal(response.status, 409);
  assert.equal(response.body.error, 'REFERRAL_EXPIRED');
  assert.equal(sent.length, 0);
  assert.equal(contacts.length, 0);
});

test('inactive or missing referrals do not send a request without its seller', async () => {
  for (const [status, referral] of [['disabled', token], ['active', 'b'.repeat(43)]]) {
    const { post, sent, contacts } = createRoute({ sellerStatus: status });
    const response = await post(request('information', referral));
    assert.equal(response.status, 409);
    assert.equal(response.body.error, 'REFERRAL_UNAVAILABLE');
    assert.equal(contacts.length, 0);
    assert.equal(sent.length, 0);
  }
});

test('a vehicle request without a personal link keeps both administrative recipients', async () => {
  const { post, sent } = createRoute();
  const req = request();
  const payload = await req.json();
  delete payload.sellerReferral;
  req.json = async () => payload;
  const response = await post(req);
  assert.equal(response.status, 200);
  assert.deepEqual(sent.map(message => message.to), ['francis.sassone@hubmobility.it']);
  assert.equal(sent[0].cc, 'hubcatalogo.notifiche@gmail.com');
});

test('WhatsApp requests remain with the administration', async () => {
  const { post, sent, contacts } = createRoute();
  const req = request('whatsapp_video_call');
  const payload = await req.json();
  delete payload.sellerReferral;
  req.json = async () => payload;
  const response = await post(req);
  assert.equal(response.status, 200);
  assert.equal(contacts[0].sellerId, undefined);
  assert.deepEqual(sent.map(message => message.to), ['francis.sassone@hubmobility.it']);
});

test('a seller WhatsApp request emails only notifications and returns the seller chat with vehicle details', async () => {
  for (const [phone, expected] of [['333 123 4567', '393331234567'], ['+39 333 123 4567', '393331234567'], ['393331234567', '393331234567'], ['0044 7700 900123', '447700900123']]) {
    const { post, sent, contacts } = createRoute({ sellerPhone: phone });
    const response = await post(request('seller_whatsapp'));
    assert.equal(response.status, 200);
    assert.equal(contacts[0].requestType, 'seller_whatsapp');
    assert.equal(contacts[0].sellerId, 'seller-1');
    assert.deepEqual(sent.map(message => message.to), ['hubcatalogo.notifiche@gmail.com']);
    assert.equal(sent[0].cc, undefined);
    assert.match(sent[0].text, /contatto WhatsApp con il seller/);
    assert.match(sent[0].text, /Seller di riferimento: Venditore/);
    const url = new URL(response.body.whatsappUrl);
    assert.equal(url.origin, 'https://wa.me');
    assert.equal(url.pathname, `/${expected}`);
    assert.match(url.searchParams.get('text'), /Test Auto/);
    assert.match(url.searchParams.get('text'), /https:\/\/example\.test\/auto\/test-auto/);
  }
});

test('missing or malformed seller phone numbers do not send or save a WhatsApp request', async () => {
  for (const phone of ['', 'abc123456', '3331234567 ext 1', '+0 12345678', null]) {
    const { post, sent, contacts } = createRoute({ sellerPhone: phone });
    const response = await post(request('seller_whatsapp'));
    assert.equal(response.status, 422);
    assert.equal(response.body.error, 'SELLER_WHATSAPP_UNAVAILABLE');
    assert.equal(sent.length, 0);
    assert.equal(contacts.length, 0);
  }
  const { post, sent } = createRoute({ sellerPhone: '' });
  const response = await post(request('information'));
  assert.equal(response.status, 200);
  assert.deepEqual(sent.map(message => message.to).sort(), ['hubcatalogo.notifiche@gmail.com', 'seller@example.test']);
});

test('seller WhatsApp does not return a chat link when email delivery fails', async () => {
  const { post, sent, contacts } = createRoute({ failAdmin: true });
  const response = await post(request('seller_whatsapp'));
  assert.equal(response.status, 502);
  assert.equal(response.body.error, 'EMAIL_SEND_FAILED');
  assert.equal(response.body.whatsappUrl, undefined);
  assert.equal(contacts.length, 1);
  assert.equal(sent.length, 1);
});

test('seller WhatsApp requires an active available seller link', async () => {
  for (const options of [{ expiresAt: Date.now() - 1 }, { sellerStatus: 'disabled' }]) {
    const { post, sent, contacts } = createRoute(options);
    const response = await post(request('seller_whatsapp'));
    assert.equal(response.status, 409);
    assert.equal(sent.length, 0);
    assert.equal(contacts.length, 0);
  }
  const { post, sent, contacts } = createRoute();
  const response = await post(request('seller_whatsapp', 'b'.repeat(43)));
  assert.equal(response.status, 409);
  assert.equal(response.body.error, 'REFERRAL_UNAVAILABLE');
  assert.equal(sent.length, 0);
  assert.equal(contacts.length, 0);
});

test('video calls reject a seller referral', async () => {
  const { post, sent, contacts } = createRoute();
  const response = await post(request('whatsapp_video_call'));
  assert.equal(response.status, 400);
  assert.equal(sent.length, 0);
  assert.equal(contacts.length, 0);
});

test('a general contact request is not forwarded to a seller', async () => {
  const { post, sent, contacts } = createRoute();
  const req = request();
  const payload = await req.json();
  delete payload.vehicleId;
  req.json = async () => payload;
  const response = await post(req);
  assert.equal(response.status, 200);
  assert.equal(contacts[0].sellerId, undefined);
  assert.deepEqual(sent.map(message => message.to), ['admin@example.test']);
});

test('malformed seller references are rejected', async () => {
  const { post, sent, contacts } = createRoute();
  const response = await post(request('information', '../seller'));
  assert.equal(response.status, 400);
  assert.equal(sent.length, 0);
  assert.equal(contacts.length, 0);
});

test('seller delivery failure is reported while still attempting the administration copy', async () => {
  const { post, sent, contacts } = createRoute({ failSeller: true });
  const response = await post(request());
  assert.equal(response.status, 502);
  assert.equal(contacts[0].sellerId, 'seller-1');
  assert.deepEqual(sent.map(message => message.to).sort(), ['hubcatalogo.notifiche@gmail.com', 'seller@example.test']);
});
