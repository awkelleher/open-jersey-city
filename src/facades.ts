// The realistic look: walls, windows, doors, stoops, cornices and shopfronts on
// the measured blocks. The kind of building, wall material and storeys come from
// scripts/lib/facades.mjs, which records a source for each. Everything finer
// (window sizes, colours, trim, signs) is illustrative.
import { PHOTO, PHOTO_GLSL, photoKey } from './photos';
import type { Front } from './nearby';
import * as THREE from 'three';
import type { Building, Facade, FireEscape, FrontSteps, Porch, Roof, Venue, Relief, Zone } from './data';
import { ridged } from './roofs';
import { nextFrame } from './data';
import type { Footprints } from './footprints';
import { ENV, GLSL_COMMON, LAMP_GLSL, lampUniforms } from './env';

type Ring = [number, number][];
/** One prism of a building, in data coordinates and metres above sea level. */
export interface Block { rings: Ring[]; bottom: number; top: number; /** told by a resident: no windows, no cornice */ plain?: boolean; /** where it differs from the building */ wall?: string; colour?: string }

const MAT: Record<string, number> = { brick: 0, brownstone: 1, stone: 2, stucco: 3, siding: 4, concrete: 5, glass: 6, metal: 7, panel: 8 };
const ROOF = 10, TRIM = 11;
const SHOP = 1, DOOR = 2, BLANK = 4, CORNICE = 8, BASEMENT = 16, STREET = 32, ARCH = 64, LOBBY = 128, PALE = 256, ROUND = 512, SEGMENT = 1024, FRAME: Record<string, number> = { green: 2048, red: 4096, brown: 6144 }, UNITS = 8192, VENTS = 16384, SHALLOW = 65536, STEEL = 131072, PORCH = 262144, CLEAR = 32768;

/** Window pattern of a kind: bay width, window width share, sill and height as shares of the floor. */
interface Pattern { style: number; bay: number; wide: number; sill: number; tall: number; max: number }
const SASH = 0, LOFT = 1, PUNCHED = 2, CURTAIN = 3, WINDOWS = 4, CIVIC = 5, TALL = 6, GARAGE = 7, NONE = 8;
/** Patterns of the windows described from a photograph. */
const OWN = { sash: SASH, grid: LOFT, pane: PUNCHED, shop: PUNCHED, units: LOFT, porch: LOFT };
const PATTERN: Record<Facade['kind'], Pattern> = {
  rowhouse: { style: SASH, bay: 2.25, wide: .46, sill: .22, tall: .58, max: 1.1 },
  tenement: { style: SASH, bay: 2.1, wide: .48, sill: .24, tall: .56, max: 1.05 },
  apartment: { style: SASH, bay: 2.6, wide: .5, sill: .26, tall: .54, max: 1.4 },
  loft: { style: LOFT, bay: 3.4, wide: .68, sill: .22, tall: .62, max: 2.6 },
  townhouse: { style: PUNCHED, bay: 2.7, wide: .5, sill: .26, tall: .56, max: 1.6 },
  midrise: { style: PUNCHED, bay: 3.2, wide: .58, sill: .24, tall: .6, max: 2.3 },
  slab: { style: PUNCHED, bay: 3.6, wide: .56, sill: .3, tall: .48, max: 2.3 },
  homes: { style: WINDOWS, bay: 3, wide: .93, sill: .1, tall: .88, max: 3 },
  glass: { style: CURTAIN, bay: 1.5, wide: .96, sill: .03, tall: .95, max: 3 },
  office: { style: PUNCHED, bay: 3, wide: .72, sill: .26, tall: .54, max: 2.6 },
  civic: { style: CIVIC, bay: 3.2, wide: .46, sill: .22, tall: .6, max: 1.8 },
  church: { style: TALL, bay: 3.6, wide: .36, sill: .22, tall: .52, max: 1.5 },
  garage: { style: GARAGE, bay: 4.2, wide: .74, sill: 0, tall: .7, max: 3.2 },
  shop: { style: LOFT, bay: 3.2, wide: .6, sill: .3, tall: .45, max: 2.2 },
  shed: { style: NONE, bay: 4, wide: 0, sill: 0, tall: 0, max: 0 },
};
const LOW = new Set<Facade['kind']>(['rowhouse', 'tenement', 'townhouse', 'shop']);
const CORNICED = new Set<Facade['kind']>(['rowhouse', 'tenement', 'apartment', 'loft', 'civic']);
const ROOFS = ['#6d6b67', '#8b8983', '#b5b3ac', '#57565a', '#9a958b'];
const SIGNS = ['#1f3d36', '#5a2523', '#1d3146', '#2b2b2d', '#4a3a24', '#3b2a44'];

const hash = (n: number, salt: number) => { let h = Math.imul(n + 1, 374761393) ^ Math.imul(salt + 11, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const turned = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

export interface Levels { ground: number; floor: number; pattern: Pattern }
/** Height of the ground storey (or raised basement) and of each floor above it, in metres. */
export function levelsOf(b: Building): Levels {
  const f = b.facade, pattern = PATTERN[f.kind], shop = !!f.shopSrc;
  const top = b.h - (CORNICED.has(f.kind) ? .9 : pattern.style === CURTAIN || pattern.style === WINDOWS ? .3 : .7);
  if (f.floors <= 1 && (shop || !f.basement)) return { ground: b.h, floor: b.h, pattern };
  if (f.basement && !shop) {
    const ground = Math.min(1.5, Math.max(.8, top - f.floors * 3.2));
    return { ground, floor: (top - ground) / f.floors, pattern };
  }
  const even = top / f.floors;
  const ground = shop || b.h > 35 ? Math.min(b.h > 35 ? 5.2 : 4, Math.max(even, 3.4)) : even;
  return { ground, floor: (top - ground) / (f.floors - 1), pattern };
}

interface Wall { ax: number; ay: number; dx: number; dy: number; len: number; u: number; run: number }
/** A line of two points as a wall. */
function lineWall([[ax, ay], [bx, by]]: [number, number][]): Wall { const len = Math.hypot(bx - ax, by - ay); return { ax, ay, dx: (bx - ax) / len, dy: (by - ay) / len, len, u: 0, run: len }; }
/** Edges of a ring, with the distance along runs of walls that turn less than 25° at a time. */
function wallsOf(r: Ring): Wall[] {
  const n = r.length, e = r.map(([ax, ay], i) => { const [bx, by] = r[(i + 1) % n], len = Math.hypot(bx - ax, by - ay); return { ax, ay, dx: (bx - ax) / (len || 1), dy: (by - ay) / (len || 1), len, u: 0, run: len }; }).filter((w) => w.len > .02);
  const bends = (i: number) => { const p = e[(i + e.length - 1) % e.length], q = e[i]; return p.dx * q.dx + p.dy * q.dy < .906; };
  const first = e.findIndex((_, i) => bends(i));
  if (first < 0) { let u = 0; const run = e.reduce((s, w) => s + w.len, 0); for (const w of e) { w.u = u; w.run = run; u += w.len; } return e; }
  for (let k = 0; k < e.length;) {
    const run: typeof e = [];
    do run.push(e[(first + k++) % e.length]); while (k < e.length && !bends((first + k) % e.length));
    const len = run.reduce((s, w) => s + w.len, 0);
    let u = 0;
    for (const w of run) { w.u = u; w.run = len; u += w.len; }
  }
  return e;
}

/** Growable vertex buffers for one chunk. */
class Buffers {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; a: number[] = []; b: number[] = []; w: number[] = []; col: number[] = [];
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, a: number[], b: number[], w: number[], c: THREE.Color) {
    this.pos.push(x, z, -y); this.nor.push(nx, nz, -ny); this.uv.push(u, v); this.a.push(...a); this.b.push(...b); this.w.push(...w); this.col.push(c.r, c.g, c.b);
  }
  /** Oriented box: along the wall, up, and out from it. */
  box(w: Wall, g: number, u: number, z: number, out: number, wide: number, high: number, deep: number, c: THREE.Color, bi: number, brick = false, climb = 0) {
    const nx = w.dy, ny = -w.dx, a = brick ? [MAT.brick, 99, 0, 99] : [TRIM, 1, 0, 1], b = [bi, brick ? BLANK : 0, NONE, 1], s = [0, 0, 0, 0];
    const p = (i: number, k: number, o: number) => { const along = u + i * wide / 2, off = out + o * deep / 2; return [w.ax + w.dx * along + nx * off, w.ay + w.dy * along + ny * off, g + z + k * high / 2 + (k > 0 ? i * climb / 2 : 0), brick ? along + off : 0]; };
    const face = (q: number[][], n: [number, number, number]) => { for (const i of [0, 1, 2, 0, 2, 3]) this.vert(q[i][0], q[i][1], q[i][2], ...n, brick ? q[i][3] : q[i][0] + q[i][1], brick ? q[i][2] - g : q[i][2], a, b, s, c); };
    face([p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)], [nx, ny, 0]);
    face([p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1)], [0, 0, 1]);
    face([p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1)], [0, 0, -1]);
    face([p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1)], [w.dx, w.dy, 0]);
    face([p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1)], [-w.dx, -w.dy, 0]);
  }
  /** Square bar between two points given as [along the wall, up, out from it]. */
  bar(w: Wall, g: number, p: number[], q: number[], thick: number, c: THREE.Color, bi: number) {
    const nx = w.dy, ny = -w.dx, at = ([u, z, o]: number[]) => new THREE.Vector3(w.ax + w.dx * u + nx * o, w.ay + w.dy * u + ny * o, g + z);
    const A = at(p), B = at(q), axis = B.clone().sub(A).normalize(), side = new THREE.Vector3(w.dx, w.dy, 0);
    if (Math.abs(axis.dot(side)) > .9) side.set(nx, ny, 0);
    const up = side.clone().cross(axis).normalize(); side.copy(axis).cross(up);
    const a = [TRIM, 1, 0, 1], b = [bi, 0, NONE, 1], s = [0, 0, 0, 0], r = thick / 2;
    const corner = (e: THREE.Vector3, i: number, k: number) => e.clone().addScaledVector(side, i * r).addScaledVector(up, k * r);
    for (const [i, k, j, l] of [[1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1], [-1, -1, 1, -1]]) {
      const Q = [corner(A, i, k), corner(A, j, l), corner(B, j, l), corner(B, i, k)], n = Q[1].clone().sub(Q[0]).cross(Q[2].clone().sub(Q[0])).normalize();
      const mid = Q[0].clone().add(Q[2]).multiplyScalar(.5).sub(A.clone().add(B).multiplyScalar(.5)), order = n.dot(mid) > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      if (n.dot(mid) < 0) n.negate();
      for (const v of order) this.vert(Q[v].x, Q[v].y, Q[v].z, n.x, n.y, n.z, Q[v].x + Q[v].y, Q[v].z, a, b, s, c);
    }
  }
  /** Upright round shaft against a wall, with a cap. */
  shaft(w: Wall, g: number, u: number, z0: number, z1: number, r: number, c: THREE.Color, bi: number) {
    const x = w.ax + w.dx * u, y = w.ay + w.dy * u, a = [TRIM, 1, 0, 1], b = [bi, 0, NONE, 1], s = [0, 0, 0, 0], N = 8;
    const P = (i: number, k: number, z: number): [number, number, number, number, number, number] => { const t = i / N * Math.PI * 2; return [x + Math.cos(t) * r * k, y + Math.sin(t) * r * k, g + z, Math.cos(t), Math.sin(t), 0]; };
    for (let i = 0; i < N; i++) for (const [k0, h0, k1, h1] of [[.55, z0 - r, 1, z0], [1, z0, 1, z1], [1, z1, .55, z1 + r * .8], [.55, z1 + r * .8, 0, z1 + r]]) {
      const q = [P(i, k0, h0), P(i + 1, k0, h0), P(i + 1, k1, h1), P(i, k1, h1)];
      for (const v of [0, 1, 2, 0, 2, 3]) this.vert(...q[v], q[v][0] + q[v][1], q[v][2], a, b, s, c);
    }
  }
  mesh(material: THREE.Material) {
    const g = new THREE.BufferGeometry();
    for (const [name, list, size] of [['position', this.pos, 3], ['normal', this.nor, 3], ['aUv', this.uv, 2], ['aA', this.a, 4], ['aB', this.b, 4], ['aW', this.w, 4], ['aCol', this.col, 3]] as [string, number[], number][])
      g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
    const m = new THREE.Mesh(g, material);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}

