// Cars along the curbs. Every car is illustrative: nobody has recorded what is parked here. Where they may
// stand follows a rule (BASELINE.md): the few streets with parking on OpenStreetMap follow it, the rest have
// cars wherever traffic still fits past them, clear of corners, crossings, stops, tracks and bike lanes.
import * as THREE from 'three';
import type { World } from './data';
import { lampLit } from './env';
import { carContact, contactPlane } from './contact';
import type { Footprints } from './footprints';
import { carLamps, carShapes, mergeGeos } from './ride';
import type { RoadNet, Seg } from './roadnet';
import { inPolygon } from './land';

type Ground = (x: number, y: number) => number;
const rand = (n: number, salt: number) => { const s = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453; return s - Math.floor(s); };

export const PAINT = ['#0d0e10', '#17191c', '#e4e4e1', '#d5d6d4', '#8b8f92', '#5c6166', '#a9adb0', '#23324a', '#5a1719', '#2d3a34', '#b9b2a2', '#31455c'];
/** Three body shapes from one: a saloon, a taller crossover and a short hatchback. */
export const SHAPES = [
  { tall: 1, long: 1, rear: 0 },
  { tall: 1.13, long: 1.02, rear: 0.46 },
  { tall: 1.04, long: 0.88, rear: 0.4 },
];

export interface Spot { x: number; y: number; /** the way it faces */ hx: number; hy: number; kind: number; long: number; paint: string; ri: number; mapped: boolean; /** taken away for the moving cars */ gone?: boolean }
const STREETS = new Set(['residential', 'unclassified', 'living_street', 'tertiary', 'secondary']);
/** Width of a parked car with room to open a door, and of the lane traffic needs. */
const BAY = 2.1, LANE = 3, FROM_CURB = 1.02;

