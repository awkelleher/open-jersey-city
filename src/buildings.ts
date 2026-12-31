import { slopeAt } from './roofs';
import * as THREE from 'three';
import type { Building, Venue } from './data';
import { nextFrame, pairs } from './data';
import type { Footprints } from './footprints';
import { FacadeLayer, type Block } from './facades';

export type ColourMode = 'real' | 'plain' | 'use' | 'provenance' | 'age' | 'height';

const PLAIN = '#e9e3d7';
export const USE_COLOURS: Record<string, { label: string; color: string }> = {
  residential: { label: '1–4 family homes', color: '#f0dfb8' },
  multifamily: { label: 'Apartments & condos', color: '#e0b48a' },
  commercial: { label: 'Commercial', color: '#c9846f' },
  industrial: { label: 'Industrial', color: '#a79ab3' },
  civic: { label: 'School, public, worship, charity', color: '#8fabc2' },
  transport: { label: 'Transport', color: '#7f9a8c' },
  other: { label: 'Not recorded, or exempt with no stated use', color: '#dcd8cf' },
};
export const PROV_COLOURS: Record<string, { label: string; color: string }> = {
  measured: { label: 'Measured height (lidar)', color: '#7f9fc2' },
  estimated: { label: 'Estimated height (storeys or default)', color: '#e7b85c' },
  verified: { label: 'Community-verified', color: '#3f9a63' },
};
export const AGE_RAMP = { from: 1840, to: 2025, stops: ['#6b3d2a', '#a8653f', '#d9a86a', '#efe2b8', '#bcd3d6', '#6f97b0'] };
export const HEIGHT_RAMP = { from: 0, to: 270, stops: ['#f3ecdc', '#e8cf9f', '#d89a68', '#b75f45', '#7a3434'] };

export function useCategory(b: Building): keyof typeof USE_COLOURS {
  return b.use && b.use in USE_COLOURS ? b.use : 'other';
}

function ramp(stops: string[], t: number, out: THREE.Color) {
  const f = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(f));
  return out.set(stops[i]).lerp(new THREE.Color(stops[i + 1]), f - i);
}

export function buildingColour(b: Building, mode: ColourMode, out: THREE.Color): THREE.Color {
  if (mode === 'real' || mode === 'plain') return out.set(PLAIN);
  if (mode === 'use') return out.set(USE_COLOURS[useCategory(b)].color);
  if (mode === 'provenance') return out.set(PROV_COLOURS[b.verified ? 'verified' : b.hProv].color);
  if (mode === 'age') return b.yearBuilt ? ramp(AGE_RAMP.stops, (b.yearBuilt - AGE_RAMP.from) / (AGE_RAMP.to - AGE_RAMP.from), out) : out.set('#d9d6cf');
  // Most of the area is low and a few towers are very tall: a square root keeps both ends readable.
  return ramp(HEIGHT_RAMP.stops, Math.sqrt(b.h / HEIGHT_RAMP.to), out);
}

type Ring = [number, number][];

const signedArea = (r: Ring) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a / 2; };
function inRing(r: Ring, x: number, y: number) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The footprint alone, or the measured steps stacked on it. */
function blocksOf(b: Building): Block[] {
  // Outer rings run counter-clockwise and holes clockwise, so walls face out.
  const wind = (rings: number[][]) => rings.map((flat, k) => { const r = pairs(flat); return signedArea(r) < 0 === (k === 0) ? r.reverse() : r; });
  const foot = b.base - 2; // sink the lowest walls so sloping ground never shows a gap
  if (b.drawn) return []; // its roof is in src/promenade.ts
  if (b.open) return [{ rings: wind(b.rings), bottom: b.gnd + b.h - (b.footprintM2 < 20 ? .12 : .35), top: b.gnd + b.h }];
  if (!b.tiers) return [{ rings: wind(b.rings), bottom: foot, top: b.gnd + b.h }];
  return b.tiers.filter((t) => t.h > t.z0).map((t) => ({ rings: wind(t.rings ?? b.rings), bottom: t.z0 ? b.gnd + t.z0 : foot, top: b.gnd + t.h, plain: !!t.by, wall: t.material, colour: t.colour }));
}

