// Boats at the docks and under way, and the ferries.
//
// All ILLUSTRATIVE. Berths lie along the mapped docks and ferries follow the mapped
// routes between the mapped landings, but which boats are there, what they look like
// and when they move is made up.
import * as THREE from 'three';
import type { World } from './data';
import { pairs } from './data';
import { ENV } from './env';
import { inPolygon } from './land';
import type { Carrier, Halt, Seat, Service } from './passenger';
import { Solid } from './waterfront';

type P = [number, number];
const WHITE = 0xf1f0ea, CREAM = 0xd8cfba, NAVY = 0x22375a, RED = 0x9c2f2a, TEAK = 0x9a7448, MAST = 0xc9ccce, TINT = 0x27343f, CANVAS = 0x2d4a78, SAIL = 0xf6f3ea, BLUE = 0x1f5fa8, GREY = 0x8b9196;

/** Deck outline of a boat pointing along +x: square stern, pointed bow. */
const outline = (L: number, W: number, stern = .8): P[] => [[-.5 * L, -.5 * W * stern], [-.1 * L, -.5 * W], [.18 * L, -.46 * W], [.36 * L, -.27 * W], [.5 * L, 0], [.36 * L, .27 * W], [.18 * L, .46 * W], [-.1 * L, .5 * W], [-.5 * L, .5 * W * stern]];
/** Sides between two outlines and a deck on top. Heights are above the water. */
function loft(s: Solid, low: P[], z0: number, high: P[], z1: number, side: number, deck = side) {
  low.forEach((a, i) => { const j = (i + 1) % low.length, b = low[j], c = high[j], d = high[i]; s.quad([a[0], z0, -a[1]], [b[0], z0, -b[1]], [c[0], z1, -c[1]], [d[0], z1, -d[1]], side); });
  s.face([high.flat()], () => z1, deck);
}
const block = (s: Solid, x0: number, x1: number, w: number, z0: number, z1: number, colour: number) => s.box((x0 + x1) / 2, 0, z0, z1, x1 - x0, w, 0, colour);
const hull = (s: Solid, L: number, W: number, high: number, side: number, deck = CREAM) => {
  loft(s, outline(L * .93, W * .82), -.5, outline(L * .97, W * .95), high * .8, side);
  loft(s, outline(L * .97, W * .95), high * .8, outline(L, W), high, side === WHITE ? NAVY : WHITE, deck);
};

