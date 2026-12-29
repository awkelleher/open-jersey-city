#!/usr/bin/env node
// Staged loading on a slow phone, and recovery from failed downloads.
//   npm run build && npm run test:loading
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { preview } from 'vite';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= '0';
const { chromium, devices } = await import('playwright');
const { counts } = JSON.parse(readFileSync('public/data/meta.json', 'utf8'));
mkdirSync('test-results', { recursive: true });
const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const server = await preview({ preview: { host: '127.0.0.1', port: 4181, strictPort: true }, logLevel: 'warn' });
const url = 'http://127.0.0.1:4181/';

async function slowPhone() {
  const page = await browser.newPage({ ...devices['iPhone 14'], viewport: { width: 390, height: 844 } });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: 10e6 / 8, uploadThroughput: 2e6 / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const errors = [], requests = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => { if (!r.ok()) errors.push(r.status() + ' ' + r.url()); });
  page.on('request', (r) => requests.push(r.url().split('/').at(-1)));
  await page.addInitScript(() => {
    window.timings = {};
    (function sample() {
      const o = window.ob;
      if (o && !(o.stage in window.timings)) window.timings[o.stage] = Math.round(performance.now());
      if (!o?.ready) requestAnimationFrame(sample);
    })();
  });
  await page.goto(url);
  const wait = (fn) => page.waitForFunction(fn, null, { timeout: 120_000 });
  await wait(() => window.ob?.coarseReady);
  const firstFiles = [...new Set(requests.filter((f) => /\.(json|bin)$/.test(f)))];
  await wait(() => window.ob.fullReady && window.ob.ready && window.timings.full);
  const timings = await page.evaluate(() => window.timings);
  assert.deepEqual(Object.keys(timings), ['coarse', 'streets', 'buildings', 'trees', 'objects', 'full']);
  assert(!requests.includes('parcels.json'), 'tax lots wait until they are asked for');
  await wait(() => window.ob.aerial());
  assert(requests.includes('ground_ortho_2k.jpg') && !requests.includes('ground_ortho.jpg'), 'a phone loads the small ground image');
  assert(firstFiles.includes('buildings_coarse.json'));
  assert.equal(await page.evaluate(() => window.ob.world.buildings.length), counts.buildings);
  assert(await page.evaluate(() => !window.ob._three.scene.getObjectByName('coarse-buildings')), 'the first sketch is removed');
  await page.evaluate(() => window.ob.setMode('xray'));
  await wait(() => window.ob.world.parcels.length === window.ob.world.meta.counts.parcels);
  assert.equal(requests.filter((f) => f === 'parcels.json').length, 1);
  assert.deepEqual(errors, []);
  return `Slow phone (10 Mbit/s, CPU slowed 4x), ms from navigation: ${JSON.stringify(timings)}`;
}

async function failedDownloads() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let places = 0, buildings = 0;
  await page.route('**/places.json', (r) => (++places <= 4 ? r.fulfill({ status: 502, body: '' }) : r.continue()));
  await page.route('**/buildings.json', (r) => (++buildings === 1 ? r.fulfill({ status: 404, body: '' }) : r.continue()));
  await page.goto(url);
  const wait = (fn) => page.waitForFunction(fn, null, { timeout: 60_000 });
  await wait(() => window.ob?.progress().failedStage === 'streets');
  const first = await page.evaluate(() => window.ob.progress());
  assert.equal(places, 4);
  assert.match(first.error, /502/);
  assert(first.percent > 0 && first.percent < 30);
  const hud = page.locator('#refine-status');
  assert(await hud.isVisible());
  await page.locator('#retry-refinement').click();
  await wait(() => window.ob.progress().failedStage === 'buildings');
  assert.equal(buildings, 1);
  await page.locator('#dismiss-refinement').click();
  assert(await hud.isHidden());
  await page.evaluate(() => { window.ob.retryRefinement(); window.ob.retryRefinement(); });
  await wait(() => window.ob.fullReady);
  assert.deepEqual([places, buildings], [5, 2], 'finished files are not fetched again');
  assert.deepEqual(await page.evaluate(() => window.ob.progress()), { percent: 100, stage: 'full', failedStage: null, error: null });
  assert.deepEqual(errors, []);
  return 'Failed downloads: reported, retried and recovered.';
}
try {
  for (const line of await Promise.all([slowPhone(), failedDownloads()])) console.log(line);
} finally {
  await browser.close();
  await server.close();
}
