// Reuse the town-clipped, projected OSM ways, including corrected widths.
import fs from 'node:fs';
import { ORIGIN, project } from './lib/geo.mjs';
import { writeJSON } from './lib/fetchers.mjs';

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const meta = read('public/data/meta.json');
if (meta.origin.lat !== ORIGIN.lat || meta.origin.lon !== ORIGIN.lon) throw Error('Projection mismatch');
const features = [];
function classify(text) {
  if (/permit/i.test(text)) return 'permit';
  if (/metered/i.test(text)) return 'metered';
  if (/\d+-(hr|min)/i.test(text)) return 'time_limited';
  if (/loading|HC Space|Taxi|Bus Stop|School Bus/i.test(text)) return 'loading';
  if (/no parking/i.test(text)) return 'no_parking';
  if (/private/i.test(text)) return 'private';
  if (/public parking/i.test(text)) return 'public';
  return 'other';
}
const flat = points => points.flatMap(([lon, lat]) => project(lon, lat).map(n => Math.round(n * 100) / 100));
const files = ['onstreet', 'offstreet', 'meters', 'lots'];
for (const dataset of files) {
  const file = 'data/raw/brookline_parking_' + dataset + '.geojson';
  for (const { geometry: g, properties: p } of read(file).features) {
    const meter = dataset === 'meters', lot = dataset === 'lots';
    const polygons = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    const rings = polygons.map(poly => poly.map(flat));
    const c = rings[0]?.[0] ?? flat(meter ? [g.coordinates] : g.coordinates);
    features.push({
      id: 'parking-' + dataset + '-' + p.OBJECTID, dataset, source: 'Town of Brookline Parking GIS · ' + dataset,
      kind: meter ? 'metered' : lot ? 'public_lot' : classify(p.Regulations),
      regulations: p.Regulations, inventory: p.Inventory ?? p.NUM_SPACE, location: p.Loc_ID ?? p.METERID ?? p.LOT_NUM,
      description: p.Description ?? p.NAME ?? p.BLOCK, rate: p.RATEDESC, limit: p.TIME_LIMIT, lengthFt: p.Length_ft,
      c, rings: rings.length ? rings : undefined,
    });
  }
}
const osm = read('data/raw/osm_highways.json');
const tags = new Map(osm.elements.map(e => ['osm-way-' + e.id, e.tags]));
for (const r of read('public/data/roads.json').features) {
  const t = tags.get(r.id);
  if (!t || r.kind !== 'road') continue;
  for (const side of ['left', 'right']) {
    const key = 'parking:' + side;
    const k = key in t ? key : 'parking:both';
    if (!['yes', 'street_side', 'lane', 'no'].includes(t[k])) continue;
    const orientation = (key + ':orientation') in t ? key + ':orientation' : 'parking:both:orientation';
    const sign = (side === 'left' ? 1 : -1) * (t.oneway === '-1' ? -1 : 1);
    const c = [];
    for (let i = 0; i < r.c.length; i += 2) {
      const a = Math.max(0, i - 2), b = Math.min(i + 2, r.c.length - 2);
      const dx = r.c[b] - r.c[a], dy = r.c[b + 1] - r.c[a + 1];
      const scale = sign * (r.w / 2 - .25) / (Math.hypot(dx, dy) || 1);
      c.push(+(r.c[i] - dy * scale).toFixed(2), +(r.c[i + 1] + dx * scale).toFixed(2));
    }
    features.push({ id: 'parking-' + r.id + '-' + side, dataset: 'osm', road: r.id, side: sign,
      source: '© OpenStreetMap contributors · way ' + r.id.slice(8), description: r.name,
      kind: t[k] === 'no' ? 'no_parking' : 'osm_lane', c,
      tag: k + '=' + t[k] + (t[orientation] ? ', ' + orientation + '=' + t[orientation] : '') });
  }
}
const counts = {};
for (const f of features) counts[f.kind] = (counts[f.kind] || 0) + 1;
writeJSON('public/data/parking.json', { count: features.length, counts, features });
const catalog = read('layers/catalog.json');
catalog.layers = catalog.layers.filter(l => l.id !== 'parking');
catalog.layers.push({
  id: 'parking', title: 'Parking & zones', group: 'Streets', file: 'public/data/parking.json',
  source: 'Town of Brookline Parking GIS (on-street, off-street, meters, public lots) and © OpenStreetMap contributors',
  sourceUrl: 'https://services1.arcgis.com/Oknk0tvfHOElpgGU/arcgis/rest/services/ ; https://www.openstreetmap.org/copyright',
  license: 'Town GIS public records (no license in extract) · OSM ODbL',
  snapshot: 'Town local extract (publication date unspecified), OSM ' + osm.osm3s.timestamp_osm_base,
  featureCount: features.length, breakdown: counts, provenance: 'Measured records and tags, estimated curb offsets, illustrative cars and markings',
  gaps: 'Incomplete coverage. Mixed restrictions retain original text. Check posted signs. Occupancy is illustrative, not live.',
});
writeJSON('layers/catalog.json', catalog, true);
writeJSON('public/data/catalog.json', catalog);
console.log('Parking records', features.length, counts);