/** 10 m sloop with its sails down, or up and drawing. */
function sloop(side: number, sailing = false) {
  const s = new Solid(), L = 10, W = 3.1;
  hull(s, L, W, 1.05, side);
  block(s, -1.4, 2.2, 1.7, 1.05, 1.5, WHITE);
  block(s, -1.1, 1.8, 1.74, 1.18, 1.38, TINT);
  block(s, -3.9, -1.7, 1.5, 1.06, 1.1, TEAK);
  s.box(1.1, 0, 1, 14, .15, .13, 0, MAST);
  s.box(1.1, 0, 8.6, 8.66, .06, 1.9, 0, MAST);
  const stay = (x0: number, z0: number, x1: number, z1: number) => { for (const o of [-.025, .025]) s.quad([x0, z0, o], [x1, z1, o], [x1 + .05, z1, o], [x0 + .05, z0, o], MAST); };
  stay(4.9, 1.05, 1.1, 13.8);
  stay(-4.9, 1.05, 1.1, 13.9);
  if (sailing) {
    // two bellied triangles, set to starboard
    const sail = (tack: number[], head: number[], clew: number[]) => {
      const at = (u: number, v: number) => { const b = Math.sin(Math.PI * v) * Math.sin(Math.PI * Math.min(1, u + .15)) * .7, m = (i: number) => (tack[i] + (head[i] - tack[i]) * u) * (1 - v) + (clew[i] + (head[i] - clew[i]) * u) * v; return [m(0), m(1), m(2) + b]; };
      for (let i = 0; i < 7; i++) for (let j = 0; j < 4; j++) s.quad(at(i / 7, j / 4), at(i / 7, (j + 1) / 4), at((i + 1) / 7, (j + 1) / 4), at((i + 1) / 7, j / 4), SAIL);
    };
    sail([.95, 2.4, 0], [1, 13.6, 0], [-3.2, 2.5, 1.3]);
    sail([4.8, 1.4, 0], [1.4, 12.6, 0], [.3, 2, 1.5]);
    s.box(-1.1, -.62, 2.25, 2.38, 4.4, .12, -.3, MAST);
  } else {
    block(s, -3.3, 1, .13, 2.25, 2.36, MAST);
    block(s, -3.2, .9, .34, 2.36, 2.72, CANVAS);
  }
  return s.geometry();
}
/** 11 m cabin cruiser. */
function cruiser() {
  const s = new Solid(), L = 11, W = 3.7;
  hull(s, L, W, 1.35, WHITE, WHITE);
  const cab = (z0: number, z1: number, x0: number, x1: number, w: number, rake: number, colour: number) => {
    const a: P[] = [[x0, -w / 2], [x1, -w / 2], [x1, w / 2], [x0, w / 2]], b: P[] = [[x0, -w * .46], [x1 - rake, -w * .46], [x1 - rake, w * .46], [x0, w * .46]];
    loft(s, a, z0, b, z1, colour, WHITE);
  };
  cab(1.35, 1.75, -2.4, 3.2, 2.9, .3, WHITE);
  cab(1.75, 2.5, -2.2, 2.7, 2.7, 1.1, TINT);
  block(s, -3.1, 1.5, 2.7, 2.5, 2.62, WHITE);
  cab(2.62, 3.15, -1.8, .7, 2.1, .5, WHITE);
  s.box(-1.6, 0, 3.15, 4.4, .12, 1.9, 0, MAST);
  block(s, -5, -3.2, 2.6, 1.36, 1.41, TEAK);
  return s.geometry();
}
/** 7 m open motorboat with an outboard engine. */
function runabout(side: number) {
  const s = new Solid(), L = 7, W = 2.5;
  hull(s, L, W, .85, side, WHITE);
  block(s, -2.4, 1.7, 1.8, .86, .9, GREY);
  block(s, -.5, .4, 1, .85, 1.7, WHITE);
  block(s, .3, .42, 1, 1.7, 2.2, TINT);
  for (const y of [-.75, .75]) for (const x of [-1, .5]) s.box(x, y, .85, 2.55, .07, .07, 0, MAST);
  block(s, -1.3, .8, 1.8, 2.55, 2.64, side === WHITE ? CANVAS : WHITE);
  block(s, -1.7, -1.1, 1.4, .85, 1.3, CREAM);
  block(s, -4.05, -3.45, .5, -.3, 1.35, 0x30343a);
  return s.geometry();
}
const FERRY = { L: 24, W: 7.6 };
/** Commuter ferry with two decks and a ramp at the bow. */
function ferry() {
  const s = new Solid(), g = new Solid(), { L, W } = FERRY;
  const blunt = (l: number, w: number): P[] => [[-l / 2, -w * .45], [l * .2, -w / 2], [l * .4, -w * .36], [l / 2, -w * .17], [l / 2, w * .17], [l * .4, w * .36], [l * .2, w / 2], [-l / 2, w * .45]];
  loft(s, blunt(L * .95, W * .85), -.6, blunt(L, W), 1.3, BLUE);
  loft(s, blunt(L, W), 1.3, blunt(L, W), 1.65, WHITE, GREY);
  block(s, -10.6, 7.4, W * .84, 1.65, 4.25, WHITE);
  block(s, -10.9, 8, W * .9, 4.25, 4.42, WHITE);
  block(s, -4, 5.6, W * .7, 4.42, 6.7, WHITE); // upper cabin and bridge
  block(s, -4.3, 6.1, W * .76, 6.7, 6.85, BLUE);
  s.box(.5, 0, 6.85, 9.4, .22, .22, 0, MAST);
  s.box(.5, 0, 8.2, 8.35, .3, 2, 0, WHITE);
  for (const y of [-1, 1]) s.box(-5.6, y * 2.3, 4.42, 6.5, 1.3, .9, 0, BLUE);
  for (let x = -10.4; x < -4; x += 1.05) for (const y of [-1, 1]) s.box(x, y * W * .43, 4.42, 5.45, .06, .06, 0, WHITE);
  for (const y of [-1, 1]) for (const z of [4.9, 5.42]) s.box(-7.4, y * W * .43, z, z + .06, 6.4, .06, 0, WHITE);
  for (let x = -9.6; x < -5; x += 1.3) s.box(x, 0, 4.42, 4.95, .5, 4.2, 0, BLUE);
  // rails round the front of the upper deck and across the stern
  for (const x of [7.75, -10.6]) { for (const z of [4.72, 5.06, 5.4]) s.box(x, 0, z, z + (z > 5.3 ? .1 : .045), z > 5.3 ? .1 : .045, W * .86, 0, WHITE); for (let y = -3; y <= 3; y += 1) s.box(x, y * W * .143, 4.42, 5.45, .06, .06, 0, WHITE); }
  for (const y of [-1, 1]) for (const z of [4.9, 5.42]) s.box(6.1, y * W * .43, z, z + .06, 3.3, .06, 0, WHITE);
  block(s, 8.2, 11.2, 2.3, 1.65, 1.75, GREY);
  for (let x = -9.7; x < 6.6; x += 1.8) for (const y of [-1, 1]) g.box(x, y * W * .42, 2.5, 3.75, 1.45, .06, 0, TINT);
  for (let x = -3.2; x < 5; x += 1.7) for (const y of [-1, 1]) g.box(x, y * W * .35, 5.1, 6.25, 1.4, .06, 0, TINT);
  for (const y of [-1.7, 0, 1.7]) g.box(5.62, y, 5.2, 6.3, .08, 1.5, 0, TINT);
  g.box(7.42, 0, 2.3, 3.7, .06, 4.6, 0, TINT);
  return { body: s.geometry(), glass: g.geometry() };
}

