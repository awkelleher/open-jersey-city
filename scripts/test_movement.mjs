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
  // the stand-in for the departures helper is switched off on purpose, so its own failures are expected
  page.on('console', (m) => { if (m.location().url.startsWith('http://127.0.0.1:8788/')) return; if (m.type() === 'error' || (m.type() === 'warning' && /WebGL|THREE/i.test(m.text()))) errors.push(m.text()); });
  // the published helper is not asked by tests; this stand-in has no trains to show
  await page.route('https://*.workers.dev/**', (r) => r.fulfill({ json: { ok: true, now: Date.now(), trains: [] }, headers: { 'Access-Control-Allow-Origin': '*' } }));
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
    // the middle of each platform is level; its ends slope down to the street
    for (const p of world.transit.platforms) { const n = p.c.length / 2, x = p.c.reduce((q, v, i) => q + (i % 2 ? 0 : v), 0) / n, y = p.c.reduce((q, v, i) => q + (i % 2 ? v : 0), 0) / n, h = eye(x, y) - ob.groundAt(x, y); if (h < 2.1 || h > 3) out.low.push([p.id, h]); if (ob.footprints.inside(x, y)) out.roofed.push(p.id); }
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
    ['trader joes', "Trader Joe's", 'local-trader-joes'],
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

/** Riding the ferries and the Light Rail, from every stop. */
async function rides() {
  const page = await open({ viewport: { width: 1280, height: 720 } });
  const all = await page.evaluate(async () => {
    const { trams, ferries, passenger, land, footprints: fp } = ob, bad = [], names = new Set();
    const cam = ob._three.camera.position; let boarded = 0, landed = 0, afloat = 0;
    for (const c of [trams, ferries]) for (const h of c.halts) for (const s of c.services(h.id)) {
      const what = `${h.name}: ${s.label}`; names.add(what);
      if (s.next === h.id) bad.push([what, 'goes nowhere']);
      await passenger.board(c, s.vehicle, h.id, s.next);
      const body = c.body(s.vehicle), off = () => Math.hypot(cam.x - body.position.x, cam.z - body.position.z);
      if (passenger.aboard?.vehicle !== s.vehicle || off() > 13) { bad.push([what, 'did not board', off()]); continue; }
      boarded++;
      await passenger.skip();
      const at = c.call(s.vehicle).here;
      if (at?.id !== s.next || off() > 13) bad.push([what, 'arrived at', at?.name, off()]);
      await passenger.alight();
      const x = cam.x, y = -cam.z;
      if (land.outside(at.x, at.y)) { if (!passenger.aboard) bad.push([what, 'got off outside the model']); afloat++; } else {
        landed++;
        if (passenger.aboard || land.wet(x, y) || land.outside(x, y) || fp.inside(x, y) || Math.hypot(x - at.x, y - at.y) > 60) bad.push([what, 'got off badly', x, y, Math.hypot(x - at.x, y - at.y)]);
      }
    }
    return { bad, boarded, landed, afloat, names: names.size };
  });
  assert.deepEqual(all.bad, [], 'every ride goes where it says');
  assert(all.names >= 16 && all.afloat >= 4 && all.landed >= 10, `rides: ${JSON.stringify(all)}`);

  // as a person would: walk to the stop, press B, look round, change seat, get off
  await page.evaluate(() => { ob.setMode('atlas'); ob.setWeather('rain'); ob.walkTo(ob.world.transit.stations.find((s) => s.name === 'Essex Street').id); });
  await page.locator('#boarding', { hasText: 'Essex Street' }).locator('button[data-act=board]').first().waitFor(); // not the card of the stop before
  assert.match(await page.locator('#boarding').innerText(), /Essex Street[\s\S]*times are not[\s\S]*Harborside[\s\S]*Marin/);
  await page.keyboard.press('b');
  await page.waitForFunction(() => ob.passenger.aboard?.carrier === ob.trams);
  assert(!(await page.locator('#walk-help').isVisible()), 'walking keys are not offered on board');
  await page.waitForFunction(() => !ob.trams.call(ob.passenger.aboard.vehicle).here, null, { timeout: 15_000 });
  // the view must stay fixed to the car in every drawn frame, while the car moves
  const glued = await page.evaluate(async () => {
    const { camera, scene } = ob._three, a = ob.passenger.aboard, body = a.carrier.body(a.vehicle), start = body.position.clone(), seat = a.carrier.seats[a.seat].at; let worst = 0;
    for (let i = 0; i < 90; i++) { await new Promise(requestAnimationFrame); const p = body.worldToLocal(camera.position.clone()); worst = Math.max(worst, Math.hypot(p.x - seat[0], p.y - seat[2], p.z + seat[1])); }
    const wet = []; scene.traverse((o) => { if (o.name === 'rain' && o.visible) wet.push(o.name); });
    return { worst, moved: body.position.distanceTo(start), wet, outside: body.visible };
  });
  assert(glued.worst < .02 && glued.moved > .5, `the passenger stays put in a moving tram: ${JSON.stringify(glued)}`);
  assert(!glued.wet.length && !glued.outside, 'it does not rain inside, and the car is seen from inside');
  const look = () => page.evaluate(() => { const a = ob.passenger.aboard; return { turn: ob.walk.yaw - a.carrier.body(a.vehicle).rotation.y, seat: a.seat }; });
  const ahead = await look();
  await page.mouse.move(640, 420); await page.mouse.down(); await page.mouse.move(900, 420, { steps: 5 }); await page.mouse.up();
  await page.waitForTimeout(60);
  assert(Math.abs((await look()).turn - ahead.turn) > .7, 'dragging looks around');
  await page.keyboard.press('v');
  assert.equal((await look()).seat, 1, 'V changes place');
  // hiding the layer leaves the car under you
  await page.evaluate(() => ob.setLayer('transit', false));
  assert(await page.evaluate(() => ob.trams.group.visible && !!ob.passenger.aboard), 'a hidden layer does not end the ride');
  await page.evaluate(() => ob.setLayer('transit', true));
  // the last stop waits for you, and offers the way back
  for (let i = 0; i < 4 && await page.evaluate(() => { const a = ob.passenger.aboard; return !!a.carrier.call(a.vehicle).next; }); i++) await page.evaluate(() => ob.passenger.skip());
  const end = await page.evaluate(() => { const a = ob.passenger.aboard; ob.trams.skip(() => false); return a.carrier.call(a.vehicle).here?.name; });
  assert.equal(end, 'Harborside Financial Center', 'the tram waits at the last stop');
  await page.waitForFunction(() => /Last stop in this model/.test(document.querySelector('#boarding').innerText));
  await page.click('#boarding [data-act=back]');
  await page.waitForFunction(() => { const a = ob.passenger.aboard; return a?.carrier === ob.trams && a.carrier.call(a.vehicle).next?.name === 'Exchange Place'; });
  await page.keyboard.press('b'); // still at the platform: B gets off again
  await page.waitForFunction(() => !ob.passenger.aboard);
  assert(await page.evaluate(() => ob.mode() === 'walk' && ob.trams.runs.every((r) => r.cars[0].visible) && !document.body.classList.contains('aboard')), 'back on foot');

  // out on the river
  const river = (secs) => page.evaluate(async (secs) => { const f = ob.ferries, h = f.halts.find((q) => q.name.startsWith('Paulus Hook')), s = f.services(h.id).find((q) => /Brookfield/.test(q.label)); await ob.passenger.board(f, s.vehicle, h.id, s.next); let n = 0; f.skip(() => n++ >= secs * 10); }, secs);
  await page.evaluate(() => ob.setWeather('clear'));
  await river(85);
  await page.waitForTimeout(100);
  await page.keyboard.press('4'); await page.waitForTimeout(80);
  await page.keyboard.press('6'); await page.waitForTimeout(80);
  assert(await page.evaluate(() => ob.mode() === 'walk' && !!ob.passenger.aboard), 'no bike or jet pack from mid-river');
  const map = await page.evaluate(() => { const c = document.querySelector('#mini canvas'), p = c.getContext('2d').getImageData(c.width - 12, 12, 1, 1).data; return [...p.slice(0, 3)]; });
  assert(map[2] > map[0] + 30, `the corner map shows water out there: ${map}`);
  // reading or typing does not leave the passenger behind
  const kept = await page.evaluate(async () => { document.querySelector('#inspector').hidden = false; const a = ob.passenger.aboard, b = a.carrier.body(a.vehicle), from = b.position.clone(); for (let i = 0; i < 60; i++) await new Promise(requestAnimationFrame); document.querySelector('#inspector').hidden = true; return { gap: ob._three.camera.position.distanceTo(b.position), moved: b.position.distanceTo(from) }; });
  assert(kept.gap < 13 && kept.moved > 1, `still aboard while reading: ${JSON.stringify(kept)}`);
  await shot(page, 'ferry-deck');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => ob.mode() === 'atlas' && !ob.passenger.aboard);
  assert(!(await page.locator('#boarding').isVisible()), 'no ride card in the atlas');
  await page.close();
  console.log(`rides passed: ${all.boarded} from every stop, on board, at the last stop and on the river`);
}

/** The ride card on phones, upright and sideways. */
async function phoneRides() {
  await Promise.all([[390, 844], [844, 390], [360, 640]].map(async ([w, h]) => {
    const phone = await open({ isMobile: true, hasTouch: true, viewport: { width: w, height: h } });
    const overlaps = () => phone.evaluate(() => {
      const box = (q) => { const e = document.querySelector(q); return e && e.offsetParent && getComputedStyle(e).visibility !== 'hidden' ? e.getBoundingClientRect() : null; }, c = box('#boarding'), hit = [];
      if (!c || c.left < 0 || c.right > innerWidth || c.bottom > innerHeight) return ['off screen'];
      for (const q of ['#topbar', '#mini', '#travel', '#stick', '#field-tools']) { const b = box(q); if (b && b.left < c.right && b.right > c.left && b.top < c.bottom && b.bottom > c.top) hit.push(q); }
      for (const b of document.querySelectorAll('#boarding button')) if (b.offsetHeight < 43) hit.push('small button');
      return hit;
    });
    await phone.evaluate(() => ob.walkTo(ob.world.transit.stations.find((s) => s.name.startsWith('Paulus Hook')).id));
    await phone.waitForSelector('#boarding button[data-act=board]');
    assert.deepEqual(await overlaps(), [], `ride card at a stop, ${w} × ${h}`);
    await phone.tap('#boarding button:has-text("Brookfield")');
    await phone.waitForFunction(() => ob.passenger.aboard && ob.ferries.call(ob.passenger.aboard.vehicle).next.name === 'Brookfield Place');
    await phone.waitForTimeout(150);
    assert.deepEqual(await overlaps(), [], `ride card on board, ${w} × ${h}`);
    assert(!(await phone.locator('#stick').isVisible()), 'no joystick on board');
    await phone.tap('#boarding [data-act=skip]');
    await phone.waitForFunction(() => /Brookfield Place[\s\S]*Scenery only/.test(document.querySelector('#boarding').innerText));
    // the speed and altitude, the buttons on the right and their cards keep off each other and the controls
    await phone.route('https://api.weather.gov/**', (r) => r.fulfill({ json: { properties: { timestamp: new Date().toISOString(), textDescription: 'Clear', temperature: { value: -12 }, windSpeed: { value: 16 }, windDirection: { value: 270 }, cloudLayers: [] } }, headers: { 'access-control-allow-origin': '*' } }));
    await phone.waitForFunction(() => ob.rightNow && ob.curbs);
    const crowded = async (what) => {
      await phone.waitForTimeout(250);
      assert.deepEqual(await phone.evaluate(() => {
        const l = [...document.querySelectorAll('#topbar, #mini, #ride-hud, #now-pill, #curbs-pill, .now-card, #travel, #stick, #field-tools, #lift button')].filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => [e.id || e.innerText.trim(), e.getBoundingClientRect()]).filter(([, b]) => b.width && b.height), hit = [];
        l.forEach(([n, a], i) => { if (a.left < 0 || a.right > innerWidth + 1 || a.bottom > innerHeight + 1) hit.push(`${n} is off screen`); l.slice(i + 1).forEach(([m, b]) => { if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) hit.push(`${n} covers ${m}`); }); });
        return hit;
      }), [], `${what}, ${w} × ${h}`);
    };
    for (const m of ['walk', 'bike', 'jet']) {
      await phone.evaluate((m) => { if (m === 'walk') ob.walkAt(-60, -55, 99); else ob.rideAt(m, -60, -55, 99); if (m === 'jet') { ob.ride.z = 40; ob.ride.landed = false; } }, m);
      await crowded(m);
      // no speed or height on a phone, and Inspect and Note stay out of the middle
      const calm = await phone.evaluate(() => { const b = document.querySelector('#field-tools').getBoundingClientRect(), see = (q) => [...document.querySelectorAll(q)].some((e) => e.checkVisibility()); return { readout: see('#ride-hud :is(.spd, .row, .grip)'), small: [...document.querySelectorAll('#field-tools button')].some((e) => e.offsetHeight < 44), middle: b.left < innerWidth * .6 && b.right > innerWidth * .4 }; });
      assert.deepEqual(calm, { readout: false, small: false, middle: false }, `${m}, ${w} × ${h}`);
      await phone.tap('#now-pill'); await phone.waitForFunction(() => ob.rightNow.reading); await crowded(`${m} with the day's card`);
      await phone.tap('#now-close'); await crowded(`${m} right now`); await phone.evaluate(() => ob.rightNow.stop());
      await phone.tap('#curbs-pill'); await crowded(`${m} with the parking card`); await phone.tap('#curbs-card .off');
    }
    await phone.close();
  }));
  console.log('rides on a phone passed; nothing covers the buttons, the readouts or the controls');
}

