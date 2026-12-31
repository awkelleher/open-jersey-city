// Street lamps, lit from dusk to dawn. They look like one a resident photographed. Where they stand is ILLUSTRATIVE: OpenStreetMap has four lamps for the whole
// area, and no list of the city's was found. They stand by a rule (BASELINE.md): in turn on either side of a street,
// at the curb, clear of trees, corners, crossings, driveways, tracks and buildings.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { World } from './data';
import { ENV } from './env';
import { curbAt } from './curbs';
import type { RoadNet, Seg } from './roadnet';

export interface Lamp { x: number; y: number; /** the way its base faces */ hx: number; hy: number; /** on the map, not made up */ mapped?: boolean }
const STREETS = new Set(['residential', 'unclassified', 'living_street', 'tertiary', 'secondary', 'primary']);
/** Metres between lamps along a street, and along a path. */
const APART = 17, ALONG = 26;
export const LAMP_HEIGHT = 3.9;

/** Where the lamps stand. `free`: whether someone could stand there. `keep`: places to leave clear, with a distance. `own`: lamps drawn elsewhere. */
export function lampPlan(world: World, net: RoadNet, free: (x: number, y: number) => boolean, keep: [number, number, number][], own: Lamp[] = []): Lamp[] {
  const roads = net.roads, out: Lamp[] = [...world.objects.filter((o) => o.kind === 'lamp').map((o) => ({ x: o.x, y: o.y, hx: 1, hy: 0, mapped: true })), ...own];
  const cell = (x: number, y: number) => Math.floor(x / 20) * 1e4 + Math.floor(y / 20), cells = new Map<number, [number, number, number][]>();
  const add = (p: [number, number, number]) => { const k = cell(p[0], p[1]); cells.set(k, [...(cells.get(k) ?? []), p]); };
  for (const p of [...keep, ...world.trees.map((t): [number, number, number] => [t.x, t.y, 2]), ...world.objects.map((o): [number, number, number] => [o.x, o.y, o.kind === 'hydrant' ? 1.8 : 1.6])]) add(p);
  for (const l of out) add([l.x, l.y, 16]);
  const clear = (x: number, y: number) => { for (const dx of [-20, 0, 20]) for (const dy of [-20, 0, 20]) for (const [a, b, r] of cells.get(cell(x + dx, y + dy)) ?? []) if (Math.hypot(a - x, b - y) < r) return false; return true; };
  const rails = world.transit.rails.filter((r) => r.kind === 'light_rail' && !r.tunnel).flatMap((r) => Array.from({ length: r.c.length / 2 - 1 }, (_, i) => r.c.slice(i * 2, i * 2 + 4)));
  const onTrack = (x: number, y: number) => rails.some(([ax, ay, bx, by]) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(ax + dx * t - x, ay + dy * t - y) < 2.2; });
  const ways = new Map<number, Seg[]>();
  for (const s of net.segs) {
    const r = roads[s.ri], path = r.kind === 'pedestrian' || r.kind === 'path';
    if (!r.bridge && !r.tunnel && (path || r.kind === 'road' && r.name && STREETS.has(r.hw))) ways.set(s.ri, [...(ways.get(s.ri) ?? []), s]);
  }
  for (const street of [true, false]) for (const [ri, segs] of ways) {
    const r = roads[ri], total = segs.reduce((n, s) => Math.max(n, s.s0 + s.len), 0), step = street ? APART : ALONG;
    if ((r.kind === 'road') !== street || !street && total < 30) continue;
    const at = (d: number) => { const s = segs.find((q) => d >= q.s0 && d <= q.s0 + q.len); return s && { s, x: s.ax + s.hx * (d - s.s0), y: s.ay + s.hy * (d - s.s0) }; };
    const stand = (d: number, side: number): Lamp | null => {
      const p = at(d); if (!p) return null;
      const { s } = p, v = street ? curbAt(net, s, p.x, p.y, side) + .35 : s.halfW + .3, x = p.x - s.hy * v * side, y = p.y + s.hx * v * side;
      if (!free(x, y) || !clear(x, y) || onTrack(x, y)) return null;
      // other streets, driveways and crossings, and any street this one's own shape brings back here
      if (net.nearest(x, y, 24, (q) => q.drive && !roads[q.ri].bridge && !roads[q.ri].tunnel, (q, _, e) => e < q.halfW + (q.ri === ri || roads[q.ri].name === r.name ? .3 : roads[q.ri].hw === 'service' ? .9 : 4))) return null;
      if (net.nearest(x, y, 10, (q) => roads[q.ri].kind === 'crossing' || roads[q.ri].kind === 'cycleway', (q, _, e) => e < q.halfW + .9)) return null;
      // the middle of every way people walk
      if (net.nearest(x, y, 6, (q) => !q.drive, (q, _, e) => e < (roads[q.ri].kind === 'sidewalk' ? .45 : .8))) return null;
      return { x, y, hx: s.hx, hy: s.hy };
    };
    for (let n = 0, d = Math.min(step / 2, total / 2); d < total; n++, d += step) {
      const side = n % 2 ? 1 : -1;
      for (const move of [0, 1.5, -1.5, 3, -3, 4.5, -4.5, 6, -6, 7.5, -7.5]) {
        const l = stand(d + move, side);
        if (l) { out.push(l); add([l.x, l.y, street ? 11 : 15]); break; }
      }
    }
  }
  return out;
}