/** Foam spreading behind a boat, `long` metres, starting at its stern. */
let foam: THREE.Texture | undefined;
function wake(stern: number, w: number, long: number) {
  if (!foam) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const g = c.getContext('2d')!, im = g.createImageData(256, 64);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 256; x++) {
      const u = x / 255, v = Math.abs(y - 31.5) / 31.5, arm = Math.exp(-(((v - .8) / .13) ** 2)) * .8, mid = Math.exp(-((v / .42) ** 2)) * .75;
      const n = .55 + .45 * Math.sin(x * .9 + y * 1.7) * Math.sin(x * .37 - y * .8), i = (y * 256 + x) * 4;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = 255;
      im.data[i + 3] = 255 * Math.min(1, (arm + mid) * n * (1 - u) ** 1.6) * (v > .97 ? 0 : 1);
    }
    g.putImageData(im, 0, 0);
    foam = new THREE.CanvasTexture(c);
  }
  const g = new THREE.BufferGeometry(), a = w * .5, b = w * .5 + long * .16;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-stern, .05, a, -stern, .05, -a, -stern - long, .05, -b, -stern - long, .05, b], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1, 1, 0], 2));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: foam, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -60 }));
  m.renderOrder = 1;
  return m;
}

const length = (c: P[]) => c.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - c[i][0], p[1] - c[i][1]), 0);
/** Point and direction `s` metres along a line. */
export function along(c: P[], s: number) {
  for (let i = 1; ; i++) {
    const dx = c[i][0] - c[i - 1][0], dy = c[i][1] - c[i - 1][1], l = Math.hypot(dx, dy) || 1e-6;
    if (s <= l || i === c.length - 1) { const t = Math.max(0, Math.min(1, s / l)); return { x: c[i - 1][0] + dx * t, y: c[i - 1][1] + dy * t, a: Math.atan2(dy, dx) }; }
    s -= l;
  }
}
const turnTo = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const segGap = (x: number, y: number, a: P, b: P) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t); };
const lineGap = (x: number, y: number, c: P[]) => { let d = Infinity; for (let i = 1; i < c.length; i++) d = Math.min(d, segGap(x, y, c[i - 1], c[i])); return d; };

