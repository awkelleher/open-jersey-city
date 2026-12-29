// The view across the river: towers and shoreline far outside the modelled area.
//
// Outlines, heights and roof shapes are OpenStreetMap's. Anything hidden behind
// other buildings from every viewpoint in config/area.json is left out.
import { AREA } from './area.mjs';
import { clipLine, pointInRing, project, ringArea, ringCentroid, simplify, stitchRings } from './geo.mjs';

export const metres = (v) => {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(m|ft|')?/i.exec(v ?? '');
  return m ? +m[1] * (m[2] && !/m/i.test(m[2]) ? 0.3048 : 1) : undefined;
};
const line = (g) => g.map((p) => project(p.lon, p.lat));
/** Outer rings of a way or relation, counter-clockwise and open. Courtyards are ignored at this distance. */
function outers(e) {
  const rings = e.type === 'way' ? [line(e.geometry ?? [])] : stitchRings((e.members ?? []).filter((m) => m.role !== 'inner' && m.geometry).map((m) => line(m.geometry)));
  return rings.filter((r) => r.length >= 4 && Math.hypot(r[0][0] - r.at(-1)[0], r[0][1] - r.at(-1)[1]) < .5)
    .map((r) => { const s = simplify(r, 1).slice(0, -1); return ringArea(s) < 0 ? s.reverse() : s; }).filter((r) => r.length >= 3 && Math.abs(ringArea(r)) > 12);
}
const ROOFS = { pyramidal: 1, dome: 2, onion: 2, round: 0, skillion: 3 };

/** Pull an outline in by `d` metres, so walls drawn on the same line do not flicker. */
function shrink(ring, d) {
  const n = ring.length, side = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; };
  const out = ring.map((p, i) => { const u = side(ring[(i + n - 1) % n], p), v = side(p, ring[(i + 1) % n]), k = d / Math.max(.4, 1 + u[0] * v[0] + u[1] * v[1]); return [p[0] + (u[0] + v[0]) * k, p[1] + (u[1] + v[1]) * k]; });
  return ringArea(out) > ringArea(ring) * .4 ? out : ring;
}
/**
 * areas: [{ elements, levels, minHeight }], `elements` being Overpass results. Where `levels` is set, a building with
 * no height gets its storeys × perLevel (`est`). `skip` holds the ids of buildings already in the model.
 * Returns prisms {id, c, z0, z1, r, rh, dir, col, name, est}.
 */
export function buildSkyline(areas, perLevel, skip = new Set()) {
  const { views, standIn } = AREA.backdrop, seen = new Set(), outlines = [], parts = [];
  for (const { elements, levels, minHeight } of areas) for (const e of elements) {
    const id = `${e.type}/${e.id}`, t = e.tags ?? {}, tagged = metres(t.height), h = tagged ?? (levels && +t['building:levels'] > 0 ? +t['building:levels'] * perLevel : 0);
    if (seen.has(id) || skip.has(id) || !h || h < minHeight || t.location === 'underground' || t.building === 'no' || t['building:part'] === 'no') continue;
    seen.add(id);
    const rh = Math.min(metres(t['roof:height']) ?? 0, h), kind = rh ? ROOFS[t['roof:shape']] ?? 0 : 0;
    for (const ring of outers(e)) {
      const f = { id, ring, est: !tagged, z0: metres(t.min_height) ?? 0, z1: h, r: kind, rh: kind ? rh : 0, dir: +t['roof:direction'] || 0, col: /^#[0-9a-f]{6}$/i.test(t['building:colour'] ?? '') ? t['building:colour'].toLowerCase() : null, glass: t['building:material'] === 'glass', name: t.name ?? null, c: ringCentroid(ring) };
      if (f.z0 >= f.z1) continue;
      (t['building:part'] ? parts : outlines).push(f);
    }
  }
  // Where a building is mapped in parts, the parts give its shape. The outline only fills in below them.
  const box = (r) => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];
  let stepped = 0;
  for (const o of outlines) {
    const b = box(o.ring), mine = parts.filter((p) => p.c[0] > b[0] && p.c[0] < b[2] && p.c[1] > b[1] && p.c[1] < b[3] && pointInRing(p.c, o.ring));
    if (!mine.length) continue;
    stepped++;
    for (const p of mine) p.name ??= o.name;
    o.z1 = Math.min(o.z1, standIn); o.r = o.rh = 0;
    o.ring = shrink(o.ring, 1.5);
  }
  const all = [...outlines, ...parts].filter((f) => f.z1 > f.z0);
  // Leave out what no viewpoint can see over the buildings in front of it.
  const visible = new Set(), BINS = 7200;
  for (const [vx, vy, vz] of views) {
    const near = all.map((f) => ({ f, d: Math.min(...f.ring.map(([x, y]) => Math.hypot(x - vx, y - vy))) })).sort((a, b) => a.d - b.d), top = new Float64Array(BINS).fill(-9);
    const wait = [];
    for (const { f, d } of near) {
      const mid = Math.atan2(f.c[1] - vy, f.c[0] - vx), turn = f.ring.map(([x, y]) => { let a = Math.atan2(y - vy, x - vx) - mid; if (a > Math.PI) a -= 2 * Math.PI; if (a < -Math.PI) a += 2 * Math.PI; return a; });
      const bin = (a) => Math.floor(((a / (2 * Math.PI) + 2) % 1) * BINS), from = mid + Math.min(...turn), to = mid + Math.max(...turn), tan = (f.z1 - vz) / Math.max(1, d);
      let sees = false;
      const n = Math.max(1, Math.ceil((to - from) / (2 * Math.PI) * BINS));
      for (let k = 0; k <= n; k++) if (tan > top[bin(from + ((to - from) * k) / n)]) { sees = true; break; }
      if (sees) visible.add(f);
      wait.push(() => { if (f.z0 < 5) for (let k = 1; k < n; k++) { const i = bin(from + ((to - from) * k) / n); top[i] = Math.max(top[i], tan); } });
      if (wait.length > 6) wait.shift()(); // buildings side by side do not hide each other
    }
  }
  const kept = all.filter((f) => visible.has(f));
  return { features: kept.map((f) => ({ id: f.id, z0: Math.round(f.z0), z1: +f.z1.toFixed(1), ...(f.r ? { r: f.r, rh: Math.round(f.rh), ...(f.r === 3 ? { dir: f.dir } : {}) } : {}), ...(f.col ? { col: f.col } : {}), ...(f.glass ? { glass: 1 } : {}), ...(f.est ? { est: 1 } : {}), ...(f.name && f.z1 > 150 ? { name: f.name } : {}), c: f.ring.flatMap(([x, y]) => [Math.round(x), Math.round(y)]) })), considered: all.length, stepped };
}

