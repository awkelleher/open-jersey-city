// A building's main way in: a porch on posts, steps up to it and a ramp that doubles back (`entry` under `fronts` in config/local_features.json).
// Places and heights are read from the lidar. The posts, railings and lettering are ESTIMATED or ILLUSTRATIVE; the record says which.
// Its brick sides and the door are `relief`. Nobody walks up, but you can land on it.
import * as THREE from 'three';
import type { Building, Entry } from './data';
import { Solid } from './waterfront';

const TRIM = 0xd9cfb2, POST = 0xa39678, ROOF = 0x3b434c, IRON = 0x17191b, STONE = 0xa59d90;

/** Metres along the wall and out from it. The outside is on the right of `line`. */
function frame(e: Entry) {
  const [[ax, ay], [bx, by]] = e.line, l = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / l, dy = (by - ay) / l;
  return { a: Math.atan2(dy, dx), at: (p: number, o: number): [number, number] => [ax + dx * p + dy * o, ay + dy * p - dx * o], into: (x: number, y: number): [number, number] => [(x - ax) * dx + (y - ay) * dy, (x - ax) * dy - (y - ay) * dx] };
}
/** Height of the ramp's two lanes at `p`. The first falls from the porch to the turn, the second from there to the sidewalk. */
const lanes = ({ ramp: r }: Entry) => {
  const part = (p: number, a: number, b: number) => Math.max(0, Math.min(1, (p - a) / (b - a)));
  return [(p: number) => r.top + (r.turn - r.top) * part(p, r.from, r.to), (p: number) => r.turn + (r.foot - r.turn) * part(p, r.to, r.end)];
};

/** How high the porch, its steps and its ramp stand at a point, above sea level. */
export function entryTop(b: Building) {
  const e = b.facade.entry!, f = frame(e), r = e.ramp, L = lanes(e), [r0, r1] = [Math.min(r.from, r.back), Math.max(r.from, r.back)], [q0, q1] = [Math.min(r.end, r.back), Math.max(r.end, r.back)];
  return (x: number, y: number) => {
    const [p, o] = f.into(x, y);
    if (o < 0 || o > e.deep + e.run) return -Infinity;
    if (p >= e.porch[0] && p <= e.porch[1] && o <= e.deep) return b.gnd + e.roof[1] + (e.roof[0] - e.roof[1]) * o / e.deep;
    if (p >= e.steps[0] && p <= e.steps[1] && o > e.deep) return b.gnd + e.floor + (e.foot - e.floor) * (o - e.deep) / e.run;
    if (o <= r.wide[0] && p >= r0 && p <= r1) return b.gnd + L[0](p);
    if (o > r.wide[0] && o <= r.wide[0] + r.wide[1] && p >= q0 && p <= q1) return b.gnd + L[1](p);
    return -Infinity;
  };
}

