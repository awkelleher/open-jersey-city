#!/usr/bin/env node
// Makes a GLB model lighter: fewer triangles, smaller pictures.
//
//   node scripts/slim_models.mjs <in.glb> <out.glb> <triangles> [picture size] [colour picture size]
//
// Triangles go where the shape changes least. Pictures become WebP. Names, materials and the node tree are
// kept, because src/blenderModels.ts looks materials up by name. meshoptimizer is installed with @types/three. Start from the original model each time:
// slimming a slimmed one loses quality twice.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

const [src, dst, triangles, size = 512, colourSize = size] = process.argv.slice(2);
if (!triangles) { console.error('usage: slim_models.mjs <in.glb> <out.glb> <triangles> [picture size] [colour picture size]'); process.exit(1); }
const file = readFileSync(src), jsonLength = file.readUInt32LE(12), doc = JSON.parse(file.subarray(20, 20 + jsonLength)), bin = file.subarray(28 + jsonLength);
const bytesOf = (v) => { const b = doc.bufferViews[v]; return bin.subarray(b.byteOffset ?? 0, (b.byteOffset ?? 0) + b.byteLength); };
const TYPES = { 5121: [1, 'readUInt8', 255], 5123: [2, 'readUInt16LE', 65535], 5125: [4, 'readUInt32LE', 1], 5126: [4, 'readFloatLE', 1] }, WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
function read(i) {
  const a = doc.accessors[i], view = doc.bufferViews[a.bufferView], w = WIDTH[a.type], [bytes, get, max] = TYPES[a.componentType] ?? [];
  if (!get || a.sparse) throw new Error(`${src}: unsupported accessor ${i}`);
  const data = bytesOf(a.bufferView), stride = view.byteStride ?? bytes * w, out = new Float64Array(a.count * w);
  for (let k = 0; k < a.count; k++) for (let c = 0; c < w; c++) out[k * w + c] = data[get]((a.byteOffset ?? 0) + k * stride + c * bytes) / (a.normalized ? max : 1);
  return { w, count: a.count, out };
}

// ---------------------------------------------------------------- what goes into the new file
const chunks = [], views = [], accessors = [];
let at = 0;
const put = (buf, target) => { const pad = (4 - (at % 4)) % 4; chunks.push(Buffer.alloc(pad), buf); at += pad; views.push({ buffer: 0, byteOffset: at, byteLength: buf.length, ...(target ? { target } : {}) }); at += buf.length; return views.length - 1; };
const raw = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