interface Box { x: number; y: number; l: number; w: number; a: number }
const corners = (b: Box): P[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const l = u * b.l / 2, w = v * b.w / 2; return [b.x + l * Math.cos(b.a) - w * Math.sin(b.a), b.y + l * Math.sin(b.a) + w * Math.cos(b.a)]; });
/** Separating-axis test for two turned rectangles. */
function overlap(p: Box, q: Box) {
  if (Math.hypot(p.x - q.x, p.y - q.y) > (p.l + p.w + q.l + q.w) / 2) return false;
  const P1 = corners(p), Q = corners(q);
  for (const a of [p.a, p.a + Math.PI / 2, q.a, q.a + Math.PI / 2]) {
    const c = Math.cos(a), s = Math.sin(a), f = (k: P[]) => { const v = k.map(([x, y]) => x * c + y * s); return [Math.min(...v), Math.max(...v)]; };
    const [a0, a1] = f(P1), [b0, b1] = f(Q);
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}

const KINDS = [
  { name: 'sail', L: 10, W: 3.1, geo: () => sloop(WHITE) }, { name: 'sail', L: 10, W: 3.1, geo: () => sloop(NAVY) },
  { name: 'motor', L: 11, W: 3.7, geo: cruiser }, { name: 'motor', L: 7.7, W: 2.5, geo: () => runabout(WHITE) }, { name: 'motor', L: 7.7, W: 2.5, geo: () => runabout(RED) },
] as const;
export interface Berth extends Box { kind: number; scale: number; bow: number }

/** Boats for the mapped docks: beside the finger piers, or bow-out from docks that have none. Always the same ones. */
export function berths(world: World, routes: P[][]): Berth[] {
  let seed = 20260712;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const water = world.landcover.filter((l) => l.kind === 'water'), piers = world.landcover.filter((l) => l.kind === 'pier');
  const legs = world.docks.filter((d) => d.floating).flatMap((d) => { const c = pairs(d.c) as P[]; return c.slice(1).map((b, i) => ({ a: c[i], b, w: d.w, l: Math.hypot(b[0] - c[i][0], b[1] - c[i][1]) })); }).filter((q) => q.l > 3);
  const taken: Box[] = legs.map((q) => ({ x: (q.a[0] + q.b[0]) / 2, y: (q.a[1] + q.b[1]) / 2, l: q.l, w: q.w, a: Math.atan2(q.b[1] - q.a[1], q.b[0] - q.a[0]) }));
  const out: Berth[] = [];
  const clear = (b: Box) => {
    const wide = { ...b, l: b.l + .5, w: b.w + .4 }, edge = [...corners(wide), [b.x, b.y] as P];
    return edge.every(([x, y]) => water.some((w) => inPolygon(w.rings, x, y)) && !piers.some((p) => inPolygon(p.rings, x, y)))
      && !taken.some((t) => overlap(wide, t)) && !routes.some((r) => lineGap(b.x, b.y, r) < b.l / 2 + 12)
      && !world.transit.stations.some((s) => s.mode === 'ferry' && Math.hypot(s.x - b.x, s.y - b.y) < 45);
  };
  const place = (x: number, y: number, a: number, room: number, full: number) => {
    const roll = rnd(), kind = roll < .3 ? 0 : roll < .44 ? 1 : roll < .72 ? 2 : roll < .88 ? 3 : 4, k = KINDS[kind], tight = rnd(), keep = rnd() < full, flip = rnd() < .3 ? Math.PI : 0;
    const scale = Math.min(1.3, Math.max(.8, room * (.72 + .22 * tight) / k.L)), b = { x, y, l: k.L * scale, w: k.W * scale, a };
    return { ...b, kind, scale, bow: a + flip, keep };
  };
  const add = (b: ReturnType<typeof place>) => { if (!b.keep || b.l < 5 || !clear(b)) return; const { keep: _, ...berth } = b; taken.push(b); out.push(berth); };
  // fingers first: one boat each side
  for (const q of legs.filter((f) => f.w < 2 && f.l > 7)) for (const side of [-1, 1]) {
    // measured from the end that joins the dock, leaving room to step round the bow
    const joins = (p: P) => Math.min(...legs.filter((o) => o !== q && o.w >= 2).map((o) => segGap(p[0], p[1], o.a, o.b)));
    const [from, to] = joins(q.a) < joins(q.b) ? [q.a, q.b] : [q.b, q.a], a = Math.atan2(to[1] - from[1], to[0] - from[0]), n = q.l > 21 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const b = place(0, 0, a, Math.max(9.5, (q.l - 2) / n), .84), off = side * (q.w / 2 + b.w / 2 + .35), s = 2.4 + i * (q.l - 2) / n + b.l / 2;
      add({ ...b, x: from[0] + Math.cos(a) * s - Math.sin(a) * off, y: from[1] + Math.sin(a) * s + Math.cos(a) * off });
    }
  }
  // then square to the long docks, wherever there is still room
  for (const q of legs.filter((f) => f.l > 14 && (f.w >= 2 || !legs.some((o) => o !== f && o.w >= 2 && Math.min(segGap(...f.a, o.a, o.b), segGap(...f.b, o.a, o.b)) < 4)))) for (const side of [-1, 1]) for (let s = 3; s < q.l - 2; s += 5.6) {
    const a = Math.atan2(q.b[1] - q.a[1], q.b[0] - q.a[0]) + side * Math.PI / 2, b = place(0, 0, a, 11.5, .72), off = q.w / 2 + b.l / 2 + .5;
    add({ ...b, x: q.a[0] + (q.b[0] - q.a[0]) * s / q.l + Math.cos(a) * off, y: q.a[1] + (q.b[1] - q.a[1]) * s / q.l + Math.sin(a) * off });
  }
  return out;
}


