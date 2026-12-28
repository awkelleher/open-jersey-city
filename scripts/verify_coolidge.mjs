import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright';

const outDir = new URL('../verify-coolidge/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

const server = await preview({ preview: { port: 43975, host: '127.0.0.1' } });
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-unsafe-swiftshader'] });
const errors = [];
const report = { modes: {}, bikeCurb: {}, bikeTracks: {}, doubleTap: {}, errors };

async function open(phone = false) {
  const page = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    hasTouch: phone,
    isMobile: phone,
  });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => {
    if (m.type() === 'error' || (m.type() === 'warning' && /webgl|three|shader/i.test(m.text()))) {
      errors.push(m.type() + ': ' + m.text());
    }
  });
  page.on('response', r => { if (r.status() >= 400) errors.push('http ' + r.status() + ': ' + r.url()); });
  await page.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.ob?.ready && ob.ride?.models?.jet?.children?.length > 0, null, { timeout: 120000 });
  await page.evaluate(() => { ob.setSun('summer', 660); ob.setLayer('construction', false); });
  await page.waitForTimeout(400);
  return page;
}

async function shot(page, name) {
  await page.waitForTimeout(350);
  await page.screenshot({ path: outDir + name + '.png' });
  console.log('SHOT:', name + '.png');
}

