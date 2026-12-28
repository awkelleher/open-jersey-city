#!/usr/bin/env node
// Headless-browser verification + screenshots.
//
//   npm run build && npm run screenshots
//
// Serves dist/ with `vite preview`, opens it in Playwright Chromium, fails on
// any console error / page error / WebGL problem, captures screenshots into
// screenshots/, and checks each image is not blank.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { PNG } from 'pngjs';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= '0'; // browsers live in node_modules (repo-local)
const { chromium } = await import('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
  console.error('dist/ missing: run `npm run build` first');
  process.exit(1);
}

const server = await preview({ root: ROOT, preview: { port: 4179, strictPort: true, host: '127.0.0.1' }, logLevel: 'warn' });
const url = 'http://127.0.0.1:4179/';
const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-webgl', '--use-angle=metal', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
const problems = [];
let step = 'load';
page.on('console', (m) => {
  if (m.type() === 'error') problems.push(`console.error [${step}]: ${m.text()}`);
  if (m.type() === 'warning' && /webgl|THREE/i.test(m.text())) problems.push(`warning [${step}]: ${m.text()}`);
});
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));

const t0 = Date.now();
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.ob?.ready === true, null, { timeout: 120_000 });
const loadSec = ((Date.now() - t0) / 1000).toFixed(1);
const gl = await page.evaluate(() => {
  const c = document.createElement('canvas').getContext('webgl2');
  const dbg = c?.getExtension('WEBGL_debug_renderer_info');
  return { webgl2: !!c, renderer: dbg ? c.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown' };
});
console.log(`Loaded in ${loadSec}s · WebGL2=${gl.webgl2} · ${gl.renderer}`);

const settle = (ms = 2500) => page.waitForTimeout(ms);
function blankCheck(file) {
  const png = PNG.sync.read(fs.readFileSync(file));
  const { data, width, height } = png;
  let n = 0, sum = 0, sum2 = 0;
  const buckets = new Set();
  for (let y = 70; y < height - 30; y += 4)
    for (let x = 0; x < width; x += 4) {
      const o = (y * width + x) * 4;
      const l = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
      sum += l; sum2 += l * l; n++;
      buckets.add(((data[o] >> 4) << 8) | ((data[o + 1] >> 4) << 4) | (data[o + 2] >> 4));
    }
  const mean = sum / n, sd = Math.sqrt(sum2 / n - mean * mean);
  return { mean: +mean.toFixed(1), sd: +sd.toFixed(1), colours: buckets.size, ok: sd > 12 && buckets.size > 60 };
}
const results = [];
async function shot(name, fn, wait = 2600) {
  step = name;
  await fn();
  await settle(wait);
  // no leftover query text or open results list in any shot (except the search shot itself, which has none at this point)
  await page.evaluate(() => { const i = document.querySelector('#search-input'); if (i && document.activeElement !== i) i.value = ''; document.querySelector('#search-results')?.setAttribute('hidden', ''); });
  const file = path.join(OUT, name);
  await page.screenshot({ path: file });
  const chk = blankCheck(file);
  const stats = await page.evaluate(() => window.ob.stats());
  results.push({ name, ...chk, ...stats });
  console.log(`${chk.ok ? '✓' : '✗'} ${name}  sd=${chk.sd} colours=${chk.colours} drawCalls=${stats.calls} tris=${stats.triangles} fps≈${stats.fps.toFixed(0)}`);
}

await shot('01-coolidge-corner-3d.png', () => page.evaluate(() => { window.ob.setSun('equinox', 960); window.ob.tourStop(0); }), 3200);

await shot('02-inspector-and-layers.png', async () => {
  await page.evaluate(() => {
    window.ob.setLayer('parcels', true);
    window.ob.select('bldg-d075d258', true); // 290 Harvard St, named by a worked-example correction

  });
}, 3200);

await shot('03-street-level-walk.png', () => page.evaluate(() => {
  window.ob.setLayer('parcels', false);
  window.ob.select(null);
  document.querySelector('#inspector').hidden = true;
  const s = window.ob.world.transit.stations.find((x) => x.name === 'Coolidge Corner');
  window.ob.setSun('summer', 1050);
  window.ob.walkAt(s.x - 30, s.y - 22, 252);
}), 2500);

await shot('04-brookline-overview.png', () => page.evaluate(() => {
  window.ob.setMode('atlas');
  window.ob.setSun('equinox', 840);
  window.ob.jumpTo(-700, 300, 6400, 20, 50);
}), 3500);

await shot('05-xray-parcels-transit.png', () => page.evaluate(() => {
  const s = window.ob.world.transit.stations.find((x) => x.name === 'Brookline Village');
  window.ob.jumpTo(s.x, s.y, 650, 330, 50);
  window.ob.setMode('xray');
}), 3000);

await shot('06-shadow-study-winter.png', () => page.evaluate(() => {
  window.ob.setMode('atlas');
  window.ob.setColour('age');
  window.ob.setSun('winter', 900);
  const s = window.ob.world.transit.stations.find((x) => x.name === 'Coolidge Corner');
  window.ob.jumpTo(s.x, s.y, 520, 160, 42);
}), 3000);

 const winterSun = await page.evaluate(() => window.ob.sunState());
if (winterSun.month !== 12 || winterSun.day !== 21 || winterSun.elevation > 30) problems.push('setSun(winter) did not move the sun to 21 December: ' + JSON.stringify(winterSun));
console.log(`winter shadow study → ${JSON.stringify(winterSun)}`);

// search smoke test
const hits = await page.evaluate(() => window.ob.search('beacon st'));
const hits2 = await page.evaluate(() => window.ob.search('larz anderson'));
console.log(`search "beacon st" → ${hits.slice(0, 3).join(' | ')}`);
console.log(`search "larz anderson" → ${hits2.slice(0, 3).join(' | ')}`);
if (!hits.length || !hits2.length) problems.push('search returned no results');

// click-to-inspect smoke test: click the centre of the screen at a close view
const clicked = await page.evaluate(async () => {
  window.ob.setColour('use');
  const s = window.ob.world.transit.stations.find((x) => x.name === 'Coolidge Corner');
  window.ob.jumpTo(s.x + 40, s.y + 40, 160, 0, 60);
  await new Promise((r) => setTimeout(r, 600));
  window.ob.pickAt(window.innerWidth / 2, window.innerHeight / 2);
  return document.querySelector('#inspector .insp-kind')?.textContent || null;
});
console.log(`click centre → inspector shows: ${clicked}`);
if (!clicked) problems.push('click-to-inspect opened nothing');


// ================================================================ v0.2 shots and smoke tests
// Each shot can hold keys (for ride modes) while the scene settles.
async function rideShot(name, setup, keys = [], wait = 3500) {
  await page.evaluate(setup);
  for (const k of keys) await page.keyboard.down(k);
  await settle(wait);
  const hud = await page.evaluate(() => window.ob.ride.hud);
  for (const k of keys) await page.keyboard.up(k);
  await shot(name, async () => {}, 150);
  results[results.length - 1].hud = hud;
  return hud;
}

await page.evaluate(() => { const i = document.querySelector('#search-input'); i.value = ''; document.querySelector('#search-results').hidden = true; window.ob.setMode('atlas'); window.ob.select(null); document.querySelector('#inspector').hidden = true; window.ob.setColour('real'); window.ob.setWeather('clear'); window.ob.setSun('equinox', 900); });

const cc = await page.evaluate(() => { const s = window.ob.world.transit.stations.find((x) => x.name === 'Coolidge Corner'); return { x: s.x, y: s.y }; });
const streetNamed = (x, y, name) => page.evaluate(([x, y, name]) => {
  const n = window.ob.roadNet.nearest(x, y, 150, (s) => s.drive && window.ob.world.roads[s.ri].name === name);
  return n ? { x: n.px, y: n.py, h: (Math.atan2(n.seg.hx, n.seg.hy) * 180) / Math.PI } : null;
}, [x, y, name]);
// Facade shots: a low camera across the street from a building's street-facing wall, aimed at it,
// with a clear line of sight (no building between camera and wall).
const faceView = (id, dists, sides, height, aimUp = 4) => page.evaluate(([id, dists, sides, height, aimUp]) => {
  const ob = window.ob;
  const b = ob.world.buildings.find((x) => x.id === id);
  const r = b.rings[0];
  let area = 0;
  for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; area += r[i] * r[j + 1] - r[j] * r[i + 1]; }
  const ccw = area > 0;
  let best = null;
  for (let i = 0; i < r.length; i += 2) {
    const ax = r[i], ay = r[i + 1], bx = r[(i + 2) % r.length], by = r[(i + 3) % r.length];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 4) continue;
    const tx = (bx - ax) / len, ty = (by - ay) / len;
    const nx = ccw ? ty : -ty, ny = ccw ? -tx : tx; // outward normal
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    const sd = ob.roadNet.streetDir(mx, my, 40);
    if (!sd) continue;
    const facing = nx * sd[0] + ny * sd[1];
    if (facing < 0.6) continue;
    const score = len * facing - sd[2] * 0.3;
    if (!best || score > best.score) best = { score, mx, my, tx, ty, nx, ny };
  }
  const clear = (cx, cy) => {
    for (const [ox, oy] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) if (ob.footprints.inside(cx + ox, cy + oy)) return false;
    for (let k = 1; k < 20; k++) { const t = k / 20; const x = cx + (best.mx - cx) * t * 0.92, y = cy + (best.my - cy) * t * 0.92; if (ob.footprints.inside(x, y)) return false; }
    return true;
  };
  // stand across the street: from the facade, through the nearest street centreline, to the far side
  const n = ob.roadNet.nearest(best.mx, best.my, 45, (s) => s.drive);
  const ux = n ? (n.px - best.mx) / n.dist : best.nx, uy = n ? (n.py - best.my) / n.dist : best.ny;
  const tx = n ? n.seg.hx : best.tx, ty = n ? n.seg.hy : best.ty;
  const across = n ? n.dist + n.seg.halfW * 0.6 : dists[0];
  for (const extra of dists) for (const sd of sides) {
    const d = across + extra;
    const cx = best.mx + ux * d + tx * sd, cy = best.my + uy * d + ty * sd;
    if (clear(cx, cy)) return { cx, cy, tgtX: best.mx - tx * sd * 0.2, tgtY: best.my - ty * sd * 0.2, height, aimUp, d: +d.toFixed(1), sd };
  }
  return { cx: best.mx + ux * across, cy: best.my + uy * across, tgtX: best.mx, tgtY: best.my, height, aimUp, unclear: true };
}, [id, dists, sides, height, aimUp]);
const placeLow = (v) => page.evaluate((v) => {
  const ob = window.ob;
  const gC = ob.groundAt(v.cx, v.cy), gT = ob.groundAt(v.tgtX, v.tgtY);
  ob.lookFrom(v.cx, v.cy, gC + v.height, v.tgtX, v.tgtY, gT + v.aimUp);
  return v;
}, v);

