import fs from 'node:fs';
import { gzipSync } from 'node:zlib';

const dir = new URL('../public/data/', import.meta.url);
const read = name => JSON.parse(fs.readFileSync(new URL(name + '.json', dir))).features;
function write(name, value) {
  const json = JSON.stringify(value);
  fs.writeFileSync(new URL(name + '_coarse.json', dir), json);
  console.log(name, json.length, 'bytes,', gzipSync(json).length, 'gzipped');
}

const tenth = n => Math.round(n * 10) / 10;
const types = [], data = [];
for (const { rings: [r], type, base, h } of read('buildings')) {
  // Align with the longest outer wall. Opposite directions describe the same box.
  let longest = 0, angle = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const dx = r[i] - r[j], dy = r[i + 1] - r[j + 1];
    const length = dx * dx + dy * dy;
    if (length > longest) {
      longest = length;
      angle = Math.atan2(dy, dx);
    }
  }
  angle = Math.round(((angle + Math.PI) % Math.PI) * 100) / 100;
  const c = Math.cos(angle), s = Math.sin(angle);
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  for (let i = 0; i < r.length; i += 2) {
    const u = r[i] * c + r[i + 1] * s, v = r[i + 1] * c - r[i] * s;
    left = Math.min(left, u); right = Math.max(right, u);
    bottom = Math.min(bottom, v); top = Math.max(top, v);
  }
  const u = (left + right) / 2, v = (bottom + top) / 2;
  if (!types.includes(type)) types.push(type);
  data.push(tenth(u*c - v*s), tenth(u*s + v*c), tenth(right-left), tenth(top-bottom),
    angle, tenth(base), tenth(h), types.indexOf(type));
}
write('buildings', { types, data });

const roads = [];
for (const { kind, hw, w, c, tunnel } of read('roads')) {
  if (kind !== 'road' || tunnel || !/^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$/.test(hw)) continue;
  const line = [Math.round(w * 2) / 2];
  for (let i = 0; i < c.length; i += 2) {
    const x = Math.round(c[i] * 2) / 2, y = Math.round(c[i+1] * 2) / 2;
    const distance = line.length === 1 ? Infinity : Math.hypot(x - line.at(-2), y - line.at(-1));
    if (distance === 0 || (distance < 6 && i + 2 < c.length)) continue;
    line.push(x, y);
  }
  if (line.length >= 5) roads.push(line);
}
write('roads', roads);
