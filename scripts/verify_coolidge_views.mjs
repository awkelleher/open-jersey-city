import { preview } from 'vite';
import { chromium } from 'playwright';

const outDir = new URL('../verify-coolidge/', import.meta.url).pathname;
const server = await preview({ preview: { port: 43975, host: '127.0.0.1' } });
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-unsafe-swiftshader'] });
const errors = [];

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.ob?.ready && ob.ride?.models?.jet?.children?.length > 0, null, { timeout: 120000 });
  await page.evaluate(() => { ob.setSun('summer', 660); ob.setLayer('construction', false); });
  await page.waitForTimeout(400);

  // Find exact coordinates of Theatre, Upper Crust Pizza, S.S. Pierce tower, and Brookline Village Martin's
  const targets = await page.evaluate(() => {
    const out = {};
    const sf = ob._three.scene.getObjectByName('storefronts');
    if (sf) {
      for (const ch of sf.children) {
        if (ch.name === 'frontage-bldg-369ba636' || ch.name === 'frontage-bldg-d075d258' || ch.name === 'frontage-bldg-ac27b5b2' || ch.name === 'frontage-bldg-f884dc05') {
          out[ch.name] = { x: +ch.position.x.toFixed(1), y: +(-ch.position.z).toFixed(1), rot: +ch.rotation.y.toFixed(2) };
        }
      }
    }
    return out;
  });
  console.log('TARGETS:', targets);

  // 1. S.S. Pierce full building & corner turret (Atlas close oblique view so turret + clock + conical roof + street are all in frame)
  const p = targets['frontage-bldg-369ba636'] || { x: 1554, y: 1978 };
  await page.evaluate(({ x, y }) => {
    ob.jumpTo(x, y, 52, 315, 18);
  }, p);
  await page.waitForTimeout(500);
  await page.screenshot({ path: outDir + '02-coolidge-pierce-turret.png' });
  console.log('SHOT: 02-coolidge-pierce-turret.png');

  // 2. Coolidge Corner Theatre marquee & Upper Crust Pizza (from across Harvard St, facing the marquee & Upper Crust Pizza)
  const th = targets['frontage-bldg-d075d258'] || { x: 1475, y: 2010 };
  const pz = targets['frontage-bldg-ac27b5b2'] || { x: 1490, y: 2025 };
  const mx = (th.x + pz.x) / 2, my = (th.y + pz.y) / 2;
  await page.evaluate(({ x, y }) => {
    ob.jumpTo(x, y, 36, 235, 12);
  }, { x: mx, y: my });
  await page.waitForTimeout(500);
  await page.screenshot({ path: outDir + '03-coolidge-theatre-pizza.png' });
  console.log('SHOT: 03-coolidge-theatre-pizza.png');

  // 3. Brookline Village Harvard St storefronts (facing Martin's / Starbucks / Caffe Nero)
  const bv = targets['frontage-bldg-f884dc05'] || { x: 1782, y: 1060 };
  await page.evaluate(({ x, y }) => {
    ob.jumpTo(x, y, 42, 75, 14);
  }, bv);
  await page.waitForTimeout(500);
  await page.screenshot({ path: outDir + '07-brookline-village.png' });
  console.log('SHOT: 07-brookline-village.png');

  // 4. Coolidge Corner sidewalks + parked cars + parking zones (close oblique along Beacon St & Harvard St)
  await page.evaluate(() => {
    ob.jumpTo(1540, 1965, 58, 250, 22);
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: outDir + '04-sidewalks-parked-cars.png' });
  console.log('SHOT: 04-sidewalks-parked-cars.png');

  await page.close();

  // 5. Phone Walk at Coolidge Corner (clean, no inspector open)
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  phone.on('pageerror', e => errors.push(e.message));
  await phone.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await phone.waitForFunction(() => window.ob?.ready && ob.ride?.models?.jet?.children?.length > 0, null, { timeout: 120000 });
  await phone.evaluate(() => { ob.setSun('summer', 660); ob.setLayer('construction', false); });
  await phone.click('#travel button[data-mode="walk"]');
  await phone.waitForTimeout(600);
  await phone.screenshot({ path: outDir + '12-phone-walk-coolidge.png' });
  console.log('SHOT: 12-phone-walk-coolidge.png');
  await phone.close();

  console.log('ERRORS:', errors.length, errors);
} finally {
  await browser.close();
  server.httpServer.close();
}