await page.evaluate(() => { window.ob.setSun('equinox', 840); window.ob.setDate(4, 20, 6); window.ob.setTime(14 * 60); });
await page.evaluate(() => window.ob.setLayer('landmarks', false)); // keep labels off the close facade shots
const v07 = await faceView('bldg-0fc8d3b5', [0, 2, 4], [-12, 12, -7, 7, 0], 3.4, 6); // 1354 Beacon St storefronts, Coolidge Corner
await shot('07-facades-coolidge-beacon.png', () => placeLow(v07), 3500);
await shot('08-facades-triple-deckers.png', async () => {
  await page.evaluate(() => { window.ob.setDate(6, 21, 6); window.ob.setTime(10 * 60 + 30); });
  const v = await faceView('bldg-1d27eea5', [0, 2, 4], [9, -9, 14, -14, 4], 3.0, 6.5); await placeLow(v); // 59 Prince St: a row of 3-deckers
  console.log('08 camera', JSON.stringify(v));
}, 3500);
await page.evaluate(() => window.ob.setLayer('landmarks', true));
console.log('07 camera', JSON.stringify(v07));

const decker = await streetNamed(1005, 2097, 'Winchester Street'); // a run of assessor "3-DECKER" styles, used for the snow ride
const bikeHud = await rideShot('09-bike-lane-beacon.png', () => { window.ob.setSun('equinox', 900); window.ob.rideAt('bike', 930.8, 1699.7, 73); }, ['KeyW'], 3500);
const jetHud = await rideShot('10-jetpack-air.png', () => { window.ob.rideAt('jet', 900, 1690, 250); }, ['Space', 'KeyW'], 3000);
const driveHud = await rideShot('11-driving-traffic.png', () => {
  window.ob.setDate(10, 15, 4); window.ob.setTime(17 * 60 + 15);
  window.ob.rideAt('drive', 799.5, 1707, -97);
}, ['KeyW'], 5000);
const trafficStats = await page.evaluate(() => ({ ...window.ob.traffic.stats(), basis: window.ob.traffic.basis?.() ?? null }));

