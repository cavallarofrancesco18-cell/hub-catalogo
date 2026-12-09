import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');

function load(path, modules = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, Date, Number, Math, Error,
    require: name => name in modules ? modules[name] : require(name),
  });
  return exports;
}

const utils = load('../src/lib/utils.ts');
const { getListingCountdown, getListingStart } = load('../src/lib/listing-expiry.ts', { '@/lib/utils': utils });
const pricing = load('../src/lib/vehicle-pricing.ts');
const day = 24 * 60 * 60 * 1000;
const start = Date.UTC(2026, 11, 1, 12);

test('countdown changes at each 24-hour boundary and expires after exactly 30 days', () => {
  const timestamp = { _seconds: start / 1000, _nanoseconds: 0 };
  assert.equal(getListingCountdown(timestamp, start).days, 30);
  assert.equal(getListingCountdown(timestamp, start + day - 1).days, 30);
  assert.equal(getListingCountdown(timestamp, start + day).days, 29);
  assert.equal(getListingCountdown(timestamp, start + 30 * day - 1).days, 1);
  assert.equal(getListingCountdown(timestamp, start + 30 * day).days, 0);
  assert.equal(getListingCountdown(timestamp, start + 31 * day).days, 0);
  assert.equal(getListingCountdown(timestamp, start + 30 * day - 1).nextUpdateMs, 1);
  assert.equal(getListingCountdown(timestamp, start + 30 * day).nextUpdateMs, null);
});

test('countdown accepts Firestore timestamps and ignores missing or invalid dates', () => {
  assert.equal(getListingCountdown({ toDate: () => new Date(start) }, start).days, 30);
  assert.equal(getListingCountdown(new Date(start).toISOString(), start - day).days, 30);
  assert.equal(getListingCountdown(undefined, start), null);
  assert.equal(getListingCountdown('invalid', start), null);
});

test('listing start falls back to the creation date for legacy listings', () => {
  const timestamp = { _seconds: start / 1000, _nanoseconds: 0 };
  const later = { _seconds: (start + day) / 1000, _nanoseconds: 0 };
  assert.equal(getListingStart({ listingSaleStartedAt: timestamp, createdAt: later }).getTime(), start);
  assert.equal(getListingStart({ createdAt: timestamp }).getTime(), start);
  assert.equal(getListingStart({ data_inserimento: new Date(start).toISOString() }).getTime(), start);
  assert.equal(getListingStart({}), null);
});

function setup(initialData, transactionError) {
  const data = { ...initialData };
  const emitted = [];
  const ref = { firestore: {}, path: 'vehicles/test' };
  const module = load('../src/firebase/vehicle-listing-update.ts', {
    'firebase/firestore': {
      serverTimestamp: () => 'server-time',
      runTransaction: async (_db, callback) => {
        if (transactionError) throw transactionError;
        return callback({
          get: async () => ({ exists: () => true, data: () => ({ ...data }) }),
          update: (_ref, update) => Object.assign(data, update),
        });
      },
    },
    '@/firebase/error-emitter': { errorEmitter: { emit: (...args) => emitted.push(args) } },
    '@/firebase/errors': { FirestorePermissionError: class extends Error {} },
    '@/firebase/non-blocking-updates': { updateDocumentNonBlocking: async (_ref, update) => Object.assign(data, update) },
    '@/lib/vehicle-pricing': pricing,
  });
  return { data, ref, emitted, update: module.updateVehicleWithListingStart };
}

test('first sale starts the countdown only for new listings awaiting publication', async () => {
  const pending = setup({ stato: 'In arrivo', listingSaleStartedAt: null });
  await pending.update(pending.ref, { stato: 'In vendita' });
  assert.equal(pending.data.listingSaleStartedAt, 'server-time');

  const legacy = setup({ stato: 'In arrivo' });
  await legacy.update(legacy.ref, { stato: 'In vendita' });
  assert.equal('listingSaleStartedAt' in legacy.data, false);
});

test('returning to sale or editing a published listing preserves its original countdown', async () => {
  const published = setup({ stato: 'Prenotato', listingSaleStartedAt: 'original' });
  await published.update(published.ref, { stato: 'In vendita' });
  await published.update(published.ref, { stato: 'In vendita', marca: 'Test' });
  assert.equal(published.data.listingSaleStartedAt, 'original');

  const pending = setup({ stato: 'In arrivo', listingSaleStartedAt: null });
  await pending.update(pending.ref, { stato: 'Prenotato' });
  assert.equal(pending.data.listingSaleStartedAt, null);
});

test('price changes reject a merchant price above the current public price', async () => {
  const vehicle = setup({ stato: 'In vendita', prezzo: 10000, prezzoPrivati: 9000 });
  await assert.rejects(vehicle.update(vehicle.ref, { prezzoPrivati: 11000 }), pricing.VehiclePriceOrderError);
  await assert.rejects(vehicle.update(vehicle.ref, { prezzo: 8000 }), pricing.VehiclePriceOrderError);
  assert.equal(vehicle.data.prezzo, 10000);
  assert.equal(vehicle.data.prezzoPrivati, 9000);
  await vehicle.update(vehicle.ref, { prezzo: 9000, prezzoPrivati: 9000 });
  assert.equal(vehicle.data.prezzo, 9000);
});

test('transaction failures are reported as permission errors only when access is denied', async () => {
  const { FirebaseError } = require('firebase/app');
  const unavailable = setup({}, new FirebaseError('unavailable', 'Offline'));
  await assert.rejects(unavailable.update(unavailable.ref, { stato: 'In vendita' }), /Offline/);
  assert.equal(unavailable.emitted.length, 0);

  const denied = setup({}, new FirebaseError('permission-denied', 'Denied'));
  await assert.rejects(denied.update(denied.ref, { stato: 'In vendita' }), /Denied/);
  assert.equal(denied.emitted.length, 1);
});

test('missing public prices and unrelated edits of old inconsistent prices remain allowed', async () => {
  const withoutPublic = setup({ prezzo: null, prezzoPrivati: 10000 });
  await withoutPublic.update(withoutPublic.ref, { prezzoPrivati: 11000 });
  assert.equal(withoutPublic.data.prezzoPrivati, 11000);

  const legacy = setup({ prezzo: 10000, prezzoPrivati: 11000 });
  await legacy.update(legacy.ref, { stato: 'In vendita', prezzo: 10000, prezzoPrivati: 11000 });
  assert.equal(legacy.data.prezzoPrivati, 11000);
  await assert.rejects(legacy.update(legacy.ref, { prezzo: 10500 }), pricing.VehiclePriceOrderError);
});

test('public vehicle data retains the countdown start without exposing private fields', () => {
  const { toPublicVehicle } = load('../src/lib/server/vehicles.ts', {
    'server-only': {},
    react: { cache: fn => fn },
    '@/lib/server/firebase-admin': {},
  });
  const publicVehicle = toPublicVehicle({
    id: 'test',
    stato: 'In vendita',
    listingSaleStartedAt: { _seconds: start / 1000, _nanoseconds: 0 },
    targa: 'PRIVATE',
  });
  assert.equal(getListingCountdown(publicVehicle.listingSaleStartedAt, start).days, 30);
  assert.equal('targa' in publicVehicle, false);
});