interface Stoop { bi: number; w: Wall; g: number; mid: number; step: number; n: number; run: number; stone: THREE.Color; /** from the middle to a railing */ half?: number }
const CELL = 24, NEAR = 60; // metres: stoops are grouped in squares, and those within NEAR get their railings
interface Sign { poi?: string; serif?: boolean; fit?: boolean; name: string; wall: Wall; g: number; u: number; z: number; wide: number; color: string; /** letters fixed to the wall, this tall, in place of a board */ letters?: number }
export interface FacadeStats { walls: number; doors: number; shops: number; stoops: number; signs: number; triangles: number }

export class FacadeLayer {
  group = new THREE.Group();
  stats: FacadeStats = { walls: 0, doors: 0, shops: 0, stoops: 0, signs: 0, triangles: 0 };
  private selected = { value: -1 };
  private material = facadeMaterial(this.selected, false);
  /** All walls, and the slower shader they use at street level only. */
  private closeUp: THREE.Mesh[] = [];
  private street = false;
  private stoops: Stoop[] = [];
  /** Stoops by square, with their railings while you are near. */
  private cells: { x: number; y: number; stoops: Stoop[]; mesh?: THREE.Mesh }[] = [];
  private fineMaterial?: THREE.Material;
  private details: { mesh: THREE.Mesh; x: number; y: number }[] = [];
  private signs: Sign[] = [];
  /** Where each mapped business has its sign. */
  fronts = new Map<string, Front>();
  private tmp = new THREE.Color();
  /** buildings whose front is a garage door that opens */
  private venues = new Map<number, Venue>();

  private constructor(private buildings: Building[], private blocks: Block[][], private footprints: Footprints) { this.group.name = 'facades'; }

  static async create(buildings: Building[], blocks: Block[][], footprints: Footprints, chunks: number[][], venues: Venue[] = []) {
    const layer = new FacadeLayer(buildings, blocks, footprints);
    for (const v of venues) layer.venues.set(buildings.findIndex((b) => b.id === v.building), v);
    for (const ids of chunks) {
      if (!ids.length) continue;
      const walls = new Buffers(), detail = new Buffers();
      let x = 0, y = 0;
      for (const bi of ids) { layer.building(bi, walls, detail); x += buildings[bi].c[0] / ids.length; y += buildings[bi].c[1] / ids.length; await breathe(); }
      const mesh = detail.mesh(layer.material);
      const plain = walls.mesh(layer.material);
      layer.group.add(plain, mesh);
      layer.closeUp.push(plain, mesh);
      layer.details.push({ mesh, x, y });
      layer.stats.triangles += (walls.pos.length + detail.pos.length) / 9;
      await nextFrame();
    }
    const cells = new Map<string, Stoop[]>();
    for (const s of layer.stoops) {
      const key = [s.w.ax + s.w.dx * s.mid, s.w.ay + s.w.dy * s.mid].map((v) => Math.floor(v / CELL)).join();
      cells.set(key, [...(cells.get(key) ?? []), s]);
    }
    layer.cells = [...cells].map(([key, stoops]) => { const [x, y] = key.split(',').map((v) => (+v + .5) * CELL); return { x, y, stoops }; });
    const shut = new Set(buildings.flatMap((b) => (b.facade?.shops ?? []).filter((s) => s.shut).map((s) => s.poi))), up = layer.signs.filter((s) => !s.poi || !shut.has(s.poi));
    if (up.length) layer.group.add(signMesh(up));
    layer.stats.signs = up.filter((s) => s.poi).length;
    for (const s of layer.signs) if (s.poi) layer.fronts.set(s.poi, { poi: s.poi, x: s.wall.ax + s.wall.dx * s.u, y: s.wall.ay + s.wall.dy * s.u, z: s.g + s.z, nx: s.wall.dy, ny: -s.wall.dx });
    return layer;
  }

  /** Stoops, sills and cornices are too small to see from far away. */
  updateLod(cam: THREE.Vector3) {
    for (const d of this.details) d.mesh.visible = Math.hypot(d.x - cam.x, -d.y - cam.z) < 900 && cam.y < 700;
    // Railings are thousands of thin bars: made as you come near, one square a frame, and dropped behind you.
    let built = false;
    for (const c of this.cells) {
      const d = this.street ? Math.hypot(c.x - cam.x, -c.y - cam.z, cam.y / 3) : Infinity;
      if (c.mesh && d > NEAR + 20) { c.mesh.geometry.dispose(); c.mesh.removeFromParent(); c.mesh = undefined; }
      else if (!c.mesh && d < NEAR && !built) {
        const near = new Buffers();
        for (const s of c.stoops) this.railings(s, near);
        this.group.add(c.mesh = near.mesh(this.fineMaterial!)); built = true;
      }
    }
  }
  /** Street level: walls get their finer look. The map view does not wait for its shader. */
  setStreet(on: boolean) {
    this.street = on;
    if (on) this.fineMaterial ??= facadeMaterial(this.selected, true);
    for (const m of this.closeUp) m.material = on ? this.fineMaterial! : this.material;
  }
  /** Marks the selected building; -1 clears it. */
  select(bi: number) { this.selected.value = bi; }

