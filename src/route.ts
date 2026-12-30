// The way on foot from one place to another, over the mapped sidewalks, paths and streets.
//
// The baked streets are simplified, so a straight street has no point where another one meets it. Corners
// are found again here by crossing the lines. OpenStreetMap also leaves gaps: a promenade may stop a few metres short of the pavement. Those gaps are
// crossed in a straight line where no wall or water is in the way, and avoided where there is another way.
import type { RoadNet, Seg } from './roadnet';

const EFFORT: Record<string, number> = { sidewalk: 1, crossing: 1.05, path: 1, pedestrian: 1, cycleway: 1.2, steps: 1.3, road: 1.6 };
const GAP = 20;

export class Footways {
  private points: [number, number][] = [];
  private links: { to: number; cost: number; /** index of the road it runs along; none across a gap */ road?: number }[][] = [];
  /** the corners along each segment, by distance from its start */
  private cuts = new Map<Seg, [number, number][]>();
  private group: Int32Array;
  private main = 0;

  /** `open` says whether a person could stand at a point. `only` keeps to some kinds of way, and then only small gaps are crossed. */
  constructor(private net: RoadNet, private open: (x: number, y: number) => boolean, private only?: Set<string>) {
    const reach = only ? 3 : GAP;
    const P = this.points;
    this.corners();
    let group = this.groups();
    // near pairs from different groups, found on a grid
    const grid = new Map<string, number[]>(), cell = (v: number) => Math.floor(v / GAP);
    P.forEach(([x, y], i) => { if (this.links[i].length) { const k = `${cell(x)},${cell(y)}`; grid.set(k, [...grid.get(k) ?? [], i]); } });
    P.forEach(([x, y], i) => {
      if (!this.links[i].length) return;
      const near: [number, number][] = [];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of grid.get(`${cell(x) + a},${cell(y) + b}`) ?? []) {
        const d = Math.hypot(P[j][0] - x, P[j][1] - y);
        if (group[j] !== group[i] && d < reach) near.push([d, j]);
      }
      const joined = new Set<number>();
      for (const [d, j] of near.sort((a, b) => a[0] - b[0])) {
        if (joined.has(group[j]) || !this.clear(x, y, P[j][0], P[j][1])) continue;
        joined.add(group[j]);
        this.join(i, j, d * 2);
      }
    });
    group = this.groups();
    const size = new Map<number, number>();
    for (const g of group) size.set(g, (size.get(g) ?? 0) + 1);
    this.main = [...size].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
    this.group = group;
  }
  /** Some mapped paths run under a building that is solid here. They are used only when there is no other way. */
  private free(s: Seg, from: number, to: number) {
    for (let d = from + .5; d < to; d += 1) if (!this.open(s.ax + s.hx * d, s.ay + s.hy * d)) return false;
    return true;
  }
  private corners() {
    const at = new Map<string, number[]>(), known = (x: number, y: number) => {
      const cx = Math.round(x), cy = Math.round(y);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of at.get(`${cx + a},${cy + b}`) ?? []) if (Math.hypot(this.points[i][0] - x, this.points[i][1] - y) < 0.45) return i;
      const i = this.points.push([x, y]) - 1, k = `${cx},${cy}`;
      this.links.push([]);
      at.set(k, [...at.get(k) ?? [], i]);
      return i;
    };
    const segs = this.net.segs.filter((s) => this.usable(s)), level = (s: Seg) => { const r = this.net.roads[s.ri]; return r.layer ?? (r.bridge ? 1 : 0); };
    for (const s of segs) this.cuts.set(s, [[0, known(s.ax, s.ay)], [s.len, known(s.bx, s.by)]]);
    const cut = (s: Seg, d: number) => { if (d > 0 && d < s.len) this.cuts.get(s)!.push([d, known(s.ax + s.hx * d, s.ay + s.hy * d)]); };
    const cells = new Map<string, Seg[]>(), C = 40;
    for (const s of segs) for (let gx = Math.floor((Math.min(s.ax, s.bx) - 1) / C); gx <= Math.floor((Math.max(s.ax, s.bx) + 1) / C); gx++) for (let gy = Math.floor((Math.min(s.ay, s.by) - 1) / C); gy <= Math.floor((Math.max(s.ay, s.by) + 1) / C); gy++) {
      const k = `${gx},${gy}`, there = cells.get(k) ?? [];
      for (const o of there) {
        if (level(o) !== level(s)) continue;
        // an end that touches the other line, or two lines that cross
        for (const [p, q] of [[s, o], [o, s]]) for (const [x, y] of [[p.ax, p.ay], [p.bx, p.by]]) {
          const along = (x - q.ax) * q.hx + (y - q.ay) * q.hy, off = (x - q.ax) * q.hy - (y - q.ay) * q.hx;
          if (Math.abs(off) < 0.4) cut(q, along);
        }
        const det = s.hx * o.hy - s.hy * o.hx;
        if (Math.abs(det) < 0.05) continue;
        const dx = o.ax - s.ax, dy = o.ay - s.ay, d = (dx * o.hy - dy * o.hx) / det, e = (dx * s.hy - dy * s.hx) / det;
        if (d > 0 && d < s.len && e > 0 && e < o.len) { cut(s, d); cut(o, e); }
      }
      there.push(s);
      cells.set(k, there);
    }
    for (const [s, list] of this.cuts) {
      list.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < list.length; i++) if (list[i][1] !== list[i - 1][1]) this.join(list[i - 1][1], list[i][1], (list[i][0] - list[i - 1][0]) * this.effort(s) * (this.only || this.free(s, list[i - 1][0], list[i][0]) ? 1 : 12), s.ri);
    }
  }
  private effort(s: Seg) { return EFFORT[this.net.roads[s.ri].kind] ?? 1.5; }
  private usable(s: Seg) { const r = this.net.roads[s.ri]; return !r.tunnel && !/motorway|trunk/.test(r.hw) && (!this.only || this.only.has(r.kind)); }
  private join(a: number, b: number, cost: number, road?: number) { this.links[a].push({ to: b, cost, road }); this.links[b].push({ to: a, cost, road }); }
  /** Every corner and what it leads to, for people who are just out walking. Parts shorter than `least` metres are left out. */
  network(least: number) {
    const P = this.points, len = (a: number, b: number) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]), total = new Map<number, number>();
    this.links.forEach((l, a) => l.forEach((q) => total.set(this.group[a], (total.get(this.group[a]) ?? 0) + len(a, q.to) / 2)));
    return { points: P, links: this.links.map((l, a) => ((total.get(this.group[a]) ?? 0) < least ? [] : l.filter((q, i) => q.to !== a && l.findIndex((o) => o.to === q.to) === i).map((q) => ({ to: q.to, road: q.road, len: len(a, q.to) })))) };
  }
  private clear(ax: number, ay: number, bx: number, by: number) {
    const d = Math.hypot(bx - ax, by - ay);
    for (let q = 0.5; q < d; q++) if (!this.open(ax + ((bx - ax) * q) / d, ay + ((by - ay) * q) / d)) return false;
    return true;
  }
  private groups() {
    const g = new Int32Array(this.links.length).fill(-1);
    for (let s = 0, k = 0; s < g.length; s++) if (g[s] < 0) {
      const todo = [s];
      g[s] = k;
      while (todo.length) for (const { to } of this.links[todo.pop()!]) if (g[to] < 0) { g[to] = k; todo.push(to); }
      k++;
    }
    return g;
  }

  /** Points along the way, flat [x, y, …], from where you stand to the goal. A straight line when the map has no way. */
  find(x: number, y: number, gx: number, gy: number): number[] {
    const straight = [x, y, gx, gy];
    if (Math.hypot(gx - x, gy - y) < 25 && this.clear(x, y, gx, gy)) return straight;
    const on = (s: Seg) => this.usable(s) && this.group[this.cuts.get(s)![0][1]] === this.main;
    const from = this.net.nearest(x, y, 400, on), to = this.net.nearest(gx, gy, 400, on);
    if (!from || !to) return straight;
    if (from.seg === to.seg) return [x, y, from.px, from.py, to.px, to.py, gx, gy];
    const best = new Map<number, number>(), back = new Map<number, number>(), heap: [number, number][] = [];
    const push = (cost: number, n: number) => {
      let i = heap.push([cost, n]) - 1;
      while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          let c = 2 * i + 1;
          if (c >= heap.length) break;
          if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
          if (heap[i][0] <= heap[c][0]) break;
          [heap[c], heap[i]] = [heap[i], heap[c]]; i = c;
        }
      }
      return top;
    };
    const reach = (n: number, cost: number, via?: number) => {
      if (cost >= (best.get(n) ?? Infinity)) return;
      best.set(n, cost);
      if (via === undefined) back.delete(n); else back.set(n, via);
      push(cost, n);
    };
    // the corners just before and just after a point on a segment
    const ends = (at: typeof from) => {
      const list = this.cuts.get(at.seg)!, d = at.t * at.seg.len, i = Math.max(1, list.findIndex((c) => c[0] >= d));
      return [list[i - 1], list[i]].map(([c, n]) => [n, Math.abs(d - c) * this.effort(at.seg)]);
    };
    for (const [n, cost] of ends(from)) reach(n, cost);
    const last = new Map(ends(to).map(([n, cost]) => [n, cost]));
    let goal = -1, total = Infinity;
    while (heap.length) {
      const [cost, n] = pop();
      if (cost >= total) break;
      if (cost > best.get(n)!) continue;
      const rest = last.get(n);
      if (rest !== undefined && cost + rest < total) { total = cost + rest; goal = n; }
      for (const { to: next, cost: c } of this.links[n]) reach(next, cost + c, n);
    }
    if (goal < 0) return straight;
    const nodes: number[] = [];
    for (let n: number | undefined = goal; n !== undefined; n = back.get(n)) nodes.unshift(n);
    return [x, y, from.px, from.py, ...nodes.flatMap((n) => this.points[n]), to.px, to.py, gx, gy];
  }
}

export function pathLength(c: number[]) {
  let d = 0;
  for (let i = 2; i < c.length; i += 2) d += Math.hypot(c[i] - c[i - 2], c[i + 1] - c[i - 1]);
  return d;
}
