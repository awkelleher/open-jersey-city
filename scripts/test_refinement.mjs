// Run against a production build. Inject failures only into this browser page.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { preview } from 'vite';

const out = resolve('test-results/refinement');
mkdirSync(out + '/tmp', { recursive: true });
process.env.TMPDIR = out + '/tmp';
process.env.PLAYWRIGHT_BROWSERS_PATH = '0';
const { chromium } = await import('playwright');
const browser = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
let server;
try {
  server = await preview({ preview: { host: '127.0.0.1', port: 4181 }, logLevel: 'warn' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let construction = 0, trees = 0, buildings = 0;
  await page.route('**/construction.json', route => ++construction <= 4
    ? route.fulfill({ status: 502, body: '' }) : route.continue());
  await page.route('**/trees.json', route => ++trees === 1
    ? route.fulfill({ status: 404, body: '' }) : route.continue());
  await page.route('**/buildings.json', route => { buildings++; return route.continue(); });
  await page.goto(server.resolvedUrls.local[0]);
  const wait = fn => page.waitForFunction(fn, null, { timeout: 120000 });
  await wait(() => window.ob?.progress().failedStage === 'streets');
  const first = await page.evaluate(() => window.ob.progress());
  console.log(first);
  assert.equal(construction, 4);
  assert.match(first.error, /502/);
  assert(first.percent > 0 && first.percent < 30);
  const hud = page.locator('#refine-status');
  await hud.screenshot({ path: out + '/desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await hud.screenshot({ path: out + '/portrait.png' });
  assert.equal((await hud.boundingBox()).width, 366);
  await page.locator('#retry-refinement').click();
  assert((await page.evaluate(() => window.ob.progress())).percent >= first.percent);
  await wait(() => window.ob.progress().failedStage === 'trees');
  assert.equal(trees, 1);
  assert.equal(await page.evaluate(() => window.ob.progress().percent), 65);
  await page.locator('#dismiss-refinement').click();
  assert(await hud.isHidden());
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => {
    window.savedBuildings = window.ob.buildings;
    window.ob.retryRefinement();
    window.ob.retryRefinement();
  });
  await wait(() => window.ob.fullReady);
  assert(await hud.isHidden());
  assert.deepEqual([construction, buildings, trees], [5, 1, 2]);
  assert(await page.evaluate(() => window.savedBuildings === window.ob.buildings));
  assert.deepEqual(await page.evaluate(() => window.ob.progress()),
    { percent: 100, stage: 'full', failedStage: null, error: null });
  assert.deepEqual(errors, []);
  console.log(await page.evaluate(() => {
    const { renderer, sun } = window.ob._three;
    return { ...window.ob.stats(), elevation: window.ob.sunState().elevation,
      pixelRatio: renderer.getPixelRatio(), shadowMap: sun.shadow.mapSize.x,
      preserveDrawingBuffer: renderer.getContext().getContextAttributes().preserveDrawingBuffer };
  }));
} finally {
  await browser.close();
  await server?.close();
}