const rainHud = await rideShot('12-weather-rain-drive.png', () => { window.ob.setWeather('rain'); window.ob.setTime(16 * 60 + 30); window.ob.rideAt('drive', 799.5, 1707, -97); }, ['KeyW'], 4000);
await page.evaluate((d) => { window.ob.setWeather('snow'); window.ob.setDate(1, 20, 6); window.ob.setTime(12 * 60); window.ob.rideAt('bike', d.x, d.y, d.h); }, decker);
const snowHud = await rideShot('13-weather-snow-bike.png', () => {}, ['KeyW'], 3500);
await shot('14-weather-fog-walk.png', () => page.evaluate(({ x, y }) => {
  window.ob.setWeather('fog'); window.ob.setDate(11, 10, 0); window.ob.setTime(10 * 60);
  window.ob.walkAt(x - 30, y - 22, 252);
}, cc), 3000);
await shot('15-weather-overcast-atlas.png', () => page.evaluate(({ x, y }) => {
  window.ob.setMode('atlas'); window.ob.setWeather('overcast');
  window.ob.jumpTo(x, y, 700, 30, 38);
}, cc), 3000);
await shot('16-realistic-overview.png', () => page.evaluate(() => {
  window.ob.setWeather('clear'); window.ob.setDate(5, 15, 3); window.ob.setTime(15 * 60);
  window.ob.jumpTo(-300, 900, 3800, 20, 42);
}), 4000);
await shot('17-thematic-use.png', () => page.evaluate(({ x, y }) => {
  window.ob.setColour('use');
  window.ob.jumpTo(x, y, 650, 330, 45);
}, cc), 3000);
await shot('18-xray.png', () => page.evaluate(() => window.ob.setMode('xray')), 3000);
await shot('19-night-lit-windows.png', () => page.evaluate(({ x, y }) => {
  window.ob.setMode('atlas'); window.ob.setColour('real'); window.ob.setTime(21 * 60 + 15);
  window.ob.jumpTo(x + 25, y + 5, 110, 200, 16);
}, cc), 3000);
await page.evaluate(() => { window.ob.setTime(15 * 60); });

