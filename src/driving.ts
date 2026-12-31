// A few cars on the move. ILLUSTRATIVE: how many there are, where they go and when the lights change is made
// up. They keep to the mapped streets and one-way directions, run on the light rail tracks where a street
// shares them, and give way to trams, to people on the crossings, to each other and to you.
import * as THREE from 'three';
import type { StreetObject, World } from './data';
import { carContact, contactPlane } from './contact';
import { ENV } from './env';
import { bendCar, carKit, PAINT, RANGE, SHAPES } from './parking';
import { carLamps } from './ride';
import type { RoadNet, Seg } from './roadnet';

type Ground = (x: number, y: number) => number;
type P = [number, number];
/** How far something is clear, given the point d metres further along. */
export type Clear = (at: (d: number) => P, reach: number) => number;
/** A tram: where its line runs from d metres behind its nose (negative) to ahead of it, and how far ahead it needs. */
export interface Sweep { at: (d: number) => P; long: number; ahead: number; within: (seconds: number) => number }

const STREETS = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'primary_link', 'secondary_link', 'tertiary_link']);
const SPEED: Record<string, number> = { primary: 10, secondary: 9.5, tertiary: 8.5, residential: 7, living_street: 4 };
const AXLE = 1.38, NOSE = 2.3, TURN = 4;
/** Cars about by quality level, before the hour is taken into account; how near you they are kept. */
const COUNT = { low: 14, medium: 26, high: 36 }, AROUND = 460;
const HOURS = [.25, .2, .15, .15, .2, .35, .6, .9, 1, .9, .85, .9, .95, .9, .9, .95, 1, 1, 1, .9, .75, .6, .5, .35];
/** Seconds of green and amber each way, then all red. */
const GREEN = 13, AMBER = 3, RED = 2, CYCLE = 2 * (GREEN + AMBER + RED);

interface Line { c: P[]; at: number[]; len: number }
interface Link extends Line { v: number; ri: number; from: number; to: number; first: number; last: number; tracks: boolean; next: Join[]; /** where to stop before the crossing at its end */ stop: number }
interface Join extends Line { v: number; to: number; from: number; spot: number; straight: boolean; hx: number; hy: number }
/** A turn a car has the right to make: `entry` is the street it came into the junction from. */
interface Hold { join: Join; end: number; entry: number }
interface Piece { line: Line; s0: number; v: number; join?: Join; stop?: number }
export interface Car {
  pieces: Piece[]; link: number; route: number[]; s: number; v: number; held: Hold[];
  kind: number; paint: string; rail: boolean; x: number; y: number; hx: number; hy: number; steer: number; roll: number; front: number; back: number;
  stuck: number; why: string; brake: boolean;
}

function lineOf(c: P[]): Line { const at = [0]; for (let i = 1; i < c.length; i++) at.push(at[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1])); return { c, at, len: at[at.length - 1] }; }
function on(l: Line, s: number): P {
  const { c, at } = l;
  let i = 1;
  while (i < at.length - 1 && at[i] < s) i++;
  const t = (s - at[i - 1]) / (at[i] - at[i - 1] || 1);
  return [c[i - 1][0] + (c[i][0] - c[i - 1][0]) * t, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t];
}
const heading = (l: Line, end: boolean): P => { const [a, b] = end ? [l.c[l.c.length - 2], l.c[l.c.length - 1]] : [l.c[0], l.c[1]], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };

export class Driving {
  group = new THREE.Group();
  quality: keyof typeof COUNT = 'high';
  cars: Car[] = [];
  links: Link[] = [];
  /** set by main.ts */
  trams: () => Sweep[] = () => [];
  walkers: () => { x: number; y: number }[] = () => [];
  player: { x: number; y: number } | null = null;
  clock = 0;
  private spots: { x: number; y: number; axis?: P; shift: number; held: { car: Car; join: Join; entry: number }[] }[] = [];
  private clash = new Map<Join, Map<Join, boolean>>();
  private lights = new Map<string, { spot: number; hx: number; hy: number }>();
  private sets: { near: THREE.InstancedMesh[]; far: THREE.InstancedMesh[] }[] = [];
  private shade: THREE.InstancedMesh; private wheels: THREE.InstancedMesh; private heads: THREE.InstancedMesh; private tails: THREE.InstancedMesh;
  private frustum = new THREE.Frustum();
  private ball = new THREE.Sphere(new THREE.Vector3(), 4);

