#!/usr/bin/env node
// Bake cached raw public data (data/raw/) and the committed lidar measurements
// (data/derived/) into compact viewer layers (public/data/), apply community
// corrections, and write layers/catalog.json.
//
//   node scripts/build_layers.mjs
//
// The area and its sources come from config/area.json. Coordinates in
// public/data are metres on a local tangent plane around its origin
// (see scripts/lib/geo.mjs): [x east, y north], rounded to 0.1 m.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, RAW, readJSON, writeJSON } from './lib/fetchers.mjs';
import { AREA } from './lib/area.mjs';
import {
  BBOX, ORIGIN, project, ringArea, ringCentroid, pointInRing, pointInPolygon,
  simplify, stitchRings, clipLine, clipRing,
} from './lib/geo.mjs';
import { loadCorrections, applyCorrections } from './lib/corrections.mjs';
import { readInventory, describeFacade } from './lib/facades.mjs';
import { streetObjects } from './lib/street_objects.mjs';
import { parkingZone, placeHydrant } from './lib/parking.mjs';
import { buildShore, buildSkyline } from './lib/skyline.mjs';

const OUT = path.join(ROOT, 'public', 'data');
fs.mkdirSync(OUT, { recursive: true });
const raw = (f) => readJSON(path.join(RAW, f));
const derived = (f) => readJSON(path.join(ROOT, 'data', 'derived', f));
const r1 = (v) => Math.round(v * 10) / 10;
const clean = (s) => (typeof s === 'string' ? s.trim() : s) || undefined;
const fetchedDate = (doc) => doc._source.fetched.slice(0, 10);
const median = (list) => { const s = [...list].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const count = (list, key) => list.reduce((m, x) => { const k = key(x); m[k] = (m[k] || 0) + 1; return m; }, {});
const mode = (list) => Object.entries(count(list, (x) => x)).sort((a, b) => b[1] - a[1])[0]?.[0];
const counts = {};
const OSM = { sourceUrl: 'https://www.openstreetmap.org/copyright', license: 'ODbL-1.0 © OpenStreetMap contributors' };

const flat = (ring) => ring.flatMap(([x, y]) => [r1(x), r1(y)]);
const projRing = (ring) => ring.map(([lon, lat]) => project(lon, lat));
function stripClosing(ring) {
  const a = ring[0], b = ring[ring.length - 1];
  return ring.length > 1 && Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9 ? ring.slice(0, -1) : ring;
}
/** GeoJSON Polygon/MultiPolygon -> array of polygons, each [outer, ...holes] in local metres, open rings. */
function geomPolys(g) {
  if (!g) return [];
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.map((p) => p.map((r) => stripClosing(projRing(r))).filter((r) => r.length >= 3)).filter((p) => p.length);
}
const lineOfWay = (e) => e.geometry.map((p) => project(p.lon, p.lat));
/** OSM way or multipolygon relation -> array of polygons in local metres. */
function osmPolys(e) {
  if (e.type === 'way') {
    const g = e.geometry || [], z = g[g.length - 1];
    if (!z || g[0].lat !== z.lat || g[0].lon !== z.lon) return []; // an open line, such as a finger pier
    const r = stripClosing(g.map((p) => project(p.lon, p.lat)));
    return r.length >= 3 ? [[r]] : [];
  }
  const rings = (role) => stitchRings(e.members.filter((m) => m.type === 'way' && m.geometry && (m.role || 'outer') === role)
    .map((m) => m.geometry.map((p) => [p.lon, p.lat]))).map((r) => stripClosing(projRing(r))).filter((r) => r.length >= 3);
  const inners = rings('inner');
  return rings('outer').map((o) => [o, ...inners.filter((h) => pointInRing(h[0], o))]);
}
const polyArea = (poly) => Math.abs(ringArea(poly[0])) - poly.slice(1).reduce((s, h) => s + Math.abs(ringArea(h)), 0);
/** Points spread over a polygon, for joins that a single centroid gets wrong on L-shaped or shared lots. */
function samples(poly) {
  const [a, b, c, d] = bboxOf(poly[0]), out = [];
  for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
    const p = [a + ((c - a) * (i + .5)) / 9, b + ((d - b) * (j + .5)) / 9];
    if (pointInPolygon(p, poly)) out.push(p);
  }
  return out.length ? out : [ringCentroid(poly[0])];
}

// ---------------------------------------------------------------- spatial index
class Grid {
  constructor(cell = 100) { this.cell = cell; this.m = new Map(); }
  key(i, j) { return i * 100003 + j; }
  insertBBox(idx, minx, miny, maxx, maxy) {
    const c = this.cell;
    for (let i = Math.floor(minx / c); i <= Math.floor(maxx / c); i++)
      for (let j = Math.floor(miny / c); j <= Math.floor(maxy / c); j++) {
        const k = this.key(i, j);
        if (!this.m.has(k)) this.m.set(k, []);
        this.m.get(k).push(idx);
      }
  }
  insertPoint(idx, x, y) { this.insertBBox(idx, x, y, x, y); }
  query(x, y, r = 0) {
    const c = this.cell, out = new Set();
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++)
      for (let j = Math.floor((y - r) / c); j <= Math.floor((y + r) / c); j++) for (const v of this.m.get(this.key(i, j)) || []) out.add(v);
    return [...out];
  }
}
const bboxOf = (ring) => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of ring) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
  return [a, b, c, d];
};
// ---------------------------------------------------------------- area boundary
console.log(`${AREA.project}: ${AREA.place}`);
const [ax0, ay0] = project(BBOX.west, BBOX.south), [ax1, ay1] = project(BBOX.east, BBOX.north);
const AREA_RECT = [ax0, ay0, ax1, ay1];
const areaKm2 = ((ax1 - ax0) * (ay1 - ay0)) / 1e6;
const boundary = [[[ax0, ay0], [ax1, ay0], [ax1, ay1], [ax0, ay1]]];
writeJSON(path.join(OUT, 'boundary.json'), { source: 'config/area.json', rings: boundary.map(flat) });

// ---------------------------------------------------------------- terrain
const dem = derived('terrain.json');
const { cell: TCELL, x0: gx0, y0: gy0, w: GW, h: GH } = dem;
const terr = Int16Array.from(dem.decimetres);
if (terr.length !== GW * GH) throw new Error('data/derived/terrain.json has the wrong size');
// Decks on piles, sea walls and the strip beside them, from the lidar (scripts/python/measure_waterfront.py).
const shore = derived('waterfront.json');
for (const list of Object.values(shore.grid)) for (const [i, dm] of list) terr[i] = dm;
const EXTENT = [gx0, gy0, gx0 + (GW - 1) * TCELL, gy0 + (GH - 1) * TCELL];
fs.writeFileSync(path.join(OUT, 'terrain.bin'), Buffer.from(terr.buffer));
const tmin = terr.reduce((a, b) => Math.min(a, b)) / 10, tmax = terr.reduce((a, b) => Math.max(a, b)) / 10;
function ground(x, y) {
  const fx = (x - gx0) / TCELL, fy = (y - gy0) / TCELL;
  const i = Math.max(0, Math.min(GW - 2, Math.floor(fx))), j = Math.max(0, Math.min(GH - 2, Math.floor(fy)));
  const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fy - j));
  const g = (a, b) => terr[b * GW + a] / 10;
  return g(i, j) * (1 - u) * (1 - v) + g(i + 1, j) * u * (1 - v) + g(i, j + 1) * (1 - u) * v + g(i + 1, j + 1) * u * v;
}
console.log(`  terrain ${GW}x${GH} @ ${TCELL} m, ${tmin} to ${tmax} m`);

// ---------------------------------------------------------------- parcels
// New Jersey property classes, N.J.A.C. 18:12-2.2
const PROP_CLASS = {
  1: 'Vacant land', 2: 'Residential (four families or fewer)', '3A': 'Farm (regular)', '3B': 'Farm (qualified)',
  '4A': 'Commercial', '4B': 'Industrial', '4C': 'Apartment (five or more families)',
  '5A': 'Railroad class I', '5B': 'Railroad class II', '6A': 'Personal property, telephone', '6B': 'Petroleum refinery equipment',
  '15A': 'Public school property', '15B': 'Other school property', '15C': 'Public property',
  '15D': 'Church and charitable property', '15E': 'Cemetery', '15F': 'Other exempt property',
};
const ABBR = { ST: 'Street', AVE: 'Avenue', AV: 'Avenue', BLVD: 'Boulevard', DR: 'Drive', PL: 'Place', CT: 'Court', RD: 'Road', LN: 'Lane', PLZ: 'Plaza', SQ: 'Square', TER: 'Terrace', PKWY: 'Parkway', HWY: 'Highway' };
/** "126 NEWARK AVE." -> "126 Newark Avenue" */
function tidyAddress(s) {
  const words = clean(s)?.replace(/[.,]/g, ' ').trim().split(/\s+/);
  if (!words) return undefined;
  return words.map((w, i) => (i > 1 && ABBR[w.toUpperCase()]) || (/^\d/.test(w) ? w.toUpperCase().replace(/(\d)(ST|ND|RD|TH)$/, (_, d, e) => d + e.toLowerCase()) : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(' ')
    .replace(/\bJ F Kennedy\b/i, 'John F. Kennedy');
}
const parcelsFC = raw('parcels.geojson');
const lots = new Map();
for (const f of parcelsFC.features) {
  const p = f.properties, key = `${p.PCLBLOCK}-${p.PCLLOT}`;
  if (!lots.has(key)) lots.set(key, []);
  lots.get(key).push({ p, polys: geomPolys(f.geometry) });
}
const parcels = [], parcelPolys = [], parcelGrid = new Grid(80);
for (const [key, rows] of lots) {
  // Condominium units repeat their building's lot polygon. Keep each distinct piece of land once.
  const pieces = [];
  for (const poly of rows.flatMap((r) => r.polys).sort((a, b) => polyArea(b) - polyArea(a))) {
    const c = samples(poly);
    if (!pieces.some((q) => c.filter((pt) => pointInPolygon(pt, q)).length > c.length / 2)) pieces.push(poly);
  }
  if (!pieces.length) continue;
  const units = rows.filter((r) => /^C/.test(r.p.PCLQCODE || '') && r.p.PROP_CLASS === '2').length;
  // Parking spaces and unbuilt units are taxed as vacant land; they do not describe the lot when anything else is on it.
  const main = rows.some((r) => r.p.PROP_CLASS !== '1') ? rows.filter((r) => r.p.PROP_CLASS !== '1') : rows;
  const classCode = mode(main.map((r) => r.p.PROP_CLASS).filter(Boolean));
  const years = main.map((r) => +r.p.YR_CONSTR).filter((y) => y > 1600 && y <= new Date().getFullYear() + 1);
  const rec = {
    id: `parcel-${key.replace(/[^\w.-]+/g, '-')}`,
    rings: pieces.map((poly) => poly.map((r) => clipRing(r, EXTENT)).filter((r) => r.length >= 3).map(flat)).filter((poly) => poly.length),
    parcelId: rows.map((r) => r.p.PAMS_PIN).sort((a, b) => a.length - b.length)[0].split('_').slice(0, 3).join('_'),
    block: rows[0].p.PCLBLOCK, lot: rows[0].p.PCLLOT,
    address: tidyAddress(mode(main.map((r) => r.p.PROP_LOC).filter(Boolean))),
    classCode, classDesc: PROP_CLASS[classCode],
    buildingDesc: clean(mode(main.map((r) => r.p.BLDG_DESC).filter(Boolean))),
    landAreaM2: Math.round(pieces.reduce((s, poly) => s + polyArea(poly), 0)),
    yearBuilt: years.length ? +mode(years) : undefined,
    units: units || undefined,
    taxRecords: rows.length,
  };
  for (const poly of pieces) parcelGrid.insertBBox(parcels.length, ...bboxOf(poly[0]));
  parcels.push(rec);
  parcelPolys.push(pieces);
}
const parcelAt = (x, y) => parcelGrid.query(x, y).find((i) => parcelPolys[i].some((poly) => pointInPolygon([x, y], poly))) ?? -1;
console.log(`  ${parcels.length} lots from ${parcelsFC.features.length} tax records, ${parcels.filter((p) => p.yearBuilt).length} with a year built`);

// ---------------------------------------------------------------- buildings
const bDoc = raw('osm_buildings.json');
const lidar = derived('building_heights.json');
const outlines = bDoc.elements.filter((e) => e.tags.building);
const osmKey = (e) => `${e.type}/${e.id}`;
const review = new Map(AREA.review.map((r) => [r.osm, r.why]));
const omitted = [];
const metres = (v) => (/^\s*[\d.]+\s*m?\s*$/.test(v || '') ? parseFloat(v) : undefined);
const M_PER_LEVEL = Math.round(100 * median(outlines.filter((e) => +e.tags['building:levels'] > 0 && lidar.buildings[osmKey(e)]?.h)
  .map((e) => lidar.buildings[osmKey(e)].h / +e.tags['building:levels']))) / 100;
const shapes = outlines.map((e) => ({ e, poly: osmPolys(e).sort((a, b) => polyArea(b) - polyArea(a))[0] })).filter((s) => s.poly);
// Buildings missing from OpenStreetMap take the outline of their tax lot, where the lidar shows a roof on it.
const LOCAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'local_features.json'), 'utf8'));
for (const b of LOCAL.buildings) {
  const lot = parcels.findIndex((p) => p.id === b.lot), key = b.lot.replace('parcel-', '');
  if (lot < 0 || b.id !== `bldg-lot-${key}`) throw new Error(`${b.id}: no lot ${b.lot}, or the id does not match it`);
  if (!lidar.buildings[`lot/${key}`]?.h) throw new Error(`${b.id}: the lidar shows no roof on the lot. Run npm run elevation`);
  const poly = parcelPolys[lot][0], pts = samples(poly), mapped = shapes.find((s) => samples(s.poly).some((p) => pointInPolygon(p, poly)) || pts.some((p) => pointInPolygon(p, s.poly)));
  if (mapped) throw new Error(`${b.id}: ${osmKey(mapped.e)} is now mapped there. Remove the entry from config/local_features.json`);
  shapes.push({ e: { type: 'lot', id: key, tags: { building: 'yes' } }, poly, own: b });
}
for (const s of shapes) { s.area = polyArea(s.poly); s.pts = samples(s.poly); }
// The same building is sometimes mapped twice, one outline inside another.
for (const s of shapes) {
  const host = shapes.find((o) => o !== s && o.area > s.area && s.pts.filter((p) => pointInPolygon(p, o.poly)).length > .8 * s.pts.length);
  if (host) {
    s.skip = `inside ${osmKey(host.e)}, which is drawn instead`;
    host.e.tags = { ...s.e.tags, ...Object.fromEntries(Object.entries(host.e.tags).filter(([k, v]) => k !== 'building' || v !== 'yes')) };
    if (!host.e.tags.building) host.e.tags.building = 'yes';
  }
  if (s.e.tags.location === 'underground') s.skip = 'tagged as underground in OpenStreetMap';
}
const USE_FROM_OSM = {
  apartments: 'multifamily', residential: 'multifamily', dormitory: 'multifamily', house: 'residential', terrace: 'residential', detached: 'residential',
  commercial: 'commercial', office: 'commercial', retail: 'commercial', hotel: 'commercial', industrial: 'industrial', warehouse: 'industrial',
  church: 'civic', school: 'civic', museum: 'civic', government: 'civic', public: 'civic', civic: 'civic', hospital: 'civic', university: 'civic',
  train_station: 'transport', transportation: 'transport', parking: 'transport', garage: 'transport',
};
function useOf(t, parcel) {
  if (USE_FROM_OSM[t.building]) return [USE_FROM_OSM[t.building], `OpenStreetMap building=${t.building}`];
  const c = parcel?.classCode;
  if (!c) return [undefined, undefined];
  const why = `property class ${c}`;
  if (c === '2') return [(parcel.units || 0) > 4 ? 'multifamily' : 'residential', why];
  // 15F covers tax-abated towers as well as institutions, and class 1 is land, so neither says what a building is.
  return [{ '4A': 'commercial', '4B': 'industrial', '4C': 'multifamily', '15A': 'civic', '15B': 'civic', '15C': 'civic', '15D': 'civic', '5A': 'transport', '5B': 'transport' }[c], why];
}
// Lidar can miss a glass tower completely and measure only its podium. Known cases
// are listed in config/area.json; any other tower part whose OpenStreetMap height
// is far above the drawn roof is flagged for review.
const gaps = new Map(AREA.lidarGaps.map((g) => [g.osm, g]));
const towerParts = bDoc.elements.filter((e) => e.tags['building:part'] && (metres(e.tags.height) || +e.tags['building:levels'] > 0))
  .map((e) => ({ id: osmKey(e), ring: osmPolys(e)[0]?.[0], h: metres(e.tags.height) ?? +e.tags['building:levels'] * 3 })).filter((p) => p.ring);