// --- smoke: mode switching
step = '--- smoke: mode switching';
const modeLog = await page.evaluate(async () => {
  const out = [];
  for (const m of ['walk', 'bike', 'drive', 'jet', 'xray', 'atlas', 'bike', 'atlas']) {
    window.ob.setMode(m);
    await new Promise((r) => setTimeout(r, 350));
    const active = document.querySelector('[data-mode].active')?.dataset.mode;
    out.push({ asked: m, now: window.ob.mode(), button: active, hash: location.hash });
  }
  return out;
});
const modeOk = modeLog.every((r) => r.now === r.asked && r.button === r.asked);
if (!modeOk) problems.push('mode switching: ' + JSON.stringify(modeLog));
console.log(`mode switching ${modeOk ? 'ok' : 'FAILED'}`);

// --- smoke: weather switching (every weather in a ride mode and in atlas)
step = '--- smoke: weather switching (every weat';
const weatherLog = await page.evaluate(async () => {
  const out = [];
  window.ob.rideAt('bike', 930.8, 1699.7, 73);
  for (const w of ['clear', 'overcast', 'fog', 'rain', 'snow', 'clear']) {
    window.ob.setWeather(w);
    await new Promise((r) => setTimeout(r, 300));
    out.push({ weather: w, now: window.ob.atmosphere.weather, button: document.querySelector('[data-weather].active')?.dataset.weather, grip: window.ob.ride.hud?.grip });
  }
  window.ob.setMode('atlas');
  return out;
});
const weatherOk = weatherLog.every((r) => r.now === r.weather && r.button === r.weather);
if (!weatherOk) problems.push('weather switching: ' + JSON.stringify(weatherLog));
const gripOrder = weatherLog.find((r) => r.weather === 'rain')?.grip < 1 && weatherLog.find((r) => r.weather === 'snow')?.grip < weatherLog.find((r) => r.weather === 'rain')?.grip;
if (!gripOrder) problems.push('grip does not fall from dry to rain to snow');
console.log(`weather switching ${weatherOk ? 'ok' : 'FAILED'} · grip ordering ${gripOrder ? 'ok' : 'FAILED'}`);

// --- smoke: slippery braking (live ride physics, same street, same start speed)
step = '--- smoke: slippery braking (live ride p';
const brake = await page.evaluate(() => {
  window.ob.rideAt('drive', 799.5, 1707, -97);
  const r = {};
  for (const k of ['drive', 'bike']) for (const w of ['clear', 'rain', 'snow']) r[`${k}-${w}`] = window.ob.brakeTest(k, w, k === 'drive' ? 13.4 : 6);
  window.ob.setMode('atlas');
  return r;
});
const brakeOk = brake['drive-rain'].distance > brake['drive-clear'].distance * 1.2 && brake['drive-snow'].distance > brake['drive-rain'].distance
  && brake['bike-rain'].distance > brake['bike-clear'].distance * 1.2;
if (!brakeOk) problems.push('braking is not longer in rain/snow: ' + JSON.stringify(brake));
console.log(`braking from 13.4 m/s (30 mph): dry ${brake['drive-clear'].distance} m · rain ${brake['drive-rain'].distance} m · snow ${brake['drive-snow'].distance} m ${brakeOk ? 'ok' : 'FAILED'}`);

// --- smoke: pick a building in the realistic look
step = '--- smoke: pick a building in the realis';
const pickReal = await page.evaluate(async ({ x, y }) => {
  window.ob.setColour('real'); window.ob.setWeather('clear');
  window.ob.jumpTo(x + 40, y + 40, 160, 0, 60);
  await new Promise((r) => setTimeout(r, 700));
  window.ob.pickAt(window.innerWidth / 2, window.innerHeight / 2);
  const insp = document.querySelector('#inspector');
  return { kind: insp.querySelector('.insp-kind')?.textContent || null, facadeSection: /Facade & roof/i.test(insp.innerText), badges: [...insp.querySelectorAll('.badge')].map((b) => b.textContent) };
}, cc);
if (pickReal.kind?.toLowerCase() !== 'building' || !pickReal.facadeSection) problems.push('realistic pick did not open a building with facade provenance: ' + JSON.stringify(pickReal));
console.log(`realistic pick → ${pickReal.kind} · badges: ${pickReal.badges.join(' | ')}`);
const searchReal = await page.evaluate(() => window.ob.search('winchester st'));
if (!searchReal.length) problems.push('search "winchester st" returned nothing');

// --- smoke: deep link with mode and weather
step = '--- smoke: deep link with mode and weath';
const page2 = await browser.newPage({ viewport: { width: 1200, height: 800 } });
page2.on('pageerror', (e) => problems.push(`pageerror (deep link): ${e.message}`));
page2.on('console', (m) => { if (m.type() === 'error') problems.push(`console.error (deep link): ${m.text()}`); });
await page2.goto(url + '#mode=bike&weather=snow&time=720&month=1', { waitUntil: 'load' });
await page2.waitForFunction(() => window.ob?.ready === true, null, { timeout: 120_000 });
await page2.waitForTimeout(1500);
const deep = await page2.evaluate(() => ({ mode: window.ob.mode(), weather: window.ob.atmosphere.weather, hash: location.hash }));
await page2.close();
if (deep.mode !== 'bike' || deep.weather !== 'snow') problems.push('deep link mode/weather not applied: ' + JSON.stringify(deep));
console.log(`deep link #mode=bike&weather=snow → ${deep.mode}, ${deep.weather}`);