/** Where the light falls, as one picture of the whole area: brightest under a lamp, gone some 13 m away. */
function lightMap(list: Lamp[], [x0, y0, w, h]: number[]) {
  const c = document.createElement('canvas'), S = c.width = c.height = 1024, ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, S, S); ctx.globalCompositeOperation = 'lighter';
  const R = 15;
  for (const l of list) {
    const x = (l.x - x0) / w * S, y = (y0 + h - l.y) / h * S, rx = R / w * S, ry = R / h * S;
    ctx.save(); ctx.translate(x, y); ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (let i = 0; i <= 10; i++) { const d = i / 10 * R; g.addColorStop(i / 10, `rgba(255,255,255,${(.62 * Math.pow(1 + (d / LAMP_HEIGHT) ** 2, -1.15) * (1 - (i / 10) ** 3)).toFixed(3)})`); }
    ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
  }
  const t = new THREE.CanvasTexture(c); t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  return t;
}

/** A post with a lantern, after a resident's photograph on Essex Street: a glass urn in curled iron ribs. Close up and from a distance. */
function shapes() {
  const tube = (r0: number, r1: number, y0: number, y1: number, n: number, open = false) => new THREE.CylinderGeometry(r1, r0, y1 - y0, n, 1, open).translate(0, (y0 + y1) / 2, 0);
  const lathe = (points: [number, number][], n: number) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), n);
  const post = lathe([[.001, 0], [.26, 0], [.26, .09], [.215, .17], [.205, .22], [.155, .4], [.13, .62], [.142, .64], [.142, .76], [.08, .78], [.064, 2.94], [.09, 2.98], [.09, 3.02], [.066, 3.05], [.09, 3.09], [.078, 3.14], [.095, 3.24], [.155, 3.34], [.001, 3.34]], 16);
  const cap = lathe([[.13, 4], [.13, 4.02], [.03, 4.05], [.014, 4.07], [.034, 4.1], [.026, 4.13], [.001, 4.14]], 12), band = tube(.274, .28, 3.74, 3.83, 20, true);
  const rib = new THREE.CatmullRomCurve3([[.15, 3.33], [.215, 3.43], [.272, 3.6], [.29, 3.76], [.288, 3.89], [.312, 3.965], [.348, 3.955], [.352, 3.915]].map(([r, y]) => new THREE.Vector3(r, y, 0)));
  const ribs = Array.from({ length: 8 }, (_, i) => new THREE.TubeGeometry(rib, 12, .0105, 4).rotateY(Math.floor(i / 2) * Math.PI / 2 + .6 + (i % 2) * .3));
  const glass = lathe([[.135, 3.335], [.2, 3.46], [.25, 3.62], [.266, 3.77], [.255, 3.87], [.21, 3.95], [.13, 4.01]], 18);
  const strip = (l: THREE.BufferGeometry[]) => mergeGeometries(l.map((g) => { const q = g.toNonIndexed(); q.deleteAttribute('uv'); return q; }))!;
  return { near: [strip([post, cap, band, ...ribs]), strip([glass])], far: [strip([tube(.14, .06, 0, 3.34, 5), tube(.28, .28, 3.74, 3.83, 6, true)]), strip([tube(.13, .26, 3.34, 3.78, 6), tube(.26, .12, 3.78, 4.03, 6)])] };
}

export class Lamps {
  group = new THREE.Group();
  private near: THREE.InstancedMesh[]; private far: THREE.InstancedMesh[];
  private glass = new THREE.MeshStandardMaterial({ color: '#d9d6c8', roughness: .35, emissive: '#ffc37a', emissiveIntensity: 0 });
  private last = new THREE.Vector3(Infinity, 0, 0);
  /** Metres to which a lamp has every part. */
  close = 60;
  readonly made: Lamp[];
  constructor(readonly list: Lamp[], world: World, floor: (x: number, y: number) => number) {
    const { x0, y0, w, h, cell } = world.meta.terrain, box = [x0, y0, w * cell, h * cell];
    ENV.uLampMap.value = lightMap(list, box); ENV.uLampBox.value.set(x0, -y0, box[2], box[3]);
    this.made = list.filter((l) => !l.mapped);
    const iron = new THREE.MeshStandardMaterial({ color: '#1b2126', roughness: .55, metalness: .3 }), g = shapes(), n = this.made.length;
    const make = (parts: THREE.BufferGeometry[]) => parts.map((q, i) => { const o = new THREE.InstancedMesh(q, i ? this.glass : iron, n); o.count = 0; o.frustumCulled = false; o.castShadow = !i; o.receiveShadow = !i; this.group.add(o); return o; });
    this.near = make(g.near); this.far = make(g.far);
    this.place = this.made.map((l) => new THREE.Matrix4().makeRotationY(Math.atan2(l.hy, l.hx)).setPosition(l.x, floor(l.x, l.y) - .02, -l.y));
    this.group.name = 'street-lamps';
  }
  private place: THREE.Matrix4[];
  update(cam: THREE.Vector3, on: boolean) {
    this.group.visible = on;
    if (!on) return;
    this.glass.emissiveIntensity = ENV.uLampOn.value * 3.2;
    if (this.last.distanceToSquared(cam) < 25) return;
    this.last.copy(cam);
    let near = 0, far = 0;
    this.made.forEach((l, i) => {
      const d = Math.hypot(l.x - cam.x, l.y + cam.z, cam.y - this.place[i].elements[13]);
      if (d < this.close) { for (const o of this.near) o.setMatrixAt(near, this.place[i]); near++; }
      else if (d < 700) { for (const o of this.far) o.setMatrixAt(far, this.place[i]); far++; }
    });
    for (const [l, n] of [[this.near, near], [this.far, far]] as const) for (const o of l) { o.count = n; o.instanceMatrix.needsUpdate = true; }
  }
}
