#!/usr/bin/env node
// Walking, biking, the jet pack, inspecting and searching, in a real browser.
//
//   npm run build && npm run test:movement
//
// Runs the live physics over random routes and checks that nobody ends up in a
// wall, in the water or off the model, then uses the touch controls and both
// rider models as a person would. Set RIDER_SHOTS=<folder> to save pictures.

import assert from 'node:assert/strict';
import { preview } from 'vite';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= '0';
const { chromium } = await import('playwright');
const URL = 'http://127.0.0.1:4192/';
const server = await preview({ preview: { port: 4192, strictPort: true, host: '127.0.0.1' }, logLevel: 'warn' });
const angle = { win32: 'd3d11', darwin: 'metal' }[process.platform];
const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-gpu', ...(angle ? [`--use-angle=${angle}`] : [])] });
const errors = [];
const START = [0, -28, 90]; // a street corner in Paulus Hook

async function open(options, hash = '') {
  const page = await browser.newPage(options);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /WebGL|THREE/i.test(m.text()))) errors.push(m.text()); });
  await page.goto(URL + hash);
  await page.waitForFunction(() => window.ob?.ready && ob.ride.models.jet.children.length, null, { timeout: 60_000 });
  return page;
}
const shot = async (page, name) => { if (process.env.RIDER_SHOTS) await page.screenshot({ path: `${process.env.RIDER_SHOTS}/${name}.png` }); };