  private building(bi: number, out: Buffers, detail: Buffers) {
    const b = this.buildings[bi], f = b.facade, { ground, floor, pattern: p } = levelsOf(b);
    const colour = new THREE.Color(f.colour), roof = new THREE.Color(ROOFS[Math.floor(hash(bi, 1) * ROOFS.length)]);
    const low = LOW.has(f.kind);
    // Neighbours differ a little in tone, and some have painted lintels. Both are illustrative.
    colour.offsetHSL((hash(bi, 21) - .5) * .018, (hash(bi, 22) - .5) * .08, (hash(bi, 23) - .62) * .07);
    const stone = new THREE.Color(!f.style ? '#b7ab97' : ['#7a5a49', '#6b4c3d', '#a8957c', '#c9bfa9', '#54463d'][Math.floor(hash(bi, 24) * 5)]);
    const paint = new THREE.Color(f.style ? ['#4c3a30', '#d8cfbc', '#33403a', '#5b2e29'][Math.floor(hash(bi, 2) * 4)] : '#a89f8e');
    const facing = (a: number, list = f.faces ?? []) => list.some((q) => turned(q, a) < 38);
    const baseWalls: Wall[] = [];

    for (const r of f.relief ?? []) this.relief(bi, r, detail);
    for (const p of f.porches ?? []) this.porch(bi, p, detail);
    for (const s of f.steps ?? []) this.frontSteps(bi, s, detail);
    for (const e of f.escapes ?? []) this.escape(bi, e, detail);
    for (const l of f.letters ?? []) this.signs.push({ poi: l.poi, name: l.text, wall: lineWall(l.line), g: b.gnd, u: l.u, z: l.z, wide: l.wide, color: l.colour, letters: l.tall, serif: l.serif, fit: l.fit });
    for (const r of f.roofs ?? []) this.slopes(bi, r, detail, f.roofs!.filter((q) => q !== r && q.eave > r.eave));
    for (const block of this.blocks[bi]) {
      const onGround = block.bottom < b.gnd;
      const tint = block.colour ? new THREE.Color(block.colour) : colour;
      const plant = !onGround && b.h > 35 && block.top - block.bottom < 15 && block.top >= b.gnd + b.h - .2 && area(block.rings[0]) < .22 * b.footprintM2; // rooftop plant rooms have no windows
      block.rings.forEach((ring, hole) => {
        const walls = wallsOf(ring);
        if (onGround && !hole) baseWalls.push(...walls);
        for (const w of walls) {
          const nx = w.dy, ny = -w.dx, angle = Math.atan2(ny, nx) * 180 / Math.PI;
          // Where a higher step rises straight from this wall, windows carry on and there is no cornice between.
          const mx = w.ax + w.dx * w.len / 2 - nx * .4, my = w.ay + w.dy * w.len / 2 - ny * .4;
          const roofline = this.blocks[bi].reduce((z, o) => (o.top > z && !o.plain && within(o.rings, mx, my) ? o.top : z), block.top), eave = roofline - b.gnd, last = roofline < block.top + .3;
          // A lower roof in front hides the bottom of this wall; a wall that simply carries on up from below has none.
          const below = !onGround && within([this.outlines(bi)], w.ax + w.dx * w.len / 2 + nx * .4, w.ay + w.dy * w.len / 2 + ny * .4);
          const street = facing(angle), rear = !!f.faces && turned(f.faces[0] + 180, angle) < 38;
          const touching = [.2, .5, .8].filter((t) => this.footprints.at(w.ax + w.dx * w.len * t + nx * .6, w.ay + w.dy * w.len * t + ny * .6, bi) >= 0).length >= 2;
          const blank = b.open || plant || !!block.plain || (low || f.kind === 'tenement') && (touching || !!f.faces && !street && !rear) || touching && !street && b.h < 35;
          const bays = Math.max(1, Math.round(w.run / p.bay)), bw = w.run / bays;
          const ww = Math.min(bw * p.wide, p.max);
          const cornice = street && CORNICED.has(f.kind) && !plant && !block.plain && last && eave > 5;
          const venue = onGround && !hole ? this.venues.get(bi) : undefined, mid = venue && (venue.front.x - w.ax) * w.dx + (venue.front.y - w.ay) * w.dy;
          const gate = venue && nx * venue.front.nx + ny * venue.front.ny > .95 && mid! > 0 && mid! < w.len ? { from: mid! - venue.door.width / 2, to: mid! + venue.door.width / 2 } : null;
          let flags = (blank || gate ? BLANK : 0) | (cornice ? CORNICE : 0) | (street ? STREET : 0) | (f.basement && !f.shopSrc ? BASEMENT : 0) | (f.style && f.style !== 'greek' && hash(bi, 5) < .6 ? ARCH : 0);
          if (street && onGround && !hole && (p.style === CURTAIN || p.style === WINDOWS || f.kind === 'office' && b.h > 20)) flags |= LOBBY;
          // Bays with a door or a shopfront are cut out of the wall so the shader can treat them on their own.
          const cuts = onGround && !hole && !blank && !gate ? this.openings(bi, w, bw, bays) : [];
          let at = 0;
          const quad = (u0: number, u1: number, extra: number, bottom = block.bottom) => {
            if (u1 - u0 < .01) return;
            const A = [MAT[block.wall ?? f.wall], floor, ground, block.colour ? 99 : eave], B = [bi, flags | extra, p.style, bw], W = [ww, p.sill * floor, p.tall * floor, below ? block.bottom - b.gnd : -9];
            const v = (u: number, z: number) => out.vert(w.ax + w.dx * u, w.ay + w.dy * u, z, nx, ny, 0, w.u + u, z - b.gnd, A, B, W, tint);
            v(u0, bottom); v(u1, bottom); v(u1, block.top); v(u0, bottom); v(u1, block.top); v(u0, block.top);
          };
          if (f.zones && !gate) {
            this.zoned(bi, w, f.zones, cuts, { lo: block.bottom - b.gnd, hi: block.top - b.gnd, eave, ground: onGround ? ground : -9, floor, first: ground, flags, bw, ww, p, below: below ? block.bottom - b.gnd : -9 }, colour, out, detail);
            this.stats.walls++;
            continue;
          }
          if (gate) {
            // The pavement meets the wall a little above the measured ground, so the wall starts well over the door's head.
            quad(0, gate.from, 0); quad(gate.from, gate.to, 0, b.gnd + venue!.door.height + .42); at = gate.to;
            this.stats.shops++;
            this.signs.push({ poi: venue!.poi, name: venue!.name, wall: w, g: b.gnd, u: mid!, z: venue!.door.height + 1, wide: venue!.door.width - .4, color: SIGNS[2] });
          }
          for (const c of cuts) { quad(at, c.from, 0); quad(c.from, c.to, c.flag); at = c.to; }
          quad(at, w.len, 0);
          this.stats.walls++;
          if (!blank && !gate && street && hole === 0) this.trim(bi, w, block, { ground, floor, p, bw, ww, cornice, eave, stone, paint, cuts, onGround }, detail);
        }
      });
      const [outer, ...holes] = block.rings.map((r) => r.map(([x, y]) => new THREE.Vector2(x, y)));
      const pts = [outer, ...holes].flat();
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(outer, holes)) {
        const P = pts[i], Q = pts[j], R = pts[k], up = (Q.x - P.x) * (R.y - P.y) - (Q.y - P.y) * (R.x - P.x) > 0;
        for (const q of up ? [P, Q, R] : [P, R, Q]) out.vert(q.x, q.y, block.top, 0, 0, 1, q.x, q.y, [ROOF, 1, 0, 1], [bi, 0, NONE, 1], [0, 0, 0, 0], roof);
      }
    }
  }

  /** A wall whose parts look different, cut up along its length and its height. */
  private zoned(bi: number, w: Wall, zones: Zone[], cuts: { from: number; to: number; flag: number }[], k: { lo: number; hi: number; eave: number; ground: number; floor: number; first: number; flags: number; bw: number; ww: number; p: Pattern; below: number }, colour: THREE.Color, out: Buffers, d: Buffers) {
    const g = this.buildings[bi].gnd, nx = w.dy, ny = -w.dx, order = (l: number[], lo: number, hi: number) => [...new Set([lo, ...l.filter((v) => v > lo + .02 && v < hi - .02), hi])].sort((a, b) => a - b);
    // where the wall enters and leaves each zone
    const marks = zones.flatMap((z) => z.ring.flatMap(([ax, ay], i) => {
      const [bx, by] = z.ring[(i + 1) % z.ring.length], ex = bx - ax, ey = by - ay, cross = w.dx * ey - w.dy * ex;
      if (Math.abs(cross) < 1e-6) return [];
      const u = ((ax - w.ax) * ey - (ay - w.ay) * ex) / cross, t = ((ax - w.ax) * w.dy - (ay - w.ay) * w.dx) / cross;
      return t >= 0 && t <= 1 ? [u] : [];
    }));
    const spans = order(marks, 0, w.len);
    for (let i = 1; i < spans.length; i++) {
      const u0 = spans[i - 1], u1 = spans[i], um = (u0 + u1) / 2, here = zones.filter((z) => within([z.ring], w.ax + w.dx * um, w.ay + w.dy * um)), at = (h: number) => here.find((z) => h > z.z[0] && h < z.z[1]);
      const levels = order([k.ground, ...here.flatMap((z) => z.z)], k.lo, k.hi);
      for (let j = 1; j < levels.length; j++) {
        const z0 = levels[j - 1], z1 = levels[j], z = at((z0 + z1) / 2), c = z ? this.tmp.set(z.colour).clone() : colour, own = z?.windows, onStreet = !own && !z?.bare && z1 <= k.ground + .01;
        const p: Pattern = own ? { style: OWN[own.style], bay: own.bay ?? 9, wide: 1, sill: own.sill / own.floor, tall: own.height / own.floor, max: own.width } : z && !onStreet ? PATTERN[z.kind ?? 'shed'] : k.p, whole = u1 - u0 > w.len - .02 && p.style !== PUNCHED && !own, line = own && z?.line ? lineWall(z.line) : null, across = !!line && Math.abs(line.dx * w.dx + line.dy * w.dy) < .7 /* the end of the zone, round the corner */, run = line ? line.len : whole ? w.run : u1 - u0, bays = own?.count ?? Math.max(1, Math.round(run / p.bay)), bw = z && !onStreet ? run / bays : k.bw, from = line ? (w.ax - line.ax) * line.dx + (w.ay - line.ay) * line.dy : z && !onStreet ? (whole ? w.u : -u0) : w.u;
        const ww = z && !onStreet ? Math.min(bw * (own ? .8 : p.wide), p.max) : k.ww, top = z ? Math.min(k.eave, zones.reduce((h, o) => (o.wall === z.wall && here.includes(o) && o.z[0] <= h && o.z[1] > h ? o.z[1] : h), z.z[1])) : k.eave;
        const draw = (a: number, b: number, flag: number) => {
          if (b - a < .01) return;
          const fh = own?.floor ?? k.floor, A = [MAT[z?.wall ?? this.buildings[bi].facade.wall], fh, own?.first ?? k.first, own ? z!.z[1] + .3 : top], B = [bi, (z?.bare ? 0 : own ? k.flags & ~(CORNICE | ARCH | BASEMENT) : k.flags) | flag | (z?.pale ? PALE : 0) | (own ? ({ round: ROUND, segment: SEGMENT, low: SHALLOW, basket: SHALLOW + ROUND, none: 0 }[own.arch ?? 'none'] + (own.frame === 'steel' ? STEEL : 0) + (own.style === 'porch' ? PORCH : 0)) + (FRAME[own.frame ?? ''] ?? 0) + (own.style === 'units' ? UNITS : 0) + (own.clear ? CLEAR : 0) + (own.style === 'shop' ? SHOP : 0) : 0) | (z?.vents ? VENTS : 0) | (z?.bare || across || ((p.style === PUNCHED || own) && run < 1.7) ? BLANK : 0), p.style, bw], W = [ww, p.sill * fh, p.tall * fh, k.below];
          const v = (u: number, h: number) => out.vert(w.ax + w.dx * u, w.ay + w.dy * u, g + h, nx, ny, 0, from + u, h, A, B, W, c);
          v(a, z0); v(b, z0); v(b, z1); v(a, z0); v(b, z1); v(a, z1);
        };
        if (onStreet) { let a = u0; for (const q of cuts) { const s = Math.max(u0, q.from), e = Math.min(u1, q.to); if (e <= s) continue; draw(a, s, 0); draw(s, e, q.flag); a = e; } draw(a, u1, 0); } else draw(u0, u1, 0);
        if (z && u1 - u0 > 1) {
          const shade = this.tmp.set(z.colour).multiplyScalar(.85).clone();
          for (const h of z.belts ?? []) if (h > z0 - .01 && h < z1) d.box(w, g, um, h + .1, .06, u1 - u0 + .1, .26, .22, shade, bi);
          if (z.pipes && z1 > z.z[1] - .02) {
            const tone = new THREE.Color(z.pipes.colour), n = z.pipes.every ? Math.max(1, Math.round((u1 - u0) / z.pipes.every)) : 1;
            for (let q = 0; q <= n; q++) d.shaft(w, g, u0 + (u1 - u0) * q / n, z.pipes.z[0], z.pipes.z[1], z.pipes.width / 2, tone, bi);
          }
        }
        // cornice where this part of the wall ends
        if (z?.cornice && Math.abs(z1 - top) < .05) {
          const dark = this.tmp.set('#7a5f4d').clone(), n = Math.max(1, Math.round((u1 - u0) / .9));
          d.box(w, g, um, z1 - .12, .5, u1 - u0 + .3, .24, 1, dark, bi);
          for (let q = 0; q < n; q++) d.box(w, g, u0 + (q + .5) * (u1 - u0) / n, z1 - .42, .34, .16, .36, .68, dark, bi);
        }
      }
      const east = Math.sign(w.dx) || 1;
      for (const z of here) if (u1 - u0 > 4) {
        for (const h of z.boxes ?? []) if (h > k.lo && h <= k.hi) d.box(w, g, um + east * .7, h, .7, u1 - u0 - .4, 1.5, 1.4, this.tmp.set('#cdd0cf').clone(), bi);
        for (const h of z.balconies ?? []) if (h > k.lo && h <= k.hi) this.balcony(w, g, east > 0 ? u0 : u1, east, h, Math.min(8, u1 - u0), d, bi);
      }
    }
  }
  /** Cornices, panels, capitals and columns seen in a photograph. */
  private relief(bi: number, r: Relief, d: Buffers) {
    const w = lineWall(r.line), g = this.buildings[bi].gnd;
    for (const q of r.parts) {
      const c = new THREE.Color(q.colour), [z0, z1] = q.z, z = (z0 + z1) / 2, high = z1 - z0, n = q.every ? Math.round(w.len / q.every) : 0;
      const at = q.every ? Array.from({ length: n }, (_, i) => (i + .5) * w.len / n) : q.at ?? [w.len / 2];
      for (const u of at) {
        if (q.arch) {
          const h = q.rise ?? q.arch, R = (q.arch * q.arch + h * h) / (2 * h), half = h < q.arch ? Math.asin(q.arch / R) : Math.PI / 2; // part of a circle, or half of one
          const p = (i: number) => { const t = half * (1 - i / 5); return [u + Math.sin(t) * R, z0 + h - R + Math.cos(t) * R, q.out / 2]; };
          for (let i = 0; i < 10; i++) d.bar(w, g, p(i), p(i + 1), q.wide ?? .2, c, bi);
        } else if (q.pickets) {
          const a = u - (q.wide ?? w.len) / 2, b = u + (q.wide ?? w.len) / 2, n = Math.max(1, Math.round((b - a) / .14));
          for (const h of [z0 + .12, z1 - .12]) d.bar(w, g, [a, h, q.out], [b, h, q.out], .04, c, bi);
          for (let i = 0; i <= n; i++) { const p = a + (b - a) * i / n; d.bar(w, g, [p, z0, q.out], [p, z1 + (i % 14 ? 0 : .12), q.out], i % 14 ? .02 : .06, c, bi); }
        } else if (q.round) d.shaft({ ...w, ax: w.ax + w.dy * q.out, ay: w.ay - w.dx * q.out }, g, u, z0, z1, q.wide! / 2, c, bi);
        else {
          const wide = q.wide ?? w.len + q.out * 2;
          d.box(w, g, u, z, q.out / 2 - .1, wide, high, q.out + .2, c, bi, q.brick, q.climb); // a little way into the wall, which may stand back from the line
          if (!q.crosses) continue;
          const dark = c.clone().multiplyScalar(.72), cells = Math.max(1, Math.round(wide / high * 1.4)), cell = wide / cells, a = Math.min(cell, high) * .38;
          for (let i = 0; i < cells; i++) { const m = u - wide / 2 + (i + .5) * cell; for (const [p, v] of [[1, 1], [1, -1], [0, 1.2]]) d.bar(w, g, [m - a * p, z - a * v, q.out], [m + a * p, z + a * v, q.out], .06, dark, bi); }
        }
      }
    }
  }
  /** Slate slopes above the walls, with vents and chimneys on a long roof. */
  private slopes(bi: number, r: Roof, d: Buffers, above: Roof[]) {
    const g = this.buildings[bi].gnd, n = r.ring.length, a = [ROOF, 1, 0, 1], b = [bi, 0, NONE, 1], s = [0, 0, 0, 0], colour = new THREE.Color(r.colour);
    const turn = Math.sign(r.ring.reduce((t, [x, y], i) => { const [u, v] = r.ring[(i + 1) % n]; return t + x * v - u * y; }, 0)), ring = turn > 0 ? r.ring : [...r.ring].reverse();
    const edge = (i: number) => { const [ax, ay] = ring[(i + n) % n], [bx, by] = ring[(i + 1 + n) % n], l = Math.hypot(bx - ax, by - ay) || 1; return { ax, ay, dx: (bx - ax) / l, dy: (by - ay) / l, len: l }; };
    // each corner moved in from both of its walls
    const inward = (by: number) => ring.map(([x, y], i): [number, number] => { const p = edge(i - 1), q = edge(i), c = 1 + p.dx * q.dx + p.dy * q.dy, k = by / Math.max(.3, c); return [x - (p.dy + q.dy) * k, y + (p.dx + q.dx) * k]; });
    const face = (pts: number[][], c: THREE.Color) => {
      const [A, B, C] = pts.map((p) => new THREE.Vector3(...(p as [number, number, number]))), m = B.clone().sub(A).cross(C.clone().sub(A)).normalize();
      for (let i = 1; i < pts.length - 1; i++) for (const p of [pts[0], pts[i], pts[i + 1]]) d.vert(p[0], p[1], g + p[2], m.x, m.y, m.z, p[0] + p[1], p[2], a, b, s, c);
    };
    if (r.shape === 'ridge') {
      const k = ridged(r), side = new THREE.Color(r.side ?? r.colour), trim = side.clone().multiplyScalar(1.12), OUT = .35, THICK = .2;
      const up = ([a, c]: number[], less = 0) => [...k.at(a, c), k.height(a, c) - less], down = ([a, c]: number[]) => [...k.at(a, c), r.eave];
      const outer = ([a, c]: number[], [b, e]: number[], o: number) => [[a, b, -o], [a, b, k.long + o], [c, e, -o], [c, e, k.wide + o]].some(([p, q, v]) => Math.abs(p - v) < 1e-6 && Math.abs(q - v) < 1e-6);
      const wound = (l: [number, number][][]) => (turn > 0 ? l : l.map((p) => [...p].reverse()));
      for (const p of wound(k.faces(OUT))) {
        face(p.map((v) => up(v)), colour); face([...p].reverse().map((v) => up(v, THICK)), trim);
        p.forEach((v, i) => { const w = p[(i + 1) % p.length]; if (outer(v, w, OUT)) face([up(v, THICK), up(w, THICK), up(w), up(v)], trim); });
      }
      for (const p of wound(k.faces(0))) p.forEach((v, i) => { const w = p[(i + 1) % p.length]; if (outer(v, w, 0) && k.height(...v) + k.height(...w) > r.eave * 2) face([down(v), down(w), up(w), up(v)], side); });
      return;
    }
    if (r.shape === 'arch' || r.shape === 'gable') {
      // a curved or pointed front with a roof running back from it
      const [A, B, C, D] = ring, wide = Math.hypot(B[0] - A[0], B[1] - A[1]), up = r.top - r.eave, R = (wide * wide / 4 + up * up) / (2 * up), N = r.shape === 'arch' ? 14 : 2;
      const high = (t: number) => r.eave + (r.shape === 'gable' ? up * (1 - Math.abs(2 * t - 1)) : Math.sqrt(Math.max(0, R * R - (wide * (t - .5)) ** 2)) - R + up);
      const at = (p: number[], q: number[], t: number, z: number) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, z], lead = colour.clone().multiplyScalar(.75);
      for (let i = 0; i < N; i++) {
        const t = i / N, v = (i + 1) / N, h = high(t), k = high(v);
        face([at(A, B, t, r.eave), at(A, B, v, r.eave), at(A, B, v, k), at(A, B, t, h)], colour);
        face([at(D, C, v, r.eave), at(D, C, t, r.eave), at(D, C, t, h), at(D, C, v, k)], colour);
        face([at(A, B, t, h), at(A, B, v, k), at(D, C, v, k), at(D, C, t, h)], lead);
      }
      return;
    }
    if (r.shape === 'pyramid') {
      const low = inward(r.inset), cx = ring.reduce((t, p) => t + p[0] / n, 0), cy = ring.reduce((t, p) => t + p[1] / n, 0);
      low.forEach((p, i) => face([[...p, r.eave], [...low[(i + 1) % n], r.eave], [cx, cy, r.top]], colour));
      return;
    }
    const low = inward(-.12), high = inward(r.inset), back = inward(r.inset + .35), lead = colour.clone().multiplyScalar(.7), brick = new THREE.Color('#8a5039'), dark = new THREE.Color('#25262b');
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, e = edge(i), w: Wall = { ...e, u: 0, run: e.len };
      // a tower stands on this edge, so no roof meets the wall here
      const mx = e.ax + e.dx * e.len / 2 - e.dy * .3, my = e.ay + e.dy * e.len / 2 + e.dx * .3;
      if (above.some((q) => within([q.ring], mx, my))) continue;
      face([[...low[i], r.eave], [...low[j], r.eave], [...high[j], r.top], [...high[i], r.top]], colour);
      face([[...high[i], r.top], [...high[j], r.top], [...back[j], r.top], [...back[i], r.top]], lead);
      face([[...back[i], r.top], [...back[j], r.top], [...back[j], r.eave], [...back[i], r.eave]], lead);
      d.box(w, g, e.len / 2, r.eave - .02, .12, e.len + .3, .34, .4, this.tmp.set('#4d3129').clone(), bi); // gutter
      if (!r.every || e.len < r.every * 2) continue;
      const bays = Math.round(e.len / r.every);
      for (let q = 0; q < bays; q++) {
        const u = e.len * (q + .5) / bays, up = r.top - r.eave, at = (t: number, k: number): number[] => { const o = r.inset * k - .06; return [e.ax + e.dx * (u + t) - e.dy * o, e.ay + e.dy * (u + t) + e.dx * o, r.eave + up * k + .05]; };
        const fan = Array.from({ length: 9 }, (_, i) => { const t = Math.PI * i / 8; return at(Math.cos(t) * 1.15, .22 + Math.sin(t) * .5); });
        face(fan, dark);
        const chimney = e.len * (q + 1) / bays;
        if (q < bays - 1) { d.box(w, g, chimney, r.top + .15, -r.inset - .5, 1.15, 1.5, .8, brick, bi); for (const x of [-.27, .27]) d.box(w, g, chimney + x, r.top + 1.05, -r.inset - .5, .3, .4, .34, dark, bi); }
      }
    }
  }
  /** Balconies one above another, with white rails and a post at the open corner. */
  private porch(bi: number, p: Porch, d: Buffers) {
    const w = lineWall(p.line), g = this.buildings[bi].gnd, slab = new THREE.Color(p.colour), rail = new THREE.Color(p.rail), end = p.open === 'end' ? w.len - .08 : .08, face = p.deep - .06;
    for (const z of p.z) {
      if (p.deep > .5) d.box(w, g, w.len / 2, z - .14, p.deep / 2, w.len, .28, p.deep, slab, bi);
      for (const h of [.12, 1.02]) { d.bar(w, g, [0, z + h, face], [w.len, z + h, face], .07, rail, bi); if (p.open) d.bar(w, g, [end, z + h, 0], [end, z + h, face], .07, rail, bi); }
      for (let u = .1; u < w.len; u += .15) d.bar(w, g, [u, z + .12, face], [u, z + 1, face], .035, rail, bi);
      if (p.open) for (let o = .15; o < face; o += .15) d.bar(w, g, [end, z + .12, o], [end, z + 1, o], .035, rail, bi);
    }
    if (p.open) d.box(w, g, p.open === 'end' ? w.len - .16 : .16, 7.5, p.deep - .16, .24, 15, .24, slab, bi);
  }
  /** Steps to a front door seen in a photograph. */
  private frontSteps(bi: number, s: FrontSteps, d: Buffers) {
    const w = lineWall(s.line), g = this.buildings[bi].gnd, stone = new THREE.Color(s.colour), n = Math.max(2, Math.round(s.z / .19)), tread = s.run / (n - 1);
    d.box(w, g, s.at, s.z / 2 - .02, .3, s.wide + .1, s.z, .7, stone, bi);
    for (let i = 1; i < n; i++) { const h = s.z * (n - i) / n; d.box(w, g, s.at, h / 2, .6 + tread * (i - .5), s.wide - .1, h, tread, stone, bi); }
    if (s.cheeks) for (const side of [-1, 1]) {
      const u = s.at + side * (s.wide / 2 + .06), end = .6 + s.run;
      d.bar(w, g, [u, s.z + .3, .1], [u, s.z + .3, .62], .26, stone, bi); d.bar(w, g, [u, s.z + .3, .6], [u, .5, end], .26, stone, bi); d.bar(w, g, [u, s.z - .02, .6], [u, .2, end], .26, stone, bi);
      d.box(w, g, u, .45, end + .1, .34, .9, .34, stone, bi); d.box(w, g, u, .95, end + .1, .42, .1, .42, stone, bi);
    } else this.stoops.push({ bi, w, g, mid: s.at, step: s.z, n, run: s.run, stone, half: s.wide / 2 - .06 });
    this.stats.stoops++;
  }
  /** Landings, railings and stairs of black iron on the front of a building. */
  private escape(bi: number, e: FireEscape, d: Buffers) {
    const w = lineWall(e.line), g = this.buildings[bi].gnd, iron = new THREE.Color('#1c1e20'), mid = (e.from + e.to) / 2, long = e.to - e.from, face = e.deep - .04;
    e.z.forEach((z, i) => {
      for (const o of [.05, face]) d.bar(w, g, [e.from, z, o], [e.to, z, o], .07, iron, bi);
      for (let o = .15; o < face; o += .13) d.bar(w, g, [e.from, z, o], [e.to, z, o], .04, iron, bi);
      for (const u of [e.from + .15, e.to - .15]) d.bar(w, g, [u, z - .02, face], [u, z - .75, .03], .05, iron, bi);
      for (const h of [.45, .92]) { d.bar(w, g, [e.from, z + h, face], [e.to, z + h, face], .035, iron, bi); for (const u of [e.from, e.to]) d.bar(w, g, [u, z + h, .03], [u, z + h, face], .035, iron, bi); }
      for (let u = e.from; u < e.to + .01; u += long / Math.round(long / .16)) d.bar(w, g, [u, z, face], [u, z + .92, face], .02, iron, bi);
      // stairs down, leaning one way and then the other
      const low = i ? e.z[i - 1] : z - 2.6, way = i % 2 ? 1 : -1, a = mid - way * long * .3, b = mid + way * long * .22, n = Math.round((z - low) / .24);
      for (const o of [face - .62, face - .1]) { d.bar(w, g, [a, z, o], [b, low, o], .06, iron, bi); d.bar(w, g, [a, z + .85, o], [b, low + .85, o], .03, iron, bi); }
      for (let k = 1; k < n; k++) { const t = k / n; d.box(w, g, a + (b - a) * t, z + (low - z) * t, face - .36, .2, .03, .5, iron, bi); }
    });
  }
  /** A three-cornered balcony: deepest at one end of the wall, running out to nothing. */
  private balcony(w: Wall, g: number, u: number, dir: number, h: number, long: number, d: Buffers, bi: number) {
    const slab = this.tmp.set('#a59a8e').clone(), rail = this.tmp.set('#c3ccd0').clone(), deep = 2.3, a = [TRIM, 1, 0, 1], b = [bi, 0, NONE, 1], s = [0, 0, 0, 0];
    const P = (along: number, off: number, z: number) => [w.ax + w.dx * (u + dir * along) + w.dy * off, w.ay + w.dy * (u + dir * along) - w.dx * off, g + z];
    const tri = (q: number[][], up: number) => { for (const i of up * dir > 0 ? [0, 1, 2] : [0, 2, 1]) d.vert(q[i][0], q[i][1], q[i][2], 0, 0, up, q[i][0], q[i][1], a, b, s, slab); };
    for (const [z, up] of [[h + .28, 1], [h, -1]]) tri([P(0, 0, z), P(long, 0, z), P(0, deep, z)].reverse(), up);
    d.bar(w, g, [u, h + .14, deep], [u + dir * long, h + .14, 0], .28, slab, bi);
    d.bar(w, g, [u, h + .14, 0], [u, h + .14, deep], .28, slab, bi);
    for (const z of [.7, 1.05, 1.4]) { d.bar(w, g, [u, h + z, deep], [u + dir * long, h + z, 0], .05, rail, bi); d.bar(w, g, [u, h + z, 0], [u, h + z, deep], .05, rail, bi); }
    for (let q = 0; q < 6; q++) d.bar(w, g, [u + dir * long * q / 6, h + .28, deep * (1 - q / 6)], [u + dir * long * q / 6, h + 1.4, deep * (1 - q / 6)], .05, rail, bi);
  }

  private outlines(bi: number) { return this.footprints.rings[bi]; }
  /** Shops already placed: a business near a corner goes on one wall only. */
  private placed = new Set<string>();
  /** Door and shopfront spans on a ground-floor wall, in metres from its start. */
  private openings(bi: number, wall: Wall, bw: number, bays: number) {
    const b = this.buildings[bi], f = b.facade;
    const angle = Math.atan2(-wall.dx, wall.dy) * 180 / Math.PI, primary = !!f.faces && turned(f.faces[0], angle) < 38;
    const taken = new Array<number>(bays).fill(0), names = new Map<number, string>();
    // The door goes at one end of a rowhouse and in the middle of anything wider.
    const door = primary && wall.run > 2.4 ? (f.kind === 'rowhouse' || f.kind === 'townhouse' || f.shopSrc ? (hash(Math.round(b.c[1] / 40) + Math.round((f.faces![0] + 360) / 90) * 1000, 3) < .5 ? 0 : bays - 1) : Math.floor(bays / 2)) : -1;
    const here = (f.shops ?? []).map((s) => ({ s, u: (s.x - wall.ax) * wall.dx + (s.y - wall.ay) * wall.dy, off: Math.abs((s.x - wall.ax) * wall.dy - (s.y - wall.ay) * wall.dx) }))
      .filter((q) => q.off < 1.2 && q.u > -.3 && q.u < wall.len + .3 && wall.len > 1.2 && !this.placed.has(q.s.poi)).sort((p, q) => p.u - q.u);
    for (const q of here) this.placed.add(q.s.poi);
    const spans: [number, number, string, string][] = [];
    if (here.length) {
      const reach = wall.run <= 14 ? wall.run : 4.5;
      here.forEach((q, i) => {
        const u = q.u + wall.u;
        const lo = Math.max(u - reach, i ? (u + here[i - 1].u + wall.u) / 2 : 0), hi = Math.min(u + reach, i < here.length - 1 ? (u + here[i + 1].u + wall.u) / 2 : wall.run);
        let a = Math.round(lo / bw), z = Math.round(hi / bw);
        if (z <= a) { a = Math.min(bays - 1, Math.floor(u / bw)); z = a + 1; }
        if (bays > 1 && a === door && z > a + 1) a++;
        if (bays > 1 && z - 1 === door && z > a + 1) z--;
        spans.push([a, z, q.s.opens ? `${q.s.name}  ·  Coming ${q.s.opens}` : q.s.name, q.s.poi]);
      });
    } else if (f.shopSrc === 'estimated' && primary && wall.run > 3) spans.push([door === 0 && bays > 1 ? 1 : 0, door === bays - 1 && bays > 1 ? bays - 1 : bays, '', '']);
    for (const [a, z, name] of spans) for (let k = a; k < z; k++) if (!taken[k]) { taken[k] = SHOP; if (k === a) names.set(k, name); }
    if (door >= 0 && !taken[door] && f.kind !== 'garage' && f.kind !== 'shed') taken[door] = DOOR;
    const cuts: { from: number; to: number; flag: number }[] = [];
    for (let k = 0; k < bays; k++) {
      if (!taken[k]) continue;
      const from = Math.max(0, k * bw - wall.u), to = Math.min(wall.len, (k + 1) * bw - wall.u);
      if (to - from < .05) continue;
      cuts.push({ from, to, flag: taken[k] });
      if (taken[k] === DOOR && to - from > bw * .6) this.stats.doors++;
    }
    const { ground } = levelsOf(b);
    for (const [a, z, name, poi] of spans) {
      const from = Math.max(0, a * bw - wall.u), to = Math.min(wall.len, z * bw - wall.u);
      if (to - from < .6) continue;
      this.stats.shops++;
      if (name && !f.letters?.some((l) => l.poi === poi) && !f.unsigned?.includes(poi)) this.signs.push({ poi, name, wall, g: b.gnd, u: (from + to) / 2, z: shopTop(ground) + .3, wide: to - from - .3, color: SIGNS[Math.floor(hash(bi, a + 7) * SIGNS.length)] });
    }
    return cuts;
  }

  /** Railings and treads of one stoop, drawn only when you are near it. */
  private railings({ bi, w, g, mid, step, n, run, stone, half = .69 }: Stoop, d: Buffers) {
    const iron = this.tmp.set('#1f2224');
    // Cast-iron rails: a newel at each end, balusters between, and a handrail on top.
    const rise = (o: number) => o < .6 ? step : step * (n - 1 - (n - 1) * Math.min(1, (o - .6) / run)) / n, end = .6 + run;
    for (const s of [-1, 1]) {
      const u = mid + s * half, top = step + .92, foot = .98;
      d.bar(w, g, [u, top, .06], [u, top, .62], .05, iron, bi);
      d.bar(w, g, [u, top, .62], [u, foot, end + .06], .05, iron, bi);
      d.bar(w, g, [u, step + .12, .06], [u, step + .12, .6], .025, iron, bi);
      d.box(w, g, u, foot / 2, end + .06, .09, foot + .1, .09, iron, bi);
      d.box(w, g, u, foot + .1, end + .06, .13, .1, .13, iron, bi);
      for (let o = .12; o < end; o += .125) {
        const z = o < .62 ? top : top + (foot - top) * (o - .62) / (end - .56), low = Math.max(.05, rise(o));
        d.bar(w, g, [u, low, o], [u, z, o], .02, iron, bi);
      }
    }
    // each tread oversails the riser below it
    for (let i = 0; i < n; i++) d.box(w, g, mid, step * (n - i) / n - .02, i ? .6 + run * (i - .5) / (n - 1) + .02 : .31, half * 2 - .02, .05, i ? run / (n - 1) + .04 : .62, stone, bi);
  }

  /** Solid trim on street walls: cornices, sills, lintels, stoops and shop fascias. */
  private trim(bi: number, w: Wall, block: Block, o: { ground: number; floor: number; p: Pattern; bw: number; ww: number; cornice: boolean; eave: number; stone: THREE.Color; paint: THREE.Color; cuts: { from: number; to: number; flag: number }[]; onGround: boolean }, d: Buffers) {
    const b = this.buildings[bi], f = b.facade, g = b.gnd, eave = o.eave, top = block.top - g, start = block.bottom - g;
    if (o.cornice && w.len > 1) {
      const deep = f.style === 'greek' ? .3 : f.style ? .55 : .4;
      d.box(w, g, w.len / 2, eave - .1, deep / 2, w.len, .24, deep, o.paint, bi);
      d.box(w, g, w.len / 2, eave - .3, deep * .32, w.len, .16, deep * .64, o.paint, bi);
      d.box(w, g, w.len / 2, eave - .86, .05, w.len, .1, .1, o.paint, bi);
      if (f.style === 'italianate' || f.style === 'tenement') {
        const n = Math.max(2, Math.round(w.len / .95));
        for (let i = 0; i <= n; i++) d.box(w, g, .1 + (w.len - .2) * i / n, eave - .5, deep * .3, .13, .52, deep * .6, o.paint, bi);
      }
    }
    if (o.p.style === SASH || o.p.style === LOFT || o.p.style === CIVIC) {
      const first = Math.ceil((w.u + o.ww / 2) / o.bw - .5), last = Math.floor((w.u + w.len - o.ww / 2) / o.bw - .5);
      for (let k = first; k <= last; k++) {
        const mid = (k + .5) * o.bw - w.u, open = o.cuts.find((c) => mid > c.from && mid < c.to);
        for (let n = 0; ; n++) {
          const z0 = o.ground + n * o.floor;
          if (o.floor < 2 || z0 + o.floor > eave + .1) break;
          if (z0 + o.p.sill * o.floor < start + .15 || z0 + o.p.sill * o.floor > top || n === 0 && f.basement && !f.shopSrc && open?.flag === DOOR) continue;
          const sill = z0 + o.p.sill * o.floor, head = sill + o.p.tall * o.floor;
          d.box(w, g, mid, sill - .06, .06, o.ww + .24, .12, .16, o.stone, bi);
          d.box(w, g, mid, head + .1, f.style === 'italianate' ? .08 : .04, o.ww + .26, .2, f.style === 'italianate' ? .2 : .1, o.stone, bi);
        }
      }
    }
    if (!o.onGround) return;
    for (const c of o.cuts) {
      const mid = (c.from + c.to) / 2, wide = c.to - c.from;
      if (c.flag === SHOP) {
        const top = shopTop(o.ground);
        d.box(w, g, mid, top + .62, .13, wide, .09, .28, o.paint, bi);
        d.box(w, g, mid, .22, .04, wide, .44, .1, o.paint, bi);
        for (const u of [c.from + .08, c.to - .08]) d.box(w, g, u, top / 2, .06, .16, top, .14, o.paint, bi);
        continue;
      }
      if (wide < 1.3) continue;
      const step = f.basement && !f.shopSrc ? o.ground : 0;
      const doorTop = step + 2.35;
      d.box(w, g, mid, doorTop + .12, .14, 1.5, .2, f.style ? .42 : .3, f.style ? o.stone : o.paint, bi);
      if (step > .5) {
        // Steps down to the pavement, kept short so they stay off most of the walkway.
        const n = Math.round(step / .19), run = Math.min(1.5, n * .24);
        d.box(w, g, mid, step / 2 - .02, .3, 1.5, step, .6, o.stone, bi);
        for (let i = 1; i < n; i++) { const h = step * (n - i) / n; d.box(w, g, mid, h / 2, .6 + run * (i - .5) / (n - 1), 1.3, h, run / (n - 1), o.stone, bi); }
        const iron = this.tmp.set('#1f2224');
        this.stoops.push({ bi, w, g, mid, step, n, run, stone: o.stone });
        for (const s of [-1, 1]) for (let i = 0; i <= n; i++) {
          const h = i === 0 ? step : step * (n - i) / n, along = i === 0 ? .35 : .6 + run * (i - .5) / (n - 1);
          d.box(w, g, mid + s * .68, h + .45, along, .035, .9, .035, iron, bi);
        }
        this.stats.stoops++;
      } else d.box(w, g, mid, .06, .2, 1.5, .12, .4, o.stone, bi);
    }
  }
}