/** Shift is three times as fast in every mode, and the waterfront fence keeps people out of the basin. */
async function speedAndFence() {
  const page = await open({ viewport: { width: 1280, height: 720 } });
  const r = await page.evaluate(() => {
    const cam = ob._three.camera.position, top = {}, out = { crossed: [], stood: 0 };
    const at = (m) => (m === 'walk' ? [cam.x, -cam.z] : [ob.ride.x, ob.ride.y]);
    const place = (m, x, y, h) => { if (m === 'walk') ob.walkAt(x, y, h); else ob.rideAt(m, x, y, h); if (m === 'jet') { ob.ride.z = 320; ob.ride.landed = false; } };
    // the most covered in half a second, over several streets and both ways along them
    const starts = ob.roadNet.segs.filter((s) => s.len > 70 && ob.world.roads[s.ri].kind === 'road').slice(0, 14);
    for (const m of ['walk', 'bike', 'jet']) for (const shift of [false, true]) {
      let best = 0;
      for (const s of m === 'jet' ? starts.slice(0, 1) : starts) for (const way of [0, 180]) {
        const from = way ? [s.bx - s.hx * 3, s.by - s.hy * 3] : [s.ax + s.hx * 3, s.ay + s.hy * 3];
        place(m, ...from, Math.atan2(s.hx, s.hy) * 180 / Math.PI + way);
        const c = m === 'walk' ? ob.walk : ob.ride;
        c.keys.add('KeyW'); if (shift) c.keys.add('ShiftLeft');
        for (let i = 0; i < (m === 'walk' ? 6 : 16); i++) {
          const [x, y] = at(m);
          for (let k = 0; k < 30; k++) c.update(1 / 60);
          const [u, v] = at(m);
          best = Math.max(best, Math.hypot(u - x, v - y) * 2);
        }
        c.keys.clear();
      }
      top[`${m}${shift ? ' fast' : ''}`] = +best.toFixed(1);
    }
    // run at the fence from the land, all along it
    for (const f of ob.world.fences) for (const c of f.pieces) for (let i = 0; i + 3 < c.length; i += 2) {
      const [ax, ay, bx, by] = c.slice(i, i + 4), len = Math.hypot(bx - ax, by - ay);
      if (len < 6) continue;
      const mx = (ax + bx) / 2, my = (ay + by) / 2, n = [(by - ay) / len, (ax - bx) / len], k = ob.land.wet(mx + n[0], my + n[1]) ? 1 : -1;
      const back = ob.land.fenced(mx - n[0] * k * 3, my - n[1] * k * 3, 1) ? 1.3 : 3, x = mx - n[0] * k * back, y = my - n[1] * k * back; // a gangway is narrow
      if (ob.footprints.inside(x, y) || ob.land.wet(x, y)) continue;
      ob.walkAt(x, y, Math.atan2(n[0] * k, n[1] * k) * 180 / Math.PI);
      ob.walk.keys.add('KeyW'); ob.walk.keys.add('ShiftLeft');
      for (let q = 0; q < 60; q++) ob.walk.update(1 / 30);
      ob.walk.keys.clear();
      out.stood++;
      if ((cam.x - mx) * n[0] * k + (-cam.z - my) * n[1] * k > 0 && ob.land.fenced(cam.x, -cam.z, 1)) out.crossed.push([mx, my]);
    }
    // the ferry pier and the clock's shore can still be reached on foot: every spot within the railing
    const flood = (x0, y0, x1, y1, sx, sy, fence) => {
      const st = .3, w = Math.ceil((x1 - x0) / st), h = Math.ceil((y1 - y0) / st), seen = new Uint8Array(w * h), q = [Math.round((sy - y0) / st) * w + Math.round((sx - x0) / st)];
      seen[q[0]] = 1;
      while (q.length) {
        const k = q.pop(), i = k % w, j = (k - i) / w;
        for (const [u, v] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
          if (u < 0 || v < 0 || u >= w || v >= h || seen[v * w + u]) continue;
          const x = x0 + u * st, y = y0 + v * st;
          if (ob.footprints.inside(x, y) || ob.land.wet(x, y) || (fence && ob.land.fenced(x, y))) continue;
          seen[v * w + u] = 1; q.push(v * w + u);
        }
      }
      return seen.reduce((s, v) => s + v, 0);
    };
    out.reach = [[360, -200, 485, -120, 368, -150], [220, -380, 360, -260, 300, -345]].map((a) => +(flood(...a, true) / flood(...a, false)).toFixed(2));
    // over the fence and down onto it by jet pack: never stuck there
    const [fx, fy] = ob.world.fences[0].pieces[0];
    ob.rideAt('jet', fx, fy, 0); ob.ride.z = ob.groundAt(fx, fy) + 6; ob.ride.landed = false;
    ob.ride.keys.add('KeyQ');
    for (let i = 0; i < 200; i++) ob.ride.update(1 / 60);
    ob.ride.keys.clear();
    for (const key of ['KeyW', 'KeyS']) { ob.ride.keys.add(key); for (let i = 0; i < 90; i++) ob.ride.update(1 / 60); ob.ride.keys.clear(); }
    out.freed = Math.hypot(ob.ride.x - fx, ob.ride.y - fy);
    ob.setMode('atlas'); ob.select(ob.world.fences[0].id, false);
    return { top, ...out, record: document.querySelector('#inspector').innerText };
  });
  for (const m of ['walk', 'bike', 'jet']) assert(Math.abs(r.top[`${m} fast`] / r.top[m] - 3) < 0.35, `Shift is 3× on ${m}: ${JSON.stringify(r.top)}`);
  assert(r.stood > 10 && !r.crossed.length, `nobody walks through the fence: ${JSON.stringify(r.crossed)}`);
  assert(r.reach.every((v) => v > .88), `the railing cuts nobody off: ${r.reach}`);
  assert(r.freed > 0.3, 'a pilot who lands on the fence can leave it');
  assert.match(r.record, /Waterfront fence[\s\S]*Local knowledge[\s\S]*estimated[\s\S]*4 ft/i);
  await page.close();
  console.log(`speeds passed, m/s: ${JSON.stringify(r.top)}; fence passed from ${r.stood} places`);
}

/** The history walk: every leg on foot by the real physics, then the cards by keyboard and on phones. */
async function history() {
  const page = await open({ viewport: { width: 1280, height: 720 } });
  const legs = await page.evaluate(() => {
    const { stops } = ob.world.history, h = ob.history, cam = ob._three.camera.position, out = [];
    for (let i = 1; i < stops.length; i++) {
      const from = stops[i - 1], to = stops[i];
      ob.walkAt(from.x, from.y, 0);
      h.route(to, i, cam.x, -cam.z);
      const path = h.path, bad = [];
      for (let k = 2; k < path.length; k += 2) for (let q = 0, d = Math.hypot(path[k] - path[k - 2], path[k + 1] - path[k - 1]); q < d; q++) {
        const x = path[k - 2] + (path[k] - path[k - 2]) * q / d, y = path[k - 1] + (path[k + 1] - path[k - 1]) * q / d;
        if (ob.footprints.inside(x, y) || ob.parked.blocked(x, y) || ob.land.wet(x, y)) bad.push([Math.round(x), Math.round(y)]);
      }
      let k = 2, t = 0;
      ob.walk.keys.add('KeyW');
      for (; t < 900 && Math.hypot(cam.x - to.x, -cam.z - to.y) > 12; t += 1 / 30) {
        while (k < path.length - 2 && Math.hypot(path[k] - cam.x, path[k + 1] + cam.z) < 1.2) k += 2;
        // follow the dots: aim at the line 3 m on, not at a corner far away past the parked cars
        const ax = path[k - 2], ay = path[k - 1], len = Math.hypot(path[k] - ax, path[k + 1] - ay) || 1, hx = (path[k] - ax) / len, hy = (path[k + 1] - ay) / len;
        const on = Math.min(len, Math.max(0, (cam.x - ax) * hx + (-cam.z - ay) * hy) + 3);
        ob.walk.yaw = -Math.atan2(ax + hx * on - cam.x, ay + hy * on + cam.z);
        ob.walk.update(1 / 30);
      }
      ob.walk.keys.clear();
      out.push({ to: to.title, metres: Math.round(h.metres), straight: Math.hypot(to.x - from.x, to.y - from.y), bad, left: Math.hypot(cam.x - to.x, -cam.z - to.y), stuck: [Math.round(cam.x), Math.round(-cam.z)] });
    }
    return out;
  });
  for (const l of legs) {
    assert.deepEqual(l.bad, [], `the way to "${l.to}" crosses a wall, a parked car or water`);
    assert(l.left <= 12, `walking to "${l.to}" gets stuck at ${l.stuck}, ${Math.round(l.left)} m short`);
    assert(l.metres < l.straight * 2 + 30, `the way to "${l.to}" is a detour: ${l.metres} m for ${Math.round(l.straight)} m`);
  }
  const state = () => page.evaluate(() => ob.history.state()), card = page.locator('#story');
  // the marker near a stop, then the story, the way to the next and arriving
  await page.evaluate(() => { ob.history.end(); ob.walkAt(-22, -14, 50); });
  await page.waitForSelector('#story-pin:not([hidden])');
  await page.keyboard.press('h');
  await page.waitForSelector('#story.story h2');
  assert.match(await card.innerText(), /Battle of Paulus Hook[\s\S]*Not certain[\s\S]*Sources/);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => `${ob.mode()} ${ob.history.reading}`), 'walk false', 'Esc closes the story first');
  await page.keyboard.press('h');
  await page.waitForFunction(() => { const s = ob.history.state(); return s.at === 1 && !s.reading && s.dots > 10 && document.querySelector('#story.way'); });
  assert.match(await card.innerText(), /Stop 2 of 9 · \d+ m/);
  await page.evaluate(() => { const s = ob.world.history.stops[1]; ob.walkAt(s.x - 6, s.y, 90); });
  await page.waitForFunction(() => ob.history.reading, null, { timeout: 5000 });
  // every stop from the list, with its pictures
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => ob.mode()), 'atlas');
  await card.waitFor({ state: 'hidden', timeout: 3000 }); // no card over the map
  const stops = await page.evaluate(() => ob.world.history.stops.map((s) => s.title));
  for (const [i, title] of stops.entries()) {
    await page.evaluate((n) => document.querySelectorAll('#history-list button')[n].click(), i);
    await page.waitForFunction((t) => document.querySelector('#story h2')?.textContent === t && [...document.querySelectorAll('#story img')].every((m) => m.complete && m.naturalWidth), title);
  }
  await page.click('#story [data-act=end]');
  assert.equal((await state()).at, null);
  // the monument opens its own story
  await page.evaluate(() => ob.walkAt(-8, 10, 68, 0.1));
  await page.waitForTimeout(300);
  assert(await page.evaluate(() => { const m = ob.world.history.monument, [x, y] = [ob._three.camera.position.x, -ob._three.camera.position.z]; return Math.hypot(m.x - x, m.y - y) < 12 && !!ob._three.scene.getObjectByName('battle-monument'); }));
  await page.close();
  await Promise.all([[390, 844], [844, 390], [360, 640]].map(async ([w, h]) => {
    const phone = await open({ isMobile: true, hasTouch: true, viewport: { width: w, height: h } });
    const check = async (what, clear) => assert.deepEqual(await phone.evaluate((clear) => {
      const box = (q) => { const e = document.querySelector(q); return e && e.offsetParent && getComputedStyle(e).visibility !== 'hidden' ? e.getBoundingClientRect() : null; }, c = box('#story'), hit = [];
      if (!c || c.left < 0 || c.right > innerWidth || c.bottom > innerHeight) return ['off screen'];
      for (const q of clear) { const b = box(q); if (b && b.left < c.right && b.right > c.left && b.top < c.bottom && b.bottom > c.top) hit.push(q); }
      for (const b of document.querySelectorAll('#story button')) if (b.offsetHeight < 43) hit.push('small button');
      return hit;
    }, clear), [], `${what}, ${w} × ${h}`);
    await phone.tap('#layers-toggle');
    await phone.evaluate(() => document.querySelector('#history-list button').scrollIntoView());
    await phone.tap('#history-list li:nth-child(9) button');
    await phone.waitForSelector('#story.story h2');
    assert(!(await phone.evaluate(() => document.body.classList.contains('layers-open'))), 'the layers panel closes');
    await phone.waitForTimeout(300);
    await check('story', ['#topbar', '#stick']);
    await phone.tap('#story [data-act=back]');
    await phone.waitForFunction(() => /Stop 8 of 9/.test(document.querySelector('#story').innerText));
    await check('way to a stop', ['#topbar', '#mini', '#stick', '#travel', '#field-tools']);
    await phone.tap('#story [data-act=jump]');
    await phone.waitForSelector('#story.story h2');
    await phone.tap('#story [data-act=close]');
    await phone.waitForFunction(() => /Read again/.test(document.querySelector('#story').innerText));
    await check('after a story', ['#topbar', '#mini', '#stick', '#travel', '#field-tools']);
    await phone.close();
  }));
  console.log(`history walk passed: ${legs.reduce((s, l) => s + l.metres, 0)} m on foot`);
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
  assert.match(await page.evaluate(() => { document.querySelector('#travel [data-mode=walk]').click(); return document.querySelector('#toast').textContent; }), /past its rim/);
  // pushing the stick past its rim is a phone's Shift
  await page.evaluate((s) => ob.walkAt(...s), START);
  await page.waitForTimeout(400);
  const fast = () => page.evaluate(() => ob.walk.keys.has('ShiftLeft'));
  await touch('touchStart', await point('#stick', 1, -0.3));
  assert(!(await fast()), 'an ordinary push walks');
  await touch('touchMove', await point('#stick', 1, -0.7));
  assert(await fast(), 'past the rim goes faster');
  await touch('touchEnd');
  assert(!(await fast()), 'letting go stops it');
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
    // a turning wheel passes through zero, so watch for a moment
    if (mode === 'bike') await page.waitForFunction(() => ['WheelFront', 'WheelRear', 'Crank'].every((n) => Math.abs(ob.ride.models.bike.getObjectByName(n).rotation.x) > 0.01), null, { timeout: 3000 });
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