const unfinished = new Set((AREA.lidarUnfinished ?? []).map((g) => g.osm));
const pairs = (f) => f.flatMap((v, i) => (i % 2 ? [] : [[v, f[i + 1]]]));
const buildings = [], SHELTER_H = 2.6;
const hCounts = { lidar: 0, lidarGap: 0, osmHeight: 0, osmLevels: 0, default: 0 };
for (const { e, poly, area, pts, skip, own } of shapes) {
  if (skip) { omitted.push({ osm: osmKey(e), why: skip }); continue; }
  if (area < 4) { omitted.push({ osm: osmKey(e), why: 'smaller than 4 m²' }); continue; }
  const t = e.tags, m = lidar.buildings[osmKey(e)] || {};
  const lot = mode(pts.map(([x, y]) => parcelAt(x, y)).filter((i) => i >= 0));
  const parcel = lot === undefined ? undefined : parcels[lot];
  const gs = poly[0].map(([x, y]) => ground(x, y));
  const levels = +t['building:levels'] || undefined, tagged = metres(t.height);
  let h, hSource, hProv, tiers, note;
  if (m.h) {
    h = m.h; hProv = 'measured'; hCounts.lidar++; tiers = m.tiers;
    hSource = `USGS lidar ${lidar.flown}: ${m.percentile}th percentile of ${m.roofPoints.toLocaleString('en-US')} roof returns minus ground`;
  } else {
    note = m.groundInside > 20
      ? `The ${lidar.flown} lidar shows bare ground here: the building may be newer than the survey, or gone.`
      : `The ${lidar.flown} lidar has too few roof returns here to measure a height.`;
    if (tagged) { h = tagged; hProv = 'measured'; hSource = 'OpenStreetMap height tag'; hCounts.osmHeight++; }
    else if (levels) { h = levels * M_PER_LEVEL; hProv = 'estimated'; hSource = `OpenStreetMap building:levels (${levels}) × ${M_PER_LEVEL} m`; hCounts.osmLevels++; }
    else if (t.amenity === 'shelter') { h = SHELTER_H; hProv = 'estimated'; hSource = `Default for a shelter (${SHELTER_H} m): no height on record`; hCounts.default++; }
    else { h = M_PER_LEVEL; hProv = 'estimated'; hSource = `Default of one storey (${M_PER_LEVEL} m): no height on record`; hCounts.default++; }
  }
  const gap = gaps.get(osmKey(e));
  if (gap) {
    const part = towerParts.find((p) => p.id === gap.part);
    const ring = gap.ring?.map(([lon, lat]) => project(lon, lat)) ?? part?.ring;
    if (!ring || !m.h) throw new Error(`config/area.json lidarGaps: no outline or podium for ${gap.osm}`);
    tiers = [...(m.tiers ?? [{ z0: 0, h: m.h }]), { z0: r1(m.h), h: gap.height, rings: [flat(ring)] }];
    h = gap.height; hProv = 'estimated'; hSource = `${gap.heightSource} (the lidar missed this tower)`; note = gap.why;
    hCounts.lidar--; hCounts.lidarGap++;
  }
  // Lidar that returned only the rim of a glass roof: outlines from the map or read from the returns, heights measured.
  const seen = (AREA.lidarSteps ?? []).find((g) => g.osm === osmKey(e));
  if (seen) {
    const base = seen.eave ? { z0: 0, h: seen.eave } : m.tiers.find((q) => q.h > q.z0), ring = (list) => flat(list.map(([lon, lat]) => project(lon, lat)));
    const towers = seen.towers.map((q) => ({ z0: base.h, h: q.h, rings: [flat(towerParts.find((p) => p.id === q.part).ring)] }));
    const over = (q) => towers.some((o) => { const [x, y] = ringCentroid(pairs(q.rings[0])); return pointInPolygon([x, y], [pairs(o.rings[0])]); });
    tiers = [{ z0: 0, h: 0 }, { ...base, rings: [seen.walls ? ring(seen.walls) : flat(poly[0])] }, ...seen.steps.map((q) => ({ z0: q.z0 ?? base.h, h: q.h, rings: [ring(q.ring)] })), ...towers, ...(seen.eave ? [] : m.tiers).filter((q) => q.rings && q.z0 > base.h && !over(q))];
    if (seen.h) { h = seen.h; hSource = `USGS lidar ${lidar.flown}: highest point of the roof, from ${m.roofPoints.toLocaleString('en-US')} roof returns minus ground`; }
  }
  // Half built when the lidar was flown: the top step goes up to the mapped height.
  if (unfinished.has(osmKey(e))) {
    if (!m.h || !(tagged > m.h) || !review.has(osmKey(e))) throw new Error(`config/area.json lidarUnfinished: ${osmKey(e)} needs a lidar roof, a taller OpenStreetMap height and a review note`);
    tiers = m.tiers?.map((q, i, all) => (i === all.length - 1 ? { ...q, h: r1(tagged) } : q));
    h = tagged; hProv = 'estimated'; hSource = `OpenStreetMap height tag (the lidar caught it half built, at ${r1(m.h)} m)`;
    hCounts.lidar--; hCounts.lidarUnfinished = (hCounts.lidarUnfinished ?? 0) + 1;
  }
  const roofAt = ([x, y]) => (tiers ? Math.max(0, ...tiers.filter((q) => !q.rings || pointInPolygon([x, y], q.rings.map((f) => f.flatMap((v, i) => (i % 2 ? [] : [[v, f[i + 1]]]))))).map((q) => q.h)) : h);
  const missed = towerParts.find((p) => { return pointInPolygon(ringCentroid(p.ring), poly) && p.h > 1.5 * Math.max(...samples([p.ring]).map(roofAt)) + 5; });
  if (missed && !note && !review.has(osmKey(e))) note = `OpenStreetMap part ${missed.id} is tagged about ${Math.round(missed.h)} m, far above the lidar roof here.`;
  const [use, useSource] = useOf(t, parcel);
  const osmAddress = t['addr:housenumber'] && t['addr:street'] ? `${t['addr:housenumber']} ${t['addr:street']}` : undefined;
  const c = ringCentroid(poly[0]);
  buildings.push({
    id: own?.id ?? `bldg-${e.type[0]}${e.id}`,
    rings: poly.map(flat), h: r1(h), hProv, hSource,
    base: r1(Math.min(...gs)), gnd: r1(m.ground ?? median(gs)),
    tiers,
    type: t.building, use, useSource, open: t.amenity === 'shelter' || undefined,
    name: t.name, nameSource: t.name ? 'osm' : undefined,
    address: osmAddress ?? parcel?.address, addressSource: osmAddress ? 'OpenStreetMap' : parcel?.address ? 'tax lot' : undefined,
    footprintM2: r1(area), parcel: parcel?.id, parcelClass: parcel?.classDesc,
    // A tax lot's year is only this building's year when it is the main thing on the lot.
    yearBuilt: +(t.start_date || '').slice(0, 4) || parcel?.yearBuilt,
    yearSource: +(t.start_date || '').slice(0, 4) ? 'OpenStreetMap' : parcel?.yearBuilt ? 'tax lot' : undefined,
    osm: own ? {} : { id: osmKey(e), levels, height: tagged, roof: t['roof:shape'], material: t['building:material'] },
    outline: own ? { src: own.outlineSrc, why: own.outlineWhy, source: own.source, date: own.date } : undefined,
    survey: m.h ? { p95: m.p95, p99: m.p99, max: m.max, points: m.roofPoints } : undefined,
    review: review.get(osmKey(e)) ?? note,
    c: [r1(c[0]), r1(c[1])],
  });
}
for (const id of review.keys()) if (!buildings.some((b) => b.osm.id === id)) throw new Error(`config/area.json review entry ${id} is not a drawn building`);
console.log(`  ${buildings.length} buildings`, hCounts, `${M_PER_LEVEL} m per level, ${omitted.length} omitted`);

// ---------------------------------------------------------------- roads & paths
const hw = raw('osm_highways.json');
const ROAD_W = { motorway: 14, trunk: 13, trunk_link: 7, primary: 12, primary_link: 7, secondary: 11, secondary_link: 6, tertiary: 9, tertiary_link: 6, residential: 7.5, unclassified: 7, living_street: 6, service: 4.5, pedestrian: 6, track: 3, construction: 6 };
const oneWayTag = (t) => t.oneway === 'yes' || t.oneway === '-1' || (t.junction === 'roundabout' && t.oneway !== 'no');
const roads = [];
for (const e of hw.elements) {
  const t = e.tags;
  if (!e.geometry || e.geometry.length < 2) continue;
  if (['proposed', 'abandoned', 'razed', 'platform', 'elevator', 'corridor', 'bus_stop'].includes(t.highway)) continue;
  let kind;
  if (t.highway === 'footway' && t.footway === 'sidewalk') kind = 'sidewalk';
  else if (t.highway === 'footway' && t.footway === 'crossing') kind = 'crossing';
  else if (t.highway === 'cycleway' || (t.highway === 'path' && t.bicycle === 'designated')) kind = 'cycleway';
  else if (['footway', 'path', 'steps', 'bridleway', 'track'].includes(t.highway) && t.highway !== 'track') kind = t.highway === 'steps' ? 'steps' : 'path';
  else if (t.highway === 'pedestrian' || t.motor_vehicle === 'no') kind = 'pedestrian'; // a street closed to cars
  else if (ROAD_W[t.highway]) kind = 'road';
  else continue;
  const lanes = parseInt(t.lanes) || undefined;
  let width = t.width ? parseFloat(t.width) : undefined;
  let osmWidthSuspect;
  // A very large width=* is a right of way, not a carriageway: keep the tag for reference and estimate instead.
  if (width && (!(width > 0) || width > (kind === 'road' ? 25 : 12))) { osmWidthSuspect = t.width; width = undefined; }
  const widthSource = width ? 'osm' : 'estimated';
  if (!width) width = kind === 'road' ? (lanes ? Math.max(ROAD_W[t.highway] * 0.6, lanes * 3.3 + 1.5) : ROAD_W[t.highway]) : kind === 'sidewalk' ? 1.8 : kind === 'crossing' ? 3 : kind === 'cycleway' ? 2.2 : kind === 'pedestrian' ? 6 : 1.6;
  const bike = [t.cycleway, t['cycleway:both'], t['cycleway:right'], t['cycleway:left']].filter((v) => v && !['no', 'separate'].includes(v));
  let geom = e.geometry;
  // oneway=-1 means traffic flows against the way's drawing direction: store it reversed
  if (t.oneway === '-1') geom = geom.slice().reverse();
  const oneway = t.oneway === 'yes' || t.oneway === '-1' || (t.junction === 'roundabout' && t.oneway !== 'no') || undefined;
  // bicycles may ride against a one-way street where OSM says so
  const bikeContra = oneway && (t['oneway:bicycle'] === 'no' || /opposite/.test(t.cycleway || '') || /opposite/.test(t['cycleway:left'] || '') || t['cycleway:left:oneway'] === '-1' || t['cycleway:right:oneway'] === '-1' || t['cycleway:left:oneway'] === 'no' || t['cycleway:right:oneway'] === 'no' || t['cycleway:both:oneway'] === 'no') || undefined;
  // strongest on-street bike facility: track > buffered lane > lane > shared lane
  const tagVals = Object.entries(t).filter(([k]) => /^cycleway(:both|:left|:right)?$/.test(k)).map(([, v]) => v);
  const buffered = Object.entries(t).some(([k, v]) => /^cycleway(:both|:left|:right)?:buffer/.test(k) && v !== 'no');
  const bikeKind = tagVals.includes('track') ? 'track' : tagVals.includes('lane') ? (buffered ? 'buffered' : 'lane') : tagVals.some((v) => /shared_lane|share_busway|shoulder/.test(v)) ? 'shared' : undefined;
  // Per-side bike facilities, in the STORED direction of the way (after any oneway=-1 reversal):
  // bikeL / bikeR = facility on the left / right of the stored direction; bikeLDir / bikeRDir = 1 with the
  // stored direction, -1 against it, 0 both ways. Shared by rendering, bike steering and the HUD.
  const sideKind = (v, side) => {
    if (!v || ['no', 'separate', 'crossing'].includes(v)) return undefined;
    const buf = Object.entries(t).some(([k, bv]) => (k.startsWith(`cycleway:${side}:buffer`) || k.startsWith('cycleway:both:buffer') || k.startsWith('cycleway:buffer')) && bv !== 'no');
    if (/track/.test(v)) return 'track';
    if (/lane/.test(v) && !/shared_lane/.test(v)) return buf ? 'buffered' : 'lane';
    if (/shared_lane|share_busway|shoulder/.test(v)) return 'shared';
    return undefined;
  };
  // parking=* in the stored direction, where volunteers have mapped it
  const parkTag = (side) => { const v = t[`parking:${t.oneway === '-1' ? (side === 'left' ? 'right' : 'left') : side}`] ?? t['parking:both']; return v === 'no' ? 'no' : /^(lane|street_side|on_kerb|half_on_kerb)$/.test(v ?? '') ? 'lane' : undefined; };
  let sL, sR;
  const plain = t.cycleway, both = t['cycleway:both'];
  if (both) { sL = sideKind(both, 'left'); sR = sideKind(both, 'right'); }
  if (plain && !/opposite/.test(plain)) {
    if (oneWayTag(t)) sR = sR || sideKind(plain, 'right'); // cycleway=* on a one-way: with traffic, on the right
    else { sL = sL || sideKind(plain, 'left'); sR = sR || sideKind(plain, 'right'); }
  }
  if (plain && /opposite_(lane|track)/.test(plain)) sL = sL || (plain === 'opposite_track' ? 'track' : 'lane');
  if (t['cycleway:left']) sL = sideKind(t['cycleway:left'], 'left') ?? sL;
  if (t['cycleway:right']) sR = sideKind(t['cycleway:right'], 'right') ?? sR;
  const sideDir = (side, defaultDir) => {
    const o = t[`cycleway:${side}:oneway`] ?? t['cycleway:both:oneway'];
    if (o === '-1') return -1;
    if (o === 'no') return 0;
    if (o === 'yes') return 1;
    return defaultDir;
  };
  const isOne = oneWayTag(t);
  let dL = sL ? (plain && /opposite/.test(plain) && !t['cycleway:left'] ? -1 : sideDir('left', isOne ? 1 : -1)) : undefined;
  let dR = sR ? sideDir('right', 1) : undefined;
  if (t.oneway === '-1') { // stored reversed: left and right swap, directions flip
    [sL, sR] = [sR, sL];
    [dL, dR] = [dR == null ? undefined : -dR || 0, dL == null ? undefined : -dL || 0];
  }
  if (t.indoor === 'yes') continue;
  const pieces = clipLine(simplify(geom.map((p) => project(p.lon, p.lat)), 0.3), AREA_RECT);
  // A way that leaves the area and comes back becomes several pieces; the ~n suffix keeps ids unique.
  pieces.forEach((pts, piece) => roads.push({
    id: `osm-way-${e.id}${piece ? `~${piece + 1}` : ''}`, kind, hw: t.highway, name: t.name, ref: t.ref,
    w: r1(width), wSrc: widthSource, osmWidthSuspect, lanes, oneway, maxspeed: t.maxspeed, surface: t.surface, tracks: t.embedded_rails === 'light_rail' || undefined,
    bike: bike.length ? [...new Set(bike)].join(', ') : undefined, bikeKind: kind === 'road' ? bikeKind : undefined, bikeContra,
    ...(kind === 'road' ? { parkL: parkTag('left'), parkR: parkTag('right') } : {}),
    bikeL: kind === 'road' ? sL : undefined, bikeR: kind === 'road' ? sR : undefined, bikeLDir: kind === 'road' && sL ? dL : undefined, bikeRDir: kind === 'road' && sR ? dR : undefined,
    bridge: t.bridge === 'yes' || undefined, tunnel: t.tunnel === 'yes' || undefined, layer: t.layer ? parseInt(t.layer) : undefined,
    c: flat(pts),
  }));
}
const rk = count(roads, (r) => r.kind);
const bikeLaneWays = roads.filter((r) => r.kind === 'road' && r.bike).length;
console.log('  streets', rk);