// ================================================================ v0.3 shots and smoke tests
await page.evaluate(() => { window.ob.setMode('atlas'); window.ob.closeSign(); window.ob.select(null); document.querySelector('#inspector').hidden = true; window.ob.setColour('real'); window.ob.setWeather('clear'); window.ob.setQuality('high'); });

// busy weekday 5 pm driving on Beacon St at Coolidge Corner, then the same view at night
step = 'busy weekday 5 pm driving on Beacon St a';
const beaconW = await streetNamed(1560, 1972, 'Beacon Street');
const driveAt = (d, t) => page.evaluate(([d, t]) => { window.ob.setDate(6, 17, 2); window.ob.setTime(t); window.ob.rideAt('drive', d.x, d.y, d.h); }, [d, t]);
await driveAt(beaconW, 17 * 60);
await settle(4500);
const busy = await page.evaluate(() => ({ ...window.ob.traffic.stats(), hud: window.ob.ride.hud }));
await shot('20-driving-rush-hour.png', async () => {}, 200);
await driveAt(beaconW, 22 * 60 + 30);
await settle(4500);
const night = await page.evaluate(() => ({ ...window.ob.traffic.stats(), hud: window.ob.ride.hud }));
await shot('21-driving-night.png', async () => {}, 200);
console.log(`traffic near the driver: Wed 17 June 5 pm ${busy.shown} cars (factor ${busy.factor.toFixed(2)}), 10:30 pm ${night.shown} cars (factor ${night.factor.toFixed(2)})`);
if (!(busy.shown > night.shown * 1.8)) problems.push(`rush hour not busier than night: ${busy.shown} vs ${night.shown}`);

// construction signs
step = 'construction signs';
await page.evaluate(() => { window.ob.setMode('atlas'); window.ob.setTime(14 * 60); window.ob.setDate(12, 26, 5); });
const waldo = await page.evaluate(() => { const s = window.ob.construction.byId('cons-waldo-durgin').site; return { x: s.x, y: s.y }; });
await shot('22-construction-los-amigos-sign.png', () => page.evaluate((w) => {
  // close view from the Beacon Street side (south), at sign height, with place labels off so nothing covers it
  window.ob.setLayer('landmarks', false);
  const sg = window.ob.construction.byId('cons-waldo-durgin');
  const mid = sg.base + sg.h * 0.45;
  window.ob.lookFrom(w.x + 18, w.y - 62, mid - 6, w.x, w.y, mid);
}, waldo), 3000);
await page.evaluate(() => window.ob.setLayer('landmarks', true));
await shot('23-construction-overview.png', () => page.evaluate(() => { window.ob.jumpTo(300, 700, 5200, 15, 48); }), 3500);
await shot('24-construction-sign-card.png', () => page.evaluate((w) => { window.ob.jumpTo(w.x, w.y - 40, 300, 200, 30); window.ob.openSign('cons-waldo-durgin', false); }, waldo), 2500);

const v3 = {};
// bike: drawn lane, rider position and HUD agree on Beacon St (one-way, right-side buffered lane)
step = 'bike: drawn lane, rider position and HUD';
v3.bike = await page.evaluate(async () => { window.ob.closeSign(); window.ob.rideAt('bike', 930.8, 1699.7, 73); return null; });
await page.keyboard.down('KeyW'); await settle(5000);
v3.bike = await page.evaluate(() => { const h = window.ob.ride.hud; return { lane: h.lane, lateral: h.lateral, inLane: h.inLane, text: h.bikeLane }; });
await page.keyboard.up('KeyW');
const bikeOk = v3.bike.inLane && v3.bike.lane && v3.bike.lane.centre < 0 && Math.abs(v3.bike.lateral - v3.bike.lane.centre) <= v3.bike.lane.half && /right/.test(v3.bike.text);
if (!bikeOk) problems.push('bike lane / rider / HUD disagree on Beacon St: ' + JSON.stringify(v3.bike));
console.log(`bike on Beacon St → ${v3.bike.text}, rider ${v3.bike.lateral} m, lane ${v3.bike.lane?.centre}±${v3.bike.lane?.half} ${bikeOk ? 'ok' : 'FAILED'}`);