export class Boats {
  group = new THREE.Group();
  readonly moored: Berth[];
  private movers: { group: THREE.Group; c: P[]; len: number; s: number; v: number; sail: boolean }[] = [];
  constructor(world: World) {
    const level = world.waterLevel, routes = world.transit.ferries.map((f) => pairs(f.c) as P[]);
    this.group.name = 'boats';
    this.moored = berths(world, routes);
    const hullMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, side: THREE.DoubleSide, shadowSide: THREE.BackSide, envMapIntensity: .6 });
    // Moored boats rock a little, each in its own time.
    const rocking = hullMat.clone();
    rocking.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = ENV.uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
{ float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3, r = sin(uTime * 1.1 + ph) * .022; transformed.y += transformed.z * r + sin(uTime * .8 + ph * 1.3) * .035; transformed.z -= transformed.y * r; }
#endif`);
    };
    rocking.customProgramCacheKey = () => 'jc-rocking-v1';
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
    KINDS.forEach((k, i) => {
      const mine = this.moored.filter((b) => b.kind === i);
      if (!mine.length) return;
      const m = new THREE.InstancedMesh(k.geo(), rocking, mine.length);
      mine.forEach((b, j) => m.setMatrixAt(j, M.compose(new THREE.Vector3(b.x, level, -b.y), Q.setFromAxisAngle(UP, b.bow), new THREE.Vector3(b.scale, b.scale, b.scale))));
      m.castShadow = m.receiveShadow = true;
      m.name = `moored-${k.name}`;
      m.computeBoundingSphere();
      this.group.add(m);
    });
    const geo = { sail: sloop(NAVY, true), motor: cruiser() };
    // closed courses in open water, from config/area.json
    world.courses.forEach((o, i) => {
      const c: P[] = [];
      for (let k = 0; k <= 72; k++) { const t = k / 72 * Math.PI * 2, u = Math.cos(t) * o.a, w = Math.sin(t) * o.b; c.push([o.x + u * Math.cos(o.tilt) - w * Math.sin(o.tilt), o.y + u * Math.sin(o.tilt) + w * Math.cos(o.tilt)]); }
      const group = new THREE.Group(), m = new THREE.Mesh(o.sail ? geo.sail : geo.motor, hullMat);
      m.castShadow = m.receiveShadow = true;
      group.add(m);
      const w = wake(o.sail ? 4.6 : 5.2, o.sail ? 1.6 : 3.4, o.sail ? 14 : 55);
      w.material.opacity = o.sail ? .3 : .75;
      group.add(w);
      group.position.y = level;
      this.group.add(group);
      const len = length(c);
      this.movers.push({ group, c, len, s: len * (i * .37 % 1), v: o.v, sail: o.sail });
    });
  }
  tick(dt: number) {
    if (!this.group.visible) return;
    this.movers.forEach((m, i) => {
      m.s = (m.s + m.v * dt) % m.len;
      const p = along(m.c, m.s), q = along(m.c, (m.s + 9) % m.len), a = Math.atan2(q.y - p.y, q.x - p.x), t = ENV.uTime.value;
      m.group.position.x = p.x; m.group.position.z = -p.y;
      m.group.rotation.y = a;
      m.group.children[0].rotation.set(m.sail ? .13 + Math.sin(t * .7 + i) * .03 : Math.sin(t * 1.3 + i) * .02, 0, m.sail ? 0 : .035 + Math.sin(t * 1.9 + i) * .012);
      (m.group.children[1] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.color.setScalar(1 - ENV.uNight.value * .8);
    });
  }
  positions() { return this.movers.map((m) => ({ sail: m.sail, ...along(m.c, m.s) })); }
  courses() { return this.movers.map((m) => m.c); }
}

