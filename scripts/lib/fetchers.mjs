// Shared, cache-first HTTP helpers for the data pipeline.
//
// Every network response is written to data/raw/ so a bake can be re-run
// offline and so snapshots are reproducible. Pass --refresh to any fetch
// script (or set OB_REFRESH=1) to ignore the cache.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const RAW = path.join(ROOT, 'data', 'raw');
export const UA = 'open-jersey-city-data-pipeline/0.1 (local open-source civic model)';
const REFRESH = process.argv.includes('--refresh') || process.env.OB_REFRESH === '1';

fs.mkdirSync(RAW, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function rawPath(name) {
  return path.join(RAW, name);
}

export function readJSON(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function writeJSON(p, obj, pretty = false) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, pretty ? JSON.stringify(obj, null, 2) + '\n' : JSON.stringify(obj));
}

/** fetch with retries + polite backoff. Returns Response-like {status, buf}. */
export async function httpGet(url, { method = 'GET', body, headers = {}, tries = 5 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        method,
        body,
        headers: { 'User-Agent': UA, ...headers },
        signal: AbortSignal.timeout(180_000),
      });
      const buf = Buffer.from(await res.arrayBuffer());
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status} for ${url}`);
        await sleep(2000 * (i + 1) ** 2);
        continue;
      }
      if (res.status !== 200) throw new Error(`HTTP ${res.status} for ${url}: ${buf.toString().slice(0, 200)}`);
      return buf;
    } catch (e) {
      lastErr = e;
      await sleep(1500 * (i + 1));
    }
  }
  throw lastErr;
}

/** Cached JSON fetch: key is a human-readable cache file name. */
export async function cachedJSON(cacheName, url, opts) {
  const p = rawPath(cacheName);
  if (!REFRESH && fs.existsSync(p)) return readJSON(p);
  const buf = await httpGet(url, opts);
  const json = JSON.parse(buf.toString('utf8'));
  writeJSON(p, json);
  return json;
}

export async function cachedBinary(cacheName, url) {
  const p = rawPath(cacheName);
  if (!REFRESH && fs.existsSync(p)) return fs.readFileSync(p);
  const buf = await httpGet(url);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, buf);
  return buf;
}

/**
 * Page through an ArcGIS REST FeatureServer/MapServer layer and return a
 * GeoJSON FeatureCollection in WGS84. Uses objectId-ordered paging so every
 * record is retrieved exactly once; validates the total against
 * returnCountOnly.
 */
export async function arcgisLayer(cacheName, layerUrl, { where = '1=1', outFields = '*', pageSize = 1000, geometry = true, bbox } = {}) {
  const p = rawPath(cacheName);
  if (!REFRESH && fs.existsSync(p)) {
    const fc = readJSON(p);
    console.log(`  cache  ${cacheName}: ${fc.features.length} features`);
    return fc;
  }
  const spatial = bbox ? {
    geometry: [bbox.west, bbox.south, bbox.east, bbox.north].join(','), geometryType: 'esriGeometryEnvelope',
    inSR: '4326', spatialRel: 'esriSpatialRelIntersects',
  } : {};
  const q = (params) => `${layerUrl}/query?${new URLSearchParams({ f: 'json', ...spatial, ...params })}`;
  const meta = JSON.parse((await httpGet(`${layerUrl}?f=json`)).toString());
  const oidField = (meta.fields || []).find((f) => f.type === 'esriFieldTypeOID')?.name || meta.objectIdField || 'OBJECTID';
  const countRes = JSON.parse((await httpGet(q({ where, returnCountOnly: 'true' }))).toString());
  const total = countRes.count;
  const features = [];
  let offset = 0;
  while (offset < total) {
    const url = `${layerUrl}/query?${new URLSearchParams({
      ...spatial,
      f: geometry ? 'geojson' : 'json',
      where,
      outFields,
      outSR: '4326',
      returnGeometry: geometry ? 'true' : 'false',
      orderByFields: oidField,
      resultOffset: String(offset),
      resultRecordCount: String(pageSize),
    })}`;
    const page = JSON.parse((await httpGet(url)).toString());
    if (page.error) throw new Error(`ArcGIS error ${JSON.stringify(page.error)} at ${url}`);
    const got = geometry
      ? page.features
      : page.features.map((f) => ({ type: 'Feature', geometry: null, properties: f.attributes }));
    if (!got.length) break;
    features.push(...got);
    offset += got.length;
    process.stdout.write(`\r  fetch  ${cacheName}: ${features.length}/${total}`);
    await sleep(150);
  }
  process.stdout.write('\n');
  if (features.length !== total) {
    console.warn(`  WARN  ${cacheName}: expected ${total}, got ${features.length}`);
  }
  const fc = {
    type: 'FeatureCollection',
    _source: { url: layerUrl, where, bbox, fetched: new Date().toISOString(), expectedCount: total, layerName: meta.name },
    features,
  };
  writeJSON(p, fc);
  return fc;
}

/** Overpass API query, cached. Endpoint list is tried in order. */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
export async function overpass(cacheName, ql) {
  const p = rawPath(cacheName);
  if (!REFRESH && fs.existsSync(p)) {
    const j = readJSON(p);
    console.log(`  cache  ${cacheName}: ${j.elements.length} elements`);
    return j;
  }
  let lastErr;
  for (const ep of OVERPASS) {
    try {
      const buf = await httpGet(ep, {
        method: 'POST',
        body: new URLSearchParams({ data: ql }),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        tries: 3,
      });
      const j = JSON.parse(buf.toString());
      j._source = { endpoint: ep, query: ql, fetched: new Date().toISOString() };
      writeJSON(p, j);
      console.log(`  fetch  ${cacheName}: ${j.elements.length} elements (${ep})`);
      await sleep(3000); // be polite between Overpass queries
      return j;
    } catch (e) {
      lastErr = e;
      console.warn(`  overpass ${ep} failed: ${e.message}`);
    }
  }
  throw lastErr;
}