/** Land polygons from OpenStreetMap coastlines, which keep the land on their left. */
export function buildShore(elements) {
  const b = AREA.backdrop.shore, [x0, y0] = project(b.west, b.south), [x1, y1] = project(b.east, b.north), rect = [x0, y0, x1, y1];
  const key = (p) => `${p.lon},${p.lat}`, next = new Map(elements.map((e) => [key(e.geometry[0]), e])), ends = new Set(elements.map((e) => key(e.geometry.at(-1)))), used = new Set();
  const chain = (e) => { const g = [...e.geometry]; used.add(e.id); for (let n; (n = next.get(key(g.at(-1)))) && !used.has(n.id);) { used.add(n.id); g.push(...n.geometry.slice(1)); } return g; };
  const chains = [...elements.filter((e) => !ends.has(key(e.geometry[0]))).map(chain)];
  for (const e of elements) if (!used.has(e.id)) chains.push(chain(e));
  const rings = [], runs = [], around = (x1 - x0) * 2 + (y1 - y0) * 2;
  // position along the edge of the box, counter-clockwise from its south-west corner
  const pos = ([x, y]) => (Math.abs(y - y0) < .01 ? x - x0 : Math.abs(x - x1) < .01 ? x1 - x0 + (y - y0) : Math.abs(y - y1) < .01 ? x1 - x0 + (y1 - y0) + (x1 - x) : Math.abs(x - x0) < .01 ? (x1 - x0) * 2 + (y1 - y0) + (y1 - y) : null);
  const corners = [[x1 - x0, [x1, y0]], [x1 - x0 + (y1 - y0), [x1, y1]], [(x1 - x0) * 2 + (y1 - y0), [x0, y1]], [around, [x0, y0]]];
  for (const g of chains) {
    const pts = line(g), closed = key(g[0]) === key(g.at(-1));
    const cut = clipLine(pts, rect);
    if (closed && cut.length === 1 && pos(cut[0][0]) === null) { rings.push(cut[0]); continue; }
    for (const c of cut) if (pos(c[0]) !== null && pos(c.at(-1)) !== null) runs.push({ c, a: pos(c[0]), z: pos(c.at(-1)) });
  }
  const left = new Set(runs);
  while (left.size) {
    const first = left.values().next().value, ring = [];
    for (let r = first; ;) {
      left.delete(r);
      ring.push(...r.c);
      const gap = (q) => (q.a - r.z + around) % around, n = [first, ...left].sort((p, q) => gap(p) - gap(q))[0], until = gap(n);
      for (const [at, p] of [...corners, ...corners.map(([s, p]) => [s + around, p])]) if (at > r.z && at < r.z + until) ring.push(p);
      if (n === first) break;
      r = n;
    }
    rings.push(ring);
  }
  // Land that the box cuts off carries on into the haze.
  const REACH = 12000, out = ([x, y]) => [Math.abs(x - x0) < .01 ? x0 - REACH : Math.abs(x - x1) < .01 ? x1 + REACH : x, Math.abs(y - y0) < .01 ? y0 - REACH : Math.abs(y - y1) < .01 ? y1 + REACH : y];
  return rings.map((r) => simplify(r, 6)).filter((r) => r.length > 3 && Math.abs(ringArea(r)) > 2000).map((r) => r.flatMap((p) => out(p).map(Math.round)));
}