export function parkingPlan(world: World, net: RoadNet, street: Ground, ground: Ground, footprints: Footprints): Spot[] {
  const roads = net.roads, spots: Spot[] = [];
  const rails: number[][] = world.transit.rails.filter((r) => r.kind === 'light_rail' && !r.tunnel).flatMap((r) => Array.from({ length: r.c.length / 2 - 1 }, (_, i) => r.c.slice(i * 2, i * 2 + 4)));
  const off = (x: number, y: number, [ax, ay, bx, by]: number[]) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(ax + dx * t - x, ay + dy * t - y); };
  const platforms = world.transit.platforms.map((p) => ({ ring: p.c, edges: Array.from({ length: p.c.length / 2 }, (_, i) => [p.c[i * 2], p.c[i * 2 + 1], p.c[(i * 2 + 2) % p.c.length], p.c[(i * 2 + 3) % p.c.length]]) }));
  /** Would a car here, facing (hx, hy), stand on a Light Rail platform or against one? */
  const onPlatform = (x: number, y: number, hx: number, hy: number) => platforms.some((p) => [-2.3, 0, 2.3].some((d) => inPolygon([p.ring], x + hx * d, y + hy * d) || p.edges.some((e) => off(x + hx * d, y + hy * d, e) < 1.2)));
  const keep: [number, number, number][] = [
    ...world.transit.busStops.map((s): [number, number, number] => [s.x, s.y, 15]),
    ...world.objects.filter((o) => o.kind === 'hydrant').map((o): [number, number, number] => [o.x, o.y, 5.4]),
    // room to stand at a stop of the history walk
    ...(world.history?.stops ?? []).map((s): [number, number, number] => [s.x, s.y, 6]),
    ...(world.life?.venues ?? []).map((v): [number, number, number] => { const s = world.buildings.find((b) => b.id === v.building)!; return [s.c[0], s.c[1], 16]; }),
  ];
  const perWay = new Map<number, Seg[]>();
  for (const s of net.segs) { const r = roads[s.ri]; if (r.kind === 'road' && STREETS.has(r.hw) && !r.bridge && !r.tunnel) perWay.set(s.ri, [...(perWay.get(s.ri) ?? []), s]); }
  /** From the middle of the street to the curb on one side (1 is left): the near edge of the sidewalk, or of the asphalt. */
  const curb = (s: Seg, x: number, y: number, side: number) => {
    const w = net.nearest(x, y, s.halfW + 6, (q) => roads[q.ri].kind === 'sidewalk' && Math.abs(q.hx * s.hx + q.hy * s.hy) > .9,
      (q) => { const t = Math.max(0, Math.min(q.len, (x - q.ax) * q.hx + (y - q.ay) * q.hy)); return (s.hx * (q.ay + q.hy * t - y) - s.hy * (q.ax + q.hx * t - x)) * side > 0; });
    return w ? Math.max(s.halfW, w.dist - w.seg.halfW) : s.halfW;
  };
  for (const [ri, segs] of perWay) {
    const r = roads[ri], lanes = r.oneway ? Math.max(1, r.lanes ?? 1) : 2;
    let n = 0;
    for (const side of r.oneway ? [1, -1] : [-1, 1]) { // the right-hand side of a two-way street fills first
      const tag = side > 0 ? r.parkL : r.parkR, bike = side > 0 ? r.bikeL : r.bikeR;
      if (tag === 'no' || bike && bike !== 'shared') continue;
      let next = 2.6;
      for (const s of segs) for (let d = Math.max(0, next - s.s0); s.s0 + d < s.s0 + s.len; ) {
        const here = s.s0 + d, x = s.ax + s.hx * d, y = s.ay + s.hy * d, mine = curb(s, x, y, side), other = curb(s, x, y, -side);
        const both = ((side > 0 ? r.parkR : r.parkL) ?? 'yes') !== 'no' && !((side > 0 ? r.bikeR : r.bikeL) ?? 'shared').replace('shared', '');
        const room = mine + other - lanes * (tag === 'lane' ? 2.7 : LANE), fits = room >= BAY * 2 || room >= BAY && (!both || side === (r.oneway ? 1 : -1));
        const v = side * (mine - FROM_CURB), px = x - s.hy * v, py = y + s.hx * v;
        const clear = d + 2.2 < s.len + 2 && fits && !keep.some(([a, b, q]) => Math.hypot(px - a, py - b) < q) && !rails.some((q) => off(px, py, q) < 3.1) && !onPlatform(px, py, s.hx, s.hy) &&
          // other streets, driveways and crossings
          !net.nearest(px, py, 22, (q) => q.ri !== ri && q.drive && !roads[q.ri].bridge && !roads[q.ri].tunnel && !(roads[q.ri].name === r.name && r.name && Math.abs(q.hx * s.hx + q.hy * s.hy) > .9), (q, _, dist) => dist < q.halfW + (roads[q.ri].hw === 'service' ? 3.3 : 8.5)) &&
          !net.nearest(px, py, 12, (q) => roads[q.ri].kind === 'crossing', (q, _, dist) => dist < q.halfW + 3.8) &&
          !net.nearest(px, py, 12, (q) => roads[q.ri].kind === 'cycleway', (q, _, dist) => dist < q.halfW + 1) &&
          ![[2.2, .95], [2.2, -.95], [-2.2, .95], [-2.2, -.95]].some(([a, b]) => { const qx = px + s.hx * a - s.hy * b, qy = py + s.hy * a + s.hx * b; return footprints.at(qx, qy) >= 0 || street(qx, qy) > Math.min(ground(qx, qy) + .365, street(px, py) + .2); });
        if (!clear) { d += 1; next = s.s0 + d; continue; }
        const seed = ri * 31 + n++, q = rand(seed, side + 5), kind = q < .36 ? 0 : q < .8 ? 1 : 2, face = r.oneway || side < 0 ? 1 : -1;
        if (rand(seed, side + 8) >= .13) spots.push({ x: px, y: py, hx: s.hx * face, hy: s.hy * face, kind, long: 4.6 * SHAPES[kind].long, paint: PAINT[Math.floor(rand(seed, side + 20) * PAINT.length)], ri, mapped: tag === 'lane' });
        next = here + 5.5 + rand(seed, side + 3) * .7; d = next - s.s0;
      }
    }
  }
  // Streets that meet at a slant, or are mapped in two halves, can ask for the same place twice.
  const kept: Spot[] = [];
  for (const s of spots) if (!kept.some((k) => Math.hypot(k.x - s.x, k.y - s.y) < 5 && (Math.abs((s.x - k.x) * k.hx + (s.y - k.y) * k.hy) < 4.9 && Math.abs((s.x - k.x) * -k.hy + (s.y - k.y) * k.hx) < 2.1))) kept.push(s);
  // bikes keep out from the parked cars (ride.ts)
  for (const s of kept) { const r = roads[s.ri], seg = net.nearest(s.x, s.y, 12, (q) => q.ri === s.ri); if (seg) seg.side > 0 ? r.parkLeft = true : r.parkRight = true; }
  return kept;
}