// jet pack: walk off a roof edge → fall, never stand on air
step = 'jet pack: walk off a roof edge → fall, n';
await page.evaluate(() => window.ob.rideAt('jet', 800, 1750, 90));
await settle(300); await page.keyboard.press('KeyJ'); await settle(4000);
const onRoof = await page.evaluate(() => ({ z: window.ob.ride.z, top: window.ob.footprints.topAt(window.ob.ride.x, window.ob.ride.y) }));
const air = [];
await page.keyboard.down('KeyW');
for (let i = 0; i < 16; i++) { await settle(500); air.push(await page.evaluate(() => { const r = window.ob.ride; const f = Math.max(window.ob.groundAt(r.x, r.y), window.ob.footprints.topAt(r.x, r.y) ?? -1e9); return { gap: +(r.z - f).toFixed(2), landed: r.landed, falling: r.hud?.falling }; })); }
await page.keyboard.up('KeyW');
const standOnAir = air.filter((a) => a.landed && a.gap > 0.7);
v3.jet = { onRoof, samples: air, standOnAir: standOnAir.length, fell: air.some((a) => a.falling) };
if (standOnAir.length || !v3.jet.fell) problems.push('jet pack stood on air after a roof edge: ' + JSON.stringify(v3.jet));
console.log(`jet pack roof edge → fell: ${v3.jet.fell}, landed-on-air samples: ${standOnAir.length}`);

// drive: refuses to start with no road; restores the last legal pose if the road is lost
step = 'drive: refuses to start with no road; re';
v3.driveNoRoad = await page.evaluate(async () => { window.ob.setMode('atlas'); window.ob.rideAt('drive', -782.9, -1398.2, 0); await new Promise((r) => setTimeout(r, 200)); return { mode: window.ob.mode(), toast: document.querySelector('#toast').textContent }; });
if (v3.driveNoRoad.mode === 'drive') problems.push('car started with no road nearby: ' + JSON.stringify(v3.driveNoRoad));
v3.driveLost = await page.evaluate(async () => {
  const ob = window.ob; ob.rideAt('drive', 799.5, 1707, -97);
  await new Promise((r) => setTimeout(r, 400));
  const legal = [ob.ride.x, ob.ride.y];
  // teleport far from any drivable street (simulates losing the road), then step the physics
  let p = null;
  for (let r = 60; r < 400 && !p; r += 20) for (let a = 0; a < 6.28 && !p; a += 0.4) { const x = legal[0] + Math.cos(a) * r, y = legal[1] + Math.sin(a) * r; if (!ob.roadNet.nearest(x, y, 41, (s) => s.drive) && !ob.footprints.inside(x, y)) p = [x, y]; }
  ob.ride.x = p[0]; ob.ride.y = p[1]; ob.ride.vx = 8;
  await new Promise((r) => setTimeout(r, 300));
  const n = ob.roadNet.nearest(ob.ride.x, ob.ride.y, 40, (s) => s.drive);
  return { offRoadPoint: p.map((v) => +v.toFixed(1)), after: [+ob.ride.x.toFixed(1), +ob.ride.y.toFixed(1)], onRoad: !!n && n.dist <= n.seg.halfW + 1.6 };
});
if (!v3.driveLost.onRoad) problems.push('car kept driving with no road: ' + JSON.stringify(v3.driveLost));
await page.evaluate(() => { window.ob.rideAt('drive', 799.5, 1707, -97); window.ob.ride.heading += Math.PI; });
const ww0 = await page.evaluate(() => [window.ob.ride.x, window.ob.ride.y]);
await page.keyboard.down('KeyW'); await settle(9000); await page.keyboard.up('KeyW');
v3.wrongWay = await page.evaluate((p0) => ({ moved: +Math.hypot(window.ob.ride.x - p0[0], window.ob.ride.y - p0[1]).toFixed(1), warning: window.ob.ride.hud?.warning }), ww0);
await page.evaluate(() => window.ob.rideAt('drive', 799.5, 1707, -97));
const rv0 = await page.evaluate(() => [window.ob.ride.x, window.ob.ride.y]);
await page.keyboard.down('KeyS'); await settle(3000); await page.keyboard.up('KeyS');
v3.reverse = await page.evaluate((p0) => ({ moved: +Math.hypot(window.ob.ride.x - p0[0], window.ob.ride.y - p0[1]).toFixed(1) }), rv0);
if (v3.wrongWay.moved > 14 || v3.reverse.moved < 4) problems.push('one-way rule: ' + JSON.stringify({ wrongWay: v3.wrongWay, reverse: v3.reverse }));
console.log(`drive: no-road start → ${v3.driveNoRoad.mode}; lost road → back on road ${v3.driveLost.onRoad}; wrong way 9 s → ${v3.wrongWay.moved} m; reverse 3 s → ${v3.reverse.moved} m`);

