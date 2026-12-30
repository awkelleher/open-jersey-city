// Places whose front opens up: a garage door rolled overhead, a room you can walk into, and tables outside.
// That the front is a garage door, with a bar inside and picnic tables on the sidewalk, is local knowledge
// (config/local_features.json). Sizes, layout, fittings, opening hours and customers are ILLUSTRATIVE.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Venue } from './data';
import { ENV } from './env';
import type { Seat } from './pedestrians';

type Ground = (x: number, y: number) => number;
type V3 = [number, number, number];
const STEEL = 0x3a3f44, WOOD = 0x8a5a34, DARK = 0x4a2f1f, TEAK = 0xa9713f, BENCH = 0.46, RAMP = 1.1;

/** Coloured solids merged into one mesh. x runs along the front (right when you face it), y up, z out to the street. */
class Joiner {
  private parts: THREE.BufferGeometry[] = [];
  private add(g: THREE.BufferGeometry, c: number) {
    g.deleteAttribute('uv');
    const n = g.getAttribute('position').count, a = new Float32Array(n * 3), k = new THREE.Color(c);
    for (let i = 0; i < n; i++) k.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.parts.push(g);
    return this;
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, c: number, turn: V3 = [0, 0, 0]) { return this.add(new THREE.BoxGeometry(w, h, d).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn))).translate(x, y, z), c); }
  rod(a: V3, b: V3, r: number, c: number, r2 = r, sides = 8) {
    const p = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(p), l = d.length();
    return this.add(new THREE.CylinderGeometry(r2, r, l, sides).translate(0, l / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(...a), c);
  }
  tube(points: V3[], r: number, c: number, closed = false) { return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed), points.length * 6, r, 6, closed), c); }
  ball(x: number, y: number, z: number, r: number, c: number, tall = 1) { return this.add(new THREE.SphereGeometry(r, 10, 8).scale(1, tall, 1).translate(x, y, z), c); }
  /** A flat four-sided face, corners given anticlockwise from above. */
  face(a: V3, b: V3, c: V3, d: V3, colour: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d].flat(), 3));
    g.computeVertexNormals();
    return this.add(g, colour);
  }
  mesh(m: THREE.Material, name: string) { const g = mergeGeometries(this.parts.map((p) => p.index ? p.toNonIndexed() : p)), o = new THREE.Mesh(g, m); o.name = name; o.castShadow = o.receiveShadow = true; return o; }
}