await MeshoptSimplifier.ready;
const prims = doc.meshes.flatMap((m) => m.primitives), counts = prims.map((p) => doc.accessors[p.indices].count / 3), before = counts.reduce((a, b) => a + b, 0), keep = Math.min(1, triangles / before);
// spare picture coordinates that no material points to can go
const otherSets = /"texCoord":[1-9]/.test(JSON.stringify(doc.materials ?? []));
let after = 0;
prims.forEach((p, i) => {
  const pos = read(p.attributes.POSITION), nor = read(p.attributes.NORMAL), uv = p.attributes.TEXCOORD_0 === undefined ? null : read(p.attributes.TEXCOORD_0);
  const extra = Object.keys(p.attributes).filter((k) => !['POSITION', 'NORMAL', 'TEXCOORD_0', 'TANGENT'].includes(k) && !(k.startsWith('TEXCOORD_') && !otherSets));
  if (extra.length) throw new Error(`${src}: ${extra} would be lost`);
  const n = pos.count, w = uv ? 5 : 3, shape = new Float32Array(n * w);
  for (let k = 0; k < n; k++) { for (let c = 0; c < 3; c++) shape[k * w + c] = nor.out[k * 3 + c]; if (uv) for (let c = 0; c < 2; c++) shape[k * w + 3 + c] = uv.out[k * 2 + c]; }
  const all = Uint32Array.from(read(p.indices).out), want = Math.max(3, Math.round(counts[i] * keep) * 3);
  const [idx, error] = keep < 1 ? MeshoptSimplifier.simplifyWithAttributes(all, Float32Array.from(pos.out), 3, shape, w, uv ? [0.4, 0.4, 0.4, 0.6, 0.6] : [0.4, 0.4, 0.4], null, want, 0.03, []) : [all, 0];
  const map = new Map(), old = [], index = idx.map((v) => { if (!map.has(v)) { map.set(v, old.length); old.push(v); } return map.get(v); });
  const add = (a, name, type) => { const w = WIDTH[type], f = Float32Array.from(old.flatMap((v) => [...a.out.subarray(v * w, v * w + w)])), e = { bufferView: put(raw(f), 34962), componentType: 5126, count: old.length, type }; if (name === 'POSITION') { e.min = [0, 1, 2].map((c) => Math.min(...old.map((_, k) => f[k * 3 + c]))); e.max = [0, 1, 2].map((c) => Math.max(...old.map((_, k) => f[k * 3 + c]))); } accessors.push(e); p.attributes[name] = accessors.length - 1; };
  p.attributes = {};
  add(pos, 'POSITION', 'VEC3'); add(nor, 'NORMAL', 'VEC3'); if (uv) add(uv, 'TEXCOORD_0', 'VEC2');
  const short = old.length < 65536;
  accessors.push({ bufferView: put(raw(short ? Uint16Array.from(index) : Uint32Array.from(index)), 34963), componentType: short ? 5123 : 5125, count: index.length, type: 'SCALAR' });
  p.indices = accessors.length - 1;
  after += index.length / 3;
  console.log(`  ${doc.materials?.[p.material]?.name}: ${counts[i]} -> ${index.length / 3} triangles, error ${(error * 100).toFixed(2)}%`);
});
if (doc.animations || doc.skins) throw new Error('only still models');

// ---------------------------------------------------------------- pictures
if (doc.images?.length) {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= '0';
  const { chromium } = await import('playwright'), browser = await chromium.launch(), page = await browser.newPage();
  const colour = new Set((doc.materials ?? []).flatMap((m) => [m.pbrMetallicRoughness?.baseColorTexture, m.emissiveTexture]).filter(Boolean).map((t) => doc.textures[t.index].source));
  for (const [i, im] of doc.images.entries()) {
    const url = `data:${im.mimeType};base64,${bytesOf(im.bufferView).toString('base64')}`, max = +(colour.has(i) ? colourSize : size);
    const out = await page.evaluate(async ([url, max]) => {
      // no colour or alpha conversion: normals and roughness are numbers, not colours
      const b = await createImageBitmap(await (await fetch(url)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas');
      c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, c.width, c.height);
      return c.toDataURL('image/webp', 0.84).split(',')[1];
    }, [url, max]);
    im.bufferView = put(Buffer.from(out, 'base64')); im.mimeType = 'image/webp';
  }
  await browser.close();
  for (const t of doc.textures) { t.extensions = { ...t.extensions, EXT_texture_webp: { source: t.source } }; delete t.source; }
  for (const k of ['extensionsUsed', 'extensionsRequired']) doc[k] = [...new Set([...(doc[k] ?? []), 'EXT_texture_webp'])];
}

// ---------------------------------------------------------------- write
const end = (4 - (at % 4)) % 4, body = Buffer.concat([...chunks, Buffer.alloc(end)]);
Object.assign(doc, { bufferViews: views, accessors, buffers: [{ byteLength: body.length }] });
let text = Buffer.from(JSON.stringify(doc));
text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
const head = Buffer.alloc(20), mid = Buffer.alloc(8);
head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + body.length, 8); head.writeUInt32LE(text.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
mid.writeUInt32LE(body.length, 0); mid.writeUInt32LE(0x004e4942, 4);
writeFileSync(dst, Buffer.concat([head, text, mid, body]));
console.log(`${dst}: ${before} -> ${after} triangles, ${(file.length / 1024).toFixed(0)} -> ${((28 + text.length + body.length) / 1024).toFixed(0)} KB`);