// traffic: hour, weekday and month change the count in place, up and down, without moving the camera
step = 'traffic: hour, weekday and month change ';
await page.evaluate(() => { window.ob.setMode('atlas'); window.ob.jumpTo(930, 1700, 300, 0, 40); });
await settle(1500);
v3.traffic = [];
for (const [m, dw, t, label] of [[10, 4, 120, 'Fri Oct 02:00'], [10, 4, 1035, 'Fri Oct 17:15'], [10, 6, 1035, 'Sun Oct 17:15'], [1, 6, 1035, 'Sun Jan 17:15'], [6, 6, 1035, 'Sun Jun 17:15'], [10, 4, 120, 'Fri Oct 02:00 again']]) {
  await page.evaluate(([m, dw, t]) => { window.ob.setDate(m, 15, dw); window.ob.setTime(t); }, [m, dw, t]);
  await settle(2500);
  v3.traffic.push({ label, ...(await page.evaluate(() => window.ob.traffic.stats())) });
}
const trafficOk = v3.traffic.every((r) => Math.abs(r.shown - Math.min(r.cap, r.expected)) <= Math.max(3, r.expected * 0.05)) && v3.traffic[1].shown > v3.traffic[0].shown * 5 && v3.traffic[5].shown < v3.traffic[1].shown / 5;
if (!trafficOk) problems.push('traffic count does not follow the time controls: ' + JSON.stringify(v3.traffic));
console.log(`traffic in place: ${v3.traffic.map((r) => `${r.label} ${r.shown}/${r.expected}`).join(' · ')} ${trafficOk ? 'ok' : 'FAILED'}`);

// parks & water toggle changes the realistic ground
step = 'parks & water toggle changes the realist';
const parkView = await page.evaluate(() => { const p = window.ob.world.landcover.find((l) => l.kind === 'park' && l.name === 'Larz Anderson Park'); const r = p.rings[0]; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; } return { x: x / (r.length / 2), y: y / (r.length / 2) }; });
await page.evaluate((p) => { window.ob.setColour('real'); window.ob.setWeather('clear'); window.ob.setDate(6, 15, 2); window.ob.setTime(780); window.ob.setLayer('parks', true); window.ob.jumpTo(p.x, p.y, 1100, 0, 70); }, parkView);
await settle(1500);
const imgOn = PNG.sync.read(await page.screenshot());
await page.evaluate(() => window.ob.setLayer('parks', false)); await settle(1200);
const imgOff = PNG.sync.read(await page.screenshot());
await page.evaluate(() => window.ob.setLayer('parks', true));
let diff = 0;
for (let i = 0; i < imgOn.data.length; i += 16) if (Math.abs(imgOn.data[i] - imgOff.data[i]) + Math.abs(imgOn.data[i + 1] - imgOff.data[i + 1]) > 24) diff++;
v3.parksToggle = { changedSamples: diff };
if (diff < 2000) problems.push('Parks & water toggle has no visible effect in the realistic look: ' + diff);
console.log(`parks toggle (realistic look) → ${diff} sampled pixels changed`);

// panels: Date/time and Tour above the fold at 1600x1000
step = 'panels: Date/time and Tour above the fol';
v3.panels = await page.evaluate(() => { const sb = document.querySelector('#sidebar').getBoundingClientRect().bottom; return { sidebarBottom: sb, sun: document.querySelector('#panel-sun').getBoundingClientRect().bottom, tour: document.querySelector('#panel-tour').getBoundingClientRect().bottom }; });
if (v3.panels.sun > v3.panels.sidebarBottom || v3.panels.tour > v3.panels.sidebarBottom) problems.push('Date/time or Tour panel below the fold: ' + JSON.stringify(v3.panels));

// signs: readable in every mode near Coolidge Corner, and keyboard accessible
step = 'signs: readable in every mode near Cooli';
v3.signsByMode = {};
for (const m of ['atlas', 'walk', 'bike', 'drive', 'jet']) {
  await page.evaluate(([m, w]) => { window.ob.setMode('atlas'); window.ob.jumpTo(w.x - 10, w.y - 120, 200, 0, 30); if (m !== 'atlas') { if (m === 'walk') window.ob.walkAt(w.x - 20, w.y - 110, 0); else window.ob.rideAt(m, w.x - 20, w.y - 110, 0); } }, [m, waldo]);
  await settle(900);
  v3.signsByMode[m] = await page.evaluate(() => window.ob.construction.signs.filter((s) => s.sprite.visible && s.btn.style.display !== 'none').map((s) => s.site.id));
}
const signsOk = Object.values(v3.signsByMode).every((l) => l.length > 0);
if (!signsOk) problems.push('construction signs not on screen in every mode: ' + JSON.stringify(v3.signsByMode));
await page.evaluate((w) => { window.ob.setMode('atlas'); window.ob.jumpTo(w.x, w.y - 60, 400, 0, 35); }, waldo);
await settle(1200);
v3.keyboard = await page.evaluate(async () => {
  const b = document.querySelector('[data-cons="cons-waldo-durgin"]');
  b.focus();
  return { focused: document.activeElement === b };
});
await page.keyboard.press('Enter'); await settle(300);
const opened = await page.evaluate(() => ({ title: document.querySelector('#inspector .insp-title')?.textContent, hidden: document.querySelector('#inspector').hidden, hasSource: !!document.querySelector('#inspector .cons-sources a'), status: document.querySelector('#inspector .cons-status')?.textContent, text: document.querySelector('#inspector').innerText }));
await page.keyboard.press('Escape'); await settle(200);
const closed = await page.evaluate(() => ({ hidden: document.querySelector('#inspector').hidden, focusBack: document.activeElement?.dataset?.cons === 'cons-waldo-durgin' }));
v3.keyboard = { ...v3.keyboard, openedTitle: opened.title, hasSource: opened.hasSource, notUnderConstruction: !/under construction/i.test(opened.status || '') && /not confirmed/i.test(opened.text), closed };
const kbOk = v3.keyboard.focused && opened.title === 'Waldo–Durgin / The Coolidge' && opened.hasSource && v3.keyboard.notUnderConstruction && closed.hidden && closed.focusBack;
if (!kbOk) problems.push('construction sign keyboard access: ' + JSON.stringify(v3.keyboard));
console.log(`signs on screen by mode: ${Object.entries(v3.signsByMode).map(([m, l]) => `${m} ${l.length}`).join(', ')} · keyboard open/close ${kbOk ? 'ok' : 'FAILED'}`);
v3.clutter = await page.evaluate(async () => { window.ob.jumpTo(0, 600, 6000, 0, 50); await new Promise((r) => setTimeout(r, 400)); const far = window.ob.buildings.clutterVisible(); window.ob.jumpTo(1600, 2000, 120, 0, 30); await new Promise((r) => setTimeout(r, 400)); return { far, near: window.ob.buildings.clutterVisible() }; });
if (v3.clutter.far !== 0 || v3.clutter.near === 0) problems.push('roof clutter not distance-culled: ' + JSON.stringify(v3.clutter));