// people on the sidewalks, and a bar you can walk into
async function streetLife() {
  const page = await open({ viewport: { width: 1280, height: 720 } });
  await page.waitForFunction(() => ob.people?.wardrobe.looks.length === 9);
  const r = await page.evaluate(async () => {
    const P = ob.people, cam = ob._three.camera, G = ob.garages[0], out = { openAtFirst: G.open }, frames = (n) => new Promise((done) => { const f = () => (n-- ? requestAnimationFrame(f) : done()); f(); });
    ob.setTime(14 * 60); ob.walkAt(-76, -121, 3); await frames(40);
    const share = () => { const s = P.stats(true); return [s.parties, s.withCompany / s.parties]; };
    out.day = share();
    out.faces = P.stats().faces;
    const drawn = () => P.group.children.filter((m) => m.isInstancedMesh && m.visible).reduce((n, m) => n + m.count, 0);
    out.drawn = drawn();
    out.walks = [[-75, -110], [150, 60], [-300, 0], [200, -250]].map(([x, y]) => P.rehearse(30, x, y, 0.1));
    // robots: on the sidewalks, in the neighbourhood, and polite
    out.robots = P.patrol(240);
    { const s = P.robots[0], k = P.group.getObjectByName('robots'), at = (d) => [s.x + s.hx * d, s.y + s.hy * d];
      s.bot.wait = 9; ob.walkAt(...at(-5), Math.atan2(s.hx, s.hy) * 180 / Math.PI); await frames(5); out.robotsDrawn = k.count;
      s.bot.wait = 0; for (let i = 0; i < 40; i++) P.walk(s, .05, { x: at(1)[0], y: at(1)[1] }); out.robotStops = s.v;
      ob.setTime(3 * 60); await frames(5); out.robotsAtNight = k.count; }
    // the two pigs: each with its own person, off the roadway, found by a search, glad to stop for you, and home at night
    { ob.setTime(13 * 60); out.pigs = { found: ob.search('pot belly pigs'), looks: P.pigs.map((s) => s.people[0].look), apart: Math.hypot(P.pigs[0].x - P.pigs[1].x, P.pigs[0].y - P.pigs[1].y), each: [], night: [] };
      const row = [...P.group.children].filter((m) => /^dog-pig/.test(m.name));
      for (const [i, s] of P.pigs.entries()) {
        const p = { home: s.home, far: 0, off: 0, seen: 0 };
        P.near = [s]; for (let k = 0; k < 2400; k++) { P.walk(s, .05, null); P.place(s, .05); if (k % 20 || k < 60) continue; p.seen++; p.far = Math.max(p.far, Math.hypot(s.dog.x - s.x, s.dog.y - s.y)); if (!P.open(s.dog.x, s.dog.y)) p.off++; }
        ob.search('pot belly pigs'); document.querySelectorAll('#search-results li[data-i]')[i].dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await frames(10);
        p.drawn = row[i].count; p.away = Math.hypot(cam.position.x - s.x, -cam.position.z - s.y);
        for (let k = 0; k < 80; k++) P.walk(s, .05, { x: s.x + s.hx * 2.8, y: s.y + s.hy * 2.8 }); p.stops = s.v; out.pigs.each.push(p);
        ob.setTime(3 * 60); await frames(5); out.pigs.night.push(row[i].count); ob.setTime(13 * 60);
      } }
    ob.setTime(3 * 60); await frames(5); out.night = share();
    ob.setTime(14 * 60); ob.setLayer('people', false); await frames(3); out.hidden = P.group.visible; ob.setLayer('people', true);
    // walk straight in from the street, up to the bar
    const go = (along, from, heading, seconds) => { const [x, y] = G.at(along, from), n = G.venue.front; ob.walkAt(x, y, Math.atan2(-n.nx, -n.ny) * 180 / Math.PI + heading); ob.walk.keys.add('KeyW'); for (let i = 0; i < seconds * 60; i++) ob.walk.update(1 / 60); ob.walk.keys.clear(); const [u, v] = [cam.position.x - n.x, -cam.position.z - n.y]; return { out: u * n.nx + v * n.ny, height: cam.position.y - ob.walk.eye - G.floor }; };
    G.update(14 * 60); out.inside = go(0, 6, 0, 4);
    out.table = go(-3.45, 4, 0, 3);
    G.update(9 * 60); out.shut = go(0, 6, 0, 4);
    G.update(14 * 60); out.wall = go(5.4, 2.4, 0, 3);
    // from among the tables, all along the front: out of a table, but never through the wall beside the door
    out.through = []; for (let a = -7; a <= 7; a += 0.2) if (Math.abs(a) > 2.2) { const w = go(a, 2.6, 0, 3); if (w.out < 0) out.through.push(+a.toFixed(1)); }
    ob.setMode('atlas'); ob.select(G.venue.building, false);
    out.record = document.querySelector('#inspector').innerText;
    return out;
  });
  assert(r.day[1] === 0.9 && r.day[0] > 300 && r.night[0] < r.day[0] / 5 && Math.abs(r.night[1] - 0.9) < 0.05, `nine in ten have company, by day and night: ${JSON.stringify([r.day, r.night])}`);
  assert(r.drawn > 20 && r.faces > 3 && r.hidden === false, `people are drawn and can be switched off: ${JSON.stringify([r.drawn, r.faces, r.hidden])}`);
  for (const w of r.walks) assert(w.parties > 10 && w.stuck === 0 && w.shut / w.seen < 0.01, `walkers keep moving and out of walls: ${JSON.stringify(w)}`);
  assert(r.robots.robots === 16 && !r.robots.shut && r.robots.off < r.robots.seen * .01 && r.robots.least > 12, `robots keep to the sidewalks and keep going: ${JSON.stringify(r.robots)}`);
  assert(r.robotsDrawn > 0 && r.robotStops < .05 && r.robotsAtNight === 0, `robots are drawn, stop for you and go home at night: ${JSON.stringify([r.robotsDrawn, r.robotStops, r.robotsAtNight])}`);
  { const p = r.pigs; assert(p.found.length === 2 && new Set(p.looks).size === 2 && p.apart > 100 && p.each.length === 2 && p.each.every((q) => q.home && q.far < 2.2 && q.off < q.seen * .02 && q.drawn === 1 && q.away < 7 && q.stops < .05) && p.night.join() === '0,0', `the two pigs: ${JSON.stringify(p)}`); }
  assert(r.inside.out < -3 && r.inside.out > -5.3 && Math.abs(r.inside.height) < 0.1, `you can walk in as far as the bar: ${JSON.stringify(r.inside)}`);
  assert(r.shut.out > 0 && r.table.out > 1.5 && r.wall.out > 0 && !r.through.length, `the closed door, tables and walls are solid: ${JSON.stringify([r.shut, r.table, r.wall, r.through])}`);
  assert(/garage door/.test(r.record) && /Local knowledge/i.test(r.record) && /Illustrative/i.test(r.record), 'the record says where the open front comes from');
  assert(r.openAtFirst, 'the Lobster Garage is open at the time the model starts');
  console.log(`street life passed: ${r.day[0]} parties by day, ${r.night[0]} at 3 am; the bar stops you ${(-r.inside.out).toFixed(1)} m inside`);
  await page.close();
}

// the test block: paving, parked cars and trees with their own shapes
/** Windsor's four courtyards, two in each building: shut to walkers, open to a jet pack, with sloping roofs to land on and one pool to stand in. */
async function courtyard() {
  const page = await open({ viewport: { width: 900, height: 600 } });
  const all = await page.evaluate(() => ob.world.buildings.filter((o) => o.facade?.yard).map((b) => {
    const y = b.facade.yard, F = ob.footprints, [[ax, ay], [bx, by]] = y.axis, l = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / l, dy = (by - ay) / l, side = Math.sign(y.entrances[0][0]);
    const at = (u, v) => [ax + dx * u - dy * v, ay + dy * u + dx * v], top = (u, v) => F.topAt(...at(u, v)) - b.gnd, mid = y.pool?.reduce(([p, q], [u, v]) => [p + u / y.pool.length, q + v / y.pool.length], [0, 0]);
    // walk at each gate, up its steps and at the walls beside it, from the sidewalk
    const reached = y.entrances.flatMap(([eu, ev]) => [-7.5, -3, 0, 4, 7.5].map((d) => { let [x, z] = at(eu + d, ev - 6); for (let i = 0; i < 120; i++) [x, z] = F.slide(x, z, -dy * .1, dx * .1, (p, q) => F.wall(p, q, true)); return (x - ax) * -dy + (z - ay) * dx - ev; }));
    const steps = y.entrances.map(([u, v, foot]) => [top(u, v - 1) - y.stairs.rise, top(u - 4.9, v - 1) - foot, top(u + 4.9, v - 1) - foot, top(u, v + 1.5) - y.z]);
    // drop onto the paving, into the pool and onto the roof
    const land = (u, v) => { const [x, z] = at(u, v); ob.rideAt('jet', x, z, 0); ob.ride.z = b.gnd + 24; ob.ride.landed = false; ob.ride.prevKind = null; ob.ride.toggleJet(); for (let i = 0; i < 1500 && !ob.ride.landed; i++) ob.ride.update(1 / 60); return [ob.ride.landed, ob.ride.z - b.gnd]; };
    const spots = { ...Object.fromEntries(y.entrances.map(([u, v], i) => [`paving ${i + 1}`, [u, v + 1.6]])), ...(mid ? { pool: mid } : {}), ridge: [side * 11, 25], eave: [side * 2, 25] };
    const e = b.facade.entry, [[px, py], [qx, qy]] = e.line, m = Math.hypot(qx - px, qy - py), ex = (qx - px) / m, ey = (qy - py) / m, out = (p, o) => [px + ex * p + ey * o, py + ey * p - ex * o], h = (p, o) => +(F.topAt(...out(p, o)) - b.gnd).toFixed(2), c = (e.steps[0] + e.steps[1]) / 2, w = e.ramp.wide, porch = {
      roof: h(c, .8), steps: [.05, .5, .95].map((t) => h(c, e.deep + e.run * t)), ramp: [h(e.ramp.from + Math.sign(e.ramp.to - e.ramp.from) * .1, w[0] / 2), h((e.ramp.to + e.ramp.back) / 2, w[0]), h(e.ramp.end + Math.sign(e.ramp.to - e.ramp.end) * .1, w[0] + w[1] / 2)], street: F.topAt(...out(c, e.deep + e.run + .5)) };
    { const [x, z] = out(c, .8); ob.rideAt('jet', x, z, 0); ob.ride.z = b.gnd + 9; ob.ride.landed = false; ob.ride.prevKind = null; ob.ride.toggleJet(); for (let i = 0; i < 1500 && !ob.ride.landed; i++) ob.ride.update(1 / 60); porch.landed = ob.ride.landed && ob.ride.z - b.gnd; }
    return { porch, id: b.id, z: y.z, ways: y.entrances.length, reached, steps, street: top(side * 35, 60), spots: Object.fromEntries(Object.entries(spots).map(([k, p]) => [k, [top(...p), ...land(...p)]])) };
  }));
  const drawn = await page.evaluate(() => { const l = []; ob._three.scene.traverse((o) => { if (o.name === 'courtyard') l.push(o.children.length); }); return l; });
  assert(all.length === 2 && all.every((r) => r.ways === 2) && drawn.length === 2 && drawn.every((n) => n > 6), `two buildings with two ways in each are drawn: ${JSON.stringify([all.map((r) => r.ways), drawn])}`);
  for (const { id, porch: p } of all) assert(Math.abs(p.landed - p.roof) < .4 && p.roof > 4.5 && p.steps[0] > p.steps[1] && p.steps[1] > p.steps[2] && p.ramp[0] > p.ramp[1] && p.ramp[1] > p.ramp[2] && p.street < 0, `${id}: the porch, its steps and its ramp are solid, each at its own height: ${JSON.stringify(p)}`);
  for (const r of all) {
    assert(r.reached.every((v) => v < .1), `${r.id}: the courtyards are shut from the sidewalk: ${r.reached.map((v) => v.toFixed(2))}`);
    assert(r.steps.every(([a, b, c, d]) => Math.abs(a) < .01 && b >= 0 && b < .2 && c >= 0 && c < .2 && Math.abs(d) < .01), `${r.id}: steps climb from the sidewalk to each gate: ${JSON.stringify(r.steps)}`);
    assert(r.spots.ridge[0] > 18.5 && r.spots.eave[0] < 16.6 && r.street < 0 && (!r.spots.pool || r.spots.pool[0] < r.z - 1), `${r.id}: pool, ridge, eaves and the street have their own heights: ${JSON.stringify([r.spots, r.street])}`);
    for (const [name, [want, down, z]] of Object.entries(r.spots)) assert(down && Math.abs(z - want) < .4, `${r.id}: a jet pack lands on the ${name}: ${z}, not ${want}`);
  }
  await page.close();
  console.log(`courtyard passed: ${all.map((r) => `${r.ways} gates shut on foot, landed on ${Object.entries(r.spots).map(([k, v]) => `${k} ${v[2].toFixed(2)}`).join(', ')} m up`).join('; ')}`);
}

