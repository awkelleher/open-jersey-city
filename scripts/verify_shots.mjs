// Visual verification for the rigged bike, animated pedestrians and the photorealism pass.
// Usage: npm run build && npx vite preview --port 43971 --strictPort &  then  node scripts/verify_shots.mjs
// Writes full-resolution PNGs to verify-shots/ and fails on page errors or WebGL/three warnings.
process.env.PLAYWRIGHT_BROWSERS_PATH = '0';
import { mkdirSync } from 'node:fs';
const { chromium } = await import('playwright');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:43971/';
const OUT = new URL('../verify-shots/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const only = process.argv[2];
const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-webgl', '--use-angle=metal', '--enable-unsafe-swiftshader'] });
const errors = [];
const report = {};

async function open(opts, hash = '') {
  const context = await browser.newContext(opts);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /webgl|three|shader|fallback|unavailable/i.test(m.text()))) errors.push(m.type() + ': ' + m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push('HTTP ' + r.status() + ' ' + r.url()); });
  await page.goto(BASE + hash);
  await page.waitForFunction(() => window.ob?.ready, null, { timeout: 180000 });
  await page.evaluate(() => { ob.setSun('summer', 930); });
  return { context, page };
}
const tour = (page, key) => page.evaluate((k) => { const t = ob.world.tour.find((t) => t.key === k); return [t.x, t.y, t.heading]; }, key);
const settle = (page, ms = 2500) => page.waitForTimeout(ms);
async function waitPeople(page, n = 4) {
  await page.waitForFunction((n) => (ob.objects?.people.debug().actors.length ?? 0) >= n, n, { timeout: 90000 }).catch(() => {});
}
async function trafficOn(page) {
  await page.evaluate(() => { const b = document.querySelector('#traffic-on'); if (b && !b.checked) b.click(); });
}
async function laneCheck(page) {
  // every simulated car within 120 m of the camera: distance from its road centreline vs the road half-width
  return page.evaluate(() => {
    const t = ob.traffic; if (!t) return null;
    const cam = ob._three.camera.position, m = t.mesh.matrixWorld.clone(), e = m.elements;
    let n = 0, out = 0, worst = 0;
    for (let i = 0; i < t.mesh.count; i++) {
      t.mesh.getMatrixAt(i, m);
      const c = { x: e[12], y: -e[14] };
      if (Math.hypot(c.x - cam.x, c.y + cam.z) > 120) continue;
      const near = ob.roadNet.nearest(c.x, c.y, 30, (s) => s.drive);
      if (!near) continue;
      n++;
      const excess = near.dist - near.seg.halfW;
      worst = Math.max(worst, excess);
      if (excess > 0.2) out++;
    }
    return { cars: n, outsideRoad: out, worstExcessM: +worst.toFixed(2) };
  });
}
const want = (name) => !only || only.split(',').includes(name);

