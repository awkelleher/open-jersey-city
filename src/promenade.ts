// What stands along the water at Exchange Place: the boardwalk's posts, lamps and seat walls, the 9/11 memorial, the
// covered walkway beside 15 Exchange Place, and the pier with its umbrellas, pavilions and playground.
//
// Places and heights are read from the lidar and the 2025 aerial photo, shapes and colours from a resident's
// photographs (config/local_features.json, `promenade`). What is only illustrative is said there, under `why`.
// The memorial's stone carries the date alone: the names on it are left out. Banners are left blank.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Promenade as Plan } from './data';
import { pairs } from './data';
import { Boardwalk } from './boardwalk';
import { ENV, lampLit } from './env';
import { inPolygon } from './land';
import { Solid, toShape } from './waterfront';

type V3 = [number, number, number];
type Ground = (x: number, y: number) => number;
const IRON = 0x1d2022, GRANITE = 0xa9a59c, STEEL = 0xa3a198;
const at3 = ([x, y, z]: V3) => new THREE.Vector3(x, z, -y);

/** Collects shapes of one material and makes a single mesh of them. */
class Heap {
  private parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, x = 0, y = 0, z = 0, turn = 0) {
    const q = (g.index ? g.toNonIndexed() : g.clone()).rotateY(turn).translate(x, z, -y);
    for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k);
    this.parts.push(q);
  }
  /** A round bar between two points. */
  rod(a: V3, b: V3, r: number, n = 6, r1 = r) {
    const p = at3(a), q = at3(b), d = q.clone().sub(p), g = new THREE.CylinderGeometry(r1, r, d.length(), n);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
    this.add(g);
  }
  mesh(m: THREE.Material, name: string) {
    const q = new THREE.Mesh(this.parts.length ? mergeGeometries(this.parts)! : new THREE.BufferGeometry(), m);
    q.name = name; q.castShadow = q.receiveShadow = true;
    return q;
  }
}
const lathe = (points: [number, number][], n: number) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), n);

/** Weathered grey boards, 14 cm wide, laid along the pier. */
function boards() {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = 1024; c.height = 512;
  let seed = 7;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 16; i++) {
    const v = 116 + r() * 34;
    g.fillStyle = `rgb(${v + 7},${v},${v - 9})`; g.fillRect(0, i * 32, 1024, 32);
    for (let k = 0; k < 26; k++) { g.fillStyle = `rgba(${r() < .5 ? '60,52,46' : '190,182,170'},${.05 + r() * .12})`; g.fillRect(r() * 900 - 80, i * 32 + 2 + r() * 28, 120 + r() * 400, 1 + r() * 1.5); }
    g.fillStyle = '#2f2a26'; g.fillRect(0, i * 32, 1024, 2.5); g.fillRect(r() * 1000, i * 32, 2.5, 32);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const dist = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(ax + dx * t - x, ay + dy * t - y); };

export class Promenade {
  group = new THREE.Group();
  /** Lamps that belong here, for the picture of their light. */
  static lamps(p: Plan) {
    return [...p.posts.filter((q) => q.lamp), ...p.twinLamps].map((q) => ({ x: q.x, y: q.y, hx: 1, hy: 0, mapped: true }));
  }
  /** Where the pier's boards, the playground and the boardwalk's own paving lie: no path is drawn there. */
  static boarded(p: Plan) { const paved = Boardwalk.covers(p.paving); return (x: number, y: number) => paved(x, y) || x > 400 && (inPolygon([p.pier.ring], x, y) || inPolygon([p.playground.fence], x, y)); }
  /** The pier's boards, to stand on. */
  readonly floor: THREE.Mesh;
  /** The memorial's terrace and its steps, to stand on. */
  terrace!: THREE.Mesh;
  private round: [number, number, number][] = [];
  private lines: [number, number, number, number, number][] = [];
  readonly blocked = (x: number, y: number) => x > 335 && x < 530 && (this.round.some(([a, b, r]) => Math.hypot(a - x, b - y) < r) || this.lines.some(([a, b, c, d, r]) => dist(x, y, a, b, c, d) < r));
  /** The small parts, drawn only when you are near. */
  private small = new THREE.Group();
  private palm!: THREE.Mesh;

