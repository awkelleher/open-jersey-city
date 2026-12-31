#!/usr/bin/env node
// Headless-browser verification + screenshots.
//
//   npm run build && npm run screenshots
//
// Serves dist/, opens it in Playwright Chromium, fails on any console error,
// page error or WebGL problem, drives the main controls, and writes images to
// screenshots/. Each image is checked for being blank.

import assert from 'node:assert/strict';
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
const server = await preview({ root: ROOT, preview: { port: 4179, strictPort: true, host: '127.0.0.1' }, logLevel: 'warn' });
const angle = { win32: 'd3d11', darwin: 'metal' }[process.platform];
const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-gpu', ...(angle ? [`--use-angle=${angle}`] : [])] });
const problems = [];
// the helper behind the PATH sign is not asked: this stand-in has no trains, so no picture shows made-up times
const HELPER = /^https:\/\/[\w.-]+\.workers\.dev\//;
const quiet = (page) => page.route(HELPER, (r) => r.fulfill({ json: { ok: true, now: Date.now(), trains: [] }, headers: { 'Access-Control-Allow-Origin': '*' } }));
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let step = 'load';
  const phoneCheck = (async () => {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    phone.on('console', (m) => m.type() === 'error' && problems.push(`phone: ${m.text()}`));
    phone.on('pageerror', (e) => problems.push(`phone: ${e.message}`));
    await quiet(phone);
    await phone.goto('http://127.0.0.1:4179/');
    await phone.waitForFunction(() => window.ob?.ready, null, { timeout: 60_000 });
    await phone.waitForTimeout(2500);
    await phone.screenshot({ path: path.join(OUT, '11-phone.png') });
    await phone.evaluate(() => window.ob.walkAt(150, 5, 100));
    await phone.waitForTimeout(1500);
    await phone.screenshot({ path: path.join(OUT, '19-phone-walk.png') });
    assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone layout does not scroll sideways');
    // the small map opens on the first tap, and a tap on the big one goes there
    const map = phone.locator('#mini canvas'), at = () => phone.evaluate(() => window.ob.minimap.state());
    const before = await at();
    await map.tap(); await phone.waitForTimeout(400);
    const open = await at();
    assert(open.big && Math.hypot(open.at[0] - before.at[0], open.at[1] - before.at[1]) < 1, 'the first tap on the phone map only makes it bigger');
    const box = await map.boundingBox();
    assert(box.x >= 0 && box.x + box.width <= 390, 'the big phone map fits the screen');
    await phone.touchscreen.tap(box.x + box.width * 0.3, box.y + box.height * 0.3); await phone.waitForTimeout(400);
    const after = await at();
    assert(!after.big && Math.hypot(after.at[0] - before.at[0], after.at[1] - before.at[1]) > 20, 'a tap on the big phone map goes there');
    await phone.evaluate(() => window.ob.walkAt(425, -60, 85, .08)); await phone.waitForTimeout(1200);
    await phone.screenshot({ path: path.join(OUT, '44-phone-skyline.png') });
    await phone.evaluate(() => window.ob.history.jump(5)); await phone.waitForTimeout(1200);
    await phone.screenshot({ path: path.join(OUT, '48-phone-history.png') });
  })();
  phoneCheck.catch(() => {});
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /webgl|three/i.test(m.text()))) problems.push(`${m.type()} [${step}]: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror [${step}]: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()}`));
  page.on('request', (r) => { if (!/^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.url()) && !HELPER.test(r.url())) problems.push(`outside request: ${r.url()}`); });
  const t0 = Date.now();
  await quiet(page);
  await page.goto('http://127.0.0.1:4179/');
  await page.waitForFunction(() => window.ob?.coarseReady);
  const first = Date.now() - t0;
  await page.waitForFunction(() => window.ob.ready, null, { timeout: 60_000 });
  console.log(`First view ${first} ms, complete ${Date.now() - t0} ms, ${await page.evaluate(() => { const g = window.ob._three.renderer.getContext(); return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL); })}`);

  async function shot(name, act, arg) {
    step = name;
    await page.evaluate(act, arg);
    await page.waitForTimeout(1500);
    const file = path.join(OUT, name + '.png');
    await page.screenshot({ path: file });
    const { data, width, height } = PNG.sync.read(fs.readFileSync(file)), seen = new Set();
    for (let i = 0; i < width * height; i += 97) seen.add(`${data[i * 4] >> 4},${data[i * 4 + 1] >> 4},${data[i * 4 + 2] >> 4}`);
    const s = await page.evaluate(() => window.ob.stats());
    if (seen.size < 40) problems.push(`${name}: image looks blank (${seen.size} colours)`);
    console.log(`${name.padEnd(24)} ${String(s.calls).padStart(4)} draw calls ${String(s.triangles).padStart(8)} triangles ${s.fps.toFixed(0).padStart(4)} fps`);
  }
  await shot('01-overview', () => {});
  await shot('02-paulus-hook', () => { const t = window.ob.world.tour.find((s) => s.key === 'rowhouses'); window.ob.jumpTo(t.x, t.y, t.dist, t.heading, t.pitch); });
  await shot('03-exchange-place', () => { const t = window.ob.world.tour.find((s) => s.key === 'exchange-place'); window.ob.jumpTo(t.x, t.y, t.dist, t.heading, t.pitch); });
  await shot('04-from-above', () => window.ob.jumpTo(-20, 0, 1900, 0, 89));
  await shot('05-height-source', () => { window.ob.setColour('provenance'); window.ob.jumpTo(-150, 0, 1300, 30, 45); });
  await shot('06-building-heights', () => { window.ob.setColour('height'); });
  await shot('07-building-use', () => { window.ob.setColour('use'); });
  await shot('08-inspector', () => { window.ob.setColour('real'); window.ob.select('bldg-w259686624', true); });
  await shot('09-missed-by-lidar', () => window.ob.select('bldg-w700605541', true));
  await shot('10-xray-tax-lots', () => { window.ob.select('bldg-w259686624', false); window.ob.setMode('xray'); });

  await shot('12-walk', () => { document.querySelector('#inspector-close').click(); window.ob.walkAt(-109, -47, 280); });
  await shot('13-walk-exchange-place', () => window.ob.walkTo('bldg-w259686624'));
  await shot('14-bike', () => { window.ob.rideAt('bike', -60, 100, 190); window.ob.ride.keys.add('KeyW'); });
  await shot('15-jet-pack', () => { window.ob.ride.keys.clear(); window.ob.rideAt('jet', 120, -430, 12); window.ob.ride.z = 120; window.ob.ride.camPitch = 0.1; });
  await shot('16-on-a-roof', () => { const f = window.ob.world.buildings.find((b) => b.name === '101 Hudson Street'); window.ob.rideAt('jet', f.c[0], f.c[1], 200); window.ob.ride.toggleJet(); for (let i = 0; i < 1500 && !window.ob.ride.landed; i++) window.ob.ride.update(1 / 60); });
  await shot('17-inspect-pier', () => { window.ob.setMode('atlas'); window.ob.select('osm-way-700593248', true); });
  await page.fill('#search-input', '9999 Grand St');
  await shot('18-search', () => { document.querySelector('#inspector-close').click(); window.ob.jumpTo(0, 0, 900, 305, 40); document.querySelector('#search-results').hidden = false; });

  // building fronts
  const walkTo = (address) => window.ob.walkTo(window.ob.world.buildings.find((b) => b.address === address || b.name === address || b.facade.shops?.some((q) => q.name === address)).id);
  await shot('20-rowhouses', (a) => { document.querySelector('#search-results').hidden = true; window.ob.walkTo(window.ob.world.buildings.find((b) => b.address === a).id); }, '104 Grand Street');
  await shot('21-shopfronts', walkTo, 'Satis Bistro');
  await shot('22-glass-towers', walkTo, 'Haus25');
  await shot('23-apartments', walkTo, 'Paulus Hook Apartments');
  await shot('24-offices', walkTo, '101 Hudson Street');
  await shot('25-plain', () => { window.ob.setMode('atlas'); window.ob.setColour('plain'); window.ob.jumpTo(-60, -60, 700, 305, 38); });
  await shot('26-street-blocks', () => window.ob.setColour('real'));
  await shot('27-night', () => { const t = document.querySelector('#time'); t.value = 1290; t.dispatchEvent(new Event('input')); window.ob.walkAt(60, 97, 250); });
  await page.evaluate(() => { const t = document.querySelector('#time'); t.value = 630; t.dispatchEvent(new Event('input')); });

  // waterfront, transit, trees
  await shot('28-waterfront', () => { window.ob.setMode('atlas'); window.ob.lookFrom(560, -330, 70, 330, -60, 10); });
  await shot('29-piers', () => window.ob.lookFrom(620, 10, 26, 470, 90, 3));
  await shot('30-light-rail', () => window.ob.lookFrom(262, 95, 4.8, 300, 118, 2.5));
  await shot('31-path-entrance', () => { const e = window.ob.world.transit.entrances.find((q) => q.id === 'osm-node-297886478'); window.ob.lookFrom(e.x + 9, e.y - 9, e.g + 3.4, e.x, e.y, e.g + 1.4); });
  await shot('32-street-trees', () => window.ob.walkAt(20, -60, 80));
  await shot('33-marina', () => { window.ob.setMode('atlas'); window.ob.lookFrom(-330, -560, 34, -450, -440, 0); });
  await shot('34-from-the-pier', () => { window.ob.walkAt(520, 85, 262); });
  step = 'stage 4';
  const scene = await page.evaluate(() => {
    const { world, waterfront, stations, trams, trees } = window.ob, out = { broken: [] };
    for (const g of [waterfront.group, stations.group, trams.group]) g.traverse((o) => { if (o.geometry?.attributes.position && [...o.geometry.attributes.position.array].some((v) => !Number.isFinite(v))) out.broken.push(o.name || o.type); });
    out.aerial = window.ob.aerial();
    out.wf = waterfront.stats; out.st = stations.stats; out.trams = trams.positions().length;
    out.trees = trees.crowns.count; out.wanted = world.trees.length; out.docks = world.docks.length;
    window.ob.setMode('atlas');
    window.ob.select(world.transit.stations.find((s) => s.mode === 'path').id, false); out.path = document.querySelector('#inspector').innerText;
    window.ob.select(world.trees.find((t) => t.src === 'city' && t.common).id, false); out.tree = document.querySelector('#inspector').innerText;
    window.ob.select('osm-way-700593248', false); out.pier = document.querySelector('#inspector').innerText;
    document.querySelector('#inspector-close').click();
    return out;
  });
  assert.deepEqual(scene.broken, [], 'waterfront and transit geometry is finite');
  assert(scene.aerial, 'ground imagery loads');
  assert(scene.wf.wallMetres > 3000 && scene.wf.piles > 100 && scene.wf.docks >= scene.docks, `sea walls, piles and docks: ${JSON.stringify(scene.wf)}`);
  assert(scene.st.canopies >= 4 && scene.st.poles > 30 && scene.st.entrances >= 2 && scene.trams === 2, `stations and trams: ${JSON.stringify(scene.st)} ${scene.trams}`);
  assert.equal(scene.trees, scene.wanted, 'every tree is planted');
  assert.match(scene.path, /PATH station[\s\S]*Underground, not drawn/i);
  assert.match(scene.tree, /Trunk diameter[\s\S]*City open data[\s\S]*Illustrative/i);
  assert.match(scene.pier, /Deck height[\s\S]*lidar[\s\S]*illustrative/i);
  console.log('Waterfront and transit', JSON.stringify({ ...scene.wf, ...scene.st, trees: scene.trees }));
  await page.evaluate(() => { const t = document.querySelector('#time'); t.value = 630; t.dispatchEvent(new Event('input')); window.ob.setMode('atlas'); });
  step = 'fronts';
  const fronts = await page.evaluate(() => {
    const { buildings, world } = window.ob, layer = buildings.facades;
    let broken = 0;
    layer.group.traverse((o) => { if (o.geometry) for (const v of o.geometry.attributes.position.array) if (!Number.isFinite(v)) { broken++; break; } });
    const looks = {};
    for (const look of ['plain', 'real', 'use']) { window.ob.setColour(look); looks[look] = [layer.group.visible, buildings.chunks[0].mesh.visible]; }
    window.ob.setColour('real'); window.ob.setMode('xray'); looks.xray = [layer.group.visible, buildings.chunks[0].mesh.visible];
    window.ob.setMode('atlas');
    window.ob.select(world.buildings.find((b) => b.address === '104 Grand Street').id, false);
    return { broken, looks, stats: layer.stats, open: world.buildings.flatMap((b) => b.facade?.shops ?? []).filter((s) => !s.shut).length, text: document.querySelector('#inspector').innerText };
  });
  assert.equal(fronts.broken, 0, 'front geometry is finite');
  assert.deepEqual(fronts.looks, { plain: [false, true], real: [true, false], use: [false, true], xray: [false, true] }, 'each look shows one set of walls');
  assert(fronts.stats.signs >= fronts.open * .95 && fronts.stats.signs <= fronts.open, `signs drawn: ${fronts.stats.signs} of ${fronts.open} open shops`);
  assert(fronts.stats.stoops > 100 && fronts.stats.doors > 300, 'rowhouses have doors and stoops');
  assert.match(fronts.text, /Italianate|Rowhouse[\s\S]*recorded[\s\S]*Brick[\s\S]*illustrative/i, 'the inspector separates recorded from illustrative');
  console.log('Fronts', JSON.stringify(fronts.stats));

  // restaurant links
  step = 'menus';
  const eat = await page.evaluate(() => {
    const world = window.ob.world, panel = document.querySelector('#inspector'), pois = world.places.pois;
    const links = () => [...panel.querySelectorAll('a.btn')].map((a) => ({ label: a.textContent.trim(), href: a.href, rel: a.rel, target: a.target }));
    const place = pois.find((p) => p.name === 'Razza'), gone = pois.find((p) => p.closed);
    const host = world.buildings.find((b) => b.facade.shops?.some((q) => q.poi === place.id));
    window.ob.select(place.id, false); const own = links();
    window.ob.select(host.id, false); const building = links();
    window.ob.select(gone.id, false); const closed = { links: links(), text: panel.innerText };
    return { place, own, building, closed };
  });
  assert.deepEqual(eat.own.map((l) => l.href), [eat.place.menu, eat.place.website], 'a restaurant shows its Menu and Website buttons');
  assert(eat.own.every((l) => l.target === '_blank' && /noopener/.test(l.rel) && /noreferrer/.test(l.rel)), 'they open safely in a new tab');
  assert(eat.building.some((l) => l.href === eat.place.menu), 'the building it is in shows them too');
  assert(!eat.closed.links.length && /Reported:/.test(eat.closed.text), 'a closed place shows the report and no links');
  await shot('35-menu-links', () => { window.ob.setMode('atlas'); window.ob.select(window.ob.world.places.pois.find((p) => p.name === 'Razza').id, true); });
  await page.evaluate(() => document.querySelector('#inspector-close').click());

  // Zillow links: a house gets its own page, a tower gets the map of what is for sale around it
  step = 'zillow';
  const sale = await page.evaluate(() => {
    const read = (address) => { window.ob.select(window.ob.world.buildings.find((b) => b.address === address).id, false); return [...document.querySelectorAll('#inspector a[href*="zillow.com"]')].map((a) => ({ label: a.textContent, href: a.href, rel: a.rel, target: a.target })); };
    return { house: read('79 Sussex Street'), half: read('163 1/2 York Street'), tower: read('77 Hudson Street'), boxes: window.ob.world.buildings.filter((b) => !b.open).length };
  });
  const bounds = (l) => JSON.parse(new URL(l.href).searchParams.get('searchQueryState')).mapBounds;
  assert.equal(sale.house[0].href, 'https://www.zillow.com/homes/79-Sussex-Street,-Jersey-City,-NJ-07302_rb/', 'a house links to its own address, with the ZIP code');
  assert(sale.house.length === 3 && sale.half.length === 2 && sale.tower.length === 2, 'towers and half addresses get the map only');
  assert([...sale.house, ...sale.half, ...sale.tower].every((l) => l.target === '_blank' && /noopener/.test(l.rel) && /noreferrer/.test(l.rel)), 'Zillow opens safely in a new tab');
  const tower = bounds(sale.tower[0]);
  assert(tower.south < 40.7146 && tower.north > 40.7146 && tower.west < -74.0353 && tower.east > -74.0353 && tower.north - tower.south < 0.002, 'the map link frames the building');
  const block = bounds(sale.half[0]), metresTall = (block.north - block.south) * 111320;
  assert(metresTall > 175 && metresTall < 260, `a small building's map covers its block (${metresTall.toFixed(0)} m)`);
  await shot('38-zillow-links', () => { window.ob.setMode('atlas'); window.ob.select(window.ob.world.buildings.find((b) => b.address === '79 Sussex Street').id, true); });
  await page.evaluate(() => document.querySelector('#inspector-close').click());

  // walk up to a restaurant: an icon appears and opens its menu; the corner map follows
  step = 'nearby';
  await page.context().route(/^https:/, (r) => r.fulfill({ contentType: 'text/html', body: '<p>menu</p>' })); // the test never contacts the restaurant
  const chips = () => page.evaluate(() => [...document.querySelectorAll('.eat:not([hidden])')].map((e) => ({ id: e.dataset.poi, text: e.innerText, href: e.href ?? null })));
  const goto = (name, away = 0) => page.evaluate(([n, d]) => {
    const p = window.ob.world.places.pois.find((q) => q.name === n), f = window.ob.buildings.facades.fronts.get(p.id);
    if (window.ob.mode() !== 'walk') window.ob.setMode('walk');
    if (d) window.ob.goTo(f.x + f.nx * d, f.y + f.ny * d); else window.ob.goTo(f.x, f.y, f);
    return p;
  }, [name, away]);
  await goto("Tino's Artisan Pizza", 40); await page.waitForTimeout(300);
  assert(!(await chips()).some((c) => /Tino/.test(c.text)), 'no icon from across the street and beyond');
  const tino = await goto("Tino's Artisan Pizza"); await page.waitForTimeout(300);
  const chip = (await chips()).find((c) => c.id === tino.id);
  assert(chip && /^Menu/.test(chip.text) && chip.href === tino.menu, 'the icon at a restaurant links to its menu');
  for (const open of [() => page.locator('.eat:not([hidden])').first().click(), () => page.keyboard.press('f')]) {
    const [pop] = await Promise.all([page.waitForEvent('popup'), open()]);
    await pop.waitForURL(tino.menu);
    assert.equal(await pop.evaluate(() => window.opener), null, 'the menu window has no handle on the model');
    await pop.close();
  }
  await shot('36-menu-icon', () => {});
  await goto('87 Sussex'); await page.waitForTimeout(300);
  assert((await chips()).some((c) => /^Menu/.test(c.text) && /87sussex\.com/.test(c.href)), 'a place added from local knowledge has its menu');
  await shot('58-87-sussex', () => { const { x, y } = window.ob.buildings.facades.fronts.get('local-87-sussex'); window.ob.walkAt(x + 4, y + 9.5, 202, 0.1); });
  await shot('60-perquin', () => { const f = window.ob.buildings.facades.fronts.get(window.ob.world.places.pois.find((p) => p.name === 'Perquín').id); window.ob.walkAt(f.x + f.nx * 11 + f.ny * 3, f.y + f.ny * 11 - f.nx * 3, (Math.atan2(-f.nx * 11 - f.ny * 3, -f.ny * 11 + f.nx * 3) * 180 / Math.PI + 360) % 360, 0.1); });
  await shot('61-city-diner', () => { const f = window.ob.buildings.facades.fronts.get(window.ob.world.places.pois.find((p) => p.name === 'City Diner').id); window.ob.walkAt(f.x + f.nx * 17 + f.ny * 7, f.y + f.ny * 17 - f.nx * 7, (Math.atan2(-f.nx * 17 - f.ny * 7, -f.ny * 17 + f.nx * 7) * 180 / Math.PI + 360) % 360, 0.1); });
  await goto("Buddy's JC"); await page.waitForTimeout(300);
  assert((await chips()).some((c) => /^Reported closed/.test(c.text) && /Buddy/.test(c.text) && !c.href), 'a place a resident says has closed links nowhere');
  await goto('The Iron Monkey'); await page.waitForTimeout(300);
  assert((await chips()).some((c) => /^Reported closed/.test(c.text) && !c.href), 'a closed place says so and links nowhere');
  // face a house from the sidewalk: one Zillow icon, for that house; turn away and it goes
  const face = (address, away, turn = 0) => page.evaluate(([a, d, t]) => {
    const b = window.ob.world.buildings.find((q) => q.address === a || q.name === a), r = b.rings[0], F = window.ob.footprints; let best = null;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const l = Math.hypot(r[i] - r[j], r[i + 1] - r[j + 1]), mx = (r[i] + r[j]) / 2, my = (r[i + 1] + r[j + 1]) / 2;
      for (const s of [1, -1]) { const nx = s * (r[i + 1] - r[j + 1]) / l, ny = -s * (r[i] - r[j]) / l; if (l > 3 && [.8, 2, 4, 6, 8, d].every((k) => F.at(mx + nx * k, my + ny * k) < 0) && !(best?.l > l)) best = { l, x: mx + nx * d, y: my + ny * d, h: Math.atan2(-nx, -ny) * 180 / Math.PI }; }
    }
    window.ob.walkAt(best.x, best.y, (best.h + t + 720) % 360, .12);
    return b.id;
  }, [address, away, turn]);
  const homes = () => page.evaluate(() => [...document.querySelectorAll('.eat.home:not([hidden])')].map((e) => ({ id: e.dataset.home, text: e.innerText, href: e.href, rel: e.rel, target: e.target })));
  const house = await face('79 Sussex Street', 8); await page.waitForTimeout(400);
  let sign = await homes();
  assert(sign.length === 1 && sign[0].id === house && /^Zillow/.test(sign[0].text) && sign[0].href === sale.house[0].href && sign[0].target === '_blank' && /noopener noreferrer/.test(sign[0].rel), `the house you face has a Zillow icon: ${JSON.stringify(sign)}`);
  for (const open of [() => page.locator('.eat.home').click(), () => page.keyboard.press('z')]) {
    const [pop] = await Promise.all([page.waitForEvent('popup'), open()]);
    await pop.waitForURL(sale.house[0].href);
    assert.equal(await pop.evaluate(() => window.opener), null, 'the Zillow window has no handle on the model');
    await pop.close();
  }
  await shot('94-zillow-icon', () => {});
  await face('79 Sussex Street', 8, 180); await page.waitForTimeout(400);
  assert(!(await homes()).some((q) => q.id === house), 'the icon goes when you turn away');
  const sugar = await face('The Sugar House', 9); await page.waitForTimeout(400);
  sign = await homes();
  assert(sign[0]?.id === sugar && /Homes at The Sugar House/.test(sign[0].text) && /for_sale/.test(sign[0].href), `an apartment building opens the map of what is for sale there: ${JSON.stringify(sign)}`);
  await page.evaluate(() => window.ob.select(window.ob.world.buildings[0].id, false)); await page.waitForTimeout(200);
  assert(!(await chips()).length, 'icons make way for an open record');
  await page.evaluate(() => document.querySelector('#inspector-close').click());
  await page.keyboard.press('m');
  await shot('37-corner-map', () => {});
  const was = await page.evaluate(() => window.ob.minimap.state()), mapBox = await page.locator('#mini canvas').boundingBox();
  assert(was.big && was.icons.length > 10, 'the M key opens the big map, with places on it');
  const to = [mapBox.width * 0.62, mapBox.height * 0.4];
  await page.mouse.click(mapBox.x + to[0], mapBox.y + to[1]); await page.waitForTimeout(300);
  const now = await page.evaluate(() => window.ob.minimap.state());
  const want = [was.at[0] + (to[0] - mapBox.width / 2) / was.scale, was.at[1] - (to[1] - mapBox.height / 2) / was.scale];
  assert(Math.hypot(now.at[0] - want[0], now.at[1] - want[1]) < 45, `a click on the map goes to that spot (${now.at} for ${want})`);
  await page.keyboard.press('m');
  await page.evaluate(() => window.ob.setMode('atlas')); await page.waitForTimeout(200);
  assert(!(await page.locator('#mini').isVisible()), 'no corner map in the atlas');
  assert(!(await chips()).length, 'no menu icons in the atlas');

  // skyline, clock, boats and ferries
  step = 'river';
  const river = await page.evaluate(() => {
    const { backdrop, boats, ferries, clock } = window.ob, bad = [];
    for (const g of [backdrop.group, boats.group, ferries.group, clock.group]) g.traverse((o) => { if (o.geometry && [...o.geometry.attributes.position.array].some((v) => !Number.isFinite(v))) bad.push(o.name || o.type); });
    // half an hour of ferries in a moment
    const runs = ferries.runs, calls = {}; let gap = Infinity, jump = 0, before = runs.positions();
    for (let t = 0; t < 1800; t += .1) {
      runs.step(.1);
      const now = runs.positions();
      now.forEach((a, i) => {
        if (a.waiting && !before[i].waiting) calls[a.name] = (calls[a.name] ?? 0) + 1;
        jump = Math.max(jump, Math.hypot(a.x - before[i].x, a.y - before[i].y));
        for (const b of now.slice(0, i)) gap = Math.min(gap, Math.hypot(a.x - b.x, a.y - b.y));
      });
      before = now;
    }
    window.ob.setTime(15 * 60 + 20);
    const kinds = boats.moored.map((b) => (b.kind < 2 ? 'sail' : 'motor'));
    return { bad, calls, gap, jump, ferries: before.length, sail: kinds.filter((k) => k === 'sail').length, motor: kinds.filter((k) => k === 'motor').length, moving: boats.positions().length };
  });
  assert.deepEqual(river.bad, [], 'every shape on the river is whole');
  assert(river.sail > 50 && river.motor > 50 && river.moving >= 4, `sailboats and motorboats: ${JSON.stringify(river)}`);
  assert(river.ferries === 5 && Object.keys(river.calls).length === 5 && Object.values(river.calls).every((n) => n >= 3), `every ferry keeps calling at its landings: ${JSON.stringify(river.calls)}`);
  assert(river.gap > 20 && river.jump < 1.5, `ferries keep apart (${river.gap.toFixed(1)} m) and move smoothly`);
  await page.waitForTimeout(200);
  const hands = await page.evaluate(() => window.ob.clock.reads());
  assert(Math.abs(hands.minute - 20) < .1 && Math.abs(hands.hour - 3.333) < .02, `the clock shows the model's time, 3:20: ${JSON.stringify(hands)}`);
  await page.evaluate(() => { window.ob.lookFrom(345, -336, 14, 303, -331, 17); document.querySelector('#inspector').hidden = true; });
  await page.waitForTimeout(600);
  await page.mouse.click(720, 330); await page.waitForTimeout(500);
  assert.match(await page.locator('#inspector').innerText(), /Colgate Clock/, 'clicking the clock opens its record');
  await page.evaluate(() => { document.querySelector('#inspector-close').click(); window.ob.setTime(630); });
  await shot('39-skyline', () => window.ob.walkAt(425, -60, 75, .1));
  await page.waitForFunction(() => window.ob.lookout);
  await shot('62-statue-of-liberty', () => { window.ob.walkAt(262, -372, 200, .02); window.ob.lookout.zoomed = true; });
  await page.evaluate(() => { window.ob.lookout.zoomed = false; });
  await shot('40-colgate-clock', () => window.ob.walkAt(352, -318, 250, .22));
  await shot('41-marina', () => window.ob.lookFrom(-400, -440, 26, -430, -250, 0));
  await shot('42-ferry', () => { const f = window.ob.ferries.positions().find((q) => !q.waiting && q.x < 1500 && q.x > 0) ?? window.ob.ferries.positions()[0], c = Math.cos(f.heading), s = Math.sin(f.heading); window.ob.lookFrom(f.x + c * 38 - s * 30, f.y + s * 38 + c * 30, 14, f.x, f.y, 2); });
  await shot('43-skyline-night', () => { window.ob.setTime(1290); window.ob.walkAt(425, -60, 80, .1); });
  // on board
  const aboard = (from, to, secs) => page.evaluate(async ([from, to, secs]) => {
    const { trams, ferries, passenger } = window.ob, c = [trams, ferries].find((q) => q.halts.some((h) => h.name.startsWith(from) && q.services(h.id).some((s) => s.label.includes(to))));
    const h = c.halts.find((q) => q.name.startsWith(from)), s = c.services(h.id).find((q) => q.label.includes(to));
    window.ob.setTime(630);
    await passenger.board(c, s.vehicle, h.id, s.next);
    let n = 0; c.skip(() => n++ >= secs * 10);
  }, [from, to, secs]);
  await aboard('Paulus Hook', 'Brookfield', 85); await shot('45-on-the-ferry', () => {});
  await aboard('Essex', 'Harborside', 14); await shot('46-on-the-light-rail', () => {});
  await page.evaluate(() => { window.ob.setTime(630); window.ob.setMode('atlas'); });

  // controls
  step = 'controls';
  await page.evaluate(() => window.ob.setMode('atlas'));
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.modes [data-mode]')].filter((b) => !b.hidden).map((b) => b.dataset.mode)), ['atlas', 'walk', 'bike', 'jet', 'xray']);
  await page.fill('#search-input', '30 hudson');
  await page.waitForTimeout(300);
  assert.match(await page.locator('#search-results').innerText(), /30 Hudson/i);
  await page.fill('#search-input', '');
  await page.evaluate(() => { window.ob.jumpTo(296, -218, 420, 300, 60); document.querySelector('#inspector').hidden = true; });
  await page.waitForTimeout(1500);
  await page.mouse.click(720, 450);
  await page.waitForTimeout(500);
  assert.match(await page.locator('#inspector').innerText(), /30 Hudson/i, 'clicking a tower inspects it');
  await shot('47-history-battle', () => { document.querySelector('#inspector-close').click(); return window.ob.history.jump(0); });
  await shot('49-history-soap', () => window.ob.history.jump(7));
  await shot('50-history-way', () => { window.ob.walkAt(-60, -150, 100); document.querySelector('#story [data-act=back]').click(); });
  await page.evaluate(() => { window.ob.history.end(); window.ob.setMode('atlas'); });
  await shot('51-waterfront-fence', () => { window.ob.setMode('atlas'); window.ob.walkAt(-318, -284, 165); });
  await shot('75-railing-exchange-place', () => { window.ob.walkAt(362, -60, 20, -.08); });
  await shot('52-lobster-garage', () => { window.ob.setTime(14 * 60); window.ob.walkAt(-75, -123, 3, 0.02); });
  await shot('53-lobster-garage-bar', () => window.ob.walkAt(-75.6, -113.6, 2, -0.03));
  // step in front of the nearest family on a sidewalk
  await shot('54-sidewalk-company', () => {
    window.ob.walkAt(-60, -117.5, 280);
    const s = window.ob.people.parties.filter((q) => q.home && q.company.includes('kid') && q.dog).sort((a, b) => Math.hypot(a.x + 60, a.y + 60) - Math.hypot(b.x + 60, b.y + 60))[0];
    window.ob.walkAt(s.x + s.hx * 6 + s.hy * 0.9, s.y + s.hy * 6 - s.hx * 0.9, Math.atan2(-s.hx, -s.hy) * 180 / Math.PI - 8, -0.08);
  });
  await shot('74-winter-lawn', () => { window.ob.setTime(13 * 60); window.ob.setDate(1, 10, 6); window.ob.walkAt(-10, -425, 80, -.14); });
  await page.evaluate(() => window.ob.setDate(9, 22, 2));
  await shot('73-pig', () => { window.ob.setTime(13 * 60); const s = window.ob.people.pigs[1], x = s.x + s.hx * 3.4 - s.hy * .7, y = s.y + s.hy * 3.4 + s.hx * .7; window.ob.walkAt(x, y, Math.atan2(s.x + s.hx * .8 - x, s.y + s.hy * .8 - y) * 180 / Math.PI, -.38); });
  await shot('55-sussex-street', () => window.ob.walkAt(22, -55.3, 99, 0.02));
  await shot('56-sussex-brick', () => window.ob.walkAt(84, -56.5, 30, 0.1));
  await shot('59-grand-street', () => { const b = window.ob.world.buildings.find((b) => b.address === '104 Grand Street'), f = window.ob.buildings.facades, s = f.stoops.find((s) => window.ob.world.buildings[s.bi] === b), x = s.w.ax + s.w.dx * s.mid + s.w.dy * 10 - s.w.dx * 7, y = s.w.ay + s.w.dy * s.mid - s.w.dx * 10 - s.w.dy * 7; window.ob.walkAt(x, y, (Math.atan2(s.w.ax + s.w.dx * s.mid - x, s.w.ay + s.w.dy * s.mid - y) * 180 / Math.PI + 360) % 360, 0.14); });
  await shot('64-track-in-cobbles', () => window.ob.walkAt(247, -160, 190, -0.12));
  await shot('65-essex-street', () => window.ob.walkAt(-150, -190, 98, -0.1));
  await shot('71-teak-roof', () => { window.ob.rideAt('jet', -263, -141, 155); window.ob.ride.z = 22; window.ob.ride.camPitch = .5; });
  await shot('72-15-exchange', () => window.ob.walkAt(359.5, 152, 188, 0.3));
  await shot('70-path-station', () => window.ob.walkAt(405.5, 193.5, 95, 0.22));
  await shot('69-katyn-memorial', () => window.ob.walkAt(361, 142.8, 101, 0.14));
  await shot('68-61-grand', () => window.ob.walkAt(113, 19, 220, 0.3));
  await shot('67-70-greene', () => window.ob.walkAt(111, 20, 137, 0.6));
  await shot('66-cars-on-essex', async () => {
    const D = window.ob.driving, live = D.update;
    window.ob.setTime(1020);
    D.update = () => {};
    let c;
    for (let t = 0; t < 6000 && !c; t++) { D.keep(-10, -230, 1020, () => false); D.step(.1); window.ob.trams.step(.1); c = D.cars.find((c) => c.v > 4 && c.hx < -.8 && c.x < 100 && c.x > -120 && c.pieces.some((q) => q.line.tracks && q.s0 < c.s - 8 && q.s0 + q.line.len > c.s + 30)); }
    D.update = live;
    if (c) window.ob.walkAt(c.x - c.hx * 7 + c.hy * 3.4, c.y - c.hy * 7 - c.hx * 3.4, Math.atan2(c.hx, c.hy) * 180 / Math.PI);
  });
  await shot('63-trader-joes', () => window.ob.walkAt(112, -52, 155, 0.3));
  await shot('76-87-sussex', () => window.ob.walkAt(5, -54, 172, 0.22));
  await shot('78-windsor', () => window.ob.walkAt(-104.6, -206, 13, 0.2));
  await shot('79-windsor-pool', () => { const { ob } = window; ob.rideAt('jet', -108, -214, 14); ob.ride.z = 30; ob.ride.landed = false; });
  await shot('80-light-horse-tavern', () => window.ob.walkAt(-35.5, -134, 324, 0.2));
  await shot('81-washington-row', () => window.ob.walkAt(-31, -88, 275, 0.22));
  await shot('82-sussex-row', () => window.ob.walkAt(48, -54, 165, 0.2));
  await shot('83-exchange-walkway', () => window.ob.walkAt(399, 52, 314, 0.2));
  await shot('84-memorial', () => window.ob.walkAt(374, -23.7, 270, 0.1));
  await shot('85-boardwalk', () => window.ob.walkAt(371, -66, 8, 0.02));
  await shot('86-pier', () => window.ob.walkAt(416, 148, 98, 0.03));
  await shot('87-playground', () => window.ob.walkAt(416, 176, 140, 0.2));
  await shot('88-100-dudley', () => window.ob.walkAt(-92, -201, 215, 0.15));
  await shot('89-dudley-gate', () => window.ob.walkAt(-151, -196.3, 192, 0.12));
  await shot('90-windsor-west-gate', () => window.ob.walkAt(-137, -207, 330, 0.12));
  await shot('91-dudley-entrance', () => window.ob.walkAt(-144.6, -270.5, 8, 0.2));
  await shot('92-boardwalk-brick', () => window.ob.walkAt(362.3, -69.6, 8.7, -0.12));
  await shot('93-boardwalk-south', () => window.ob.walkAt(369.5, -140, 190, -0.08));
  await shot('95-90-hudson', () => window.ob.walkAt(247, 29, 98, .42));
  await shot('77-sugar-house', () => window.ob.walkAt(-66, -222, 115, 0.3));
  await shot('57-delivery-robot', () => { const s = window.ob.people.robots[0]; s.v = 0; s.bot.wait = 60; const x = s.x + s.hx * 2.6 + s.hy * 0.9, y = s.y + s.hy * 2.6 - s.hx * 0.9; window.ob.walkAt(x, y, Math.atan2(s.x - x, s.y - y) * 180 / Math.PI, -0.3); });
  await page.evaluate(() => window.ob.setMode('atlas'));
  // every layer switch and tour stop, for errors only
  for (const k of Object.keys(await page.evaluate(() => window.ob.layerState()))) for (const on of [false, true]) await page.evaluate(([k, on]) => window.ob.setLayer(k, on), [k, on]);
  for (const w of ['rain', 'snow', 'fog', 'clear']) { await page.evaluate((w) => window.ob.setWeather(w), w); await page.waitForTimeout(150); }

  await phoneCheck;

  // Climbing must not need a second set of shaders: building them froze the first flight for 2.5 seconds.
  // Needs a fresh page, because shaders are kept once made.
  step = 'first flight';
  const flight = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  flight.on('pageerror', (e) => problems.push(`first flight: ${e.message}`));
  await quiet(flight);
  await flight.goto('http://127.0.0.1:4179/');
  await flight.waitForFunction(() => window.ob?.ready, null, { timeout: 60_000 });
  const shaders = () => flight.evaluate(() => window.ob._three.renderer.info.programs.length);
  await flight.evaluate(() => { const { ob } = window; ob.setQuality('high'); ob.rideAt('jet', 150, 5, 97); ob.ride.z = ob.groundAt(150, 5) + 8; });
  await flight.waitForTimeout(800);
  const low = await shaders();
  await flight.evaluate(() => { window.ob.ride.z += 70; });
  await flight.waitForTimeout(1000);
  const added = await shaders() - low;
  assert(added <= 5, `flying above the roofs needs no new set of shaders (${added} added)`);
} finally {
  await browser.close();
  await server.close();
}
for (const p of new Set(problems)) console.log('  ✗ ' + p);
console.log(problems.length ? `${problems.length} problems` : 'No console, page, network or WebGL problems.');
process.exit(problems.length ? 1 : 0);