export function bendCar(g: THREE.BufferGeometry, s: (typeof SHAPES)[number]) {
    const q = g.clone(), p = q.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), z = p.getZ(i), back = THREE.MathUtils.smoothstep(-z, 0.35, 1.22);
      const wheel = Math.abs(Math.abs(z) - 1.38) < 0.4 && y < 0.72;
      p.setZ(i, (z - (s.rear * back * THREE.MathUtils.smoothstep(y, 0.85, 1.46))) * s.long);
      p.setY(i, wheel || y < 0.72 ? y : 0.72 + (y - 0.72) * (1 + (s.tall - 1) * 2.2));
    }
    return q;
  }

/** The parts of a car, with every detail and plain, as [shape, material]: painted body, glass, small parts. A car that moves has its wheels apart. */
export function carKit(wheels = true) {
  const shape = carShapes(), lamps = [carLamps(1), carLamps(-1)];
  const tint = (g: THREE.BufferGeometry, hex: string) => {
    const q = g.index ? g.toNonIndexed() : g.clone(), c = new THREE.Color(hex), n = q.getAttribute('position').count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k);
    return q.setAttribute('color', new THREE.BufferAttribute(a, 3));
  };
  const join = (list: THREE.BufferGeometry[]) => {
    const out = mergeGeos(list), col: number[] = [];
    for (const g of list) col.push(...(g.getAttribute('color').array as Float32Array));
    return out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  };
  const parts = [tint(shape.trim, '#17181a'), tint(lamps[0].housing, '#3b3e42'), tint(lamps[1].housing, '#2a0f0e'), tint(lamps[0].lens, '#dfe4e5'), tint(lamps[1].lens, '#6d1512')];
  const round = (x: number) => {
    const out = [tint(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 18).rotateZ(Math.PI / 2), '#121213'), tint(new THREE.CylinderGeometry(0.225, 0.225, 0.02, 18).rotateZ(Math.PI / 2).translate(x * 0.118, 0, 0), '#3a3c3f')];
    for (let j = 0; j < 5; j++) out.push(tint(new THREE.BoxGeometry(0.022, 0.2, 0.055).translate(0, 0.11, 0).rotateX(j * Math.PI * 0.4).translate(x * 0.128, 0, 0), '#a9adb0'));
    return out;
  };
  if (wheels) for (const x of [-1, 1]) for (const z of [-1.38, 1.38]) parts.push(...round(x).map((g) => g.translate(x * 0.82, 0.33, z)));
  for (const end of [-1, 1]) parts.push(tint(new THREE.BoxGeometry(0.47, 0.145, 0.036).translate(0, 0.536, 2.305 * end), '#cfcdbf'));
  const whole = (g: THREE.BufferGeometry) => g.index ? g.toNonIndexed() : g;
  const plain = carShapes(true), marks: THREE.BufferGeometry[] = [];
  if (wheels) for (const x of [-1, 1]) for (const z of [-1.38, 1.38]) {
    marks.push(tint(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 9).rotateZ(Math.PI / 2).translate(x * 0.82, 0.33, z), '#121213'));
    marks.push(tint(new THREE.CircleGeometry(0.21, 8).rotateY(x * Math.PI / 2).translate(x * 0.945, 0.33, z), '#77797b'));
  }
  for (const end of [1, -1]) for (const x of [-0.56, 0.56]) marks.push(tint(new THREE.PlaneGeometry(0.42, 0.09).rotateY(end > 0 ? 0 : Math.PI).translate(x, end > 0 ? 0.68 : 0.78, 2.3 * end), end > 0 ? '#dfe4e5' : '#6d1512'));
  const paint = lampLit(new THREE.MeshPhysicalMaterial({ roughness: 0.32, metalness: 0.35, clearcoat: 0.9, clearcoatRoughness: 0.12, envMapIntensity: 1.2 }));
  const dull = lampLit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.3 }));
  const pane = new THREE.MeshStandardMaterial({ color: '#10161b', roughness: 0.08, metalness: 0.55, envMapIntensity: 1.5 });
  return {
    near: [[shape.body, paint], [whole(shape.glass), pane], [join(parts), dull]] as [THREE.BufferGeometry, THREE.Material][],
    far: [[plain.body, paint], [whole(plain.glass), pane], [join(marks), dull]] as [THREE.BufferGeometry, THREE.Material][],
    wheel: join([...round(1), ...round(-1).slice(1)]),
  };
}