// ---------------------------------------------------------------- landcover (parks, piers, water)
const gw = raw('osm_green_water.json');
function lcKind(t) {
  if (t.man_made === 'pier') return 'pier';
  if (t.natural === 'water' || t.landuse === 'reservoir' || t.landuse === 'basin' || t.water) return 'water';
  if (t.natural === 'wetland') return 'wetland';
  if (t.leisure === 'golf_course') return 'golf';
  if (t.landuse === 'cemetery' || t.amenity === 'grave_yard') return 'cemetery';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'wood';
  if (t.leisure === 'pitch' || t.leisure === 'track' || t.leisure === 'sports_centre') return 'pitch';
  if (t.leisure === 'playground') return 'playground';
  if (t.leisure === 'park' || t.leisure === 'garden' || t.leisure === 'nature_reserve' || t.leisure === 'common' || t.leisure === 'dog_park' || t.leisure === 'recreation_ground' || t.landuse === 'recreation_ground' || t.landuse === 'village_green') return 'park';
  if (t.landuse === 'grass' || t.landuse === 'meadow' || t.natural === 'grassland' || t.natural === 'scrub') return 'grass';
  return null;
}
// A dock with too few lidar returns stands as high as the others of its kind.
const deckOf = (e) => shore.piers[osmKey(e)]?.deck;
const middle = (floating) => median(gw.elements.filter((e) => e.tags?.man_made === 'pier' && deckOf(e) !== undefined && (e.tags.floating === 'yes') === floating).map(deckOf));
const DECK = { true: middle(true), false: middle(false) };
const deckFacts = (e) => {
  const deck = deckOf(e), floating = e.tags.floating === 'yes';
  return { deck: deck ?? DECK[floating], deckSrc: deck === undefined ? 'estimated' : 'measured', floating: floating || (deck !== undefined && deck < 1) || undefined };
};
const landcover = [], docks = [];
for (const e of gw.elements) {
  const t = e.tags || {}, kind = lcKind(t);
  if (!kind) continue;
  if (kind === 'pier' && e.type === 'way' && !osmPolys(e).length) {
    // Docks mapped as lines. Their width is an estimate: long ones are walkways, short ones fingers.
    clipLine(e.geometry.map((p) => project(p.lon, p.lat)), AREA_RECT).forEach((pts, i) => {
      const len = pts.slice(1).reduce((s, p, k) => s + Math.hypot(p[0] - pts[k][0], p[1] - pts[k][1]), 0);
      if (len > 1) docks.push({ id: `osm-way-${e.id}${i ? `~${i + 1}` : ''}`, w: +t.width || (len > 45 ? 2.4 : 1.2), wSrc: +t.width ? 'osm' : 'estimated', ...deckFacts(e), c: flat(pts) });
    });
    continue;
  }
  // Water runs to the edge of the terrain so the river does not stop at the modelled area.
  const rect = kind === 'water' ? EXTENT : AREA_RECT;
  for (const poly of osmPolys(e)) {
    const sp = poly.map((r) => clipRing(simplify(r, 0.4), rect)).filter((r) => r.length >= 3);
    const area = sp.length ? Math.round(Math.abs(ringArea(sp[0]))) : 0;
    if (!area) continue;
    const named = AREA.names[osmKey(e)];
    const twin = landcover.filter((l) => l.id.split('~')[0] === `osm-${e.type}-${e.id}`).length;
    landcover.push({ id: `osm-${e.type}-${e.id}${twin ? `~${twin + 1}` : ''}`, kind, name: t.name ?? named, nameSource: t.name ? undefined : named && 'config/area.json', operator: t.operator, access: t.access, area, ...(kind === 'pier' ? deckFacts(e) : {}), rings: sp.map(flat) });
  }
}
// The bay has no outline of its own: it lies between the river's southern edge, the coastline and the edge of the ground.
const shoreDoc = AREA.backdrop || AREA.coastWater ? raw('osm_shoreline.json') : null;
if (AREA.coastWater) {
  const [x0, y0, x1] = EXTENT, river = landcover.find((l) => l.id === `osm-${AREA.coastWater.beside.replace('/', '-')}`), ring = river.rings[0].flatMap((v, i, a) => (i % 2 ? [] : [[v, a[i + 1]]]));
  const east = ring.filter((p) => p[0] > x1 - 2).sort((a, b) => a[1] - b[1])[0], next = ring.map((p, i) => [p, ring[(i + 1) % ring.length], ring[(i + ring.length - 1) % ring.length]]).find(([p]) => p === east);
  // follow the river's southern edge west until it meets the coast
  const step = next[1][0] < next[2][0] || next[1][1] > east[1] + 50 ? (Math.abs(next[1][0] - east[0]) < 2 ? -1 : 1) : (Math.abs(next[2][0] - east[0]) < 2 ? 1 : -1);
  const coast = shoreDoc.elements.flatMap((e) => clipLine(lineOfWay(e), EXTENT)).filter((c) => c.some((p) => p[1] < y0 + 1)), edge = [east];
  const toCoast = (p) => Math.min(...coast.flat().map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])));
  for (let i = ring.indexOf(east); toCoast(edge.at(-1)) > 12 && edge.length < ring.length;) { i = (i + step + ring.length) % ring.length; edge.push(ring[i]); }
  const side = coast.find((c) => c.some((q) => Math.hypot(q[0] - edge.at(-1)[0], q[1] - edge.at(-1)[1]) <= 12)), down = side.at(-1)[1] < side[0][1] ? side : [...side].reverse();
  const from = down.reduce((b, q, i) => (Math.hypot(q[0] - edge.at(-1)[0], q[1] - edge.at(-1)[1]) < Math.hypot(down[b][0] - edge.at(-1)[0], down[b][1] - edge.at(-1)[1]) ? i : b), 0);
  const bay = [...edge, ...simplify(down.slice(from), .3), [x1, y0]];
  if (ringArea(bay) < 0) bay.reverse();
  landcover.push({ id: 'osm-coastline-bay', kind: 'water', name: AREA.coastWater.name, nameSource: 'config/area.json', area: Math.round(Math.abs(ringArea(bay))), rings: [flat(bay)] });
}
// draw order: water, then big to small, with piers over the water they stand in
const rank = (l) => (l.kind === 'water' ? 0 : 1);
landcover.sort((a, b) => rank(a) - rank(b) || b.area - a.area);
const lk = count(landcover, (l) => l.kind);
console.log('  land cover', lk, `${docks.length} docks mapped as lines`);

// ---------------------------------------------------------------- landmarks, neighbourhoods
const placesDoc = raw('osm_places.json'), addrDoc = raw('osm_addresses.json');
const neighborhoods = placesDoc.elements
  .filter((e) => ['neighbourhood', 'suburb', 'quarter', 'locality'].includes(e.tags.place) && e.tags.name)
  .map((e) => { const [x, y] = project(e.lon, e.lat); return { id: `osm-node-${e.id}`, name: e.tags.name, place: e.tags.place, x: r1(x), y: r1(y), g: r1(ground(x, y)) }; });
const poiRaw = raw('osm_pois.json').elements;
const LANDMARK_AMENITY = new Set(['townhall', 'library', 'school', 'place_of_worship', 'theatre', 'cinema', 'fire_station', 'police', 'hospital', 'community_centre', 'arts_centre', 'post_office', 'courthouse', 'university', 'college', 'museum']);
const pois = [], poiAlt = new Map();
// Restaurants' own sites and menus, looked up one by one. They replace the mapped website, which can be dead.
const LINKS = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'food_links.json'), 'utf8'));
for (const e of poiRaw) {
  const t = e.tags;
  const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
  if (lat == null) continue;
  const [x, y] = project(lon, lat);
  poiAlt.set(`osm-${e.type}-${e.id}`, altName(t, t.name));
  let cat;
  if (t.tourism === 'museum' || t.amenity === 'museum') cat = 'museum';
  else if (t.historic) cat = 'historic';
  else if (t.amenity === 'townhall' || t.office === 'government' || t.amenity === 'courthouse' || t.amenity === 'police' || t.amenity === 'fire_station' || t.amenity === 'post_office') cat = 'civic';
  else if (t.amenity === 'library') cat = 'library';
  else if (['school', 'university', 'college', 'kindergarten'].includes(t.amenity)) cat = 'school';
  else if (t.amenity === 'place_of_worship') cat = 'worship';
  else if (['theatre', 'cinema', 'arts_centre', 'community_centre'].includes(t.amenity)) cat = 'culture';
  else if (t.leisure) cat = 'park';
  else if (t.shop || ['restaurant', 'cafe', 'bar', 'pub', 'fast_food', 'ice_cream', 'bank', 'pharmacy'].includes(t.amenity)) cat = 'business';
  else if (t.tourism) cat = 'tourism';
  else cat = 'amenity';
  const link = LINKS.places[`osm-${e.type}-${e.id}`];
  pois.push({
    id: `osm-${e.type}-${e.id}`, name: t.name, cat, x: r1(x), y: r1(y), g: r1(ground(x, y)),
    landmark: LANDMARK_AMENITY.has(t.amenity) || !!t.historic || t.tourism === 'museum' || t.leisure === 'park' || t.office === 'government' || undefined,
    kind: t.amenity || t.tourism || t.historic || t.leisure || t.shop || t.office || t.building,
    addr: t['addr:housenumber'] && t['addr:street'] ? `${t['addr:housenumber']} ${t['addr:street']}` : undefined,
    website: link ? link.website ?? undefined : t.website, menu: link?.menu, linkSrc: link?.how, closed: link?.closed, closedSrc: link?.closed ? link.source : undefined,
    wikidata: t.wikidata, wikipedia: t.wikipedia, heritage: t.heritage,
  });
}
// Businesses nobody has mapped, from config/local_features.json.
for (const p of LOCAL.places) {
  const b = buildings.find((f) => f.id === p.building), link = LINKS.places[p.id];
  if (!b) throw new Error(`${p.id}: no building ${p.building}`);
  const [x, y] = b.c;
  pois.push({ id: p.id, name: p.name, cat: 'business', x: r1(x), y: r1(y), g: r1(ground(x, y)), kind: p.kind, addr: p.addr, website: link?.website ?? undefined, menu: link?.menu, linkSrc: link?.how, local: { source: p.source, sourceUrl: p.sourceUrl, date: p.date, placed: p.buildingWhy, placedSrc: p.buildingSrc }, side: p.side, opens: p.opens, opensWhy: p.opensWhy });
}
// Anything standing on a pier is placed on its deck.
const stages = landcover.filter((l) => l.kind === 'pier').map((l) => ({ deck: l.deck, rings: l.rings.map((f) => f.flatMap((v, i) => (i % 2 ? [] : [[v, f[i + 1]]]))) }));
// Paving stones on a street that the light rail shares are cobblestones; so are those of the streets that carry on from it.
{
  const stone = roads.filter((r) => r.kind === 'road' && r.hw !== 'service' && ['paving_stones', 'sett', 'cobblestone'].includes(r.surface));
  const ends = (r) => [r.c.slice(0, 2), r.c.slice(-2)], names = new Set(roads.filter((r) => r.tracks).map((r) => r.name));
  for (const r of stone) if (r.tracks || r.surface !== 'paving_stones' || names.has(r.name)) r.sett = true;
  for (let more = true; more;) {
    more = false;
    for (const r of stone) if (!r.sett && stone.some((o) => o.sett && ends(o).some(([x, y]) => ends(r).some(([u, v]) => Math.hypot(x - u, y - v) < 1)))) r.sett = more = true;
  }
}
const deckAt = (x, y) => r1(stages.find((s) => pointInPolygon([x, y], s.rings))?.deck ?? ground(x, y));
const inArea = (x, y) => x > AREA_RECT[0] && x < AREA_RECT[2] && y > AREA_RECT[1] && y < AREA_RECT[3];

