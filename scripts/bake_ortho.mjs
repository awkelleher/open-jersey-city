#!/usr/bin/env node
// Derive two products from the cached MassGIS 2025 aerial imagery tiles
// (data/raw/ortho/, fetched by `npm run fetch -- ortho`):
//
//   1. data/raw/ortho_roof_colours.json : the median roof colour inside each
//      building footprint (inset ~1 m to avoid walls and lean), with a sample
//      count and a spread score. build_layers.mjs uses it for roof colour,
//      labelled "derived from MassGIS 2025 aerial imagery".
//   2. public/data/ground_ortho.jpg : a 4096 x 4096 ground texture over the
//      terrain grid extent (about 1.7-1.9 m per pixel), resampled row by row
//      from Web Mercator to the local metre grid.
//
// The imagery is public domain ("No restrictions apply to these data",
// MassGIS). It is a straight-down view: it tells us about roofs and ground,
// never about walls.
//
// Decoding uses Playwright's Chromium (already a dev dependency), so no
// native image libraries are needed.
//
//   npm run bake && npm run ortho && npm run bake

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unproject, lonToTileX, latToTileY } from './lib/geo.mjs';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= '0';
const { chromium } = await import('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data', 'raw');
const idx = JSON.parse(fs.readFileSync(path.join(RAW, 'ortho', 'index.json'), 'utf8'));
const { z, x0, x1, y0, y1 } = idx;
const TW = x1 - x0 + 1, TH = y1 - y0 + 1;
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', 'meta.json'), 'utf8'));
const bfile = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', 'buildings.json'), 'utf8'));

// global mosaic pixel for a local data-space point
const toPix = (x, y) => {
  const [lon, lat] = unproject(x, y);
  return [(lonToTileX(lon, z) - x0) * 256, (latToTileY(lat, z) - y0) * 256];
};

const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');
await page.evaluate(([w, h]) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  window.mosaic = c;
  window.mctx = c.getContext('2d', { willReadFrequently: true });
}, [TW * 256, TH * 256]);

console.log(`Mosaic ${TW}x${TH} tiles (z${z})`);
for (let ty = 0; ty < TH; ty++) {
  const row = [];
  for (let tx = 0; tx < TW; tx++) {
    const f = path.join(RAW, 'ortho', `z${z}_${x0 + tx}_${y0 + ty}.jpg`);
    row.push(fs.existsSync(f) ? fs.readFileSync(f).toString('base64') : null);
  }
  await page.evaluate(async ([row, ty]) => {
    await Promise.all(row.map((b64, tx) => new Promise((res) => {
      if (!b64) return res();
      const img = new Image();
      img.onload = () => { window.mctx.drawImage(img, tx * 256, ty * 256); res(); };
      img.onerror = () => res();
      img.src = `data:image/jpeg;base64,${b64}`;
    })));
  }, [row, ty]);
  process.stdout.write(`\r  row ${ty + 1}/${TH}`);
}
process.stdout.write('\n');