/** Metres to which cars have every detail, and to which they are drawn at all. */
export const RANGE = { low: [22, 110], medium: [32, 170], high: [45, 240] };

export class ParkedCars {
  group = new THREE.Group();
  quality: keyof typeof RANGE = 'high';
  private sets: { mine: number[]; /** body, glass and small parts */ near: THREE.InstancedMesh[]; far: THREE.InstancedMesh[] }[] = [];
  private shade: THREE.InstancedMesh;
  private at: THREE.Matrix4[] = [];
  private grid = new Map<number, number[]>();
  private last = new THREE.Vector3(Infinity, 0, 0);

  constructor(readonly cars: Spot[], surface: Ground) {
    this.group.name = 'parked-cars';
    const spots = cars, key = this.key;
    cars.forEach((c, i) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = key(c.x + a * 4, c.y + b * 4), l = this.grid.get(k) ?? []; if (!l.includes(i)) l.push(i); this.grid.set(k, l); } });
    const kit = carKit();
    const q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), one = new THREE.Vector3(1, 1, 1);
    cars.forEach((p, i) => {
      const h = (d: number) => surface(p.x + p.hx * d, p.y + p.hy * d), front = h(1.38), back = h(-1.38);
      e.set(-Math.atan2(front - back, 2.76), Math.atan2(p.hx, -p.hy) + (rand(i, p.kind + 40) - 0.5) * 0.03, 0);
      this.at.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, (front + back) / 2 + 0.005, -p.y), q.setFromEuler(e), one));
    });
    this.shade = new THREE.InstancedMesh(contactPlane(2.7, 5.5, 0.03), carContact(), spots.length);
    SHAPES.forEach((s, kind) => {
      const mine = cars.map((_, i) => i).filter((i) => cars[i].kind === kind);
      const make = (list: [THREE.BufferGeometry, THREE.Material][]) => list.map(([g, mat], i) => { const o = new THREE.InstancedMesh(bendCar(g, s), mat, mine.length); o.castShadow = i !== 1; o.receiveShadow = true; return o; });
      this.sets.push({ mine, near: make(kit.near), far: make(kit.far) });
    });
    for (const o of [this.shade, ...this.sets.flatMap((s) => [...s.near, ...s.far])]) { o.frustumCulled = false; o.count = 0; this.group.add(o); }
  }

  /** Draws the cars around the camera. */
  update(cam: THREE.Vector3) {
    if (!this.group.visible || this.last.distanceToSquared(cam) < 25) return;
    this.last.copy(cam);
    const [near, far] = RANGE[this.quality], c = new THREE.Color();
    let k = 0;
    for (const s of this.sets) {
      let close = 0, away = 0;
      for (const i of s.mine) {
        const m = this.at[i], d = Math.hypot(m.elements[12] - cam.x, m.elements[13] - cam.y, m.elements[14] - cam.z);
        if (d > far) continue;
        const set = d < near ? s.near : s.far, n = d < near ? close++ : away++;
        for (const o of set) o.setMatrixAt(n, m);
        set[0].setColorAt(n, c.set(this.cars[i].paint));
        if (d < near * 2) this.shade.setMatrixAt(k++, m);
      }
      for (const [set, n] of [[s.near, close], [s.far, away]] as const) for (const o of set) { o.count = n; o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; }
    }
    this.shade.count = k; this.shade.instanceMatrix.needsUpdate = true;
  }
  /** Draw again at the next update, wherever the camera is. */
  refresh() { this.last.x = Infinity; }

  private key = (x: number, y: number) => Math.floor(x / 8) * 100003 + Math.floor(y / 8);
  /** Is (x, y) inside a parked car? */
  blocked(x: number, y: number) {
    return this.group.visible && this.find(x, y) >= 0;
  }
  /** The parked car at (x, y), shown or not; -1 when there is none. */
  find(x: number, y: number) {
    return this.grid.get(this.key(x, y))?.find((i) => { const c = this.cars[i], dx = x - c.x, dy = y - c.y; return Math.abs(dx * c.hx + dy * c.hy) < c.long / 2 && Math.abs(dy * c.hx - dx * c.hy) < 0.95; }) ?? -1;
  }
  /** Take away a car that stands where others have to turn. */
  tow(i: number) {
    for (const l of this.grid.values()) if (l.includes(i)) l.splice(l.indexOf(i), 1);
    for (const s of this.sets) if (s.mine.includes(i)) s.mine.splice(s.mine.indexOf(i), 1);
    this.cars[i].gone = true;
    this.refresh();
  }
}