/** Physics over random routes, stepped as fast as the machine allows. */
async function routes() {
  const page = await open({ viewport: { width: 900, height: 600 } });
  const r = await page.evaluate(() => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const spot = () => [-560 + rnd() * 1200, -580 + rnd() * 1160];
    const { land, footprints: fp } = ob;
    const bad = [], moved = { walk: [], bike: [] };
    const keysOf = (c) => c.keys;
    // walk
    for (let n = 0; n < 80; n++) {
      ob.walkAt(...spot(), rnd() * 360);
      const p = ob._three.camera.position, keys = keysOf(ob.walk);
      let d = 0;
      if (land.wet(p.x, -p.z) || land.outside(p.x, -p.z) || fp.inside(p.x, -p.z)) bad.push(['walk start', p.x, -p.z]);
      keys.add('KeyW'); if (n % 2) keys.add('ShiftLeft');
      for (let i = 0; i < 900; i++) {
        const x = p.x, z = p.z;
        ob.walk.update(1 / 30);
        d += Math.hypot(p.x - x, p.z - z);
        if (!Number.isFinite(p.x + p.y + p.z)) { bad.push(['walk NaN', n, i]); break; }
        if (land.wet(p.x, -p.z) || land.outside(p.x, -p.z) || fp.wall(p.x, -p.z)) { bad.push(['walk', p.x, -p.z, i]); break; }
        if (Math.hypot(p.x - x, p.z - z) < 0.02) ob.walk.yaw += 1.1; // turn at a dead stop
      }
      keys.clear();
      moved.walk.push(d);
    }
    // bike
    for (let n = 0; n < 80; n++) {
      const at = spot();
      if (!ob.ride.canStart('bike', ...at)) continue; // out on the river
      ob.rideAt('bike', ...at, rnd() * 360);
      if (ob.mode() !== 'bike') { bad.push(['bike did not start', ob.ride.lastError]); continue; }
      const b = ob.ride, keys = keysOf(b);
      let d = 0, still = 0;
      keys.add('KeyW');
      for (let i = 0; i < 1200; i++) {
        const x = b.x, y = b.y;
        if (still < 60 && i % 90 === 0) { keys.delete('KeyA'); keys.delete('KeyD'); if (rnd() < 0.35) keys.add(rnd() < 0.5 ? 'KeyA' : 'KeyD'); }
        if (still < 60 && i % 90 === 25) { keys.delete('KeyA'); keys.delete('KeyD'); }
        b.update(1 / 30);
        const step = Math.hypot(b.x - x, b.y - y);
        d += step;
        still = step < 0.01 ? still + 1 : 0;
        if (!Number.isFinite(b.x + b.y + b.z + b.heading)) { bad.push(['bike NaN', n, i]); break; }
        if (step > 2) bad.push(['bike jumped', step, b.x, b.y]);
        if (land.wet(b.x, b.y) || fp.wall(b.x, b.y)) { bad.push(['bike', b.x, b.y, i]); break; }
        if (still === 60) keys.add('KeyD'); // a rider facing a wall turns away
        if (still === 240) { bad.push(['bike stuck', b.x, b.y]); break; }
      }
      keys.clear();
      moved.bike.push(d);
    }
    const med = (a) => a.sort((p, q) => p - q)[a.length >> 1];
    return { bad, walk: med(moved.walk), bike: med(moved.bike), walkLow: moved.walk[4], bikeLow: moved.bike[4] };
  });
  assert.deepEqual(r.bad, [], 'random routes stay on open ground');
  assert(r.walk > 60 && r.bike > 120, `routes cover ground (walk ${r.walk}, bike ${r.bike})`);
  console.log(`random routes passed: median ${r.walk.toFixed(0)} m on foot, ${r.bike.toFixed(0)} m by bike`);

  const jet = await page.evaluate(() => {
    const b = ob.ride, out = {}, run = (s, stop) => { for (let i = 0; i < s * 60; i++) { b.update(1 / 60); if (stop?.()) return true; } return false; };
    // every tower over 100 m, and a sample of the rest: drop onto the roof and stand on it
    const list = ob.world.buildings.map((f, i) => ({ f, i })).filter(({ f, i }) => f.h > 100 || i % 12 === 0);
    out.roofs = 0; out.missed = [];
    for (const { f, i } of list) {
      const [x, y] = f.c;
      if (ob.footprints.at(x, y) !== i) continue;
      const top = ob.footprints.topAt(x, y);
      if (top < f.gnd + 1) continue; // open courtyard
      ob.rideAt('jet', x, y, 0);
      b.prevKind = null;
      b.toggleJet();
      if (!run(30, () => b.landed) || Math.abs(b.z - top) > 0.1) out.missed.push([f.id, b.z, top]);
      out.roofs++;
    }
    // a wall stops the pack below roof height
    const t = ob.world.buildings.find((f) => f.id === 'bldg-w259686624');
    ob.rideAt('jet', t.c[0] - 120, t.c[1], 90);
    b.z = t.gnd + 60; b.vz = 0; b.keys.add('KeyW');
    out.through = run(20, () => ob.footprints.at(b.x, b.y) >= 0 && b.z < ob.footprints.topAt(b.x, b.y) - 0.1);
    b.keys.clear();
    // walking off a roof falls; Space recovers
    const flat = ob.world.buildings.find((f, i) => f.h > 25 && !f.tiers && f.rings.length === 1 && ob.footprints.at(...f.c) === i);
    ob.rideAt('jet', ...flat.c, 90); b.prevKind = null; b.toggleJet(); run(30, () => b.landed);
    b.keys.add('KeyW');
    // neighbours may be taller: try each way out
    for (let q = 0; q < 8 && !out.fell; q++) { b.heading = q * Math.PI / 4; out.fell = run(20, () => b.falling); }
    b.keys.clear(); b.keys.add('Space'); run(3); b.keys.clear();
    out.caught = !b.falling && !b.landed && b.z > ob.groundAt(b.x, b.y) + 5;
    // over the river it hovers and will not land; the edge of the terrain stops it
    ob.rideAt('jet', 560, -60, 90); b.prevKind = null; b.toggleJet(); run(30);
    out.river = { landed: b.landed, above: b.z - ob.groundAt(b.x, b.y), wet: ob.land.wet(b.x, b.y) };
    b.keys.add('KeyW'); b.keys.add('ShiftLeft'); run(60); b.keys.clear();
    out.edge = b.x;
    return out;
  });
  assert.deepEqual(jet.missed, [], 'jet pack lands on drawn roofs');
  assert(jet.roofs > 40, `${jet.roofs} roofs tried`);
  assert(!jet.through, 'jet pack cannot fly through 30 Hudson Street');
  assert(jet.fell && jet.caught, 'walking off a roof falls and Space recovers');
  assert(jet.river.wet && !jet.river.landed && jet.river.above > 0.5 && jet.river.above < 3, `hovers over the river: ${JSON.stringify(jet.river)}`);
  assert(jet.edge < 980, `stops before the terrain ends (${jet.edge})`);
  console.log(`jet pack passed: ${jet.roofs} roofs, walls, falling, water, edge`);

  const here = await page.evaluate(() => {
    const bad = [];
    let faced = 0, clear = 0;
    // is this building the first one on the line to its centre?
    const sees = (f, x, y) => {
      const [cx, cy] = f.c, far = Math.hypot(cx - x, cy - y);
      for (let d = 0; d < far; d += 1) { const i = ob.footprints.at(x + ((cx - x) * d) / far, y + ((cy - y) * d) / far); if (i >= 0) return Number(ob.world.buildings[i] === f); }
      return 0;
    };
    for (const f of [...ob.world.buildings, ...ob.world.landcover.filter((l) => l.kind !== 'water'), ...ob.world.places.pois]) {
      ob.walkTo(f.id);
      const p = ob._three.camera.position, x = p.x, y = -p.z;
      if (f.h && ob.footprints.at(...f.c) >= 0) { faced++; clear += sees(f, x, y); }
      if (ob.mode() !== 'walk' || ob.footprints.inside(x, y) || ob.land.wet(x, y) || ob.land.outside(x, y)) bad.push([f.id, ob.mode(), x, y]);
    }
    ob.setMode('atlas');
    return { bad, share: clear / faced };
  });
  assert(here.share > 0.85, `"Walk here" shows the chosen building (${(here.share * 100).toFixed(0)}%)`);
  assert.deepEqual(here.bad, [], '"Walk here" always reaches open ground');
  console.log(`"Walk here" passed for every building, park, pier and place; ${(here.share * 100).toFixed(0)}% of buildings in clear view`);

  // decks, platforms and canopies: people stand on the measured deck, step up onto platforms and pass under roofs
  const decks = await page.evaluate(() => {
    const { world } = ob, eye = (x, y) => { ob.walkAt(x, y, 0); return ob._three.camera.position.y; };
    const hit = (r, x, y) => { let q = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) q = !q; return q; };
    // the point farthest inside an outline, from a 1 m grid
    const inside = (r) => {
      const xs = r.filter((_, i) => i % 2 === 0), ys = r.filter((_, i) => i % 2), step = Math.max(1, (Math.max(...xs) - Math.min(...xs)) / 60);
      let best = [0, 0, -1];
      for (let x = Math.min(...xs); x < Math.max(...xs); x += step) for (let y = Math.min(...ys); y < Math.max(...ys); y += step) {
        if (!hit(r, x, y) || ob.footprints.inside(x, y)) continue;
        let d = 1; while (d < 6 && [0, 1, 2, 3, 4, 5, 6, 7].every((k) => hit(r, x + d * Math.cos(k * Math.PI / 4), y + d * Math.sin(k * Math.PI / 4)))) d += .5;
        if (d > best[2]) best = [x, y, d];
      }
      return best;
    };
    const out = { sunk: [], low: [], roofed: [] }, piers = world.landcover.filter((l) => l.kind === 'pier').map((l) => [l, ...inside(l.rings[0])]).filter((q) => q[3] > 0);
    // a mapped gangway slopes down onto a floating stage, so it may stand above the deck there
    for (const [l, x, y] of piers) { const h = eye(x, y) - l.deck; if (ob.land.wet(x, y) || Math.abs(ob.groundAt(x, y) - l.deck) > .01 || h < 1.4 || h > (l.floating ? 3 : 2.4)) out.sunk.push([l.id, ob.groundAt(x, y), l.deck, h]); }
    for (const p of world.transit.platforms) { const [x, y] = inside(p.c), h = eye(x, y) - ob.groundAt(x, y); if (h < 2.1 || h > 3) out.low.push([p.id, h]); if (ob.footprints.inside(x, y)) out.roofed.push(p.id); }
    out.tried = piers.length;
    ob.setMode('atlas');
    return out;
  });
  assert.deepEqual([decks.sunk, decks.low, decks.roofed], [[], [], []], 'decks and platforms carry people');
  assert(decks.tried >= 4, `${decks.tried} piers tried`);
  console.log(`decks passed: ${decks.tried} piers and every Light Rail platform`);

  // search: every entry leads to its own record
  const lost = await page.evaluate(async () => {
    const bad = [];
    ob.setLayer('parcels', true);
    while (!ob.world.parcels.length || !ob.select(ob.world.parcels[0].id, false)) await new Promise((r) => setTimeout(r, 50));
    for (const e of ob.world.search) if (e[4] && !e[4].includes('undefined') && e[1] !== 'neighborhood') { if (!ob.select(e[4], false) || ob.selected() !== e[4]) bad.push(e); }
    ob.setLayer('parcels', false);
    document.querySelector('#inspector-close').click();
    return bad;
  });
  assert.deepEqual(lost, [], 'every search entry opens a record');
  const cases = [
    ['path exchange place', 'Exchange Place PATH station'],
    ['hblr essex', 'Essex Street Light Rail station'],
    ['paulus hook ferry', 'Paulus Hook Ferry'],
    ['30 Hudson St, Jersey City, NJ 07302', '30 Hudson Street', 'bldg-w259686624'],
    ['goldman sachs', '30 Hudson Street', 'bldg-w259686624'],
    ['Luis Munoz Marin Blvd', 'Marin Boulevard'],
    ['1 exchange pl', '1 Exchange Place'],
    ['Morris Canal Basin', 'Morris Canal Basin'],
  ];
  for (const [q, label, id] of cases) {
    await page.fill('#search-input', q);
    assert.equal(await page.locator('#search-results li[data-i="0"] .label').innerText(), label, q);
    await page.press('#search-input', 'Enter');
    await page.waitForFunction(() => ob.selected());
    if (id) assert.equal(await page.evaluate(() => ob.selected()), id);
    assert(await page.locator('#inspector').isVisible(), `${q} opens the inspector`);
  }
  await page.fill('#search-input', '9999 York Street');
  assert.match(await page.locator('#search-results').innerText(), /No record of number 9999/);
  await page.fill('#search-input', 'zzzz');
  assert.match(await page.locator('#search-results').innerText(), /No match/);
  // an address known only from its tax lot loads the lot, then selects it
  const lot = await page.evaluate(() => ob.world.search.find((e) => e[4]?.startsWith('parcel-')));
  const fresh = await open({ viewport: { width: 900, height: 600 } });
  await fresh.fill('#search-input', lot[0]);
  await fresh.press('#search-input', 'Enter');
  await fresh.waitForFunction((id) => ob.selected() === id, lot[4], { timeout: 10_000 });
  await fresh.close();
  console.log('search passed');
  await page.close();
}