// ---------------------------------------------------------------- transit
const tr = raw('osm_transit.json'), busDoc = raw('osm_bus_routes.json');
const segGapTo = ([x, y], ring) => Math.min(...ring.map((a, i) => { const b = ring[(i + 1) % ring.length], l = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1e-9, t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / l)); return Math.hypot(x - a[0] - t * (b[0] - a[0]), y - a[1] - t * (b[1] - a[1])); }));
const lineOf = lineOfWay;
const NJT = 'NJ Transit', PATH = 'PATH (Port Authority of New York and New Jersey)';
// Track is mapped as straight pieces. Rails bend, so each corner is rounded, never more than 0.3 m from the mapped line.
const roundBends = (pts) => pts.flatMap((p, i) => {
  if (!i || i === pts.length - 1) return [p];
  const [a, b] = [pts[i - 1], pts[i + 1]].map(([x, y]) => { const len = Math.hypot(x - p[0], y - p[1]) || 1e-9; return { len, x: (x - p[0]) / len, y: (y - p[1]) / len }; });
  const bend = Math.PI - Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y)));
  if (bend < .01 || bend > 1.2) return [p];
  const t = Math.min(a.len * .49, b.len * .49, .6 / Math.sin(bend / 2)), n = Math.max(2, Math.ceil(bend / .035));
  return Array.from({ length: n + 1 }, (_, k) => { const u = k / n, v = (1 - u) ** 2 * t, w = u ** 2 * t; return [p[0] + a.x * v + b.x * w, p[1] + a.y * v + b.y * w]; });
});
const rails = [], platforms = [], stations = [], entrances = [], ferries = [];
for (const e of tr.elements) {
  const t = e.tags, id = `osm-${e.type}-${e.id}`;
  if (e.type === 'way' && ['light_rail', 'subway'].includes(t.railway)) {
    clipLine(simplify(lineOf(e), 0.1), AREA_RECT).forEach((pts, i) => rails.push({ id: `${id}${i ? `~${i + 1}` : ''}`, kind: t.railway, name: t.name, tunnel: t.tunnel === 'yes' || undefined, bridge: t.bridge === 'yes' || undefined, wire: t.electrified === 'contact_line' || undefined, c: t.railway === 'light_rail' ? roundBends(pts).flatMap((p) => p.map((v) => Math.round(v * 100) / 100)) : flat(pts) }));
  } else if (e.type === 'way' && t.railway === 'platform' && t.location !== 'underground') {
    const ring = stripClosing(lineOf(e)), [x, y] = ringCentroid(ring);
    if (e.nodes[0] === e.nodes.at(-1) && inArea(x, y)) platforms.push({ id, shelter: t.shelter === 'yes' || undefined, c: flat(ring) });
  } else if (e.type === 'node' && t.railway === 'station') {
    const [x, y] = project(e.lon, e.lat), path_ = t.station === 'subway';
    stations.push({ id, name: t.name, mode: path_ ? 'path' : 'light_rail', operator: path_ ? PATH : NJT, routes: [path_ ? 'PATH' : 'Hudson-Bergen Light Rail'], x: r1(x), y: r1(y), g: deckAt(x, y), wheelchair: t.wheelchair === 'yes', underground: path_ || undefined, opened: path_ ? +t.start_date || undefined : undefined });
  } else if (e.type === 'node' && t.railway === 'subway_entrance') {
    const [x, y] = project(e.lon, e.lat);
    entrances.push({ id, x: r1(x), y: r1(y), g: deckAt(x, y), wheelchair: t.wheelchair === 'yes' || undefined, lift: t.highway === 'elevator' || undefined });
  } else if (e.type === 'way' && t.route === 'ferry') {
    const whole = simplify(lineOf(e), 1), running = (AREA.ferriesRunning ?? []).includes(`way/${e.id}`);
    clipLine(whole, AREA_RECT).forEach((pts, i) => ferries.push({ id: `${id}${i ? `~${i + 1}` : ''}`, ...(running && !i ? { run: flat(whole) } : {}), name: t.name ?? (t.from && t.to ? `${t.from} - ${t.to}` : 'Ferry'), c: flat(pts) }));
  }
}
// Ferry terminals: the landing point, or the building where that is all there is.
for (const e of tr.elements.filter((q) => q.tags.amenity === 'ferry_terminal' && q.type === 'node')) {
  const [x, y] = project(e.lon, e.lat);
  if (!inArea(x, y)) continue;
  const routes = tr.elements.filter((q) => q.tags.route === 'ferry' && [q.geometry[0], q.geometry.at(-1)].some((p) => Math.hypot(...project(p.lon, p.lat).map((v, i) => v - [x, y][i])) < 40)).map((q) => q.tags.name?.replace(/\uFFFD/g, '-') ?? (q.tags.to && `To ${q.tags.to === e.tags.name.replace(/ Ferry Terminal$/, '') ? q.tags.from : q.tags.to}`)).filter(Boolean);
  stations.push({ id: `osm-node-${e.id}`, name: e.tags.name, mode: 'ferry', operator: e.tags.operator, routes: routes.length ? [...new Set(routes)] : undefined, x: r1(x), y: r1(y), g: Math.max(deckAt(x, y), shore.waterLevel), wheelchair: e.tags.wheelchair === 'yes' });
}
// OpenStreetMap maps station canopies as buildings. One lying on a surface platform is a roof on posts, not a block.
for (const p of platforms) {
  const ring = p.c.flatMap((v, i) => (i % 2 ? [] : [[v, p.c[i + 1]]]));
  for (const b of buildings) {
    const r = b.rings[0].flatMap((v, i) => (i % 2 ? [] : [[v, b.rings[0][i + 1]]]));
    if (pointInPolygon(ringCentroid(r), [ring]) && r.filter((q) => segGapTo(q, ring) < 2.5 || pointInPolygon(q, [ring])).length >= r.length * .8) { b.open = true; p.canopy = b.id; }
  }
}
// PATH stations are underground: give each the entrances within 200 m.
for (const s of stations.filter((q) => q.mode === 'path')) s.entrances = entrances.filter((q) => Math.hypot(q.x - s.x, q.y - s.y) < 200).length;
const busRoutes = [];
for (const rel of busDoc.elements) {
  const ref = rel.tags.ref;
  let r = busRoutes.find((b) => b.ref === ref);
  if (!r) busRoutes.push(r = { id: `osm-relation-${rel.id}`, ref, operator: NJT, segs: [], ways: new Set() });
  for (const m of rel.members) {
    if (m.type !== 'way' || !m.geometry || r.ways.has(m.ref) || /platform|stop/.test(m.role)) continue;
    r.ways.add(m.ref);
    // Overpass leaves gaps (null) where a way runs outside the box.
    let run = [];
    for (const p of [...m.geometry, null]) {
      if (p) { run.push(project(p.lon, p.lat)); continue; }
      if (run.length > 1) for (const pts of clipLine(simplify(run, .5), AREA_RECT)) r.segs.push(flat(pts));
      run = [];
    }
  }
}
for (const r of busRoutes) delete r.ways;
busRoutes.splice(0, busRoutes.length, ...busRoutes.filter((r) => r.segs.length).sort((a, b) => a.ref - b.ref));
const segGap = (x, y, c) => { let d = Infinity; for (let i = 0; i + 3 < c.length; i += 2) d = Math.min(d, segDist(x, y, { ax: c[i], ay: c[i + 1], bx: c[i + 2], by: c[i + 3], len: Math.hypot(c[i + 2] - c[i], c[i + 3] - c[i + 1]) || 1e-6 })); return d; };
const busStops = tr.elements.filter((e) => e.tags.highway === 'bus_stop').map((e) => {
  const t = e.tags, [x, y] = project(e.lon, e.lat);
  const routes = busRoutes.filter((r) => r.segs.some((s) => segGap(x, y, s) < 14)).map((r) => r.ref);
  return { id: `osm-node-${e.id}`, name: t.name.replace(/\bMont(omery|romery)\b/, 'Montgomery'), operator: NJT, stopNumber: t.ref, routes: routes.length ? routes : undefined, shelter: t.shelter === 'yes' || undefined, x: r1(x), y: r1(y), g: deckAt(x, y) };
});
// What the light rail runs through, as [from, to, bed] in metres along the track. Anywhere else has ties in gravel.
const along = (c, x, y) => {
  let best = [Infinity, 0], s = 0;
  for (let i = 0; i + 3 < c.length; i += 2) {
    const [ax, ay, bx, by] = c.slice(i, i + 4), len = Math.hypot(bx - ax, by - ay) || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len ** 2));
    const d = Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y);
    if (d < best[0]) best = [d, s + len * t];
    s += len;
  }
  return best;
};
const setts = roads.filter((r) => r.sett);
for (const r of rails.filter((q) => q.kind === 'light_rail' && !q.tunnel)) {
  const beds = LOCAL.trackBeds.flatMap((b) => {
    const [[d, p], [e, q]] = [b.from, b.to].map((g) => along(r.c, ...project(...g)));
    return Math.max(d, e) < 12 && Math.abs(p - q) > 1 ? [[Math.min(p, q), Math.max(p, q), b.bed]] : [];
  }).sort((a, b) => a[0] - b[0]);
  // Where an asphalt street crosses the cobbles, its surface carries on between the rails.
  const cross = [];
  let s = 0;
  for (let i = 0; i + 3 < r.c.length; i += 2) {
    const [ax, ay, bx, by] = r.c.slice(i, i + 4), len = Math.hypot(bx - ax, by - ay);
    for (let k = 0; k < len; k += .5) {
      const x = ax + (bx - ax) * k / len, y = ay + (by - ay) * k / len, hx = (bx - ax) / len, hy = (by - ay) / len;
      const over = roads.some((o) => o.kind === 'road' && o.hw !== 'service' && !o.sett && !o.tunnel && !o.bridge && o.c.some((_, j) => {
        if (j % 2 || j + 3 >= o.c.length) return false;
        const [px, py, qx, qy] = o.c.slice(j, j + 4), l = Math.hypot(qx - px, qy - py) || 1e-9, ux = (qx - px) / l, uy = (qy - py) / l, t = (x - px) * ux + (y - py) * uy;
        return t > -.5 && t < l + .5 && Math.abs(ux * hy - uy * hx) > .6 && Math.abs((x - px) * uy - (y - py) * ux) < o.w / 2;
      }));
      if (over && beds.some(([a, b, bed]) => bed === 'sett' && s + k > a && s + k < b)) { const l = cross.at(-1); if (l && s + k - l[1] < 1.5) l[1] = s + k; else cross.push([s + k, s + k]); }
    }
    s += len;
  }
  r.beds = beds.flatMap(([a, b, bed]) => {
    const out = [];
    let at = a;
    for (const [p, q] of bed === 'sett' ? cross.filter(([p, q]) => q > a && p < b && q - p > 2) : []) { if (p - at > 1) out.push([at, p, bed]); out.push([Math.max(at, p), Math.min(b, q), 'street']); at = Math.min(b, q); }
    if (b - at > 1) out.push([at, b, bed]);
    return out;
  }).map(([a, b, bed]) => [r1(a), r1(b), bed]);
  if (!r.beds.length) delete r.beds;
}
const bedMetres = (bed) => Math.round(rails.flatMap((r) => r.beds ?? []).filter((b) => b[2] === bed).reduce((n, b) => n + b[1] - b[0], 0));
console.log(`  light rail beds, metres of track: cobbles ${bedMetres('sett')}, crossing streets ${bedMetres('street')}, concrete ${bedMetres('slab')}; ${setts.length} cobbled streets`);
console.log(`  transit: ${stations.length} stations and landings, ${entrances.length} PATH entrances, ${rails.length} track pieces, ${platforms.length} platforms, ${busRoutes.length} bus routes, ${busStops.length} bus stops, ${ferries.length} ferry routes`);

