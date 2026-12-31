// Courtyards raised above the street, one with a pool (`yard` under `fronts` in config/local_features.json).
// Every way in is the same: two flights of steps, a gate between brick posts and the oval sign.
// The outlines of the pool, the hot tub and the beds are traced from the aerial photo and the heights are the lidar's.
// The steps, gate, railings and sign follow a resident's photograph. Plants, loungers and paving are ILLUSTRATIVE.
// Its brick walls are `relief` of the building (src/facades.ts). The gates are shut: nobody walks in, but you can land.
import * as THREE from 'three';
import type { Building, Courtyard } from './data';
import { ENV } from './env';
import { Solid } from './waterfront';

const IRON = 0x17191a, SOIL = 0x4a3a2c, GREENS = [0x34502c, 0x3f5f33, 0x2b4426], HEDGE = [0x44632f, 0x52733a, 0x385428];
const within = (r: number[][], u: number, v: number) => { let on = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > v !== r[j][1] > v && u < (r[j][0] - r[i][0]) * (v - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) on = !on; return on; };

function frame(y: Courtyard) {
  const [[ax, ay], [bx, by]] = y.axis, l = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / l, dy = (by - ay) / l;
  return { a: Math.atan2(dy, dx), at: (u: number, v: number): [number, number] => [ax + dx * u - dy * v, ay + dy * u + dx * v], into: (x: number, z: number): [number, number] => [(x - ax) * dx + (z - ay) * dy, (z - ay) * dx - (x - ax) * dy] };
}

/** How high the courtyard, its steps and its planters stand at a point, above sea level. The pool is waist deep. */
export function yardTop(b: Building) {
  const y = b.facade.yard!, f = frame(y), s = y.stairs, us = y.terraces.flatMap((t) => [t[0], t[2]]), vs = y.terraces.flatMap((t) => [t[1], t[3]]);
  const box = [Math.min(...us), s.front + Math.min(...y.entrances.map((e) => e[1])), Math.max(...us), Math.max(...vs)];
  return (x: number, z: number) => {
    const [u, v] = f.into(x, z);
    if (u < box[0] || u > box[2] || v < box[1] || v > box[3]) return -Infinity;
    if (y.terraces.some(([a, c, d, e]) => u >= a && u <= d && v >= c && v <= e)) return b.gnd + y.z - (y.pool && within(y.pool, u, v) ? 1.05 : 0);
    for (const [eu, ev, foot] of y.entrances) {
      const p = u - eu, q = v - ev;
      if (p >= s.from && p <= s.to && q >= s.front && q <= s.back) return b.gnd + foot + (s.rise - foot) * Math.max(0, Math.min(1, (p - s.from) / (s.landing[0] - s.from), (s.to - p) / (s.to - s.landing[1])));
    }
    return -Infinity;
  };
}

