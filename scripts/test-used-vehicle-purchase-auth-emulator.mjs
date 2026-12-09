import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { initializeApp as initializeClientApp, deleteApp as deleteClientApp } from 'firebase/app';
import { connectAuthEmulator, getAuth as getClientAuth, signInWithEmailAndPassword } from 'firebase/auth';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const { NextRequest, NextResponse } = require('next/server');
const projectId = 'demo-used-vehicle-purchase';
const adminUid = '4E6MSEuIXZeeo3j2taWIA7LbYcw2';
const password = 'Synthetic-password-123!';

if (process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099') {
  throw new Error('This test must run against the local Firebase Auth emulator.');
}

const adminApp = initializeAdminApp({ projectId }, 'purchase-auth-test');
const adminAuth = getAdminAuth(adminApp);
const clientApp = initializeClientApp({ projectId, apiKey: 'synthetic-key' }, 'purchase-auth-test');
const clientAuth = getClientAuth(clientApp);
connectAuthEmulator(clientAuth, 'http://127.0.0.1:9099', { disableWarnings: true });

const records = new Map([
  ['seller/fake-hub', { sellerType: ' hub ' }],
  ['seller/fake-standard', { sellerType: 'standard' }],
  ['users/fake-other-admin', { role: 'admin' }],
]);
const objects = new Map();
const snapshot = data => ({ exists: data !== undefined, data: () => data });
const ref = (collection, id) => ({ key: `${collection}/${id}`, async get() { return snapshot(records.get(this.key)); } });
const db = {
  collection: collection => ({ doc: id => ref(collection, id) }),
  runTransaction: callback => callback({
    get: async docRef => snapshot(records.get(docRef.key)),
    create: (docRef, data) => records.set(docRef.key, data),
    set: (docRef, data) => records.set(docRef.key, data),
    delete: docRef => records.delete(docRef.key),
  }),
};
const storage = { bucket: () => ({ file: objectPath => ({
  save: async contents => objects.set(objectPath, contents),
  download: async () => [objects.get(objectPath)],
  delete: async () => objects.delete(objectPath),
}) }) };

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

const archive = load('../src/lib/used-vehicle-purchase-archive.ts');
const environment = { PURCHASE_ARCHIVE_PROTECTION_READY: '' };
const route = load('../src/app/api/used-vehicle-purchases/route.ts', {
  crypto: require('crypto'),
  'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'synthetic-timestamp' } },
  'firebase-admin/storage': { getStorage: () => storage },
  'next/server': { NextResponse },
  zod: require('zod'),
  '@/firebase/config': { firebaseConfig: { storageBucket: 'fake-bucket' } },
  '@/lib/server/firebase-admin': {
    getAdminApp: () => adminApp, getAdminAuth: () => adminAuth, getAdminDb: () => db,
  },
  '@/lib/used-vehicle-purchase-archive': archive,
}, { Buffer, File, console, process: { env: environment } });

function request(method, token) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const url = 'http://127.0.0.1/api/used-vehicle-purchases?id=acquisto-usato-zz123zz';
  if (method !== 'POST') return new NextRequest(url, { method, headers });
  const body = new FormData();
  body.set('plate', 'ZZ123ZZ');
  body.set('vehicle', JSON.stringify({
    marca: 'Test', modello: 'Fittizio', immatricolazione: '2020-01-02', colore: 'Blu', km: '100',
  }));
  body.set('pdf', new File(['%PDF-fake'], 'test.pdf', { type: 'application/pdf' }));
  return new NextRequest(url, { method, headers, body });
}

async function tokenFor(email) {
  const result = await signInWithEmailAndPassword(clientAuth, email, password);
  return result.user.getIdToken();
}

before(async () => {
  for (const [uid, email] of [
    [adminUid, 'fake-admin@example.test'],
    ['fake-hub', 'fake-hub@example.test'],
    ['fake-standard', 'fake-standard@example.test'],
    ['fake-other-admin', 'fake-other-admin@example.test'],
  ]) {
    await adminAuth.createUser({ uid, email, password });
  }
});

after(async () => {
  await deleteClientApp(clientApp);
  await deleteAdminApp(adminApp);
});

test('real emulator token is accepted, but the development switch blocks saving', async () => {
  const token = await tokenFor('fake-admin@example.test');
  assert.equal((await route.POST(request('POST', token))).status, 503);
  assert.equal(objects.size, 0);
});

test('admin and HUB tokens save and read a synthetic document with the switch enabled', async () => {
  environment.PURCHASE_ARCHIVE_PROTECTION_READY = 'true';
  for (const email of ['fake-admin@example.test', 'fake-hub@example.test']) {
    const token = await tokenFor(email);
    assert.equal((await route.POST(request('POST', token))).status, 200);
    assert.equal((await route.GET(request('GET', token))).status, 200);
  }
  assert.equal(objects.size, 1);
  assert.equal(records.get('hubDocuments/acquisto-usato-zz123zz').purchaseVehicle.marca, 'Test');
});

test('missing, invalid, standard seller and other admin tokens cannot save', async () => {
  for (const token of [
    undefined, 'invalid-token', await tokenFor('fake-standard@example.test'), await tokenFor('fake-other-admin@example.test'),
  ]) {
    assert.equal((await route.POST(request('POST', token))).status, 401);
  }
});

test('a disabled HUB user is rejected even with a previously valid token', async () => {
  const token = await tokenFor('fake-hub@example.test');
  await adminAuth.updateUser('fake-hub', { disabled: true });
  assert.equal((await route.POST(request('POST', token))).status, 401);
});