/** Lamp light inside, without adding a real lamp: that would rebuild every shader in the model. */
function lit() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = ENV.uNight;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight; varying vec3 vAt;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ // warm pools of light under the lamps over the bar, fading towards the floor and the street
  float bar = exp(-pow((vAt.z + 5.4) / 2.0, 2.0)), low = mix(.55, 1.0, smoothstep(0.0, 1.4, vAt.y)), deep = smoothstep(.2, -1.6, vAt.z);
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, .80, .56) * (.26 + .50 * bar) * low * deep * (1.0 - .35 * uNight);
}`);
  };
  m.customProgramCacheKey = () => 'jc-garage-v1';
  return m;
}
/** Bricks painted on the inside of the room. */
function brickwork(j: Joiner, a: V3, b: V3, height: number, colour: number, long = 0.4, high = 0.2) {
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]), angle = -Math.atan2(b[2] - a[2], b[0] - a[0]), rows = Math.round(height / high), base = new THREE.Color(colour), c = new THREE.Color();
  for (let i = 0; i < rows; i++) {
    const n = Math.ceil(len / long), y = (i + 0.5) * height / rows;
    for (let k = 0; k <= n; k++) {
      const s = Math.max(0, (k - (i % 2 ? 0.5 : 0)) * len / n), e = Math.min(len, (k + (i % 2 ? 0.5 : 1)) * len / n);
      if (e - s < 0.02) continue;
      const m = (s + e) / 2 / len, tone = 0.86 + 0.24 * Math.abs(Math.sin(i * 12.9 + k * 78.2) * 43758.5 % 1);
      c.copy(base).multiplyScalar(tone);
      j.box(a[0] + (b[0] - a[0]) * m, y, a[2] + (b[2] - a[2]) * m, e - s - 0.01, height / rows - 0.01, 0.03, c.getHex(), [0, angle, 0]);
    }
  }
}

export class Garage {
  group = new THREE.Group();
  /** height of the floor, level with the sidewalk */
  readonly floor: number;
  private door: THREE.Mesh;
  private rolled: THREE.Mesh;
  private bulbs: THREE.MeshBasicMaterial[] = [];
  open = true;
  private cos: number; private sin: number;
  private outer: number[] = [];

  constructor(readonly venue: Venue, private surface: Ground) {
    const v = venue, { width: W, height: H } = v.door, out = lit(), day = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    // the way out to the street, in data coordinates
    this.cos = v.front.nx; this.sin = v.front.ny;
    const edge = (a: number) => { const [x, y] = this.at(a, this.reach(a) + 0.3); return surface(x, y); };
    this.floor = edge(0) + 0.02;
    const [from, to] = v.apron.along;
    for (let a = from; a <= to + 0.01; a += (to - from) / 12) this.outer.push(edge(a));
    this.group.name = v.id;
    this.group.position.set(v.front.x, this.floor, -v.front.y);
    this.group.rotation.y = Math.atan2(v.front.nx, -v.front.ny);

    // ---------------------------------------------- the pavement in front
    const pave = new Joiner(), N = 12, w = (to - from) / N;
    for (let i = 0; i < N; i++) {
      const a = from + w * (i + 0.5), r = this.reach(a), rise = ((this.outer[i] + this.outer[i + 1]) / 2 - this.floor) / r;
      for (let k = 0; k < 2; k++) { const d = r / 2, z = d * (k + 0.5); pave.box(a, z * rise - 0.2, z - 0.02, w - 0.012, 0.4, d - 0.012, (i * 7 + k * 3) % 5 ? 0xb3aea4 : 0xa8a298, [-Math.atan(rise), 0, 0]); }
    }
    // sloping down to the ground at each end
    for (const [k, a] of [from, to].entries()) {
      const s = k ? 1 : -1, P = (x: number, z: number): V3 => { const [px, py] = this.at(x, z); return [x, (z > 0.1 ? this.rise(a, z) : 0) * Number(x === a) + (x === a ? 0 : surface(px, py) + 0.01 - this.floor), z]; };
      for (const [z0, z1] of [[0, this.reach(a) / 2], [this.reach(a) / 2, this.reach(a)]]) { const q = [P(a, z0), P(a, z1), P(a + s * RAMP, z1), P(a + s * RAMP, z0)]; if (k) pave.face(q[0], q[1], q[2], q[3], 0xaba599); else pave.face(q[3], q[2], q[1], q[0], 0xaba599); }
    }
    const paving = pave.mesh(day, 'pavement');
    paving.castShadow = false;

    // ---------------------------------------------- the room
    const half = v.room.width / 2, D = v.room.depth, T = v.room.height, back = -D, r = new Joiner();
    brickwork(r, [-half, 0, back], [half, 0, back], T, 0x8d4a35, 0.26, 0.095);
    brickwork(r, [-half, 0, -0.2], [-half, 0, back], T, 0xb9b0a2);
    brickwork(r, [half, 0, back], [half, 0, -0.2], T, 0xb9b0a2);
    r.box(0, -0.11, back / 2 - 0.1, half * 2, 0.2, D, 0x8a8781).box(0, T + 0.05, back / 2 - 0.1, half * 2, 0.1, D, 0x2f2b28);
    for (let z = -1.2; z > back; z -= 1.25) r.box(0, T - 0.09, z, half * 2, 0.18, 0.12, DARK);
    for (const s of [-1, 1]) r.box(s * (W / 2 + (half - W / 2) / 2), T / 2, -0.25, half - W / 2, T, 0.08, 0xb9b0a2);
    r.box(0, (H + T) / 2, -0.25, W, T - H, 0.08, 0xb9b0a2);
    // the opening's steel frame, the tracks, and the door folded up under the ceiling
    for (const s of [-1, 1]) {
      r.box(s * (W / 2 - 0.05), H / 2, -0.12, 0.1, H, 0.42, STEEL);
      r.rod([s * (W / 2 + 0.06), 0, -0.33], [s * (W / 2 + 0.06), H - 0.1, -0.33], 0.025, 0x9aa0a4).tube([[s * (W / 2 + 0.06), H - 0.1, -0.33], [s * (W / 2 + 0.06), H + 0.14, -0.42], [s * (W / 2 + 0.06), H + 0.22, -0.7]], 0.025, 0x9aa0a4).rod([s * (W / 2 + 0.06), H + 0.22, -0.7], [s * (W / 2 + 0.06), H + 0.22, -3.3], 0.025, 0x9aa0a4);
    }
    r.box(0, H - 0.05, -0.12, W, 0.1, 0.42, STEEL);
    r.rod([-W / 2, H + 0.38, -0.42], [W / 2, H + 0.38, -0.42], 0.045, 0x777c80);
    const bar = v.room.bar, bz = -bar.back, L = bar.length;
    // the bar
    r.box(0, 0.52, bz, L, 1.04, 0.5, DARK).box(0, 1.08, bz + 0.05, L + 0.14, 0.07, 0.74, WOOD);
    for (let i = 0; i < 14; i++) r.box(-L / 2 + (i + 0.5) * L / 14, 0.54, bz + 0.262, L / 14 - 0.02, 0.92, 0.03, i % 3 ? 0x6e4526 : 0x7c4f2d);
    r.rod([-L / 2 + 0.05, 0.2, bz + 0.42], [L / 2 - 0.05, 0.2, bz + 0.42], 0.024, 0xb08a45);
    // taps, glasses and the shelves behind
    r.rod([-0.5, 1.4, bz - 0.05], [0.5, 1.4, bz - 0.05], 0.035, 0xb9bdc0).rod([-0.36, 1.1, bz - 0.05], [-0.36, 1.4, bz - 0.05], 0.03, 0xb9bdc0).rod([0.36, 1.1, bz - 0.05], [0.36, 1.4, bz - 0.05], 0.03, 0xb9bdc0);
    [0xc0392b, 0xe0a030, 0x2e6da4, 0x3c7a45, 0xeae3d2].forEach((c, i) => r.rod([-0.4 + i * 0.2, 1.4, bz - 0.02], [-0.4 + i * 0.2, 1.64, bz + 0.02], 0.014, c, 0.024));
    for (let i = 0; i < 6; i++) { const x = [-1.7, -1.35, -0.95, 1.0, 1.4, 1.75][i]; r.rod([x, 1.115, bz + 0.12], [x, 1.255, bz + 0.12], 0.032, i % 2 ? 0xd9992b : 0xe6c37a, 0.04).rod([x, 1.255, bz + 0.12], [x, 1.28, bz + 0.12], 0.04, 0xf6efe0); }
    r.box(0, 0.45, back + 0.24, L, 0.9, 0.42, 0x5a3a24).box(0, 0.93, back + 0.26, L + 0.06, 0.05, 0.48, WOOD);
    const glass = [0x2f5d3a, 0x7a3b1d, 0xc98a2b, 0xdfe6e4, 0x1f3f5c, 0x8c1f2a, 0xb7c9a0];
    for (let s = 0; s < 3; s++) {
      const y = 1.42 + s * 0.4;
      r.box(0, y, back + 0.17, L - 0.1, 0.035, 0.24, WOOD);
      for (let i = 0; i < 22; i++) {
        if (s === 1 && i > 6 && i < 15) continue; // room for the sign
        const x = -L / 2 + 0.2 + i * (L - 0.4) / 21, q = (i * 5 + s * 3) % 7, h = 0.2 + (q % 3) * 0.03;
        r.rod([x, y + 0.02, back + 0.17], [x, y + 0.02 + h * 0.68, back + 0.17], 0.034, glass[q]).rod([x, y + 0.02 + h * 0.68, back + 0.17], [x, y + 0.02 + h, back + 0.17], 0.013, glass[q]);
      }
    }
    // stools, a ledge along one wall with buoys over it, and traps in the corner
    this.stools = Array.from({ length: bar.stools }, (_, i) => -L / 2 + 0.45 + i * (L - 0.9) / (bar.stools - 1));
    for (const x of this.stools) { r.rod([x, 0.72, bz + 0.78], [x, 0.78, bz + 0.78], 0.18, TEAK, 0.18, 14); for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; r.rod([x + Math.cos(a) * 0.12, 0.72, bz + 0.78 + Math.sin(a) * 0.12], [x + Math.cos(a) * 0.2, 0, bz + 0.78 + Math.sin(a) * 0.2], 0.014, STEEL); } }
    r.box(-half + 0.2, 1.05, -2.6, 0.34, 0.05, 2.6, WOOD);
    for (const z of [-1.5, -2.6, -3.7]) r.box(-half + 0.12, 0.92, z, 0.2, 0.22, 0.05, STEEL);
    [0xd9462f, 0xf0c23b, 0x2f77b5, 0xf2efe6, 0x3b9a5f].forEach((c, i) => { const z = -1.5 - i * 0.55, y = 1.95 - (i % 2) * 0.16; r.rod([-half + 0.12, y - 0.17, z], [-half + 0.12, y + 0.13, z], 0.075, c, 0.075, 12).rod([-half + 0.12, y - 0.02, z], [-half + 0.12, y + 0.04, z], 0.078, 0xf7f3e8, 0.078, 12).ball(-half + 0.12, y + 0.13, z, 0.075, c, 0.6).rod([-half + 0.12, y + 0.15, z], [-half + 0.05, y + 0.42, z], 0.006, 0xcbb98d); });
    for (const [y, turn] of [[0.24, 0], [0.7, 0.12]] as const) {
      for (let i = 0; i < 7; i++) r.box(half - 0.42, y + 0.2, -1.55 + i * 0.13 - 0.4, 0.62, 0.02, 0.05, 0x9c7a4c, [0, turn, 0]);
      for (const s of [-1, 1]) for (const h of [-0.2, 0, 0.2]) r.box(half - 0.42 + s * 0.31, y + h, -1.56, 0.03, 0.04, 0.9, 0x9c7a4c, [0, turn, 0]);
      for (const z of [-2, -1.12]) r.box(half - 0.42, y, z, 0.62, 0.42, 0.02, 0x7e6a45, [0, turn, 0]);
    }
    const room = r.mesh(out, 'room');

    // ---------------------------------------------- lights
    const glow = new Joiner(), red = new Joiner(), wire = new Joiner();
    for (const s of [-1.3, 0, 1.3]) { wire.rod([s, T, bz + 0.2], [s, 2.35, bz + 0.2], 0.008, 0x111111).rod([s, 2.2, bz + 0.2], [s, 2.36, bz + 0.2], 0.15, 0x24493f, 0.04, 14); glow.ball(s, 2.19, bz + 0.2, 0.06, 0xffffff); }
    for (const z of [-0.9, -2.2, -3.4]) {
      const pts: V3[] = Array.from({ length: 13 }, (_, i) => [-half + 0.1 + i * (half * 2 - 0.2) / 12, T - 0.32 - Math.sin(i / 12 * Math.PI) * 0.22, z]);
      wire.tube(pts, 0.006, 0x111111);
      pts.slice(1, -1).forEach((p) => glow.ball(p[0], p[1] - 0.05, p[2], 0.032, 0xffffff, 1.25));
    }
    // a neon lobster over the bottles
    const ly = 1.98, lz = back + 0.32, N3 = (x: number, y: number): V3 => [x, ly + y, lz];
    red.tube([N3(-0.42, 0), N3(-0.2, 0.085), N3(0.1, 0.08), N3(0.2, 0), N3(0.1, -0.08), N3(-0.2, -0.085)], 0.014, 0xffffff, true);
    for (const x of [-0.22, -0.1, 0.02]) red.tube([N3(x, 0.08), N3(x + 0.02, 0), N3(x, -0.08)], 0.009, 0xffffff);
    red.tube([N3(-0.42, 0), N3(-0.56, 0.12), N3(-0.62, 0), N3(-0.56, -0.12)], 0.012, 0xffffff, true);
    for (const s of [-1, 1]) {
      red.tube([N3(0.15, s * 0.06), N3(0.28, s * 0.16), N3(0.36, s * 0.13)], 0.011, 0xffffff).tube([N3(0.36, s * 0.13), N3(0.46, s * 0.23), N3(0.62, s * 0.19), N3(0.5, s * 0.14), N3(0.6, s * 0.09), N3(0.44, s * 0.07)], 0.012, 0xffffff, true);
      for (const x of [-0.12, -0.02, 0.08]) red.tube([N3(x, s * 0.08), N3(x - 0.05, s * 0.17), N3(x - 0.03, s * 0.21)], 0.008, 0xffffff);
      red.tube([N3(0.2, s * 0.02), N3(0.36, s * 0.045), N3(0.5, s * 0.015)], 0.006, 0xffffff);
    }
    const bulb = new THREE.MeshBasicMaterial({ vertexColors: true }), neon = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(3.2, 0.42, 0.28) });
    this.bulbs.push(bulb);

    // ---------------------------------------------- the door, up and down
    const panel = (j: Joiner, y: number, z: number, flat: boolean) => {
      const h = H / 5 - 0.012;
      j.box(0, y, z, W + 0.08, flat ? 0.045 : h, flat ? h : 0.045, 0xd8d5cc);
      for (let i = 0; i < 4; i++) j.box(-W / 2 + (i + 0.5) * W / 4, y - (flat ? 0.026 : 0), z + (flat ? 0 : 0.026), W / 4 - 0.16, flat ? 0.006 : h - 0.16, flat ? h - 0.16 : 0.006, 0xc4c0b5);
    };
    const up = new Joiner(), down = new Joiner();
    for (let i = 0; i < 5; i++) { panel(up, H + 0.22, -0.95 - i * H / 5, true); panel(down, (i + 0.5) * H / 5, -0.3, false); }
    this.rolled = up.mesh(out, 'door-up');
    this.door = down.mesh(day, 'door-down');

    // ---------------------------------------------- tables outside
    const t = new Joiner();
    for (const { along, out: z0 } of v.tables) {
      const y0 = this.rise(along, z0);
      const at = (x: number, y: number, z: number, w: number, h: number, d: number, c: number, turn?: V3) => t.box(along + x, y0 + y, z0 + z, w, h, d, c, turn);
      for (let i = -2; i <= 2; i++) at(0, 0.75, i * 0.148, 1.9, 0.04, 0.138, i % 2 ? 0xa8743f : 0x9b6936);
      for (const s of [-1, 1]) {
        for (const q of [-0.075, 0.075]) at(0, BENCH - 0.02, s * 0.72 + q, 1.9, 0.04, 0.14, q > 0 ? 0xa8743f : 0x9b6936);
        at(s * 0.66, BENCH - 0.075, 0, 0.045, 0.09, 1.62, 0x855829); at(s * 0.66, 0.7, 0, 0.045, 0.08, 0.72, 0x855829);
        for (const q of [-1, 1]) t.rod([along + s * 0.7, y0, z0 + q * 0.62], [along + s * 0.7, y0 + 0.72, z0 + q * 0.24], 0.042, 0x855829, 0.042, 4);
      }
      // a basket, a bottle and some glasses
      t.rod([along - 0.3, y0 + 0.77, z0], [along - 0.3, y0 + 0.82, z0], 0.09, 0xb5342a, 0.12, 12).rod([along + 0.05, y0 + 0.77, z0 - 0.1], [along + 0.05, y0 + 0.93, z0 - 0.1], 0.028, 0x8c1f1a, 0.018);
      for (const [x, z] of [[-0.6, 0.18], [0.35, 0.2], [0.55, -0.2], [-0.15, -0.22]]) t.rod([along + x, y0 + 0.77, z0 + z], [along + x, y0 + 0.9, z0 + z], 0.03, 0xe0a83a, 0.036);
    }
    const tables = t.mesh(day, 'picnic-tables');

    const lamps = glow.mesh(bulb, 'bulbs'), sign = red.mesh(neon, 'neon');
    lamps.castShadow = sign.castShadow = lamps.receiveShadow = sign.receiveShadow = false;
    this.group.add(paving, room, wire.mesh(day, 'wires'), lamps, sign, this.rolled, this.door, tables);
    this.update(12 * 60);
  }
  private stools: number[] = [];

  /** How far the pavement runs out from the wall at a point along the front. */
  private reach(a: number) { const { along: [p, q], out } = this.venue.apron; return out[0] + (out[1] - out[0]) * Math.max(0, Math.min(1, (a - p) / (q - p))); }
  /** Height of the pavement above the floor. */
  private rise(a: number, d: number) {
    const [p, q] = this.venue.apron.along, t = Math.max(0, Math.min(11.999, ((a - p) / (q - p)) * 12)), i = Math.floor(t);
    return (this.outer[i] + (this.outer[i + 1] - this.outer[i]) * (t - i) - this.floor) * Math.min(1, d / this.reach(a));
  }
  /** Data coordinates of a point given along the front and out from it. */
  at(along: number, out: number): [number, number] { const { x, y } = this.venue.front; return [x - this.sin * along + this.cos * out, y + this.cos * along + this.sin * out]; }
  private local(x: number, y: number): [number, number] { const dx = x - this.venue.front.x, dy = y - this.venue.front.y; return [-dx * this.sin + dy * this.cos, dx * this.cos + dy * this.sin]; }

  /** Floor or pavement height, where this place has any. */
  floorAt(x: number, y: number): number | undefined {
    const [a, d] = this.local(x, y), { along: [p, q] } = this.venue.apron, { width, depth } = this.venue.room;
    if (d < 0.05) return d > -depth && Math.abs(a) < width / 2 ? this.floor : undefined;
    if (d >= this.reach(a)) return undefined;
    if (a >= p && a <= q) return this.floor + this.rise(a, d);
    const off = Math.max(p - a, a - q) / RAMP;
    return off < 1 ? (this.floor + this.rise(a, d)) * (1 - off) + this.surface(x, y) * off : undefined;
  }
  /** Room to walk in: through the open door and up to the bar. */
  free(x: number, y: number) {
    const [a, d] = this.local(x, y), { width, depth, bar } = this.venue.room;
    if (!this.open || d > 0.06 || d < -depth) return false;
    if (d > -0.35) return Math.abs(a) < this.venue.door.width / 2 - 0.05;
    return Math.abs(a) < width / 2 - 0.05 && d > -bar.back + 0.55;
  }
  /** Something to bump into: a table outside. */
  blocked(x: number, y: number) { const [a, d] = this.local(x, y); return d > 0 && d < 4 && this.venue.tables.some((t) => Math.abs(a - t.along) < 0.95 && Math.abs(d - t.out) < 0.82); }

  /** Where people sit and stand. They leave with the light, the rain or the closing of the door. */
  seats(): Seat[] {
    const out: Seat[] = [], street = this.group.rotation.y, bar = this.venue.room.bar, dry = () => this.open && ENV.uWet.value < 0.4 && ENV.uSnow.value < 0.3;
    const put = (along: number, d: number, seat: number, turn: number, when: () => boolean, pose: Seat['pose'] = 'sit') => { const [x, y] = this.at(along, d); out.push({ x, y, z: this.floor + (d > 0 ? this.rise(along, d) : 0), yaw: street + turn, seat, pose, out: when }); };
    this.venue.tables.forEach((t, i) => { for (const [x, s] of [[-0.45, 1], [0.42, 1], [-0.4, -1], [0.5, -1]].filter((_, k) => (k + i) % 4 !== 3)) put(t.along + x, t.out + s * 0.72, BENCH, s > 0 ? Math.PI : 0, dry); });
    this.stools.forEach((x, i) => { if (i % 2 === 0) put(x, -bar.back + 0.82, 0.78, Math.PI, () => this.open); });
    put(0.75, -bar.back - 0.55, 0, 0, () => this.open, 'stand');
    return out;
  }

  update(minutes: number) {
    const [from, to] = this.venue.hours, h = (minutes / 60) % 24;
    this.open = h >= from && h < to;
    this.door.visible = !this.open;
    this.rolled.visible = this.open;
    for (const n of ['room', 'bulbs', 'neon', 'wires']) this.group.getObjectByName(n)!.visible = this.open;
    const k = 1.5 + 1.6 * ENV.uNight.value;
    for (const b of this.bulbs) b.color.setRGB(k, k * 0.78, k * 0.48);
  }
}