function within(rings: Ring[], x: number, y: number) {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside;
  return inside;
}
const area = (r: Ring) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return Math.abs(a / 2); };
const shopTop = (ground: number) => Math.min(ground - .85, 3.2);
let breathAt = 0;
/** Lets the page draw between buildings so loading never freezes it. */
async function breathe() { const now = performance.now(); if (now - breathAt > 24) { await nextFrame(); breathAt = performance.now(); } }

/** Every shop sign in one mesh: a coloured board with the mapped business name. */
function signMesh(signs: Sign[]) {
  const COLS = 4, W = 512, H = 64, rows = Math.max(1, Math.ceil(signs.length / COLS));
  const canvas = document.createElement('canvas');
  canvas.width = COLS * W; canvas.height = rows * H;
  const ctx = canvas.getContext('2d')!;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  signs.forEach((s, i) => {
    const x = (i % COLS) * W, y = Math.floor(i / COLS) * H, high = s.letters ? s.letters * 1.7 : .52, wide = Math.max(1, s.wide);
    // The text keeps its shape: a wide board uses the whole cell, a narrow one the middle of it.
    const used = Math.min(W, Math.round(H * wide / high)), board = Math.min(wide, W / H * high);
    if (!s.letters) { ctx.fillStyle = s.color; ctx.fillRect(x, y, W, H); }
    ctx.fillStyle = s.letters ? s.color : '#f3e9d2';
    ctx.font = s.letters ? `800 ${H * .8}px ${s.serif ? 'Rockwell, Georgia, "Times New Roman", serif' : 'Arial, Helvetica, sans-serif'}` : `600 ${H * .56}px Georgia, "Times New Roman", serif`;
    // letters photographed on a wall are as wide as they are there
    const wider = s.fit ? Math.max(1, (used - 20) / ctx.measureText(s.name).width) : 1;
    ctx.setTransform(wider, 0, 0, 1, x + W / 2, y + H * .53);
    ctx.fillText(s.name, 0, 0, (used - 20) / wider);
    ctx.resetTransform();
    const { wall: w } = s, nx = w.dy, ny = -w.dx, out = .16;
    const u0 = (x + W / 2 - used / 2) / canvas.width, u1 = (x + W / 2 + used / 2) / canvas.width, trim = s.letters ? 6 : 0, v0 = 1 - (y + H - trim) / canvas.height, v1 = 1 - (y + trim) / canvas.height;
    const P = (k: number, v: number) => [w.ax + w.dx * (s.u + k * board / 2) + nx * out, s.g + s.z + v * high / 2, -(w.ay + w.dy * (s.u + k * board / 2) + ny * out)];
    for (const [k, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { pos.push(...P(k, v)); nor.push(nx, 0, -ny); uv.push(k < 0 ? u0 : u1, v < 0 ? v0 : v1); }
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: .12, roughness: .6, alphaTest: .4 }));
  m.name = 'shop-signs';
  return m;
}

// ------------------------------------------------------------------ wall shader
function facadeMaterial(selected: { value: number }, fine: boolean) {
  const mat = new THREE.MeshStandardMaterial({ roughness: .85, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uNight: ENV.uNight, uWet: ENV.uWet, uSnow: ENV.uSnow, uInterior: ENV.uInterior, uSkyCol: ENV.uSkyCol, uSelected: selected }, lampUniforms(), fine ? PHOTO : {});
    const world = 'mat3(viewMatrix[0].xyz, viewMatrix[1].xyz, viewMatrix[2].xyz)';
    const vary = 'varying vec2 vUvF; varying vec4 vA; varying vec4 vB; varying vec4 vW; varying vec3 vCol; varying vec3 vPos; varying vec3 vNor;';
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec2 aUv; attribute vec4 aA; attribute vec4 aB; attribute vec4 aW; attribute vec3 aCol;\n${vary}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUvF = aUv; vA = aA; vB = aB; vW = aW; vCol = aCol; vNor = normal; vPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uNight; uniform float uWet; uniform float uSnow; uniform float uInterior; uniform float uSelected; uniform vec3 uSkyCol;\n${vary}\n${GLSL_COMMON}${LAMP_GLSL}\n${fine ? '#define FINE_LOOK\n' + PHOTO_GLSL : ''}${WALLS_GLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nSurface sf = surface();\ndiffuseColor.rgb = sf.col;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = sf.rough;')
      .replace('#include <normal_fragment_maps>', !fine ? '#include <normal_fragment_maps>' : `#include <normal_fragment_maps>
if (abs(vNor.y) < .3) normal = normalize(${world} * normalize(vNor - normalize(cross(vec3(0., 1., 0.), vNor)) * gSlope.x - vec3(0., 1., 0.) * gSlope.y));`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = sf.metal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += sf.emis + sf.col * obLamp(vPos.xz, vUvF.y) * .8;\nif (abs(vB.x - uSelected) < .5) totalEmissiveRadiance += vec3(.30, .085, .03);');
  };
  mat.customProgramCacheKey = () => fine ? 'jc-facade-fine-v11-' + photoKey : 'jc-facade-v10';
  return mat;
}

const WALLS_GLSL = /* glsl */ `
// How far an arched window's head has come down x metres from its middle.
// rise is its height as a share of its width: .5 is half a circle, 0 the slight curve of an old brick arch.
float headDrop(float x, float w, float rise) { if (rise < .01) return .72 * x * x / max(w * w, .1); float h = rise * w, r = (w * w * .25 + h * h) / (2.0 * h); return r - sqrt(max(r * r - x * x, 0.0)); }
struct Surface { vec3 col; float rough; float metal; vec3 emis; };
bool has(float flags, float bit) { return mod(floor(flags / bit), 2.0) >= 1.0; }
// How visible a pattern of period p metres is when one pixel covers fw metres.
float vis(float fw, float p) { return clamp(1.5 - 3.0 * fw / p, 0.0, 1.0); }
// The same for fine lines, which shimmer unless they fade out sooner.
float fine(float fw, float p) { return clamp(2.0 - 6.5 * fw / p, 0.0, 1.0); }
// Soft-edged box: 1 inside [lo, hi], blurred over a pixel.
float span(float x, float lo, float hi, float fw) { float e = max(fw * .5, 1e-4); return smoothstep(lo - e, lo + e, x) * (1.0 - smoothstep(hi - e, hi + e, x)); }

// Looks through a window into a box-shaped room. p and size in metres, v = view ray (along, up, in).
vec3 room(vec2 p, vec2 size, vec3 v, float seed, float depth) {
  vec2 lo = -p - vec2(.5, .8), hi = size - p + vec2(.5, .4);
  float tx = v.x > 0.0 ? hi.x / max(v.x, 1e-4) : lo.x / min(v.x, -1e-4);
  float ty = v.y > 0.0 ? hi.y / max(v.y, 1e-4) : lo.y / min(v.y, -1e-4);
  float tz = depth / max(v.z, 1e-3), t = min(tx, min(ty, tz));
  vec3 paint = mix(vec3(.80, .75, .66), vec3(.62, .68, .70), obH21(vec2(seed, 3.1)));
  vec3 c = t == tz ? paint : t == ty ? (v.y < 0.0 ? vec3(.36, .26, .19) : vec3(.86, .84, .8)) : paint * .8;
  return c * (1.0 - .55 * clamp(v.z * t / depth, 0.0, 1.0));
}

vec3 masonry(float m, vec3 base, vec2 uv, vec2 fw, float seed, inout float rough) {
  vec3 c = base * (.95 + .08 * obNoise(uv * .9));
  rough = .88;
  if (m < .5) { // running-bond brick
    base = mix(vec3(dot(base, vec3(.3, .6, .1))), base, .86);
    float row = floor(uv.y / .077), x = uv.x / .205 + .5 * mod(row, 2.0), t = obH21(vec2(floor(x), row) + seed);
    float kr = fine(fw.y, .077), kh = fine(fw.x, .16);
    vec3 mortar = vec3(.40, .36, .32);
    float bed = 1.0 - smoothstep(.004, .009, abs(fract(uv.y / .077 + .5) - .5) * .077);
    float head = 1.0 - smoothstep(.004, .009, abs(fract(x + .5) - .5) * .205);
    vec3 face = base * mix(1.0, .74 + .5 * t, kh);
    rough = .92;
    c = mix(mix(base, mortar, .1), mix(face, mortar, max(bed, head * kh) * .75), kr);
  } else if (m < 2.5) { // brownstone and ashlar
    float h = m < 1.5 ? .42 : .55, row = floor(uv.y / h), x = uv.x / (h * 2.0) + .5 * mod(row, 2.0);
    float joint = max(1.0 - smoothstep(.006, .016, abs(fract(uv.y / h + .5) - .5) * h), 1.0 - smoothstep(.006, .016, abs(fract(x + .5) - .5) * h * 2.0));
    c = base * mix(1.0, (.93 + .13 * obH21(vec2(floor(x), row) + seed)) * (1.0 - (m < 1.5 ? .22 : .32) * joint), vis(max(fw.x, fw.y), h));
  } else if (m < 3.5) { rough = .95; c = base * (.94 + .1 * obFbm(uv * 2.2)); }
  else if (m < 4.5) { rough = .7; c = base * mix(.95, mix(.74, 1.0, smoothstep(0.0, .2, fract(uv.y / .13))), fine(fw.y, .13)); } // lapped siding
  return c;
}

// ---- finer walls and windows, at street level
vec2 gSlope = vec2(0.0);
#ifdef FINE_LOOK
const float gFine = 1.0;
/** Height of a brick wall's face in 0..1: joints are raked back, faces are a little rough. */
float brickHigh(vec2 uv) {
  float row = floor(uv.y / .0677), x = uv.x / .2134 + .5 * mod(row, 2.0);
  vec2 e = vec2(.5 - abs(fract(x) - .5), .5 - abs(fract(uv.y / .0677) - .5)) * vec2(.2134, .0677);
  float id = obH21(vec2(floor(x), row));
  return smoothstep(.002, .0085, min(e.x, e.y)) * (.8 + .2 * id) + .16 * obNoise(uv * 160.0) + .12 * obNoise(uv * 47.0);
}
float wallHigh(float m, vec2 uv) {
  float z = .3 * obNoise(uv * 30.0);
#ifndef PHOTO_WALLS
  if (m < .5) z = brickHigh(uv);
  else if (m < 2.5) { float h = m < 1.5 ? .42 : .55, row = floor(uv.y / h), x = uv.x / (h * 2.0) + .5 * mod(row, 2.0);
    vec2 e = vec2((.5 - abs(fract(x) - .5)) * h * 2.0, (.5 - abs(fract(uv.y / h) - .5)) * h);
    z = smoothstep(.002, .014, min(e.x, e.y)) * 1.4 + .3 * obNoise(uv * 38.0) + .15 * obNoise(uv * 120.0); }
  else if (m < 3.5) z = .5 * obNoise(uv * 24.0) + .35 * obNoise(uv * 71.0) + .9 * obNoise(uv * 2.1);
#endif
  if (m > 3.5 && m < 4.5) { float t = fract(uv.y / .115); z = 1.6 * (1.0 - t) * smoothstep(0.0, .07, t) + .1 * obNoise(uv * vec2(9.0, 90.0)); }
  return z;
}
vec3 masonryFine(float m, vec3 base, vec2 uv, vec2 fw, float seed, float eave, inout float rough) {
  float far = max(fw.x, fw.y), close = 1.0 - smoothstep(.006, .02, far);
  vec3 c = base; rough = .9;
  bool photo = false; vec2 slope = vec2(0.0);
#ifdef PHOTO_WALLS
  photo = m < 3.5;
  // The brick picture is 6 bricks by 20 courses, the stone one 5 courses. Every few courses slide sideways by
  // whole bricks, so the same odd brick does not come back in a grid.
  float layer = m < .5 ? 0.0 : m < 2.5 ? 1.0 : 2.0;
  vec2 st = uv / (m < .5 ? vec2(1.28, 1.354) : m < 2.5 ? vec2(2.75) : vec2(2.3)), gx = dFdx(st), gy = dFdy(st);
  float slide = obH21(vec2(floor(st.y * 5.0), seed * 9.0));
  st.x += m < .5 ? floor(slide * 6.0) / 6.0 : m < 2.5 ? slide : seed * 7.0;
  if (photo) {
    vec3 seen = textureGrad(uPhoto, vec3(st, layer), gx, gy).rgb;
    vec3 tone = photoTone(seen, m < .5 ? BRICK_FACE : m < 2.5 ? MEAN_STONE : MEAN_STUCCO, m < .5 ? .4 : .25);
    if (m > .5 && m < 2.5) tone = max(1.0 + (tone - 1.0) * 2.0, .3);
    c = base * tone;
    // mortar is the grey part of the brick picture; it keeps its own colour whatever the house is painted
    if (m < .5) c = mix(c, mix(vec3(.30, .26, .22), base, .25) * (.6 + .4 * dot(seen, vec3(4.0))/ 1.6), (1.0 - smoothstep(.38, .62, (seen.r - seen.b) / max(seen.r, .02))) * .85);
    // relief is finer than a pixel from about 25 m away
    if (far < .036) slope = photoSlope(textureGrad(uBump, vec3(st, layer), gx, gy).xyz) * (m < .5 ? 1.2 : m < 2.5 ? 3.0 : 1.6) * (1.0 - smoothstep(.02, .036, far));
  }
#else
  if (m < .5) {
    float row = floor(uv.y / .0677), x = uv.x / .2134 + .5 * mod(row, 2.0), t = obH21(vec2(floor(x), row) + seed), t2 = obH21(vec2(row, floor(x)) + seed + 3.0);
    float kr = clamp(2.2 - 5.0 * fw.y / .0677, 0.0, 1.0), kh = clamp(2.2 - 5.0 * fw.x / .2134, 0.0, 1.0);
    vec3 mortar = mix(vec3(.30, .26, .22), base, .25);
    float bed = 1.0 - smoothstep(.0035, .0035 + max(.003, fw.y), abs(fract(uv.y / .0677 + .5) - .5) * .0677);
    float head = 1.0 - smoothstep(.0035, .0035 + max(.003, fw.x), abs(fract(x + .5) - .5) * .2134);
    // burnt headers, paler bricks and a slow drift of tone from one batch to the next
    vec3 one = base * mix(1.0, .72 + .52 * t, kh);
    one = mix(one, base * vec3(.42, .40, .45), step(.955, t2) * kh);
    one = mix(one, base * vec3(1.18, 1.32, 1.35), step(t2, .06) * kh);
    one *= .92 + .16 * obNoise(uv * 90.0) * close;
    c = mix(mix(base, mortar, .16), mix(one, mortar, max(bed, head * kh) * .85), kr);
    // rows still read as faint courses when single bricks cannot
    c *= 1.0 + .10 * (obH21(vec2(row, seed * 7.0)) - .5) * (1.0 - smoothstep(.03, .09, fw.y));
    rough = .93;
  } else if (m < 2.5) {
    float h = m < 1.5 ? .42 : .55, row = floor(uv.y / h), x = uv.x / (h * 2.0) + .5 * mod(row, 2.0);
    float joint = max(1.0 - smoothstep(.004, .012, abs(fract(uv.y / h + .5) - .5) * h), 1.0 - smoothstep(.004, .012, abs(fract(x + .5) - .5) * h * 2.0));
    c = base * mix(1.0, (.88 + .22 * obH21(vec2(floor(x), row) + seed)) * (1.0 - .4 * joint), vis(far, h)) * (.9 + .2 * obNoise(uv * 14.0));
  } else if (m < 3.5) { c = base * (.93 + .1 * obFbm(uv * 2.2)) * (.97 + .06 * obNoise(uv * 60.0) * close); rough = .95; }
#endif
  if (m > 3.5 && m < 4.5) { float t = fract(uv.y / .115); c = base * mix(.93, mix(.52, 1.0, smoothstep(0.0, .13, t)) * (.97 + .05 * obH21(vec2(floor(uv.y / .115), seed))), fine(fw.y, .115)); rough = .62; }
  // weather: broad patches, and streaks running down from the cornice
  // Far walls keep only their average, so a street of them costs little.
  float worn = 1.0 - smoothstep(.07, .14, far);
  if (worn > 0.0) {
    float run = obNoise(vec2(uv.x * 2.3 + seed * 40.0, uv.y * .12)) * obNoise(vec2(uv.x * 7.0, uv.y * .3 + seed * 5.0));
    c *= mix(.95, (.86 + .26 * obFbm(uv * vec2(.42, .27) + seed * 21.0)) * (1.0 - (m < .5 ? .28 : .17) * smoothstep(.28, .6, run) * (.35 + .65 * smoothstep(eave - 5.0, eave - .6, uv.y))), worn);
  } else c *= .95;
  // Slope of the face, from how its height changes between neighbouring pixels. Working it out once and
  // not at three points keeps this shader quick to compile, which phones wait for.
  float s = clamp(1.4 - far / .012, 0.0, 1.0), h = photo || s <= 0.0 || m > 4.5 ? 0.0 : wallHigh(m, uv) * (m > 2.5 && m < 3.5 ? .0022 : .0042);
  vec2 ux = dFdx(uv), uy = dFdy(uv);
  float hx = dFdx(h), hy = dFdy(h), det = ux.x * uy.y - ux.y * uy.x;
  gSlope = clamp(vec2(hx * uy.y - hy * ux.y, hy * ux.x - hx * uy.x) / (abs(det) < 1e-12 ? 1e-12 : det) * s, -1.1, 1.1);
  if (photo) gSlope = slope;
  return c;
}
/** What the glass mirrors: the houses across the street, and the sky with its clouds above them. */
vec3 mirrored(vec3 R, vec3 N, vec3 T, vec2 uv, float seed) {
  float t = 23.0 / max(dot(R, N), .08), a = uv.x + dot(R, T) * t + seed * 50.0, high = uv.y + 1.0 + R.y * t;
  float id = floor(a / 6.6), h = 11.0 + 4.0 * obH21(vec2(id, 5.0)), soft = .35 + t * .006;
  vec3 dir = R / max(R.y, .06);
  vec3 sky = mix(uSkyCol * vec3(.95, 1.0, 1.06), uSkyCol * vec3(.42, .62, .95), smoothstep(.05, .7, R.y));
  float roofs = smoothstep(h - soft, h + soft, high);
  if (roofs > .01) sky = mix(sky, uSkyCol * 1.12, smoothstep(.42, .72, obFbm(dir.xz * .55 + 3.0)) * .75); // clouds
  vec3 house = mix(vec3(.30, .135, .095), vec3(.44, .40, .34), step(.55, obH21(vec2(id, 8.0)))) * uSkyCol * .8;
  vec2 pane = vec2(fract(a / 2.2), fract(high / 3.3));
  house *= 1.0 - .55 * smoothstep(.26, .32, pane.x) * smoothstep(.74, .68, pane.x) * smoothstep(.22, .28, pane.y) * smoothstep(.8, .74, pane.y);
  return mix(mix(uSkyCol * .24, house, smoothstep(-.4, .6, high)), sky, roofs);
}
#else
const float gFine = 0.0;
vec3 mirrored(vec3 R, vec3 N, vec3 T, vec2 uv, float seed) { return vec3(0.0); }
#endif

Surface surface() {
  Surface o; o.col = vec3(0.0); o.metal = 0.0; o.emis = vec3(0.0); o.rough = .88;
  vec2 uv = vUvF, fw = max(fwidth(uv), vec2(1e-4));
  vec3 base = vCol;
  float m = floor(vA.x + .5), up = smoothstep(.35, .8, vNor.y);
  float seed = obH21(vec2(floor(vB.x + .5) * 1.37, 4.2));

  if (m > 9.5) { // roofs and trim
    if (m < 10.5) base *= (.86 + .2 * obNoise(uv * .22 + seed * 9.0)) * (.95 + .08 * obNoise(uv * 2.6)) * (1.0 - .12 * vis(fw.x, 1.2) * step(fract(uv.x / 1.2), .03));
    else o.rough = .7;
    base *= 1.0 - .3 * uWet;
    o.rough = mix(o.rough, .3, uWet * up);
    o.col = mix(base, vec3(.92, .94, .97), uSnow * up * .95);
  } else {

  float fh = vA.y, g0 = vA.z, eave = vA.w, flags = floor(vB.y + .5), style = floor(vB.z + .5), bw = max(vB.w, .3);
  float ww = vW.x, sill = vW.y, wh = vW.z;
  bool shop = has(flags, 1.0), door = has(flags, 2.0), blank = has(flags, 4.0), cornice = has(flags, 8.0), basement = has(flags, 16.0), street = has(flags, 32.0), arch = has(flags, 64.0), lobby = has(flags, 128.0), pale = has(flags, 256.0), roundTop = has(flags, 512.0), segment = has(flags, 1024.0), low = has(flags, 65536.0), steel = has(flags, 131072.0), units = has(flags, 8192.0);
  float paint = mod(floor(flags / 2048.0), 4.0);
  float rough = .88;
#ifdef FINE_LOOK
  bool plinth = basement && uv.y < g0;
  vec3 wall = masonryFine(plinth ? 1.0 : m, plinth ? vec3(.23, .148, .112) : base, uv, fw, seed, eave, rough);
  if (m > 5.5 && !plinth) wall = base * (m < 6.5 ? .5 : 1.0);
#else
  vec3 wall = m > 5.5 ? base * (m < 6.5 ? .5 : 1.0) : masonry(m, base, uv, fw, seed, rough);
#endif
  if (m > 5.5) rough = .35;
  wall *= .92 + .12 * obNoise(uv * vec2(.3, .8) + seed * 13.0);
  if (m > 7.5) { float x = abs(fract(uv.x / 1.9 + .5) - .5) * 1.9; wall *= 1.0 - .5 * (1.0 - smoothstep(.014, .014 + fw.x, x)) * vis(fw.x, .15); rough = .5; } // joints between panels
  vec3 trim = m < 1.5 ? vec3(.21, .125, .09) : m > 4.5 ? vec3(.42, .41, .39) : vec3(.55, .50, .42);

  // raised basement and water table in the trim stone
  if (basement && uv.y < g0) {
#ifndef FINE_LOOK
    wall = masonry(1.0, vec3(.20, .118, .085), uv, fw, seed, rough);
#endif
    if (uv.y > g0 - .16) wall *= 1.25;
  }
  if (cornice && uv.y > eave - .86) wall = mix(wall, trim * 1.1, .55);
  if (!cornice && uv.y > eave - .28) wall *= .82; // coping
  vec3 col = wall;

  // cream panels join the windows of every other pair of floors
  if (pale && !blank && uv.y > g0) { float n = floor((uv.y - g0) / fh), y = uv.y - g0 - n * fh, x = uv.x - floor(uv.x / bw) * bw, a = (bw - ww) * .5; if (g0 + (n + 1.0) * fh < eave + .1) col = mix(col, vec3(.50, .43, .30), step(.5, mod(n, 2.0)) * span(x, a, a + ww, fw.x) * (1.0 - span(y, sill, sill + wh + .02, fw.y)) * step(y, sill + .02) * vis(fw.y, 1.2)); }

  // ---- openings
  float bay = floor(uv.x / bw), lx = uv.x - bay * bw, floorNo, ly, tall;
  if (uv.y < g0) { floorNo = 0.0; ly = uv.y; tall = g0; }
  else { floorNo = 1.0 + floor((uv.y - g0) / fh); ly = uv.y - g0 - (floorNo - 1.0) * fh; tall = fh; }
  float cell = obH21(vec2(bay + seed * 31.0, floorNo + seed * 17.0));
  bool ground = floorNo < .5;
  float x0 = (bw - ww) * .5, y0 = sill, w = ww, h = wh, inside = 0.0;
  bool glazed = !blank && style < 7.5 && uv.y > .05, shopGlass = false, paneled = false;
  float depth = 3.4;

  if (ground && glazed) {
    if (shop) { x0 = .1; w = bw - .2; y0 = .44; h = min(g0 - .85, 3.2) - .44; shopGlass = true; depth = 5.5; }
    else if (lobby) { x0 = .06; w = bw - .12; y0 = .12; h = g0 - .9; shopGlass = true; depth = 7.0; }
    else if (basement) { y0 = g0 * .38; h = g0 * .4; w = ww * .9; x0 = (bw - w) * .5; if (g0 < .9) glazed = false; }
    else if (style > 6.5) { y0 = 0.0; h = min(g0 * .72, 3.4); paneled = true; }
    else if (style > 5.5) { y0 = g0 * .2; h = g0 * .5; }
    else { float s = g0 / max(fh, .1); y0 = sill * min(s, 1.4); h = wh * min(s, 1.25); }
  } else if (!ground && g0 + floorNo * fh > eave + .1) glazed = false; // no room for a whole floor
  if (uv.y - ly + sill < vW.w + .15) glazed = false; // cut off by a lower roof

  // front door
  float doorBase = basement ? g0 : 0.0;
  bool doorBay = door && uv.y > doorBase - .01 && uv.y < doorBase + fh;
  if (door && basement && ground) glazed = false;
  if (doorBay) {
    glazed = false;
    float dw = min(1.25, bw * .62), dx = abs(lx - bw * .5), dy = uv.y - doorBase;
    float frame = step(dx, dw * .5 + .14) * step(dy, 2.5), leaf = step(dx, dw * .5) * step(dy, 2.36);
    vec3 paint = mix(mix(vec3(.045, .017, .012), vec3(.012, .035, .05), step(.35, seed)), vec3(.012, .04, .025), step(.7, seed));
    float panel = step(.08, abs(abs(dx) - dw * .25)) * step(.12, abs(dy - 1.15));
    col = mix(col, trim * 1.3, frame);
    col = mix(col, paint * mix(.6, 1.2, panel), leaf);
    if (leaf > .5 && dy > 1.98) { col = vec3(.03, .04, .05); o.rough = .15; o.emis += vec3(1.0, .74, .42) * .35 * uNight; }
    rough = mix(rough, .45, leaf);
    gSlope *= 1.0 - frame;
  }

  if (glazed && has(flags, 262144.0)) { // an open porch: the wall behind it, in shade that deepens towards its ceiling
    glazed = false;
    float in_ = span(lx, x0, x0 + w, fw.x) * span(ly, y0, y0 + h - headDrop(lx - bw * .5, w, .19), fw.y);
    col = mix(col, col * mix(.62, .34, clamp((ly - y0) / h, 0.0, 1.0)), in_);
  }
  if (glazed && w > .05 && h > .15) {
    float top = y0 + h;
    if (arch && !shopGlass && style < .5) { float r = (lx - bw * .5) / max(w, .1); top -= .55 * r * r; }
    float rise = low ? (roundTop ? .3 : .19) : roundTop ? .5 : 0.0;
    if (roundTop || segment || low) top -= headDrop(lx - bw * .5, w, rise);
    inside = span(lx, x0, x0 + w, fw.x) * span(ly, y0, top, fw.y);
    float near = min(vis(fw.x, bw), vis(fw.y, tall));
    float mean = w * h / (bw * tall);
    float cover = mix(mean, inside, near);
    vec2 p = vec2(lx - x0, ly - y0), size = vec2(w, h);
    vec3 V = normalize(vPos - cameraPosition), N = normalize(vNor), T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
    vec3 ray = vec3(dot(V, T), V.y, max(dot(V, -N), .02));
    // The glass sits back in the wall: shift it by the view and show the side of the opening it uncovers.
    float jamb = 0.0; vec3 jambCol = vec3(0.0);
    if (gFine > .5) {
      float set = (shopGlass ? .16 : .11) * clamp(near * 1.6, 0.0, 1.0);
      vec2 q = p + ray.xy / max(ray.z, .16) * set;
      float headQ = h; if (arch && !shopGlass && style < .5) { float r = (q.x - w * .5) / max(w, .1); headQ -= .55 * r * r; }
      if (roundTop || segment || low) headQ -= headDrop(q.x - w * .5, w, rise);
      vec2 past = max(max(-q, vec2(q.x - w, q.y - headQ)), vec2(0.0));
      jamb = max(smoothstep(0.0, .004 + fw.x, past.x), smoothstep(0.0, .004 + fw.y, past.y)) * near;
      jambCol = wall * (q.y > headQ ? .22 : q.y < 0.0 ? .85 : .5);
      top = y0 + headQ; p = clamp(q, vec2(0.0), size);
      gSlope *= 1.0 - inside;
    }

    // frames, mullions and glazing bars
    float t = shopGlass ? .05 : style > 2.5 && style < 4.5 ? .035 : .055;
    float edge = min(min(p.x, w - p.x), min(p.y, top - y0 - p.y));
    float bars = 1.0 - smoothstep(t, t + fw.x, edge);
    if (style < .5 && !shopGlass) bars = max(bars, 1.0 - smoothstep(.025, .025 + fw.y, abs(p.y - h * .5)));
    else if (style < 1.5 && !shopGlass) { // small panes, in one frame or in sashes side by side with posts between
      if (steel) { vec2 c2 = vec2(w / (w < 4.0 ? 2.0 : 4.0), h / (w < 4.0 ? 4.0 : 6.0)), g2 = abs(fract(p / c2 + .5) - .5) * c2; bars = max(bars, 1.0 - smoothstep(.05, .05 + max(fw.x, fw.y), min(g2.x, g2.y))); }
      else {
      float one = units ? w / floor(w / 1.15 + .5) : w; vec2 c4 = vec2(one / (units ? 3.0 : 4.0), h / 4.0), g = abs(fract(p / c4 + .5) - .5) * c4;
      bars = max(bars, 1.0 - smoothstep(.018, .018 + max(fw.x, fw.y), min(g.x, g.y)));
      if (units) bars = max(bars, 1.0 - smoothstep(.085, .085 + fw.x, abs(fract(p.x / one + .5) - .5) * one));
      }
    }
    else if (style < 2.5 || style > 4.5 || shopGlass) { float post = steel ? .1 : .022; bars = max(bars, 1.0 - smoothstep(post, post + fw.x, abs(p.x - w * .5))); }
    else if (style > 3.5) bars = max(bars, 1.0 - smoothstep(.03, .03 + fw.x, abs(p.x - w * (cell > .5 ? .34 : .66))));
    if (segment && !units && style > .5) bars = max(bars, max(1.0 - smoothstep(.13, .13 + fw.x, abs(p.x - w * .5)), 1.0 - smoothstep(.07, .07 + fw.y, abs(p.y - h * .68)))); // a thick post and a transom
    if (segment && style > .5 && paint > 2.5) bars = max(bars, 1.0 - smoothstep(1.1, 1.1 + fw.y, p.y)); // a wooden panel under the glass
    if (segment && style > .5 && paint > 1.5 && paint < 2.5) { // three painted doors under a transom
      float leaf = abs(fract(p.x / w * 3.0 + .5) - .5) * w / 3.0;
      bars = max(bars, max(1.0 - smoothstep(.16, .16 + fw.x, leaf), 1.0 - smoothstep(.55, .55 + fw.y, p.y)));
    }
    if (shopGlass) bars = max(bars, 1.0 - smoothstep(.03, .03 + fw.y, abs(p.y - h * .78)));
    bars *= clamp(near * 1.4, 0.0, 1.0);

    vec3 seen = uInterior > .5 && near > .05 ? room(p, size, ray, cell, depth) : vec3(.42, .39, .35);
    float cloth = 0.0;
    if (gFine > .5 && !shopGlass && style < 5.5 && !has(flags, 32768.0)) { // blinds, curtains or nothing, window by window
      float pick = obH21(vec2(cell * 91.0, seed * 13.0)), tone = obH21(vec2(cell, 23.0));
      vec3 fabric = mix(vec3(.80, .77, .70), tone > .8 ? vec3(.42, .47, .50) : vec3(.74, .66, .54), tone * .6);
      if (pick < .36) { cloth = step(h * (.35 + .55 * tone), p.y); fabric *= .93 + .07 * step(.25, fract(p.y / .05)); }
      else if (pick < .68) { float open = w * (.18 + .16 * tone), d = min(p.x, w - p.x); cloth = 1.0 - smoothstep(open - .02, open, d + .03 * sin(p.y * 2.3)); fabric *= .72 + .28 * sin(d * 85.0 + cell * 9.0); }
      else if (pick < .76) { cloth = .8; fabric *= .86 + .14 * sin(p.x * 60.0); }
      seen = mix(seen, fabric, cloth * near);
    } else if (!shopGlass && style < 5.5 && !has(flags, 32768.0)) { // blinds drawn to different heights
      float drop = cell < .3 ? .25 + cell * 2.0 : 0.0;
      seen = mix(seen, vec3(.74, .70, .62), step(h * (1.0 - drop), p.y));
    }
    float fres = .1 + .8 * pow(1.0 - clamp(abs(dot(V, N)), 0.0, 1.0), 3.0);
    vec3 R = reflect(V, N);
    vec3 sky = mix(uSkyCol * vec3(.30, .32, .34), uSkyCol * vec3(.62, .80, 1.05), smoothstep(-.1, .5, R.y));
    float day = 1.0 - uNight;
    bool wallOfGlass = style > 2.5 && style < 4.5;
    if (gFine < .5 || wallOfGlass) sky *= .85 + .3 * obNoise(vec2(uv.x * .35 + seed * 9.0, floorNo * 1.7));
    vec3 tint = wallOfGlass ? vCol * 1.15 : vec3(.62, .70, .74);
    vec3 glass = seen * (shopGlass ? .48 : .12) + sky * tint * (wallOfGlass && !shopGlass ? .95 + fres * .8 : fres * .55) * day;
    if (gFine > .5 && !wallOfGlass) {
      float see = .06 + .86 * pow(1.0 - clamp(abs(dot(V, N)), 0.0, 1.0), 4.0);
      // each pane of old glass leans its own way
      vec3 Q = normalize(R + T * (obH21(vec2(cell, 31.0 + step(h * .5, p.y))) - .5) * .05 + vec3(0.0, (obH21(vec2(cell, 37.0 + step(h * .5, p.y))) - .5) * .05, 0.0));
      glass = seen * mix(shopGlass ? .30 : .10, .34, cloth) * (.35 + .65 * day) + mirrored(Q, N, T, uv, seed) * (.16 + see) * day;
    }
    float lit = step(obH21(vec2(cell, 11.0)), (shopGlass ? .85 : .4) * uNight);
    vec3 glow = seen * lit * vec3(1.0, .78, .5) * (shopGlass ? 1.1 : .8);
    if (paneled) { glass = trim * (.7 + .5 * step(.12, fract(p.y / .5))); glow = vec3(0.0); }
    vec3 frameCol = wallOfGlass ? vec3(.24, .27, .29) : pale && !shopGlass ? vec3(.52, .47, .36) : style < .5 && !shopGlass ? mix(vec3(.72, .70, .64), vec3(.05, .055, .06), step(.55, seed)) : vec3(.07, .075, .08);
    if (paint > .5) frameCol = paint < 1.5 ? vec3(.018, .045, .036) : paint < 2.5 ? vec3(.34, .055, .024) : vec3(.075, .036, .026);
    // some residential bays are solid panels
    if (style > 3.5 && style < 4.5 && !ground && obH21(vec2(bay, seed * 40.0)) < .22) { glass = mix(vCol, vec3(.5), .6) * .9; glow = vec3(0.0); }
    col = mix(col, mix(mix(glass, frameCol, bars), jambCol, jamb), cover);
    o.emis += glow * cover * (1.0 - bars) * (1.0 - jamb);
    rough = mix(rough, paneled ? .6 : .12, cover * (1.0 - bars));
    o.metal = (wallOfGlass ? .35 : .15) * cover * (1.0 - bars) * (paneled ? 0.0 : 1.0);
  }
  // floor bands on glass towers
  if (style > 2.5 && style < 4.5 && !ground && !blank) { float band = 1.0 - span(ly, style < 3.5 ? .1 : .26, fh, fw.y); col = mix(col, style < 3.5 ? vCol * .55 : vec3(.40, .41, .42), band * vis(fw.y, fh));
    // small vents, one in every fourth pane
    if (has(flags, 16384.0)) col = mix(col, vec3(.03, .035, .045), step(mod(bay, 4.0), .5) * span(lx, .22, bw - .22, fw.x) * span(ly, .55, 1.0, fw.y) * vis(fw.x, bw)); }

  if (gFine > .5) col *= .72 + .28 * smoothstep(.1, .8, uv.y); else col *= .55 + .45 * smoothstep(0.0, .7, uv.y);
  col *= 1.0 - .2 * uWet; // grime where the wall meets the ground
  o.col = col;
  // Daylight thrown back by the street and the houses opposite, which one sun and one sky leave out.
  if (gFine > .5) o.emis += col * uSkyCol * (1.0 - uNight) * (.10 + .07 * exp(-uv.y * .22)) * vec3(1.06, 1.0, .93);
  o.rough = clamp(min(o.rough, rough), .05, 1.0);
  }
  return o;
}
`;
