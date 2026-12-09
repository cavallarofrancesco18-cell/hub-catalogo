import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const react = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

function load(path, modules = {}, globals = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: name => {
      if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
      return modules[name];
    },
    ...globals,
  });
  return exports;
}

const permissions = load('../src/lib/used-vehicle-purchase-permissions.ts');
const totals = load('../src/app/acquistiamo-il-tuo-usato/documento/purchase-totals.ts');
const archive = load('../src/lib/used-vehicle-purchase-archive.ts');
const cases = [
  [{ role: 'admin', roleData: null, isLoading: false }, true],
  [{ role: 'seller', roleData: { sellerType: ' hub ' }, isLoading: false }, true],
  [{ role: 'seller', roleData: { sellerType: 'EXPRESS' }, isLoading: false }, false],
  [{ role: 'seller', roleData: { sellerType: 'standard' }, isLoading: false }, false],
  [{ role: 'agent', roleData: { sellerType: 'HUB' }, isLoading: false }, false],
  [{ role: null, roleData: null, isLoading: false }, false],
  [{ role: 'admin', roleData: null, isLoading: true }, false],
];

function loadComponent(path, state, { print = () => {}, values = {}, declarations = {}, onButton = () => {}, printFields = [], onFetch = () => {}, fetchResult = { ok: true, json: async () => ({ ok: true }) } } = {}) {
  let stateIndex = 0;
  const states = [values, declarations, true, '', false, ''];
  const modules = {
    react: { ...react, useState: () => [states[stateIndex++ % states.length], () => {}] },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'next/image': { default: ({ priority, ...props }) => react.createElement('img', props) },
    'next/link': { default: ({ children, href }) => react.createElement('a', { href }, children) },
    'lucide-react': new Proxy({}, { get: () => () => null }),
    '@/components/ui/button': { Button: props => { onButton(props); return props.children; } },
    '@/components/ui/checkbox': { Checkbox: ({ onCheckedChange, ...props }) => react.createElement('input', { ...props, type: 'checkbox', onChange: () => {} }) },
    '@/components/ui/input': { Input: props => react.createElement('input', props) },
    '@/components/ui/textarea': { Textarea: props => react.createElement('textarea', props) },
    '@/components/ui/label': { Label: props => react.createElement('label', props) },
    '@/firebase': { useUserRole: () => state, useAuth: () => ({ currentUser: { getIdToken: async () => 'test-token' } }) },
    '@/lib/used-vehicle-purchase-permissions': permissions,
    '@/lib/used-vehicle-purchase-archive': archive,
    '@/lib/branding': load('../src/lib/branding.ts'),
    '@/lib/site': { buildMetadata: () => ({}) },
    './purchase-document-link': { PurchaseDocumentLink: () => react.createElement('a', { href: '/acquistiamo-il-tuo-usato/documento' }, 'Documento acquisto veicolo') },
    './stato-uso-sheet': { StatoUsoSheet: () => null },
    './purchase-totals': totals,
    'html2canvas': { default: async () => ({ toDataURL: () => 'data:image/jpeg;base64,AA==' }) },
    jspdf: { jsPDF: class { addImage() {} addPage() {} output() { return new Blob(['fake-pdf']); } } },
  };
  return load(path, modules, {
    window: { print },
    document: { querySelector: () => ({ scrollHeight: 100, clientHeight: 100 }), querySelectorAll: () => printFields },
    Blob, FormData, fetch: async (url, options) => { onFetch(url, options); return fetchResult; }, console,
  });
}

test('the purchase document link is at the beginning of the page', () => {
  const { default: Page } = loadComponent('../src/app/acquistiamo-il-tuo-usato/page.tsx', cases[0][0]);
  const html = renderToStaticMarkup(react.createElement(Page));
  assert.ok(html.indexOf('Documento acquisto veicolo') >= 0);
  assert.ok(html.indexOf('Documento acquisto veicolo') < html.indexOf('<h1'));
});

test('only admin and HUB sellers see the document link and access the page', () => {
  for (const [state, allowed] of cases) {
    const { PurchaseDocumentLink } = loadComponent('../src/app/acquistiamo-il-tuo-usato/purchase-document-link.tsx', state);
    const { default: Document } = loadComponent('../src/app/acquistiamo-il-tuo-usato/documento/page.tsx', state);
    const link = renderToStaticMarkup(react.createElement(PurchaseDocumentLink));
    const page = renderToStaticMarkup(react.createElement(Document));
    assert.equal(link.includes('/acquistiamo-il-tuo-usato/documento'), allowed);
    assert.equal(page.includes('Contratto d&#x27;acquisto'), allowed);
    if (!allowed && !state.isLoading) assert.match(page, /Accesso riservato/);
    if (state.isLoading) assert.match(page, /Caricamento/);
  }
});

