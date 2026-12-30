// Where a person can stand: not in the water, not past the edge of the modelled area.
import type { Fence, LandcoverFeature } from './data';
import type { RoadNet } from './roadnet';

interface Area { rings: number[][]; x0: number; y0: number; x1: number; y1: number }

function inRing(r: number[], x: number, y: number) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
    if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
  return inside;
}
const box = (rings: number[][]): Area => {
  const a = { rings, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, r = rings[0];
  for (let i = 0; i < r.length; i += 2) {
    a.x0 = Math.min(a.x0, r[i]); a.x1 = Math.max(a.x1, r[i]);
    a.y0 = Math.min(a.y0, r[i + 1]); a.y1 = Math.max(a.y1, r[i + 1]);
  }
  return a;
};
const within = (a: Area, x: number, y: number) =>
  x >= a.x0 && x <= a.x1 && y >= a.y0 && y <= a.y1 && inRing(a.rings[0], x, y) && !a.rings.slice(1).some((h) => inRing(h, x, y));

/** Rings are outer first, then holes. */
export const inPolygon = (rings: number[][], x: number, y: number) => inRing(rings[0], x, y) && !rings.slice(1).some((h) => inRing(h, x, y));

export class Land {
  private water: Area[];
  private piers: Area[];
  private edge: Area;
  private fences: { height: number; line: Area }[];

  constructor(landcover: LandcoverFeature[], boundary: number[][], private net: RoadNet, fences: Fence[] = []) {
    this.fences = fences.flatMap((f) => f.pieces.map((c) => ({ height: f.height, line: box([c]) })));
    this.water = landcover.filter((l) => l.kind === 'water').map((l) => box(l.rings));
    this.piers = landcover.filter((l) => l.kind === 'pier').map((l) => box(l.rings));
    this.edge = box(boundary);
  }

  /** Open water. Mapped piers, and mapped paths and bridges that cross water, can be walked on. */
  wet(x: number, y: number) {
    if (!this.water.some((a) => within(a, x, y)) || this.piers.some((a) => within(a, x, y))) return false;
    const path = this.net.nearest(x, y, 12, () => true);
    return !path || path.dist > path.seg.halfW + 0.6;
  }

  /** Height of the fence at a point, or 0 where there is none. */
  fenced(x: number, y: number, near = 0.35) {
    for (const { height, line: { rings: [c], x0, y0, x1, y1 } } of this.fences) {
      if (x < x0 - near || x > x1 + near || y < y0 - near || y > y1 + near) continue;
      for (let i = 0; i + 3 < c.length; i += 2) {
        const dx = c[i + 2] - c[i], dy = c[i + 3] - c[i + 1], t = Math.max(0, Math.min(1, ((x - c[i]) * dx + (y - c[i + 1]) * dy) / (dx * dx + dy * dy || 1e-9)));
        if (Math.hypot(x - c[i] - dx * t, y - c[i + 1] - dy * t) < near) return height;
      }
    }
    return 0;
  }

  /** Past the edge of the modelled area, where only terrain and water are drawn. */
  outside(x: number, y: number) {
    const e = this.edge, m = 2;
    return x < e.x0 + m || x > e.x1 - m || y < e.y0 + m || y > e.y1 - m;
  }
}