interface Chunk { mesh: THREE.Mesh; edges: THREE.LineSegments; faceToBuilding: Uint32Array; colors: THREE.BufferAttribute; tone: number[] }

/** Buildings as extruded blocks merged into 600 m chunks, with facades for the realistic look. */
export class BuildingLayer {
  group = new THREE.Group();
  chunks: Chunk[] = [];
  material = new THREE.MeshLambertMaterial({ vertexColors: true });
  mode: ColourMode = 'plain';
  selected = -1;
  facades!: FacadeLayer;
  private xray = false;
  private edgeMaterial = new THREE.LineBasicMaterial({ color: '#4a4238', transparent: true, opacity: 0.32 });
  private blocks: Block[][];
  private spans: { chunk: number; start: number; count: number }[] = [];
  private outline: THREE.LineSegments | null = null;
  private highlight = new THREE.Color('#c4502f');
  private tmp = new THREE.Color();

  private constructor(public buildings: Building[]) {
    this.blocks = buildings.map(blocksOf);
    this.group.name = 'buildings';
  }

  static async create(buildings: Building[], footprints: Footprints, venues: Venue[] = [], chunkSize = 600) {
    const layer = new BuildingLayer(buildings);
    const byChunk = new Map<string, number[]>();
    buildings.forEach((b, i) => {
      const k = `${Math.floor(b.c[0] / chunkSize)},${Math.floor(b.c[1] / chunkSize)}`;
      if (!byChunk.has(k)) byChunk.set(k, []);
      byChunk.get(k)!.push(i);
    });
    for (const ids of byChunk.values()) {
      layer.buildChunk(ids);
      await nextFrame();
    }
    footprints.roofAt = (bi, x, y) => layer.roofAt(bi, x, y);
    layer.facades = await FacadeLayer.create(buildings, layer.blocks, footprints, [...byChunk.values()], venues);
    layer.group.add(layer.facades.group);
    layer.show();
    return layer;
  }