const GAP = 1.2, REACH = 45, HOLD = 240, FREE = 130;
/** How fast a ferry gathers speed, metres a second each second. */
const PICKUP = .38;
/** Metres a second: quieter inside the canal basin than on the river. */
const cruise = (b: { x: number }) => (b.x < 330 ? 5.5 : 11.5);
interface Boat {
  name: string; legs: P[][]; lens: number[]; ports: string[];
  /** leg, direction along it, metres of hull centre from where the leg starts */
  leg: number; dir: 1 | -1; s: number; v: number; wait: number; heading: number; off: P; x: number; y: number; ready: boolean;
  group?: THREE.Group; wake?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

/** Runs the ferries along their routes, one at a time into each landing. Has no graphics, so it can be tested alone. */
export class FerryRuns {
  readonly boats: Boat[] = [];
  /** Landings by port number. Those across the river take their name from the mapped route's. */
  readonly halts: Halt[] = [];
  private busy = new Map<string, Boat>();
  constructor(world: World) {
    const terminals = world.transit.stations.filter((s) => s.mode === 'ferry');
    const ends: { x: number; y: number }[] = [];
    const port = (p: P) => { let i = ends.findIndex((e) => Math.hypot(e.x - p[0], e.y - p[1]) < REACH); if (i < 0) i = ends.push({ x: p[0], y: p[1] }) - 1; return String(i); };
    for (const f of world.transit.ferries.filter((q) => q.run)) {
      const c = pairs(f.run!) as P[], cut = c.flatMap((p, i) => (i > 0 && i < c.length - 1 && terminals.some((t) => { const d = (q: P) => Math.hypot(t.x - q[0], t.y - q[1]); return d(p) < 20 && !c.some((q, j) => d(q) < d(p) || d(q) === d(p) && j < i); }) ? [i] : [])), marks = [0, ...cut, c.length - 1];
      const legs = marks.slice(1).map((m, i) => c.slice(marks[i], m + 1)), k = this.boats.length;
      const b: Boat = { name: f.name, legs, lens: legs.map(length), ports: marks.map((m) => port(c[m])), leg: 0, dir: 1, s: 0, v: 6, wait: 0, heading: 0, off: [0, 0], x: 0, y: 0, ready: true };
      // start spread out, already under way
      b.leg = b.lens.indexOf(Math.max(...b.lens));
      b.dir = k % 2 ? -1 : 1;
      const l = b.lens[b.leg], from = l * [.45, .3, .62, .5, .55][k % 5];
      b.s = Math.max(FREE + 10, Math.min(l - HOLD - 10, from));
      const p = this.at(b);
      b.heading = p.a;
      b.x = p.x; b.y = p.y;
      this.boats.push(b);
    }
    const mapped = ends.map((e) => terminals.filter((t) => Math.hypot(t.x - e.x, t.y - e.y) < REACH).sort((a, b) => Math.hypot(a.x - e.x, a.y - e.y) - Math.hypot(b.x - e.x, b.y - e.y))[0]?.name);
    ends.forEach((e, i) => {
      const id = String(i), known = mapped.filter((n) => n) as string[];
      const far = this.boats.filter((b) => b.ports[0] === id || b.ports.at(-1) === id).map((b) => b.name.split(/\s+[–-]\s+/)).filter((n) => n.length === 2).flat().find((n) => !known.some((k) => k.startsWith(n) || n.startsWith(k)));
      this.halts.push({ id, name: mapped[i] ?? far ?? 'the far shore', x: e.x, y: e.y });
    });
  }
  /** Where a boat is lying, if it is, and where it goes next. */
  call(v: number) {
    const b = this.boats[v], [from, to] = this.ends(b), at = (id: string) => this.halts[+id];
    if (b.wait <= 0) return { here: b.ready ? null : at(from), next: at(to) };
    const leg = b.leg + b.dir;
    return { here: at(to), next: at(leg < 0 || leg >= b.legs.length ? from : b.ports[b.dir > 0 ? leg + 1 : leg]) };
  }
  services(halt: string): Service[] {
    return this.boats.flatMap((b, vehicle) => {
      const next = new Set(b.ports.flatMap((p, i) => (p === halt ? [b.ports[i - 1], b.ports[i + 1]] : [])).filter((p) => p !== undefined));
      return [...next].map((n) => ({ vehicle, next: n, label: `Ferry to ${this.halts[+n].name}` }));
    });
  }
  private at(b: Boat, ahead = 0) {
    const c = b.legs[b.leg], l = b.lens[b.leg], s = Math.min(l, b.s + ahead), p = along(c, b.dir > 0 ? s : l - s);
    return { x: p.x, y: p.y, a: b.dir > 0 ? p.a : p.a + Math.PI };
  }
  private ends(b: Boat) { return b.dir > 0 ? [b.ports[b.leg], b.ports[b.leg + 1]] : [b.ports[b.leg + 1], b.ports[b.leg]]; }
  step(dt: number) {
    this.boats.forEach((b, k) => {
      const l = b.lens[b.leg], stop = l - FERRY.L / 2 - GAP, [from, to] = this.ends(b);
      if (b.wait <= 0 && !b.ready) {
        // stays alongside until the way out is clear
        if (this.boats.some((o) => o !== b && this.meets(b, o, 60))) return;
        b.ready = true;
      }
      if (b.wait > 0) {
        b.wait -= dt; b.v = 0;
        if (b.wait <= 0) { // on to the next leg, or back again
          const next = b.leg + b.dir;
          if (next < 0 || next >= b.legs.length) b.dir = -b.dir as 1 | -1; else b.leg = next;
          b.s = FERRY.L / 2 + GAP;
          const p = this.at(b);
          b.off = [b.x - p.x, b.y - p.y];
          b.ready = false;
        }
        return;
      }
      const mine = this.busy.get(to), left = l - b.s;
      let limit = stop;
      if (left < HOLD + 60 || l < 2 * HOLD) { if (!mine) this.busy.set(to, b); else if (mine !== b) limit = Math.max(b.s < 20 ? b.s : 0, l - HOLD); }
      if (b.s > FREE && this.busy.get(from) === b && from !== to) this.busy.delete(from);
      // quieter inside the canal basin and near a landing; slow while turning; give way to boats earlier in the list
      let want = cruise(b);
      const backing = b.s < 62, p0 = this.at(b), aim = backing && Math.abs(turnTo(b.heading, p0.a)) > 1.6 ? p0.a + Math.PI : p0.a;
      const off = turnTo(b.heading, aim);
      if (backing) want = Math.min(want, 3);
      if (Math.abs(off) > .5 || backing && aim !== p0.a) want = Math.min(want, 2.4);
      if (this.yields(b, k)) want = 0;
      const gap = limit - b.s;
      want = Math.min(want, Math.sqrt(2 * .28 * Math.max(0, gap)));
      b.v += Math.max(-.7 * dt, Math.min(PICKUP * dt, want - b.v));
      if (gap > .05) b.s += Math.min(gap, Math.max(b.v, want > 0 && gap < 1 ? .12 : 0) * dt);
      const fade = Math.exp(-b.v * dt / 14);
      b.off = [b.off[0] * fade, b.off[1] * fade];
      // Backs away from the landing first, then swings round.
      const swing = b.s < 46 && aim !== p0.a ? aim : p0.a, turn = turnTo(b.heading, swing);
      b.heading += Math.max(-.2 * dt, Math.min(.2 * dt, turn));
      const p = this.at(b);
      b.x = p.x + b.off[0]; b.y = p.y + b.off[1];
      if (limit === stop && stop - b.s < .12) { b.wait = 22; b.v = 0; }
    });
  }
  /** Metres a boat will have gone in t seconds: slowly out of a landing, then gathering speed. */
  private gone(b: Boat, t: number) {
    const slow = Math.max(0, 62 - b.s), t0 = slow / 2.4;
    if (t < t0) return t * 2.4;
    const v = slow ? 2.4 : b.v, top = Math.max(v, cruise(b)), left = t - t0, rise = Math.min(left, (top - v) / PICKUP);
    return slow + v * rise + PICKUP * rise * rise / 2 + top * (left - rise);
  }
  /** Would these two come close within `span` seconds if both carried on? One lying still is only in the way if it is on the line. */
  private meets(b: Boat, o: Boat, span: number) {
    const now = Math.hypot(o.x - b.x, o.y - b.y), still = o.wait > 0 || o.v < .3;
    if (now > 1100) return false;
    for (let t = 2; t <= span; t += 2) {
      const p = this.at(b, this.gone(b, t)), q = still ? o : this.at(o, this.gone(o, t)), d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < (still ? 24 : 50) && d < now) return true;
    }
    return false;
  }
  /** A boat leaving a landing goes first; otherwise the one earlier in the list does. */
  private yields(b: Boat, k: number) {
    if (b.s < FREE) return false;
    return this.boats.some((o, i) => o !== b && o.v > .3 && (o.s < FREE || i < k) && this.meets(b, o, 26));
  }
  positions() { return this.boats.map((b) => ({ name: b.name, x: b.x, y: b.y, heading: b.heading, v: b.v, waiting: b.wait > 0, leg: b.leg })); }
}

