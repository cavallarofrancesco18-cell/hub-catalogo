import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import * as referral from '../src/lib/seller-referral.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const react = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const source = readFileSync(new URL('../src/components/seller-referral-tracker.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function render(state) {
  let stateIndex = 0;
  const modules = {
    react: {
      ...react,
      useEffect() {},
      useState(initial) {
        const value = stateIndex++ === 0 ? state : typeof initial === 'function' ? initial() : initial;
        return [value, () => {}];
      },
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'next/navigation': { usePathname: () => '/', useSearchParams: () => ({ get: () => 'a'.repeat(43) }) },
    'next/link': { default: ({ children }) => children },
    'lucide-react': { Loader2: props => react.createElement('svg', props) },
    '@/lib/seller-referral': referral,
  };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: name => {
      if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
      return modules[name];
    },
  });
  return renderToStaticMarkup(react.createElement(exports.SellerReferralTracker));
}

test('checking a link shows no verification text', () => {
  const html = render('checking');
  assert.match(html, /aria-label="Caricamento"/);
  assert.doesNotMatch(html, /Verifica del link in corso/);
});

test('expired links still offer renewal', () => {
  const html = render('expired');
  assert.match(html, /Link scaduto/);
  assert.match(html, /Richiedi riconvalida/);
});

test('valid links do not display a verification overlay', () => {
  assert.equal(render('active'), '');
});

function renderVehicleContact(referralState) {
  const vehicleSource = readFileSync(new URL('../src/app/auto/[slug]/components/vehicle-details-client.tsx', import.meta.url), 'utf8');
  const vehicleCompiled = ts.transpileModule(vehicleSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  let stateIndex = 0;
  const passthrough = ({ children }) => children;
  const empty = () => null;
  const modules = {
    react: {
      ...react,
      useEffect() {},
      useMemo: fn => fn(),
      useRef: () => ({ current: null }),
      useState(initial) {
        const value = stateIndex++ === 4 ? referralState : typeof initial === 'function' ? initial() : initial;
        return [value, () => {}];
      },
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'next/navigation': { usePathname: () => '/auto/test' },
    'next/image': { default: empty },
    'next/link': { default: passthrough },
    'lucide-react': new Proxy({}, { get: () => empty }),
    '@/lib/utils': {
      getOrderedVehicleImageUrls: () => [],
      getDirectImageUrl: url => url,
      isFirebaseStorageUrl: () => false,
      getVehicleVideoLabel: () => '',
      formatCurrency: () => '',
      cn: () => '',
    },
    '@/lib/contract-permissions': { canManageContracts: () => false, isContractCreationBlocked: () => false },
    '@/hooks/use-toast': { useToast: () => ({ toast() {} }) },
    '@/lib/seller-referral': referral,
    '@/components/ui/dialog': {
      Dialog: ({ open, children }) => open ? children : null,
      DialogContent: passthrough, DialogHeader: passthrough, DialogTitle: passthrough,
    },
    '@/components/ui/button': { Button: ({ children, disabled, type }) => react.createElement('button', { disabled, type }, children) },
    '@/components/ui/input': { Input: () => null },
  };
  const exports = {};
  vm.runInNewContext(vehicleCompiled, {
    exports,
    require: name => modules[name] ?? new Proxy({}, { get: () => empty }),
    URL,
  });
  return renderToStaticMarkup(react.createElement(exports.VehicleDetailsClient, {
    vehicle: { id: 'car', marca: 'Test', modello: 'Auto', versione: '', stato: 'In vendita', prezzo: 1000 },
    isVehicleContactOpen: true,
    onVehicleContactOpenChange() {},
  }));
}

test('the vehicle form offers seller chat only for a personal link', () => {
  const sellerHtml = renderVehicleContact({ state: 'ready', token: 'a'.repeat(43) });
  assert.match(sellerHtml, /Invia messaggio su WhatsApp/);
  assert.doesNotMatch(sellerHtml, /Richiedi videochiamata WhatsApp/);
  const publicHtml = renderVehicleContact({ state: 'ready', token: null });
  assert.match(publicHtml, /Richiedi videochiamata WhatsApp/);
  assert.doesNotMatch(publicHtml, /Invia messaggio su WhatsApp/);
});

test('the vehicle form does not offer a video call while the referral cannot be read', () => {
  const html = renderVehicleContact({ state: 'error' });
  assert.match(html, /Impossibile verificare il riferimento seller/);
  assert.doesNotMatch(html, /Richiedi videochiamata WhatsApp/);
});