  private buildChunk(ids: number[]) {
    const pos: number[] = [], nor: number[] = [], tone: number[] = [], owner: number[] = [], line: number[] = [];
    for (const bi of ids) {
      const start = tone.length;
      const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number, t: number) => { pos.push(x, z, -y); nor.push(nx, nz, -ny); tone.push(t); };
      for (const { rings, bottom, top } of this.blocks[bi]) {
        for (const r of rings) for (let i = 0; i < r.length; i++) {
          const [ax, ay] = r[i], [bx, by] = r[(i + 1) % r.length];
          const len = Math.hypot(bx - ax, by - ay);
          if (len < 1e-3) continue;
          const nx = (by - ay) / len, ny = -(bx - ax) / len;
          for (const [x, y, z] of [[ax, ay, bottom], [bx, by, bottom], [bx, by, top], [ax, ay, bottom], [bx, by, top], [ax, ay, top]]) vert(x, y, z, nx, ny, 0, 0.9);
          owner.push(bi, bi);
          line.push(ax, top, -ay, bx, top, -by);
          const [cx, cy] = r[(i + 2) % r.length], l2 = Math.hypot(cx - bx, cy - by) || 1;
          // a vertical line only where the wall really turns
          if (Math.abs(((bx - ax) * (cy - by) - (by - ay) * (cx - bx)) / (len * l2)) > 0.35) line.push(bx, bottom, -by, bx, top, -by);
        }
        const [outer, ...holes] = rings.map((r) => r.map(([x, y]) => new THREE.Vector2(x, y)));
        const pts = [outer, ...holes].flat();
        for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(outer, holes)) {
          const P = pts[a], Q = pts[b], R = pts[c];
          const up = (Q.x - P.x) * (R.y - P.y) - (Q.y - P.y) * (R.x - P.x) > 0;
          for (const p of up ? [P, Q, R] : [P, R, Q]) vert(p.x, p.y, top, 0, 0, 1, 1.04);
          owner.push(bi);
        }
      }
      this.spans[bi] = { chunk: this.chunks.length, start, count: tone.length - start };
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const colors = new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3);
    g.setAttribute('color', colors);
    const mesh = new THREE.Mesh(g, this.material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = { layer: 'buildings', chunk: this.chunks.length };
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
    const edges = new THREE.LineSegments(eg, this.edgeMaterial);
    this.group.add(mesh, edges);
    this.chunks.push({ mesh, edges, faceToBuilding: Uint32Array.from(owner), colors, tone });
  }

  /** Top of the roof at a point inside building bi, in metres above sea level. */
  roofAt(bi: number, x: number, y: number) {
    let z = -Infinity;
    for (const { rings, top } of this.blocks[bi]) if (top > z && inRing(rings[0], x, y) && !rings.slice(1).some((r) => inRing(r, x, y))) z = top;
    z = Math.max(z, this.buildings[bi].gnd + slopeAt(this.buildings[bi].facade?.roofs, x, y));
    // open ground inside the outline
    return z > -Infinity ? z : this.buildings[bi].gnd;
  }

  /** The ground, streets and trees use their realistic finishes with this look. */
  get realistic() { return this.mode === 'real' && !this.xray; }
  /** Blocks stay in the scene for picking even while the facades are shown. */
  private show() {
    const real = this.realistic;
    this.facades.group.visible = real;
    for (const c of this.chunks) c.mesh.visible = c.edges.visible = !real;
  }
  updateLod(cam: THREE.Vector3) { if (this.realistic) this.facades.updateLod(cam); }

  private paint(bi: number) {
    const { chunk, start, count } = this.spans[bi], ch = this.chunks[chunk];
    const c = bi === this.selected ? this.highlight : buildingColour(this.buildings[bi], this.mode, this.tmp);
    const arr = ch.colors.array;
    for (let v = start; v < start + count; v++) { const t = ch.tone[v]; arr[v * 3] = c.r * t; arr[v * 3 + 1] = c.g * t; arr[v * 3 + 2] = c.b * t; }
    ch.colors.needsUpdate = true;
  }

  recolour(mode: ColourMode = this.mode) {
    this.mode = mode;
    this.buildings.forEach((_, i) => this.paint(i));
    this.show();
  }

  select(bi: number) {
    const prev = this.selected;
    this.selected = bi;
    this.facades.select(bi);
    for (const i of [prev, bi]) if (i >= 0) this.paint(i);
    if (this.outline) { this.group.remove(this.outline); this.outline.geometry.dispose(); this.outline = null; }
    if (bi < 0) return;
    const pts: number[] = [];
    for (const { rings, bottom, top } of this.blocks[bi]) for (const r of rings) r.forEach(([ax, ay], i) => {
      const [bx, by] = r[(i + 1) % r.length];
      pts.push(ax, top + 0.05, -ay, bx, top + 0.05, -by, ax, bottom, -ay, ax, top + 0.05, -ay);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.outline = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#7a2a16' }));
    this.outline.renderOrder = 3;
    this.group.add(this.outline);
  }

  setXray(on: boolean) {
    this.xray = on;
    this.show();
    this.material.transparent = on;
    this.material.opacity = on ? 0.28 : 1;
    this.material.depthWrite = !on;
    this.material.needsUpdate = true;
    for (const ch of this.chunks) ch.mesh.castShadow = !on;
  }

  /** Map a raycast hit to a building index. */
  hitToBuilding(hit: THREE.Intersection): number {
    const ch = this.chunks[hit.object.userData.chunk];
    return ch && hit.faceIndex != null ? ch.faceToBuilding[hit.faceIndex] : -1;
  }
}