// ---------------------------------------------------------------- trees
const cityTrees = raw('city_trees.json'), osmTrees = raw('osm_trees.json');
const GONE = /^(stump|vacant)/i, trees = [], treeGrid = new Grid(20);
const addTree = (t) => { treeGrid.insertPoint(trees.length, t.x, t.y); trees.push(t); };
let stumps = 0;
for (const t of cityTrees) {
  if (GONE.test(t.spp_com) || t.active !== 1) { stumps++; continue; }
  const [x, y] = project(t.geo_point_2d.lon, t.geo_point_2d.lat);
  const known = !/unknown/i.test(t.spp_bot || 'unknown');
  addTree({
    id: `tree-${t.id}`, x: r1(x), y: r1(y), g: deckAt(x, y), dbh: t.dbh || undefined,
    common: known ? t.spp_com.replace(/^([^,]+), (.+)$/, '$2 $1') : undefined, sci: known ? t.spp_bot : undefined, genus: known ? t.spp_bot.split(' ')[0] : undefined,
    condition: ['Good', 'Fair', 'Poor', 'Dead'].includes(t.cond) ? t.cond : undefined, site: t.spacetype?.replace(/ - .*/, ''), wires: t.ohutility === 'Yes' || undefined,
    address: t.address && t.street ? tidyAddress(`${t.address} ${t.street}`) : undefined, surveyed: t.inspect_dt?.slice(0, 7), src: 'city',
  });
}
const cityCount = trees.length;
const nearTree = (x, y, r) => treeGrid.query(x, y, r).some((i) => Math.hypot(trees[i].x - x, trees[i].y - y) < r);
// OpenStreetMap adds park and waterfront trees the street survey leaves out.
for (const e of osmTrees.elements.filter((q) => q.type === 'node' && q.tags?.natural === 'tree')) {
  const [x, y] = project(e.lon, e.lat);
  if (!nearTree(x, y, 4)) addTree({ id: `tree-osm-${e.id}`, x: r1(x), y: r1(y), g: deckAt(x, y), leafType: e.tags.leaf_type, src: 'osm' });
}
// Trees the map still shows where the playground on the pier now is: the 2025 aerial photo has none there.
const playground = LOCAL.promenade?.playground.ring.map(([lon, lat]) => project(lon, lat)), felled = playground ? trees.filter((t) => t.src === 'osm' && nearRing(t, playground)) : [];
function nearRing(t, r) { return pointInPolygon([t.x, t.y], [r]) || r.some(([ax, ay], i) => { const [bx, by] = r[(i + 1) % r.length], q = Math.max(0, Math.min(1, ((t.x - ax) * (bx - ax) + (t.y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2))); return Math.hypot(ax + (bx - ax) * q - t.x, ay + (by - ay) * q - t.y) < 2.5; }); }
for (const t of felled) trees.splice(trees.indexOf(t), 1);
// A tree mapped a little outside the shoreline stands on the bank, not in front of the sea wall.
const BANK = 1, OFFSHORE = 3; // metres
const pairsOf = (f) => f.flatMap((v, i) => (i % 2 ? [] : [[v, f[i + 1]]]));
const waters = landcover.filter((l) => l.kind === 'water').map((l) => l.rings.map(pairsOf));
const afloat = (x, y) => waters.some((w) => pointInPolygon([x, y], w)) && !stages.some((s) => pointInPolygon([x, y], s.rings));
let ashore = 0;
for (const t of trees) {
  if (!afloat(t.x, t.y)) continue;
  let near = { d: Infinity };
  for (const ring of waters.flat()) ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length], q = Math.max(0, Math.min(1, ((t.x - ax) * (bx - ax) + (t.y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1e-9)));
    const x = ax + (bx - ax) * q, y = ay + (by - ay) * q, d = Math.hypot(x - t.x, y - t.y);
    if (d < near.d) near = { d, x, y };
  });
  if (near.d > OFFSHORE || near.d < 1e-6) continue;
  const x = r1(near.x + (near.x - t.x) / near.d * BANK), y = r1(near.y + (near.y - t.y) / near.d * BANK);
  if (afloat(x, y)) continue;
  Object.assign(t, { moved: r1(Math.hypot(x - t.x, y - t.y)), x, y, g: deckAt(x, y) });
  ashore++;
}
// ---------------------------------------------------------------- fences known locally
// Each follows the mapped shoreline 0.3 m inside its edge, and opens where a dock or a path meets it.
const r2 = (v) => Math.round(v * 100) / 100;
const lengthOf = (l) => l.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0);
const fixedPiers = landcover.filter((l) => l.kind === 'pier' && !l.floating && l.deck >= 1), openWater = landcover.filter((l) => l.kind === 'water');
const onOutline = (l, x, y) => pointInPolygon([x, y], l.rings.map(pairsOf));
const blocks = buildings.map((b) => { const p = b.rings.map(pairsOf), xs = p[0].map((q) => q[0]), ys = p[0].map((q) => q[1]); return { p, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; });
/** Water with nothing standing over it. */
const openAt = (x, y) => openWater.some((l) => onOutline(l, x, y)) && !fixedPiers.some((l) => onOutline(l, x, y));
const spotOf = (id, ref) => {
  if (typeof ref === 'object') { const [x, y] = project(ref.lon, ref.lat); return { x, y }; }
  return trees.find((t) => t.id === ref) ?? pois.find((p) => p.id === ref) ?? (() => { throw new Error(`${id}: no feature ${ref}`); })();
};
/** The part of an outline from one spot to another, the shorter way round, or all of it. */
function shoreLine(id, ring, from, to) {
  const N = ring.length, near = (l) => l.filter((p, i) => !i || Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) > 0.05);
  if (!from) return near([...ring, ring[0]]);
  const nearest = (p) => {
    let best = { d: Infinity };
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % N], q = Math.max(0, Math.min(1, ((p.x - ax) * (bx - ax) + (p.y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1e-9)));
      const x = ax + (bx - ax) * q, y = ay + (by - ay) * q, d = Math.hypot(x - p.x, y - p.y);
      if (d < best.d) best = { d, i, x, y };
    });
    return best;
  };
  const a = nearest(spotOf(id, from)), b = nearest(spotOf(id, to)), forward = [[a.x, a.y]], back = [[a.x, a.y]];
  for (let i = a.i; i !== b.i; i = (i + 1) % N) forward.push(ring[(i + 1) % N]);
  for (let i = a.i; i !== b.i; i = (i + N - 1) % N) back.push(ring[i]);
  return near([...(lengthOf(forward) < lengthOf(back) ? forward : back), [b.x, b.y]]);
}
/** Metres from a point to a line. */
const offLine = (x, y, c) => {
  let d = Infinity;
  for (let i = 0; i + 3 < c.length; i += 2) {
    const ex = c[i + 2] - c[i], ey = c[i + 3] - c[i + 1], u = Math.max(0, Math.min(1, ((x - c[i]) * ex + (y - c[i + 1]) * ey) / (ex * ex + ey * ey || 1e-9)));
    d = Math.min(d, Math.hypot(x - c[i] - ex * u, y - c[i + 1] - ey * u));
  }
  return d;
};
/** One line of fence, 0.3 m in from the edge. `wet`: is there water here. `anyEdge`: leave out what is not open water against land, and what `made` already has. */
function fenceLine(line, wet, anyEdge, made = []) {
  const closed = Math.hypot(line[0][0] - line.at(-1)[0], line[0][1] - line.at(-1)[1]) < 0.05;
  // square to each stretch, pointing at the land
  const normals = line.slice(1).map(([x, y], i) => { const [u, v] = line[i], l = Math.hypot(x - u, y - v), n = [(y - v) / l, (u - x) / l], k = wet((x + u) / 2 + n[0] * 0.2, (y + v) / 2 + n[1] * 0.2) ? -1 : 1; return [n[0] * k, n[1] * k]; });
  // a stretch with water on both sides has no say in where the corner next to it goes
  const real = normals.map(([u, v], i) => { const x = (line[i][0] + line[i + 1][0]) / 2, y = (line[i][1] + line[i + 1][1]) / 2; return !anyEdge || openAt(x - u * 0.4, y - v * 0.4) !== openAt(x + u * 0.4, y + v * 0.4); });
  const inner = line.map(([x, y], i) => {
    const p = i ? i - 1 : closed ? normals.length - 1 : 0, q = i < normals.length ? i : closed ? 0 : i - 1, n = normals[real[p] ? p : q], m = normals[real[q] ? q : p], sx = n[0] + m[0], sy = n[1] + m[1], k = 0.3 / Math.max(0.5, (sx * sx + sy * sy) / 2);
    return [x + sx * k, y + sy * k];
  });
  const dist = [0];
  for (let i = 1; i < line.length; i++) dist.push(dist[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = dist.at(-1), gaps = [], ways = [];
  const between = (l, s) => { const k = Math.min(line.length - 1, Math.max(1, dist.findIndex((d) => d >= s))), q = (s - dist[k - 1]) / (dist[k] - dist[k - 1]); return [0, 1].map((j) => l[k - 1][j] + (l[k][j] - l[k - 1][j]) * q); };
  const point = (s) => between(inner, s);
  if (anyEdge) {
    // no fence where two outlines of water meet, under a pier, or where a building stands at the edge
    const step = 0.25, n = Math.floor(total / step);
    let from = null;
    for (let i = 0; i <= n + 1; i++) {
      const s = Math.min(total, i * step), k = Math.min(line.length - 1, Math.max(1, dist.findIndex((d) => d >= s))), [x, y] = between(line, s), [u, v] = normals[k - 1], [px, py] = point(s);
      const bare = i <= n && (!openAt(x - u * 0.4, y - v * 0.4) || openAt(x + u * 0.4, y + v * 0.4) || made.some((c) => offLine(px, py, c) < 0.7) || blocks.some((b) => px > b.x0 && px < b.x1 && py > b.y0 && py < b.y1 && pointInPolygon([px, py], b.p)));
      if (bare) from ??= s;
      else if (from !== null) { if (s - from > 1.2 || from === 0 || i > n) gaps.push([from, i > n ? total : s - step]); from = null; } // shorter ones are only corners
    }
  }
  const open = (s, w) => { const g = [s - Math.max(1, w / 2 + 0.4), s + Math.max(1, w / 2 + 0.4)]; gaps.push(g); ways.push(s); };
  for (const o of [...docks, ...roads.filter((r) => !r.tunnel)]) for (let i = 0; i + 3 < o.c.length; i += 2) {
    const [px, py, qx, qy] = o.c.slice(i, i + 4), ends = docks.includes(o) ? [[px, py], [qx, qy]] : [];
    for (let k = 1; k < line.length; k++) {
      const [ax, ay] = line[k - 1], [bx, by] = line[k], ex = bx - ax, ey = by - ay, det = ex * (qy - py) - ey * (qx - px);
      const s = ((px - ax) * (qy - py) - (py - ay) * (qx - px)) / det, t = ((px - ax) * ey - (py - ay) * ex) / det;
      if (det && s >= 0 && s <= 1 && t >= 0 && t <= 1) open(dist[k - 1] + s * (dist[k] - dist[k - 1]), o.w);
      for (const [x, y] of ends) { // a gangway mapped a step short of the wall
        const u = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
        if (Math.hypot(ax + ex * u - x, ay + ey * u - y) < 2) open(dist[k - 1] + u * (dist[k] - dist[k - 1]), o.w);
      }
    }
  }
  const pieces = [];
  let at = 0, shut = 0;
  for (const [lo, hi] of [...gaps.sort((p, q) => p[0] - q[0]), [total, total]]) {
    if (lo - at > 0.5) {
      const c = [point(at), ...inner.filter((_, i) => dist[i] > at && dist[i] < lo), point(lo)].filter(([x, y]) => !anyEdge || !openAt(x, y)); // a corner post stands on land
      if (c.length > 1) { pieces.push(c.flat().map(r2)); shut += lo - at; }
    }
    at = Math.max(at, hi);
  }
  return { pieces, shut };
}
const fences = LOCAL.fences.map(({ from, to, shore: along, shores, piers, about, ...f }) => {
  const ringOf = (id) => landcover.find((l) => l.id === id).rings.map(pairsOf);
  if (!shores) {
    const water = ringOf(along), { pieces, shut } = fenceLine(shoreLine(f.id, water[0], from, to), (x, y) => pointInPolygon([x, y], water), false);
    return { ...f, metres: Math.round(shut), openings: pieces.length - 1, pieces };
  }
  // the piers first: the water's outline often runs along them too
  const outlines = [...(piers ? fixedPiers.flatMap((p) => p.rings.map((r) => shoreLine(f.id, pairsOf(r)))) : []), ...shores.map((s) => shoreLine(f.id, ringOf(s.water)[0], s.from, s.to))], lines = [];
  for (const l of outlines) lines.push(fenceLine(l, openAt, true, lines.flatMap((m) => m.pieces)));
  const pieces = lines.flatMap((l) => l.pieces), ends = pieces.map((c) => [c.slice(0, 2), c.slice(-2)]);
  // an opening is a gap of a few metres between two pieces
  const openings = ends.filter(([, e], i) => ends.some(([s], j) => j !== i && Math.hypot(s[0] - e[0], s[1] - e[1]) > 0.8 && Math.hypot(s[0] - e[0], s[1] - e[1]) < 9)).length;
  return { ...f, metres: Math.round(lines.reduce((s, l) => s + l.shut, 0)), openings, pieces };
});
console.log('  fences', fences.map((f) => `${f.name}: ${f.metres} m, ${f.openings} openings`));
const treeRows = osmTrees.elements.filter((q) => q.type === 'way').map((e) => ({ id: `osm-way-${e.id}`, c: flat(lineOf(e)) }));
console.log(`  trees: ${cityCount} city, ${trees.length - cityCount} more from OpenStreetMap, ${stumps} stumps left out, ${ashore} moved ashore`);

// ---------------------------------------------------------------- mapped street furniture
const furniture = raw('osm_furniture.json');
// The placement code can also invent lamps, people and parked bikes. Only what is mapped is kept.
const objects = streetObjects(furniture, {
  Grid, rails, transitLines: [], roads, buildings, trees, stores: pois.filter((p) => p.cat === 'business'), busStops, inArea, bboxOf,
  chunk2: (f) => f.flatMap((v, i) => (i % 2 ? [] : [[v, f[i + 1]]])),
}).filter((o) => o.provenance === 'measured' && !(o.kind === 'shelter' && buildings.some((b) => b.open && b.osm.id === o.id.replace(/^osm-(\w+)-/, '$1/')))); // those are drawn from their outlines
const waves = new Set(LOCAL.promenade?.benches.wave.map((id) => `osm-${id.replace('/', '-')}`));
for (const o of objects) if (waves.has(o.id)) Object.assign(o, { wave: true, angle: LOCAL.promenade.benches.facing });
if (LOCAL.promenade && objects.filter((o) => o.wave).length !== waves.size) throw new Error('config/local_features.json promenade: a bench is not on the map');
console.log('  street furniture', count(objects, (o) => o.kind));
// Hydrants a resident has recorded, where the map has none.
for (const h of LOCAL.hydrants) {
  const { at: [x, y], src, angle } = placeHydrant(h, { roads, buildings });
  if (objects.some((o) => o.kind === 'hydrant' && Math.hypot(o.x - x, o.y - y) < 6)) { console.log(`   ! ${h.id}: already mapped`); continue; }
  objects.push({ id: h.id, kind: 'hydrant', x, y, angle: r1(angle ?? 0), provenance: src, anchor: 'local', date: h.date });
}
const inRect = ([lon, lat]) => { const [x, y] = project(lon, lat); return x > AREA_RECT[0] && x < AREA_RECT[2] && y > AREA_RECT[1] && y < AREA_RECT[3]; };
const zones = !AREA.sources.parking ? [] : raw('parking_zones.json').map((z, i) => [z, i]).filter(([z]) => z.geo_shape?.geometry.coordinates.flat(z.geo_shape.geometry.type === 'LineString' ? 0 : 1).some(inRect)).map(([z, i]) => parkingZone(z, i));
console.log('  parking zones', zones.length, 'pieces of street; hydrants', objects.filter((o) => o.kind === 'hydrant').length);

// ---------------------------------------------------------------- corrections
const layersForCorrections = { buildings, parcels, trees, roads, stations, busStops, pois, landcover };
const corrReport = applyCorrections(loadCorrections(path.join(ROOT, 'corrections')), layersForCorrections);
for (const e of corrReport.errors) console.log('   !', e);
writeJSON(path.join(OUT, 'corrections_applied.json'), corrReport, true);
// A closed place has no menu to open, and a new name keeps the old one findable.
for (const p of pois) {
  if (p.corrections?.some((c) => c.fields.includes('closed'))) Object.assign(p, { closedSrc: p.corrections.find((c) => c.fields.includes('closed')).sourceUrl, menu: undefined, website: undefined, linkSrc: undefined });
  if (p.baseline?.name && p.baseline.name !== p.name) poiAlt.set(p.id, [poiAlt.get(p.id), p.baseline.name].filter(Boolean).join(' / '));
}
// A corrected height replaces the measured steps, which described the old one.
for (const b of buildings) if (b.corrections?.some((c) => c.fields.includes('height_m'))) b.tiers = undefined;
// Roofs with a floor and a wall round the edge, from a resident. The wall stands on the roof, so the height of the building stays the height of its roof.
for (const { building, wall, rooms = [], furniture, ...k } of LOCAL.roofDecks ?? []) {
  const b = buildings.find((q) => q.id === building), THICK = .3;
  if (!b || b.tiers || b.rings.length > 1) throw new Error(`config/local_features.json roofDecks: ${building} must be a building with one flat roof and no courtyard`);
  const p = pairs(b.rings[0]), n = p.length, turn = Math.sign(p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % n]; return s + x * v - u * y; }, 0));
  // each wall moved in by its thickness, then joined at the corners
  const side = p.map(([x, y], i) => { const [u, v] = p[(i + 1) % n], l = Math.hypot(u - x, v - y), dx = (u - x) / l, dy = (v - y) / l; return { x: x - dy * THICK * turn, y: y + dx * THICK * turn, dx, dy }; });
  const inner = side.map((s, i) => {
    const q = side[(i + n - 1) % n], cross = q.dx * s.dy - q.dy * s.dx;
    if (Math.abs(cross) < .05) return [s.x, s.y];
    const t = ((s.x - q.x) * s.dy - (s.y - q.y) * s.dx) / cross;
    return [q.x + q.dx * t, q.y + q.dy * t];
  }).flat().map((v) => Math.round(v * 100) / 100);
  b.tiers = [{ z0: 0, h: b.h }, { z0: b.h, h: Math.round((b.h + wall) * 100) / 100, rings: [b.rings[0], inner], by: 'resident' }];
  const local = (line) => line.flatMap(([lon, lat]) => project(lon, lat)).map((v) => Math.round(v * 100) / 100);
  for (const r of rooms) b.tiers.push({ z0: b.h, h: Math.round((b.h + r.height) * 100) / 100, rings: [local(r.ring)], by: 'resident', material: r.material, colour: r.colour });
  b.deck = { ...k, wall, ring: inner, doors: rooms.flatMap((r) => r.doors.map((d) => ({ to: d.to, line: local(d.line) }))), furniture: furniture && { ...furniture, corner: local(furniture.corner) } };
}

// ---------------------------------------------------------------- facades
// Which walls face a street: walk out from each wall until a street is met or another building is in the way.
const INVENTORY = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'historic_inventory.json'), 'utf8'));
const surveyAt = readInventory(INVENTORY);
const streetGrid = new Grid(20), streetPts = [];
for (const r of roads) {
  if (!['road', 'pedestrian'].includes(r.kind) || r.hw === 'service' || r.tunnel) continue;
  for (let i = 0; i + 3 < r.c.length; i += 2) {
    const [ax, ay, bx, by] = r.c.slice(i, i + 4), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 3));
    for (let k = 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n; streetGrid.insertBBox(streetPts.length, x - 3, y - 3, x + 3, y + 3); streetPts.push([x, y, r.name ?? '']); }
  }
}
const outlinesXY = buildings.map((b) => b.rings.map((f) => f.flatMap((v, i) => (i % 2 ? [] : [[v, f[i + 1]]]))));
const buildingGrid = new Grid(40);
outlinesXY.forEach((r, i) => buildingGrid.insertBBox(i, ...bboxOf(r[0])));
const buildingAt = (x, y, skip = -1) => buildingGrid.query(x, y).find((i) => i !== skip && pointInPolygon([x, y], outlinesXY[i])) ?? -1;
const wallsOf = (bi) => {
  const r = outlinesXY[bi][0], ccw = r.reduce((s, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * y; }, 0) > 0 ? 1 : -1;
  return r.map(([ax, ay], i) => { const [bx, by] = r[(i + 1) % r.length], len = Math.hypot(bx - ax, by - ay) || 1e-6; return { ax, ay, bx, by, len, nx: ccw * (by - ay) / len, ny: -ccw * (bx - ax) / len }; });
};
const streetFrom = (bi, w) => {
  const mx = (w.ax + w.bx) / 2, my = (w.ay + w.by) / 2;
  for (let t = 1; t <= 24; t++) {
    const x = mx + w.nx * t, y = my + w.ny * t;
    if (buildingAt(x, y, bi) >= 0) return undefined;
    const hit = streetGrid.query(x, y).find((i) => Math.hypot(streetPts[i][0] - x, streetPts[i][1] - y) < 3);
    if (hit !== undefined) return streetPts[hit][2];
  }
  return undefined;
};
const streetKey = (s) => (s ?? '').toLowerCase().replace(/^[\d\s\/-]+/, '').replace(/christopher |saint |st\.? /g, '').trim();
const turn = (p, q) => Math.abs(((p - q + 540) % 360) - 180);
function facesOf(bi) {
  const groups = [], own = streetKey(buildings[bi].address);
  for (const w of wallsOf(bi)) {
    if (w.len < 1.5) continue;
    const name = streetFrom(bi, w);
    if (name === undefined) continue;
    const a = Math.atan2(w.ny, w.nx) * 180 / Math.PI;
    let g = groups.find((q) => turn(q.a, a) < 35);
    if (!g) groups.push(g = { a, x: 0, y: 0, len: 0, home: false });
    g.x += w.nx * w.len; g.y += w.ny * w.len; g.len += w.len; g.a = Math.atan2(g.y, g.x) * 180 / Math.PI;
    if (own && streetKey(name) === own) g.home = true;
  }
  return groups.filter((g) => g.len >= 2.5).sort((p, q) => q.home - p.home || q.len - p.len).slice(0, 5).map((g) => Math.round(g.a));
}
const faces = buildings.map((_, i) => facesOf(i));
// Businesses mapped at street level go on the nearest street wall of the building they are in.
const shopsOf = buildings.map(() => []);
const upstairs = new Set(poiRaw.filter((e) => parseFloat(e.tags.level) >= 1).map((e) => `osm-${e.type}-${e.id}`));
const placedIn = new Map(LOCAL.places.map((p) => [p.id, p.building]));
let shopless = 0;
for (const p of pois) {
  if (p.cat !== 'business' || upstairs.has(p.id) || p.kind === 'farm') continue;
  const edge = (i) => Math.min(...wallsOf(i).map((w) => segDist(p.x, p.y, w)));
  // one from local knowledge says which building it is in; the middle of an L-shaped one can fall outside it
  let bi = p.local ? buildings.findIndex((b) => b.id === placedIn.get(p.id)) : buildingAt(p.x, p.y);
  if (bi < 0) bi = buildings.map((b, i) => i).filter((i) => Math.hypot(buildings[i].c[0] - p.x, buildings[i].c[1] - p.y) < 80).map((i) => [edge(i), i]).filter(([d]) => d < 4).sort((a, b) => a[0] - b[0])[0]?.[1] ?? -1;
  if (bi < 0) { shopless++; continue; }
  const walls = wallsOf(bi).filter((w) => w.len >= 2);
  const street = walls.filter((w) => faces[bi].some((a) => turn(a, Math.atan2(w.ny, w.nx) * 180 / Math.PI) < 35));
  let w = (street.length ? street : walls).sort((a, b) => segDist(p.x, p.y, a) - segDist(p.x, p.y, b))[0];
  if (p.local) { // no mapped spot: the part of its own street's front that is farthest from the other shops
    const own = streetKey(p.side ?? p.addr), spot = walls.filter((q) => streetKey(streetFrom(bi, q)) === own).flatMap((q) => [.2, .35, .5, .65, .8].map((k) => ({ q, x: q.ax + (q.bx - q.ax) * k, y: q.ay + (q.by - q.ay) * k })))
      .map((s) => ({ ...s, room: Math.min(14, ...shopsOf[bi].map((o) => Math.hypot(o.x - s.x, o.y - s.y))), off: Math.hypot(s.x - p.x, s.y - p.y) })).sort((a, b) => b.room - a.room || a.off - b.off)[0];
    if (spot) { w = spot.q; p.x = r1(spot.x); p.y = r1(spot.y); }
    else console.log(`   ! ${p.name}: no wall on its own street`);
  }
  const t = Math.max(0, Math.min(1, ((p.x - w.ax) * (w.bx - w.ax) + (p.y - w.ay) * (w.by - w.ay)) / w.len ** 2));
  shopsOf[bi].push({ name: p.name, poi: p.id, shut: p.closed ? true : undefined, opens: p.opens, local: p.local ? true : undefined, x: r1(w.ax + (w.bx - w.ax) * t), y: r1(w.ay + (w.by - w.ay) * t) });
}
function segDist(x, y, w) { const t = Math.max(0, Math.min(1, ((x - w.ax) * (w.bx - w.ax) + (y - w.ay) * (w.by - w.ay)) / w.len ** 2)); return Math.hypot(x - w.ax - t * (w.bx - w.ax), y - w.ay - t * (w.by - w.ay)); }
const taxCodeOf = new Map(parcels.map((p) => [p.id, p.buildingDesc]));
const onLot = new Map();
for (const b of buildings) if (b.parcel) onLot.set(b.parcel, [...(onLot.get(b.parcel) ?? []), b]);
const surveyUsed = new Set();
buildings.forEach((b, i) => {
  const lot = onLot.get(b.parcel) ?? [b], key = (b.address ?? '').toLowerCase();
  const mainOnLot = lot.every((o) => o.footprintM2 <= b.footprintM2);
  let survey = mainOnLot || !b.parcel ? surveyAt.get(key) : undefined;
  if (survey?.type && b.type === 'church') { // the survey's house next door: a church's entry may be a number or two away
    const [, n, street] = key.match(/^(\d+) (.+)$/) ?? [];
    survey = [-2, 2].map((d) => surveyAt.get(`${+n + d} ${street}`)).find((s) => s?.kind === 'church');
  }
  if (survey) surveyUsed.add(key);
  b.facade = describeFacade(b, { taxCode: taxCodeOf.get(b.parcel), sharedLot: lot.length > 1, mainOnLot, survey, sources: INVENTORY.sources, faces: faces[i], shops: shopsOf[i] });
});
// Fronts described from a resident's own photograph.
for (const q of LOCAL.fronts ?? []) {
  const b = buildings.find((o) => o.id === q.building);
  if (!b) throw new Error(`config/local_features.json fronts: no building ${q.building}`);
  const local = (ring) => ring.map(([lon, lat]) => project(lon, lat).map((v) => Math.round(v * 100) / 100));
  b.facade.zones = q.zones.map(({ ring, name, ...z }) => ({ ...z, ring: local(ring) }));
  for (const z of b.facade.zones) if (z.line) z.line = local(z.line);
  if (q.relief) b.facade.relief = q.relief.map((r) => ({ ...r, line: local(r.line) }));
  // a wall the photograph shows flat is drawn flat: the lidar traces its upper outline only roughly, to within `flat` metres. Garden walls and ramps (`loose`) stand clear of it
  for (const { line: [[ax, ay], [bx, by]] } of (b.facade.relief ?? []).filter((r) => !r.loose)) for (const t of b.tiers ?? []) for (const r of t.rings ?? []) for (let i = 0; i < r.length; i += 2) {
    const l = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / l, dy = (by - ay) / l, u = (r[i] - ax) * dx + (r[i + 1] - ay) * dy, off = (r[i] - ax) * dy - (r[i + 1] - ay) * dx;
    if (u > -1 && u < l + 1 && Math.abs(off) < (q.flat ?? 1)) { r[i] = Math.round((r[i] - dy * off) * 100) / 100; r[i + 1] = Math.round((r[i + 1] + dx * off) * 100) / 100; }
  }
  // letters say where a shop is along the front
  if (q.letters) b.facade.letters = q.letters.map((l) => {
    const line = local(l.line);
    if (!l.poi) return { ...l, line }; // old lettering that names no business here
    const [[ax, ay], [bx, by]] = line, t = l.u / Math.hypot(bx - ax, by - ay), shop = b.facade.shops?.find((o) => o.poi === l.poi);
    if (!shop) throw new Error(`config/local_features.json fronts: ${l.poi} is not in ${q.name}`);
    Object.assign(shop, { x: r1(ax + (bx - ax) * t), y: r1(ay + (by - ay) * t) });
    const known = pois.find((p) => p.id === l.poi);
    if (known.local) Object.assign(known, { x: shop.x, y: shop.y });
    return { ...l, line };
  });
  if (q.unsigned) b.facade.unsigned = q.unsigned;
  if (q.roofs) b.facade.roofs = q.roofs.map((r) => ({ ...r, ring: local(r.ring) }));
  for (const k of ['steps', 'escapes']) if (q[k]) b.facade[k] = q[k].map((p) => ({ ...p, line: local(p.line) }));
  if (q.porches) b.facade.porches = q.porches.map((p) => ({ ...p, line: local(p.line) }));
  if (q.yard) b.facade.yard = { ...q.yard, axis: local(q.yard.axis) };
  if (q.entry) b.facade.entry = { ...q.entry, line: local(q.entry.line) };
  if (q.floors) Object.assign(b.facade, { floors: q.floors, floorsSrc: 'verified', floorsWhy: 'counted in a resident\'s photograph' });
  if (new Set(q.zones.map((z) => z.wall)).size === 1) Object.assign(b.facade, { wall: q.zones[0].wall, wallSrc: 'verified', wallWhy: 'seen in a resident\'s photograph' });
  Object.assign(b.facade, { zonesWhy: q.why, zonesFrom: `${q.source}, ${q.date}` });
}
const tally = (f) => { const o = {}; for (const b of buildings) { const k = f(b.facade); o[k] = (o[k] ?? 0) + 1; } return o; };
console.log('  facades', tally((f) => f.kind), tally((f) => `${f.wall} ${f.wallSrc}`));
console.log('  storeys', tally((f) => f.floorsSrc), `shopfronts: ${shopsOf.flat().length} mapped, ${buildings.filter((b) => b.facade.shopSrc === 'estimated').length} estimated, ${shopless} businesses with no building; surveyed addresses matched: ${surveyUsed.size} of ${surveyAt.size}`);