export class Ferries implements Carrier {
  kind = 'ferry' as const;
  title = 'Ferry';
  reach = 45;
  seats: Seat[] = [{ name: 'front of the deck', at: [6.25, 0, 6.02], face: 0, pitch: -.05 }, { name: 'back of the deck', at: [-9, 0, 6.02], face: 180, pitch: -.05 }];
  group = new THREE.Group();
  readonly runs: FerryRuns;
  private glass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .2, metalness: .1, emissive: '#ffd9a0', emissiveIntensity: 0 });
  constructor(world: World) {
    this.runs = new FerryRuns(world);
    this.group.name = 'ferries';
    const { body, glass } = ferry(), paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, side: THREE.DoubleSide, shadowSide: THREE.BackSide });
    for (const b of this.runs.boats) {
      const g = b.group = new THREE.Group(), hullMesh = new THREE.Mesh(body, paint);
      hullMesh.castShadow = hullMesh.receiveShadow = true;
      b.wake = wake(FERRY.L / 2 - 1, FERRY.W * .8, 95);
      g.add(hullMesh, new THREE.Mesh(glass, this.glass), b.wake);
      g.position.y = world.waterLevel;
      this.group.add(g);
    }
    this.pose();
  }
  private pose() {
    const t = ENV.uTime.value;
    this.runs.boats.forEach((b, i) => {
      b.group!.position.x = b.x; b.group!.position.z = -b.y;
      b.group!.rotation.set(Math.sin(t * .9 + i * 2) * .008, b.heading, Math.sin(t * .7 + i) * .004 + b.v * .0012, 'YXZ');
      b.wake!.visible = b.v > 1.5 && b.s > 62;
      b.wake!.material.opacity = Math.min(.8, b.v / 12);
      b.wake!.material.color.setScalar(1 - ENV.uNight.value * .8);
    });
  }
  tick(dt: number) {
    if (!this.group.visible) return;
    this.glass.emissiveIntensity = ENV.uNight.value * .9;
    // Long gaps, such as a hidden tab, are not made up for.
    this.runs.step(Math.min(dt, .25));
    this.pose();
  }
  positions() { return this.runs.positions(); }
  get halts() { return this.runs.halts; }
  services(halt: string) { return this.runs.services(halt); }
  call(v: number) { return this.runs.call(v); }
  depart(v: number) { const b = this.runs.boats[v]; b.wait = Math.min(b.wait, 4); }
  held(v: number) { const b = this.runs.boats[v]; return b.wait <= 0 && b.v < .05; }
  carry() { /* boats turn round at the end of their route, so nobody has to be put off */ }
  body(v: number) { return this.runs.boats[v].group!; }
  skip(until: () => boolean) {
    let n = 0;
    while (!until() && n++ < 40000) this.runs.step(.1);
    this.pose();
    return until();
  }
}