const texture = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
};
/** Concrete pavers, 20 by 40 cm. */
const pavers = () => {
  const t = texture(256, 256, (g) => {
    g.fillStyle = '#9c8c7c'; g.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 8; r++) for (let c = -1; c < 4; c++) { g.fillStyle = ['#bba897', '#b3a08f', '#c2b09f', '#b8a493', '#ae9b8b'][(r * 3 + c * 7 + 7) % 5]; g.fillRect(c * 64 + (r % 2) * 32 + 1, r * 32 + 1, 62, 30); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
};

export function courtyard(b: Building) {
  const y = b.facade.yard!, f = frame(y), g = b.gnd, group = new THREE.Group(), s = new Solid(), iron = new Solid();
  group.name = 'courtyard';
  let seed = 7;
  const r = () => { seed = Math.sin(seed * 12.9898 + 4.1) * 43758.5453; return seed -= Math.floor(seed); };
  const P = (u: number, v: number, z: number) => { const [x, n] = f.at(u, v); return [x, g + z, -n]; };
  const box = (u0: number, v0: number, u1: number, v1: number, z0: number, z1: number, c: number, into = s) => { const [x, n] = f.at((u0 + u1) / 2, (v0 + v1) / 2); into.box(x, n, g + z0, g + z1, u1 - u0, v1 - v0, f.a, c); };
  /** a square bar between two points */
  const bar = (p: number[], q: number[], t: number) => {
    const A = new THREE.Vector3(...(P(p[0], p[1], p[2]) as [number, number, number])), B = new THREE.Vector3(...(P(q[0], q[1], q[2]) as [number, number, number])), k = B.clone().sub(A).normalize();
    const e = (Math.abs(k.y) > .9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).cross(k).normalize().multiplyScalar(t / 2), h = e.clone().cross(k).normalize().multiplyScalar(t / 2);
    const c = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => e.clone().multiplyScalar(i).addScaledVector(h, j));
    c.forEach((o, i) => { const n = c[(i + 1) % 4]; iron.quad(A.clone().add(o).toArray(), A.clone().add(n).toArray(), B.clone().add(n).toArray(), B.clone().add(o).toArray(), IRON); });
  };
  /** Pickets between two rails; the foot may climb. */
  const fence = (u0: number, v0: number, z0: number, u1: number, v1: number, z1: number, high: number) => {
    const long = Math.hypot(u1 - u0, v1 - v0), n = Math.round(long / .14), at = (t: number, h: number) => [u0 + (u1 - u0) * t, v0 + (v1 - v0) * t, z0 + (z1 - z0) * t + h];
    for (const h of [.12, high - .14]) bar(at(0, h), at(1, h), .035);
    for (let i = 0; i <= n; i++) bar(at(i / n, .02), at(i / n, high), .018);
    const posts = Math.max(1, Math.round(long / 2.3));
    for (let i = 0; i <= posts; i++) bar(at(i / posts, 0), at(i / posts, high + .06), .065);
  };
  /** Leaves through a rounded shape, thickest near its outside. */
  const leaves = (u: number, v: number, z: number, wide: number, tall: number, n: number, size: number, colours: number[], cone = 0) => {
    const c = P(u, v, z);
    for (let i = 0; i < n; i++) {
      const t = r() * 6.283, k = r() * 2 - 1, q = .5 + .55 * Math.sqrt(r()), flat = Math.sqrt(1 - k * k) * (1 - cone * (k + 1) / 2), L = size * (.7 + r() * .6);
      const m = [c[0] + Math.cos(t) * flat * q * wide, c[1] + k * q * tall, c[2] + Math.sin(t) * flat * q * wide], d1 = [r() - .5, r() - .5, r() - .5], d2 = [r() - .5, r() - .5, r() - .5];
      const go = (o: number, e: number) => m.map((p, w) => p + d1[w] * o * L * 2 + d2[w] * e * L * 1.3);
      s.quad(go(-1, 0), go(0, 1), go(1, 0), go(0, -1), colours[i % colours.length]);
    }
  };

  // paving, with the pool and the hot tub let into it
  const stone = new THREE.MeshStandardMaterial({ map: pavers(), roughness: .92 }), basins = y.pool ? [y.pool] : [];
  if (y.tub) { const [tu, tv, tr] = y.tub; basins.push(Array.from({ length: 28 }, (_, i) => [tu + Math.cos(i / 28 * 6.2832) * tr, tv + Math.sin(i / 28 * 6.2832) * tr])); }
  const plate = (ring: number[][], holes: number[][][], z: number, m: THREE.Material, scale = 1.6) => {
    const shape = new THREE.Shape(ring.map(([u, v]) => new THREE.Vector2(u, v)));
    shape.holes.push(...holes.map((h) => new THREE.Path(h.map(([u, v]) => new THREE.Vector2(u, v)))));
    const q = new THREE.ShapeGeometry(shape), pos = q.getAttribute('position'), uv = q.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) { const u = pos.getX(i), v = pos.getY(i); uv.setXY(i, u / scale, v / scale); pos.setXYZ(i, ...(P(u, v, z) as [number, number, number])); }
    q.computeVertexNormals();
    const mesh = new THREE.Mesh(q, m); mesh.receiveShadow = true; group.add(mesh); return mesh;
  };
  for (const [u0, v0, u1, v1] of y.terraces) plate([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], basins.filter((q) => q[0][0] > u0 && q[0][0] < u1), y.z, stone);
  const tile = new THREE.MeshStandardMaterial({ color: '#7fc4cf', roughness: .5 });
  const water = new THREE.MeshStandardMaterial({ color: '#2fa3b8', roughness: .06, transparent: true, opacity: .62, envMapIntensity: 1.2, emissive: '#1c8fa8' });
  basins.forEach((ring, n) => {
    const deep = n ? .9 : 1.5;
    plate(ring, [], y.z - deep, tile);
    const w = plate(ring, [], y.z - .12, water); w.receiveShadow = false;
    // lamps under the water after dark
    w.onBeforeRender = () => { water.emissiveIntensity = .12 + ENV.uNight.value * .75; };
    ring.forEach(([u, v], i) => {
      const [p, q] = ring[(i + 1) % ring.length], l = Math.hypot(p - u, q - v), mu = (u + p) / 2, mv = (v + q) / 2, [x, z] = f.at(mu, mv);
      s.quad(P(u, v, y.z - deep), P(p, q, y.z - deep), P(p, q, y.z), P(u, v, y.z), 0x8fcfd8);
      s.box(x, z, g + y.z - .04, g + y.z + .05, l + .12, .34, f.a + Math.atan2(q - v, p - u), 0xd9d0c0); // coping
    });
  });

  // raised beds with a pale rim
  for (const [u0, v0, u1, v1] of y.beds) {
    box(u0, v0, u1, v1, y.z - .1, y.z + .38, SOIL);
    for (const [a, c, d, e] of [[u0, v0, u1, v0 + .22], [u0, v1 - .22, u1, v1], [u0, v0, u0 + .22, v1], [u1 - .22, v0, u1, v1]]) box(a, c, d, e, y.z - .1, y.z + .48, 0xcfc4b2);
    for (let i = 0, n = Math.round((u1 - u0) * (v1 - v0) / 2.6); i < n; i++) { const h = .35 + r() * .35; leaves(u0 + .5 + r() * (u1 - u0 - 1), v0 + .5 + r() * (v1 - v0 - 1), y.z + .4 + h * .7, h, h * .8, 70, .11, HEDGE); }
  }

  for (const [u0, v0, u1, v1, z, high] of y.fences) fence(u0, v0, z, u1, v1, z, high);
  const { text, wide, tall } = y.sign, plaque = new THREE.CircleGeometry(.5, 48);
  const face = new THREE.MeshStandardMaterial({ roughness: .5, map: texture(1024, Math.round(1024 * tall / wide), (c) => {
    const W = c.canvas.width, H = c.canvas.height, oval = (k: number) => { c.beginPath(); c.ellipse(W / 2, H / 2, W / 2 - k, H / 2 - k, 0, 0, 7); };
    oval(2); c.fillStyle = '#14171a'; c.fill(); oval(14); c.lineWidth = 5; c.strokeStyle = '#4b5054'; c.stroke();
    c.fillStyle = c.strokeStyle = '#f1efe8'; c.textAlign = 'center'; c.textBaseline = 'middle';
    const line = (t: string, h: number, size: number, max: number) => { c.font = `600 ${size}px Georgia, 'Times New Roman', serif`; c.fillText(t, W / 2, H * h, max); };
    line(text[0][0], .17, H * .17, W); c.lineWidth = 6; c.beginPath(); c.arc(W / 2, H * .165, H * .115, 0, 7); c.stroke();
    c.fillRect(W * .12, H * .32, W * .76, 6); line(text[0], .46, H * .23, W * .8); line(text[1], .63, H * .125, W * .72); c.fillRect(W * .12, H * .715, W * .76, 5); line(text[2], .8, H * .075, W * .62);
  }) });
  for (const [eu, ev, foot] of y.entrances) entrance(eu, ev, foot);

  function entrance(eu: number, ev: number, base: number) {
    // two flights up to a landing, between the sign's wall and the courtyard's
    const D = y.stairs, treads = 14, st = { from: D.from + eu, to: D.to + eu, landing: D.landing.map((u) => u + eu), front: D.front + ev, back: D.back + ev, rise: D.rise }, climb = (st.rise - base) / treads;
    for (const [a, e] of [[st.from, st.landing[0]], [st.to, st.landing[1]]]) for (let i = 0; i < treads; i++) {
      const p = a + (e - a) * i / treads;
      box(Math.min(p, e), st.front, Math.max(p, e), st.back, i ? base + climb * i : -.1, base + climb * (i + 1), i % 2 ? 0xa59d90 : 0x9d9588);
    }
    box(st.landing[0], st.front, st.landing[1], st.back, -.1, st.rise, 0xa59d90);
    const edge = st.front - .15;
    fence(st.from, edge, .55 + base * .7, st.landing[0], edge, st.rise + .1, .95); fence(st.landing[0], edge, st.rise + .1, st.landing[1], edge, st.rise + .1, .95); fence(st.landing[1], edge, st.rise + .1, st.to, edge, .55 + base * .7, .95);

    // the gate: two leaves under an arch, with a ring in the middle of each
    const { height } = y.gate, from = y.gate.from + eu, to = y.gate.to + eu, v = y.gate.at + ev, mid = (from + to) / 2, foot = st.rise;
    const arch = (t: number, lift: number): number[] => [from + (to - from) * t, v, foot + height + lift + Math.sin(Math.PI * t) * .42];
    for (let i = 0; i < 12; i++) for (const lift of [0, -.22]) bar(arch(i / 12, lift), arch((i + 1) / 12, lift), .045);
    for (let i = 0, n = Math.round((to - from) / .14); i <= n; i++) { const t = i / n, e = arch(t, 0); bar([e[0], v, foot + .06], e, .02); }
    for (const u of [from + .04, mid, to - .04]) bar([u, v, foot], [u, v, foot + height + (u === mid ? .3 : 0)], .06);
    for (const h of [.15, 1.1]) bar([from, v, foot + h], [to, v, foot + h], .04);
    for (let i = 0; i < 16; i++) { const o = (k: number) => [mid + Math.cos(k / 16 * 6.283) * .3, v - .02, foot + height - .55 + Math.sin(k / 16 * 6.283) * .3]; bar(o(i), o(i + 1), .035); }

    // shrubs under the sign
    const front = [st.from + .4, st.front - 1.65, st.to - .4, st.front - .35];
    box(front[0], front[1], front[2], front[3], -.1, base + .3, SOIL);
    for (const [bu, bv, size] of y.bushes) { const u = bu + eu, w = bv + ev;  const [x, , z] = P(u, w, 0), core = new THREE.Mesh(new THREE.IcosahedronGeometry(size * .82, 1), new THREE.MeshStandardMaterial({ color: '#31492a', roughness: 1 })); core.position.set(x, g + base + .3 + size * .75, z); group.add(core); leaves(u, w, base + .3 + size * .75, size, size * .85, 190, .075, HEDGE); }
    for (let u = front[0]; u < front[2]; u += .3) for (let i = 0; i < 5; i++) { const o = (k: number) => [u + .15 - Math.cos(k / 5 * Math.PI) * .15, front[1] - .06, base + .02 + Math.sin(k / 5 * Math.PI) * .36]; bar(o(i), o(i + 1), .016); }
    for (let i = 0; i < 40; i++) { const u = front[0] + .4 + r() * (front[2] - front[0] - .8), w = .08 + r() * .13, a = r(); box(u - w, front[1] + .1 + a * .3, u + w, front[1] + .1 + a * .3 + w, base + .26, base + .3 + w, [0xb3aa9c, 0x978f84, 0xc4bdb1][i % 3]); }

    // the oval sign
    const sign = new THREE.Mesh(plaque, face), [sx, , sz] = P(y.sign.at + eu, y.sign.in + ev, 0);
    sign.scale.set(y.sign.wide, y.sign.tall, 1); sign.position.set(sx, g + Math.min(y.sign.z + base * .5, D.rise - .06 - y.sign.tall / 2), sz); sign.rotation.y = f.a; group.add(sign);
  }

  // hedges on the planters by the sidewalk
  for (const [u0, v0, u1, v1, z, high] of y.hedges) {
    box(u0, v0, u1, v1, z - .5, z, SOIL); box(u0 + .15, v0 + .15, u1 - .15, v1 - .15, z, z + high * .82, 0x2f4727);
    for (let u = u0 + .35; u < u1; u += .55) for (let w = v0 + .35; w < v1; w += .6) leaves(u, w, z + high * .55, .42, high * .5, 46, .085, HEDGE);
  }

  for (const [u, w, wide, tall, z] of y.evergreens) {
    bar([u, w, z], [u, w, z + tall * .5], .2);
    leaves(u, w, z + tall * .54, wide, tall * .5, Math.round(wide * tall * 150), .15, GREENS, .55);
  }

  for (const [u, w, turn] of y.loungers) {
    const [x, n] = f.at(u, w), a = f.a + turn * Math.PI / 180, on = (d: number): [number, number] => [x + Math.cos(a) * d, n + Math.sin(a) * d];
    s.box(...on(-.2), g + y.z + .26, g + y.z + .32, 1.3, .62, a, 0xeeeae0);
    for (const d of [-.75, .35]) s.box(...on(d), g + y.z, g + y.z + .26, .06, .56, a, 0x8b8f90);
    const c = Math.cos(a), e = Math.sin(a), Q = (d: number, k: number, h: number) => [x + c * d - e * k, g + y.z + h, -(n + e * d + c * k)];
    s.quad(Q(.42, -.31, .3), Q(.42, .31, .3), Q(.95, .31, .78), Q(.95, -.31, .78), 0xeeeae0);
  }

  const metal = new THREE.Mesh(iron.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .35, side: THREE.DoubleSide }));
  metal.castShadow = true; group.add(s.mesh('courtyard-parts'), metal);
  return group;
}
