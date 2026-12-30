// The ground between the sidewalk and the house fronts: concrete up to the walls, in place of the
// stretched aerial photo. Where the houses and sidewalks stand is mapped; that the strip is concrete,
// its slabs and their wear are illustrative. Mapped lawns and parks, and open ground, keep the photo.
import * as THREE from 'three';
import { nextFrame, type World } from './data';
import type { Footprints } from './footprints';
import { ribbonMaterial, roadMaterial } from './linear';
import type { RoadNet } from './roadnet';

type Ground = (x: number, y: number) => number;
/** A straight piece of sidewalk and the side of it the houses are on: 1 is left of a → b. */
export interface Walk { ax: number; ay: number; bx: number; by: number; halfW: number; side: number }

/** How far from the sidewalk the fronts may stand, how wide an opening between houses is still paved, how far round a corner, and the sampling. */
const REACH = 6.5, OPENING = 14, GAP = 5, STEP = 1, ROWS = 3;
const GREEN = new Set(['park', 'grass', 'garden', 'pitch', 'playground', 'recreation', 'cemetery', 'wood', 'scrub', 'water', 'pier']);

function onGreen(world: World) {
  const areas = world.landcover.filter((l) => GREEN.has(l.kind)).map((l) => {
    const r = l.rings[0]; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]); }
    return { r, x0, y0, x1, y1 };
  });
  return (x: number, y: number) => areas.some(({ r, x0, y0, x1, y1 }) => {
    if (x < x0 || x > x1 || y < y0 || y > y1) return false;
    let inside = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
    return inside;
  });
}