// ---------------------------------------------------------------- search index
const search = [];
// `alt` is another name OpenStreetMap records for the same thing; it is matched too.
const addS = (label, kind, x, y, ref, extra, alt) => search.push([label, kind, r1(x), r1(y), ref ?? null, extra ?? null, ...(alt ? [alt] : [])]);
function altName(t, name) { return [...new Set([t.alt_name, t.old_name, t.official_name, t.short_name].filter((n) => n && n !== name))].join(' / ') || undefined; }
for (const n of neighborhoods) addS(n.name, 'neighborhood', n.x, n.y, n.id);
for (const s of stations) addS(s.name.replace(/ Terminal$/, '') + { path: ' PATH station', light_rail: ' Light Rail station', ferry: / Ferry/.test(s.name) ? '' : ' ferry landing' }[s.mode], 'transit', s.x, s.y, s.id, undefined, s.mode === 'light_rail' ? 'HBLR Hudson-Bergen Light Rail' : undefined);
for (const p of pois) if (p.landmark || p.cat === 'business') addS(p.name, p.landmark ? 'landmark' : 'place', p.x, p.y, p.id, p.addr, poiAlt.get(p.id));
const seenAddr = new Set();
const inside = (x, y, rings) => pointInRing([x, y], rings[0].reduce((o, v, i, a) => (i % 2 ? o : [...o, [v, a[i + 1]]]), []));
const hostOf = (x, y) => (buildings.find((b) => inside(x, y, b.rings)) ?? parcels.find((p) => p.rings.some((r) => inside(x, y, r))))?.id;
const addAddress = (raw, x, y, ref) => {
  const label = raw?.replace(/\bSt\.?$/, 'Street').replace(/\bPlz$/, 'Plaza');
  const k = label?.toLowerCase();
  if (!k || !/^\d/.test(k) || seenAddr.has(k)) return;
  seenAddr.add(k);
  addS(label, 'address', x, y, ref ?? hostOf(x, y));
};
// Named water, piers and parks that are not already listed as places. The point is one inside both the shape and the area.
const listed = new Set(search.map((s) => s[0].toLowerCase()));
for (const l of landcover) {
  if (!l.name || listed.has(l.name.toLowerCase())) continue;
  const pts = [];
  for (let x = AREA_RECT[0] + 5; x < AREA_RECT[2]; x += 10) for (let y = AREA_RECT[1] + 5; y < AREA_RECT[3]; y += 10)
    if (inside(x, y, l.rings) && !l.rings.slice(1).some((h) => inside(x, y, [h]))) pts.push([x, y]);
  if (!pts.length) continue;
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const [x, y] = pts.reduce((a, c) => (Math.hypot(a[0] - mx, a[1] - my) <= Math.hypot(c[0] - mx, c[1] - my) ? a : c));
  listed.add(l.name.toLowerCase());
  addS(l.name, l.kind === 'pier' || l.kind === 'water' ? 'waterfront' : 'park', x, y, l.id);
}
const bAlt = new Map(bDoc.elements.map((e) => [`${e.type}/${e.id}`, e.tags]));
for (const b of buildings) {
  if (b.name) addS(b.name, 'building', b.c[0], b.c[1], b.id, b.address, altName(bAlt.get(b.osm.id) ?? {}, b.name));
  if (b.addressSource === 'OpenStreetMap') addAddress(b.address, b.c[0], b.c[1], b.id);
}
// Towers that OpenStreetMap maps as parts of one outline have names and addresses of their own.
for (const e of bDoc.elements.filter((x) => !x.tags.building && (x.tags.name || x.tags['addr:housenumber']))) {
  const poly = osmPolys(e)[0];
  if (!poly) continue;
  const [x, y] = ringCentroid(poly[0]);
  const host = buildings.find((b) => inside(x, y, b.rings));
  if (e.tags.name && e.tags.name !== host?.name) addS(e.tags.name, 'building', x, y, host?.id, undefined, altName(e.tags, e.tags.name));
  if (e.tags['addr:street']) addAddress(`${e.tags['addr:housenumber']} ${e.tags['addr:street']}`, x, y, host?.id);
}
for (const e of addrDoc.elements) addAddress(`${e.tags['addr:housenumber']} ${e.tags['addr:street']}`, ...project(e.lon, e.lat));
for (const b of buildings) if (b.addressSource === 'tax lot') addAddress(b.address, b.c[0], b.c[1], b.id);
parcels.forEach((p, i) => { const [x, y] = ringCentroid(parcelPolys[i][0][0]); addAddress(p.address, x, y, p.id); });
const streets = new Map(), streetAlt = new Map();
for (const e of raw('osm_highways.json').elements) { const a = altName(e.tags ?? {}, e.tags?.name); if (e.tags?.name && a) streetAlt.set(e.tags.name, a); }
for (const r of roads) if (r.name && (r.kind === 'road' || r.kind === 'pedestrian')) {
  if (!streets.has(r.name)) streets.set(r.name, []);
  for (let i = 0; i < r.c.length; i += 2) streets.get(r.name).push([r.c[i], r.c[i + 1], r.id]);
}
for (const [name, v] of streets) {
  // jump to the vertex nearest the mean position so the camera lands on the street itself
  const mx = v.reduce((s, p) => s + p[0], 0) / v.length, my = v.reduce((s, p) => s + p[1], 0) / v.length;
  const best = v.reduce((a, b) => (Math.hypot(a[0] - mx, a[1] - my) <= Math.hypot(b[0] - mx, b[1] - my) ? a : b));
  addS(name, 'street', ...best, undefined, streetAlt.get(name));
}
console.log(`  search: ${search.length} entries, ${seenAddr.size} addresses, ${streets.size} streets`);

// ---------------------------------------------------------------- tour
const tour = readJSON(path.join(ROOT, 'layers', 'tour.source.json')).stops.map((s) => {
  const b = buildings.find((q) => q.osm.id === s.osm), l = landcover.find((q) => q.id === `osm-${s.osm.replace('/', '-')}`);
  if (!b && !l) throw new Error(`tour stop ${s.key}: ${s.osm} is not in the baked data`);
  const [x, y] = s.look ? project(s.look[1], s.look[0]) : b.c;
  const blurb = s.blurb.replace('{h}', b ? Math.round(b.h) : '');
  return { key: s.key, title: s.title, blurb, dist: s.dist, heading: s.heading, pitch: s.pitch, x: r1(x), y: r1(y), g: r1(ground(x, y)), anchoredTo: (b || l).id };
});

// ---------------------------------------------------------------- the history walk
const HISTORY = fs.existsSync(path.join(ROOT, 'config', 'history_tour.json')) ? readJSON(path.join(ROOT, 'config', 'history_tour.json')) : null;
let history;
if (HISTORY) {
  const sizes = derived('history_images.json'), { source, returnsUsed, fromRecordedPlaceM, ...monument } = derived('monument.json');
  const picture = (k) => { const { file, page, caption, credit, rights } = HISTORY.pictures[k]; return { file, w: sizes[file][0], h: sizes[file][1], page, caption, credit, rights }; };
  history = {
    checked: HISTORY.checked, monument,
    stops: HISTORY.stops.map((s) => {
      const [x, y] = project(s.stand[1], s.stand[0]), [lx, ly] = project(s.look[1], s.look[0]);
      const b = s.building && buildings.find((q) => q.id === s.building), year = b && parcels.find((p) => p.id === b.parcel)?.yearBuilt;
      if (s.building && !year) throw new Error(`history stop ${s.key}: ${s.building} has no year in the tax record`);
      const fill = (t) => t.replace('{km}', (Math.hypot(lx - x, ly - y) / 1000).toFixed(1)).replace('{year}', year);
      return { key: s.key, title: s.title, years: s.years, x: r1(x), y: r1(y), heading: Math.round((Math.atan2(lx - x, ly - y) * 180 / Math.PI + 360) % 360), up: s.up ?? 0,
        text: s.text.map(fill), unsure: s.unsure, building: s.building, year, pictures: (s.pictures ?? []).map(picture), sources: s.sources.map(([name, url]) => ({ name, url })) };
    }),
  };
  console.log(`  history: ${history.stops.length} stops`);
}

// ---------------------------------------------------------------- the view across the river, and the clock
const skyDocs = (AREA.backdrop?.buildings ?? []).map((_, i) => raw(`osm_skyline_${i + 1}.json`));
const skyline = AREA.backdrop ? buildSkyline(AREA.backdrop.buildings.map((b, i) => ({ ...b, elements: skyDocs[i].elements })), M_PER_LEVEL, new Set(outlines.map(osmKey))) : null, shores = skyline ? buildShore(shoreDoc.elements) : [];
let statue;
if (skyline && AREA.backdrop.statue) {
  const { osm, fort, pedestal, groundToTorch, sizes, moreSizes, ...k } = AREA.backdrop.statue, node = raw('osm_statue.json').elements[0], under = skyline.features.find((f) => f.id === pedestal), walls = skyline.features.find((f) => f.id === fort);
  if (!under || !walls || !(+node.tags.direction >= 0)) throw new Error('The statue needs its fort, its pedestal and a direction in OpenStreetMap');
  const mid = (c) => [0, 1].map((o) => c.filter((_, i) => i % 2 === o).reduce((s, v) => s + v, 0) / (c.length / 2)), ring = Array.from({ length: walls.c.length / 2 }, (_, i) => walls.c.slice(i * 2, i * 2 + 2));
  const [x, y] = mid(under.c);
  statue = { id: osm, x: +x.toFixed(1), y: +y.toFixed(1), base: under.z1, dir: +node.tags.direction, ...k };
  // a fort and a pedestal have no rows of windows
  for (const f of skyline.features) if (pointInRing(mid(f.c), ring)) f.bare = 1;
}
if (skyline) console.log(`  skyline: ${skyline.features.length} of ${skyline.considered} mapped shapes can be seen, ${shores.length} shorelines`);
let clock;
if (AREA.clock) {
  const seen = derived('clock.json'), poi = pois.find((p) => p.id === `osm-${AREA.clock.osm.replace('/', '-')}`);
  if (!poi) throw new Error('the clock in config/area.json is not among the mapped places');
  clock = { id: poi.id, ...Object.fromEntries(['x', 'y', 'ground', 'width', 'top', 'facing'].map((k) => [k, seen[k]])), dial: AREA.clock.dial, minuteHand: AREA.clock.minuteHand, hourHand: AREA.clock.hourHand };
}

// Landmarks a resident photographed: the outlines are in config/local_features.json, in degrees.
const toLocal = (line) => line.flatMap(([lon, lat]) => project(lon, lat)).map((v) => Math.round(v * 100) / 100);
const landmarks = Object.fromEntries((LOCAL.landmarks ?? []).map(({ at, osm, building, line, wall, seats, ...k }) => {
  if (building) {
    const b = buildings.find((q) => q.id === building);
    if (!b) throw new Error(`config/local_features.json landmarks: no building ${building}`);
    return [k.id, { ...k, id: building, ground: b.gnd, line: toLocal(line) }];
  }
  const poi = pois.find((p) => p.id === `osm-${osm.replace('/', '-')}`), [x, y] = toLocal([at]);
  if (!poi) throw new Error(`config/local_features.json landmarks: ${osm} is not among the mapped places`);
  Object.assign(poi, { drawnFrom: k.source, drawnWhy: k.why });
  return [k.id, { ...k, id: poi.id, x, y, ground: poi.g, wall: toLocal(wall), seats: seats.map(toLocal) }];
}));

