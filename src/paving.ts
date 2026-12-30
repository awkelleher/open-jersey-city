// The test block's ground: concrete from the mapped sidewalk up to the house fronts, in place of the
// stretched aerial photo, and cars along the curbs. Where the houses and sidewalks stand is mapped;
// the slabs, their wear and every car are illustrative.
import * as THREE from 'three';
import { BLOCK } from './block';
import { carContact, contactPlane } from './contact';
import type { Footprints } from './footprints';
import { ribbonMaterial, roadMaterial } from './linear';
import { carLamps, carShapes, mergeGeos } from './ride';

type Ground = (x: number, y: number) => number;
const rand = (n: number, salt: number) => { const s = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453; return s - Math.floor(s); };

/** `street`: height of the drawn street and sidewalks. */
export function buildPaving(street: Ground, ground: Ground, footprints: Footprints) {
  const pos: number[] = [], uv: number[] = [], info: number[] = [], STEP = 0.5, ROWS = 6;
  const n = Math.floor((BLOCK.long - 5) / STEP), FROM = 9;
  for (const side of [1, -1]) {
    const edge: number[] = [], wall: number[] = [];
    for (let i = 0; i <= n; i++) {
      const u = FROM + i * STEP;
      let last = 0, hit = 0;
      for (let v = 4.6; v < 8.4; v += 0.05) { const [x, y] = BLOCK.at(u, v * side); if (street(x, y) > ground(x, y) + 0.34) last = v; }
      for (let v = 7; v < 15 && !hit; v += 0.1) { const [x, y] = BLOCK.at(u, v * side); if (footprints.at(x, y) >= 0) hit = v; }
      edge.push(last > 0 && last < 8 ? last : 0); wall.push(hit);
    }
    const found = edge.filter(Boolean).sort((a, b) => a - b), usual = found[found.length >> 1] ?? 6.8;
    const fronts = wall.filter(Boolean).sort((a, b) => a - b), line = fronts[fronts.length >> 1] ?? 11.8;
    // Falls from the sidewalk to a little above the measured ground at the houses.
    const point = (u: number, v: number, v0: number) => {
      const [x, y] = BLOCK.at(u, v * side), [ex, ey] = BLOCK.at(u, (v0 - 0.12) * side), t = Math.min(1, Math.max(0, (v - v0) / (line - v0)));
      const g = ground(x, y);
      return [x, Math.max(g + 0.05, (street(ex, ey) + 0.012) * (1 - t) + (g + 0.17) * t), -y];
    };
    for (let i = 0; i < n; i++) {
      const u0 = FROM + i * STEP, u1 = u0 + STEP, a = (edge[i] || usual) - 0.2, b = (edge[i + 1] || usual) - 0.2;
      const far = Math.max(wall[i] || line, wall[i + 1] || line) + 0.35;
      for (let k = 0; k < ROWS; k++) {
        const at = (u: number, v0: number, q: number): [number[], number] => { const v = v0 + (far - v0) * q / ROWS; return [point(u, v, v0), v]; };
        const P = at(u0, a, k), Q = at(u1, b, k), R = at(u1, b, k + 1), S = at(u0, a, k + 1);
        const quad: [[number[], number], number][] = side > 0 ? [[P, u0], [Q, u1], [R, u1], [P, u0], [R, u1], [S, u0]] : [[P, u0], [R, u1], [Q, u1], [P, u0], [S, u0], [R, u1]];
        for (const [[p, v], u] of quad) { pos.push(...p); uv.push(u, v); info.push(11, 1000, line, side); }
      }
    }
  }
  const g = new THREE.BufferGeometry(), count = pos.length / 3, colour = new THREE.Color('#9d998f'), col = new Float32Array(pos.length);
  for (let i = 0; i < count; i++) col.set([colour.r, colour.g, colour.b], i * 3);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => Number(i % 3 === 1)), 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aRUv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aRInfo', new THREE.Float32BufferAttribute(info, 4));
  const flat = ribbonMaterial(-2), real = roadMaterial(-2), mesh = new THREE.Mesh(g, flat as THREE.Material);
  mesh.name = 'paving';
  mesh.receiveShadow = true;
  return { mesh, setRealistic(on: boolean) { mesh.material = on ? real : flat; } };
}

const PAINT = ['#0d0e10', '#17191c', '#e4e4e1', '#d5d6d4', '#8b8f92', '#5c6166', '#a9adb0', '#23324a', '#5a1719', '#2d3a34', '#b9b2a2', '#31455c'];
/** Three body shapes from one: a saloon, a taller crossover and a short hatchback. */
const SHAPES = [
  { tall: 1, long: 1, rear: 0 },
  { tall: 1.13, long: 1.02, rear: 0.46 },
  { tall: 1.04, long: 0.88, rear: 0.4 },
];

export class ParkedCars {
  group = new THREE.Group();
  readonly cars: { u: number; v: number; long: number }[] = [];