// deep link keeps every parameter
step = 'deep link keeps every parameter';
const page3 = await browser.newPage({ viewport: { width: 1200, height: 800 } });
page3.on('pageerror', (e) => problems.push(`pageerror (deep link 2): ${e.message}`));
page3.on('console', (m) => { if (m.type() === 'error') problems.push(`console.error (deep link 2): ${m.text()}`); });
await page3.goto(url + '#view=1600,1990,700,30,40&time=1020&month=1&day=10&dow=4&look=map&quality=medium&weather=rain&layers=permits', { waitUntil: 'load' });
await page3.waitForFunction(() => window.ob?.ready === true, null, { timeout: 120_000 });
await page3.waitForTimeout(1500);
v3.deepLink = await page3.evaluate(() => ({ hash: location.hash, sun: window.ob.sunState(), weather: window.ob.atmosphere.weather, quality: window.ob.atmosphere.quality, look: window.ob.buildings.mode, layers: window.ob.layerState() }));
await page3.close();
const dlh = new URLSearchParams(v3.deepLink.hash.slice(1));
const dlOk = dlh.get('time') === '1020' && dlh.get('month') === '1' && dlh.get('day') === '10' && dlh.get('dow') === '4' && dlh.get('look') === 'map' && dlh.get('quality') === 'medium' && dlh.get('view') && v3.deepLink.sun.month === 1 && v3.deepLink.quality === 'medium' && v3.deepLink.look === 'use' && v3.deepLink.layers.permits;
if (!dlOk) problems.push('deep link lost parameters: ' + JSON.stringify(v3.deepLink));
console.log(`deep link round trip ${dlOk ? 'ok' : 'FAILED'} → ${v3.deepLink.hash}`);
fs.writeFileSync(path.join(OUT, 'v3-verification.json'), JSON.stringify({ date: new Date().toISOString(), version: '0.3', viewport: '1600x1000', gl, screenshots: results.filter((r) => /^(0[6-9]|2\d)-/.test(r.name)), busy, night, winterSun, ...v3, problems }, null, 2) + '\n');

const v2 = {
  date: new Date().toISOString(), version: '0.2', viewport: '1600x1000', gl,
  screenshots: results.filter((r) => /^(0[7-9]|1\d)-/.test(r.name)),
  huds: { bike: bikeHud, jet: jetHud, drive: driveHud, rain: rainHud, snow: snowHud },
  traffic: trafficStats,
  smoke: {
    modeSwitching: { ok: modeOk, log: modeLog },
    weatherSwitching: { ok: weatherOk, gripOrdering: gripOrder, log: weatherLog },
    slipperyBraking: { ok: brakeOk, startSpeeds: { drive: '13.4 m/s (30 mph)', bike: '6 m/s (13 mph)' }, results: brake },
    realisticPick: pickReal,
    search: { 'winchester st': searchReal.slice(0, 5) },
    deepLink: deep,
  },
  problems,
};
fs.writeFileSync(path.join(OUT, 'v2-verification.json'), JSON.stringify(v2, null, 2) + '\n');

await browser.close();
await new Promise((r) => server.httpServer.close(r));

fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ date: new Date().toISOString(), loadSec: +loadSec, gl, results, search: { 'beacon st': hits.slice(0, 5), 'larz anderson': hits2.slice(0, 5) }, clickInspect: clicked, problems }, null, 2) + '\n');
const blank = results.filter((r) => !r.ok);
if (problems.length || blank.length) {
  console.error(`\n${problems.length} problem(s), ${blank.length} blank screenshot(s):`);
  for (const p of problems) console.error('  - ' + p);
  for (const b of blank) console.error('  - blank: ' + b.name);
  process.exit(1);
}
console.log(`\nAll ${results.length} screenshots non-blank; zero console/page/WebGL errors.`);
