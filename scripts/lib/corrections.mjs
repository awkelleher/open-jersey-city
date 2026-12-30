// Community corrections: load corrections/*.json and apply them on top of the
// baseline layers. Shared by build_layers.mjs and check_project.mjs.

import fs from 'node:fs';
import path from 'node:path';

/** Which layer a target id belongs to, by prefix. */
export function layerForId(id) {
  if (id.startsWith('bldg-')) return 'buildings';
  if (id.startsWith('parcel-')) return 'parcels';
  if (id.startsWith('tree-')) return 'trees';
  if (id.startsWith('stop-')) return 'stops';
  if (id.startsWith('osm-way-')) return 'roads';
  if (id.startsWith('osm-node-') || id.startsWith('local-')) return 'pois';
  return null;
}

/**
 * Editable fields per layer. Keys are the names contributors write in a
 * correction file; values are the property they set on the baked feature.
 */
export const EDITABLE = {
  buildings: {
    name: 'name', height_m: 'h', stories: 'stories', address: 'address', use: 'use', year_built: 'yearBuilt',
    facade_material: 'facadeMaterial', facade_colour: 'facadeColour', roof_shape: 'roofShape', roof_colour: 'roofColour', storefront_name: 'storefrontName', historic_note: 'historicNote',
  },
  parcels: { address: 'address', historic_note: 'historicNote', note: 'note' },
  trees: { common_name: 'common', scientific_name: 'sci', dbh_in: 'dbh', condition: 'condition', planted: 'planted', note: 'note' },
  roads: { name: 'name', bike: 'bike', width_m: 'w', surface: 'surface', note: 'note' },
  stops: { name: 'name', wheelchair: 'wheelchair', note: 'note' },
  pois: { name: 'name', address: 'addr', closed: 'closed', note: 'note', website: 'website' },
};

const TYPES = {
  h: 'number', stories: 'number', yearBuilt: 'number', dbh: 'number', planted: 'number', w: 'number', wheelchair: 'boolean',
};

export const REQUIRED = ['id', 'target', 'set', 'source', 'date'];
export const METHODS = ['field-observation', 'photo', 'documentary', 'permit', 'measurement', 'local-knowledge'];

export function loadCorrections(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).sort()) {
    if (!f.endsWith('.json') || f === 'schema.json') continue;
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const c of j.corrections || []) out.push({ ...c, _file: `corrections/${f}` });
  }
  return out;
}

/** Validate one correction (structure only). Returns an array of error strings. */
export function validateCorrection(c) {
  const errs = [];
  for (const k of REQUIRED) if (c[k] == null || c[k] === '') errs.push(`${c._file} ${c.id || '?'}: missing "${k}"`);
  if (c.date && !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) errs.push(`${c._file} ${c.id}: date must be YYYY-MM-DD`);
  if (c.method && !METHODS.includes(c.method)) errs.push(`${c._file} ${c.id}: method must be one of ${METHODS.join(', ')}`);
  if (c.photo && !/^(evidence\/|https?:\/\/)/.test(c.photo)) errs.push(`${c._file} ${c.id}: photo must be a path under evidence/ or a URL`);
  const layer = c.target && layerForId(c.target);
  if (c.target && !layer) errs.push(`${c._file} ${c.id}: unknown target id prefix "${c.target}"`);
  if (layer && c.set && typeof c.set === 'object') {
    for (const [k, v] of Object.entries(c.set)) {
      const prop = EDITABLE[layer]?.[k];
      if (!prop) errs.push(`${c._file} ${c.id}: field "${k}" is not editable on ${layer} (allowed: ${Object.keys(EDITABLE[layer] || {}).join(', ')})`);
      else if (TYPES[prop] && typeof v !== TYPES[prop]) errs.push(`${c._file} ${c.id}: field "${k}" must be a ${TYPES[prop]}`);
    }
  }
  return errs;
}

/**
 * Apply corrections in file/array order (later wins). Mutates features:
 * sets the corrected properties, keeps the baseline value in `baseline`,
 * flags `verified: true`, and attaches the correction records.
 */
export function applyCorrections(corrections, layers) {
  const index = new Map();
  const map = { buildings: layers.buildings, parcels: layers.parcels, trees: layers.trees, roads: layers.roads, stops: [...(layers.stations || []), ...(layers.busStops || [])], pois: layers.pois };
  for (const [layer, feats] of Object.entries(map)) for (const f of feats || []) index.set(f.id, { layer, f });
  const applied = [], errors = [];
  const seen = new Set();
  for (const c of corrections) {
    const errs = validateCorrection(c);
    if (seen.has(c.id)) errs.push(`${c._file}: duplicate correction id ${c.id}`);
    seen.add(c.id);
    const hit = index.get(c.target);
    if (!hit && !errs.length) errs.push(`${c._file} ${c.id}: target ${c.target} not found in baked layers`);
    if (errs.length) { errors.push(...errs); continue; }
    const { layer, f } = hit;
    f.baseline = f.baseline || {};
    const changed = {};
    for (const [k, v] of Object.entries(c.set)) {
      const prop = EDITABLE[layer][k];
      if (!(prop in f.baseline)) f.baseline[prop] = f[prop] ?? null;
      f[prop] = v;
      changed[prop] = v;
      if (prop === 'h') { f.hProv = 'verified'; f.hSource = `Community correction ${c.id}`; }
    }
    f.verified = true;
    f.corrections = f.corrections || [];
    const rec = { id: c.id, date: c.date, method: c.method, source: c.source, sourceUrl: c.sourceUrl, note: c.note, photo: c.photo, contributor: c.contributor, evidence: c.evidence, fields: Object.keys(c.set) };
    f.corrections.push(rec);
    applied.push({ ...rec, target: c.target, layer, set: changed, file: c._file });
  }
  return { applied, errors };
}
