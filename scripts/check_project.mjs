#!/usr/bin/env node
// Data integrity verification.
//
//   npm run verify
//
// Checks every baked layer in public/data against its schema, minimum counts,
// the modelled area, published building heights, the catalog, privacy rules and
// the community-correction merge. Area-specific expectations are in
// config/area.json. Exits non-zero on any failure.

import { bareStreet, placeHydrant } from './lib/parking.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AREA } from './lib/area.mjs';
import { pointInPolygon, project } from './lib/geo.mjs';
import { loadCorrections, validateCorrection, EDITABLE, layerForId } from './lib/corrections.mjs';
import { bikeLanes } from '../src/bikelane.ts';
import { KINDS, WALLS, readInventory, readTaxCode } from './lib/facades.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const D = path.join(ROOT, 'public', 'data');
const fails = [], warns = [], passes = [], table = [];
let meta;
const ok = (cond, msg, warnOnly = false) => {
  (cond ? passes : warnOnly ? warns : fails).push(msg);
  return cond;
};
const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const FOOD = new Set(['restaurant', 'cafe', 'bar', 'pub', 'fast_food', 'ice_cream', 'food_court', 'biergarten', 'bakery']);
const read = (f) => JSON.parse(fs.readFileSync(path.join(D, f), 'utf8'));
const finite = (...v) => v.every((n) => typeof n === 'number' && Number.isFinite(n));
const share = (arr, fn) => arr.filter(fn).length / Math.max(1, arr.length);
const few = (arr) => (arr.length ? `: ${arr.slice(0, 5).map((f) => f.id ?? f).join(', ')}` : '');
const EXPECT = AREA.checks;

// ---------------------------------------------------------------- things other people made
{
  const { assets } = JSON.parse(text('config/assets.json')), listed = assets.flatMap((a) => a.files), found = [];
  const walk = (dir) => { for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) { const f = `${dir}/${e.name}`; if (e.isDirectory()) walk(f); else if (/\.(glb|gltf|bin|webp|jpe?g|png|ktx2|hdr|exr|svg|woff2?|ttf|mp3|ogg|wav)$/i.test(f) && !['public/data/terrain.bin', 'public/share.jpg'].includes(f)) found.push(f); } };
  walk('public'); walk('src');
  const missing = found.filter((f) => !listed.includes(f)), gone = listed.filter((f) => !found.includes(f)), twice = listed.filter((f, i) => listed.indexOf(f) !== i);
  ok(!missing.length && !gone.length && !twice.length, `every model and picture has a source and license in config/assets.json (${found.length} files)${few([...missing, ...gone, ...twice])}`);
  ok(assets.every((a) => a.title && a.creator && /^https:/.test(a.source) && a.license && /^\d{4}-\d\d-\d\d$/.test(a.added)), 'every asset names its creator, source, license and date');
  const heavy = found.filter((f) => f.endsWith('.glb') && !assets.some((a) => a.unused && a.files.includes(f)) && fs.statSync(path.join(ROOT, f)).size > 1.1e6);
  ok(!heavy.length, `no model in use is over 1.1 MB${few(heavy)}`);
}

// ---------------------------------------------------------------- files
const FILES = ['boundary.json', 'buildings.json', 'buildings_coarse.json', 'catalog.json', 'corrections_applied.json', 'curbs.json', 'fences.json', 'street_life.json', 'events.json', 'ground_ortho.jpg', 'ground_ortho_2k.jpg', 'history.json', 'history_blacktom.jpg', 'history_clock.jpg', 'history_skyline.jpg', 'history_soap.jpg', 'history_station.jpg', 'landcover.json', 'meta.json', 'objects.json', 'parcels.json', 'places.json', 'skyline.json', 'roads.json', 'roads_coarse.json', 'search.json', 'transit.json', 'trees.json', 'terrain.bin', 'tour.json'];
for (const f of FILES) ok(fs.existsSync(path.join(D, f)), `file present: public/data/${f}`);
if (fails.length) finish();
const stray = fs.readdirSync(D).filter((f) => !FILES.includes(f));
ok(!stray.length, `no unlisted files in public/data${few(stray)}`);

meta = read('meta.json');
const boundary = read('boundary.json').rings;
const buildings = read('buildings.json').features;
const parcels = read('parcels.json').features;
const roads = read('roads.json').features;
const lc = read('landcover.json');
const places = read('places.json', 'skyline.json');
const transit = read('transit.json');
const trees = read('trees.json');
const objects = read('objects.json').features;
const tour = read('tour.json');
const search = read('search.json');
const corr = read('corrections_applied.json');
const catalog = JSON.parse(text('layers/catalog.json'));

// ---------------------------------------------------------------- area
const b = AREA.bbox;
const [x0, y0] = project(b.west, b.south), [x1, y1] = project(b.east, b.north);
const inArea = (x, y, buffer = 0) => x > x0 - buffer && x < x1 + buffer && y > y0 - buffer && y < y1 + buffer;
const pts = (flat) => { const o = []; for (let i = 0; i < flat.length; i += 2) o.push([flat[i], flat[i + 1]]); return o; };
const inRing = (ring, x, y) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const edgeDist = (ring, x, y) => Math.min(...ring.map(([ax, ay], i) => {
  const [bx, by] = ring[(i + 1) % ring.length], dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx - x, ay + t * dy - y);
}));
ok(meta.name === AREA.project && meta.place === AREA.place, `meta names the configured project: ${meta.name}, ${meta.place}`);
ok(/^[A-Z]{2}$/.test(meta.postal?.state) && /^\d{5}$/.test(meta.postal?.zip), `addresses in links end in a state and ZIP code: ${meta.postal?.state} ${meta.postal?.zip}`);
ok(JSON.stringify(meta.bbox) === JSON.stringify(b) && meta.origin.lat === AREA.origin.lat && meta.origin.lon === AREA.origin.lon, 'meta area and origin match config/area.json');
ok(Math.abs(pts(boundary[0][0].length ? boundary[0][0] : boundary[0]).reduce((s, [x, y], i, r) => { const [p, q] = r[(i + 1) % r.length]; return s + (x * q - p * y) / 2; }, 0) / 1e6 - meta.areaKm2) < 0.01, `boundary encloses ${meta.areaKm2} km²`);
ok(inArea(meta.home.x, meta.home.y), 'home view is in the area');

// ---------------------------------------------------------------- minimum counts (real, non-empty data)
const kind = (k) => roads.filter((r) => r.kind === k).length;
for (const [name, n, min] of [
  ['buildings', buildings.length, EXPECT.buildingsMin], ['parcels', parcels.length, EXPECT.parcelsMin], ['roads', kind('road'), EXPECT.roadsMin], ['sidewalks', kind('sidewalk'), EXPECT.sidewalksMin],
  ['search entries', search.length, buildings.length / 2], ['tour stops', tour.length, 5],
]) ok(n >= min, `${name}: ${n.toLocaleString()} ≥ ${Math.round(min).toLocaleString()}`);
const C = meta.counts;
for (const [k, n] of Object.entries({ buildings: buildings.length, parcels: parcels.length, roads: kind('road'), sidewalks: kind('sidewalk'), crossings: kind('crossing'), landcover: lc.features.length, searchEntries: search.length, pois: places.pois.length,
  buildingsMeasuredHeight: buildings.filter((f) => f.hProv === 'measured').length, buildingsEstimatedHeight: buildings.filter((f) => f.hProv === 'estimated').length, buildingsForReview: buildings.filter((f) => f.review).length }))
  ok(C[k] === n, `meta count matches data: ${k} (${n})`);

// ---------------------------------------------------------------- ids
const ids = new Map(), dup = [];
for (const [layer, arr] of [['buildings', buildings], ['parcels', parcels], ['roads', roads], ['landcover', lc.features.filter((f) => f.id)], ['pois', places.pois], ['stations', transit.stations], ['bus stops', transit.busStops], ['trees', trees.features], ['docks', lc.docks]])
  for (const f of arr) {
    if (!f.id) dup.push(`${layer}: missing id`);
    else if (ids.has(f.id) && ids.get(f.id) === layer) dup.push(`${f.id} (${layer})`);
    else ids.set(f.id, layer);
  }
ok(!dup.length, `feature ids unique within layers (${ids.size.toLocaleString()} ids)${few(dup)}`);
for (const [layer, arr, re] of [['buildings', buildings, /^bldg-([wr]\d+|lot-[\d.]+-[\d.]+)$/], ['parcels', parcels, /^parcel-/], ['roads', roads, /^osm-way-\d+(~\d+)?$/]])
  ok(arr.every((f) => re.test(f.id)), `${layer}: ids use the documented prefix`);

