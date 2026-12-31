// Spatial index over building footprints, shared by walk, bike, drive and
// jet pack modes (collision) and by the facade builder (party walls).
import type { Building } from './data';
import { pairs } from './data';

const CELL = 40;
const key = (gx: number, gy: number) => gx * 100003 + gy;

export class Footprints {
  rings: [number, number][][] = [];
  private grid = new Map<number, number[]>();
  /** optional roof-height sampler, set by BuildingLayer once roofs exist */
  roofAt: ((bi: number, x: number, y: number) => number) | null = null;

  /** Rooms you can walk into, by building, and things that stand in the way outside. */
  rooms = new Map<number, { free: (x: number, y: number) => boolean }>();
  clutter: ((x: number, y: number) => boolean)[] = [];

  /** Raised ground, such as a courtyard above the street: solid from the side, with a top to land on. */
  raised: ((x: number, y: number) => number)[] = [];
  private raisedAt(x: number, y: number) { let z = -Infinity; for (const f of this.raised) z = Math.max(z, f(x, y)); return z; }

  constructor(public buildings: Building[]) {
    buildings.forEach((b, i) => {
      const r = pairs(b.rings[0]);
      this.rings[i] = r;
      if (b.open) return; // people walk under a canopy
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (const [x, y] of r) { minx = Math.min(minx, x); miny = Math.min(miny, y); maxx = Math.max(maxx, x); maxy = Math.max(maxy, y); }
      for (let gx = Math.floor(minx / CELL); gx <= Math.floor(maxx / CELL); gx++)
        for (let gy = Math.floor(miny / CELL); gy <= Math.floor(maxy / CELL); gy++) {
          const k = key(gx, gy);
          if (!this.grid.has(k)) this.grid.set(k, []);
          this.grid.get(k)!.push(i);
        }
    });
  }

  /** Broad-phase candidates only. Callers check the exact distance to each wall. */
  nearby(x: number, y: number, radius: number) {
    const indices = new Set<number>();
    for (let gx = Math.floor((x - radius) / CELL); gx <= Math.floor((x + radius) / CELL); gx++)
      for (let gy = Math.floor((y - radius) / CELL); gy <= Math.floor((y + radius) / CELL); gy++)
        for (const i of this.grid.get(key(gx, gy)) ?? []) indices.add(i);
    return indices;
  }

  /** Index of the building whose outer ring contains (x, y), or -1. */
  at(x: number, y: number, skip = -1): number {
    for (const i of this.grid.get(key(Math.floor(x / CELL), Math.floor(y / CELL))) || []) {
      if (i === skip) continue;
      const r = this.rings[i];
      let inside = false;
      for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
        const [xi, yi] = r[a], [xj, yj] = r[b];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) return i;
    }
    return -1;
  }

  inside(x: number, y: number) {
    return this.at(x, y) >= 0 || this.raisedAt(x, y) > -Infinity;
  }

  /** Is (x, y) inside a wall for someone at street level? Courtyards and ground-level tiers are open, and so are some rooms on foot. */
  wall(x: number, y: number, onFoot = false, clutter = true) {
    if (clutter && this.clutter.some((c) => c(x, y))) return true;
    const i = this.at(x, y);
    if (onFoot && i >= 0 && this.rooms.get(i)?.free(x, y)) return false;
    if (i < 0) return this.raisedAt(x, y) > -Infinity;
    return !this.roofAt || this.roofAt(i, x, y) > this.buildings[i].gnd + 1;
  }

  overlaps(x: number, y: number, hx: number, hy: number, halfLength: number, halfWidth: number) {
    if (this.inside(x, y)) return true;
    for (const i of this.nearby(x, y, Math.hypot(halfLength, halfWidth)))
      if (cutsBox(this.rings[i], x, y, hx, hy, halfLength, halfWidth)) return true;
    return false;
  }

  /** Top of the building at (x, y) in metres above sea level (roof surface if known), or -Infinity. */
  topAt(x: number, y: number): number {
    const i = this.at(x, y);
    if (i < 0) return this.raisedAt(x, y);
    const b = this.buildings[i];
    return this.roofAt ? this.roofAt(i, x, y) : b.gnd + b.h;
  }

  /** Is (x, y, elevation z) inside a building volume? */
  solid(x: number, y: number, z: number) {
    const i = this.at(x, y);
    if (i < 0) return z < this.raisedAt(x, y) - 0.05;
    const b = this.buildings[i];
    const top = this.roofAt ? this.roofAt(i, x, y) : b.gnd + b.h;
    return z < top - 0.05 && z > b.base - 3;
  }

  /** Move from (x,y) by (dx,dy), sliding along walls at any angle. `blocked` decides solidity. */
  slide(x: number, y: number, dx: number, dy: number, blocked: (x: number, y: number) => boolean): [number, number, boolean] {
    if (!blocked(x + dx, y + dy)) return [x + dx, y + dy, false];
    if (!dx && !dy) return [x, y, true];
    // turn the step away from the wall until it is clear, keeping only the part along the wall
    for (const deg of [10, 20, 30, 45, 60, 75, 88]) for (const side of [-1, 1]) {
      const a = (side * deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      const nx = x + (dx * c - dy * s) * c, ny = y + (dx * s + dy * c) * c;
      if (!blocked(nx, ny)) return [nx, ny, true];
    }
    return [x, y, true];
  }
}

// Test a ring against an oriented rectangle. Also catches a wall crossing the
// rectangle with both endpoints outside. Callers separately test containment.
export function cutsBox(ring: [number, number][], x: number, y: number,
  hx: number, hy: number, length: number, width: number) {
  let a = ring.at(-1)!;
  let u = (a[0] - x) * hx + (a[1] - y) * hy, v = (a[1] - y) * hx - (a[0] - x) * hy;
  for (a of ring) {
    const p = (a[0] - x) * hx + (a[1] - y) * hy, q = (a[1] - y) * hx - (a[0] - x) * hy;
    // Separating axes of the rectangle and the wall segment.
    if (Math.min(u,p) <= length && Math.max(u,p) >= -length &&
        Math.min(v,q) <= width && Math.max(v,q) >= -width &&
        Math.abs(u*q - v*p) <= length*Math.abs(q-v) + width*Math.abs(p-u)) return true;
    u = p; v = q;
  }
  return false;
}
