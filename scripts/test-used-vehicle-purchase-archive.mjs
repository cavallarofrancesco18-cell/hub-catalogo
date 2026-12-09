import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const { NextRequest, NextResponse } = require('next/server');

function load(path, modules = {}, globals = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, require: name => {
    if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
    return modules[name];
  }, ...globals });
  return exports;
}

function setup({ enabled = true } = {}) {
  const records = new Map([['seller/hub', { sellerType: 'HUB' }], ['seller/other', { sellerType: 'standard' }]]);
  const objects = new Map();
  const reference = (collection, id) => ({ key: `${collection}/${id}`, async get() {
    return snapshot(records.get(this.key));
  } });
  const snapshot = data => ({ exists: data !== undefined, data: () => data });
  const db = {
    collection: collection => ({ doc: id => reference(collection, id) }),
    runTransaction: async callback => callback({
      get: async ref => snapshot(records.get(ref.key)),
      create: (ref, data) => records.set(ref.key, data),
      set: (ref, data) => records.set(ref.key, data),
      delete: ref => records.delete(ref.key),
    }),
  };
  const bucket = { file: path => ({
    save: async buffer => { objects.set(path, buffer); },
    download: async () => [objects.get(path)],
    delete: async () => { objects.delete(path); },
  }) };
  const archive = load('../src/lib/used-vehicle-purchase-archive.ts');
  const route = load('../src/app/api/used-vehicle-purchases/route.ts', {
    crypto: require('crypto'),
    'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'timestamp' } },
    'firebase-admin/storage': { getStorage: () => ({ bucket: () => bucket }) },
    'next/server': { NextResponse },
    zod: require('zod'),
    '@/firebase/config': { firebaseConfig: { storageBucket: 'fake' } },
    '@/lib/server/firebase-admin': {
      getAdminApp: () => ({}), getAdminDb: () => db,
      getAdminAuth: () => ({ verifyIdToken: async token => ({ uid: token, email: null }) }),
    },
    '@/lib/used-vehicle-purchase-archive': archive,
  }, { Buffer, File, console, process: { env: { PURCHASE_ARCHIVE_PROTECTION_READY: enabled ? 'true' : '' } } });
  return { route, records, objects };
}

function request(method, user = 'hub', plate = 'ZZ123ZZ', pdf = '%PDF-test') {
  const url = `http://localhost/api/used-vehicle-purchases?id=acquisto-usato-zz123zz`;
  const headers = user ? { Authorization: `Bearer ${user}` } : {};
  if (method !== 'POST') return new NextRequest(url, { method, headers });
  const form = new FormData();
  form.set('plate', plate);
  form.set('vehicle', JSON.stringify({ marca: 'Test', modello: 'Uno', immatricolazione: '2020-01-02', colore: 'Blu', km: '100' }));
  form.set('pdf', new File([pdf], 'test.pdf', { type: 'application/pdf' }));
  return new NextRequest(url, { method, headers, body: form });
}

test('only authorised HUB users can save or read purchase contracts', async () => {
  const { route, objects } = setup();
  assert.equal((await route.POST(request('POST', 'other'))).status, 401);
  assert.equal((await route.GET(request('GET', null))).status, 401);
  assert.equal(objects.size, 0);
});

test('the development switch blocks even an authorised user before any upload', async () => {
  const { route, objects, records } = setup({ enabled: false });
  const response = await route.POST(request('POST'));
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /Archivio non ancora abilitato/);
  assert.equal(objects.size, 0);
  assert.equal(records.has('hubDocuments/acquisto-usato-zz123zz'), false);
});

test('saving a replacement updates the vehicle metadata and removes the old PDF', async () => {
  const { route, records, objects } = setup();
  assert.equal((await route.POST(request('POST'))).status, 200);
  const first = records.get('hubDocuments/acquisto-usato-zz123zz');
  assert.equal(first.purchaseVehicle.km, '100');
  assert.equal(first.folderId, 'vetture-acquistate');
  assert.equal(objects.size, 1);
  assert.equal((await route.POST(request('POST', 'hub', 'ZZ 123-ZZ', '%PDF-new'))).status, 200);
  const second = records.get('hubDocuments/acquisto-usato-zz123zz');
  assert.notEqual(first.storagePath, second.storagePath);
  assert.equal(objects.has(first.storagePath), false);
  assert.equal(objects.size, 1);
  assert.equal((await route.GET(request('GET'))).status, 200);
  assert.equal((await route.DELETE(request('DELETE'))).status, 200);
  assert.equal(objects.size, 0);
  assert.equal(records.has('hubDocuments/acquisto-usato-zz123zz'), false);
});

test('invalid inputs never create an archive entry', async () => {
  const { route, records, objects } = setup();
  assert.equal((await route.POST(request('POST', 'hub', 'X'))).status, 400);
  assert.equal((await route.POST(request('POST', 'hub', 'ZZ123ZZ', 'not a pdf'))).status, 400);
  assert.equal(objects.size, 0);
  assert.equal(records.has('hubDocuments/acquisto-usato-zz123zz'), false);
});

test('public file proxies do not read private purchase objects', async () => {
  for (const path of ['../src/app/api/files/proxy/route.ts', '../src/app/api/files/word-preview/route.ts']) {
    let read = false;
    const route = load(path, {
      'next/server': { NextResponse },
      'firebase-admin/storage': { getStorage: () => { read = true; throw new Error('must not read'); } },
      '@/lib/server/firebase-admin': { getAdminApp: () => ({}) },
      '@/lib/server/vehicles': { isRestrictedVehicleStoragePath: async () => false },
      'word-extractor': class {},
    }, { Buffer, console, URL, fetch });
    for (const source of [
      'gs://bucket/purchase-contracts/test.pdf',
      'https://storage.googleapis.com/bucket/purchase-contracts/test.pdf',
      'https://firebasestorage.googleapis.com/v0/b/bucket/o/purchase-contracts%2Ftest.pdf',
    ]) {
      const request = new NextRequest(`http://localhost/api/files/proxy?url=${encodeURIComponent(source)}`);
      assert.equal((await route.GET(request)).status, 404);
      assert.equal(read, false);
    }
  }
});