// ---------------------------------------------------------------- buildings
const badB = buildings.filter((f) => !Array.isArray(f.rings) || f.rings[0].length < 6 || !f.rings.flat().every(Number.isFinite) || !finite(f.h, f.base, f.gnd, f.footprintM2, ...f.c) || f.h <= 0 || f.h > 400 || !['measured', 'estimated', 'verified'].includes(f.hProv) || !f.hSource || !f.osm?.id === !f.outline);
ok(!badB.length, `buildings schema valid (${badB.length} bad)${few(badB)}`);
const badT = buildings.filter((f) => f.tiers && (f.tiers.some((t) => !finite(t.z0, t.h) || t.h < t.z0 || (t.h > f.h + 0.05 && !t.by) || (t.rings && t.rings.some((r) => r.length < 6 || !r.every(Number.isFinite)))) || Math.abs(Math.max(...f.tiers.filter((t) => !t.by).map((t) => t.h), ...(f.facade?.roofs ?? []).map((r) => r.top)) - f.h) > 0.11 || f.tiers[0].z0 !== 0));
ok(!badT.length, `building steps start at the ground and top out at the building height (${badT.length} bad)${few(badT)}`);
const floating = buildings.filter((f) => f.tiers?.some((t) => t.rings && !pts(t.rings[0]).some(([x, y]) => inRing(pts(f.rings[0]), x, y) || edgeDist(pts(f.rings[0]), x, y) < 3)));
ok(!floating.length, `every step sits on its own footprint (${floating.length} do not)${few(floating)}`);
const far = buildings.filter((f) => !f.rings[0].some((_, i) => i % 2 === 0 && inArea(f.rings[0][i], f.rings[0][i + 1], 1)));
ok(!far.length, `every building touches the area (${far.length} do not)${few(far)}`);
const measured = share(buildings, (f) => f.hProv === 'measured');
ok(measured >= EXPECT.measuredShareMin, `buildings with a lidar height: ${(measured * 100).toFixed(1)}% ≥ ${EXPECT.measuredShareMin * 100}%`);
ok(buildings.every((f) => f.hProv !== 'measured' || (/USGS lidar|OpenStreetMap height tag/.test(f.hSource) && (!/lidar/.test(f.hSource) || f.survey?.points >= 20))), 'every "measured" height cites its survey and at least 20 roof returns');
ok(buildings.every((f) => f.hProv !== 'estimated' || (/×|Default|lidar missed|half built/.test(f.hSource) && f.review)), 'every "estimated" height documents its rule and is flagged for review');
ok(buildings.every((f) => !f.use || f.useSource) && buildings.every((f) => !f.address || f.addressSource) && buildings.every((f) => !f.yearBuilt || f.yearSource), 'use, address and year each name their source');
{ const own = buildings.filter((f) => f.outline);
  ok(own.every((f) => f.outline.src === 'estimated' && f.outline.why && f.outline.source && f.parcel === f.id.replace('bldg-lot-', 'parcel-') && f.hProv === 'measured'), `buildings drawn from a tax lot say so and have a lidar roof (${own.length})`); }
