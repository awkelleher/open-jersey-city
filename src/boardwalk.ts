// The boardwalk's paving at Exchange Place: grey brick laid in a herringbone, in panels between bands of stone, with
// stone slabs along the railing and the seat walls (config/local_features.json, `promenade.paving`).
//
// Where the panels and bands lie is read from the 2025 aerial photo; the pattern, sizes and colours come from a
// resident's photograph. `src/linear.ts` draws both surfaces: 13 is stone, 14 is brick.
import * as THREE from 'three';
import { pairs, type Promenade as Plan } from './data';
import { inPolygon } from './land';
import { ribbonMaterial, roadMaterial } from './linear';

type P = [number, number];
type Paving = Plan['paving'];
/** A little above the coping of the river wall (src/waterfront.ts), so the ground never shows through, and how far the panels lie above the slabs under them. */
const LIFT = .1, OVER = .012, STEP = 1.25;
const STONE = '#a19e95', BRICK = '#7d7d7c';

/** The part of a polygon inside a triangle. */
function clip(poly: P[], tri: P[]) {
  let out = poly;
  for (let i = 0; i < 3 && out.length; i++) {
    const [ax, ay] = tri[i], [bx, by] = tri[(i + 1) % 3], side = ([x, y]: P) => (bx - ax) * (y - ay) - (by - ay) * (x - ax), next: P[] = [];
    for (let j = 0; j < out.length; j++) {
      const p = out[j], q = out[(j + 1) % out.length], s = side(p), t = side(q);
      if (s >= 0) next.push(p);
      if (s * t < 0) { const k = s / (s - t); next.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]); }
    }
    out = next;
  }
  return out;
}
/** Metres along and in from the railing's line, to local metres. */
const frame = ({ axis: [ax, ay, bx, by] }: Paving) => { const l = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / l, dy = (by - ay) / l; return { at: (u: number, v: number): P => [ax + dx * u - dy * v, ay + dy * u + dx * v], of: (x: number, y: number): P => [(x - ax) * dx + (y - ay) * dy, (y - ay) * dx - (x - ax) * dy], angle: Math.atan2(dy, dx) }; };

export class Boardwalk {
  static frame = frame;
  /** Is (x, y) on this paving? No path is drawn there. */
  static covers(p: Paving) { const f = frame(p); return (x: number, y: number) => x > 335 && x < 400 && inPolygon([p.ring], ...f.of(x, y)); }
  /** Slabs, then panels and bands on them. Both are to be stood on. */
  readonly meshes: THREE.Mesh[];
  private looks: { mesh: THREE.Mesh; flat: THREE.Material; real: THREE.Material }[] = [];

  constructor(p: Paving, ground: (x: number, y: number) => number) {
    const { at } = frame(p), seen = new Map<string, number>();
    const height = (i: number, j: number) => { const k = `${i},${j}`; let z = seen.get(k); if (z === undefined) seen.set(k, z = ground(...at(i * STEP, j * STEP))); return z; };
    const layer = (name: string, lift: number, offset: number, parts: { ring: number[]; code: number; colour: string; mid: P; half: P; seed: number }[]) => {
      const pos: number[] = [], uv: number[] = [], info: number[] = [], col: number[] = [], normal: number[] = [];
      for (const { ring, code, colour, mid, half, seed } of parts) {
        const poly = pairs(ring) as P[], c = new THREE.Color(colour), us = poly.map((q) => q[0]), vs = poly.map((q) => q[1]);
        for (let i = Math.floor(Math.min(...us) / STEP); i * STEP < Math.max(...us); i++) for (let j = Math.floor(Math.min(...vs) / STEP); j * STEP < Math.max(...vs); j++) for (const up of [0, 1]) {
          // two triangles to a cell, each a plane, so what lies on top stays on top
          const k: P[] = up ? [[i + 1, j + 1], [i, j + 1], [i + 1, j]] : [[i, j], [i + 1, j], [i, j + 1]], z = k.map(([a, b]) => height(a, b)), piece = clip(poly, k.map(([a, b]) => [a * STEP, b * STEP]));
          if (piece.length < 3) continue;
          const [a, b] = [k[0][0] * STEP, k[0][1] * STEP], way = up ? -1 : 1, top = ([u, v]: P) => z[0] + (z[1] - z[0]) * (u - a) / STEP * way + (z[2] - z[0]) * (v - b) / STEP * way + lift;
          for (const f of THREE.ShapeUtils.triangulateShape(piece.map(([u, v]) => new THREE.Vector2(u, v)), [])) for (const n of f) {
            const [u, v] = piece[n], [x, y] = at(u, v);
            pos.push(x, top([u, v]), -y); uv.push(u - mid[0], v - mid[1]); info.push(code, half[1], half[0], seed); col.push(c.r, c.g, c.b); normal.push(0, 1, 0);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      for (const [k, v, n] of [['position', pos, 3], ['normal', normal, 3], ['color', col, 3], ['aRUv', uv, 2], ['aRInfo', info, 4]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
      const flat = ribbonMaterial(offset), mesh = new THREE.Mesh(g, flat as THREE.Material);
      mesh.name = name; mesh.receiveShadow = true;
      this.looks.push({ mesh, flat, real: roadMaterial(offset) });
      return mesh;
    };
    const box = ([u0, u1, v0, v1]: number[]) => ({ ring: [u0, v0, u1, v0, u1, v1, u0, v1], mid: [(u0 + u1) / 2, (v0 + v1) / 2] as P, half: [(u1 - u0) / 2, (v1 - v0) / 2] as P });
    this.meshes = [
      layer('boardwalk-slabs', LIFT, -4, [{ ring: p.ring, code: 13, colour: STONE, mid: [0, 0], half: [1e3, 1e3], seed: 0 }]),
      layer('boardwalk-panels', LIFT + OVER, -8, [
        ...p.panels.map((q, i) => ({ ...box(q.box), ...(q.ring && { ring: q.ring }), code: 14, colour: BRICK, seed: i % 13 })),
        ...p.bands.map((q, i) => ({ ...box(q), code: 13, colour: STONE, seed: 1 + i % 13 })),
      ]),
    ];
  }
  setRealistic(on: boolean) { for (const { mesh, flat, real } of this.looks) mesh.material = on ? real : flat; }
}