  constructor(p: Plan, ground: Ground) {
    this.group.name = 'promenade';
    this.group.add(this.small);
    const paint = (color: string, roughness = .7, metalness = 0, extra = {}) => lampLit(new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: .55, ...extra }));
    const iron = new Heap(), stone = new Heap(), glow = new Heap(), s = new Solid(), fine = new Heap();
    const lit = new THREE.MeshStandardMaterial({ color: '#dcd8c8', roughness: .35, emissive: '#ffc37a', emissiveIntensity: 0 });

    // ---- the boardwalk: round concrete posts in the railing, some with a lamp on top
    const post = lathe([[.001, -.3], [.37, -.3], [.37, .84], [.345, .85], [.345, .87], [.37, .88], [.37, 1.1], [.33, 1.17], [.2, 1.215], [.001, 1.23]], 20);
    const pole = lathe([[.001, 0], [.2, 0], [.2, .08], [.13, .2], [.11, .5], [.13, .56], [.075, .6], [.05, 3.75], [.09, 3.8], [.09, 3.86], [.06, 3.9], [.12, 4.08], [.16, 4.16], [.001, 4.18]], 12);
    const urn = lathe([[.13, 4.17], [.19, 4.3], [.23, 4.5], [.21, 4.66], [.12, 4.74]], 14), cap = lathe([[.24, 4.62], [.24, 4.68], [.13, 4.76], [.03, 4.8], [.02, 4.9], [.001, 4.9]], 12);
    for (const q of p.posts) {
      const z = ground(q.x, q.y) + .07;
      stone.add(post, q.x, q.y, z); this.round.push([q.x, q.y, .4]);
      if (q.lamp) {
        iron.add(pole, q.x, q.y, z + 1.22); iron.add(cap, q.x, q.y, z + 1.22); glow.add(urn, q.x, q.y, z + 1.22);
        for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, e = (r: number, h: number): V3 => [q.x + Math.cos(a) * r, q.y + Math.sin(a) * r, z + 1.22 + h]; iron.rod(e(.14, 4.16), e(.245, 4.5), .012, 4); iron.rod(e(.245, 4.5), e(.26, 4.78), .012, 4); }
      }
    }
    // two steps of granite to sit on, along the beds of trees
    const bed = ([x, y]: [number, number], l: number, w: number, a: number, top: number, z: number) => s.box(x, y, z - .3, z + top, l, w, a, 0x5d5a41);
    for (const w of p.seatWalls) {
      const [[ax, ay], [bx, by]] = pairs(w.line), l = Math.hypot(bx - ax, by - ay), a = Math.atan2(by - ay, bx - ax), n = Math.round(l / 1.8), nx = Math.sin(a), ny = -Math.cos(a);
      for (let i = 0; i < n; i++) {
        const t = (i + .5) / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = ground(x + nx * .8, y + ny * .8), c = [GRANITE, 0xa29e96, 0xafaba2][(i * 7) % 3];
        s.box(x, y, z - .1, z + .86, l / n - .012, .42, a, c); s.box(x + nx * .46, y + ny * .46, z - .1, z + .43, l / n - .012, .5, a, c);
      }
      // the raised bed behind, and a low wall at each end of it
      const ux = Math.cos(a), uy = Math.sin(a), deep = w.bed, mid = (o: number, v: number): [number, number] => [ax + ux * o - nx * v, ay + uy * o - ny * v];
      bed(mid(l / 2, .2 + deep / 2), l - .8, deep, a, .84, ground(...mid(l / 2, -.8)));
      s.box(...mid(l / 2, deep), ground(...mid(l / 2, -.8)) - .3, ground(...mid(l / 2, -.8)) + .92, l, .42, a, 0xaba79d);
      for (const o of [.2, l - .2]) { const [x, y] = mid(o, (deep - .5) / 2), z = ground(...mid(o, -.9)); s.box(x, y, z - .3, z + .92, .42, deep + .92, a, 0xaba79d); }
      if (w.wide) {
        const [o0, o1, far] = w.wide, m = (o0 + o1) / 2, z = ground(...mid(m, -.8)), half = (far - deep) / 2;
        bed(mid(m, deep + half), o1 - o0 - .6, far - deep, a, .84, z);
        s.box(...mid(m, far), z - .3, z + .92, o1 - o0, .42, a, 0xaba79d);
        for (const o of [o0 + .2, o1 - .2]) s.box(...mid(o, deep + half), z - .3, z + .92, .42, far - deep, a, 0xaba79d);
        const r = Math.min(o1 - o0, far) / 2; this.lines.push([...mid(o0 + r, far - r), ...mid(o1 - r, far - r), r]);
      }
      this.lines.push([...mid(0, -.1), ...mid(l, -.1), .68], [...mid(deep / 2, deep / 2), ...mid(l - deep / 2, deep / 2), deep / 2]);
    }

    // a longer bed further south, behind one plain wall
    {
      const [A, B, C, D] = pairs(p.planter.ring), l = Math.hypot(B[0] - A[0], B[1] - A[1]), wide = Math.hypot(D[0] - A[0], D[1] - A[1]), a = Math.atan2(B[1] - A[1], B[0] - A[0]), n = Math.round(l / 8), top = p.planter.top;
      const at = (u: number, v: number): [number, number] => [A[0] + (B[0] - A[0]) * u + (D[0] - A[0]) * v, A[1] + (B[1] - A[1]) * u + (D[1] - A[1]) * v];
      for (let i = 0; i < n; i++) {
        const z = ground(...at((i + .5) / n, -.1)), m = 4;
        bed(at((i + .5) / n, .5), l / n, wide - .6, a, top - .08, z);
        for (const v of [.2 / wide, 1 - .2 / wide]) for (let j = 0; j < m; j++) s.box(...at((i + (j + .5) / m) / n, v), z - .6, z + top, l / n / m - .012, .4, a, [GRANITE, 0xa29e96, 0xafaba2][(i + j * 2) % 3]);
      }
      for (const u of [.2 / l, 1 - .2 / l]) { const z = ground(...at(u, 0)); s.box(...at(u, .5), z - .6, z + top, .4, wide, a, GRANITE); }
      const r = wide / 2; this.lines.push([...at(r / l, .5), ...at(1 - r / l, .5), r + .05]);
      for (const [P, Q] of [[A, D], [B, C]]) this.lines.push([P[0], P[1], Q[0], Q[1], .3]);
    }

    // ---- covered walkways: stone columns, steel beams and a glass roof
    const roofs = new Solid(), column = lathe([[.001, 0], [.5, 0], [.5, .16], [.44, .2], [.44, .3], [.355, .36], [.345, 2.2], [.3, 4.35], [.3, 4.42], [.33, 4.45], [.3, 4.48], [.33, 4.6], [.46, 4.68], [.46, 4.8], [.001, 4.8]], 22);
    for (const w of p.walkways) {
      const [A, B, C, D] = pairs(w.roof), g0 = ground((A[0] + C[0]) / 2, (A[1] + C[1]) / 2), top = g0 + w.top, k = (w.top - .75) / 4.8, thin = w.thick ?? 1;
      const at = (u: number, v: number): [number, number] => [A[0] + (B[0] - A[0]) * u + (D[0] - A[0]) * v, A[1] + (B[1] - A[1]) * u + (D[1] - A[1]) * v];
      const bar = (P: [number, number], Q: [number, number], z0: number, z1: number, wide: number, c: number) => s.box((P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2, z0, z1, Math.hypot(Q[0] - P[0], Q[1] - P[1]), wide, Math.atan2(Q[1] - P[1], Q[0] - P[0]), c);
      const long = Math.hypot(B[0] - A[0], B[1] - A[1]), wide = Math.hypot(D[0] - A[0], D[1] - A[1]);
      for (const [P, Q] of [[A, B], [B, C], [C, D], [D, A]]) bar(P, Q, top - .34, top, .16, STEEL);
      for (const v of [.18, .5, .82]) bar(at(0, v), at(1, v), top - .28, top - .08, .1, 0x7c7f7d);
      const n = Math.round(long / 1.5);
      for (let i = 1; i < n; i++) bar(at(i / n, 0), at(i / n, 1), top - .16, top - .02, .06, 0x9a9c99);
      roofs.quad([A[0], top - .06, -A[1]], [B[0], top - .06, -B[1]], [C[0], top - .06, -C[1]], [D[0], top - .06, -D[1]], 0xcfdcd9);
      for (const [x, y] of pairs(w.columns)) {
        const z = ground(x, y), q = column.clone().scale(k * thin, k, k * thin);
        stone.add(q, x, y, z); this.round.push([x, y, .5 * thin]);
        // a winged bracket under the roof, across the walkway
        const v = ((x - A[0]) * (D[0] - A[0]) + (y - A[1]) * (D[1] - A[1])) / (wide * wide), u = ((x - A[0]) * (B[0] - A[0]) + (y - A[1]) * (B[1] - A[1])) / (long * long);
        bar(at(u, Math.max(0, v - 1.1 / wide)), at(u, Math.min(1, v + 1.1 / wide)), top - .5, top - .34, .16, 0x7c7f7d);
        bar(at(Math.max(0, u - 1.1 / long), v), at(Math.min(1, u + 1.1 / long), v), top - .5, top - .34, .16, 0x8b8a83);
        s.box(x, y, z + (w.top - .75), top - .34, .3, .3, 0, 0x7c7f7d);
      }
    }
    const glass = roofs.mesh('walkway-roofs');
    glass.material = new THREE.MeshStandardMaterial({ color: '#c9d8d6', roughness: .2, metalness: .1, transparent: true, opacity: .42, side: THREE.DoubleSide, depthWrite: false });
    glass.castShadow = false;
    this.group.add(glass);

    this.memorial(p, ground, s);

    // ---- the pier: boards, umbrellas, twin lamps, pavilions
    const deck = p.pier, ring = pairs(deck.ring), z0 = Math.max(...ring.map(([x, y]) => ground(x + (deck.middle[0] - x) * .03, y + (deck.middle[1] - y) * .03))) + .05;
    const top = new THREE.ShapeGeometry(toShape([deck.ring])), pos = top.getAttribute('position'), uv = top.getAttribute('uv'), dir = deck.along * Math.PI / 180;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i); uv.setXY(i, (x * Math.cos(dir) + y * Math.sin(dir)) / 5.2, (-x * Math.sin(dir) + y * Math.cos(dir)) / 2.24); }
    const floor = this.floor = new THREE.Mesh(top.rotateX(-Math.PI / 2).translate(0, z0, 0), lampLit(new THREE.MeshStandardMaterial({ map: boards(), roughness: .92, envMapIntensity: .4 }), .8));
    floor.name = 'pier-boards'; floor.receiveShadow = true;
    this.group.add(floor);
    const cloth = new Heap();
    for (const q of p.umbrellas) {
      const R = q.across / 2, z = z0, rim = q.rim, peak = q.top, turn = .2;
      cloth.add(lathe([[.07, rim - R * .55], [R * .13, rim - R * .4], [R * .33, rim - R * .22], [R * .66, rim - R * .07], [R, rim], [R, rim + .04], [R * .6, rim + (peak - rim) * .24], [R * .3, rim + (peak - rim) * .52], [R * .1, peak - .08], [.05, peak]], 6), q.x, q.y, z, turn);
      iron.add(new THREE.CylinderGeometry(.075, .09, rim - R * .5, 10).translate(0, (rim - R * .5) / 2, 0), q.x, q.y, z);
      iron.add(new THREE.CylinderGeometry(.2, .2, .05, 12).translate(0, .025, 0), q.x, q.y, z);
      this.round.push([q.x, q.y, .25]);
    }
    const shade = lathe([[.05, .3], [.1, .3], [.3, .19], [.31, .17], [.09, .16], [.09, .02], [.05, -.12], [.001, -.12]], 14), chimney = lathe([[.001, .1], [.12, .12], [.12, .15], [.085, .3], [.09, .52], [.001, .52]], 10);
    const banners = new Solid();
    for (const q of p.twinLamps) {
      const z = z0, h = q.top - .55, a = q.turn * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), e = (d: number, u: number): V3 => [q.x + dx * d, q.y + dy * d, z + u];
      iron.rod(e(0, 0), e(0, h - .1), .055, 10); iron.add(new THREE.CylinderGeometry(.11, .13, .16, 10).translate(0, .08, 0), q.x, q.y, z);
      for (const u of [h - .25, h - .15]) iron.rod(e(-.42, u), e(.42, u), .018, 5);
      for (const d of [-.42, .42]) { const [x, y] = e(d, 0); iron.add(shade, x, y, z + h - .08); glow.add(chimney, x, y, z + h - .08); }
      for (const d of [-.34, .34]) { const [x, y] = e(d, 0); banners.box(x, y, z + h - 1.35, z + h - .5, .5, .015, a, 0x1f2a33); iron.rod(e(d - .27, h - .48), e(d + .27, h - .48), .012, 4); }
      this.round.push([q.x, q.y, .2]);
    }
    const seam = paint('#5b4549', .5, .35, { side: THREE.DoubleSide, flatShading: true });
    const tops: number[] = [];
    for (const q of p.pavilions) {
      const r = pairs(q.ring), [cx, cy] = q.peak, eave = z0 + q.eave, tip = z0 + q.top, mx = r.reduce((t, [x]) => t + x, 0) / r.length, my = r.reduce((t, [, y]) => t + y, 0) / r.length;
      r.forEach(([ax, ay], i) => {
        const [bx, by] = r[(i + 1) % r.length], l = Math.hypot(bx - ax, by - ay);
        if (dist(cx, cy, ax, ay, bx, by) > .6) {
          tops.push(ax, eave, -ay, bx, eave, -by, cx, tip, -cy);
          for (let k = 0, n = Math.max(1, Math.round(l / .7)); k <= n; k++) { const t = k / n; iron.rod([ax + (bx - ax) * t, ay + (by - ay) * t, eave + .02], [cx, cy, tip + .02], .012, 3); }
        }
        s.box((ax + bx) / 2, (ay + by) / 2, eave - .22, eave + .02, l, .12, Math.atan2(by - ay, bx - ax), 0x2a2426);
        for (const t of l > 7 ? [0, .5] : [0]) {
          const x = ax + (bx - ax) * t, y = ay + (by - ay) * t, X = x + (mx - x) * .1, Y = y + (my - y) * .1;
          iron.rod([X, Y, z0], [X, Y, eave], .08, 8); this.round.push([X, Y, .2]);
        }
      });
    }
    const roof = new THREE.BufferGeometry();
    roof.setAttribute('position', new THREE.Float32BufferAttribute(tops, 3)); roof.computeVertexNormals();
    const cover = new THREE.Mesh(roof, seam);
    cover.castShadow = cover.receiveShadow = true; cover.name = 'pavilion-roofs';
    // tall tables to stand at, and benches
    for (const [x, y] of pairs(p.tables)) { fine.rod([x, y, z0], [x, y, z0 + 1.02], .045, 8); fine.add(new THREE.CylinderGeometry(.33, .33, .04, 16), x, y, z0 + 1.04); fine.add(new THREE.CylinderGeometry(.2, .22, .03, 12), x, y, z0 + .015); this.round.push([x, y, .35]); }
    for (const b of p.benches) {
      const a = b.turn * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), P = (u: number, v: number): [number, number] => [b.x + dx * u - dy * v, b.y + dy * u + dx * v];
      for (let i = 0; i < 4; i++) { const [x, y] = P(0, -.18 + i * .12); s.box(x, y, z0 + .42, z0 + .46, 1.75, .095, a, 0x5b1f22); }
      for (let i = 0; i < 4; i++) { const [x, y] = P(0, .27 + i * .025); s.box(x, y, z0 + .52 + i * .1, z0 + .6 + i * .1, 1.75, .03, a, 0x5b1f22); }
      for (const u of [-.82, .82]) { const L: V3[] = [[...P(u, -.24), z0], [...P(u, -.2), z0 + .66], [...P(u, .26), z0 + .64], [...P(u, .36), z0 + .95], [...P(u, .22), z0 + .4], [...P(u, .3), z0]]; for (let i = 1; i < L.length; i++) fine.rod(L[i - 1], L[i], .024, 5); }
      this.round.push([b.x, b.y, .6]);
    }
    this.playground(p, ground, s, fine);
    this.hand(p, ground);

    const mesh = s.mesh('promenade-stone'); lampLit(mesh.material as THREE.Material);
    const flat = banners.mesh('banners'); flat.receiveShadow = false;
    this.group.add(mesh, cover, iron.mesh(paint('#1d2022', .5, .35), 'promenade-iron'), stone.mesh(paint('#aca596', .95), 'promenade-columns'), cloth.mesh(paint('#e4dcc8', .85, 0, { side: THREE.DoubleSide, flatShading: true }), 'pier-umbrellas'));
    const lights = glow.mesh(lit, 'promenade-lamps');
    lights.castShadow = false; lights.onBeforeRender = () => { lit.emissiveIntensity = ENV.uLampOn.value * 3.2; };
    this.group.add(lights);
    this.small.add(fine.mesh(paint('#1d2022', .5, .3), 'promenade-small'), flat);
  }

  update(eye: THREE.Vector3) { this.small.visible = Math.hypot(eye.x - 435, eye.z + 150) < 170; this.palm.visible = eye.distanceTo(this.palm.position) < 90; }

  /** A black stone with the date, two twisted beams of the Trade Center behind it, three flagpoles and granite steps. */
  private memorial(p: Plan, land: Ground, s: Solid) {
    // the walks round it are drawn .4 m above the ground, so its terrace is too
    const m = p.memorial, { x, y } = m.stone, g = land(x, y) + .5, ground: Ground = () => g, a = Math.PI / 2 + m.stone.turn * Math.PI / 180, BLACK = 0x17191b;
    s.box(x, y, g - .1, g + .38, 2.2, .62, a, BLACK); s.box(x, y, g + .38, g + 1.47, 1.42, .2, a, BLACK); s.box(x, y, g + 1.47, g + 1.68, 1.18, .2, a, BLACK);
    this.lines.push([x - Math.cos(a), y - Math.sin(a), x + Math.cos(a), y + Math.sin(a), .45]);
    const c = document.createElement('canvas'), k = c.getContext('2d')!;
    c.width = 512; c.height = 128; k.fillStyle = '#17191b'; k.fillRect(0, 0, 512, 128);
    k.fillStyle = '#d9d6cc'; k.font = '500 74px Optima, "Gill Sans", Candara, sans-serif'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillText('9-11-01', 256, 66);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const date = new THREE.Mesh(new THREE.PlaneGeometry(.8, .2), lampLit(new THREE.MeshStandardMaterial({ map: t, roughness: .3 })));
    const nx = Math.sin(a), ny = -Math.cos(a);
    date.position.set(x + nx * .106, g + 1.55, -(y + ny * .106)); date.rotation.y = a; date.name = 'memorial-date';
    this.group.add(date);

    // rusted steel, on blocks of wood: an I shape carried along a bent line
    const steel = new Heap(), rust = lampLit(new THREE.MeshStandardMaterial({ color: '#5f3a2a', roughness: .85, metalness: .25, side: THREE.DoubleSide, envMapIntensity: .4 }));
    for (const b of m.beams) {
      const pts = b.path.map(([X, Y, h]) => at3([X, Y, ground(X, Y) + h])), curve = new THREE.CatmullRomCurve3(pts), N = 28, H = b.deep / 2, W = b.wide / 2, v: number[] = [];
      const frame = (i: number) => {
        const u = i / N, at = curve.getPoint(u), d = curve.getTangent(u), side = new THREE.Vector3(0, 1, 0).cross(d).normalize(), roll = b.twist * Math.PI / 180 * (u - .5), up = d.clone().cross(side).normalize();
        const S = side.clone().multiplyScalar(Math.cos(roll)).addScaledVector(up, Math.sin(roll)), U = up.clone().multiplyScalar(Math.cos(roll)).addScaledVector(side, -Math.sin(roll));
        return (q: number, r: number) => at.clone().addScaledVector(S, q).addScaledVector(U, r);
      };
      for (let i = 0; i < N; i++) {
        const A = frame(i), B = frame(i + 1);
        for (const [q, r, q1, r1] of [[-W, H, W, H], [-W, H - .04, W, H - .04], [-W, -H, W, -H], [-W, -H + .04, W, -H + .04], [.015, -H, .015, H], [-.015, H, -.015, -H]]) {
          const f = [A(q, r), A(q1, r1), B(q1, r1), B(q, r)];
          for (const o of [0, 1, 2, 0, 2, 3]) v.push(f[o].x, f[o].y, f[o].z);
        }
      }
      const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); q.computeVertexNormals(); steel.add(q);
      for (const [X, Y] of [b.path[1], b.path[b.path.length - 2]]) { const z = ground(X, Y); s.box(X, Y, z, z + .2, .5, .24, .4, 0xa77a48); }
      for (let i = 1; i < b.path.length; i++) this.lines.push([b.path[i - 1][0], b.path[i - 1][1], b.path[i][0], b.path[i][1], .45]);
    }
    this.group.add(steel.mesh(rust, 'memorial-beams'));

    const white = new Heap();
    for (const q of m.poles) {
      const z = ground(q.x, q.y);
      white.rod([q.x, q.y, z], [q.x, q.y, z + q.top], .075, 10, .04); white.add(new THREE.SphereGeometry(.075, 10, 8), q.x, q.y, z + q.top + .06);
      s.box(q.x, q.y, z, z + .03, .3, .3, 0, 0x8a8d8f);
      this.round.push([q.x, q.y, .22]);
      if (!q.flag) continue;
      // a flag hanging still, in folds
      const f = document.createElement('canvas'), d = f.getContext('2d')!;
      f.width = 128; f.height = 256;
      if (q.flag === 'us') { for (let i = 0; i < 13; i++) { d.fillStyle = i % 2 ? '#e9e6df' : '#a3202c'; d.fillRect(i * 9.85, 0, 10, 256); } d.fillStyle = '#22305c'; d.fillRect(0, 0, 70, 104); d.fillStyle = '#eee'; for (let i = 0; i < 9; i++) for (let j = 0; j < 6; j++) d.fillRect(4 + j * 11.5, 5 + i * 11, 3.4, 3.4); }
      else { d.fillStyle = '#b3262d'; d.fillRect(0, 0, 128, 256); }
      const map = new THREE.CanvasTexture(f); map.colorSpace = THREE.SRGBColorSpace;
      const shape = new THREE.PlaneGeometry(.46, 1.75, 14, 8), w = shape.getAttribute('position');
      for (let i = 0; i < w.count; i++) { const u = w.getX(i) / .46 + .5, h = .5 - w.getY(i) / 1.75; w.setXYZ(i, .05 + u * (.2 + .24 * h), w.getY(i) - u * .25, Math.sin(u * 13) * .055 * (.4 + h)); }
      shape.computeVertexNormals();
      const flag = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ map, roughness: .9, side: THREE.DoubleSide }));
      flag.position.set(q.x, z + q.top - 1.05, -q.y); flag.rotation.y = -1.9; flag.castShadow = true;
      this.group.add(flag);
    }
    this.group.add(white.mesh(new THREE.MeshStandardMaterial({ color: '#eceae4', roughness: .4 }), 'flagpoles'));

    // steps down to the boardwalk, following the edge of the terrace
    const line = pairs(m.steps.line), rise = m.steps.rise / m.steps.count;
    const f = new Solid(), back = m.steps.back;
    f.face([[...m.steps.line, ...back]], () => g, 0x9c978d);
    for (let i = 0; i < m.steps.count; i++) for (let j = 1; j < line.length; j++) {
      const [ax, ay] = line[j - 1], [bx, by] = line[j], l = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / l, uy = (by - ay) / l, o = i * .5, z = g - rise * i;
      f.box((ax + bx) / 2 - uy * o, (ay + by) / 2 + ux * o, z - .35, z, l + .1 + o * .4, .56, Math.atan2(by - ay, bx - ax), i % 2 ? 0xb3aea4 : GRANITE);
    }
    this.terrace = f.mesh('memorial-terrace'); lampLit(this.terrace.material as THREE.Material); this.group.add(this.terrace);
    const brass = new Heap(), [rx, ry] = m.steps.rail, z = ground(rx, ry);
    for (const o of [0, 1.5]) for (const h of [.55, .92]) brass.rod([rx, ry + o, z + h], [rx + 1.9, ry + o - .28, z + h - .62], .022, 6);
    for (const o of [0, 1.5]) { brass.rod([rx, ry + o, z], [rx, ry + o, z + .92], .024, 6); brass.rod([rx + 1.9, ry + o - .28, z - .75], [rx + 1.9, ry + o - .28, z + .3], .024, 6); }
    this.group.add(brass.mesh(new THREE.MeshStandardMaterial({ color: '#8d7440', roughness: .35, metalness: .7 }), 'memorial-rail'));
  }

  /** A climbing tower with a long dark tube slide, on blue rubber inside a black fence. */
  private playground(p: Plan, ground: Ground, s: Solid, fine: Heap) {
    const q = p.playground, ring = pairs(q.ring), z = Math.max(...ring.map(([x, y]) => ground(x, y)), ground(q.tower[0], q.tower[1])) + .05;
    s.face([q.ring], () => z, 0x3b6d86);
    const GREEN = 0x57a339, DARK = 0x26292b, a = q.turn * Math.PI / 180, [tx, ty] = q.tower, P = (u: number, v: number): [number, number] => [tx + Math.cos(a) * u - Math.sin(a) * v, ty + Math.sin(a) * u + Math.cos(a) * v];
    const box = (u: number, v: number, z0: number, z1: number, l: number, w: number, c: number) => { const [x, y] = P(u, v); s.box(x, y, z + z0, z + z1, l, w, a, c); };
    const cell = (u: number, v: number, l: number, w: number, high: number, floors: number[]) => {
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(u + i * l / 2, v + j * w / 2, 0, high, .1, .1, DARK);
      for (const f of floors) { box(u, v, f - .08, f, l, w, 0x3a3e40); for (const j of [-1, 1]) box(u, v + j * w / 2, f + .1, f + .85, l * .8, .04, GREEN); for (const i of [-1, 1]) box(u + i * l / 2, v, f + .1, f + .85, .04, w * .6, DARK); }
      const e: V3[] = [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]].map(([i, j]) => [...P(u + i * (l / 2 + .12), v + j * (w / 2 + .12)), z + high] as V3), tip: V3 = [...P(u, v), z + high + .6];
      for (let i = 0; i < 4; i++) { const A = e[i], B = e[(i + 1) % 4]; s.quad([A[0], A[2], -A[1]], [B[0], B[2], -B[1]], [tip[0], tip[2], -tip[1]], [tip[0], tip[2], -tip[1]], i % 2 ? 0x2d3133 : GREEN); }
      // netting
      for (let h = .3; h < high - .2; h += .35) for (const j of [-1, 1]) fine.rod([...P(u - l / 2, v + j * w / 2), z + h], [...P(u + l / 2, v + j * w / 2), z + h], .012, 4);
      for (let k = 1; k < 5; k++) for (const j of [-1, 1]) { const d = u - l / 2 + l * k / 5; fine.rod([...P(d, v + j * w / 2), z + .2], [...P(d, v + j * w / 2), z + high - .1], .012, 4); }
    };
    cell(0, 0, 1.9, 2.1, 7.3, [2.0, 3.8, 5.4]); cell(1.75, .1, 1.5, 1.8, 4.4, [1.6, 3.0]);
    this.round.push([tx, ty, 1.9], [...P(1.75, .1), 1.2]);
    const tube = new Heap(), path = new THREE.CatmullRomCurve3(q.slide.map(([x, y, h]) => at3([x, y, z + h])));
    tube.add(new THREE.TubeGeometry(path, 90, .4, 12));
    for (let i = 1; i < 16; i++) { const u = i / 16, r = new THREE.TorusGeometry(.415, .03, 5, 14); r.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), path.getTangent(u))); const o = path.getPoint(u); r.translate(o.x, o.y, o.z); tube.add(r); }
    this.group.add(tube.mesh(lampLit(new THREE.MeshStandardMaterial({ color: '#33383b', roughness: .45, envMapIntensity: .8, side: THREE.DoubleSide })), 'playground-slide'));
    for (const i of [2, 4, 6]) { const [x, y, h] = q.slide[i]; fine.rod([x, y, z], [x, y, z + h - .3], .05, 7); }
    // an open slide to the east, and a small climber for younger children
    { const [ax, ay] = P(2.5, .1), [bx, by] = q.chute, l = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / l * .3, ny = (bx - ax) / l * .3, C = 0xb9c0c2, V = (x: number, y: number, h: number) => [x, z + h, -y]; s.quad(V(ax - nx, ay - ny, 1.6), V(bx - nx, by - ny, .25), V(bx + nx, by + ny, .25), V(ax + nx, ay + ny, 1.6), C); for (const k of [-1, 1]) s.quad(V(ax + nx * k, ay + ny * k, 1.6), V(bx + nx * k, by + ny * k, .25), V(bx + nx * k, by + ny * k, .45), V(ax + nx * k, ay + ny * k, 1.8), C); }
    { const [x, y] = q.small; for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) s.box(x + i * .7, y + j * .7, z, z + 2.3, .09, .09, a, DARK); s.box(x, y, z + .95, z + 1.05, 1.4, 1.4, a, 0x3a3e40); for (const j of [-1, 1]) s.box(x, y + j * .7, z + 1.1, z + 1.7, 1.1, .05, 0, GREEN); s.box(x, y, z + 2.3, z + 2.4, 1.75, 1.75, a, GREEN); s.box(x, y, z + 2.4, z + 2.62, 1, 1, a, 0x2d3133); this.round.push([x, y, 1.1]); }
    // benches of wood round the planters, pots with evergreens, and columns of light
    for (const r of q.planters) { const [[ax, ay], [bx, by]] = pairs(r), l = Math.hypot(bx - ax, by - ay), A = Math.atan2(by - ay, bx - ax), h = ground((ax + bx) / 2, (ay + by) / 2); s.box((ax + bx) / 2, (ay + by) / 2, h, h + .42, l, .85, A, 0x2c2f31); for (let i = 0, n = Math.round(l / .14); i < n; i++) { const t = (i + .5) / n; s.box(ax + (bx - ax) * t, ay + (by - ay) * t, h + .42, h + .5, .105, 1, A, i % 3 ? 0x8b6a48 : 0x97754f); } this.lines.push([ax, ay, bx, by, .5]); }
    const green = new Heap(), pot = lathe([[.001, 0], [.42, 0], [.6, .95], [.52, .95], [.5, .85], [.001, .85]], 16);
    for (const [x, y] of pairs(q.pots)) { const h = ground(x, y); fine.add(pot, x, y, h); for (const [r, u] of [[.55, 1.25], [.45, 1.7], [.3, 2.15]]) green.add(new THREE.IcosahedronGeometry(r, 1), x, y, h + u); this.round.push([x, y, .62]); }
    this.group.add(green.mesh(lampLit(new THREE.MeshStandardMaterial({ color: '#34502f', roughness: 1, flatShading: true })), 'playground-plants'));
    // the fence, with a way in on the west side
    pairs(q.fence).forEach(([ax, ay], i, l) => {
      if (i === l.length - 1) return;
      const [bx, by] = l[i + 1], d = Math.hypot(bx - ax, by - ay), n = Math.round(d / 2.2), A = Math.atan2(by - ay, bx - ax);
      const f = (t: number, h: number): V3 => { const x = ax + (bx - ax) * t, y = ay + (by - ay) * t; return [x, y, ground(x, y) + h]; };
      for (let k = 0; k <= n; k++) { const [x, y, h] = f(k / n, 0); s.box(x, y, h - .1, h + 1.2, .07, .07, A, IRON); }
      for (const h of [.12, .98, 1.12]) for (let k = 0; k < n; k++) fine.rod(f(k / n, h), f((k + 1) / n, h), .02, 4);
      for (let k = 0, c = Math.round(d / .12); k < c; k++) fine.rod(f(k / c, .1), f(k / c, 1.12), .009, 3);
      this.lines.push([ax, ay, bx, by, .22]);
    });
  }

  /** The bronze hand by the railing: an open palm, about knee high. */
  private hand(p: Plan, ground: Ground) {
    const { x, y, turn } = p.hand, h = new Heap(), z = ground(x, y), palm = new THREE.SphereGeometry(.21, 14, 10).scale(1, .5, 1.15);
    h.add(new THREE.CylinderGeometry(.13, .2, .5, 12).translate(0, .25, 0)); h.add(palm.translate(0, .55, .03));
    [[-.15, .02, .34], [-.055, .05, .4], [.05, .05, .38], [.145, .01, .3]].forEach(([u, lift, l]) => { const a: V3 = [u, -.18, .58], b: V3 = [u * 1.12, -.18 - l * .55, .62 + lift], c: V3 = [u * 1.15, -.2 - l * .88, .76 + lift]; h.rod(a, b, .048, 8, .043); h.rod(b, c, .043, 8, .034); h.add(new THREE.SphereGeometry(.036, 8, 6), ...c); });
    h.rod([.17, .02, .55], [.3, -.12, .66], .055, 8, .045); h.rod([.3, -.12, .66], [.31, -.24, .78], .045, 8, .036);
    const m = h.mesh(new THREE.MeshStandardMaterial({ color: '#6d4f2e', roughness: .38, metalness: .75 }), 'bronze-hand');
    m.position.set(x, z, -y); m.rotation.y = turn * Math.PI / 180;
    this.round.push([x, y, .4]);
    this.palm = m; this.group.add(m);
  }
}