test('the draft contains the requested fields, declarations and printable values', () => {
  const { default: Document } = loadComponent(
    '../src/app/acquistiamo-il-tuo-usato/documento/page.tsx',
    cases[0][0],
    { values: { nome: 'Mario', dataNascita: '1990-02-14', km: '12345', iban: 'IT00TEST', iva40: '150.00', telaio: 'TEST123', noteContratto: 'Nota di prova', luogo: 'Torino', dataDocumento: '2026-11-27' } }
  );
  const html = renderToStaticMarkup(react.createElement(Document));
  for (const name of ['nome', 'cognome', 'dataNascita', 'codiceFiscale', 'indirizzo', 'telefono', 'email',
    'marca', 'modello', 'targa', 'telaio', 'immatricolazione', 'kw', 'colore', 'km',
    'importoNetto', 'iva22', 'iva40', 'iva60', 'minivoltura', 'totaleCliente', 'costoHub', 'iban', 'noteContratto', 'luogo', 'dataDocumento']) {
    assert.match(html, new RegExp(`name="${name}"`));
  }
  for (const value of ['Mario', '14/02/1990', '12345', 'IT00TEST', '150.00', 'TEST123', 'Nota di prova', 'Torino', '27/11/2026']) {
    assert.ok(html.includes(`>${value}</dd>`), `missing printable value: ${value}`);
  }
  assert.match(html, /Logo HUB/);
  assert.match(html, /HUB srl/);
  assert.match(html, /12512480017/);
  assert.doesNotMatch(html, /Anteprima prima pagina/);
  assert.doesNotMatch(html, /Causale/);
  assert.match(html, /Firma intestatario/);
  assert.match(html, /Firma acquirente \(HUB\)/);
  assert.match(html, /reale percorrenza del veicolo/);
  assert.match(html, /ipoteche, fermi amministrativi e vizi occulti/);
  assert.match(html, /IBAN indicato è a lui intestato/);
  assert.match(html, /PDF viene salvato in VETTURE ACQUISTATE/);
});

test('totals add net, all IVA amounts and minivoltura exactly in cents', () => {
  const amounts = totals.calculatePurchaseTotals({
    importoNetto: '10000.10', iva22: '0.20', iva40: '100.35', iva60: '25.05', minivoltura: '150.99',
  });
  assert.equal(amounts.totaleCliente, '10125.70');
  assert.equal(amounts.costoHub, '10276.69');
  assert.equal(amounts.invalidFields.length, 0);
  assert.equal(totals.calculatePurchaseTotals({}).totaleCliente, '');
  assert.equal(totals.calculatePurchaseTotals({ importoNetto: '0' }).costoHub, '0.00');
  assert.equal(totals.calculatePurchaseTotals({ minivoltura: '30' }).costoHub, '30.00');
  assert.equal(totals.calculatePurchaseTotals({ importoNetto: '9007199254740993.99', iva60: '0.01' }).totaleCliente, '9007199254740994.00');
  assert.equal(totals.calculatePurchaseTotals({ importoNetto: '1.234' }).invalidFields[0], 'importoNetto');
  assert.equal(totals.calculatePurchaseTotals({ iva22: '-1' }).invalidFields[0], 'iva22');
});

test('calculated totals are read-only and appear in the printable document', () => {
  const { default: Document } = loadComponent(
    '../src/app/acquistiamo-il-tuo-usato/documento/page.tsx',
    cases[0][0],
    { values: { importoNetto: '100', iva60: '22', minivoltura: '10' } }
  );
  const html = renderToStaticMarkup(react.createElement(Document));
  assert.match(html, /id="totaleCliente"[^>]*readOnly=""[^>]*value="122\.00"/);
  assert.match(html, /id="costoHub"[^>]*readOnly=""[^>]*value="132\.00"/);
  assert.match(html, />122\.00<\/dd>/);
  assert.match(html, />132\.00<\/dd>/);
  assert.match(html, /IVA 60%/);
  assert.doesNotMatch(html, /IVA 20%/);
});