// ---------------------------------------------------------------- roof colours
console.log('Roof colours');
const jobs = bfile.features.map((b) => {
  const ring = [];
  for (let i = 0; i < b.rings[0].length; i += 2) ring.push(toPix(b.rings[0][i], b.rings[0][i + 1]));
  return [b.id, ring];
});
// metres per mosaic pixel at Brookline's latitude
const mpp = (156543.03392 * Math.cos((meta.origin.lat * Math.PI) / 180)) / 2 ** z;
const roofs = {};
const CH = 1500;
for (let s = 0; s < jobs.length; s += CH) {
  const part = await page.evaluate(([jobs, inset]) => {
    const out = {};
    const inRing = (r, x, y) => { let ins = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; };
    for (const [id, r] of jobs) {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const [x, y] of r) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
      const X = Math.floor(a), Y = Math.floor(b), W = Math.ceil(c) - X + 1, H = Math.ceil(d) - Y + 1;
      if (W < 2 || H < 2 || X < 0 || Y < 0 || X + W > window.mosaic.width || Y + H > window.mosaic.height) continue;
      const img = window.mctx.getImageData(X, Y, W, H).data;
      const px = [];
      const step = Math.max(1, Math.floor(Math.sqrt((W * H) / 900)));
      for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
        const gx = X + x + 0.5, gy = Y + y + 0.5;
        if (!inRing(r, gx, gy)) continue;
        // inset: the four neighbours one inset away must also be inside
        if (!inRing(r, gx + inset, gy) || !inRing(r, gx - inset, gy) || !inRing(r, gx, gy + inset) || !inRing(r, gx, gy - inset)) continue;
        const o = (y * W + x) * 4;
        px.push([img[o], img[o + 1], img[o + 2]]);
      }
      if (px.length < 6) continue;
      const med = [0, 1, 2].map((k) => { const v = px.map((p) => p[k]).sort((m, n) => m - n); return v[v.length >> 1]; });
      // spread: share of samples within 40 (RGB distance) of the median
      const near = px.filter((p) => Math.hypot(p[0] - med[0], p[1] - med[1], p[2] - med[2]) < 40).length / px.length;
      out[id] = [med[0], med[1], med[2], px.length, Math.round(near * 100) / 100];
    }
    return out;
  }, [jobs.slice(s, s + CH), Math.max(1, Math.round(1.0 / mpp))]);
  Object.assign(roofs, part);
  process.stdout.write(`\r  ${Math.min(jobs.length, s + CH)}/${jobs.length}`);
}
process.stdout.write('\n');
fs.writeFileSync(path.join(RAW, 'ortho_roof_colours.json'), JSON.stringify({
  source: idx.source, url: idx.url, z, fetched: idx.fetched, metresPerPixel: Math.round(mpp * 1000) / 1000,
  method: 'Median RGB of mosaic pixels inside the footprint, inset ~1 m; fields [r, g, b, samples, shareNearMedian].',
  roofs,
}));
console.log(`  ${Object.keys(roofs).length} of ${jobs.length} buildings sampled`);

// ---------------------------------------------------------------- ground texture
console.log('Ground texture');
const T = meta.terrain;
const gx0 = T.x0, gy0 = T.y0, gx1 = T.x0 + (T.w - 1) * T.cell, gy1 = T.y0 + (T.h - 1) * T.cell;
const OW = 4096, OH = 4096;
// per output row (north at top): source mercator row; per output column: source x (linear in lon)
const [pxW] = toPix(gx0, (gy0 + gy1) / 2), [pxE] = toPix(gx1, (gy0 + gy1) / 2);
const rows = [];
for (let j = 0; j < OH; j++) {
  const y = gy1 - ((j + 0.5) / OH) * (gy1 - gy0);
  rows.push(toPix(gx0, y)[1]);
}
const b64 = await page.evaluate(([OW, OH, pxW, pxE, rows]) => {
  const out = document.createElement('canvas');
  out.width = OW; out.height = OH;
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // two-step: first downsample horizontally into a strip canvas to keep quality
  for (let j = 0; j < OH; j++) {
    const sy = rows[j];
    const sh = Math.max(1, (rows[Math.min(OH - 1, j + 1)] - rows[Math.max(0, j - 1)]) / 2);
    ctx.drawImage(window.mosaic, pxW, sy - sh / 2, pxE - pxW, sh, 0, j, OW, 1);
  }
  return out.toDataURL('image/jpeg', 0.8).split(',')[1];
}, [OW, OH, pxW, pxE, rows]);
const jpg = Buffer.from(b64, 'base64');
fs.writeFileSync(path.join(ROOT, 'public', 'data', 'ground_ortho.jpg'), jpg);
console.log(`  public/data/ground_ortho.jpg ${(jpg.length / 1e6).toFixed(1)} MB, extent x ${gx0}..${gx1}, y ${gy0}..${gy1}`);
await browser.close();
