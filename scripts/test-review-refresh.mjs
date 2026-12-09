import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');

function load(path, modules = {}, globals = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, URL, AbortSignal, console,
    require: name => name in modules ? modules[name] : require(name),
    ...globals,
  });
  return exports;
}

const fallback = { profileUrl: 'https://example.test/review', averageRating: null, totalReviews: null, reviews: [] };
const scoutData = { props: { pageProps: { dealerInfoPage: { ratings: { ratingStars: 5, reviewCount: 0, reviews: [] } } } } };
const rating = '<script type="application/ld+json">{"@type":"LocalBusiness","aggregateRating":{"ratingValue":4.8,"reviewCount":2}}</script>';
const review = (author, date, oldStyle = false) => oldStyle
  ? `<div class="space-1"><div><p class="fw-bold mb-0">5,0</p></div><p class="fw-bold mb-1">${author}<span>- ${date}</span></p><p class="mb-3">Testo di prova</p></div>`
  : `<div class="py-8"><div><p class="font-bold mb-0">5,0</p></div><p class="font-bold mb-1">${author}<span>- ${date}</span></p><p class="mb-4">Testo di prova</p></div>`;

function reviewModule({ live = null, failSecondPage = false } = {}) {
  const errors = [];
  const fetch = async input => {
    const url = new URL(input);
    if (url.hostname === 'www.autoscout24.it') {
      return { ok: true, text: async () => `<script id="__NEXT_DATA__">${JSON.stringify(scoutData)}</script>` };
    }
    if (url.searchParams.get('pagina') === '2') {
      if (failSecondPage) throw new Error('test network failure');
      return { ok: true, text: async () => review('Secondo', '01.11.2026', true) };
    }
    return { ok: true, text: async () => `${rating}${review('Primo', '25.11.2026')}<a href="?pagina=2">2</a>` };
  };
  const { getReviewSources } = load('../src/lib/server/reviews.ts', {
    '@/lib/google-reviews': { fallbackGoogleReviewsConfig: fallback, fetchGoogleReviewsFromPlacesApi: async () => live },
  }, { fetch, console: { error: (...args) => errors.push(args) } });
  return { getReviewSources, errors };
}

test('refresh reads current and legacy review markup including later pages', async () => {
  const { getReviewSources } = reviewModule();
  const sources = await getReviewSources();
  const google = sources.find(source => source.name === 'Google');
  assert.equal(google.config.totalReviews, 2);
  assert.equal(google.config.averageRating, 4.8);
  assert.equal(google.config.reviews.length, 2);
  assert.equal(google.config.reviews[0].authorName, 'Primo');
  assert.equal(google.config.reviews[1].publishedAt, '2026-11-01');
  assert.ok(google.archiveUrl);
});

test('live Google data remains live even when its profile URL is the fallback URL', async () => {
  const live = { ...fallback, averageRating: 4.7, totalReviews: 10, reviews: [{ authorName: 'Google', rating: 5, text: 'Test', publishedAt: '2026-11-30' }] };
  const { getReviewSources } = reviewModule({ live });
  const google = (await getReviewSources()).find(source => source.name === 'Google');
  assert.equal(google.config.totalReviews, 10);
  assert.equal(google.config.reviews.length, 3);
  assert.equal(google.config.reviews[0].authorName, 'Google');
});

test('a later archive page failure is logged and preserves available reviews', async () => {
  const { getReviewSources, errors } = reviewModule({ failSecondPage: true });
  const google = (await getReviewSources()).find(source => source.name === 'Google');
  assert.equal(google.config.totalReviews, 2);
  assert.equal(google.config.reviews.length, 1);
  assert.equal(errors.length, 1);
});

test('Google Places failure is logged and does not invent review counts', async () => {
  const errors = [];
  const { getGoogleReviewsConfig } = load('../src/lib/google-reviews.ts', {}, {
    process: { env: { GOOGLE_PLACES_API_KEY: 'test', GOOGLE_PLACES_PLACE_ID: 'test' } },
    fetch: async () => ({ ok: false, status: 403 }),
    console: { error: (...args) => errors.push(args), warn() {} },
  });
  const config = await getGoogleReviewsConfig();
  assert.equal(config.totalReviews, null);
  assert.equal(config.reviews.length, 0);
  assert.equal(errors.length, 1);
});