try {
  const desktop = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };
  if (want('drive') || want('bike') || want('walk') || want('village')) {
    const { context, page } = await open(desktop);
    if (want('drive')) {
      const [x, y, h] = await tour(page, 'coolidge');
      await trafficOn(page);
      await page.evaluate(([x, y, h]) => ob.rideAt('drive', x, y, h), [x, y, h]);
      await settle(page, 4000);
      await page.screenshot({ path: OUT + '1-coolidge-drive.png' });
      report.drive = { stats: await page.evaluate(() => ob.stats()), lanes: await laneCheck(page) };
    }
    if (want('bike')) {
      const [x, y, h] = await tour(page, 'coolidge');
      await page.evaluate(([x, y, h]) => ob.rideAt('bike', x, y, h), [x, y, h]);
      // pedal for a moment so the wheels, crank and legs are mid-stroke, then coast
      await page.keyboard.down('KeyW'); await page.waitForTimeout(1600); await page.keyboard.up('KeyW');
      await page.waitForFunction(() => ob._three.scene.getObjectByName('WheelFront') != null, null, { timeout: 30000 });
      await settle(page, 600);
      await page.screenshot({ path: OUT + '2-coolidge-bike.png' });
      report.bike = await page.evaluate(() => {
        const s = ob._three.scene, f = s.getObjectByName('WheelFront'), c = s.getObjectByName('Crank');
        return { rigged: !!ob.ride.models.bike.getObjectByProperty('isSkinnedMesh', true), wheelRotX: +f.rotation.x.toFixed(2), crankRotX: +c.rotation.x.toFixed(2), stats: ob.stats() };
      });
      // side view of the bicycle: drag the chase camera round
      await page.mouse.move(640, 400); await page.mouse.down(); await page.mouse.move(640 + 330, 420, { steps: 8 }); await page.mouse.up();
      await settle(page, 300);
      await page.screenshot({ path: OUT + '2b-coolidge-bike-side.png' });
    }
    if (want('walk')) {
      await page.evaluate(() => ob.walkAt(1493.9, 1121.8, 57));
      await waitPeople(page, 6);
      await settle(page, 2500);
      const a = await page.evaluate(() => ob.objects.people.debug());
      await page.screenshot({ path: OUT + '3a-walk-people.png' });
      await page.waitForTimeout(1500);
      const b = await page.evaluate(() => ob.objects.people.debug());
      await page.screenshot({ path: OUT + '3b-walk-people-1.5s.png' });
      const moved = a.actors.map((p, i) => ({ type: p.type, walking: p.walking, moved: +Math.hypot(b.actors[i].x - p.x, b.actors[i].y - p.y).toFixed(2) }));
      report.walk = { repairedKeys: a.repairedKeys, loaded: a.loaded, animated: a.actors.length, moved, stats: await page.evaluate(() => ob.stats()) };
    }
    if (want('village')) {
      await trafficOn(page);
      const [x, y] = await page.evaluate(() => {
        const m = ob.world.meta, R = 6378137, kx = (Math.PI / 180) * R * Math.cos((m.origin.lat * Math.PI) / 180), ky = (Math.PI / 180) * R;
        return [(-71.11762 - m.origin.lon) * kx, (42.334 - m.origin.lat) * ky];
      });
      // stand on the sidewalk edge of the nearest driven street at that point, looking along it
      const spot = await page.evaluate(([x, y, flip]) => {
        const n = ob.roadNet.nearest(x, y, 60, (s) => s.drive);
        const hx = n.seg.hx * flip, hy = n.seg.hy * flip, side = n.seg.halfW + 0.7;
        return [n.px - hy * side, n.py + hx * side, (Math.atan2(hx, hy) * 180 / Math.PI + 360) % 360];
      }, [x, y, Number(process.env.VILLAGE_FLIP ?? 1)]);
      const heading = spot[2] + Number(process.env.VILLAGE_TURN ?? 22);
      await page.evaluate(([x, y, h]) => ob.walkAt(x, y, h), [spot[0], spot[1], heading]);
      await settle(page, 7000);
      // turn toward the nearest simulated car ahead, so the frame shows traffic in its lane
      const look = await page.evaluate(([x, y, h0]) => {
        const t = ob.traffic, m = t.mesh.matrixWorld.clone(), e = m.elements;
        let best = null;
        for (let i = 0; i < t.mesh.count; i++) {
          t.mesh.getMatrixAt(i, m);
          const dx = e[12] - x, dy = -e[14] - y, d = Math.hypot(dx, dy);
          if (d < 12 || d > 90) continue;
          const h = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
          const off = Math.abs(((h - h0 + 540) % 360) - 180);
          if (off < 70 && (!best || d < best.d)) best = { d, h };
        }
        return best;
      }, [spot[0], spot[1], heading]);
      if (look) await page.evaluate(([x, y, h]) => ob.walkAt(x, y, h), [spot[0], spot[1], look.h]);
      await settle(page, 1500);
      await page.screenshot({ path: OUT + '4-brookline-village.png' });
      report.village = { x: +x.toFixed(1), y: +y.toFixed(1), heading: look ? +look.h.toFixed(0) : heading, aimedAtCarM: look ? +look.d.toFixed(1) : null, lanes: await laneCheck(page), stats: await page.evaluate(() => ob.stats()) };
    }
    await context.close();
  }
  if (want('phone')) {
    const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' };
    const { context, page } = await open(phone);
    const [x, y, h] = await tour(page, 'coolidge');
    await page.evaluate(([x, y, h]) => ob.walkAt(x, y, h), [x, y, h]);
    await waitPeople(page, 2);
    await settle(page, 3000);
    await page.screenshot({ path: OUT + '5a-phone-walk.png' });
    const kbd = () => page.evaluate(() => [...document.querySelectorAll('kbd')].filter((k) => k.offsetParent !== null && getComputedStyle(k).visibility !== 'hidden').length);
    const walkKbd = await kbd();
    const walkPeople = await page.evaluate(() => ({ cap: ob.objects.people.cap, animated: ob.objects.people.debug().actors.length, quality: ob.atmosphere.quality }));
    await trafficOn(page);
    await page.evaluate(([x, y, h]) => ob.rideAt('drive', x, y, h), [x, y, h]);
    await settle(page, 4000);
    await page.screenshot({ path: OUT + '5b-phone-drive.png' });
    report.phone = { walkVisibleKbd: walkKbd, driveVisibleKbd: await kbd(), touchClass: await page.evaluate(() => document.body.classList.contains('touch')), walkPeople, stats: await page.evaluate(() => ob.stats()) };
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify(report, null, 1));
console.log({ errors });
if (errors.length) process.exitCode = 1;