// What stands along the water at Exchange Place, for src/promenade.ts: every `at` becomes x and y.
const promenade = LOCAL.promenade && (({ posts, seatWalls, paving: pv, planter, walkways, memorial: m, pier, umbrellas, twinLamps, pavilions, furniture: f, playground: q, hand }) => {
  const spot = ({ at, ...k }) => { const [x, y] = toLocal([at]); return { x, y, ...k }; }, xyz = ([lon, lat, z]) => [...toLocal([[lon, lat]]), z];
  const park = landcover.find((l) => l.id === `osm-${pier.osm.replace('/', '-')}`), poi = pois.find((p) => p.id === `osm-${m.osm.replace('/', '-')}`);
  if (!park || !poi) throw new Error('config/local_features.json promenade: the pier or the memorial is not among the mapped places');
  Object.assign(poi, { drawnFrom: m.source, drawnWhy: m.why });
  // panels of brick lie between one band of stone and the next
  const w = pv.band / 2, bands = pv.stretches.flatMap(({ bands: b, brick: [v0, v1] }) => b.map((u) => [u - w, u + w, v0, v1])), panels = pv.stretches.flatMap(({ bands: b, brick: [v0, v1] }) => b.slice(1).map((u, i) => ({ box: [b[i] + w, u - w, v0, v1] })));
  const paving = { axis: toLocal(pv.axis), ring: pv.edge.flat(), bands: bands.map((q) => q.map(r2)), panels: [...panels, ...pv.panels].map((q) => ({ box: q.box.map(r2), ring: q.ring?.flat() })) };
  return {
    paving, planter: { ring: toLocal(planter.ring), top: planter.top },
    posts: posts.at.map(spot), seatWalls: seatWalls.lines.map((l) => ({ line: toLocal(l), bed: seatWalls.bed })).map((q) => { const [ax, ay, bx, by] = paving.axis, l = Math.hypot(bx - ax, by - ay), u = (i) => ((q.line[i] - ax) * (bx - ax) + (q.line[i + 1] - ay) * (by - ay)) / l, [a, b] = [u(0), u(2)], w = seatWalls.wide.find(([p, r]) => p > a - .5 && r < b + .5); return { ...q, ...(w && { wide: [Math.max(0, w[0] - a), Math.min(b - a, w[1] - a), w[2]].map(r2) }) }; }),
    walkways: walkways.map(({ id, roof, columns, top, thick }) => ({ id, roof: toLocal(roof), top, thick, columns: toLocal(columns) })),
    memorial: { stone: spot(m.stone), beams: m.beams.map((b) => ({ ...b, path: b.path.map(xyz) })), poles: m.poles.map(spot), steps: { ...m.steps, line: toLocal(m.steps.line), back: toLocal(m.steps.back), rail: toLocal([m.steps.rail]) } },
    pier: { ring: park.rings[0], middle: toLocal([pier.middle]), along: pier.along }, umbrellas: umbrellas.at.map(spot), twinLamps: twinLamps.at.map(spot),
    pavilions: pavilions.map((p) => {
      const b = buildings.find((o) => o.id === p.building);
      if (!b?.open) throw new Error(`config/local_features.json promenade: ${p.building} is not an open roof`);
      Object.assign(b, { drawn: 'promenade' });
      return { building: b.id, ring: b.rings[0], peak: toLocal([p.peak]), eave: p.eave, top: p.top };
    }),
    tables: toLocal(f.tables), benches: f.benches.map(spot),
    playground: { ring: toLocal(q.ring), fence: toLocal(q.fence), tower: toLocal([q.tower]), turn: q.turn, slide: q.slide.map(xyz), chute: toLocal([q.chute]), small: toLocal([q.small]), planters: q.planters.map(toLocal), pots: toLocal(q.pots) },
    hand: { ...spot(hand), source: undefined, why: undefined },
  };
})(LOCAL.promenade);

// ---------------------------------------------------------------- street life known locally
const life = {
  people: (({ ring, withDogStrollerOrChild: share, ...p }) => ({ ...p, share, ring: ring.flatMap(([lon, lat]) => project(lon, lat)).map(r1) }))(LOCAL.people),
  robots: LOCAL.robots,
  pigs: LOCAL.pigs,
  venues: LOCAL.openFronts.map((v) => {
    const b = buildings.find((o) => o.id === v.building), shop = b?.facade.shops?.find((s) => s.poi === v.poi);
    if (!shop) throw new Error(`${v.id}: no shop front of ${v.poi} on ${v.building}`);
    // the wall the business was matched to, and the way out from it
    const r = pairsOf(b.rings[0]), wall = r.map((p, i) => [p, r[(i + 1) % r.length]]).map(([p, q]) => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [(q[1] - p[1]) / l, (p[0] - q[0]) / l], mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const out = pointInPolygon([mid[0] + n[0] * 0.3, mid[1] + n[1] * 0.3], [r]) ? -1 : 1;
      return { l, n: n.map((k) => k * out), mid, off: Math.abs((shop.x - p[0]) * n[0] + (shop.y - p[1]) * n[1]) + Math.max(0, Math.hypot(shop.x - mid[0], shop.y - mid[1]) - l / 2) };
    }).sort((p, q) => p.off - q.off)[0];
    if (wall.l < v.door.width + 0.6) throw new Error(`${v.id}: the door is wider than the wall`);
    // pavement as far as the mapped sidewalk in front
    const reach = (a) => {
      const x = wall.mid[0] - wall.n[1] * a, y = wall.mid[1] + wall.n[0] * a;
      let best = Infinity;
      for (const s of roads.filter((o) => o.kind === 'sidewalk')) for (let i = 0; i + 3 < s.c.length; i += 2) {
        const [px, py, qx, qy] = s.c.slice(i, i + 4), ex = qx - px, ey = qy - py, det = wall.n[0] * ey - wall.n[1] * ex;
        const d = ((px - x) * ey - (py - y) * ex) / det, t = ((px - x) * wall.n[1] - (py - y) * wall.n[0]) / det;
        if (det && d > 0 && t >= 0 && t <= 1) best = Math.min(best, d - s.w / 2);
      }
      if (best > 6) throw new Error(`${v.id}: no sidewalk in front`);
      return r2(best + 0.12);
    };
    const ends = v.tables.map((t) => t.along), along = [Math.min(-v.door.width / 2, ...ends) - 1.25, Math.max(v.door.width / 2, ...ends) + 1.25].map(r2);
    return { ...v, front: { x: r2(wall.mid[0]), y: r2(wall.mid[1]), nx: Math.round(wall.n[0] * 1e4) / 1e4, ny: Math.round(wall.n[1] * 1e4) / 1e4 }, apron: { along, out: along.map(reach) } };
  }),
};
console.log('  street life', life.venues.map((v) => `${v.name}: ${v.tables.length} tables, ${v.apron.out.join('-')} m to the sidewalk`));

// ---------------------------------------------------------------- things to do, and the boards that list them
const EVENTS = readJSON(path.join(ROOT, 'config', 'events.json')), when = /^\d{4}-\d\d-\d\d$/, hour = /^([01]\d|2[0-3]):[0-5]\d$/;
for (const e of EVENTS.events) {
  const bad = !e.id || !e.title || !e.place || !e.source || !when.test(e.added ?? '') ? 'needs an id, title, place, source and the day it was added'
    : !e.dates?.length || !e.dates.every((d) => when.test(d) && !Number.isNaN(Date.parse(d))) ? 'needs its dates, as 2027-01-09'
      : [e.start, e.end].some((t) => t !== undefined && !hour.test(t)) ? 'has a time that is not like 19:00'
        : e.end && !e.start ? 'has an end but no start' : e.url && !/^https:\/\//.test(e.url) ? 'has a link that is not https' : '';
  if (bad) throw new Error(`config/events.json: ${e.id ?? e.title} ${bad}`);
}
const events = {
  boards: EVENTS.boards.map(({ at, playground, ...b }) => {
    if (b.landmark && !landmarks[b.landmark]) throw new Error(`config/events.json: no landmark ${b.landmark}`);
    if (!at) return b;
    const [x, y] = project(...at), yard = landcover.find((l) => l.id === `osm-${playground.replace('/', '-')}`);
    if (!yard) throw new Error(`config/events.json: ${playground} is not a mapped playground`);
    return { ...b, playground: yard.id, x: r2(x), y: r2(y) };
  }),
  events: EVENTS.events.map((e) => ({ ...e, dates: [...e.dates].sort() })),
};
console.log('  events', events.events.length, 'on', events.boards.length, 'boards');

// ---------------------------------------------------------------- write layers
const W = (name, obj) => writeJSON(path.join(OUT, name), obj);
W('buildings.json', { count: buildings.length, features: buildings });
W('parcels.json', { count: parcels.length, features: parcels });
W('roads.json', { count: roads.length, features: roads });
W('fences.json', { fences });
W('street_life.json', life);
W('events.json', events);
W('curbs.json', { updated: AREA.sources.parking?.updated, page: AREA.sources.parking?.page, zones });
W('landcover.json', { count: landcover.length, features: landcover, waterways: [], docks, courses: AREA.boatCourses ?? [], waterLevel: shore.waterLevel });
W('transit.json', { lines: [], rails, platforms, stations, entrances, ferries, busRoutes, busStops });
W('trees.json', { count: trees.length, features: trees, rows: treeRows });
W('objects.json', { count: objects.length, features: objects });
W('places.json', { neighborhoods, pois, historic: [], clock, landmarks, promenade });
if (skyline) W('skyline.json', { count: skyline.features.length, features: skyline.features, shores, ...(statue ? { statue } : {}) });
W('search.json', search);
W('tour.json', tour);
if (history) W('history.json', history);

Object.assign(counts, {
  buildings: buildings.length,
  buildingsMeasuredHeight: buildings.filter((b) => b.hProv === 'measured').length,
  buildingsEstimatedHeight: buildings.filter((b) => b.hProv === 'estimated').length,
  buildingsVerified: buildings.filter((b) => b.verified).length,
  buildingsStepped: buildings.filter((b) => b.tiers).length,
  buildingsForReview: buildings.filter((b) => b.review).length,
  wallsRecorded: buildings.filter((b) => b.facade.wallSrc !== 'estimated').length,
  storeysRecorded: buildings.filter((b) => b.facade.floorsSrc !== 'estimated').length,
  shopsMapped: buildings.reduce((n, b) => n + (b.facade.shops?.length ?? 0), 0),
  shopfrontsEstimated: buildings.filter((b) => b.facade.shopSrc === 'estimated').length,
  parcels: parcels.length,
  roads: rk.road || 0, sidewalks: rk.sidewalk || 0, crossings: rk.crossing || 0, cycleways: rk.cycleway || 0,
  paths: (rk.path || 0) + (rk.steps || 0) + (rk.pedestrian || 0),
  roadsWithBikeFacility: bikeLaneWays, namedStreets: streets.size,
  landcover: landcover.length, waterBodies: lk.water || 0, piers: lk.pier || 0,
  docks: docks.length, decksMeasured: [...landcover, ...docks].filter((l) => l.deckSrc === 'measured').length, shorePoints: Object.values(shore.grid).reduce((n, l) => n + l.length, 0),
  stops: stations.length + busStops.length, stations: stations.length, busStops: busStops.length, busRoutes: busRoutes.length, pathEntrances: entrances.length, trackPieces: rails.length, platforms: platforms.length, ferryRoutes: ferries.length, canopies: platforms.filter((p) => p.canopy).length,
  trees: trees.length, treesCity: cityCount, treesOsm: trees.length - cityCount, stumpsSkipped: stumps, objects: objects.length,
  historyStops: history?.stops.length ?? 0, groundImagery: 1, skyline: skyline?.features.length ?? 0, ferriesRunning: ferries.filter((f) => f.run).length,
  neighborhoods: neighborhoods.length, pois: pois.length, foodPlaces: Object.keys(LINKS.places).length, foodWebsites: pois.filter((p) => p.linkSrc && p.website).length, foodMenus: pois.filter((p) => p.menu).length, foodClosed: pois.filter((p) => p.closed).length, searchEntries: search.length, searchAddresses: seenAddr.size,
  corrections: corrReport.applied.length, fences: fences.length, openFronts: life.venues.length, eventBoards: events.boards.length, curbZones: zones.length, hydrants: objects.filter((o) => o.kind === 'hydrant').length, events: events.events.length,
});
const osmSnap = fetchedDate(hw), crs = 'Local tangent plane (equirectangular about origin), metres; x east, y north. Heights NAVD88.';
const [hx, hy] = project(AREA.home.lon, AREA.home.lat);
const meta = {
  name: AREA.project, place: AREA.place, municipality: AREA.municipality, state: AREA.state, postal: AREA.postal,
  built: new Date().toISOString(), origin: ORIGIN, bbox: BBOX, home: { x: r1(hx), y: r1(hy), distance: AREA.home.distance, heading: AREA.home.heading, pitch: AREA.home.pitch }, crs, areaKm2: Math.round(areaKm2 * 100) / 100,
  terrain: { file: 'terrain.bin', format: 'int16-le decimetres, row-major from south-west', cell: TCELL, x0: gx0, y0: gy0, w: GW, h: GH, min: tmin, max: tmax },
  heightCounts: hCounts, metresPerStorey: M_PER_LEVEL, omitted, counts,
  linksChecked: LINKS.checked,
  snapshots: { osm: osmSnap, osmBase: hw.osm3s?.timestamp_osm_base, parcels: fetchedDate(parcelsFC), lidar: lidar.flown, trees: AREA.sources.trees.surveyed, imagery: `${AREA.sources.imagery.year}` },
};
W('meta.json', meta);