export function entry(b: Building) {
  const e = b.facade.entry!, f = frame(e), g = b.gnd, s = new Solid(), iron = new Solid(), group = new THREE.Group(), r = e.ramp, [low, high] = lanes(e);
  group.name = 'entry';
  const P = (p: number, o: number, h: number) => { const [x, y] = f.at(p, o); return [x, g + h, -y]; };
  const box = (p0: number, o0: number, p1: number, o1: number, z0: number, z1: number, colour: number, to = s) => {
    const [x, y] = f.at((p0 + p1) / 2, (o0 + o1) / 2); to.box(x, y, g + z0, g + z1, Math.abs(p1 - p0), Math.abs(o1 - o0), f.a, colour);
  };
  /** A bar between two points, each [along, out, up]. */
  const bar = (a: number[], c: number[], thick: number) => {
    const A = new THREE.Vector3(...P(a[0], a[1], a[2])), C = new THREE.Vector3(...P(c[0], c[1], c[2])), d = C.clone().sub(A).normalize();
    const u = new THREE.Vector3(0, 1, 0).cross(d); if (u.lengthSq() < 1e-6) u.set(Math.cos(f.a), 0, -Math.sin(f.a)); u.normalize().multiplyScalar(thick / 2);
    const v = d.clone().cross(u).normalize().multiplyScalar(thick / 2), q = (m: THREE.Vector3, i: number, j: number) => m.clone().addScaledVector(u, i).addScaledVector(v, j).toArray();
    for (const [i, j, k, l] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) iron.quad(q(A, i, j), q(A, k, l), q(C, k, l), q(C, i, j), IRON);
  };
  const rail = (p0: number, o0: number, z0: number, p1: number, o1: number, z1: number) => {
    const n = Math.max(1, Math.round(Math.hypot(p1 - p0, o1 - o0) / .13)), at = (t: number, up: number) => [p0 + (p1 - p0) * t, o0 + (o1 - o0) * t, z0 + (z1 - z0) * t + up];
    bar(at(0, .95), at(1, .95), .05); bar(at(0, .12), at(1, .12), .035);
    for (let i = 0; i <= n; i++) bar(at(i / n, i % 12 && i < n ? .12 : 0), at(i / n, i % 12 && i < n ? .95 : 1.03), i % 12 && i < n ? .018 : .06);
  };
  /** A sloping strip of concrete. */
  const strip = (p0: number, p1: number, o0: number, o1: number, z: (p: number) => number) => {
    const [a, c] = p0 < p1 ? [p0, p1] : [p1, p0]; s.quad(P(a, o1, z(a)), P(c, o1, z(c)), P(c, o0, z(c)), P(a, o0, z(a)), STONE);
  };

  // the porch's floor, and the steps down from it
  const [a, c] = e.porch, [sa, sc] = e.steps, n = Math.round((e.floor - e.foot) / .18), tread = e.run / (n - 1);
  box(a, 0, c, e.deep, e.floor - .12, e.floor, STONE);
  for (let i = 1; i < n; i++) box(sa, e.deep + tread * (i - 1), sc, e.deep + tread * i, e.foot - .3, e.floor - (e.floor - e.foot) * i / n, i % 2 ? STONE : 0x9d9588);
  for (const p of [sa + .05, sc - .05]) rail(p, e.deep, e.floor, p, e.deep + e.run, e.foot + .1);

  // the roof: a deep board on posts, with a slope above
  const out = e.deep + .05, eave = e.roof[0], board = eave - .95;
  for (const p of [a + .16, c - .16]) { box(p - .13, e.deep - .33, p + .13, e.deep - .07, e.floor, board, POST); box(p - .18, e.deep - .38, p + .18, e.deep - .02, e.floor, e.floor + .14, POST); box(p - .18, e.deep - .38, p + .18, e.deep - .02, board - .12, board, POST); }
  box(a, 0, c, e.deep, board, eave - .06, TRIM); box(a - .12, 0, c + .12, out + .1, eave - .06, eave, 0xe6dec6);
  const R = [P(a - .16, out + .14, eave), P(c + .16, out + .14, eave), P(c + .16, 0, e.roof[1]), P(a - .16, 0, e.roof[1])];
  s.quad(R[0], R[1], R[2], R[3], ROOF);
  for (const [i, j, p] of [[0, 3, a - .16], [2, 1, c + .16]]) { const foot = P(p, 0, eave); s.quad(R[i], R[j], foot, foot, ROOF); s.quad(foot, foot, R[j], R[i], ROOF); }

  // the ramp, with a level place to turn, and its railings
  const [w, w2] = r.wide, side = Math.sign(r.to - r.from);
  strip(r.from, r.to, 0, w, low); strip(r.to, r.end, w, w + w2, high);
  box(r.to, 0, r.back, w + w2, r.foot - .3, r.turn, STONE);
  rail(r.from + side * .1, w, low(r.from), r.to, w, low(r.to)); rail(r.to, w + w2 - .05, r.turn, r.end, w + w2 - .05, r.foot);
  rail(r.back, .05, r.turn, r.back, w + w2 - .05, r.turn); rail(r.back, w + w2 - .05, r.turn, r.to, w + w2 - .05, r.turn);

  // the front of the board, with the house number
  const wide = c - a, tall = eave - .06 - board, canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = Math.round(1024 * tall / wide);
  const k = canvas.getContext('2d')!; k.fillStyle = '#d9cfb2'; k.fillRect(0, 0, 1024, canvas.height);
  k.fillStyle = '#23252b'; k.font = `600 ${Math.round(canvas.height * .56)}px Georgia, 'Times New Roman', serif`; k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillText(e.number, 512, canvas.height * .53);
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const number = new THREE.Mesh(new THREE.PlaneGeometry(wide, tall), new THREE.MeshStandardMaterial({ map, roughness: .85 })), [x, up, z] = P((a + c) / 2, e.deep + .02, board + tall / 2);
  number.position.set(x, up, z); number.rotation.y = f.a; number.receiveShadow = true; group.add(number);

  const body = new THREE.Mesh(s.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85, side: THREE.DoubleSide })), metal = new THREE.Mesh(iron.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .3 }));
  body.castShadow = body.receiveShadow = metal.castShadow = true; group.add(body, metal);
  return group;
}