/** `street`: height of the drawn street and sidewalks. `extra`: sidewalks that are drawn but not mapped. */
export async function buildPaving(world: World, net: RoadNet, extra: Walk[], street: Ground, ground: Ground, footprints: Footprints) {
  const walks: Walk[] = [...extra], roads = net.roads, green = onGreen(world);
  for (const s of net.segs) {
    if (roads[s.ri].kind !== 'sidewalk' || roads[s.ri].bridge) continue;
    const mx = (s.ax + s.bx) / 2, my = (s.ay + s.by) / 2;
    const near = net.nearest(mx, my, 18, (q) => q.drive && Math.abs(q.hx * s.hx + q.hy * s.hy) > .79);
    if (near) walks.push({ ax: s.ax, ay: s.ay, bx: s.bx, by: s.by, halfW: s.halfW, side: s.hx * (near.py - s.ay) - s.hy * (near.px - s.ax) > 0 ? -1 : 1 });
  }
  const pos: number[] = [], uv: number[] = [], info: number[] = [], idx: number[] = [];
  let start = performance.now(), slab = 0;
  for (const w of walks) {
    if (performance.now() - start > 24) { await nextFrame(); start = performance.now(); }
    const len = Math.hypot(w.bx - w.ax, w.by - w.ay);
    if (len < .6) continue;
    const hx = (w.bx - w.ax) / len, hy = (w.by - w.ay) / len, ox = -hy * w.side, oy = hx * w.side;
    const n = Math.max(1, Math.round(len / STEP)), at = (i: number, v: number): [number, number] => { const d = i / n * len; return [w.ax + hx * d + ox * (w.halfW + v), w.ay + hy * d + oy * (w.halfW + v)]; };
    // how far out the wall is at each step; -1 where there is none, or another street or a lawn comes first
    const wall: number[] = [];
    for (let i = 0; i <= n; i++) {
      const solid = (v: number) => footprints.at(...at(i, v)) >= 0, last = wall[i - 1] ?? -1;
      let hit = -1;
      // most fronts line up with the one before
      if (last > .3 && solid(last + .06) && !solid(last - .06)) hit = last;
      else {
        for (let v = 0; v <= REACH; v += .8) if (solid(v)) { hit = v; break; }
        if (hit > 0) { let lo = Math.max(0, hit - .8); for (let k = 0; k < 4; k++) { const mid = (lo + hit) / 2; if (solid(mid)) hit = mid; else lo = mid; } }
      }
      if (hit > .15) for (const v of [hit * .5, hit - .1]) {
        const [x, y] = at(i, v);
        if (green(x, y) || net.nearest(x, y, 12, (q) => (q.drive || roads[q.ri].kind === 'sidewalk') && Math.abs(q.hx * hx + q.hy * hy) < .8, (q, _, d) => d < q.halfW)) { hit = -1; break; }
      }
      wall.push(hit);
    }
    // in front of an opening between houses the paving is as deep as at the nearer of the two
    for (let i = 1; i < wall.length; i++) if (wall[i] < 0 && wall[i - 1] >= 0) {
      let j = i; while (j < wall.length && wall[j] < 0) j++;
      if (j < wall.length && (j - i) / n * len <= OPENING) {
        const deep = Math.min(wall[i - 1], wall[j]);
        for (let k = i; k < j; k++) { const [x, y] = at(k, deep * .5), [p, q] = at(k, deep); if (!green(x, y) && !green(p, q) && street(x, y) < ground(x, y) + .2) wall[k] = deep; }
      }
      i = j;
    }
    // round the corner of a block, as far as the next sidewalk; only from the streets running east and west, so it is laid once
    let before = 0;
    if (Math.abs(hx) > Math.abs(hy)) for (const end of [0, 1]) {
      // the sidewalk may run on past the corner of the last house
      const step = len / n, reach = Math.floor(GAP / step), known = wall.map((v, i) => v > .3 ? i : -1).filter((i) => i >= 0), from = end ? known[known.length - 1] : known[0], out: number[] = [];
      if (from === undefined || (end ? n - from : from) > reach) continue;
      const deep = wall[from];
      for (let k = 1; k <= reach; k++) {
        const i = end ? from + k : from - k;
        if ([.3, deep * .5, deep].some((v) => { const [x, y] = at(i, v); return street(x, y) > ground(x, y) + .2 || footprints.at(x, y) >= 0 || green(x, y); })) break;
        if (i >= 0 && i <= n) wall[i] = deep; else out.push(deep);
      }
      if (end) wall.push(...out); else { wall.unshift(...out); before = out.length; }
    }
    const known = wall.filter((v) => v > 0).sort((a, b) => a - b), line = known[known.length >> 1];
    if (line === undefined) continue;
    slab++;
    let row = -1;
    for (let i = 0; i < wall.length; i++) {
      const joined = wall[i] >= 0 && (wall[i - 1] >= 0 || wall[i + 1] >= 0);
      if (!joined) { row = -1; continue; }
      // under the wall itself, and as deep as the neighbours, so no corner is left bare
      const far = Math.max(wall[i], wall[i - 1] ?? 0, wall[i + 1] ?? 0) + .35, first = pos.length / 3, along = (i - before) / n * len;
      const [ex, ey] = at(i - before, -.12), top = street(ex, ey) + .012;
      for (let k = 0; k <= ROWS; k++) {
        const v = -.2 + (far + .2) * k / ROWS, [x, y] = at(i - before, v), g = ground(x, y), t = Math.min(1, Math.max(0, v / Math.max(.3, wall[i])));
        // falls from the sidewalk to a little above the measured ground at the houses
        pos.push(x, Math.max(g + .05, top * (1 - t) + (g + .17) * t), -y); uv.push(along, v); info.push(11, 1000, Math.max(.3, wall[i]), slab % 7);
      }
      if (row >= 0) for (let k = 0; k < ROWS; k++) {
        const a = row + k, b = first + k;
        if (w.side > 0) idx.push(a, b, b + 1, a, b + 1, a + 1); else idx.push(a, b + 1, b, a, a + 1, b + 1);
      }
      row = first;
    }
  }
  const g = new THREE.BufferGeometry(), count = pos.length / 3, colour = new THREE.Color('#9d998f'), col = new Float32Array(pos.length);
  for (let i = 0; i < count; i++) col.set([colour.r, colour.g, colour.b], i * 3);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => Number(i % 3 === 1)), 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aRUv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aRInfo', new THREE.Float32BufferAttribute(info, 4));
  g.setIndex(idx);
  const flat = ribbonMaterial(-2), real = roadMaterial(-2), mesh = new THREE.Mesh(g, flat as THREE.Material);
  mesh.name = 'paving';
  mesh.receiveShadow = true;
  return { mesh, setRealistic(on: boolean) { mesh.material = on ? real : flat; } };
}