  constructor(private net: RoadNet, private surface: Ground) {
    this.group.name = 'moving-cars';
    const kit = carKit(false), most = COUNT.high, make = (g: THREE.BufferGeometry, m: THREE.Material, n = most) => { const o = new THREE.InstancedMesh(g, m, n); o.frustumCulled = false; o.count = 0; this.group.add(o); return o; };
    SHAPES.forEach((s) => {
      const build = (list: [THREE.BufferGeometry, THREE.Material][]) => list.map(([g, m], i) => { const o = make(bendCar(g, s), m); o.castShadow = i !== 1; o.receiveShadow = true; return o; });
      this.sets.push({ near: build(kit.near), far: build(kit.far) });
    });
    this.wheels = make(kit.wheel, kit.near[2][1], most * 4);
    this.wheels.castShadow = true;
    this.shade = make(contactPlane(2.7, 5.5, .03), carContact());
    this.heads = make(carLamps(1).lens, new THREE.MeshBasicMaterial());
    this.tails = make(carLamps(-1).lens, new THREE.MeshBasicMaterial());
  }

  // ------------------------------------------------------------------ the streets
  /** Streets that form loops, one-way signs included, as lanes between junctions with a curve for every turn. */
  async plan(world: World, parked: (x: number, y: number) => boolean, tow: (x: number, y: number) => void, rest: () => Promise<unknown>) {
    let began = performance.now();
    const links: Link[] = [];
    const { net } = this, road = (s: Seg) => net.roads[s.ri], use = (s: Seg) => s.drive && STREETS.has(road(s).hw) && !road(s).tunnel;
    const edges = net.edges.map((e, i) => i).filter((i) => use(net.segs[net.edges[i].seg])), known = new Set(edges);
    const after = (e: number) => net.out[net.edges[e].to].filter((o) => known.has(o) && net.edges[o].seg !== net.edges[e].seg);
    const before = new Map<number, number[]>();
    for (const e of edges) for (const o of after(e)) before.set(o, [...(before.get(o) ?? []), e]);
    const reach = (e: number, go: (e: number) => number[]) => { const seen = new Set([e]), q = [e]; while (q.length) for (const o of go(q.pop()!)) if (!seen.has(o)) { seen.add(o); q.push(o); } return seen; };
    let loop = new Set<number>();
    const shared = edges.filter((e) => road(net.segs[net.edges[e].seg]).tracks);
    for (const e of [...shared.slice(0, 1), ...edges.filter((_, i) => i % Math.ceil(edges.length / 8) === 0)]) { if (loop.has(e)) continue; const back = reach(e, (o) => before.get(o) ?? []), both = new Set([...reach(e, after)].filter((o) => back.has(o))); if (both.size > loop.size) loop = both; }
    // a junction is anywhere but the middle of one street
    const arms = new Map<number, Set<number>>();
    for (const e of edges) { const { from, to } = net.edges[e]; for (const [a, b] of [[from, to], [to, from]]) arms.set(a, (arms.get(a) ?? new Set()).add(b)); }
    const junction = (n: number) => arms.get(n)!.size !== 2;
    const rails = world.transit.rails.filter((r) => r.kind === 'light_rail' && !r.tunnel).map((r) => lineOf(Array.from({ length: r.c.length / 2 }, (_, i): P => [r.c[i * 2], r.c[i * 2 + 1]])));
    const crossings = net.segs.filter((s) => road(s).kind === 'crossing');
    const chains: number[][] = [], taken = new Set<number>();
    for (const start of loop) if (junction(net.edges[start].from)) { const chain = [start]; for (let e = start; !junction(net.edges[e].to);) { const o = after(e).find((q) => loop.has(q)); if (o === undefined || o === start) break; chain.push(o); e = o; } chain.forEach((e) => taken.add(e)); chains.push(chain); }
    const ends = [...new Set(chains.flatMap((c) => [net.edges[c[0]].from, net.edges[c[c.length - 1]].to]))], spotOf = new Map<number, number>();
    // the several nodes where two dual streets cross count as one junction
    for (const n of ends) {
      const [x, y] = net.nodes[n], near = this.spots.findIndex((s) => Math.hypot(s.x - x, s.y - y) < 17);
      if (near >= 0) spotOf.set(n, near); else { spotOf.set(n, this.spots.length); this.spots.push({ x, y, shift: (this.spots.length * 11) % CYCLE, held: [] }); }
    }
    for (const chain of chains) {
      if (performance.now() - began > 6) { await rest(); began = performance.now(); }
      const pts: [number, number, number, number][] = [], r = road(net.segs[net.edges[chain[0]].seg]), last = chain[chain.length - 1];
      for (const e of chain) { const l = net.segs[net.edges[e].seg].len, n = Math.max(1, Math.ceil(l / 4)); for (let i = 0; i < n; i++) pts.push(net.edgePoint(e, l * (i + .5) / n)); }
      const half = net.segs[net.edges[chain[0]].seg].halfW, lanes = r.oneway ? Math.max(1, r.lanes ?? 1) : 2, tracks = !!r.tracks;
      const want = r.oneway ? (lanes > 1 ? half / lanes : 0) : Math.min(half / 2, 1.75);
      // the clearest line past the parked cars and the curb, as near the middle of the lane as it can be
      let best = want, least = Infinity;
      const STEP = .28, side = (v: number) => Math.round((v + half + 1) / STEP), wide = side(half + 1), tight = new Float32Array(wide + 1);
      for (const [x, y, hx, hy] of pts) {
        const mid = this.surface(x, y);
        for (let k = 0; k <= wide; k++) { const v = k * STEP - half - 1, px = x + hy * v, py = y - hx * v; if (parked(px, py)) tight[k] += 4; else if (this.surface(px, py) > mid + .07) tight[k] += 2; }
      }
      for (let o = -half + 1; o <= half - .95; o += STEP / 2) {
        let cost = Math.abs(o - want) * .8;
        if (!r.oneway && o < 1) cost += (1 - o) * 12;
        for (const k of [-1.12, 1.12]) cost += tight[side(o + k)] ?? 9;
        if (cost < least) { least = cost; best = o; }
      }
      const c = pts.map(([x, y, hx, hy]): P => {
        if (tracks) for (const rail of rails) { // on the rails that run the same way
          let near: P | null = null, d = 4.6;
          for (let i = 1; i < rail.c.length; i++) { const [ax, ay] = rail.c[i - 1], [bx, by] = rail.c[i], l = rail.at[i] - rail.at[i - 1] || 1, ux = (bx - ax) / l, uy = (by - ay) / l; if (ux * hx + uy * hy < .8) continue; const t = Math.max(0, Math.min(l, (x - ax) * ux + (y - ay) * uy)), q = Math.hypot(ax + ux * t - x, ay + uy * t - y); if (q < d) { d = q; near = [ax + ux * t, ay + uy * t]; } }
          if (near) return near;
        }
        return [x + hy * best, y - hx * best];
      });
      const [first] = pts, end = pts[pts.length - 1], [ex, ey] = net.edgePoint(last, net.segs[net.edges[last].seg].len), [sx, sy] = net.edgePoint(chain[0], 0);
      c.unshift([sx + c[0][0] - first[0], sy + c[0][1] - first[1]]);
      c.push([ex + c[c.length - 1][0] - end[0], ey + c[c.length - 1][1] - end[1]]);
      // leave room at each end for the curve into the next street
      const whole = lineOf(c), trim = Math.min(7, whole.len * .4), cut = [on(whole, trim), ...c.filter((_, i) => whole.at[i] > trim + .3 && whole.at[i] < whole.len - trim - .3), on(whole, whole.len - trim)], line = lineOf(cut);
      let stop = line.len;
      for (let s = line.len; s > Math.max(0, line.len - 11); s -= .5) { const [x, y] = on(line, s); if (crossings.some((q) => { const t = Math.max(0, Math.min(q.len, (x - q.ax) * q.hx + (y - q.ay) * q.hy)); return Math.hypot(q.ax + q.hx * t - x, q.ay + q.hy * t - y) < q.halfW + .5; })) stop = s; }
      links.push({ ...line, v: tracks ? 6.5 : SPEED[r.hw] ?? 7, ri: net.segs[net.edges[chain[0]].seg].ri, from: net.edges[chain[0]].from, to: net.edges[last].to, first: net.edges[chain[0]].seg, last: net.edges[last].seg, tracks, next: [], stop });
    }
    links.forEach((a, from) => links.forEach((b, to) => {
      if (a.to !== b.from || a.last === b.first) return;
      const p = a.c[a.c.length - 1], q = b.c[0], [ax, ay] = heading(a, true), [bx, by] = heading(b, false), d = Math.hypot(q[0] - p[0], q[1] - p[1]), dot = ax * bx + ay * by, k = d * (dot < .5 ? .5 : .38);
      const c = Array.from({ length: 13 }, (_, i): P => { const t = i / 12, u = 1 - t, w = [u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3]; return [0, 1].map((j) => w[0] * p[j] + w[1] * (p[j] + [ax, ay][j] * k) + w[2] * (q[j] - [bx, by][j] * k) + w[3] * q[j]) as P; });
      a.next.push({ ...lineOf(c), v: dot > .9 ? Math.min(a.v, b.v) : TURN, from, to, spot: spotOf.get(a.to)!, straight: dot > .85, hx: ax, hy: ay });
    }));
    // streets and corners too tight to pass a parked car
    for (const j of links.flatMap((l): Line[] => [l, ...l.next])) for (let s = 0; s < j.len; s += .8) { const [x, y] = on(j, s), [u, v] = on(j, s + .1), d = Math.hypot(u - x, v - y) || 1; for (const k of [-1.1, 0, 1.1]) tow(x + (v - y) / d * k, y - (u - x) / d * k); }
    this.signals(world.objects.filter((o) => o.kind === 'signal'));
    this.links = links;
  }