/** The waterfront: walkways to stroll under, boards to stand on, and things that stop you. */
async function waterfront() {
  const page = await open({ viewport: { width: 900, height: 600 } });
  const r = await page.evaluate(() => {
    const p = ob.world.places.promenade, F = ob.footprints, S = (x, y) => ob.walk.surface(x, y), pairs = (l) => l.flatMap((_, i) => (i % 2 ? [] : [[l[i], l[i + 1]]])), free = (x, y) => !F.wall(x, y, true);
    const mid = (l) => pairs(l).reduce(([a, b], [x, y], _, q) => [a + x / q.length, b + y / q.length], [0, 0]), walks = p.walkways.map((w) => { const [A, B, C, D] = pairs(w.roof), m = (P, Q) => [(P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2], a = m(A, D), b = m(B, C); return Array.from({ length: 17 }, (_, i) => { const t = (i + 1) / 18; return free(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); }); });
    const m = p.memorial, [ax, ay] = pairs(m.steps.line)[3], heights = []; for (let i = -2; i < 9; i++) heights.push(+S(ax + i * .45, ay - i * .07).toFixed(2));
    const pots = p.umbrellas.map((q) => free(q.x, q.y)), f = pairs(p.playground.fence).slice(0, -1).map(([x, y], i) => { const [u, v] = pairs(p.playground.fence)[i + 1]; return free((x + u) / 2, (y + v) / 2); });
    const out = p.umbrellas.map((q) => S(q.x + 1, q.y)), scene = ob._three.scene;
    // the boardwalk's paving: a step above the ground everywhere, and the raised beds are solid
    const v = p.paving, [ax0, ay0, bx0, by0] = v.axis, l = Math.hypot(bx0 - ax0, by0 - ay0), dx = (bx0 - ax0) / l, dy = (by0 - ay0) / l, on = (u, w) => [ax0 + dx * u - dy * w, ay0 + dy * u + dx * w], rise = [];
    for (const { box: [u0, u1, v0, v1], ring } of v.panels) if (!ring) for (const s of [.1, .5, .9]) for (const t of [.1, .5]) { const q = on(u0 + (u1 - u0) * s, v0 + (v1 - v0) * t); rise.push(S(...q) - ob.groundAt(...q)); }
    const beds = p.seatWalls.map(({ line: [x, y, a, b] }) => { const c = (x + a) / 2 - dy * 1.3, d = (y + b) / 2 + dx * 1.3; return free(c, d); }), planter = free(...mid(p.planter.ring));
    return { paved: [Math.min(...rise), rise.sort((a, b) => a - b)[Math.floor(rise.length * .8)]], beds, planter, walks, heights, pots, f, boards: [Math.min(...out), Math.max(...out)], tower: free(...p.playground.tower), stone: free(m.stone.x, m.stone.y), hand: free(p.hand.x, p.hand.y), post: free(p.posts[4].x, p.posts[4].y), mid: free(...mid(p.playground.ring)),
      names: ['pier-boards', 'pier-umbrellas', 'promenade-lamps', 'memorial-beams', 'memorial-date', 'playground-slide', 'bronze-hand', 'walkway-roofs', 'pavilion-roofs', 'boardwalk-slabs', 'boardwalk-panels'].filter((n) => !scene.getObjectByName(n)) };
  });
  assert(!r.names.length, `the waterfront is drawn: ${r.names}`);
  assert(r.walks.flat().every(Boolean), `you can walk the length of both covered walkways: ${JSON.stringify(r.walks)}`);
  assert(!r.pots.some(Boolean) && !r.f.some(Boolean) && !r.tower && !r.stone && !r.hand && !r.post, `umbrellas, the playground's fence and tower, the memorial's stone, the hand and the posts are solid: ${JSON.stringify(r)}`);
  assert(r.paved[0] > .06 && r.paved[1] < .2, `the boardwalk's brick is what you stand on, just above the ground: ${r.paved}`);
  assert(!r.beds.some(Boolean) && !r.planter, `the raised beds of trees are solid: ${r.beds}, ${r.planter}`);
  assert(r.boards[1] - r.boards[0] < .1, `the pier's boards are level: ${r.boards}`);
  const down = r.heights.slice(1).map((z, i) => r.heights[i] - z);
  assert(r.heights[0] - r.heights.at(-1) > .3 && Math.max(...down) < .3 && Math.min(...down) > -.05, `the memorial's steps lead down to the boardwalk: ${r.heights}`);
  await page.close();
  console.log(`waterfront passed: both walkways open, steps ${r.heights[0]} to ${r.heights.at(-1)} m, boards level at ${r.boards[0].toFixed(2)} m`);
}

/** The photo walls: on every building at street level, with railings only on the stoops near you. */
async function walls() {
  const page = await open({ viewport: { width: 1280, height: 720 } });
  const r = await page.evaluate(async () => {
    const f = ob.buildings.facades, cam = ob._three.camera, frames = (n) => new Promise((done) => { const g = () => (n-- ? requestAnimationFrame(g) : done()); g(); });
    const near = () => f.cells.filter((c) => c.mesh), away = (c) => Math.hypot(c.x - cam.position.x, -c.y - cam.position.z), out = { stoops: f.stoops.length, spots: [], slow: 0 };
    const railings = f.railings; let spent = 0;
    f.railings = function (...a) { const t = performance.now(); railings.apply(this, a); spent += performance.now() - t; };
    const doors = [...f.stoops].sort((a, b) => a.w.ax - b.w.ax || a.w.ay - b.w.ay), memory = ob._three.renderer.info.memory;
    for (let lap = 0; lap < 2; lap++) {
      for (let k = 0; k < 6; k++) {
        // a door past the edge of the area cannot be walked to: take the next one
        for (let i = Math.floor(k * (doors.length - 1) / 6); i < doors.length; i++) {
          const { w } = doors[i], x = w.ax + w.dy * 5, y = w.ay - w.dx * 5;
          ob.walkAt(x, y, 0);
          if (Math.hypot(cam.position.x - x, -cam.position.z - y) < 5) break;
        }
        for (let i = 0; i < 40; i++) { spent = 0; await frames(1); out.slow = Math.max(out.slow, spent); }
        if (lap) out.spots.push([near().length, Math.round(Math.max(...near().map(away))), Math.round(Math.min(...near().map(away))), near().every((c) => c.mesh.geometry.attributes.position.array.every(Number.isFinite))]);
      }
      out[lap ? 'after' : 'before'] = memory.geometries;
    }
    f.railings = railings;
    out.fine = f.closeUp.every((m) => m.material === f.fineMaterial); out.all = f.closeUp.length === f.group.children.filter((m) => m.geometry?.attributes.aCol).length - near().length;
    ob.setMode('atlas'); await frames(4); out.atlas = [near().length, f.closeUp.every((m) => m.material === f.material)];
    return out;
  });
  assert(r.fine && r.all, 'every wall has the finer look at street level');
  assert(r.stoops > 100 && r.spots.every(([n, far, close, ok]) => n > 0 && far <= 82 && close < 25 && ok), `stoops near you have railings, and only those: ${JSON.stringify(r.spots)}`);
  assert(r.after <= r.before + 12, `railings left behind are cleared from memory: ${r.before} then ${r.after}`);
  assert(r.slow < 14, `railings appear without a hitch: ${r.slow.toFixed(1)} ms in the worst frame`);
  assert(r.atlas[0] === 0 && r.atlas[1], 'the map view keeps the light walls');
  // signs seen in a photograph hang where it shows them, and old lettering stands for no business
  const signs = await page.evaluate(() => { const f = ob.buildings.facades, at = (id) => { const s = f.fronts.get(id); return s && [s.x, s.y, s.nx, s.ny]; }; return { tj: at('local-trader-joes'), sussex: at('local-87-sussex'), old: f.signs.filter((s) => !s.poi).map((s) => s.name).join(' '), ids: [...f.fronts.keys()].every(Boolean) }; });
  assert(signs.tj && signs.tj[2] < -.95 && signs.tj[1] > -100 && signs.sussex[3] > .95, `Trader Joe's sign is on Greene Street near Sussex, and 87 is on Sussex: ${JSON.stringify(signs)}`);
  assert(/THOMSON.*PATTERN MAKERS/.test(signs.old) && signs.ids, `old lettering is drawn and names no business: ${signs.old}`);
  const drawn = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  drawn.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await drawn.goto(page.url().split('?')[0].split('#')[0] + '?photo=off');
  await drawn.waitForFunction(() => window.ob?.ready);
  assert(await drawn.evaluate(async () => { ob.walkAt(0, 0, 0); await new Promise((d) => setTimeout(d, 500)); return ob.photos.uPhoto.value.image.width === 1; }), '?photo=off draws the walls without photos');
  await drawn.close();
  console.log(`walls passed: ${r.stoops} stoops, railings on ${Math.min(...r.spots.map((s) => s[0]))} to ${Math.max(...r.spots.map((s) => s[0]))} squares near you, ${r.slow.toFixed(1)} ms at most`);
  await page.close();
}

/** Paving, parked cars and tree shapes: closely on one block of Sussex Street, then over the whole area. */
async function streetDetail() {
  const page = await open({ viewport: { width: 1280, height: 720 } });
  const r = await page.evaluate(async () => {
    const out = {}, cam = ob._three.camera, frames = (n) => new Promise((done) => { const f = () => (n-- ? requestAnimationFrame(f) : done()); f(); });
    const A = [-28.7, -47.9], B = [112.8, -68.3], L = Math.hypot(B[0] - A[0], B[1] - A[1]), d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L];
    const at = (u, v) => [A[0] + d[0] * u - d[1] * v, A[1] + d[1] * u + d[0] * v], across = Math.atan2(-d[1], d[0]) * 180 / Math.PI;
    const walk = (u, v, heading, seconds) => { ob.walkAt(...at(u, v), heading); ob.walk.keys.add('KeyW'); let worst = 0, y = cam.position.y; for (let i = 0; i < seconds * 60; i++) { ob.walk.update(1 / 60); worst = Math.max(worst, Math.abs(cam.position.y - y)); y = cam.position.y; } ob.walk.keys.clear(); const x = cam.position.x - A[0], q = -cam.position.z - A[1]; return { v: q * d[0] - x * d[1], u: x * d[0] + q * d[1], worst }; };
    ob.walkAt(...at(60, 0), 99); await frames(20);
    const all = ob.parked.cars, cars = all.map((c) => { const x = c.x - A[0], y = c.y - A[1]; return { u: x * d[0] + y * d[1], v: -x * d[1] + y * d[0] }; }).filter((c) => c.u > 0 && c.u < L && Math.abs(c.v) < 6);
    out.cars = cars.length;
    // every car is solid from the roadway, clear of the crossings, on the road and off the sidewalks
    out.through = cars.filter((c) => Math.abs(walk(c.u, 0, across + (c.v > 0 ? 0 : 180), 1.4).v) > 3.1).map((c) => c.u);
    out.badly = cars.filter((c) => c.u < 14 || c.u > L - 10).map((c) => [+c.u.toFixed(1), +c.v.toFixed(2)]);
    // a walker can still get between them, and up to the houses without a jolt
    out.gaps = [1, -1].map((s) => { let n = 0; for (let u = 20; u < L - 16; u += .35) if (Math.abs(walk(u, 0, across + (s > 0 ? 0 : 180), 1.5).v) > 5.5) n++; return n; });
    out.jolt = Math.max(...[30, 55, 90, 115].flatMap((u) => [1, -1].map((s) => walk(u, s * 6, across + (s > 0 ? 0 : 180), 1).worst)));
    // the paving covers the ground between the sidewalk and the walls
    // (the lot at the Washington Street corner is open ground and keeps its photo)
    out.bare = 0; out.tested = 0;
    for (let u = 22; u < L - 12; u += 2) for (const s of [1, -1]) for (let v = 7; v < 10; v += .5) { const [x, y] = at(u, v * s); if (ob.footprints.at(x, y) >= 0 || s > 0 && u < 43) continue; out.tested++; if (ob.paving.mesh && ob.walk.surface(x, y) < ob.groundAt(x, y) + .04) out.bare++; }
    // everywhere: on the street, solid, off buildings, tracks and crossings, one car to a place, and nobody walks through them
    const R = ob.world.roads, seg = (x, y, c) => { let m = 1e9; for (let i = 0; i + 3 < c.length; i += 2) { const dx = c[i + 2] - c[i], dy = c[i + 3] - c[i + 1], t = Math.max(0, Math.min(1, ((x - c[i]) * dx + (y - c[i + 1]) * dy) / (dx * dx + dy * dy || 1))); m = Math.min(m, Math.hypot(c[i] + dx * t - x, c[i + 1] + dy * t - y)); } return m; };
    const crossings = R.filter((r) => r.kind === 'crossing'), tracks = ob.world.transit.rails.filter((r) => r.kind === 'light_rail' && !r.tunnel), corner = (c, a, b) => [c.x + c.hx * a - c.hy * b, c.y + c.hy * a + c.hx * b];
    out.all = all.length;
    out.wrong = all.filter((c, i) => !ob.parked.blocked(c.x, c.y) || !ob.footprints.wall(c.x, c.y) || [[2.3, .9], [2.3, -.9], [-2.3, .9], [-2.3, -.9]].some(([a, b]) => { const [x, y] = corner(c, a, b); return ob.footprints.at(x, y) >= 0; }) ||
      crossings.some((r) => seg(c.x, c.y, r.c) < 2.4) || tracks.some((r) => seg(c.x, c.y, r.c) < 2.4) || all.some((o, j) => j > i && Math.hypot(o.x - c.x, o.y - c.y) < 1.8)).map((c) => [Math.round(c.x), Math.round(c.y), R[c.ri].name]);
    const hit = (r, x, y) => { let q = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) q = !q; return q; };
    out.platform = all.filter((c) => [[0, 0], [2.2, .9], [2.2, -.9], [-2.2, .9], [-2.2, -.9]].some(([a, b]) => ob.world.transit.platforms.some((p) => hit(p.c, ...corner(c, a, b))))).length;
    out.kerb = all.filter((c) => { const mid = ob.walk.surface(c.x, c.y); return [[2.2, .95], [2.2, -.95], [-2.2, .95], [-2.2, -.95]].some(([a, b]) => ob.walk.surface(...corner(c, a, b)) > mid + .11 + .06 * Math.abs(a)); }).map((c) => [Math.round(c.x), Math.round(c.y), R[c.ri].name]);
    out.banned = all.filter((c) => { const r = R[c.ri], left = r.c.length && (() => { let best = 1e9, side = 0; for (let i = 0; i + 3 < r.c.length; i += 2) { const m = seg(c.x, c.y, r.c.slice(i, i + 4)); if (m < best) { best = m; side = (r.c[i + 2] - r.c[i]) * (c.y - r.c[i + 1]) - (r.c[i + 3] - r.c[i + 1]) * (c.x - r.c[i]); } } return side > 0; })(); return (left ? r.parkL : r.parkR) === 'no'; }).length;
    // up to the houses along other streets, without a jolt and on concrete
    out.steps = [[84, -20], [-26, -20], [-60, 175], [-120, -128], [-60, 100], [-150, -30]].map(([x, y]) => { let worst = 0; for (const h of [0, 90, 180, 270]) { ob.walkAt(x, y, h); ob.walk.keys.add('KeyW'); let z = cam.position.y; for (let i = 0; i < 240; i++) { ob.walk.update(1 / 60); worst = Math.max(worst, Math.abs(cam.position.y - z)); z = cam.position.y; } ob.walk.keys.clear(); } return +worst.toFixed(3); });
    ob.walkAt(...at(60, 0), 99); await frames(20);
    // light rail: nothing lies over the rails, not even a crosswalk, and no made-up sidewalk runs between them
    const cells = new Map(), hidden = [];
    for (const name of ['streets', 'Estimated sidewalks', 'rails', 'track-paving']) ob._three.scene.traverse((m) => {
      if (m.name !== name) return;
      const P = m.geometry.getAttribute('position');
      for (let i = 0; i < P.count; i += 3) {
        const t = [0, 1, 2].map((k) => [P.getX(i + k), -P.getZ(i + k), P.getY(i + k)]), xs = t.map((q) => q[0] / 5), ys = t.map((q) => q[1] / 5), it = { t, rail: /^(rails|track)/.test(name) };
        for (let a = Math.floor(Math.min(...xs)); a <= Math.max(...xs); a++) for (let b = Math.floor(Math.min(...ys)); b <= Math.max(...ys); b++) { const k = `${a},${b}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(it); }
      }
    });
    const tops = (x, y) => { const z = [-1e9, -1e9]; for (const { t: [A, B, C], rail } of cells.get(`${Math.floor(x / 5)},${Math.floor(y / 5)}`) ?? []) { const d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]), u = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / d, v = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / d; if (u >= 0 && v >= 0 && u + v <= 1) z[+rail] = Math.max(z[+rail], u * A[2] + v * B[2] + (1 - u - v) * C[2]); } return z; };
    out.railSpots = 0;
    for (const r of tracks) for (const [a, b] of r.beds ?? []) { let s = 0; for (let i = 0; i + 3 < r.c.length; i += 2) { const [ax, ay, bx, by] = r.c.slice(i, i + 4), l = Math.hypot(bx - ax, by - ay), hx = (bx - ax) / l, hy = (by - ay) / l; for (let k = .4; k < l; k += 2.5) if (s + k > a + 1 && s + k < b - 1) for (const o of [-.74, .74]) { const [other, rail] = tops(ax + hx * k - hy * o, ay + hy * k + hx * o); out.railSpots++; if (other > rail) hidden.push([r.id, Math.round(s + k), +(other - rail).toFixed(3)]); } s += l; } }
    out.hidden = hidden;
    const kinds = ob.trees.group.getObjectByName('species-trees'), own = kinds.children.reduce((n, m) => n + m.count, 0) / 2;
    out.trees = own; out.shown = kinds.visible;
    // a block tree can still be picked and inspected, on foot and in the air
    const mine = ob.world.trees.findIndex((t) => t.id === 'tree-6733'), t = ob.world.trees[mine];
    ob.rideAt('jet', t.x, t.y - 20, 0); ob.ride.z = t.g + 30; ob.ride.landed = false; await frames(10);
    out.jet = kinds.visible; ob.select('tree-6733', false); await frames(3); out.record = document.querySelector('#inspector').innerText;
    ob.setLayer('cars', false); await frames(2); out.off = ob.parked.group.visible; out.free = Math.abs(walk(cars[0].u, 0, across + (cars[0].v > 0 ? 0 : 180), 1.4).v); ob.setLayer('cars', true);
    ob.setMode('atlas'); await frames(5); out.atlas = kinds.visible;
    return out;
  });
  assert(r.cars > 25 && !r.through.length && !r.badly.length, `parked cars are solid and well placed: ${JSON.stringify([r.cars, r.through, r.badly])}`);
  assert(r.all > 1200 && !r.wrong.length && !r.banned, `parked cars are well placed everywhere: ${JSON.stringify([r.all, r.wrong.length, r.wrong.slice(0, 8), r.banned])}`);
  assert.equal(r.platform, 0, 'no parked car stands on a Light Rail platform');
  assert(!r.kerb.length, `no parked car stands on a sidewalk: ${JSON.stringify([r.kerb.length, r.kerb.slice(0, 8)])}`);
  assert(r.steps.every((n) => n < .25), `no jolts on the other streets: ${r.steps}`);
  assert(r.gaps.every((n) => n > 8), `you can walk between the cars: ${r.gaps}`);
  assert(r.jolt < 0.12, `no jolt walking up to the houses: ${r.jolt}`);
  assert(r.tested > 200 && r.bare === 0, `paving reaches the houses: ${JSON.stringify([r.bare, r.tested])}`);
  assert(r.trees >= 20 && r.shown && r.jet && !r.atlas && /London Plane/i.test(r.record), `the block's trees show at street level and in the air: ${JSON.stringify([r.trees, r.shown, r.jet, r.atlas])}`);
  assert(r.railSpots > 1500 && r.hidden.length < r.railSpots * .01, `the rails show in the street: ${JSON.stringify([r.railSpots, r.hidden.length, r.hidden.slice(0, 8)])}`);
  assert(r.off === false && r.free > 5, 'switching the cars off clears the way');
  // the photo walls: all six pictures arrive and replace the plain colours
  const photos = await page.evaluate(async () => {
    const got = () => performance.getEntriesByType('resource').filter((e) => /textures\/(brick|stone|stucco)(_bump\.jpg|\.webp)$/.test(e.name) && e.responseStatus === 200).length;
    for (let i = 0; i < 100 && (got() < 6 || ob.photos.uPhoto.value.image.width < 512); i++) await new Promise((r) => setTimeout(r, 100));
    return { got: got(), size: [ob.photos.uPhoto, ob.photos.uBump].map((u) => [u.value.image.width, u.value.image.depth]) };
  });
  assert(photos.got === 6 && photos.size.every(([w, d]) => w === 512 && d === 3), `the wall photos arrive: ${JSON.stringify(photos)}`);
  const old = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await old.goto(page.url().split('?')[0].split('#')[0] + '?block=off');
  await old.waitForFunction(() => window.ob?.ready);
  assert(await old.evaluate(() => !ob.parked && !ob.paving && !ob.trees.group.getObjectByName('species-trees')), '?block=off shows the street as it was');
  await old.close();
  console.log(`street detail passed: ${r.all} parked cars (${r.cars} on the Sussex block), ${r.trees} shaped trees around it, ${r.tested} spots of paving, rails in view at ${r.railSpots - r.hidden.length} of ${r.railSpots} spots`);
  await page.close();
}

/** Eight minutes of traffic, stepped as fast as the machine allows: nobody touches anybody, nobody stays stuck. */
async function traffic() {
  const page = await open({ viewport: { width: 900, height: 600 } }, '#quality=high');
  await page.waitForFunction(() => ob.driving?.links.length, null, { timeout: 20_000 });
  const r = await page.evaluate(async () => {
    const D = ob.driving, W = ob.people, T = ob.trams, roads = ob.world.roads, hits = [], wrong = [];
    ob.setTime(1020);
    ob.walkAt(-20, -60, 98);
    await new Promise((done) => setTimeout(done, 500));
    const live = D.update;
    D.update = () => {};
    D.player = null;
    // each street keeps to its one-way direction
    for (const l of D.links) if (roads[l.ri].oneway) {
      const c = roads[l.ri].c, [a, b] = [l.c[0], l.c[1]];
      let best = Infinity, dot = 1;
      for (let i = 0; i + 3 < c.length; i += 2) { const dx = c[i + 2] - c[i], dy = c[i + 3] - c[i + 1], m = Math.hypot(dx, dy) || 1, t = Math.max(0, Math.min(1, ((a[0] - c[i]) * dx + (a[1] - c[i + 1]) * dy) / m / m)), d = Math.hypot(c[i] + dx * t - a[0], c[i + 1] + dy * t - a[1]); if (d < best) { best = d; dot = dx * (b[0] - a[0]) + dy * (b[1] - a[1]); } }
      if (dot < 0) wrong.push(roads[l.ri].name);
    }
    const corners = (c) => [[2.2, .9], [2.2, -.9], [-2.2, .9], [-2.2, -.9]].map(([a, b]) => [c.x + c.hx * a - c.hy * b, c.y + c.hy * a + c.hx * b]);
    let samples = 0, rail = 0, moved = 0, stuck = 0, slowest = 0;
    const tram = T.runs.map((q) => q.s);
    let trams = 0;
    for (let t = 0; t < 4800; t++) {
      T.step(.1);
      T.runs.forEach((q, i) => { trams += Math.abs(q.s - tram[i]) < 5 ? Math.abs(q.s - tram[i]) : 0; tram[i] = q.s; });
      for (const s of W.about) { W.walk(s, .1, null); W.place(s, .1); }
      const began = performance.now();
      D.keep(0, -60, 1020, () => false);
      D.step(.1);
      slowest = Math.max(slowest, performance.now() - began);
      if (t % 600 === 0) await new Promise((done) => setTimeout(done));
      if (t % 5) continue;
      const sweeps = T.sweeps(), folk = W.crossers().filter((q) => !q.soon);
      for (const c of D.cars) {
        samples++; moved += c.v * .5; stuck = Math.max(stuck, c.stuck);
        if (c.pieces.some((q) => q.line.tracks && q.s0 < c.s && q.s0 + q.line.len > c.s)) rail++;
        const spots = corners(c), at = `${Math.round(c.x)}, ${Math.round(c.y)}`;
        if (D.cars.some((o) => o !== c && spots.some(([x, y]) => D.inside(o, x, y)))) hits.push(`car at ${at}`);
        if (spots.some(([x, y]) => ob.parked.find(x, y) >= 0)) hits.push(`parked car at ${at}`);
        if (spots.some(([x, y]) => ob.footprints.at(x, y) >= 0)) hits.push(`wall at ${at}`);
        if (sweeps.some((w) => { for (let d = -w.long; d <= 0; d += 2) if (D.inside(c, ...w.at(d), 1.1, 0)) return true; return false; })) hits.push(`tram at ${at}`);
        if (folk.some((q) => D.inside(c, q.x, q.y, .1, .1))) hits.push(`person at ${at}`);
      }
    }
    // stand in the road in front of one: it stops short of you, and you cannot walk through it
    const c = D.cars.find((c) => c.v > 5 && c.why === '' && !c.held.length && c.pieces[0].s0 + c.pieces[0].line.len > c.s + 35), you = c && D.at(c, c.s + 24);
    let gap = NaN, v = NaN;
    if (c) { D.player = { x: you[0], y: you[1] }; for (let i = 0; i < 150; i++) D.step(.1); gap = Math.hypot(c.x - you[0], c.y - you[1]) - 2.3; v = c.v; }
    const solid = c && ob.footprints.wall(c.x, c.y, true);
    D.player = null;
    // skipping to the next stop works with a car standing on the track, and leaves none under a tram
    const run = T.runs[0], [bx, by] = T.point(run.c, run.at, run.s + 20), block = D.cars[0];
    Object.assign(block, { x: bx, y: by });
    const from = run.s, skipped = T.skip(() => Math.abs(run.s - from) > 60 && run.wait > 0) && !T.sweeps().some((w) => { for (let d = -w.long; d <= 0; d += 2) if (D.cars.some((o) => D.inside(o, ...w.at(d), 1.1, 0))) return true; return false; });
    ob.setLayer('cars', false);
    const hidden = !D.group.visible && !(c && ob.footprints.wall(c.x, c.y, true));
    ob.setLayer('cars', true);
    D.update = live;
    return { cars: D.cars.length, hits: [...new Set(hits)], wrong, samples, speed: moved / samples / .5, onRails: rail / samples * D.cars.length, stuck, slowest, trams, gap, v, solid, hidden, skipped };
  });
  assert.deepEqual(r.wrong, [], 'cars follow the one-way streets');
  assert(r.cars > 20, `cars are about: ${r.cars}`);
  assert(r.hits.length < 3, `cars touch nothing: ${r.hits.slice(0, 6).join('; ')}`);
  assert(r.speed > 3 && r.stuck < 60, `traffic flows: ${r.speed.toFixed(1)} m/s, longest stop ${r.stuck.toFixed(0)} s`);
  assert(r.onRails > .5, `some share the tracks on Essex Street: ${r.onRails.toFixed(1)} on average`);
  assert(r.trams > 1500, `trams still get through: ${r.trams.toFixed(0)} m`);
  assert(r.v === 0 && r.gap > .8 && r.gap < 8 && r.solid, `a car stops for you: ${r.gap} m away at ${r.v} m/s`);
  assert(r.skipped, 'a ride can skip ahead past a car on the track');
  assert(r.hidden, 'cars can be switched off');
  console.log(`traffic passed: ${r.cars} cars at ${r.speed.toFixed(1)} m/s on average, ${r.onRails.toFixed(1)} on the Essex Street tracks, ${r.hits.length} touches in ${r.samples} looks, ${r.slowest.toFixed(1)} ms at most`);
  await page.close();
}

/** Exchange Place plaza: you cannot walk through the name wall, and it is free of cars. */
async function plaza() {
  const page = await open();
  await page.waitForFunction(() => ob.parked && ob.driving?.cars?.length !== 0);
  await page.evaluate(() => { ob.walkAt(365, 142.3, 100, 0); });
  await page.waitForTimeout(400);
  const k = await page.evaluate(() => ob.world.places.landmarks.katyn);
  await page.keyboard.down('w'); await page.waitForTimeout(2600); await page.keyboard.up('w');
  const at = await page.evaluate(() => [ob._three.camera.position.x, -ob._three.camera.position.z]);
  assert(at[0] > 367 && at[0] < k.wall[2] + 1, `the name wall stops you: ${at}`);
  const seen = await page.evaluate(() => ['katyn-memorial', 'path-front'].map((n) => !!ob._three.scene.getObjectByName(n)?.visible));
  assert(seen.every(Boolean), 'the memorial and the station front are drawn');
  // no car, parked or moving, on the part that is closed to them
  const cars = await page.evaluate(() => { let n = 0; for (let x = 368; x < 394; x += .5) for (let y = 128; y < 153; y += .5) if (ob.parked.blocked(x, y) || ob.driving.blocked(x, y)) n++; return n; });
  assert.equal(cars, 0, 'no cars on the plaza');
  // the wall and the office on the roof of 138 Essex Street keep you on the deck, whichever way you walk
  for (const heading of [80, 170, 260, 350]) {
    await page.evaluate((h) => { ob.rideAt('jet', -259.3, -156, h); ob.ride.z = 18.5; }, heading);
    await page.keyboard.down('q'); await page.waitForTimeout(1200); await page.keyboard.up('q');
    await page.keyboard.down('w'); await page.waitForTimeout(3500); await page.keyboard.up('w');
    const r = await page.evaluate(() => { const b = ob.world.buildings.find((q) => q.deck); return { z: ob.ride.z, want: b.gnd + b.h, landed: ob.ride.landed, x: ob.ride.x, y: ob.ride.y }; });
    assert(r.landed && Math.abs(r.z - r.want) < .1 && Math.hypot(r.x + 259.3, r.y + 156) > 1, `you stay on the walled roof: ${heading} ${JSON.stringify(r)}`);
  }
  console.log('plaza passed: the memorial stops you, no cars around it; a walled roof keeps you on it');
  await page.close();
}

/** The Statue of Liberty: named where she can be seen, a closer look, and the way back. */
async function statue() {
  const page = await open({ viewport: { width: 1280, height: 720 } });
  await page.waitForFunction(() => window.ob.lookout);
  const pill = page.locator('.eat.far'), fov = () => page.evaluate(() => ob._three.camera.fov);
  await page.evaluate(() => ob.walkAt(262, -372, 200, .02));
  await pill.waitFor();
  const wide = await fov();
  await pill.click();
  await page.waitForFunction(() => ob.lookout.zoomed && ob._three.camera.fov < 10);
  const tall = await page.evaluate(() => { const c = ob._three.camera, s = ob.backdrop.statue.position, at = (up) => s.clone().setY(s.y + up).project(c).y; return (at(46) - at(0)) / 2; });
  assert(tall > .1 && tall < .6, `she fills a good part of the closer look: ${tall}`);
  await page.keyboard.press('KeyW');
  await page.waitForFunction((v) => ob._three.camera.fov === v, wide);
  await pill.click();
  await page.waitForFunction(() => ob.lookout.zoomed);
  await page.evaluate(() => ob.setMode('atlas'));
  await page.waitForFunction(() => !ob.lookout.zoomed && ob._three.camera.fov === 42);
  await page.evaluate(() => ob.walkAt(-60, 20, 197, .02));
  await page.waitForTimeout(400);
  assert(await pill.isHidden(), 'no name over her when buildings are in the way');
  console.log('Statue of Liberty passed: named, closer look and back');
  await page.close();
}

// all of them, or only those named: node scripts/test_movement.mjs rides
/** The live PATH sign, fed by a stand-in for the helper: nothing asked from afar, real times near it, and never old ones. */
async function departures() {
  const page = await open({ viewport: { width: 900, height: 600 } }, '?departures=local');
  let asked = 0, mode = 'good';
  await page.route('http://127.0.0.1:8788/**', (r) => {
    asked++;
    const now = Date.now(), seen = now - (mode === 'old' ? 400_000 : 20_000), t = (side, to, s) => ({ side, to, colours: ['D93A30'], at: now + s * 1000, seen });
    return mode === 'down' ? r.abort() : r.fulfill({ json: { ok: true, now, trains: [t('NY', 'World Trade Center', 185), t('NY', 'World Trade Center', 10), t('NJ', 'Newark', 420), t('NJ', 'Gone', -90)] }, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  const says = async (want) => { await page.waitForFunction((w) => ob.departures.lines.join('|') === w, want, { timeout: 8000 }).catch(async () => assert.fail(`the sign says ${await page.evaluate(() => ob.departures.lines.join('|'))}, not ${want}`)); };
  await page.evaluate(() => ob.walkAt(-20, -20, 0)); await page.waitForTimeout(1500);
  assert.equal(asked, 0, 'nothing is asked for far from the sign');
  const spot = await page.evaluate(() => { const c = ob.departures.group.children[1].position; return [c.x, -c.z]; });
  await page.evaluate(([x, y]) => ob.walkAt(x - 14, y, 90, .1), spot);
  await says('NY: World Trade Center Now|NY: World Trade Center 3 min|NJ: Newark 7 min');
  await page.waitForTimeout(2500); assert.equal(asked, 1, 'one question in half a minute');
  const again = (m) => { mode = m; return page.evaluate(() => { ob.departures.due = 0; }); };
  await again('down'); await page.waitForTimeout(1200); await says('NY: World Trade Center Now|NY: World Trade Center 3 min|NJ: Newark 7 min'); // still recent
  await again('old'); await says('No live times');
  await again('good'); await says('NY: World Trade Center Now|NY: World Trade Center 3 min|NJ: Newark 7 min');
  await page.evaluate(() => { for (const t of ob.departures.trains) t.seen -= 600_000; }); await again('down'); await says('No live times');
  await page.waitForFunction(() => ob.departures.state === 'failed', null, { timeout: 8000 });
  await page.close();
  const plain = await open({ viewport: { width: 900, height: 600 } });
  const url = await plain.evaluate(() => ob.departures?.url ?? '');
  assert(!url || url.startsWith('https://'), 'the sign is drawn only when a helper is connected');
  await plain.close();
  console.log('departures passed: nothing asked from afar, one question near the sign, old times are never shown');
}

/** People using the Light Rail: minutes of waiting, boarding and getting off at every stop, with nobody in a wall or in a tram's way. */
async function riders() {
  const page = await open({ viewport: { width: 900, height: 600 } });
  await page.waitForFunction(() => ob.riders && ob.people?.wardrobe.looks.length === 9);
  const r = await page.evaluate(async () => {
    const R = ob.riders, T = ob.trams, P = ob.people, cam = ob._three.camera, bad = { wall: [], tram: [], close: 0, low: [] }, out = { stops: [], bad, seen: 0 };
    const frames = (n) => new Promise((done) => { const f = () => (n-- ? requestAnimationFrame(f) : done()); f(); });
    out.ends = R.bays.map((b) => b.ends.length); out.bays = R.bays.length;
    ob.setTime(14 * 60);
    for (const h of T.halts) {
      const bay = R.bays.find((b) => b.halt === h.id), foot = bay.ends[0].foot;
      ob.walkAt(foot[0], foot[1], 0); await frames(3);
      const from = { ...R.counts }, came = new Set(), left = new Set(); let most = 0;
      // who gets off where is chance: give a quiet stop one more round of trams until someone has come and someone has walked off
      for (let t = 0; t < 280 || (t < 560 && !(left.size && came.size)); t += .1) {
        T.tick(.1); R.update(.1, h.x, h.y, true); P.update(.1, cam, h.x, h.y, 840, true, null);
        if (Math.round(t * 10) % 5) continue;
        const lines = T.lines();
        for (const q of R.list) {
          if (q.stage === 'come') came.add(q); if (q.stage === 'leave') left.add(q);
          if (!['walk', 'wait'].includes(q.stage)) continue;
          out.seen++;
          const { x, y, z } = q.p;
          if (ob.footprints.inside(x, y) || ob.land.wet(x, y)) bad.wall.push([h.name, q.stage, +x.toFixed(1), +y.toFixed(1)]);
          if (q.stage === 'wait' && z - ob.groundAt(x, y) < .4) bad.low.push([h.name, z - ob.groundAt(x, y)]);
          for (const [k, l] of lines.entries()) if (!T.left(k)) for (let d = 0; d <= 28; d += 1) { const [a, b] = l.at(l.s - d); if (Math.hypot(a - x, b - y) < 1.25) { bad.tram.push([h.name, q.stage, q.path.length, +x.toFixed(1), +y.toFixed(1)]); break; } }
        }
        const still = R.list.filter((q) => q.stage === 'wait'); most = Math.max(most, still.length);
        still.forEach((q, i) => still.forEach((o, j) => { if (j > i && Math.hypot(q.p.x - o.p.x, q.p.y - o.p.y) < .6) bad.close++; }));
      }
      out.stops.push([h.name, R.counts.on - from.on, R.counts.off - from.off, came.size, left.size, most]);
    }
    out.people = R.list.length;
    // on board, the others sit in the car with you
    const run = T.lines().findIndex((l) => l.s < l.stops.at(-1).s - 60);
    T.carry(run); await frames(4);
    out.beside = R.list.filter((q) => q.run === run && q.stage === 'ride' && q.seat >= 0).length; out.sat = R.shown().filter((p) => p.pose === 'sit').length;
    T.carry(null);
    ob.setTime(3 * 60); await frames(4); R.awake.forEach((h) => R.bays.filter((b) => b.halt === h).forEach((b) => R.sleep(b))); R.awake.clear(); await frames(5);
    out.night = R.stats().wait;
    ob.setLayer('people', false); await frames(3); out.hidden = P.group.visible; ob.setLayer('people', true);
    return out;
  });
  await page.close();
  if (process.env.RIDER_LOG) console.log(JSON.stringify(r));
  assert(r.bays === 8 && r.ends.every((n) => n > 0), `every platform has a way to the sidewalk: ${r.ends}`);
  assert.deepEqual([r.bad.wall.slice(0, 3), r.bad.tram.slice(0, 3), r.bad.low.slice(0, 3), r.bad.close], [[], [], [], 0], 'riders keep out of walls, off the tracks in front of trams and apart');
  for (const [name, on, off, came, left] of r.stops) assert(on > 0 && off > 0 && came > 0 && left > 0, `${name}: ${on} got on, ${off} got off, ${came} came, ${left} left`);
  assert(r.people < 90 && r.sat === r.beside && r.night <= 1 && !r.hidden, `few enough, seated beside you, home at night: ${JSON.stringify([r.people, r.sat, r.beside, r.night, r.hidden])}`);
  console.log(`riders passed: ${r.stops.map(([n, on, off]) => `${n} ${on} on, ${off} off`).join('; ')}`);
}

/** The two event boards: real dates only, children's events apart, a tap for the list, and nothing made up when there are none. */
async function events() {
  const page = await open();
  await page.waitForFunction(() => ob.eventBoards?.boards.length === 2);
  const said = (list, now) => page.evaluate(([list, now]) => { ob.eventBoards.show(list, now); return Object.fromEntries(ob.eventBoards.boards.map((b) => [b.spec.id, b.lines])); }, [list, now]);
  const at = (t) => Date.parse(`${t}-05:00`), base = { place: 'Test Hall', source: 'test', added: '2027-01-01' };
  assert.deepEqual(await said([], at('2027-01-05T12:00:00')), { station: ['Nothing listed right now'], playground: ['Nothing listed right now'] });
  const list = [
    { ...base, id: 'a', title: 'Concert', dates: ['2027-01-05'], start: '19:00', end: '21:30' },
    { ...base, id: 'b', title: 'Story time', dates: ['2027-01-04', '2027-01-06', '2027-01-13'], start: '10:00', kids: true },
    { ...base, id: 'c', title: 'Over', dates: ['2027-01-04'] },
    { ...base, id: 'd', title: '<b>Market</b>', dates: ['2027-01-09'], url: 'https://example.org/' },
    { ...base, id: 'e', title: 'Late show', dates: ['2027-01-05'], start: '22:00', end: '01:00' }];
  assert.deepEqual(await said(list, at('2027-01-05T12:00:00')), {
    station: ['Today: Concert, 7 PM to 9:30 PM, Test Hall', 'Today: Late show, 10 PM to 1 AM, Test Hall', 'Sat, Jan 9: <b>Market</b>, Test Hall'],
    playground: ['Tomorrow: Story time, 10 AM, Test Hall'] });
  // over at half past nine, New York time; the late one stays
  assert.deepEqual((await said(list, at('2027-01-05T21:31:00'))).station.map((l) => l.split(',')[0]), ['Today: Late show', 'Sat']);
  assert.deepEqual((await said(list, at('2027-02-01T12:00:00'))).playground, ['Nothing listed right now']);
  // a tap opens the list, on both boards
  const soon = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  await said(list.map((e) => ({ ...e, dates: [soon] })), Date.now());
  for (const [x, y, h, up, n] of [[403, 187, 98.8, .3, 4], [-27.4, 4.9, 278, 0, 1]]) {
    await page.evaluate(([x, y, h, up]) => ob.walkAt(x, y, h, up), [x, y, h, up]);
    await page.waitForTimeout(500);
    const id = await page.evaluate((n) => { const b = ob.eventBoards.boards[n === 1 ? 1 : 0], v = b.group.children.at(-1).position.clone().project(ob._three.camera), r = document.querySelector('#gl, canvas').getBoundingClientRect(); ob.pickAt(r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height); return b.spec.id; }, n);
    assert(await page.locator('#modal .events').isVisible(), `a tap opens the list: ${id}`);
    assert.equal(await page.locator('#modal .events li').count(), n);
    assert.equal(await page.locator('#modal .events li b b').count(), 0, 'titles are shown as text');
    await page.locator('#modal-close').click();
  }
  assert(await page.evaluate(() => { const b = ob.world.events.boards.find((q) => q.kids); return ob.eventBoards.blocked(b.x, b.y) && !ob.eventBoards.blocked(b.x + 1, b.y); }), 'the playground board is solid');
  console.log('events passed: dates, children\'s events apart, finished ones gone, a tap for the list');
  await page.close();
}

/** "Right now": nothing asked before a tap, the real minute and the reading's weather, honest without one, and your own settings back. */
async function now() {
  const page = await open(), asked = [];
  let answer = {}, down = false, depth = '0', days = 0, reports = 0;
  const report = () => ({ issuanceTime: new Date(Date.now() - days * 86400_000).toISOString(), productText: `...THE CENTRAL PARK NY CLIMATE SUMMARY FOR JANUARY 5 2027...\n\nSNOWFALL (IN)\n  YESTERDAY        9.0\n  SNOW DEPTH       ${depth}\n` });
  const reading = (o = {}) => ({ timestamp: new Date().toISOString(), textDescription: 'Clear', temperature: { value: 0 }, windSpeed: { value: 16.09 }, windDirection: { value: 270 }, visibility: { value: 16000 }, presentWeather: [], cloudLayers: [{ amount: 'CLR' }], ...o });
  await page.route('https://api.weather.gov/**', (r) => { if (r.request().url().endsWith('/products/types/CLI/locations/NYC/latest')) { reports++; return r.fulfill({ json: down ? {} : report(), headers: { 'access-control-allow-origin': '*' } }); } asked.push(r.request().url().split('/')[4]); return down ? r.fulfill({ status: 200, json: { properties: {} }, headers: { 'access-control-allow-origin': '*' } }) : r.fulfill({ json: { properties: answer }, headers: { 'access-control-allow-origin': '*' } }); });
  const state = () => page.evaluate(() => ({ ...ob.sunState(), weather: ob._three.scene && new URLSearchParams(location.hash.slice(1)).get('weather'), hash: location.hash, on: ob.rightNow.on, kind: ob.rightNow.reading?.kind, lines: ob.rightNow.lines(), pressed: document.querySelector('[data-weather].active').dataset.weather }));
  const ny = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()).map((q) => [q.type, +q.value])); return [p.month, p.day, p.hour * 60 + p.minute]; };
  await page.evaluate(() => { ob.setTime(700); ob.setWeather('fog'); });
  await page.waitForTimeout(800);
  assert(!asked.length && !reports, 'nothing is asked before it is turned on');
  const cases = [[{}, 'clear'], [{ cloudLayers: [{ amount: 'FEW' }, { amount: 'BKN' }], textDescription: 'Mostly Cloudy' }, 'overcast'], [{ presentWeather: [{ weather: 'rain' }], textDescription: 'Light Rain' }, 'rain'],
    [{ presentWeather: [{ weather: 'snow' }], textDescription: 'Light Snow' }, 'snow'], [{ presentWeather: [{ weather: 'fog_mist' }], textDescription: 'Fog', visibility: { value: 400 } }, 'fog'], [{ presentWeather: [{ weather: 'fog_mist' }], textDescription: 'Fog/Mist', visibility: { value: 9000 } }, 'clear']];
  for (const [o, kind] of cases) {
    answer = reading(o); asked.length = 0;
    await page.evaluate(() => ob.rightNow.start());
    await page.waitForFunction((k) => ob.rightNow.reading?.kind === k, kind, { timeout: 5000 });
    const s = await state(), [month, day, minutes] = ny();
    assert(s.month === month && s.day === day && Math.abs(s.minutes - minutes) <= 1, `the real date and time: ${JSON.stringify(s)}`);
    assert.equal(s.pressed, kind); assert.match(s.hash, /now=1/); assert.doesNotMatch(s.hash, /time=|weather=/);
    assert.match(s.lines[0], /^32°F, .*wind 10 mph from the west$/); assert.deepEqual(asked, ['KJRB']);
    await page.evaluate(() => ob.rightNow.stop());
    const back = await state();
    assert(!back.on && back.minutes === 700 && back.pressed === 'fog' && back.season === 'equinox', `your own time and weather come back: ${JSON.stringify(back)}`);
  }
  // strength, wind and thunder from the reading; snow on the ground from the day's report, unless that is old or has none
  const sky = async (o, d = '0', old = 0) => {
    answer = reading(o); depth = d; days = old; reports = 0;
    await page.evaluate(() => ob.rightNow.start()); await page.waitForFunction(() => ob.rightNow.reading && ob.rightNow.depthDue > Date.now()); await page.waitForTimeout(250);
    const s = await page.evaluate(() => ({ ...ob.atmosphere.conditions, snow: ob.env.uSnow.value, falling: ob.env.snowing.value, wind: ob.env.uWind.value.toArray(), line: ob.rightNow.snowLine(), first: ob.rightNow.lines()[0] }));
    assert.equal(reports, 1, 'one question for the snow report'); await page.evaluate(() => ob.rightNow.stop());
    return s;
  };
  const storm = await sky({ presentWeather: [{ weather: 'thunderstorms' }, { weather: 'rain', intensity: 'heavy' }], windGust: { value: 48.3 } });
  assert(storm.strength === 'heavy' && storm.thunder && Math.abs(storm.wind[0] - 4.47) < .05 && Math.abs(storm.wind[1]) < .01 && storm.snow === 0 && /gusts to 30$/.test(storm.first), `a storm blowing east: ${JSON.stringify(storm)}`);
  assert.equal((await sky({ presentWeather: [{ weather: 'snow', intensity: 'light' }] })).strength, 'light');
  const deep = await sky({}, '6'), trace = await sky({}, 'T'), stale = await sky({}, '6', 3), missing = await sky({}, 'MM');
  assert(deep.snow === 1 && deep.falling === 0 && deep.line === '6 in of snow on the ground in Central Park, January 5', `white under a clear sky: ${JSON.stringify(deep)}`);
  assert(trace.snow > 0 && trace.snow < .2 && /^A trace/.test(trace.line) && !stale.snow && !stale.line && !missing.snow && !missing.line, 'a trace is a dusting; an old or empty report is not used');
  depth = '0'; days = 0;
  // an old reading is not used, nor is an empty one; the time still follows
  answer = reading({ timestamp: new Date(Date.now() - 5 * 3600_000).toISOString() }); asked.length = 0;
  await page.evaluate(() => ob.rightNow.start());
  await page.waitForFunction(() => ob.rightNow.lines()[0] === 'No weather reading right now', null, { timeout: 5000 });
  assert.deepEqual(asked, ['KJRB', 'KNYC', 'KEWR']);
  assert.equal((await state()).pressed, 'fog');
  await page.evaluate(() => ob.rightNow.stop()); down = true;
  await page.evaluate(() => ob.rightNow.start());
  await page.waitForFunction(() => ob.rightNow.lines()[0] === 'No weather reading right now', null, { timeout: 5000 });
  await page.evaluate(() => ob.rightNow.stop()); down = false; answer = reading();
  // the button, and a time of your own turning it off
  await page.locator('#now-pill').click();
  assert(await page.locator('#now-card').isVisible());
  await page.waitForFunction(() => ob.rightNow.reading);
  await page.evaluate(() => { const t = document.querySelector('#time'); t.value = '600'; t.dispatchEvent(new Event('input')); });
  const own = await state();
  assert(!own.on && own.minutes === 600, 'moving the time turns it off and keeps your time');
  // sunrise and sunset in New York on the shortest and longest days, and on the day the clocks change, from the US Naval Observatory, to two minutes
  const sun = await page.evaluate(() => [[2026, 12, 21], [2027, 6, 21], [2027, 3, 14]].map(([year, month, day]) => ob.sunTimes({ year, month, day, dow: 0, minutes: 0 })));
  for (const [i, [rise, set]] of [[7 * 60 + 17, 16 * 60 + 32], [5 * 60 + 25, 20 * 60 + 31], [7 * 60 + 10, 19 * 60 + 2]].entries()) assert(Math.abs(sun[i].rise - rise) <= 2 && Math.abs(sun[i].set - set) <= 2, `sunrise and sunset: ${JSON.stringify(sun[i])}`);
  await page.close();
  console.log('right now passed: nothing asked before a tap, six skies, storms, snow on the ground, old readings refused, your settings back');
}

/** Weather has strengths, wind, lightning and lying snow, and grown-ups put up umbrellas in the rain. */
async function weather() {
  const page = await open();
  const r = await page.evaluate(async () => {
    const frames = async (n) => { while (n--) await new Promise(requestAnimationFrame); }, A = ob.atmosphere, E = ob.env, out = {};
    const see = async (w, sky) => { ob.setWeather(w, sky); await frames(3); return { drops: (w === 'snow' ? A.snow : A.rain).geometry.drawRange.count, fog: A.preset.fog, wet: E.uWet.value, snow: E.uSnow.value, grip: A.preset.grip }; };
    ob.setTime(720); ob.walkAt(-60, -55, 99);
    for (const w of ['rain', 'snow']) out[w] = [await see(w, { strength: 'light' }), await see(w), await see(w, { strength: 'heavy' })];
    out.lying = await see('clear', { lying: 1 }); out.falling = E.snowing.value;
    let k; for (const c of A.scene?.children ?? ob._three.scene.children) if (c.getObjectByName?.('umbrellas')) k = c.getObjectByName('umbrellas');
    ob.setWeather('rain'); await frames(40); out.umbrellas = k.count; ob.setWeather('clear'); await frames(5); out.dry = k.visible ? k.count : 0;
    // lightning: never in plain rain, and no more than two pulses close together
    const flashes = async (sky, n) => { ob.setWeather('rain', sky); A.nextBolt = 0; let top = 0, ups = 0, was = false; const from = performance.now(); while (performance.now() - from < n) { await frames(1); top = Math.max(top, A.flash); if (A.flash > .3 !== was) { was = !was; ups += was; } } return [top, ups]; };
    out.calm = await flashes({}, 700); out.storm = await flashes({ thunder: true }, 2500);
    // the panel: a strength for rain, a wind, and all of it in the address
    const $ = (s) => document.querySelector(s); $('[data-weather=clear]').click(); out.hidden = getComputedStyle($('#strength')).display;
    $('[data-weather=rain]').click(); $('[data-strength=heavy]').click(); $('[data-wind="13"]').click(); $('#thunder').click(); out.set = { ...A.conditions }; out.sum = $('#weather-sum').textContent;
    return out;
  });
  for (const w of ['rain', 'snow']) assert(r[w][0].drops < r[w][1].drops && r[w][1].drops < r[w][2].drops && r[w][0].fog < r[w][1].fog && r[w][1].fog < r[w][2].fog, `${w} in three strengths: ${JSON.stringify(r[w])}`);
  assert(r.rain[1].wet === 1 && Math.abs(r.rain[1].grip - .68) < 1e-6 && r.snow[1].snow === 1 && Math.abs(r.snow[1].grip - .45) < 1e-6 && r.snow[0].grip > .45, 'steady is as it was');
  assert(r.lying.snow === 1 && r.falling === 0 && r.lying.grip === .5, `snow stays under a clear sky: ${JSON.stringify(r.lying)}`);
  assert(r.umbrellas > 0 && r.dry === 0, `umbrellas in the rain only: ${r.umbrellas}, ${r.dry}`);
  assert(r.calm[0] === 0 && r.storm[0] > .6 && r.storm[1] >= 1 && r.storm[1] <= 2, `lightning: ${JSON.stringify([r.calm, r.storm])}`);
  assert(r.hidden === 'none' && r.set.strength === 'heavy' && r.set.wind === 13 && r.set.thunder && r.sum === 'Heavy rain', `the panel: ${JSON.stringify([r.hidden, r.set, r.sum])}`);
  await page.waitForFunction(() => /sky=heavy\.wind13\.thunder/.test(location.hash), null, { timeout: 5000 });
  await page.reload(); await page.waitForFunction(() => window.ob?.fullReady, null, { timeout: 60000 });
  assert.deepEqual(await page.evaluate(() => { const c = ob.atmosphere.conditions; return [ob.atmosphere.weather, c.strength, c.wind, c.thunder]; }), ['rain', 'heavy', 13, true]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.evaluate(async () => { const A = ob.atmosphere; A.nextBolt = 0; let top = 0; for (let i = 0; i < 40; i++) { await new Promise(requestAnimationFrame); top = Math.max(top, A.flash); } return top; }), 0, 'no lightning for those who ask for less motion');
  // night: the moon is where the sun is at the eclipse of 12 August 2026 and full on 23 December; the towers' lights reach the water only from the street
  const sky = await page.evaluate(async () => {
    const wait = (n) => new Promise((ok) => { const f = () => (n-- ? requestAnimationFrame(f) : ok()); f(); }), E = ob.env, lit = () => { const t = E.uCityGlow.value.image; return t.width > 1 && t.data.some((v) => v > 0); };
    ob.setWeather('clear'); ob.setDate(8, 12, 3); ob.setTime(826); ob.walkAt(428, -60, 97); await wait(3);
    const m = E.uMoon.value, s = ob._three.sun.position.clone().sub(ob._three.sun.target.position).normalize(), out = { apart: Math.acos(m.x * s.x + m.y * s.y + m.z * s.z) * 180 / Math.PI, day: [m.w, lit()] };
    ob.setDate(12, 23, 3); ob.setTime(1228); await wait(3); out.full = E.uMoon.value.w; out.night = lit();
    ob.setWeather('overcast'); out.cloud = E.uMoon.value.w; ob.setWeather('clear');
    ob.setMode('atlas'); await wait(3); out.map = lit();
    return out;
  });
  assert(sky.apart < 1 && !sky.day[0] && !sky.day[1] && sky.full > .9 && sky.night && !sky.cloud && !sky.map, `moon and lights over the river: ${JSON.stringify(sky)}`);
  await page.close();
  console.log(`weather passed: three strengths, wind, lightning, lying snow, ${r.umbrellas} umbrellas nearby, kept in the address`);
}

/** Pigeons fly off when you come close, squirrels climb, gulls keep over the water, and all hide at night. */
async function wildlife() {
  const page = await open();
  const r = await page.evaluate(async () => {
    const frames = async (n) => { while (n--) await new Promise(requestAnimationFrame); }, W = ob.wildlife, until = async (f, ms) => { const from = performance.now(); while (!f() && performance.now() - from < ms) await frames(1); return !!f(); }, out = {};
    const cam = ob._three.camera, near = (l, q) => l.filter((a) => ob.world.trees.length && Math.hypot(...q(a)) < 420);
    ob.setTime(720); ob.setWeather('clear');
    out.made = [W.flocks.length, W.gulls.length, W.squirrels.length];
    const net = ob.roadNet, bad = (x, y) => !W.free(x, y);
    out.badSpots = W.flocks.flatMap((f) => f.spots).filter(([x, y]) => bad(x, y)).length;
    out.inRoad = W.flocks.flatMap((f) => f.spots).filter(([x, y]) => net.nearest(x, y, 20, (q) => q.drive, (q, _, d) => d < q.halfW + 3)).length;
    out.gullsIn = W.gulls.filter((g) => !g.afloat && [0, 1, 2, 3, 4, 5, 6, 7].some((i) => W.roofed(g.cx + Math.cos(i * .785) * g.r, g.cy + Math.sin(i * .785) * g.r))).length;
    // walk up to a flock
    const f = W.flocks[0], home = [...f.spots[f.at]]; let put = false;
    for (let a = 0; a < 360 && !put; a += 20) { const t = a * Math.PI / 180, x = home[0] - Math.sin(t) * 9, y = home[1] - Math.cos(t) * 9; ob.walkAt(x, y, a); put = Math.hypot(cam.position.x - x, -cam.position.z - y) < .5; }
    await frames(30); out.pecking = !f.birds.some((b) => b.fly) && W.kit.pigeon.count > 0;
    ob.walkAt(home[0], home[1] - 2.5, 0); out.flew = await until(() => f.birds.some((b) => b.fly && b.fly.t > .2), 2500);
    out.landed = await until(() => f.birds.every((b) => !b.fly), 15000); const now = f.spots[f.at];
    out.moved = Math.hypot(now[0] - home[0], now[1] - home[1]); out.grouped = f.birds.every((b) => Math.hypot(b.x - now[0], b.y - now[1]) < 2.5 && W.free(b.x, b.y));
    // and to a squirrel
    const s = W.squirrels[0]; ob.walkAt(s.x + 3, s.y, 270); out.climbed = await until(() => s.state === 'high', 8000); out.up = s.up;
    ob.walkAt(s.home[0] + 40, s.home[1], 270); out.down = await until(() => s.state === 'about', 14000);
    ob.setTime(60); await frames(5); out.night = W.group.visible; ob.setTime(720); await frames(5); out.day = W.group.visible;
    const box = document.querySelector('[data-layer=people]'); box.click(); await frames(3); out.off = W.group.visible; box.click();
    ob.setWeather('rain', { strength: 'heavy' }); await frames(3); out.storm = W.kit.running.count + W.kit.sitting.count + W.kit.pigeon.count;
    return out;
  });
  assert(r.made.every((n) => n > 20) && !r.badSpots && !r.inRoad && !r.gullsIn, `all on open ground or over water: ${JSON.stringify(r)}`);
  assert(r.pecking && r.flew && r.landed && r.moved > 15 && r.grouped, `pigeons: ${JSON.stringify(r)}`);
  assert(r.climbed && r.up > 2 && r.down, `squirrels: ${JSON.stringify(r)}`);
  assert(!r.night && r.day && !r.off && !r.storm, `hidden by night, with the people, and in a storm: ${JSON.stringify(r)}`);
  await page.close();
  console.log(`wildlife passed: ${r.made.join(', ')} flocks, gulls and squirrels; they keep away from you, the roads and the night`);
}

/** Trees follow the date, and street lamps stand clear of everything and light up at dusk. */
async function seasons() {
  const page = await open();
  const r = await page.evaluate(async () => {
    const frames = async (n) => { while (n--) await new Promise(requestAnimationFrame); };
    const T = ob.trees, trees = ob.world.trees, share = (f) => T.looks.filter(f).length / T.looks.length, out = { first: share((l) => l.leaf > .99) };
    const on = async (month, day) => { T.setDate(month, day); await frames(3); return { leaf: share((l) => l.leaf > .95), bare: share((l) => l.leaf < .02), turned: share((l) => l.leaf > .05 && l.mix > .4) }; };
    const by = (g) => T.looks.filter((_, i) => trees[i].genus === g);
    out.jan = await on(1, 15); out.apr = await on(4, 7); out.pears = by('Pyrus').filter((l) => l.leaf > .4 && l.mix === 1).length / by('Pyrus').length; out.oaks = by('Quercus').filter((l) => l.leaf < .02).length / by('Quercus').length;
    // lawns: straw in winter, green from spring to fall
    const lawn = async (m, d) => { ob.setDate(m, d, 3); await frames(2); const l = ob.env.uLawn.value; return +(l.y / l.x).toFixed(2); };
    out.lawns = [await lawn(1, 15), await lawn(5, 1), await lawn(7, 15), await lawn(9, 22), await lawn(12, 31)];
    out.jul = await on(7, 15); out.nov = await on(11, 1); out.dec = await on(12, 30);
    // the page itself changes them, not only this test
    const pick = async (v) => { const m = document.querySelector('#month'); m.value = v; m.dispatchEvent(new Event('change')); await frames(3); return share((l) => l.leaf < .02); };
    out.byMonth = [await pick('2'), await pick('8')];
    ob.walkAt(-60, -55, 99); await frames(20); await pick('1'); await frames(5);
    const drawn = []; T.group.traverse((o) => { const a = o.geometry?.getAttribute('aLeaf'); if (a && o.visible && o.count && o !== T.crowns) drawn.push(Math.max(...a.array.slice(0, o.count))); });
    out.drawn = [drawn.length, Math.max(...drawn)];
    const L = ob.lamps, net = ob.roadNet, roads = ob.world.roads, dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    out.lamps = L.made.length;
    out.close = L.made.filter((l, i) => L.made.some((m, j) => j > i && dist(l, m) < 10.9)).length;
    out.trees = L.made.filter((l) => trees.some((t) => dist(l, t) < 1.9)).length;
    out.hydrants = L.made.filter((l) => ob.world.objects.some((o) => dist(l, o) < 1.5)).length;
    out.inRoad = L.made.filter((l) => net.nearest(l.x, l.y, 24, (q) => q.drive && !roads[q.ri].bridge && !roads[q.ri].tunnel, (q, _, d) => d < q.halfW)).length;
    out.inPath = L.made.filter((l) => net.nearest(l.x, l.y, 6, (q) => !q.drive, (q, _, d) => d < (roads[q.ri].kind === 'sidewalk' ? .45 : .8))).length;
    const glow = async (m) => { ob.setTime(m); await frames(3); return L.group.children[1].material.emissiveIntensity; };
    out.glow = [await glow(720), await glow(1300)];
    return out;
  });
  assert(r.first > .99, `opens in leaf: ${r.first}`);
  assert(r.jan.bare === 1 && r.dec.bare > .99 && r.jul.leaf === 1 && r.jul.turned === 0, `bare in winter, full in summer: ${JSON.stringify(r)}`);
  assert(r.lawns[0] < 1 && r.lawns[4] < 1 && r.lawns[1] > 1.6 && r.lawns[2] > 1.4 && r.lawns[3] > 1.6, `lawns fade in winter: ${r.lawns}`);
  assert(r.pears > .9 && r.oaks === 1 && r.nov.turned > .7, `pears flower before oaks open, and most have turned by November: ${JSON.stringify([r.pears, r.oaks, r.nov])}`);
  assert(r.byMonth[0] === 1 && r.byMonth[1] === 0 && r.drawn[0] > 0 && r.drawn[1] < .02, `the date on the page moves the trees that are drawn: ${JSON.stringify([r.byMonth, r.drawn])}`);
  assert(r.lamps > 500 && !r.close && !r.trees && !r.hydrants && !r.inRoad && !r.inPath, `lamps stand apart and clear: ${JSON.stringify([r.lamps, r.close, r.trees, r.hydrants, r.inRoad, r.inPath])}`);
  assert(r.glow[0] === 0 && r.glow[1] > 2, `off at noon, on at night: ${r.glow}`);
  await page.close();
  console.log(`seasons passed: bare in January, in leaf in July, turning in November; ${r.lamps} lamps, lit at night`);
}

/** "Parking": red by measured distance, blue by the city's list, never "legal", and a card for any curb. */
async function parking() {
  const page = await open();
  assert(await page.evaluate(() => !ob.curbs.on && !ob.curbs.mesh), 'off, and nothing made, until asked for');
  await page.locator('#curbs-pill').click();
  await page.waitForFunction(() => ob.curbs.mesh, null, { timeout: 20000 });
  assert(await page.locator('#curbs-card').isVisible());
  const found = await page.evaluate(() => {
    const { list } = ob.curbs, hydrants = ob.world.objects.filter((o) => o.kind === 'hydrant'), roads = ob.world.roads, bad = [];
    const near = (c, x, y) => { let d = Infinity; for (let i = 0; i < c.length; i += 2) d = Math.min(d, Math.hypot(c[i] - x, c[i + 1] - y)); return d; };
    const to = (l, x, y) => { let d = Infinity; for (let i = 0; i + 3 < l.length; i += 2) { const a = l[i + 2] - l[i], b = l[i + 3] - l[i + 1], t = Math.max(0, Math.min(1, ((x - l[i]) * a + (y - l[i + 1]) * b) / (a * a + b * b || 1))); d = Math.min(d, Math.hypot(l[i] + a * t - x, l[i + 1] + b * t - y)); } return d; };
    const crossings = roads.filter((r) => r.kind === 'crossing');
    for (const c of list) for (let i = 2; i < c.inner.length - 2; i += 2) {
      const x = c.inner[i], y = c.inner[i + 1];
      if (c.why === 'crosswalk' && !crossings.some((r) => to(r.c, x, y) < r.w / 2 + 7.7)) bad.push(`${c.id}: red far from a crosswalk`);
      if (c.kind !== 'no' && crossings.some((r) => to(r.c, x, y) < r.w / 2 + 7.5)) bad.push(`${c.id}: ${c.kind} beside a crosswalk`);
      if (c.kind !== 'no' && hydrants.some((h) => Math.hypot(h.x - c.c[i], h.y - c.c[i + 1]) < 2.9)) bad.push(`${c.id}: ${c.kind} beside a hydrant`);
    }
    const zone = (street) => [...new Set(list.filter((c) => c.kind === 'zone' && c.name === street && near(c.c, 0, 0) < 260).flatMap((c) => c.zones.flatMap((z) => z.zones)))].sort();
    const facts = (c, m) => ob.curbFacts(c, { year: 2027, month: 1, day: 6, dow: 2, minutes: 600, ...m }), sussex = list.find((c) => c.kind === 'zone' && c.name === 'Sussex Street' && c.zones.every((z) => z.zones[0] === 3));
    return { bad: [...new Set(bad)].slice(0, 6), kinds: [...new Set(list.map((c) => c.kind))].sort(), hydrants: list.filter((c) => c.why === 'hydrant').map((c) => c.metres), sussex: zone('Sussex Street'), words: list.map((c) => ob.curbFacts(c).title).filter((t) => /legal|allowed|free/i.test(t)),
      ids: new Set(list.map((c) => c.id)).size === list.length, cars: ob._three.scene.getObjectByName('parked-cars').visible,
      ten: facts(sussex).today, night: facts(sussex, { minutes: 1300 }).today, sunday: facts(sussex, { dow: 6 }).today, newYear: facts(sussex, { month: 1, day: 1, dow: 4 }).today, rule: facts(sussex).rule };
  });
  assert.deepEqual(found.bad, []); assert.deepEqual(found.kinds, ['no', 'unknown', 'zone']); assert.deepEqual(found.words, [], 'no curb is called legal');
  assert(found.hydrants.length >= 2 && found.hydrants.every((m) => m <= 7), `ten feet each way from a hydrant: ${found.hydrants}`);
  assert(found.sussex.includes(3) && found.ids && !found.cars, JSON.stringify(found));
  assert.equal(found.rule, '2 hours without a zone 3 permit, 7 am to 9 pm, Monday to Friday, except public holidays');
  assert.match(found.ten, /^Wednesday, 10:00 am: the limit applies$/); assert.match(found.night, /does not apply$/); assert.match(found.sunday, /does not apply$/); assert.match(found.newYear, /holiday/);
  // a tap on a curb opens its card
  await page.evaluate(() => { ob.curbs.show(false); const c = ob.curbs.list.filter((q) => q.kind === 'zone' && q.name === 'Sussex Street').sort((a, b) => b.metres - a.metres)[0], m = Math.floor(c.c.length / 4) * 2, x = (c.c[m] + c.inner[m]) / 2, y = (c.c[m + 1] + c.inner[m + 1]) / 2; window.spot = [x, y]; ob.jumpTo(x, y, 60, 20, 75); });
  await page.waitForTimeout(900);
  const at = await page.evaluate(() => { const { camera } = ob._three, v = camera.position.clone().set(spot[0], ob.groundAt(spot[0], spot[1]) + .1, -spot[1]).project(camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; });
  await page.mouse.click(...at);
  await page.waitForFunction(() => !document.querySelector('#inspector').hidden, null, { timeout: 4000 });
  const card = await page.locator('#inspector-body').innerText();
  assert.match(card, /Permit zone 3/); assert.match(card, /The sign on the street decides/); assert.match(card, /City of Jersey City/); assert.match(page.url(), /parking=1/);
  await page.evaluate(() => ob.curbs.stop());
  assert(await page.evaluate(() => !ob.curbs.mesh.visible && ob._three.scene.getObjectByName('parked-cars').visible && document.querySelector('#inspector').hidden) && !/parking=1/.test(page.url()), 'turning it off brings the cars back');
  await page.close();
  console.log('parking passed: red matches the measured distances, zones and hours are the city\'s, no curb is called legal');
}

const wanted = process.argv.slice(2), parts = [routes, rides, phoneRides, phone, desktop, history, speedAndFence, waterfront, streetLife, streetDetail, traffic, plaza, events, now, parking, seasons, weather, wildlife, departures, riders, statue, walls, courtyard].filter((f) => !wanted.length || wanted.includes(f.name));
let failed = false;
try {
  for (const r of await Promise.allSettled(parts.map((run) => run()))) if (r.status === 'rejected') { failed = true; console.error(`  ✗ ${r.reason.message}`); }
  for (const e of new Set(errors)) { failed = true; console.error(`  ✗ ${e}`); }
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