// ---------------------------------------------------------------- catalog
const layers = [
  {
    id: 'boundary', title: 'Modelled area', file: 'public/data/boundary.json', group: 'Context', source: 'config/area.json', sourceUrl: 'config/area.json', license: 'MIT',
    snapshot: osmSnap, featureCount: 1, provenance: 'illustrative',
    notes: `A ${meta.areaKm2} km² rectangle chosen for this phase. Buildings that cross its edge are drawn whole.`, gaps: 'A project limit, not a neighbourhood or city boundary.',
  },
  {
    id: 'terrain', title: 'Terrain elevation', file: 'public/data/terrain.bin', group: 'Context', source: `${dem.source} (U.S. Geological Survey)`, sourceUrl: dem.url, license: 'Public domain (U.S. Geological Survey)',
    snapshot: lidar.flown, featureCount: GW * GH, provenance: 'measured',
    notes: `Resampled from 1 m to a ${TCELL} m grid. ${tmin} to ${tmax} m, NAVD88.`,
    gaps: 'Bare earth: steps, sea walls and kerbs are smoothed. Open water is the flat level recorded in the source, not a tide. Sea walls, decks on piles and the ground just behind them were missing or smeared, and are replaced from the lidar at ' + counts.shorePoints + ' grid points.',
  },
  {
    id: 'buildings', title: 'Building footprints & heights', file: 'public/data/buildings.json', group: 'Buildings', source: `OpenStreetMap footprints; heights from ${lidar.source}`, sourceUrl: lidar.url.replace('{tile}', lidar.tiles[0]),
    license: 'ODbL-1.0 © OpenStreetMap contributors; lidar public domain (U.S. Geological Survey)', snapshot: lidar.flown, featureCount: buildings.length, provenance: 'measured+estimated', breakdown: hCounts,
    heightMethod: '99th percentile of lidar roof returns minus ground for buildings of 30 m or more, 95th percentile below that. Then the OpenStreetMap height tag, then levels × ' + M_PER_LEVEL + ' m, then a one-storey default.',
    estimated: `Heights from storey counts or the default are estimated. ${M_PER_LEVEL} m per level is the median of measured height over tagged levels here.`,
    notes: `${counts.buildingsStepped} buildings are drawn in measured steps. ${buildings.filter((b) => b.outline).length} missing from OpenStreetMap is drawn from its tax lot. ${counts.buildingsForReview} are flagged for review because the survey missed them, or shows no finished building there. ${omitted.length} outlines are not drawn; meta.json lists them with reasons.`,
    gaps: 'Roofs are drawn flat within each step. Masts and spires thinner than 1% of a roof are left out of the height. Glass roofs return few lidar points: two towers were missed completely and use other heights, and one half built at the time uses its mapped height (see BASELINE.md).',
  },
  {
    id: 'facades', title: 'Building fronts', file: 'public/data/buildings.json', group: 'Buildings', source: 'New Jersey MOD-IV building codes; National Register surveys published by Jersey City; OpenStreetMap materials, storeys and businesses',
    sourceUrl: 'https://www.nj.gov/treasury/taxation/pdf/lpt/modIVmanual.pdf', license: 'ODbL-1.0 © OpenStreetMap contributors; public data of the State of New Jersey; facts only from the National Register forms, on Jersey City\'s open data portal',
    snapshot: fetchedDate(parcelsFC), featureCount: buildings.length, provenance: 'measured+estimated+illustrative', breakdown: { wallsRecorded: counts.wallsRecorded, storeysRecorded: counts.storeysRecorded, shopsMapped: counts.shopsMapped, shopfrontsEstimated: counts.shopfrontsEstimated },
    estimated: 'Where no record exists, the kind of building, wall material and storeys follow the rules in BASELINE.md. Each building stores its source.',
    notes: 'Colours, window sizes, doors, stoops, cornices, shopfront widths and sign designs are illustrative. No photographs were used.',
    gaps: 'The surveys date from 1977 to 1984, and fronts may have changed since. For towers the tax code gives the structure, not the cladding, so most glass walls are estimated.',
  },
  {
    id: 'parcels', title: 'Tax lots', file: 'public/data/parcels.json', group: 'Parcels', source: 'New Jersey Office of GIS, Parcels and MOD-IV Composite', sourceUrl: AREA.sources.parcels.url, license: 'Public data of the State of New Jersey (NJOGIS); credit NJOGIS. Provided as is; not survey data.',
    snapshot: fetchedDate(parcelsFC), featureCount: parcels.length, provenance: 'measured',
    notes: `${parcelsFC.features.length.toLocaleString('en-US')} tax records merged into ${parcels.length} lots. Owner names, mailing addresses, values and sale records are never downloaded.`,
    gaps: 'Tax map lines are not surveys. Class 15F (other exempt) includes tax-abated towers as well as institutions. A lot can hold several buildings but has one year built.',
  },
  {
    id: 'roads', title: 'Streets, sidewalks, crosswalks, paths & bike facilities', file: 'public/data/roads.json', group: 'Streets', source: 'OpenStreetMap highway=*', ...OSM,
    snapshot: osmSnap, featureCount: roads.length, provenance: 'measured+estimated', breakdown: rk,
    estimated: 'Street widths are estimated from class and lane count unless OpenStreetMap has a width.', gaps: 'Clipped to the modelled area. Kerb lines are not mapped.',
  },
  {
    id: 'landcover', title: 'Parks, piers & water', file: 'public/data/landcover.json', group: 'Parks & Water', source: 'OpenStreetMap leisure, landuse, natural and man_made=pier', ...OSM,
    snapshot: osmSnap, featureCount: landcover.length + docks.length, provenance: 'measured+estimated+illustrative', breakdown: { ...lk, docksMappedAsLines: docks.length },
    estimated: `Deck heights are the median lidar return on each pier (${counts.decksMeasured} of ${lk.pier + docks.length}); the rest stand as high as similar docks. Docks mapped as lines have no recorded width: 2.4 m if longer than 45 m, otherwise 1.2 m.`,
    notes: 'Piles, sea wall and deck finishes, ripples and the colour of the water are illustrative.',
    gaps: 'Each pier is one flat level. Floating docks are drawn at the tide of the survey day. Railings are not mapped. The water has no depth or tide.',
  },
  {
    id: 'curbs', title: 'Parking rules', file: 'public/data/curbs.json', group: 'Streets', source: 'City of Jersey City open data, Parking Zones; state law N.J.S.A. 39:4-138; crosswalks and hydrants from OpenStreetMap, and hydrants a resident recorded',
    sourceUrl: AREA.sources.parking.page, license: 'Zones: ODC-BY 1.0 (City of Jersey City). Crosswalks and hydrants: ODbL 1.0 (OpenStreetMap contributors)', snapshot: AREA.sources.parking.updated, featureCount: zones.length, provenance: 'measured+estimated', breakdown: { hydrants: counts.hydrants },
    notes: 'Zones, limits and hours are the city\'s. Where a rule about corners, crosswalks and hydrants reaches is worked out from the map, so it is estimated.',
    gaps: `The zones were last updated on ${AREA.sources.parking.updated}. Street cleaning, meters, loading zones, disabled spaces, stop signs, most driveways and temporary signs are not in it, and few hydrants are mapped. A curb is never shown as legal. The sign on the street decides.`,
  }, {
    id: 'fences', title: 'Waterfront fences', file: 'public/data/fences.json', group: 'Parks & Water', source: 'Local knowledge, entered in config/local_features.json; line follows the OpenStreetMap shoreline', ...OSM,
    snapshot: fences.map((f) => f.date).sort().at(-1), featureCount: fences.length, provenance: 'community-verified+estimated+illustrative',
    estimated: 'Heights are as described, not measured. The line is drawn 0.3 m inside the mapped shoreline.',
    notes: 'Pickets, rails, posts and colour are illustrative. Openings are placed where a mapped dock or path meets the shore.',
    gaps: 'Only fences someone has described are drawn, so there are none in the boatyards or Liberty State Park. The real gates may be elsewhere, and on rocky banks the real line may be farther from the water.',
  },
  {
    id: 'street_life', title: 'People, robots & open fronts', file: 'public/data/street_life.json', group: 'Context', source: 'Local knowledge, entered in config/local_features.json; fronts stand on OpenStreetMap outlines and people keep to its sidewalks', ...OSM,
    snapshot: [life.people, life.robots, life.pigs, ...life.venues].map((v) => v.date).sort().at(-1), featureCount: life.venues.length, provenance: 'community-verified+illustrative',
    notes: `The people, dogs and strollers are illustrative: nobody shown is real, and how many are out is made up. A resident says about ${life.people.share * 100}% of people walking in ${life.people.area} have a dog, a stroller or a young child, and the model keeps to that. ${life.robots.note} Their number and habits are made up. ${life.pigs.note} Made up: ${life.pigs.illustrative}. For open fronts, only what the config file describes is known; ${LOCAL.openFronts.map((v) => v.illustrative).join('; ')} are illustrative.`,
    gaps: `There is no count of pedestrians. ${life.people.area} is taken as ${life.people.areaWhy}. The share elsewhere (${life.people.elsewhere * 100}%) is made up.`,
  },
  {
    id: 'imagery', title: 'Ground imagery', file: 'public/data/ground_ortho.jpg', group: 'Context', source: 'State of New Jersey 2025 orthoimagery (NJ Office of Information Technology, Office of GIS)', sourceUrl: AREA.sources.imagery.page, license: 'Public, redistribution allowed with credit to NJOGIS; altered copies must say so',
    snapshot: String(AREA.sources.imagery.year), featureCount: 1, provenance: 'measured+illustrative',
    notes: 'Altered from the original: resampled to about 0.5 m, shadows softened and colours balanced. Parks are tinted green because the photo was taken before leaf-out.',
    gaps: 'Parked cars, shadows and construction sites are those of the day it was flown. It looks soft from close up.',
  },
  {
    id: 'transit', title: 'PATH, Light Rail, buses & ferries', file: 'public/data/transit.json', group: 'Transit', source: 'OpenStreetMap railway, public_transport and route relations', ...OSM,
    snapshot: osmSnap, featureCount: stations.length + busStops.length + entrances.length + rails.length + platforms.length, provenance: 'measured+estimated+illustrative',
    breakdown: { stationsAndLandings: stations.length, pathEntrances: entrances.length, trackPieces: rails.length, platforms: platforms.length, busStops: busStops.length, busRoutes: busRoutes.length, ferryRoutes: ferries.length },
    estimated: 'A bus stop lists the routes mapped within 14 m of it. Platforms are drawn 33 cm above the rail, as for low-floor trams; a resident confirms about a foot at Exchange Place. The slope at each end is illustrative. Paved track ends where the 2025 aerial shows ties begin; what it is paved with at Marin Boulevard and Harborside is not known, so it is drawn as concrete.',
    notes: 'Canopies are mapped outlines at their lidar height. Along Essex and Hudson Streets the rails are set in cobblestones, as a resident says and OpenStreetMap tags on Essex Street; the size and colour of the stones are illustrative. Posts, shelters, benches, signs, wires, poles, entrance designs and the trams, inside and out, are illustrative. The trams run to no timetable. Ferries follow mapped routes, but their design, speed and times are illustrative. Boats at the docks and on the river are illustrative: nobody has recorded which boats are there.',
    gaps: 'PATH platforms and tunnels are underground and shown only as a line on the map. Five PATH entrances are inside buildings and are not drawn.',
  },
  ...(!skyline ? [] : [{
    id: 'skyline', title: `${AREA.backdrop.name} skyline & far shores`, file: 'public/data/skyline.json', group: 'Context', source: 'OpenStreetMap building, building:part and natural=coastline', ...OSM,
    snapshot: fetchedDate(skyDocs[0]), featureCount: skyline.features.length, provenance: 'measured+estimated+illustrative', breakdown: { considered: skyline.considered, estimatedHeights: skyline.features.filter((f) => f.est).length, steppedBuildings: skyline.stepped, shorelines: shores.length },
    notes: `Outlines, heights and roof shapes are as mapped by volunteers. ${AREA.backdrop.buildings.map((b) => `${b.name}: ${b.minHeight} m and taller${b.levels ? `, where OpenStreetMap has no height its floor count × ${M_PER_LEVEL} m (estimated)` : ''}`).join('; ')}.${statue ? ` The Statue of Liberty stands on her mapped pedestal and faces the mapped way; her height, head, arm, tablet and torch have the National Park Service's published sizes (${AREA.backdrop.statue.sizes}), and the rest of the figure is illustrative.` : ''} Windows, lights, haze and any colour OpenStreetMap does not record are illustrative.`,
    gaps: `Far land is drawn flat, so buildings on high ground stand a little too low. Shapes hidden from every viewpoint in config/area.json are left out. Nothing outside the modelled area can be opened. Newport and Hoboken show only buildings with a recorded height or floor count, so many are missing, Hoboken Terminal among them. Liberty State Park and Brooklyn are bare land.`,
  }]),
  {
    id: 'trees', title: 'Trees', file: 'public/data/trees.json', group: 'Trees', source: 'Jersey City Office of Sustainability tree inventory; OpenStreetMap natural=tree', sourceUrl: AREA.sources.trees.page, license: 'City inventory: Jersey City open data, reuse allowed with credit under the portal\'s general terms (the dataset names no license of its own); OpenStreetMap trees: ODbL-1.0 © OpenStreetMap contributors',
    snapshot: AREA.sources.trees.surveyed, featureCount: trees.length, provenance: 'measured+illustrative', breakdown: { city: cityCount, openStreetMap: trees.length - cityCount, stumpsSkipped: stumps },
    notes: `Position, species, trunk width and condition are as surveyed, except that ${ashore} mapped just outside the shoreline ${ashore === 1 ? 'is' : 'are'} drawn 1 m inside it (estimated). Crown shape, size and leaf colour are illustrative. OpenStreetMap trees closer than 4 m to a city tree are dropped. Surveyor names and comments are never downloaded.`,
    gaps: 'The city surveyed street trees in 2020 and 2021. Later planting and removal are not shown, and many park and private trees are missing.',
  },
  {
    id: 'objects', title: 'Street furniture', file: 'public/data/objects.json', group: 'Streets', source: 'OpenStreetMap highway, amenity and emergency tags', ...OSM,
    snapshot: osmSnap, featureCount: objects.length, provenance: 'measured+illustrative', breakdown: count(objects, (o) => o.kind),
    notes: 'Only mapped items are drawn. Their designs are illustrative.', gaps: 'Mapping is uneven: some blocks have every bench and others none. Street lights are mostly unmapped.',
  },
  {
    id: 'places', title: 'Neighbourhood names & landmarks', file: 'public/data/places.json', group: 'Landmarks', source: 'OpenStreetMap place=* and named points of interest; businesses from Overture Maps, each confirmed by a resident', ...OSM,
    notes: `${LOCAL.places.filter((p) => /^Overture/.test(p.source)).length} businesses were found in Overture Maps places (overturemaps.org; CDLA-Permissive-2.0, with parts under Apache-2.0 and CC0-1.0). Names and addresses only.`,
    snapshot: fetchedDate(placesDoc), featureCount: neighborhoods.length + pois.length, provenance: 'measured', breakdown: { foodPlaces: counts.foodPlaces, websites: counts.foodWebsites, menus: counts.foodMenus, reportedClosed: counts.foodClosed }, linksChecked: LINKS.checked,
    gaps: `Names and businesses are as mapped by volunteers and can be out of date. Restaurant websites and menus were looked up on ${LINKS.checked} (config/food_links.json); links can go dead, and not every place has one.`,
  },
  ...(!history ? [] : [{
    id: 'history', title: 'History walk', file: 'public/data/history.json', group: 'Landmarks', source: 'Written for this project from the sources listed at each stop: the Historic American Engineering Record, the FBI, the American Battlefield Trust, the Historic Paulus Hook Association, historical markers and Wikipedia. Pictures: Library of Congress; Wikimedia Commons',
    sourceUrl: 'config/history_tour.json', license: 'Text: MIT. Pictures: public domain, or no known restrictions on publication, as stated at each one',
    snapshot: HISTORY.checked, featureCount: history.stops.length, provenance: 'measured+illustrative', breakdown: { stops: history.stops.length, pictures: history.stops.reduce((n, s) => n + s.pictures.length, 0) },
    notes: `The battle monument is not in OpenStreetMap. Its place, height (${history.monument.height} m with its base) and taper are measured from lidar; its base and finish are illustrative. Routes follow mapped sidewalks, paths and streets, and cross short gaps in the map where nothing is in the way. Pictures are cropped and made smaller, never retouched.`,
    gaps: 'Nine stops, not a full history. Where the sources disagree on a date or a number, the stop says so. Secondary sources were not checked against original documents. Published accounts give the monument as 25 feet (7.6 m), less than the lidar shows.',
  }]),
  {
    id: 'events', title: 'Things to do', file: 'public/data/events.json', group: 'Community', source: 'Events named by residents or announced by their organizers, each with its own source', sourceUrl: 'config/events.json', license: 'Dates, places and links only; no organizer text or pictures are copied',
    snapshot: EVENTS.events.map((e) => e.added).sort().at(-1) ?? osmSnap, featureCount: events.events.length, provenance: 'community-verified+illustrative',
    notes: 'The boards are illustrative: the station billboard really shows advertising, and the playground has no such board. Events follow the real date, not the model\'s clock, and leave the board when they are over.',
    gaps: 'A short list chosen by hand, not a calendar of everything on. Changes and cancellations are not followed.',
  },
  {
    id: 'addresses', title: 'Address search', file: 'public/data/search.json', group: 'Search', source: 'OpenStreetMap addresses; NJOGIS tax lot locations', sourceUrl: OSM.sourceUrl, license: 'ODbL-1.0 © OpenStreetMap contributors; NJOGIS public data',
    snapshot: fetchedDate(addrDoc), featureCount: seenAddr.size, provenance: 'measured', gaps: 'Unit numbers are not included. A tax lot address can stand for a whole block. An address point opens the building or tax lot it falls in.',
  },
  {
    id: 'corrections', title: 'Community corrections', file: 'public/data/corrections_applied.json', group: 'Community', source: 'corrections/*.json in this repository', sourceUrl: 'corrections/README.md', license: 'CC0-1.0 or as stated by the contributor (see CONTRIBUTING.md)',
    snapshot: osmSnap, featureCount: corrReport.applied.length, provenance: 'community-verified', gaps: corrReport.applied.length ? 'One resident\'s first pass over the restaurants of Paulus Hook. Places nobody has reported on can still be out of date.' : 'None yet.',
  },
].map((l) => ({ ...l, crs }));
const catalogDoc = { generated: meta.built, project: AREA.project, counts, layers };
writeJSON(path.join(ROOT, 'layers', 'catalog.json'), catalogDoc, true);
W('catalog.json', catalogDoc);
console.log(counts);