/** Real multi-touch input on a phone-sized screen. */
async function phone() {
  const page = await open({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const point = async (selector, id, offset = 0) => {
    const r = await page.locator(selector).boundingBox();
    assert(r, selector);
    return { id, x: r.x + r.width / 2, y: r.y + r.height * (0.5 + offset) };
  };
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#travel button')].filter((b) => b.offsetParent).map((b) => b.dataset.mode)), ['walk', 'bike', 'jet']);
  for (const mode of ['walk', 'bike', 'jet']) {
    await page.evaluate(([m, s]) => (m === 'walk' ? ob.walkAt(...s) : ob.rideAt(m, ...s)), [mode, START]);
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => ob.mode()), mode);
    const stick = await point('#stick', 1, -0.3);
    const position = () => page.evaluate(() => ob._three.camera.position.toArray());
    const before = await position();
    await touch('touchStart', stick);
    if (mode !== 'walk') {
      const key = mode === 'bike' ? 'ShiftLeft' : 'Space';
      await touch('touchStart', stick, await point(`[data-key="${key}"][data-action="${mode}"]`, 2));
      assert(await page.evaluate((k) => ob.ride.keys.has(k), key));
    }
    await page.waitForTimeout(1000);
    await shot(page, 'phone-' + mode);
    assert(Math.hypot(...(await position()).map((v, i) => v - before[i])) > 0.05, mode + ' movement');
    if (mode === 'jet') assert(await page.evaluate(() => ob.ride.vz > 0));
    await touch('touchEnd');
    if (mode !== 'walk') assert(await page.evaluate(() => !['KeyW', 'ShiftLeft', 'Space'].some((k) => ob.ride.keys.has(k))));
    if (mode === 'jet') {
      await touch('touchStart', await point('[data-key="KeyQ"]', 1));
      assert(await page.evaluate(() => ob.ride.keys.has('KeyQ')));
      await touch('touchEnd');
    }
    if (mode === 'bike') { await page.tap('#hop'); await page.waitForFunction(() => ob.ride.hop > 0); }
  }
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone layout does not scroll sideways');
  console.log('touch controls passed');
  await page.close();
}