  /** Give each mapped signal to its junction. */
  private signals(list: StreetObject[]) {
    for (const o of list) {
      let spot = -1, d = 32;
      this.spots.forEach((s, i) => { const q = Math.hypot(s.x - o.x, s.y - o.y); if (q < d) { d = q; spot = i; } });
      if (spot < 0) continue;
      const hx = Math.sin(o.angle), hy = -Math.cos(o.angle);
      this.spots[spot].axis ??= [hx, hy];
      this.lights.set(o.id, { spot, hx, hy });
    }
  }
  /** 0 red, 1 amber, 2 green for traffic heading (hx, hy) at a junction with lights. */
  private aspect(spot: number, hx: number, hy: number) {
    const s = this.spots[spot], a = s.axis!, second = Math.abs(a[0] * hx + a[1] * hy) < .707, t = (this.clock + s.shift + (second ? CYCLE / 2 : 0)) % CYCLE;
    return t < GREEN ? 2 : t < GREEN + AMBER ? 1 : 0;
  }
  /** What a mapped signal shows now; red where no car ever comes. */
  signal = (id: string) => { const l = this.lights.get(id); return l && this.links.length && this.group.visible ? this.aspect(l.spot, l.hx, l.hy) : 0; };

  // ------------------------------------------------------------------ where they go
  /** The quickest way from one street to another, not counting the first. */
  private way(from: number, to: number) {
    const cost = this.links.map(() => Infinity), prev = this.links.map(() => -1), open = new Set([from]);
    cost[from] = 0;
    while (open.size) {
      let a = -1;
      for (const i of open) if (a < 0 || cost[i] < cost[a]) a = i;
      open.delete(a);
      if (a === to && a !== from) break;
      for (const j of this.links[a].next) { const b = this.links[j.to], c = cost[a] + b.len / b.v + (j.straight ? 1 : 4) + Math.random() * 6; if (c < cost[j.to]) { cost[j.to] = c; prev[j.to] = a; open.add(j.to); } }
    }
    const out: number[] = [];
    for (let i = to; i !== from && i >= 0; i = prev[i]) out.unshift(i);
    return out;
  }
  private extend(c: Car) {
    while (true) {
      const last = c.pieces[c.pieces.length - 1], end = last.s0 + last.line.len;
      if (end > c.s + 75) return;
      if (!c.route.length) {
        const some = this.links.map((_, i) => i).filter((i) => i !== c.link && (!c.rail || this.links[i].tracks) && this.links[i].len > 25);
        c.route = this.way(c.link, (some.length ? some : this.links.map((_, i) => i).filter((i) => i !== c.link))[Math.floor(Math.random() * Math.max(1, some.length))]);
        // those that keep to Essex Street go round the block to come back to it
        if (c.rail && c.route.length) c.rail = Math.random() < .85;
        else if (!c.rail) c.rail = Math.random() < .12;
      }
      const a = this.links[c.link], join = a.next.find((j) => j.to === c.route[0]) ?? a.next[Math.floor(Math.random() * a.next.length)];
      if (join.to === c.route[0]) c.route.shift(); else c.route = [];
      const b = this.links[join.to];
      c.pieces.push({ line: join, s0: end, v: join.v, join }, { line: b, s0: end + join.len, v: b.v, stop: b.stop });
      c.link = join.to;
    }
  }
  private at(c: Car, s: number): P { let p = c.pieces[0]; for (const q of c.pieces) { if (q.s0 > s) break; p = q; } return on(p.line, s - p.s0); }
  private put(c: Car) {
    const [ax, ay] = this.at(c, c.s + AXLE), [bx, by] = this.at(c, c.s - AXLE), d = Math.hypot(ax - bx, ay - by) || 1, [fx, fy] = this.at(c, c.s + AXLE + .8), e = Math.hypot(fx - ax, fy - ay) || 1;
    c.x = (ax + bx) / 2; c.y = (ay + by) / 2; c.hx = (ax - bx) / d; c.hy = (ay - by) / d;
    c.steer = THREE.MathUtils.clamp(((fx - ax) * c.hy - (fy - ay) * c.hx) / e, -.6, .6);
  }
  /** A new car on a street, or null where another stands. */
  private start(link: number, s: number): Car | null {
    const l = this.links[link], kind = [0, 0, 1, 1, 1, 2][Math.floor(Math.random() * 6)];
    const c: Car = { pieces: [{ line: l, s0: 0, v: l.v, stop: l.stop }], link, route: [], s, v: l.v * .7, held: [], kind, paint: PAINT[Math.floor(Math.random() * PAINT.length)], rail: l.tracks, x: 0, y: 0, hx: 1, hy: 0, steer: 0, roll: 0, front: NaN, back: NaN, stuck: 0, why: '', brake: false };
    this.put(c);
    if (this.cars.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < 18) || this.player && Math.hypot(this.player.x - c.x, this.player.y - c.y) < 30) return null;
    for (const t of this.trams()) for (let d = -t.long - 8; d < t.ahead + 14; d += 3) { const [x, y] = t.at(d); if (Math.hypot(x - c.x, y - c.y) < 6) return null; }
    this.extend(c);
    return c;
  }
  private drop(c: Car) { for (const h of c.held) this.free(c, h.join); c.held = []; this.cars.splice(this.cars.indexOf(c), 1); }
  /** Do two ways across a junction meet, counting the short street between two halves of a wide one? */
  private meet(a: Join, b: Join) {
    let m = this.clash.get(a);
    if (!m) this.clash.set(a, m = new Map());
    let yes = m.get(b);
    if (yes === undefined) {
      const pts = (j: Join) => { const l = this.links[j.to], out = [...j.c]; for (let s = 1; s < (l.len < 25 && l.next.some((n) => n.spot === j.spot) ? l.len : NOSE); s += 1) out.push(on(l, s)); return out; }, q = pts(b);
      m.set(b, yes = pts(a).some(([x, y]) => q.some(([u, v]) => Math.hypot(u - x, v - y) < 2.7)));
    }
    return yes;
  }
  private free(c: Car, j: Join) { const s = this.spots[j.spot]; s.held = s.held.filter((h) => h.car !== c || h.join !== j); }

  /** Keep the right number about, near (x, y). `seen`: could someone see a car come or go here? */
  private keep(x: number, y: number, minutes: number, seen: (x: number, y: number) => boolean) {
    const h = (minutes / 60) % 24, i = Math.floor(h), want = Math.round(COUNT[this.quality] * (HOURS[i] * (1 - h + i) + HOURS[(i + 1) % 24] * (h - i)));
    const first = !this.cars.length;
    for (const c of [...this.cars]) if (!seen(c.x, c.y) && (this.cars.length > want || Math.hypot(c.x - x, c.y - y) > AROUND * 1.25 || c.stuck > 40)) this.drop(c);
    for (let n = 0; n < (first ? 400 : 4) && this.cars.length < want; n++) {
      const rails = this.cars.filter((c) => c.rail).length < Math.max(1, want / 9), l = Math.floor(Math.random() * this.links.length), k = this.links[l];
      if (k.len < 14 || rails && !k.tracks && n % 2) continue;
      const s = 4 + Math.random() * (k.len - 12), [px, py] = on(k, s), d = Math.hypot(px - x, py - y);
      if (d > AROUND && !(rails && k.tracks) || !first && seen(px, py)) continue;
      const c = this.start(l, s);
      if (c) this.cars.push(c);
    }
  }

  // ------------------------------------------------------------------ driving
  private move(c: Car, dt: number, sweeps: Sweep[], walkers: { x: number; y: number }[]) {
    while (c.pieces.length > 2 && c.pieces[0].s0 + c.pieces[0].line.len < c.s - 5) c.pieces.shift();
    this.extend(c);
    let limit = 20, clear = Infinity, why = '';
    const stop = (d: number, w: string) => { if (d < clear) { clear = d; why = w; } };
    for (const p of c.pieces) { if (p.s0 + p.line.len < c.s) continue; limit = Math.min(limit, Math.sqrt(p.v ** 2 + 2 * 1.7 * Math.max(0, p.s0 - c.s - 1))); }
    // junctions: wait at the line for the light, for whoever is in the way, and for room on the other side
    for (const h of [...c.held]) if (c.s - NOSE - .3 > h.end) { this.free(c, h.join); c.held.splice(c.held.indexOf(h), 1); }
    c.pieces.forEach((p, i) => {
      if (!p.join || p.s0 + p.line.len < c.s || c.held.some((h) => h.join === p.join)) return;
      const lead = c.pieces[i - 1], line = lead?.stop !== undefined && lead.s0 + lead.stop - .6 > c.s + NOSE - .4 ? lead.s0 + lead.stop - .6 : p.s0, gap = line - c.s - NOSE;
      if (gap > c.v ** 2 / 4.4 + 5 || gap > clear) return;
      // a short street between two lights is cleared on the first one, so nobody waits on the tram tracks
      const j = p.join, spot = this.spots[j.spot], light = spot.axis && !(lead && lead.line.len < 25) && !c.held.some((h) => h.join.spot === j.spot) ? this.aspect(j.spot, j.hx, j.hy) : 2, late = gap < c.v ** 2 / 7;
      if (gap > -1 && (light === 0 || light === 1 && !late)) return stop(gap, 'light');
      // the whole way through a wide junction, so that nobody stops in the middle of it
      const all: Piece[] = [p];
      for (let q = i + 2; q < c.pieces.length && c.pieces[q].join?.spot === j.spot && c.pieces[q - 1].line.len < 25; q += 2) all.push(c.pieces[q]);
      const end = all[all.length - 1], past = end.s0 + end.line.len, entry = c.held.find((h) => h.join.spot === j.spot)?.entry ?? j.from;
      if (spot.held.some((h) => h.car !== c && h.entry !== entry && all.some((q) => this.meet(q.join!, h.join)))) return stop(gap, 'junction');
      if (this.cars.some((o) => { if (o === c || o.v > 1.5) return false; for (let d = 1; d < 7.5; d += 1.5) { const [x, y] = this.at(c, past + d); if (Math.abs(o.x - x) < 3 && Math.abs(o.y - y) < 3 && this.inside(o, x, y, .8, .2)) return true; } return false; })) return stop(gap, 'full');
      for (const q of all) if (!c.held.some((h) => h.join === q.join)) { spot.held.push({ car: c, join: q.join!, entry }); c.held.push({ join: q.join!, end: q.s0 + q.line.len, entry }); }
    });
    // whatever stands on the way ahead
    const far = NOSE + Math.min(30, c.v ** 2 / 4 + 9), cars = this.cars.filter((o) => o !== c && Math.hypot(o.x - c.x, o.y - c.y) < far + 5), folk = walkers.filter((q) => Math.hypot(q.x - c.x, q.y - c.y) < far + 3);
    const lines = sweeps.map((t) => {
      const pts: [number, number, boolean][] = [];
      for (let d = -t.long - 1; d < t.ahead; d += 2) { const [x, y] = t.at(d); if (Math.abs(x - c.x) < far + 4 && Math.abs(y - c.y) < far + 4) pts.push([x, y, d > 1]); }
      // already over the rails, or running along them in front of the tram: it is the tram that waits
      const [nx, ny] = this.at(c, c.s + NOSE), over = pts.some(([x, y, ahead]) => ahead && Math.min(Math.hypot(x - nx, y - ny), Math.hypot(x - c.x, y - c.y)) < 2.5);
      return over ? pts.filter((q) => !q[2]) : pts;
    });
    for (let u = NOSE + .2; u < far && u - NOSE < clear; u += .7) {
      const [x, y] = this.at(c, c.s + u);
      if (cars.some((o) => this.inside(o, x, y, .85, .1))) stop(u - NOSE - 1.7, 'car');
      if (folk.some((q) => Math.hypot(q.x - x, q.y - y) < 1.55)) stop(u - NOSE - 1.4, 'person');
      if (this.player && Math.hypot(this.player.x - x, this.player.y - y) < 1.75) stop(u - NOSE - 1.8, 'you');
      if (lines.some((l) => l.some((q) => Math.hypot(q[0] - x, q[1] - y) < 2.6))) stop(u - NOSE - 1.2, 'tram');
    }
    const want = Math.min(limit, Math.sqrt(2 * 2.2 * Math.max(0, clear - .1))), v = c.v + THREE.MathUtils.clamp(want - c.v, -(clear < c.v ** 2 / 5 ? 8 : 3.4) * dt, 1.8 * dt);
    c.brake = v < c.v - .3 * dt || v < .1;
    c.v = Math.max(0, v < .04 && want < .05 ? 0 : v);
    c.s += c.v * dt;
    c.why = why;
    c.stuck = c.v < .15 ? c.stuck + dt : 0;
    c.roll += c.v * dt / .33;
    this.put(c);
  }
  /** Is (x, y) in a car, or within `side` and `end` metres of it? */
  private inside(o: Car, x: number, y: number, side = 0, end = 0) { const dx = x - o.x, dy = y - o.y; return Math.abs(dx * o.hx + dy * o.hy) < NOSE * SHAPES[o.kind].long + end && Math.abs(dy * o.hx - dx * o.hy) < .95 + side; }
  /** Is (x, y) in a moving car, or within r metres of one? */
  blocked(x: number, y: number, r = 0) { return this.group.visible && this.cars.some((o) => Math.abs(o.x - x) < 4 + r && Math.abs(o.y - y) < 4 + r && this.inside(o, x, y, r, r)); }
  /** How far a tram can go before it meets a car. */
  ahead: Clear = (at, reach) => {
    if (!this.group.visible) return Infinity;
    const [x0, y0] = at(0), near = this.cars.filter((o) => Math.hypot(o.x - x0, o.y - y0) < reach + 6);
    if (near.length) for (let d = 0; d < reach; d += 1.5) { const [x, y] = at(d); if (near.some((o) => this.inside(o, x, y, 1.25, .2))) return d; }
    return Infinity;
  };
  /** May someone step out between two points now? Not in front of a car that could not stop gently, nor of a tram that could come before they are across. */
  safe = (ax: number, ay: number, bx: number, by: number) => {
    if (!this.group.visible) return true;
    const l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1, by0 = (x: number, y: number) => { const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2)); return Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y); };
    for (const c of this.cars) { if (c.v < .4 || by0(c.x, c.y) > 24) continue; for (let u = -NOSE; u < NOSE + c.v * .8 + c.v ** 2 / 5; u += 1) if (by0(...this.at(c, c.s + u)) < 1.7) return false; }
    const across = Math.sqrt(l2) / 1.2 + 1.5;
    return !this.trams().some((t) => { for (let d = -t.long, far = Math.max(t.ahead * .8, t.within(across) + 2); d < far; d += 2) if (by0(...t.at(d)) < 2) return true; return false; });
  };
  /** Take away the cars where the trams now are, after the trams have jumped ahead in time. */
  clearTrack() {
    for (const t of this.trams()) for (const c of [...this.cars]) for (let d = -t.long - 4; d < t.ahead + 6; d += 2) { const [x, y] = t.at(d); if (this.inside(c, x, y, 1.6, 1)) { this.drop(c); break; } }
  }
  step(dt: number) {
    this.clock += dt;
    const sweeps = this.trams(), walkers = this.walkers();
    for (const c of this.cars) this.move(c, dt, sweeps, walkers);
  }

  // ------------------------------------------------------------------ drawing
  update(dt: number, camera: THREE.PerspectiveCamera, x: number, y: number, minutes: number) {
    if (!this.group.visible || !this.links.length) return;
    dt = Math.min(dt, .1);
    const eye = camera.position, [near, reach] = RANGE[this.quality], far = reach * 1.4;
    this.frustum.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.keep(x, y, minutes, (px, py) => { this.ball.center.set(px, eye.y > 40 ? 3 : eye.y, -py); return Math.hypot(px - eye.x, py + eye.z) < 28 || Math.hypot(px - eye.x, py + eye.z, eye.y) < far && this.frustum.intersectsSphere(this.ball); });
    this.step(dt);
    const lit = ENV.uNight.value > .35 || ENV.uWet.value > .3 || ENV.snowing.value > .2, n = this.sets.map(() => [0, 0]);
    let k = 0, w = 0, l = 0;
    for (const c of this.cars) {
      const d = Math.hypot(c.x - eye.x, c.y + eye.z, eye.y - 3);
      if (d > far) { c.front = NaN; continue; }
      const front = this.surface(c.x + c.hx * AXLE, c.y + c.hy * AXLE), back = this.surface(c.x - c.hx * AXLE, c.y - c.hy * AXLE), ease = Math.min(1, dt * 14);
      c.front = Math.abs(front - c.front) < 1 ? c.front + (front - c.front) * ease : front; c.back = Math.abs(back - c.back) < 1 ? c.back + (back - c.back) * ease : back;
      Q.setFromEuler(E.set(-Math.atan2(c.front - c.back, 2 * AXLE), Math.atan2(c.hx, -c.hy), 0, 'YXZ'));
      M.compose(A.set(c.x, (c.front + c.back) / 2 + .005, -c.y), Q, ONE);
      const close = d < near * 1.4, set = this.sets[c.kind][close ? 'near' : 'far'], i = n[c.kind][close ? 0 : 1]++;
      for (const o of set) o.setMatrixAt(i, M);
      set[0].setColorAt(i, C.set(c.paint));
      if (d < near * 2.5) this.shade.setMatrixAt(k++, M);
      this.heads.setMatrixAt(l, M); this.heads.setColorAt(l, C.setScalar(lit ? 3 : .8));
      this.tails.setMatrixAt(l, M); this.tails.setColorAt(l++, c.brake ? C.setRGB(3.2, .06, .03) : lit ? C.setRGB(1.5, .03, .015) : C.setRGB(.3, .012, .006));
      for (const [ax, az] of WHEELS) { Q.setFromEuler(E.set(c.roll, az > 0 ? -c.steer : 0, 0, 'YXZ')); this.wheels.setMatrixAt(w++, W.compose(A.set(ax * .82, .33, az * AXLE * SHAPES[c.kind].long), Q, ONE).premultiply(M)); }
    }
    this.sets.forEach((s, i) => { s.near.forEach((o) => { o.count = n[i][0]; }); s.far.forEach((o) => { o.count = n[i][1]; }); });
    this.shade.count = k; this.wheels.count = w; this.heads.count = this.tails.count = l;
    for (const o of this.group.children as THREE.InstancedMesh[]) if (o.count) { o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; }
  }
}
const M = new THREE.Matrix4(), W = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), A = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), C = new THREE.Color(), WHEELS = [[-1, 1], [1, 1], [-1, -1], [1, -1]];
