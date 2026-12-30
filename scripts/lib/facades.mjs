// What each building's front looks like, and how we know.
//
// Recorded facts come first: OpenStreetMap materials and storeys, the National
// Register surveys in config/historic_inventory.json, and the building code in
// the tax record. Gaps are filled by the rules below and marked "estimated".
// Colours, window sizes, doors, stoops and cornices are always illustrative.

const hash01 = (id, salt) => { let h = 2166136261; for (const c of id + salt) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 13; h = Math.imul(h, 1540483477); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
const pick = (id, salt, list) => list[Math.floor(hash01(id, salt) * list.length)];

export const KINDS = {
  rowhouse: 'Rowhouse', tenement: 'Walk-up apartments', apartment: 'Prewar apartments', loft: 'Prewar loft or office', townhouse: 'Modern townhouse',
  midrise: 'Modern mid-rise', slab: 'Postwar tower', homes: 'Glass residential tower', glass: 'Glass office tower', office: 'Office block',
  civic: 'Civic building', church: 'Place of worship', garage: 'Garage', shop: 'Single-storey shop', shed: 'Small structure',
};
export const WALLS = { brick: 'Brick', brownstone: 'Brownstone', stone: 'Stone', stucco: 'Stucco or painted plaster', siding: 'Siding on a wood frame', concrete: 'Concrete', panel: 'Metal panels', glass: 'Glass', metal: 'Metal' };

/** Typical floor-to-floor height by kind, used only when no storey count is on record. */
const FLOOR_M = { rowhouse: 3.3, tenement: 3.2, apartment: 3.2, loft: 4, townhouse: 3, midrise: 3.2, slab: 3, homes: 3.1, glass: 4.2, office: 4, civic: 4.2, church: 6, garage: 3.2, shop: 4, shed: 4 };

/** Exterior structural codes from the New Jersey MOD-IV User Manual (October 2018), page 18. */
const CODES = { B: 'brick', F: 'siding', W: 'siding', AL: 'siding', CB: 'concrete', RC: 'concrete', S: 'stucco', ST: 'stone', SS: 'metal', M: 'metal' };

/** Read storeys and structure from a tax building code such as "3S-BT-B-D-4U-H". */
export function readTaxCode(desc) {
  const out = {};
  const u = desc?.match(/(\d+)U/);
  if (u) out.units = +u[1];
  const m = desc?.match(/^(\d{1,2}(?:\.5)?)S(?![a-z])/i);
  if (!m) return out;
  out.floors = Math.floor(+m[1]);
  let rest = desc.slice(m[0].length);
  if (/^[-+&]*BT\b/.test(rest)) { out.basement = true; rest = rest.replace(/^[-+&]*BT/, ''); }
  const mat = rest.match(/^[-\s]*(B\s*[&+]\s*F|F\s*[&+]\s*B|RC|CB|AL|SS|ST|B|F|M|W|S)(?=$|[-\s&+.])/);
  if (mat) {
    const mixed = /[&+]/.test(mat[1]);
    out.code = mixed ? 'B' : mat[1];
    out.wall = CODES[out.code];
    out.mixed = mixed;
  }
  return out;
}

/** Expand "162-170,172" into the street numbers it covers. */
function numbers(spec) {
  return spec.split(',').flatMap((s) => {
    const r = s.trim().match(/^(\d+)-(\d+)$/);
    if (!r) return [s.trim()];
    const out = [];
    for (let n = +r[1]; n <= +r[2]; n += 2) out.push(String(n));
    return out;
  });
}
/** Address → merged survey facts; later, more specific rows add to earlier ones. */
export function readInventory(doc) {
  const at = new Map();
  for (const [src, street, spec, facts] of doc.rows) {
    if (!doc.sources[src]) throw new Error(`historic inventory: unknown source ${src}`);
    for (const n of numbers(spec)) { const k = `${n} ${street}`.toLowerCase(); at.set(k, { ...at.get(k), ...facts, src }); }
  }
  return at;
}

const BRICK = ['#8e4634', '#98503a', '#84402f', '#a05a42', '#7b3d30', '#93493c'];
const PALETTE = {
  brick: BRICK, brownstone: ['#75503f', '#6d4a3b', '#7d5846'], stone: ['#b9b1a2', '#a9a59c', '#c4bba8'],
  stucco: ['#cfc4ae', '#bfb7a8', '#d8d0c0', '#a9aaa6', '#c9b79a'], siding: ['#d5d2c8', '#b9c2c4', '#a9b0a2', '#d9cfb8', '#8f9ba3', '#c2b4a4'],
  concrete: ['#b3aea4', '#c0bab0', '#a6a29b'], glass: ['#6f8d9c', '#7f9ba6', '#5f7f92', '#86a0a4'], metal: ['#8d9499', '#a3a7a8'],
};
const MODERN_BRICK = ['#8f5a45', '#a4765a', '#7d4c3f', '#b08a6c', '#6e4a40'];

/**
 * b: baked building. ctx: { tax, sharedLot, mainOnLot, survey, faces, shops }.
 * Returns the facade record stored on the building.
 */
export function describeFacade(b, ctx) {
  const tax = readTaxCode(ctx.taxCode), desc = ctx.taxCode ?? '';
  const year = b.yearBuilt, survey = ctx.survey && !(year > ctx.sources[ctx.survey.src].year) ? ctx.survey : undefined;
  const cite = (s) => ctx.sources[s.src].label;
  const h = b.h, area = b.footprintM2, id = b.id;
  const units = tax.units ?? 0, homes = b.use === 'residential' || b.use === 'multifamily' || units > 0 || desc === 'COMMON AREA'; // the shared parts of a condominium
  const f = {};
  const set = (key, value, src, why) => { f[key] = value; f[`${key}Src`] = src; f[`${key}Why`] = why; };

  // ---- storeys on record, kept only when they fit the measured height
  // A lot's code describes its main building, so smaller buildings behind it do not inherit it.
  const lotCode = ctx.mainOnLot ? tax : {};
  const fits = (n, lo = 2.6) => n > 0 && h / n >= lo && h / n <= 6.3;
  let floors, floorsSrc, floorsWhy;
  if (b.stories > 0) [floors, floorsSrc, floorsWhy] = [b.stories, 'verified', 'community correction'];
  else if (fits(lotCode.floors)) [floors, floorsSrc, floorsWhy] = [lotCode.floors, 'measured', `tax record code ${desc}`];
  else if (fits(b.osm.levels)) [floors, floorsSrc, floorsWhy] = [b.osm.levels, 'measured', 'OpenStreetMap building:levels'];
  else if (survey && fits(survey.floors)) [floors, floorsSrc, floorsWhy] = [survey.floors, 'measured', cite(survey)];

  // ---- kind of building
  const old = year ? year < 1945 : h < 26 && area < 700;
  const age = year ? `built ${year}` : 'no year on record';
  const n = floors ?? Math.max(1, Math.round(h / 3.4));
  const est = (k, why) => set('kind', k, 'estimated', why);
  const typeKind = { A: 'rowhouse', B: 'rowhouse', C: 'tenement' };
  if (survey?.type) { set('kind', typeKind[survey.type], 'measured', cite(survey)); f.style = { A: 'greek', B: 'italianate', C: 'tenement' }[survey.type]; }
  else if (survey?.kind) set('kind', survey.kind, 'measured', cite(survey));
  else if (/^(church|cathedral|chapel|synagogue|mosque)$/.test(b.type)) set('kind', 'church', 'measured', `OpenStreetMap building=${b.type}`);
  else if (/^(CHURCH|S?YNOGOGUE)/.test(desc) && ctx.mainOnLot && !/school|prep|rectory/i.test(b.name ?? '')) set('kind', 'church', 'measured', `tax record: ${desc}`);
  else if (/^(parking|garage)$/.test(b.type)) set('kind', 'garage', 'measured', `OpenStreetMap building=${b.type}`);
  else if (/GARAGE|^\d+S-(B|F)-G$/.test(desc) && h < 8) set('kind', 'garage', 'measured', `tax record: ${desc}`);
  else if (h < 4.6 && area < 130 || area < 30 || !b.use && h < 7) est('shed', 'small or low, with no stated use');
  else if (b.use === 'civic' || b.use === 'transport') est('civic', `${b.useSource}`);
  else if (h >= 35 || n >= 10) {
    if (old) est(homes ? 'apartment' : 'loft', `${n} storeys, ${age}`);
    else if (/HOTEL|HOTE$|\dRM/.test(desc) || b.type === 'hotel' || /\b(inn|hotel|hyatt|hilton)\b/i.test(b.name ?? '')) est(year >= 2000 ? 'homes' : 'midrise', `hotel, ${age}`);
    else if (!homes && !year && lotCode.code === 'B') est('loft', `offices recorded as brick, ${age}`);
    else if (homes) est(year < 1985 ? 'slab' : year < 2004 ? 'midrise' : 'homes', `homes, ${Math.round(h)} m tall, ${age}`);
    else est(b.osm.material === 'glass' || year >= 1995 ? 'glass' : 'office', `offices, ${Math.round(h)} m tall, ${age}`);
  } else if (n <= 1 && h < 8 && !homes) est(b.use === 'industrial' ? 'garage' : 'shop', `one storey, ${b.use ?? 'use not recorded'}`);
  else if (old) {
    if (b.use === 'industrial' || area > 700 || (!homes && area > 330)) est('loft', `${Math.round(area)} m² footprint, ${age}`);
    else if (area > 350 && n >= 4) est('apartment', `${n} storeys, ${Math.round(area)} m² footprint, ${age}`);
    else if (n >= 5 || (n >= 4 && units >= 5)) est('tenement', `${n} storeys${units ? `, ${units} homes` : ''}, ${age}`);
    else est('rowhouse', `${n} storeys, ${Math.round(area)} m² footprint, ${age}`);
  } else if (homes && h < 16 && area < 260) est('townhouse', `${n} storeys, ${age}`);
  else if (!homes && b.use === 'commercial') est(year >= 1995 && h > 20 ? 'glass' : 'office', `commercial, ${age}`);
  else est('midrise', `${Math.round(h)} m tall, ${age}`);
  const kind = f.kind;
  if (kind === 'rowhouse' || kind === 'tenement') f.style ??= kind === 'tenement' ? 'tenement' : year && year < 1850 ? 'greek' : 'italianate';

  if (!floors) {
    floors = Math.max(1, Math.round((h - (kind === 'rowhouse' ? 1.6 : 0.6)) / FLOOR_M[kind]));
    [floorsSrc, floorsWhy] = ['estimated', `height ÷ ${FLOOR_M[kind]} m, typical for this kind`];
  }
  if (kind === 'church' || kind === 'shed') { floors = 1; floorsSrc = 'estimated'; floorsWhy = 'drawn as one tall storey'; }
  set('floors', floors, floorsSrc, floorsWhy);
  // A raised basement needs a record of a basement and enough height left over for it.
  if (kind === 'rowhouse' && h - floors * 3 > 1.6 && (survey?.type || lotCode.basement)) f.basement = true;

  // ---- wall finish
  const tall = h >= 35;
  const lotNote = ctx.sharedLot ? ', for the main building on the lot' : '';
  const say = (w) => Object.keys(WALLS).find((k) => w?.toLowerCase().includes(k));
  if (say(b.facadeMaterial)) set('wall', say(b.facadeMaterial), 'verified', 'community correction');
  else if (say(b.osm.material)) set('wall', say(b.osm.material), 'measured', 'OpenStreetMap building:material');
  else if (survey?.wall) set('wall', survey.wall, 'measured', cite(survey));
  else if (lotCode.wall && (!tall || lotCode.wall === 'brick')) set('wall', lotCode.wall, 'measured', `tax record code ${desc}${lotCode.mixed ? ' (brick and frame; the street front is drawn as brick)' : ''}${lotNote}`);
  else {
    let w = { glass: 'glass', homes: 'glass', office: 'stone', garage: 'concrete', shed: 'concrete' }[kind] ?? 'brick';
    if (kind === 'office' && lotCode.wall === 'concrete') w = 'concrete';
    if (desc === 'CITY HALL') w = 'stone';
    const structure = lotCode.wall ? `; the tax record gives only the structure, code ${lotCode.code}` : '';
    set('wall', w, 'estimated', `usual for this kind of building${structure}`);
  }

  // ---- illustrative colour
  const hex = b.facadeColour?.match(/#[0-9a-f]{6}/i)?.[0];
  f.colour = hex ?? (f.wall === 'brick' && !old ? pick(id, 'c', MODERN_BRICK) : pick(id, 'c', PALETTE[f.wall]));
  f.colourSrc = hex ? 'verified' : 'illustrative';

  // ---- which walls face a street, and shopfronts on them
  if (ctx.faces.length) f.faces = ctx.faces;
  if (ctx.shops.length) { f.shops = ctx.shops; f.shopSrc = ctx.shops.every((s) => s.local) ? 'verified' : 'measured'; }
  else if (ctx.faces.length && b.parcelClass === 'Commercial' && ['rowhouse', 'tenement', 'shop'].includes(kind) && b.use === 'commercial') f.shopSrc = 'estimated';
  return f;
}