try {
  // ---------------- DESKTOP TESTS ----------------
  const page = await open(false);

  // 1. Verify all 4 activity modes start at Coolidge Corner (Harvard & Beacon ~ 1570.9, 1972.5)
  for (const mode of ['walk', 'bike', 'drive', 'jet']) {
    await page.click('nav.modes button[data-mode="atlas"]');
    await page.waitForTimeout(250);
    // Pan atlas away first to prove clicking mode STILL starts at Coolidge Corner!
    await page.evaluate(() => ob.jumpTo(425, 1658, 600, 200, 40));
    await page.waitForTimeout(200);
    await page.click(`nav.modes button[data-mode="${mode}"]`);
    await page.waitForTimeout(600);
    const pos = await page.evaluate((m) => {
      if (m === 'walk') {
        const p = ob._three.camera.position;
        return { x: +p.x.toFixed(1), y: +(-p.z).toFixed(1), z: +p.y.toFixed(2) };
      }
      return { x: +ob.ride.x.toFixed(1), y: +ob.ride.y.toFixed(1), z: +ob.ride.z.toFixed(2), h: +ob.ride.headingDeg().toFixed(0) };
    }, mode);
    const dist = Math.hypot(pos.x - 1570.9, pos.y - 1972.5);
    report.modes[mode] = { ...pos, distFromHarvardBeacon: +dist.toFixed(1) };
    console.log(`MODE ${mode} start:`, report.modes[mode]);
    assert(dist < 60, `Expected ${mode} to start at Coolidge Corner (within 60m of 1570.9, 1972.5), got dist=${dist}`);
    await shot(page, `01-start-${mode}`);
  }

  // 2. Storefronts & S.S. Pierce turret (street-level looking at S.S. Pierce & Harvard St)
  await page.evaluate(() => {
    ob.walkAt(1560, 1955, 325);
  });
  await page.waitForTimeout(500);
  await shot(page, '02-coolidge-pierce-turret');

  // 3. Coolidge Corner Theatre marquee & Upper Crust Pizza
  await page.evaluate(() => {
    ob.walkAt(1505, 2012, 240);
  });
  await page.waitForTimeout(500);
  await shot(page, '03-coolidge-theatre-pizza');

  // 4. Sidewalks, granite curbs, parked cars & parking zones along Harvard St / Beacon St
  await page.evaluate(() => {
    ob.walkAt(1552, 2028, 170);
  });
  await page.waitForTimeout(500);
  await shot(page, '04-sidewalks-parked-cars');

  // 5. Bike curb collision test: start bike on Harvard St, turn straight toward curb, pedal 2.5s
  await page.click('nav.modes button[data-mode="atlas"]');
  await page.waitForTimeout(200);
  await page.click('nav.modes button[data-mode="bike"]');
  await page.waitForTimeout(400);
  // Aim perpendicular into the right curb
  const curbStart = await page.evaluate(() => {
    ob.ride.heading += Math.PI / 2;
    return { x: ob.ride.x, y: ob.ride.y, h: ob.ride.heading };
  });
  await page.keyboard.down('w');
  await page.waitForTimeout(2200);
  await page.keyboard.up('w');
  const curbEnd = await page.evaluate(() => ({
    x: +ob.ride.x.toFixed(2),
    y: +ob.ride.y.toFixed(2),
    h: +ob.ride.heading.toFixed(2),
    spd: +(ob.ride.hud?.speedKmh ?? 0).toFixed(1),
  }));
  const curbMoved = Math.hypot(curbEnd.x - curbStart.x, curbEnd.y - curbStart.y);
  report.bikeCurb = { start: curbStart, end: curbEnd, movedMeters: +curbMoved.toFixed(2) };
  console.log('BIKE CURB TEST:', report.bikeCurb);
  await shot(page, '05-bike-at-curb');

  // 6. Bike train tracks test: place bike on Beacon St eastbound right beside Green Line tracks and pedal straight across tracks
  await page.evaluate(() => {
    ob.rideAt('bike', 1510, 1955, 330);
  });
  await page.waitForTimeout(400);
  const trackStart = await page.evaluate(() => ({ x: ob.ride.x, y: ob.ride.y, z: ob.ride.z }));
  await page.keyboard.down('w');
  const zSamples = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(200);
    zSamples.push(await page.evaluate(() => ({ x: +ob.ride.x.toFixed(1), y: +ob.ride.y.toFixed(1), z: +ob.ride.z.toFixed(2) })));
  }
  await page.keyboard.up('w');
  const trackEnd = zSamples[zSamples.length - 1];
  const trackMoved = Math.hypot(trackEnd.x - trackStart.x, trackEnd.y - trackStart.y);
  const maxZJump = zSamples.reduce((m, s, i) => i === 0 ? 0 : Math.max(m, Math.abs(s.z - zSamples[i-1].z)), 0);
  report.bikeTracks = { start: trackStart, end: trackEnd, movedMeters: +trackMoved.toFixed(2), maxZJump: +maxZJump.toFixed(2) };
  console.log('BIKE TRACKS TEST:', report.bikeTracks);
  await shot(page, '06-bike-at-tracks');

  // 7. Brookline Village storefronts (check varied interiors & awnings)
  await page.evaluate(() => {
    ob.walkAt(1778, 1055, 290);
  });
  await page.waitForTimeout(500);
  await shot(page, '07-brookline-village');

  // 8. Coolidge Corner Atlas overview showing sidewalks, parked cars, S.S. Pierce turret
  await page.click('nav.modes button[data-mode="atlas"]');
  await page.waitForTimeout(300);
  await page.evaluate(() => ob.jumpTo(1555, 1985, 145, 325, 32));
  await page.waitForTimeout(500);
  await shot(page, '08-coolidge-overview');

  await page.close();

  // ---------------- PHONE EMULATION (390x844) TESTS ----------------
  const phone = await open(true);
  await phone.click('#travel button[data-mode="bike"]');
  await phone.waitForTimeout(700);
  await shot(phone, '09-phone-bike-coolidge');

  // Double-tap zoom test (before & after)
  const before = await phone.evaluate(() => ({
    scale: window.visualViewport?.scale ?? 1,
    innerW: window.innerWidth,
    fov: ob._three.camera.fov,
    camY: +ob._three.camera.position.y.toFixed(2),
  }));
  await shot(phone, '10-phone-doubletap-before');

  // Simulate rapid double-tap on the canvas & HUD
  await phone.touchscreen.tap(195, 420);
  await phone.waitForTimeout(90);
  await phone.touchscreen.tap(195, 420);
  await phone.waitForTimeout(450);

  const after = await phone.evaluate(() => ({
    scale: window.visualViewport?.scale ?? 1,
    innerW: window.innerWidth,
    fov: ob._three.camera.fov,
    camY: +ob._three.camera.position.y.toFixed(2),
  }));
  await shot(phone, '11-phone-doubletap-after');
  report.doubleTap = { before, after };
  console.log('PHONE DOUBLE-TAP:', report.doubleTap);
  assert.equal(after.scale, 1, 'Expected visualViewport.scale to remain 1 after double-tap');
  assert.equal(after.fov, before.fov, 'Expected camera FOV unchanged after double-tap');

  // Also test phone Walk & Jetpack at Coolidge Corner
  await phone.click('#travel button[data-mode="walk"]');
  await phone.waitForTimeout(500);
  await shot(phone, '12-phone-walk-coolidge');

  await phone.close();
  writeFileSync(outDir + 'report.json', JSON.stringify(report, null, 2));
  console.log('ERRORS COUNT:', errors.length);
  if (errors.length) console.log('ERRORS:', errors);
  assert.equal(errors.length, 0, 'Expected 0 browser/WebGL errors: ' + errors.join('; '));
} finally {
  await browser.close();
  server.httpServer.close();
}