/** Keyboard, mode switching and the two animated riders. */
async function desktop() {
  const page = await open({ viewport: { width: 1440, height: 900 } });
  // driving is not offered anywhere
  await page.keyboard.press('5');
  await page.evaluate(() => ob.setMode('drive'));
  assert.equal(await page.evaluate(() => ob.mode()), 'atlas', 'driving stays hidden');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.modes button')].filter((b) => b.offsetParent).map((b) => b.dataset.mode)), ['atlas', 'walk', 'bike', 'jet', 'xray']);
  for (const [key, mode] of [['2', 'walk'], ['4', 'bike'], ['6', 'jet'], ['3', 'xray'], ['1', 'atlas'], ['2', 'walk']]) {
    await page.keyboard.press(key);
    assert.equal(await page.evaluate(() => ob.mode()), mode, `key ${key}`);
    await page.waitForTimeout(150);
    if (mode !== 'atlas' && mode !== 'xray') assert.doesNotMatch(await page.locator(mode === 'walk' ? '#walk-help' : '#ride-help').innerText(), /driv/i);
  }
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => ob.mode()), 'atlas');
  // inspecting from street level: aim at a wall and press I
  await page.evaluate(() => ob.walkTo('bldg-w259686624'));
  await page.waitForTimeout(400);
  await page.keyboard.press('i');
  await page.waitForFunction(() => ob.selected()?.startsWith('bldg-'));
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => ob.selected()), null);
  assert.equal(await page.evaluate(() => ob.mode()), 'walk');
  // J takes off from the bike, and lands back on it
  await page.evaluate((s) => ob.rideAt('bike', ...s), START);
  await page.keyboard.press('j');
  await page.waitForTimeout(900);
  assert.equal(await page.evaluate(() => ob.mode()), 'jet');
  await page.keyboard.press('j');
  await page.waitForFunction(() => ob.mode() === 'bike', null, { timeout: 15_000 });
  for (const mode of ['bike', 'jet']) {
    await page.evaluate(([m, s]) => ob.rideAt(m, ...s), [mode, START]);
    await page.waitForTimeout(700);
    await shot(page, mode + '-rear');
    const pose = () => page.evaluate((m) => {
      const rig = ob.ride.models[m].children[0];
      const mesh = rig.children.find((o) => o.isSkinnedMesh);
      const d = rig.getWorldDirection(rig.position.clone()).negate();
      return { alignment: d.x * Math.sin(ob.ride.heading) - d.z * Math.cos(ob.ride.heading), bones: Array.from(mesh.skeleton.boneMatrices), shadow: mesh.castShadow && mesh.receiveShadow };
    }, mode);
    const rest = await pose();
    assert(rest.alignment > 0.99 && rest.shadow && rest.bones.length > 500);
    await page.keyboard.down('w');
    if (mode === 'jet') await page.keyboard.down('Space');
    await page.waitForTimeout(1400);
    const moving = await pose();
    assert(moving.bones.every(Number.isFinite) && moving.bones.some((v, i) => Math.abs(v - rest.bones[i]) > 0.1));
    if (mode === 'bike') assert(await page.evaluate(() => ['WheelFront', 'WheelRear', 'Crank'].every((n) => Math.abs(ob.ride.models.bike.getObjectByName(n).rotation.x) > 0.01)));
    else assert(await page.evaluate(() => {
      const rig = ob.ride.models.jet.children[0], up = rig.position.clone().set(0, 1, 0).transformDirection(rig.matrixWorld);
      return up.x * Math.sin(ob.ride.heading) - up.z * Math.cos(ob.ride.heading) > 0.1;
    }), 'pilot pitches forward');
    await shot(page, mode + '-moving');
    await page.keyboard.up('w');
    await page.keyboard.up('Space');
  }
  console.log('keyboard, mode switching and rider models passed');
  await page.close();
}

let failed = false;
try {
  for (const r of await Promise.allSettled([routes(), phone(), desktop()])) if (r.status === 'rejected') { failed = true; console.error(`  ✗ ${r.reason.message}`); }
  for (const e of new Set(errors)) { failed = true; console.error(`  ✗ ${e}`); }
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
