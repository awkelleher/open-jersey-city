// Run after npm run build. Use a real HTTP server so Chromium throttles transfers.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { preview } from 'vite';

const out = resolve('test-results/progressive');
mkdirSync(out + '/tmp', { recursive: true });
process.env.TMPDIR = out + '/tmp';
process.env.PLAYWRIGHT_BROWSERS_PATH = '0';
const { chromium, devices } = await import('playwright');
const browser = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
let server;
try {
  server = await preview({ preview: { host: '127.0.0.1', port: 4179 }, logLevel: 'warn' });
  const page = await browser.newPage({ ...devices['iPhone 14'], viewport: { width: 390, height: 844 },
    hasTouch: true, isMobile: true });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 100, downloadThroughput: 10e6 / 8, uploadThroughput: 2e6 / 8,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const errors = [], requests = [];
  let concurrent = 0, peak = 0;
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  page.on('requestfailed', r => errors.push(r.url() + ' ' + r.failure()?.errorText));
  page.on('response', r => { if (!r.ok()) errors.push(r.status() + ' ' + r.url()); });
  page.on('request', r => {
    requests.push(r.url().split('/').at(-1));
    if (r.url().endsWith('.glb')) peak = Math.max(peak, ++concurrent);
  });
  page.on('requestfinished', r => { if (r.url().endsWith('.glb')) concurrent--; });
  await page.addInitScript(() => {
    window.timings = {};
    function sample() {
      const o = window.ob;
      if (o && !(o.stage in window.timings)) window.timings[o.stage] = performance.now();
      if (!o?.ready) requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  await page.goto(server.resolvedUrls.local[0]);
  const wait = fn => page.waitForFunction(fn, null, { timeout: 180000 });
  await wait(() => window.ob?.coarseReady);
  assert.deepEqual(await page.evaluate(() => {
    const { stage, ready, fullReady, atmosphere, _three } = window.ob;
    return [stage, ready, fullReady, atmosphere.quality, _three.sun.shadow.mapSize.x, _three.renderer.getPixelRatio(),
      _three.scene.getObjectByName('coarse-buildings')?.count, document.querySelector('#loading').classList.contains('done')];
  }), ['coarse', false, false, 'low', 1024, 1, 13703, true]);
  await wait(() => getComputedStyle(document.querySelector('#loading')).opacity === '0');
  const first = await page.evaluate(() => performance.getEntriesByType('resource')
    .filter(e => e.name.includes('/data/') && e.startTime < window.timings.coarse)
    .map(e => e.name.split('/').at(-1)).sort());
  assert.deepEqual(first, ['boundary.json', 'buildings_coarse.json', 'meta.json', 'roads_coarse.json', 'terrain.bin', 'tour.json']);
  await page.screenshot({ path: out + '/coarse.png' });
  await wait(() => window.ob.fullReady && window.ob.ready && window.timings.full);
  const timings = await page.evaluate(() => window.timings);
  console.log('Stage times in ms from navigation', timings);
  assert.deepEqual(Object.keys(timings), ['coarse', 'streets', 'buildings', 'trees', 'full']);
  assert(timings.full > timings.coarse);
  assert(!requests.includes('parcels.json'));
  assert.deepEqual(await page.evaluate(() => {
    const o = window.ob;
    return [o.world.buildings.length, o.world.trees.length, o.world.objects.length,
      !!o._three.scene.getObjectByName('coarse-buildings'), document.querySelector('#refine-status').hidden];
  }), [13703, 16489, 4175, false, true]);
  await page.evaluate(() => {
    const t = window.ob.world.tour.find(t => t.key === 'coolidge');
    window.ob.jumpTo(t.x, t.y, t.dist, t.heading, t.pitch);
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: out + '/full.png' });
  await page.evaluate(() => {
    window.ob.walkAt(1409, 1895, 49);
  });
  await wait(() => {
    const names = new Set();
    window.ob._three.scene.traverse(m => {
      if (m.isInstancedMesh && /^(person_|street_lamp|sidewalk_bench|usps_|bike_rack)/.test(m.name)) names.add(m.name);
    });
    return names.size === 10;
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: out + '/street.png' });
  assert(peak > 0 && peak <= 2);
  await page.evaluate(() => { window.ob.setMode('xray'); window.ob.setLayer('parcels', true); });
  await wait(() => window.ob.world.parcels.length === window.ob.world.meta.counts.parcels);
  assert.equal(requests.filter(f => f === 'parcels.json').length, 1);
  assert.deepEqual(errors, []);
  console.log('No console, page or request errors. Peak simultaneous model downloads:', peak);
} finally {
  await browser.close();
  await server?.close();
}