test('declarations are independently checkable and their state appears in print', () => {
  const { default: Document } = loadComponent(
    '../src/app/acquistiamo-il-tuo-usato/documento/page.tsx',
    cases[0][0],
    { declarations: { chilometri: true, intestazioneIban: true } }
  );
  const html = renderToStaticMarkup(react.createElement(Document));
  assert.match(html, /id="chilometri"[^>]*checked=""/);
  assert.doesNotMatch(html, /id="statoVeicolo"[^>]*checked=""/);
  assert.match(html, /id="intestazioneIban"[^>]*checked=""/);
  assert.equal((html.match(/print:block">X<\/span>/g) || []).length, 2);
  assert.equal((html.match(/print:block"><\/span>/g) || []).length, 1);
  assert.equal((html.match(/aria-label="Selezionato">X<\/span>/g) || []).length, 2);
  assert.equal((html.match(/aria-label="Non selezionato"><\/span>/g) || []).length, 1);
  assert.ok(html.indexOf('Totale da saldare al cliente') < html.indexOf('Coordinate bancarie del cliente'));
});

test('printing saves the draft before invoking the browser print dialog', async () => {
  let printed = false;
  let printButton;
  let request;
  const { default: Document } = loadComponent(
    '../src/app/acquistiamo-il-tuo-usato/documento/page.tsx',
    cases[0][0],
    {
      print: () => { printed = true; },
      values: { targa: 'AB123CD' },
      onButton: props => { if (props.onClick) printButton = props; },
      onFetch: (url, options) => { request = { url, options }; },
    }
  );
  renderToStaticMarkup(react.createElement(Document));
  assert.ok(printButton);
  await printButton.onClick();
  assert.equal(printed, true);
  assert.equal(request.url, '/api/used-vehicle-purchases');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers.Authorization, 'Bearer test-token');
  assert.equal(request.options.body.get('plate'), 'AB123CD');
});

test('printing stops when saving fails', async () => {
  let printed = false;
  let printButton;
  const { default: Document } = loadComponent(
    '../src/app/acquistiamo-il-tuo-usato/documento/page.tsx', cases[0][0],
    { values: { targa: 'AB123CD' }, print: () => { printed = true; },
      onButton: props => { if (props.onClick) printButton = props; },
      fetchResult: { ok: false, json: async () => ({ error: 'Errore test' }) } }
  );
  renderToStaticMarkup(react.createElement(Document));
  await printButton.onClick();
  assert.equal(printed, false);
});

test('plate lookup uses one deterministic id for equivalent plates', () => {
  assert.equal(archive.purchaseDocumentId(' ab 123-cd '), 'acquisto-usato-ab123cd');
  assert.equal(archive.purchaseDocumentId('AB_123CD'), 'acquisto-usato-ab123cd');
  assert.equal(archive.purchaseDocumentId('AB12'), null);
  assert.equal(archive.purchaseDocumentId('AB/123CD'), null);
});

test('printing stops if a condition sheet field would be clipped', () => {
  let printed = false;
  let printButton;
  const field = { style: { display: '' }, scrollHeight: 40, clientHeight: 10, scrollWidth: 10, clientWidth: 10, dataset: { fieldLabel: 'Note' } };
  const { default: Document } = loadComponent(
    '../src/app/acquistiamo-il-tuo-usato/documento/page.tsx',
    cases[0][0],
    { print: () => { printed = true; }, onButton: props => { if (props.onClick) printButton = props; }, printFields: [field] }
  );
  renderToStaticMarkup(react.createElement(Document));
  printButton.onClick();
  assert.equal(printed, false);
  assert.equal(field.style.display, '');
});

test('invalid amounts prevent printing', () => {
  let printed = false;
  let printButton;
  const { default: Document } = loadComponent(
    '../src/app/acquistiamo-il-tuo-usato/documento/page.tsx',
    cases[0][0],
    {
      values: { importoNetto: '3.001' },
      print: () => { printed = true; },
      onButton: props => { if (props.onClick) printButton = props; },
    }
  );
  const html = renderToStaticMarkup(react.createElement(Document));
  assert.match(html, /al massimo due cifre decimali/);
  printButton.onClick();
  assert.equal(printed, false);
});

test('the condition sheet carries over the owner and vehicle data', () => {
  const { StatoUsoSheet } = load('../src/app/acquistiamo-il-tuo-usato/documento/stato-uso-sheet.tsx', {
    react: { ...react, useEffect() {}, useRef: () => ({ current: null }), useState: initial => [initial, () => {}] },
    'react/jsx-runtime': require('react/jsx-runtime'),
  });
  const html = renderToStaticMarkup(react.createElement(StatoUsoSheet, {
    purchase: { nome: 'Mario', cognome: 'Rossi', marca: 'Fiat', modello: 'Panda', colore: 'Blu', targa: 'AB123CD', telaio: 'TEST123', km: '12000', luogo: 'Torino', dataDocumento: '2026-11-27' },
    onReadyChange() {},
  }));
  for (const [label, value] of [
    ['Marca e modello', 'Fiat Panda'], ['Proprietario', 'Mario Rossi'], ['Colore', 'Blu'],
    ['Targa', 'AB123CD'], ['Telaio', 'TEST123'], ['Chilometri', '12000'], ['Km al contratto', '12000'],
    ['Luogo stato d’uso', 'Torino'], ['Data stato d’uso', '27/11/2026'],
  ]) {
    assert.match(html, new RegExp(`aria-label="${label}"[^>]*readOnly=""[^>]*value="${value}"`));
  }
  assert.match(html, /aria-label="Note aggiuntive stato d’uso"/);
  assert.doesNotMatch(html, /aria-label="Valore 4ruote"/);
  assert.doesNotMatch(html, /aria-label="Valore di ritiro da contratto"/);
  assert.match(html, /Firma intestatario/);
  assert.match(html, /Firma acquirente \(HUB\)/);
  assert.match(html, /aria-label="Doppia chiave"/);
  assert.match(html, /Schema danni/);
});