  constructor(surface: Ground) {
    this.group.name = 'parked-cars';
    const spots: { kind: number; u: number; v: number; paint: string }[] = [];
    // Clear of the corners, and a few gaps. Sussex Street is one-way, so they all face the same way.
    for (const side of [1, -1]) for (let u = 18, i = 0; u < BLOCK.long - 15; u += 5.5 + rand(i, side + 3) * 0.7, i++) {
      if (rand(i, side + 8) < 0.13) continue;
      const r = rand(i, side + 5), kind = r < 0.36 ? 0 : r < 0.8 ? 1 : 2;
      spots.push({ kind, u: u + rand(i, side) * 0.25, v: side * (3.9 + rand(i, side + 11) * 0.12), paint: PAINT[Math.floor(rand(i, side + 20) * PAINT.length)] });
      this.cars.push({ u, v: side * 3.95, long: 4.6 * SHAPES[kind].long });
    }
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
    for (const x of [-1, 1]) for (const z of [-1.38, 1.38]) {
      parts.push(tint(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 18).rotateZ(Math.PI / 2).translate(x * 0.82, 0.33, z), '#121213'));
      parts.push(tint(new THREE.CylinderGeometry(0.225, 0.225, 0.02, 18).rotateZ(Math.PI / 2).translate(x * 0.938, 0.33, z), '#3a3c3f'));
      for (let j = 0; j < 5; j++) { const a = j * Math.PI * 0.4; parts.push(tint(new THREE.BoxGeometry(0.022, 0.2, 0.055).translate(0, 0.11, 0).rotateX(a).translate(x * 0.948, 0.33, z), '#a9adb0')); }
    }
    for (const end of [-1, 1]) parts.push(tint(new THREE.BoxGeometry(0.47, 0.145, 0.036).translate(0, 0.536, 2.305 * end), '#cfcdbf'));
    const detail = join(parts), glass = shape.glass.index ? shape.glass.toNonIndexed() : shape.glass;
    const bend = (g: THREE.BufferGeometry, s: (typeof SHAPES)[number]) => {
      const q = g.clone(), p = q.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i), z = p.getZ(i), back = THREE.MathUtils.smoothstep(-z, 0.35, 1.22);
        const wheel = Math.abs(Math.abs(z) - 1.38) < 0.4 && y < 0.72;
        p.setZ(i, (z - (s.rear * back * THREE.MathUtils.smoothstep(y, 0.85, 1.46))) * s.long);
        p.setY(i, wheel || y < 0.72 ? y : 0.72 + (y - 0.72) * (1 + (s.tall - 1) * 2.2));
      }
      return q;
    };
    const paint = new THREE.MeshPhysicalMaterial({ roughness: 0.32, metalness: 0.35, clearcoat: 0.9, clearcoatRoughness: 0.12, envMapIntensity: 1.2 });
    const dull = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.3 });
    const pane = new THREE.MeshStandardMaterial({ color: '#10161b', roughness: 0.08, metalness: 0.55, envMapIntensity: 1.5 });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
    const shade = new THREE.InstancedMesh(contactPlane(2.7, 5.5, 0.03), carContact(), spots.length);
    let k = 0;
    SHAPES.forEach((s, kind) => {
      const mine = spots.filter((p) => p.kind === kind);
      const meshes = [[shape.body, paint], [glass, pane], [detail, dull]].map(([g, mat]) => new THREE.InstancedMesh(bend(g as THREE.BufferGeometry, s), mat as THREE.Material, mine.length));
      mine.forEach((p, i) => {
        const [x, y] = BLOCK.at(p.u, p.v), h = (d: number) => surface(...BLOCK.at(p.u - d, p.v)), front = h(1.38), back = h(-1.38);
        e.set(-Math.atan2(front - back, 2.76), Math.atan2(-BLOCK.dx, BLOCK.dy) + (rand(i, kind + 40) - 0.5) * 0.03, 0);
        m.compose(new THREE.Vector3(x, (front + back) / 2 + 0.005, -y), q.setFromEuler(e), one);
        for (const o of meshes) o.setMatrixAt(i, m);
        meshes[0].setColorAt(i, c.set(p.paint));
        shade.setMatrixAt(k++, m);
      });
      for (const o of meshes) { o.castShadow = o.receiveShadow = true; o.computeBoundingSphere(); }
      this.group.add(...meshes);
    });
    shade.computeBoundingSphere();
    this.group.add(shade);
  }

  /** Is (x, y) inside a parked car? */
  blocked(x: number, y: number) {
    if (!this.group.visible || !BLOCK.has(x, y, 5.2)) return false;
    const [u, v] = BLOCK.local(x, y);
    return this.cars.some((c) => Math.abs(u - c.u) < c.long / 2 && Math.abs(v - c.v) < 0.95);
  }
}