for (const r of AREA.review) ok(buildings.some((f) => f.osm.id === r.osm && f.review === r.why), `review note shown: ${r.osm}`);
for (const g of AREA.lidarUnfinished ?? []) ok(buildings.some((f) => f.osm.id === g.osm && Math.abs(f.h - f.osm.height) < .1 && Math.max(...f.tiers.map((q) => q.h)) === f.h && f.hProv === 'estimated' && f.survey.p99 < f.h), `tower half built in the lidar is drawn at its mapped height: ${g.osm}`);
{
  const L = JSON.parse(fs.readFileSync('config/local_features.json', 'utf8')).landmarks ?? [], drawn = read('places.json').landmarks ?? {};
  ok(L.every((q) => q.source && /^\d{4}-\d\d-\d\d$/.test(q.date) && q.why && drawn[q.id]), `landmarks from photographs have a source, a date and a reason: ${L.length}`);
  const k = drawn.katyn, p = read('places.json').pois.find((q) => q.id === k?.id);
  if (k) ok(p?.drawnFrom && Math.hypot(p.x - k.x, p.y - k.y) < 2 && k.top > k.base && k.top < 11 && pts(k.wall).every(([x, y]) => Math.hypot(x - k.x, y - k.y) < 12), `the Katyn Memorial stands at its mapped place (${k.top} m tall)`);
  const s = drawn['path-front'], b = buildings.find((q) => q.id === s?.id);
  if (s) ok(s.sign.z[0] > s.canopy.edge && s.sign.z[1] < s.glass.low && b && pts(s.line).every(([x, y]) => edgeDist(pts(b.rings[0]), x, y) < .5) && s.glass.high <= b.h && [...s.doors, ...s.windows].every(([u, v]) => v > u), 'the PATH front lies along the wall of its building');
  const closed = JSON.parse(fs.readFileSync('public/data/roads.json', 'utf8')).features.filter((r) => ['osm-way-328834448', 'osm-way-333171739', 'osm-way-539095156'].includes(r.id.split('~')[0]));
  ok(closed.length && closed.every((r) => r.kind === 'pedestrian'), `streets closed to cars on the map carry none: ${closed.length} pieces of Exchange Place`);
}
{
  const raw = JSON.parse(fs.readFileSync('config/local_features.json', 'utf8')).promenade, p = read('places.json').promenade;
  if (raw) {
    const near = (x, y, list, r) => list.some((q) => Math.hypot(q.x - x, q.y - y) < r), pier = pts(p.pier.ring), rail = read('fences.json').fences.flatMap((f) => f.pieces), said = (q) => q.source && q.why;
    ok(/^\d{4}-\d\d-\d\d$/.test(raw.date) && [raw.posts, raw.seatWalls, raw.paving, raw.planter, raw.benches, ...raw.walkways, raw.memorial, raw.pier, raw.umbrellas, raw.twinLamps, ...raw.pavilions, raw.furniture, raw.playground, raw.hand].every(said), 'everything on the waterfront has a source, a date and a reason');
    ok(p.posts.length === raw.posts.at.length && p.posts.every((q) => rail.some((c) => pts(c).some(([ax, ay], i, l) => { if (!i) return false; const [bx, by] = l[i - 1], t = Math.max(0, Math.min(1, ((q.x - ax) * (bx - ax) + (q.y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2))); return Math.hypot(ax + (bx - ax) * t - q.x, ay + (by - ay) * t - q.y) < 1; }))), `concrete posts stand in the railing: ${p.posts.length}`);
    ok([...p.umbrellas, ...p.twinLamps, ...p.benches].every((q) => inRing(pier, q.x, q.y)) && pts(p.tables).every(([x, y]) => inRing(pier, x, y)) && p.umbrellas.every((q) => q.top > q.rim && q.rim > 2.2 && !near(q.x, q.y, p.twinLamps, 1)), `umbrellas, lamps and tables stand on the pier: ${p.umbrellas.length}, ${p.twinLamps.length}, ${p.tables.length / 2}`);
    ok(p.walkways.every((w) => { const r = pts(w.roof), c = pts(w.columns); return c.every(([x, y]) => inRing(r, x, y) && buildings.every((f) => !(f.tiers ?? []).some((t) => t.rings?.length && inRing(pts(t.rings[0]), x, y)))); }), 'columns of the covered walkways are under their roofs and outside the walls');
    {
      const v = p.paving, [ax, ay, bx, by] = v.axis, l = Math.hypot(bx - ax, by - ay), of = (x, y) => [((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l, ((y - ay) * (bx - ax) - (x - ax) * (by - ay)) / l], edge = pts(v.ring), all = [...v.bands, ...v.panels.map((q) => q.box)];
      const corners = (q) => q.ring ? pts(q.ring) : [[q.box[0], q.box[2]], [q.box[1], q.box[2]], [q.box[1], q.box[3]], [q.box[0], q.box[3]]], over = (a, b) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > .02 && Math.min(a[3], b[3]) - Math.max(a[2], b[2]) > .02;
      ok(v.panels.every((q) => corners(q).every(([x, y]) => inRing(edge, x, y))) && all.every((a, i) => a[1] > a[0] && a[3] > a[2] && all.every((b, j) => j <= i || !over(a, b))), `brick panels and stone bands lie on the boardwalk and beside one another: ${v.panels.length} and ${v.bands.length}`);
      ok(p.posts.filter((q) => { const [u] = of(q.x, q.y); return u < 130 && !v.bands.some((b) => Math.abs((b[0] + b[1]) / 2 - u) < .6); }).length === 0, 'a stone band stands at every post in the railing');
      ok(p.seatWalls.length === raw.seatWalls.lines.length && p.seatWalls.filter((w) => w.wide).length === raw.seatWalls.wide.length && !buildings.some((f) => pts(p.planter.ring).some(([x, y]) => inRing(pts(f.rings[0]), x, y))), 'the raised beds have their walls and stand clear of buildings');
    }
    ok(p.pavilions.every((q) => buildings.some((f) => f.id === q.building && f.drawn === 'promenade') && q.top > q.eave), 'both pavilion roofs belong to mapped buildings');
    const m = read('places.json').pois.find((q) => q.id === `osm-${raw.memorial.osm.replace('/', '-')}`);
    ok(m?.drawnFrom && Math.hypot(m.x - p.memorial.stone.x, m.y - p.memorial.stone.y) < 9 && !/names? of the/i.test(JSON.stringify(p.memorial)), 'the 9/11 memorial stands at its mapped place and shows no names');
    ok(!trees.features.some((t) => inRing(pts(p.playground.ring), t.x, t.y)) && inRing(pts(p.playground.ring), ...p.playground.tower) && p.playground.slide.every(([x, y]) => inRing(pts(p.playground.ring), x, y)), 'the playground has its tower and slide inside, and no trees');
    ok(objects.filter((o) => o.wave).length === raw.benches.wave.length, `wave benches are mapped benches: ${raw.benches.wave.length}`);
  }
}
for (const d of JSON.parse(fs.readFileSync('config/local_features.json', 'utf8')).roofDecks ?? []) {
  const f = buildings.find((q) => q.id === d.building), w = f?.tiers?.find((t) => t.by);
  ok(f?.deck?.source && f.deck.why && w && w.z0 === f.h && Math.abs(w.h - f.h - d.wall) < .02 && pts(f.deck.ring).every(([x, y]) => inRing(pts(f.rings[0]), x, y) && edgeDist(pts(f.rings[0]), x, y) > .2), `roof floor and wall from a resident lie inside the edge of the roof: ${d.building}`);
  const rooms = f?.tiers?.filter((t) => t.by).slice(1) ?? [], on = (x, y, r) => inRing(r, x, y) || edgeDist(r, x, y) < .05;
  ok(rooms.length === (d.rooms ?? []).length && rooms.every((t) => pts(t.rings[0]).every(([x, y]) => on(x, y, pts(f.deck.ring)))) && f.deck.doors.every((q) => pts(q.line).every(([x, y]) => rooms.some((t) => edgeDist(pts(t.rings[0]), x, y) < .05))), `rooms on the roof stand inside its wall, with their doors in their walls: ${d.building}`);
  const g = f?.deck?.furniture;
  if (g) {
    const [ox, oy, px, py] = g.corner, l = Math.hypot(px - ox, py - oy), ex = (px - ox) / l, ey = (py - oy) / l, at = ([u, v]) => [ox + ex * u + ey * v, oy + ey * u - ex * v];
    const spots = [g.pit, g.umbrella.pole, ...g.plants, ...g.couch.flatMap(([a, b, c, e]) => [[a, b], [c, b], [c, e], [a, e]])].map(at);
    ok(spots.every(([x, y]) => inRing(pts(f.deck.ring), x, y) && !rooms.some((t) => inRing(pts(t.rings[0]), x, y))), `furniture on the roof stands on its open floor: ${spots.length} spots`);
  }
}
for (const g of AREA.lidarSteps ?? []) {
  const f = buildings.find((q) => q.osm.id === g.osm), area = (r) => Math.abs(pts(r).reduce((s, [x, y], i, l) => { const [u, v] = l[(i + 1) % l.length]; return s + x * v - u * y; }, 0) / 2);
  ok(f && g.towers.every((t) => f.tiers.some((q) => q.h === t.h && area(q.rings[0]) > 500)) && (!g.eave || f.tiers.some((q) => q.z0 === 0 && q.h === g.eave)) && g.steps.every((s) => f.tiers.some((q) => q.h === s.h)), `steps read from the lidar by hand are drawn: ${g.replaces}`);
}
for (const q of JSON.parse(fs.readFileSync('config/local_features.json', 'utf8')).fronts ?? []) {
  const f = buildings.find((o) => o.id === q.building), walls = [f?.rings[0], ...(f?.tiers ?? []).flatMap((t) => (t.rings ? [t.rings[0]] : []))].filter(Boolean).map(pts); // the mapped outline, and where the lidar has the walls
  const off = (x, y) => Math.min(...walls.map((r) => (inRing(r, x, y) ? 0 : edgeDist(r, x, y))));
  ok(q.source && /^\d{4}-\d\d-\d\d$/.test(q.date) && f?.facade.zones?.length === q.zones.length && f.facade.zones.every((z) => z.z[0] < z.z[1] && z.z[1] <= f.h + .5 && /^#[0-9a-f]{6}$/.test(z.colour) && z.ring.some(([x, y]) => inRing(pts(f.rings[0]), x, y) || edgeDist(pts(f.rings[0]), x, y) < 12)) && (f.facade.roofs ?? []).every((r) => r.top > r.eave && r.top <= f.h + .05 && r.ring.every(([x, y]) => off(x, y) < (r.shape === 'arch' ? .6 : r.shape === 'ridge' ? 1 : .2))), `front described from a photograph has a source, a date and sound zones: ${q.name}`);
  const { relief = [], letters = [], unsigned = [], shops = [] } = f?.facade ?? {}, near = ([x, y]) => [f.rings[0], ...(f.tiers ?? []).flatMap((t) => (t.rings ? [t.rings[0]] : []))].some((r) => edgeDist(pts(r), x, y) < 1.2);
  ok(relief.length === (q.relief ?? []).length && relief.every((r) => (r.loose || r.line.every(near)) && r.parts.every((p) => p.z[0] <= p.z[1] && p.z[1] <= f.h + .05 && p.out > 0 && p.out < (p.pickets ? 4 : 1.5) && /^#[0-9a-f]{6}$/.test(p.colour) && (p.at ?? []).every((u) => u > 0 && u < Math.hypot(r.line[1][0] - r.line[0][0], r.line[1][1] - r.line[0][1])))), `stonework from a photograph is on the walls: ${q.name}`);
  const { yard, porches = [], steps = [], escapes = [] } = f?.facade ?? {}, long = ({ line: [[ax, ay], [bx, by]] }) => Math.hypot(bx - ax, by - ay);
  ok(steps.length === (q.steps ?? []).length && steps.every((s) => s.line.every(([x, y]) => edgeDist(pts(f.rings[0]), x, y) < 3) && s.at > 0 && s.at < long(s) && s.z > .2 && s.z < 3.2 && s.run > 0 && s.run < 5) && escapes.length === (q.escapes ?? []).length && escapes.every((e) => e.from >= 0 && e.to <= long(e) && e.z.every((z) => z > 2 && z < f.h)), `steps and fire escapes from a photograph are on the walls: ${q.name}`);
  ok(porches.length === (q.porches ?? []).length && porches.every((p) => p.line.every(([x, y]) => walls.some((r) => edgeDist(r, x, y) < p.deep + .5)) && p.deep > 0 && p.deep < 3 && p.z.every((z) => z > 0 && z < f.h)), `balconies from a photograph are on the walls: ${q.name}`);
  const e = f?.facade.entry;
  ok(!q.entry === !e, `a described way in is drawn: ${q.name}`);
  if (e) {
    const [[ax, ay], [bx, by]] = e.line, l = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / l, dy = (by - ay) / l, at = (p, o) => [ax + dx * p + dy * o, ay + dy * p - dx * o], r = e.ramp, end = e.deep + e.run;
    ok(e.line.every(([x, y]) => walls.some((w) => edgeDist(w, x, y) < 1)) && [at(e.steps[0], end), at(e.steps[1], end), at(r.end, r.wide[0] + r.wide[1]), at(r.back, r.wide[0] + r.wide[1])].every(([x, y]) => !walls.some((w) => inRing(w, x, y)))
      && e.foot < e.floor && e.floor + 2 < e.roof[0] && e.roof[0] < e.roof[1] && e.steps[0] >= e.porch[0] && e.steps[1] <= e.porch[1] && r.foot < r.turn && r.turn < r.top && r.top <= e.floor && (r.top - r.turn) / Math.abs(r.to - r.from) < .13 && q.name.includes(`, ${e.number} `), `the way in stands at the wall, with a porch over the door, steps and a ramp you could use: ${q.name}`);
  }
  if (yard) {
    const [[ax, ay], [bx, by]] = yard.axis, l = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / l, dy = (by - ay) / l, at = ([u, v]) => [ax + dx * u - dy * v, ay + dy * u + dx * v];
    const open = (p) => !inRing(pts(f.rings[0]), ...p), on = ([u, v]) => yard.terraces.some(([a, b, c, d]) => u >= a && u <= c && v >= b && v <= d), [tu, tv, tr] = yard.tub ?? [];
    const { stairs: s, gate: k } = yard;
    ok(yard.entrances.length && yard.entrances.every(([u, v, foot]) => foot < s.rise && [[s.from, s.front], [s.to, s.front], [0, s.front]].every(([a, b]) => open(at([a + u, b + v])) && !on([a + u, b + v])) && on([u, s.back + v + 1.5]) && open(at([u, s.back + v + 1.5])) && k.from > s.landing[0] && k.to < s.landing[1]), `${f.id}: every way into a courtyard has steps from the sidewalk and a gate: ${yard.entrances.length}`);
    ok((!yard.pool || yard.pool.every((p) => on(p) && open(at(p))) && [[tu - tr, tv], [tu + tr, tv]].every((p) => on(p) && open(at(p)))) && yard.evergreens.every((p) => open(at(p))) && yard.loungers.every((p) => on(p) && open(at(p)) && !inRing(yard.pool, p[0], p[1])), `the pool and what stands round it are in the open courtyard: ${q.name}`);
  }
  ok(letters.every((l) => (!l.poi || shops.some((s) => s.poi === l.poi && near([s.x, s.y]))) && l.line.every(near)) && unsigned.every((id) => shops.some((s) => s.poi === id)), `wall letters belong to shops in the building: ${q.name}`);
}
for (const g of AREA.lidarGaps) ok(buildings.some((f) => f.osm.id === g.osm && f.h === g.height && f.hProv === 'estimated'), `tower missed by lidar is drawn as estimated: ${g.osm}`);
ok(buildings.every((f) => f.gnd >= meta.terrain.min && f.gnd <= meta.terrain.max + 2), 'building ground levels lie within the terrain range');

// ---------------------------------------------------------------- published heights
{
  const P = AREA.publishedHeights;
  for (const q of P.buildings) {
    const f = buildings.find((v) => v.osm.id === q.osm);
    if (!ok(f, `published height: ${q.name} is drawn`)) continue;
    let h = f.h;
    if (q.at) {
      // two towers on one outline: take the highest step at the tower's own position
      const [x, y] = project(...q.at);
      h = Math.max(...f.tiers.filter((t) => t.rings && (inRing(pts(t.rings[0]), x, y) || edgeDist(pts(t.rings[0]), x, y) < 10)).map((t) => t.h));
    }
    const err = (h - q.height) / q.height;
    table.push([q.name + (q.approximate ? ' *' : ''), h.toFixed(1), q.height.toFixed(1), `${err > 0 ? '+' : ''}${(err * 100).toFixed(1)}%`, q.outlier ?? '']);
    if (q.outlier) ok(Math.abs(err) > P.tolerance, `published height: ${q.name} still needs its outlier note (${(err * 100).toFixed(1)}%)`);
    else ok(Math.abs(err) <= P.tolerance, `published height: ${q.name} ${h.toFixed(1)} m against ${q.height} m (${(err * 100).toFixed(1)}%)`);
  }
  ok(P.buildings.length >= 5 && P.buildings.some((q) => q.name === '30 Hudson Street'), 'published heights cover at least five buildings, including 30 Hudson Street');
  const close = P.buildings.length - P.buildings.filter((q) => q.outlier).length;
  ok(close / P.buildings.length >= 0.8, `${close} of ${P.buildings.length} published heights are within ${P.tolerance * 100}%`);
}

// ---------------------------------------------------------------- coarse first paint
const blocks = read('buildings_coarse.json');
ok(blocks.data.length === buildings.length * 8 && blocks.data.every(Number.isFinite) &&
  buildings.every((f, i) => {
    const k = i * 8;
    return blocks.types[blocks.data[k + 7]] === f.type && blocks.data[k + 2] > 0 && blocks.data[k + 3] > 0 && blocks.data[k + 5] === Math.round(f.base * 10) / 10 && blocks.data[k + 6] === Math.round(f.h * 10) / 10;
  }), 'coarse boxes cover every building in source order with matching type, base and height');
const sketch = read('roads_coarse.json');
ok(sketch.length > 0 && sketch.length <= roads.length && sketch.every((l) => l.length >= 5 && l.length % 2 === 1 && l[0] > 0 && l.every((v) => Number.isInteger(v * 2))), 'coarse road widths and polylines use half-metre units');

// ---------------------------------------------------------------- parcels & privacy
const badP = parcels.filter((p) => !p.rings?.[0]?.[0] || p.rings[0][0].length < 6 || !p.block || !p.lot || !p.parcelId);
ok(!badP.length, `parcels schema valid (${badP.length} bad)${few(badP)}`);
const PERSONAL = /owner|mail|st_address|city_state|zip|phone|email|deed|sale|price|assess|value|tax_bill/i;
const keysOf = (arr) => new Set(arr.flatMap(Object.keys));
ok(![...keysOf(parcels), ...keysOf(buildings)].some((k) => PERSONAL.test(k)), 'no owner, mailing-address, sale or value fields in parcels or buildings');
const rawParcels = path.join(ROOT, 'data', 'raw', 'parcels.geojson');
if (fs.existsSync(rawParcels)) ok(![...keysOf(JSON.parse(fs.readFileSync(rawParcels, 'utf8')).features.map((f) => f.properties))].some((k) => PERSONAL.test(k)), 'the raw parcel download contains no personal fields either');
ok(!/['"`](OWNER_NAME|ST_ADDRESS|CITY_STATE|ZIP_CODE)['"`]/.test(text('scripts/fetch_all.mjs')), 'the parcel request does not name personal fields');
ok(share(parcels, (p) => p.rings.some((poly) => poly[0].some((_, i) => i % 2 === 0 && inArea(poly[0][i], poly[0][i + 1], 5)))) >= 0.99, 'parcels lie in the area');
ok(share(buildings, (f) => f.parcel) > 0.85 && buildings.every((f) => !f.parcel || ids.get(f.parcel) === 'parcels'), `buildings joined to a tax lot: ${(share(buildings, (f) => f.parcel) * 100).toFixed(0)}%`);

// ---------------------------------------------------------------- roads & land cover
const badR = roads.filter((r) => !r.c || r.c.length < 4 || !finite(r.w) || r.w <= 0 || r.w > 40);
ok(!badR.length, `roads schema valid (${badR.length} bad)${few(badR)}`);
const parkTags = roads.filter((r) => r.parkL || r.parkR);
ok(parkTags.length > 0 && parkTags.every((r) => r.kind === 'road' && [r.parkL, r.parkR].every((v) => v === undefined || v === 'lane' || v === 'no')), `parking tags are read from OpenStreetMap (${parkTags.length} streets)`);
ok(roads.every((r) => pts(r.c).every(([x, y]) => inArea(x, y, AREA.contextMargin + 1))), 'roads are clipped to the area and its margin');
for (const name of EXPECT.streets) ok(roads.some((r) => r.name === name), `street present: ${name}`);
for (const name of EXPECT.water) ok(lc.features.some((f) => f.kind === 'water' && f.name === name), `water present: ${name}`);
const water = lc.features.filter((f) => f.kind === 'water');
const wet = (x, y) => water.some((f) => { const polys = Array.isArray(f.rings[0][0]) ? f.rings : [f.rings]; return polys.some(([o, ...holes]) => inRing(pts(o), x, y) && !holes.some((r) => inRing(pts(r), x, y))); });
const pierAt = (x, y) => lc.features.some((f) => f.kind === 'pier' && (Array.isArray(f.rings[0][0]) ? f.rings : [f.rings]).some(([o]) => inRing(pts(o), x, y)));
const swim = buildings.filter((f) => wet(...f.c) && !pierAt(...f.c));
ok(swim.length <= 8, `buildings centred over open water: ${swim.length}${few(swim)}`);
const withLane = roads.filter((r) => r.kind === 'road' && r.bikeKind);
ok(withLane.every((r) => r.bikeL || r.bikeR), `every street with a bike facility has a side (${withLane.length})`);
const outside = roads.filter((r) => bikeLanes(r).some((l) => Math.abs(l.centre) + l.half > r.w / 2 + 0.01));
ok(!outside.length, `every bike lane lies inside its street (${outside.length} outside)`);
const rawHw = path.join(ROOT, 'data', 'raw', 'osm_highways.json');
if (fs.existsSync(rawHw)) {
  // one-sided tags must survive the reversal of oneway=-1 streets
  const tags = new Map(JSON.parse(fs.readFileSync(rawHw, 'utf8')).elements.map((e) => [`osm-way-${e.id}`, e.tags || {}]));
  const real = (v) => !!v && /lane|track/.test(v) && !/^(no|separate)$/.test(v);
  let checked = 0, wrong = 0;
  for (const r of roads) {
    const t = tags.get(r.id.replace(/~\d+$/, ''));
    if (!t || r.kind !== 'road' || real(t['cycleway:left']) === real(t['cycleway:right'])) continue;
    checked++;
    if (real(t['cycleway:left']) !== (t.oneway === '-1') ? !r.bikeL : !r.bikeR) wrong++;
  }
  ok(!wrong, `one-sided cycleway tags land on the correct side (${checked} checked, ${wrong} wrong)`);
} else ok(false, 'raw OpenStreetMap cache absent: cycleway sides not checked', true);

// ---------------------------------------------------------------- terrain
const t = meta.terrain, tbuf = fs.readFileSync(path.join(D, 'terrain.bin'));
ok(tbuf.length === t.w * t.h * 2 && t.cell === AREA.terrainCell, `terrain.bin size matches ${t.w}×${t.h} grid at ${t.cell} m`);
ok(t.min > -10 && t.max < 30 && t.max - t.min > 5, `terrain range ${t.min} to ${t.max} m is plausible for a tidal waterfront`);
const ground = (x, y) => tbuf.readInt16LE(2 * (Math.round((y - t.y0) / t.cell) * t.w + Math.round((x - t.x0) / t.cell))) / 10;
const off = buildings.filter((f) => f.survey && Math.abs(f.gnd - ground(...f.c)) > 5);
ok(off.length / buildings.length < 0.02, `lidar ground and terrain agree within 5 m (${off.length} buildings differ)${few(off)}`);

// ---------------------------------------------------------------- building fronts
{
  const inventory = JSON.parse(text('config/historic_inventory.json')), survey = readInventory(inventory);
  const F = (f) => f.facade, PROV = ['measured', 'estimated', 'verified'];
  const bad = buildings.filter((f) => !F(f) || !KINDS[F(f).kind] || !WALLS[F(f).wall] || !(F(f).floors >= 1) || !/^#[0-9a-f]{6}$/i.test(F(f).colour) || !['kind', 'wall', 'floors'].every((k) => PROV.includes(F(f)[`${k}Src`]) && F(f)[`${k}Why`]));
  ok(!bad.length, `every building front names a kind, wall and storeys with a source (${bad.length} do not)${few(bad)}`);
  const cites = /tax record|OpenStreetMap|survey/;
  const vague = buildings.filter((f) => ['kind', 'wall', 'floors'].some((k) => F(f)[`${k}Src`] === 'measured' && !cites.test(F(f)[`${k}Why`])));
  ok(!vague.length, `every recorded front fact cites its record (${vague.length} do not)${few(vague)}`);
  const lot = new Map(parcels.map((p) => [p.id, p.buildingDesc]));
  const wrong = buildings.filter((f) => /tax record code/.test(F(f).wallWhy) && F(f).wallSrc === 'measured' && readTaxCode(lot.get(f.parcel)).wall !== F(f).wall);
  ok(!wrong.length, `walls taken from the tax record match its code (${wrong.length} do not)${few(wrong)}`);
  const surveyed = buildings.filter((f) => /survey/.test(F(f).kindWhy));
  ok(surveyed.length >= 150 && surveyed.every((f) => survey.has(f.address.toLowerCase())), `fronts described by a historic survey: ${surveyed.length}`);
  const redone = surveyed.filter((f) => f.yearBuilt > Math.max(...Object.values(inventory.sources).map((q) => q.year)));
  ok(!redone.length, `no survey is applied to a later building (${redone.length} are)${few(redone)}`);
  const storey = buildings.filter((f) => !['church', 'shed', 'civic', 'garage', 'shop'].includes(F(f).kind) && (f.h / F(f).floors < 2.5 || f.h / F(f).floors > 7));
  ok(!storey.length, `storeys fit the measured height (${storey.length} do not)${few(storey)}`);
  const poi = new Map(places.pois.map((p) => [p.id, p]));
  const links = JSON.parse(text('config/food_links.json')), linked = Object.entries(links.places), food = places.pois.filter((p) => FOOD.has(p.kind));
  ok(linked.every(([id, l]) => poi.get(id)?.name === l.name), `every restaurant link belongs to a mapped place${few(linked.filter(([id, l]) => poi.get(id)?.name !== l.name).map(([id, l]) => ({ id: `${id} ${l.name}` })))}`);
  const unchecked = food.filter((p) => !links.places[p.id]);
  ok(!unchecked.length, `every place to eat or drink has been looked up (${unchecked.length} have not)${few(unchecked)}`);
  // Review sites and delivery apps are not a restaurant's own page. A Toast page is run by the restaurant, and is used only where it has no site.
  const LISTING = /(^|\.)(yelp|tripadvisor|google|doordash|ubereats|grubhub|seamless|postmates|opentable|resy|allmenus|menupages|menupix|slicelife|foursquare|facebook|instagram|toasttab|singleplatform)\.\w+$/;
  const urls = linked.flatMap(([, l]) => [l.website, l.how === 'toast' && /^www\.toasttab\.com$/.test(new URL(l.menu).hostname) ? null : l.menu].filter(Boolean));
  const poor = urls.filter((u) => { const q = new URL(u); return q.protocol !== 'https:' || (LISTING.test(q.hostname) && q.hostname !== 'drive.google.com'); });
  ok(!poor.length, `restaurant links are secure and lead to the business itself or its own Toast page${few(poor.map((id) => ({ id })))}`);
  ok(linked.every(([, l]) => (l.website ? ['opened', 'search'].includes(l.how) : l.menu ? l.how === 'toast' && !l.closed : !l.how) && (!l.closed || (!l.website && /^https:/.test(l.source)))), 'every link says how it was found, and every closure names its source');
  ok(/^\d{4}-\d\d-\d\d$/.test(links.checked) && meta.linksChecked === links.checked && meta.counts.foodMenus === linked.filter(([, l]) => l.menu).length && linked.every(([id, l]) => places.pois.find((p) => p.id === id)?.menu === l.menu), `menus linked: ${meta.counts.foodMenus} of ${food.length} places to eat and drink`);
  const shops = buildings.flatMap((f) => (F(f).shops ?? []).map((q) => ({ id: f.id, f, q })));
  ok(food.every((p) => !p.closed || (!p.menu && !p.website)) && shops.every(({ q }) => !!q.shut === !!poi.get(q.poi)?.closed), 'closed places have no menu link and no sign');
  const local = JSON.parse(text('config/local_features.json')).places;
  ok(local.every((l) => poi.get(l.id)?.local && l.source && l.buildingWhy && buildings.find((b) => b.id === l.building)?.facade.shops?.some((s) => s.poi === l.id)), `places added from local knowledge have a source and a shopfront: ${local.map((l) => l.name).join(', ')}`);
  const soon = local.filter((l) => l.opens);
  ok(soon.every((l) => /^20\d\d$/.test(l.opens) && +l.opens >= +l.date.slice(0, 4) && l.opensWhy && l.sourceUrl && poi.get(l.id).opens === l.opens && !poi.get(l.id).menu), `places not open yet say so: ${soon.map((l) => `${l.name} ${l.opens}`).join(', ')}`);
  const search_ = search.map((s) => s.join(' ')).join('\n');
  ok([...poi.values()].every((p) => !p.baseline?.name || search_.includes(p.baseline.name)), 'renamed places can still be found by their old name');
  ok(shops.every(({ q }) => poi.get(q.poi)?.name === q.name && poi.get(q.poi).cat === 'business'), 'every shop sign names a mapped business');
  ok(new Set(shops.map(({ q }) => q.poi)).size === shops.length, 'no business has two shopfronts');
  const astray = shops.filter(({ f, q }) => edgeDist(pts(f.rings[0]), q.x, q.y) > 0.3);
  ok(!astray.length, `shopfronts sit on a wall (${astray.length} do not)${few(astray)}`);
  ok(meta.counts.shopsMapped === shops.length && meta.counts.wallsRecorded === buildings.filter((f) => F(f).wallSrc !== 'estimated').length && meta.counts.storeysRecorded === buildings.filter((f) => F(f).floorsSrc !== 'estimated').length, 'front counts match the data');
  ok(share(buildings, (f) => F(f).wallSrc !== 'estimated') > 0.6, `walls on record: ${(share(buildings, (f) => F(f).wallSrc !== 'estimated') * 100).toFixed(0)}%, storeys on record: ${(share(buildings, (f) => F(f).floorsSrc !== 'estimated') * 100).toFixed(0)}%`);
  ok(['rowhouse', 'tenement', 'apartment', 'midrise', 'homes', 'glass', 'office'].every((k) => buildings.some((f) => F(f).kind === k)), 'rowhouses, apartments, towers and offices are all present');
  ok(inventory.rows.every((r) => r.length === 4 && inventory.sources[r[0]] && / Street$/.test(r[1]) && /^[\d\s,/-]+$/.test(r[2]) && Object.keys(r[3]).every((k) => ['type', 'kind', 'wall', 'floors'].includes(k))), 'the historic inventory holds only street numbers and building facts, no owners');
}

// ---------------------------------------------------------------- waterfront
{
  const piers = lc.features.filter((f) => f.kind === 'pier'), all = [...piers, ...lc.docks], shore = JSON.parse(text('data/derived/waterfront.json'));
  ok(all.length >= EXPECT.piersMin, `piers and docks: ${all.length} ≥ ${EXPECT.piersMin}`);
  ok(all.every((f) => finite(f.deck) && f.deck > lc.waterLevel - 0.1 && f.deck < 5 && ['measured', 'estimated'].includes(f.deckSrc)), 'every pier and dock has a plausible deck height and says where it is from');
  const key = (f) => f.id.replace(/^osm-/, '').replace('-', '/').replace(/~\d+$/, '');
  const unlike = all.filter((f) => (f.deckSrc === 'measured') !== (shore.piers[key(f)]?.deck !== undefined) || f.deckSrc === 'measured' && f.deck !== shore.piers[key(f)].deck);
  ok(!unlike.length, `measured decks match the lidar survey (${unlike.length} do not)${few(unlike)}`);
  ok(share(all, (f) => f.deckSrc === 'measured') > 0.9, `decks measured: ${(share(all, (f) => f.deckSrc === 'measured') * 100).toFixed(0)}%`);
  ok(lc.docks.every((f) => ['osm', 'estimated'].includes(f.wSrc) && f.w > 0.5 && f.w < 10), 'dock widths are plausible and labelled');
  const swept = [...transit.stations, ...transit.busStops, ...trees.features, ...objects].filter((f) => wet(f.x, f.y) && !pierAt(f.x, f.y));
  const wading = trees.features.filter((f) => wet(f.x, f.y) && !pierAt(f.x, f.y));
  ok(!wading.length, `no tree stands in the water: ${wading.length}${few(wading)}`);
  ok(swept.length <= EXPECT.afloatMax, `things standing in open water: ${swept.length}${few(swept)}`);
}

// ---------------------------------------------------------------- transit
{
  const { stations, entrances, platforms, rails, busStops, busRoutes, ferries } = transit;
  for (const mode of ['path', 'light_rail', 'ferry']) ok(stations.some((q) => q.mode === mode && q.name && q.operator || mode === 'ferry' && q.mode === mode), `stations of kind ${mode}: ${stations.filter((q) => q.mode === mode).map((q) => q.name).join(', ')}`);
  ok([...stations, ...entrances, ...busStops].every((q) => inArea(q.x, q.y) && finite(q.g)), 'stations, entrances and stops are in the area and have a ground height');
  ok(stations.filter((q) => q.mode === 'path').every((q) => q.underground && q.entrances > 0), 'PATH stations are marked underground and have street entrances');
  ok(rails.some((q) => q.kind === 'subway') && rails.filter((q) => q.kind === 'subway').every((q) => q.tunnel), 'PATH track is all in tunnel here');
  const trackLength = (c) => c.reduce((n, _, i) => (i % 2 || i < 2 ? n : n + Math.hypot(c[i] - c[i - 2], c[i + 1] - c[i - 1])), 0), beds = JSON.parse(text('config/local_features.json')).trackBeds;
  const paved = rails.filter((q) => q.beds);
  ok(beds.every((b) => ['sett', 'slab'].includes(b.bed) && ['verified', 'estimated'].includes(b.bedSrc) && b.why && b.source && b.date), 'paved track says how it is known');
  ok(paved.length >= 2 && paved.every((q) => q.kind === 'light_rail' && q.beds.every(([a, b, bed], i) => ['sett', 'slab', 'street'].includes(bed) && a < b && a >= (q.beds[i - 1]?.[1] ?? 0) && b <= trackLength(q.c) + .1)) && rails.every((q) => q.kind !== 'light_rail' || q.beds || trackLength(q.c) < 60), `paved light rail track: ${paved.map((q) => `${Math.round(q.beds.reduce((n, [a, b]) => n + b - a, 0))} of ${Math.round(trackLength(q.c))} m`).join(', ')}`);
  ok(roads.filter((f) => f.tracks).length >= 3 && roads.every((f) => !f.tracks || f.sett) && roads.every((f) => !f.sett || ['paving_stones', 'sett', 'cobblestone'].includes(f.surface)), `streets shared with light rail are cobbled, and only streets mapped as stone are: ${[...new Set(roads.filter((f) => f.tracks).map((f) => f.name))].join(', ')}`);
  const lost = platforms.filter((p) => { const c = pts(p.c), x = c.reduce((s, q) => s + q[0], 0) / c.length, y = c.reduce((s, q) => s + q[1], 0) / c.length; return !stations.some((q) => q.mode === 'light_rail' && Math.hypot(q.x - x, q.y - y) < 60); });
  ok(platforms.length >= 4 && !lost.length, `Light Rail platforms belong to a station (${platforms.length} platforms, ${lost.length} do not)${few(lost)}`);
  const roofs = buildings.filter((f) => f.open);
  ok(platforms.every((p) => !p.canopy || roofs.some((f) => f.id === p.canopy)) && roofs.every((f) => f.footprintM2 < 200 && f.h < 8), `open roofs are small and low: ${roofs.length}`);
  ok(!objects.some((o) => o.kind === 'shelter' && roofs.some((f) => f.id === o.id.replace(/^osm-(\w)\w+-/, 'bldg-$1'))), 'no shelter is drawn twice');
  ok(busStops.every((q) => q.name && (!q.routes || q.routes.every((n) => busRoutes.some((b) => b.ref === n)))), `bus stops name known routes (${busStops.filter((q) => q.routes).length} of ${busStops.length} have any)`);
  ok(ferries.length > 0 && ferries.every((f) => f.name), `ferry routes: ${ferries.length}`);
}

// ---------------------------------------------------------------- the view across the river, the clock and the boats
if (AREA.backdrop) {
  const sky = read('skyline.json'), F = sky.features, S = sky.shores.map(pts), dry = (x, y) => S.some((r) => inRing(r, x, y));
  ok(F.length > 1000 && F.length === sky.count, `skyline shapes: ${F.length}`);
  ok(F.every((f) => /^(way|relation)\/\d+$/.test(f.id) && f.c.length >= 6 && f.c.every(Number.isFinite) && f.z0 >= 0 && f.z1 > f.z0 && f.z1 < 560), 'skyline shapes are mapped, whole and of plausible height');
  const mid = F.map((f) => { const c = pts(f.c); return [c.reduce((s, q) => s + q[0], 0) / c.length, c.reduce((s, q) => s + q[1], 0) / c.length, f]; }), wet = mid.filter(([x, y]) => !dry(x, y));
  ok(wet.length < F.length * .01, `skyline shapes standing in the river: ${wet.length}`);
  const top = [...mid].sort((a, b) => b[2].z1 - a[2].z1)[0][2];
  ok(top.name === 'One World Trade Center' && Math.abs(top.z1 - 541) < 2, `the tallest is ${top.name}, ${top.z1} m`);
  const own = new Set(read('buildings.json').features.map((b) => b.osm?.id)), north = mid.filter(([, y]) => y > 0 && y < 3500).filter(([x]) => x < 1100), est = F.filter((f) => f.est);
  ok(north.length > 100 && est.length > 0 && est.length < F.length * .1 && !F.some((f) => own.has(f.id)), `Newport and Hoboken: ${north.length} shapes, none also in the model; ${est.length} heights from floor counts`);
  ok(dry(0, 0) && !dry(900, 0) && dry(2500, -300), 'both banks are land and the river between them is not');
  if (AREA.backdrop.statue) {
    const k = sky.statue, w = AREA.backdrop.statue;
    ok(k && dry(k.x, k.y) && k.dir >= 0 && k.dir < 360 && F.some((f) => f.id === w.pedestal && f.z1 === k.base), 'the Statue of Liberty stands on her mapped pedestal');
    ok(Math.abs(k.base + k.torch - w.groundToTorch) < 1, `the torch is ${(k.base + k.torch).toFixed(1)} m above the ground, published ${w.groundToTorch} m`);
  }
  ok(fs.statSync(path.join(D, 'skyline.json')).size < 6e5, 'the skyline stays a small download');
}
if (AREA.clock) {
  const k = places.clock, p = places.pois.find((q) => q.id === k?.id);
  ok(p && Math.hypot(p.x - k.x, p.y - k.y) < 3 && k.width > k.dial && k.width < k.dial * 1.2 && k.minuteHand > k.hourHand, `the clock measured in the lidar stands at its mapped place and fits its published dial (${k?.width} m wide, dial ${k?.dial} m)`);
}
ok((AREA.ferriesRunning ?? []).every((id) => transit.ferries.some((f) => f.id === `osm-${id.replace('/', '-')}` && f.run?.length >= 4)), `ferries that run have their whole route: ${transit.ferries.filter((f) => f.run).length}`);
{
  const boats = ['transit', 'landcover'].map((id) => catalog.layers.find((l) => l.id === id));
  ok(/Boats at the docks .* are illustrative/.test(boats[0].notes), 'the boats and ferries are labelled illustrative');
}

// ---------------------------------------------------------------- trees, furniture and imagery
{
  const T = trees.features, city = T.filter((t) => t.src === 'city');
  ok(city.length >= EXPECT.treesMin, `city trees: ${city.length} ≥ ${EXPECT.treesMin}`);
  const FIELDS = ['id', 'x', 'y', 'g', 'dbh', 'common', 'sci', 'genus', 'condition', 'site', 'wires', 'address', 'surveyed', 'moved', 'src', 'leafType', 'verified', 'corrections', 'baseline', 'note'];
  const extra = [...new Set(T.flatMap((t) => Object.keys(t)))].filter((k) => !FIELDS.includes(k));
  ok(!extra.length, `trees carry only tree facts, no surveyor names or comments${few(extra)}`);
  const cache = path.join(ROOT, 'data', 'raw', 'city_trees.json');
  if (fs.existsSync(cache)) ok(!/"(last_chang|uniqueid|notes)"/.test(fs.readFileSync(cache, 'utf8')), 'surveyor fields were not downloaded with the trees');
  ok(!T.some((t) => /stump|vacant/i.test(t.common ?? '')), 'no stump is drawn as a tree');
  ok(T.every((t) => inArea(t.x, t.y, 2) && finite(t.g) && (t.dbh === undefined || t.dbh > 0 && t.dbh < 80)), 'trees are in the area with plausible trunks');
  const indoors = T.filter((t) => buildings.some((f) => !f.open && Math.abs(f.c[0] - t.x) < 120 && Math.abs(f.c[1] - t.y) < 120 && inRing(pts(f.rings[0]), t.x, t.y) && !f.rings.slice(1).some((r) => inRing(pts(r), t.x, t.y))));
  ok(indoors.length < T.length * 0.03, `trees inside a building outline: ${indoors.length}${few(indoors)}`);
  ok(objects.every((o) => o.provenance === 'measured' && /^osm-/.test(o.id) || /^local-hydrant-/.test(o.id)), 'all street furniture is mapped, none invented, but for the hydrants a resident recorded');
  ok(C.trees === T.length && C.objects === objects.length && C.stops === transit.stations.length + transit.busStops.length && C.groundImagery === 1, 'tree, furniture and stop counts match the data');
  for (const [f, px, mb] of [['ground_ortho.jpg', 4096, 5], ['ground_ortho_2k.jpg', 2048, 1.5]]) {
    const j = fs.readFileSync(path.join(D, f));
    let i = 2; while (j[i] === 0xff && ![0xc0, 0xc2].includes(j[i + 1])) i += 2 + j.readUInt16BE(i + 2);
    ok(j.readUInt16BE(i + 5) === px && j.readUInt16BE(i + 7) === px && j.length < mb * 1e6, `${f} is ${px} px square and ${(j.length / 1e6).toFixed(1)} MB`);
  }
  const treeEntry = catalog.layers.find((l) => l.id === 'trees'), photo = catalog.layers.find((l) => l.id === 'imagery');
  ok(/general terms/.test(treeEntry?.license) && /Office of Sustainability/.test(treeEntry?.source) && ['README.md', 'DATA_SOURCES.md', 'LICENSE'].every((f) => text(f).includes('data.jerseycitynj.gov/terms')), 'the tree inventory is credited and its terms are linked');
  ok(/NJOGIS|Office of GIS/.test(photo?.license + photo?.source) && /^Altered/.test(photo?.notes), 'the aerial imagery is credited and marked as altered');
}

// ---------------------------------------------------------------- search & tour
ok(search.every((s) => s[0] && finite(s[2], s[3])), 'search entries have a label and coordinates');
for (const q of EXPECT.streets) ok(search.some((s) => s[0].startsWith(q)), `search finds "${q}"`);
const records = new Set([...buildings, ...parcels, ...roads, ...lc.features, ...places.pois, ...places.neighborhoods, ...transit.stations].map((f) => f.id));
const loose = search.filter((s) => !records.has(s[4]));
ok(!loose.length, `every search entry opens a record (${loose.length} do not)${loose.length ? `: ${loose.slice(0, 3).map((s) => s[0]).join(', ')}` : ''}`);
for (const q of EXPECT.water) ok(search.some((s) => s[0] === q), `search finds "${q}"`);
for (const q of EXPECT.stations) ok(search.some((s) => s[0] === q && s[1] === 'transit'), `search finds "${q}"`);
ok(search.some((s) => /^30 Hudson St/i.test(s[0])), 'search finds the address 30 Hudson Street');
for (const s of tour) ok(inArea(s.x, s.y) && s.anchoredTo && !/fallback/.test(s.anchoredTo) && !/[{}]/.test(s.blurb), `tour stop anchored to data: ${s.title} → ${s.anchoredTo}`);

// ---------------------------------------------------------------- the history walk
const history = read('history.json'), told = JSON.parse(text('config/history_tour.json'));
{
  const inRing = (r, x, y) => { let k = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) k = !k; return k; };
  const pointInPoly = (x, y, rings) => inRing(rings[0], x, y) && !rings.slice(1).some((h) => inRing(h, x, y));
  const wet = (x, y) => lc.features.some((f) => f.kind === 'water' && pointInPoly(x, y, f.rings)) && !lc.features.some((f) => f.kind === 'pier' && pointInPoly(x, y, f.rings));
  for (const s of history.stops) {
    ok(inArea(s.x, s.y) && !wet(s.x, s.y) && !buildings.some((q) => pointInPoly(s.x, s.y, q.rings)), `history stop stands on open ground: ${s.title}`);
    ok(s.text.length && s.text.every((t) => t && !/[{}]|undefined|NaN/.test(t)) && s.sources.length >= 2 && s.sources.every((q) => q.name && /^https:\/\//.test(q.url)), `history stop has its story and at least two sources: ${s.title}`);
  }
  const shown = history.stops.flatMap((s) => s.pictures), files = fs.readdirSync(D).filter((f) => /^history_/.test(f));
  ok(shown.every((p) => p.caption && p.credit && /^https:\/\//.test(p.page) && /^(No known restrictions|Public domain)/.test(p.rights) && files.includes(p.file)), `every history picture is credited and free to use (${shown.length})`);
  ok(files.every((f) => shown.some((p) => p.file === f)) && Object.keys(told.pictures).length === shown.length, 'no unused history pictures');
  const years = parcels.map((p) => p.yearBuilt).filter(Boolean), old = history.stops.find((s) => s.year);
  ok(old && old.year === Math.min(...years), `the house called the oldest has the earliest year in the tax records (${old?.year})`);
  const m = history.monument, [mx, my] = project(told.monument.recorded[1], told.monument.recorded[0]);
  ok(Math.hypot(m.x - mx, m.y - my) < 6 && m.height > 6 && m.height < 12 && m.widths.every((w, i) => !i || w[1] <= m.widths[i - 1][1]), `the battle monument measured in the lidar is near its recorded place and tapers (${m.height} m)`);
}

// ---------------------------------------------------------------- catalog
{
  const { fences } = read('fences.json'), wetHere = (x, y) => wet(x, y) && !pierAt(x, y);
  ok(fences.every((f) => f.source && /^\d{4}-\d\d-\d\d$/.test(f.date) && f.heightSrc && f.height > 0.5 && f.height < 3), 'every fence says who described it, when, and how its height is known');
  const ends = fences.flatMap((f) => f.pieces.flatMap((c) => c.flatMap((v, i) => (i % 2 ? [] : [[v, c[i + 1]]]))));
  ok(fences.reduce((s, f) => s + f.metres, 0) > 4000, 'the railing follows the whole waterfront');
  ok(ends.length > 10 && !ends.some(([x, y]) => wetHere(x, y)), `fences stand on land: ${ends.filter(([x, y]) => wetHere(x, y)).length} of ${ends.length} points in the water`);
}
{
  const { people, robots, pigs, venues } = read('street_life.json'), said = (f) => f.source && /^\d{4}-\d\d-\d\d$/.test(f.date);
  ok(said(people) && venues.every((v) => said(v) && v.about && v.illustrative), 'street life says who described it, when, and what is illustrative');
  ok(said(robots) && robots.illustrative && robots.count > 0 && robots.count <= 40, `${robots.name}: says who described them, when, and what is illustrative`);
  ok(said(pigs) && pigs.illustrative && pigs.each.length === 2 && pigs.each.map((p) => p.owner).sort().join() === 'man,woman' && pigs.hours[0] < pigs.hours[1], `${pigs.name}: two, and what is known about them is told from what is made up`);
  ok(people.share === 0.9 && people.elsewhere >= 0 && people.elsewhere <= 1 && people.elsewhereSrc === 'illustrative', `${people.share * 100}% of parties in ${people.area} have a dog, a stroller or a child`);
  const ring = people.ring.flatMap((v, i) => (i % 2 ? [] : [[v, people.ring[i + 1]]])), walks = roads.filter((r) => r.kind === 'sidewalk');
  ok(walks.filter((r) => pointInPolygon([r.c[0], r.c[1]], [ring])).length > 20, `${people.area} has sidewalks to walk on`);
  for (const v of venues) {
    const b = buildings.find((o) => o.id === v.building), out = b?.rings[0].flatMap((q, i, r) => (i % 2 ? [] : [[q, r[i + 1]]])), { x, y, nx, ny } = v.front;
    if (!ok(!!b && places.pois.some((p) => p.id === v.poi), `${v.name}: its building and business are mapped`)) continue;
    ok(pointInPolygon([x - nx * v.room.depth, y - ny * v.room.depth], [out]) && !pointInPolygon([x + nx, y + ny], [out]) && v.door.height + 0.6 < b.h, `${v.name}: the room fits inside the measured building`);
    const reach = Math.min(...v.apron.out);
    ok(v.tables.every((t) => t.out > 0.8 && t.out + 0.9 < reach && Math.abs(t.along) > v.door.width / 2 + 0.2), `${v.name}: tables leave the sidewalk and the doorway clear`);
    ok(v.tables.every((t) => trees.features.every((q) => Math.hypot(q.x - x + ny * t.along - nx * t.out, q.y - y - nx * t.along - ny * t.out) > 1)), `${v.name}: no table stands in a tree`);
  }
}
{
  const { boards, events } = read('events.json'), date = /^\d{4}-\d\d-\d\d$/;
  ok(new Set(events.map((e) => e.id)).size === events.length && events.every((e) => e.title && e.place && e.source && date.test(e.added) && e.dates.length && e.dates.every((d) => date.test(d)) && (!e.url || e.url.startsWith('https://'))), `events have a date, a place and a source: ${events.length}`);
  ok(events.every((e) => !/[\w.+-]+@[\w-]+\.\w|\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}/.test(JSON.stringify(e))), 'no event holds an email address or a phone number');
  ok(boards.length === 2 && boards.every((b) => /^Illustrative/.test(b.why)) && boards.filter((b) => b.kids).length === 1, 'the event boards say they are illustrative, and one is for children');
  const b = boards.find((q) => q.playground), yard = lc.features.find((l) => l.id === b?.playground);
  ok(yard?.kind === 'playground' && pointInPolygon([b.x, b.y], [pts(Array.isArray(yard.rings[0][0]) ? yard.rings[0][0] : yard.rings[0])]) && trees.features.every((t) => Math.hypot(t.x - b.x, t.y - b.y) > 2), "the children's board stands in a mapped playground, clear of the trees");
}
const actual = { events: read('events.json').events.length, street_life: read('street_life.json').venues.length, fences: read('fences.json').fences.length, buildings: buildings.length, facades: buildings.length, parcels: parcels.length, roads: roads.length, landcover: lc.features.length + lc.docks.length, corrections: corr.applied.length, trees: trees.features.length, objects: objects.length, imagery: 1, history: history.stops.length,
  ...(AREA.backdrop ? { skyline: read('skyline.json').features.length } : {}),
  transit: ['stations', 'busStops', 'entrances', 'rails', 'platforms'].reduce((n, k) => n + transit[k].length, 0) };
for (const l of catalog.layers) {
  ok(['id', 'title', 'source', 'sourceUrl', 'license', 'snapshot', 'featureCount', 'provenance', 'gaps'].every((k) => l[k] !== undefined && l[k] !== ''), `catalog entry complete: ${l.id}`);
  if (actual[l.id] != null) ok(l.featureCount === actual[l.id], `catalog featureCount matches data: ${l.id} (${l.featureCount})`);
}
for (const id of Object.keys(actual)) ok(catalog.layers.some((l) => l.id === id), `catalog lists ${id}`);
ok(catalog.layers.filter((l) => /openstreetmap/i.test(l.source)).every((l) => /ODbL/.test(l.license)), 'every OpenStreetMap layer states ODbL');
ok(JSON.stringify(read('catalog.json').layers) === JSON.stringify(catalog.layers), 'public/data/catalog.json mirrors layers/catalog.json');

// ---------------------------------------------------------------- corrections
const files = loadCorrections(path.join(ROOT, 'corrections'));
const structural = files.flatMap(validateCorrection);
ok(!structural.length, `correction files valid (${files.length} corrections)${few(structural)}`);
ok(!corr.errors.length && corr.applied.length === files.length, `all ${files.length} corrections applied`);
const byId = new Map([...buildings, ...parcels, ...roads, ...places.pois].map((f) => [f.id, f]));
for (const a of corr.applied) {
  const f = byId.get(a.target), layer = layerForId(a.target);
  if (!ok(f?.verified === true, `correction ${a.id}: target ${a.target} flagged verified`)) continue;
  for (const [prop, v] of Object.entries(a.set)) ok(JSON.stringify(f[prop]) === JSON.stringify(v), `correction ${a.id}: ${prop} merged`);
  ok(f.corrections?.some((c) => c.id === a.id) && Object.keys(f.baseline || {}).length > 0, `correction ${a.id}: source and baseline kept`);
  ok(layer && Object.keys(EDITABLE[layer]).length > 0, `correction ${a.id}: layer ${layer} editable`);
}
for (const c of files) for (const f of [c.photo, c.evidence]) if (f?.startsWith('evidence/')) ok(fs.existsSync(path.join(ROOT, f)), `evidence exists: ${f}`);

// ---------------------------------------------------------------- parking
{
  const { zones, updated, page } = read('curbs.json'), names = new Set(roads.filter((r) => r.kind === 'road' && r.name).map((r) => bareStreet(r.name))), local = JSON.parse(text('config/local_features.json')).hydrants;
  ok(zones.length && updated && /^https:/.test(page) && zones.every((z) => z.text && z.path && z.zones.length && z.limit > 0 && z.from < z.to && z.lines.every((l) => l.length > 3)), `${zones.length} pieces of permit zone, each with the city's words, a zone, a limit and hours`);
  const lost = zones.filter((z) => !names.has(z.street));
  ok(lost.every((z) => ['manila', 'provost'].includes(z.street)), `every permit zone is on a street in the model, but for two at its edge${few(lost.map((z) => z.path))}`);
  ok(local.every((h) => /^local-hydrant-/.test(h.id) && h.source && h.date && (h.lat || h.near || h.street && h.corner && h.side && h.toward)), 'recorded hydrants have a place, a source and a date');
  ok(local.every((h) => objects.some((o) => o.id === h.id) || objects.some((o) => o.kind === 'hydrant')), 'recorded hydrants are drawn');
  // the rule that places them, on two made-up requests that are never published
  const to = (street, x, y) => Math.min(...roads.filter((r) => r.kind === 'road' && r.name === street).flatMap((r) => Array.from({ length: r.c.length / 2 - 1 }, (_, i) => { const [a, b, p, q] = r.c.slice(i * 2, i * 2 + 4), dx = p - a, dy = q - b, t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a + dx * t - x, b + dy * t - y); })));
  const door = buildings.find((b) => /^\d+ Sussex Street$/.test(b.address ?? '')), [hx, hy] = placeHydrant({ near: door.address }, { roads, buildings }).at;
  ok(to('Sussex Street', hx, hy) > 2 && to('Sussex Street', hx, hy) < 9 && Math.hypot(hx - door.c[0], hy - door.c[1]) < 25, 'a hydrant given by address stands at the curb outside');
  for (const [street, corner, sides, ways] of [['Sussex Street', 'Warren Street', ['north', 'south'], ['east', 'west']], ['Washington Street', 'Morris Street', ['east', 'west'], ['north', 'south']]]) {
    const at = (side, toward) => placeHydrant({ street, corner, side, toward }, { roads, buildings }).at, k = street === 'Sussex Street' ? 1 : 0, all = sides.flatMap((s) => ways.map((w) => at(s, w)));
    ok(all.every(([x, y]) => to(street, x, y) < 7 && to(corner, x, y) > 4 && to(corner, x, y) < 14) && at(sides[0], ways[0])[k] > at(sides[1], ways[0])[k] + 4 && at(sides[0], ways[0])[1 - k] > at(sides[0], ways[1])[1 - k] + 8, `a hydrant at ${street} and ${corner} stands by that corner, on the side and the way named`);
  }
}

// ---------------------------------------------------------------- viewer rules
{
  const main = text('src/main.ts');
  ok(/setSun: \([^)]*\) => \{[^}]*setSeason\(s\)/.test(main), 'viewer: window.ob.setSun goes through the season logic');
  ok(['view', 'time', 'month', 'dow', 'look', 'quality'].every((k) => main.includes(`h.set('${k}'`)), 'viewer: links keep view, time, month, weekday, look and quality');
  const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  const code = [...walk('src'), 'index.html'].filter((f) => /\.(ts|css|html)$/.test(f));
  // "Right now" asks one public service, and only once it is on
  const net = code.filter((f) => [...text(f).matchAll(/fetch\(\s*['"`](https?:\/\/[^/'"`]*)/g)].some((m) => !(f === 'src/now.ts' && m[1] === 'https://api.weather.gov')));
  ok(!net.length, `viewer requests only its own files${few(net)}`);
  const set = text('src/config.ts').match(/departures: '([^']*)'/)?.[1], asks = code.filter((f) => /fetch\(this\.url/.test(text(f)));
  ok(set !== undefined && (!set || /^https:\/\/[\w.-]+\/exchange-place$/.test(set)) && asks.join() === 'src/departures.ts', `live departures: ${set ? 'connected' : 'not connected, so no outside requests'}`);
  ok(walk('helper').every((f) => !/(api[_-]?key|secret|token|password)\s*[:=]\s*['"][^'"]/i.test(text(f))), 'the helper holds no key');

  // Nothing from the project this was forked from, except credit and licence notices.
  const LEFTOVER = /brookline|coolidge|s\.?\s?s\.? pierce|pierceroof|massgis|massdot|massachusetts|\bmbta\b|green line|green-[cd]\b|commonwealth ave/i;
  const CREDIT = /citizenlee\/openbrookline|open brookline/i;
  const all = [...walk('src'), ...walk('scripts'), ...walk('config'), ...walk('layers'), ...walk('corrections'), ...walk('evidence'), ...walk('public/data'), ...walk('.github'), ...fs.readdirSync(ROOT).filter((f) => /\.(md|html|json|ts)$/.test(f))]
    .filter((f) => /\.(ts|mjs|py|css|html|md|json|yml)$/.test(f) && f !== 'scripts/check_project.mjs');
  const left = all.flatMap((f) => text(f).split('\n').flatMap((l, i) => (LEFTOVER.test(l.replace(new RegExp(CREDIT, 'gi'), '')) ? [`${f}:${i + 1}`] : [])));
  ok(!left.length, `no Brookline content left outside credits (${all.length} files, ${left.length} lines)${few(left)}`);
  const mentions = all.filter((f) => CREDIT.test(text(f)));
  ok(mentions.every((f) => /^(src\/main\.ts|README\.md|SOURCES\.md|CONTRIBUTING\.md|DATA_SOURCES\.md|AGENTS\.md|PROGRESS\.md|package\.json|BASELINE\.md|config\/assets\.json)$/.test(f)), `Open Brookline is named only in credits: ${mentions.join(', ')}`);
  const notices = text('public/THIRD-PARTY-LICENSES.txt'), shipped = ['textures', 'data'].flatMap((d) => walk(`public/${d}`)).filter((f) => /\.(jpg|png|webp)$/.test(f)).map((f) => f.replace('public/', ''));
  const gone = [...notices.matchAll(/(?:textures|data)\/[\w/.-]+\.(?:jpg|png|webp)/g)].map((m) => m[0]).filter((f) => !shipped.includes(f));
  ok(!gone.length && shipped.every((f) => notices.includes(f)), `every shipped image has a notice and every notice has its image${few([...gone, ...shipped.filter((f) => !notices.includes(f))])}`);
  ok(/three\.js authors/.test(notices), 'the notices cover three.js, which is part of the build');
  // Publishing: only by hand, and the link preview must point at this repository's own page.
  const repo = text('src/config.ts').match(/repoUrl: 'https:\/\/github\.com\/([\w-]+)\/([\w.-]+)'/), site = repo && `https://${repo[1]}.github.io/${repo[2]}/`, page = text('index.html');
  ok(site && page.includes(`property="og:url" content="${site}"`) && page.includes(`property="og:image" content="${site}share.jpg"`) && fs.existsSync(path.join(ROOT, 'public/share.jpg')), `the link preview points at ${site}`);
  const on = text('.github/workflows/publish.yml').replace(/\r/g, '').match(/^on:\n((?:[ \t].*\n|\n)+)/m)?.[1] ?? '';
  ok(/^\s*workflow_dispatch:\s*$/.test(on.replace(/#.*$/gm, '')), 'the site is published by hand only, never by a push');
  ok(/Open Brookline contributors/.test(text('LICENSE')) && /Permission is hereby granted/.test(text('LICENSE')), 'LICENSE keeps the original MIT notice');
  ok(/Open Brookline/.test(text('README.md')) && /Open Cambridge/.test(text('README.md')) && /ODbL/.test(text('README.md')), 'README credits Open Brookline, Open Cambridge and OpenStreetMap');
}
finish();

function finish() {
  console.log(`${AREA.project} · data integrity check\n`);
  if (meta) {
    const c = meta.counts;
    for (const [k, v] of [['Buildings (OpenStreetMap)', c.buildings], ['  measured height (lidar)', c.buildingsMeasuredHeight], ['  estimated height', c.buildingsEstimatedHeight], ['  drawn in steps', c.buildingsStepped], ['  flagged for review', c.buildingsForReview],
      ['Tax lots', c.parcels], ['Street pieces', c.roads], ['Named streets', c.namedStreets], ['Sidewalks', c.sidewalks], ['Crossings', c.crossings], ['Piers and docks', lc.features.filter((f) => f.kind === 'pier').length + lc.docks.length], ['Stations and stops', c.stops], ['Trees', c.trees], ['Street furniture', c.objects], ['Search entries', c.searchEntries], ['Corrections', c.corrections]]) console.log(`  ${k.padEnd(28)}${String(v.toLocaleString()).padStart(8)}`);
  }
  if (table.length) {
    console.log(`\n  ${'Height check (metres)'.padEnd(32)}${'model'.padStart(8)}${'published'.padStart(11)}${'error'.padStart(9)}`);
    for (const [n, m, p, e, why] of table) console.log(`  ${n.padEnd(32)}${m.padStart(8)}${p.padStart(11)}${e.padStart(9)}  ${why}`);
    console.log('  * the published list estimates this height from its floor count');
  }
  console.log('');
  for (const w of warns) console.log(`  ⚠ ${w}`);
  for (const f of fails) console.log(`  ✗ ${f}`);
  console.log(`\n${passes.length} checks passed, ${warns.length} warnings, ${fails.length} failures.`);
  process.exit(fails.length ? 1 : 0);
}
