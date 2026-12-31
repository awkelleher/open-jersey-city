// People out for a walk on the mapped sidewalks, crossings and paths. ILLUSTRATIVE: nobody here is real, and
// how many are out is made up. One thing is local knowledge (config/local_features.json): in Paulus Hook about
// nine parties in ten have a dog, a stroller or a young child with them.
import * as T from 'three';
import type { StreetLife } from './data';
import { lampLit } from './env';
import { contactMaterial, contactPlane, contactTexture } from './contact';
import { ENV } from './env';
import { breeds, dogLeg, dogTail, farFigure, KIDS, pigs, umbrella, Wardrobe, type Figure, type Hold, type Look, type Pose } from './figures';
import { inPolygon } from './land';
import type { RoadNet } from './roadnet';
import { robotParts, WHEEL, type Bot } from './robots';
import { Footways } from './route';

type Ground = (x: number, y: number) => number;
export type Company = 'dog' | 'stroller' | 'kid' | 'pig';
/** What a walking party of each kind brings, repeated for as many as the share asks for. */
const COMPANY: Company[][] = [['dog'], ['stroller'], ['kid'], ['dog'], ['stroller'], ['dog'], ['kid'], ['dog'], ['stroller', 'kid'], ['dog', 'kid'], ['stroller'], ['dog'], ['kid'], ['dog'], ['stroller', 'dog'], ['kid'], ['dog'], ['stroller'], ['dog'], ['kid']];
const GROWN: Look[] = ['student', 'medical_female', 'young_professional', 'older', 'resident', 'parent_stroller'];
/** Metres of footway for each party, in the neighbourhood and elsewhere. */
const SPACING = { home: 27, away: 55 };
const LEAD = 1.25;
/** How far onto a crossing someone may still change their mind. */
const CURB = 0.3;
/** People this close take care of each other and move every frame; those further off move every fourth. */
const CLOSE = 85;
/** Share of people out by the hour. */
const HOURS = [.06, .05, .05, .05, .05, .08, .25, .55, .85, .95, 1, 1, 1, 1, 1, 1, 1, 1, 1, .92, .72, .48, .26, .12];
const PRAMS = [0x2c4a5a, 0x3b3f45, 0x7a2f35, 0x55664a, 0xb7a58c, 0x232629];
const TOPS: Record<string, number> = { student: 0x39487a, medical_female: 0x9fb4d6, young_professional: 0x2b2b2f, older: 0x808a6a, resident: 0x6d6273, parent_stroller: 0xc79c7c, kid: 0xffffff };
const BROLLIES = [0x1b1c20, 0x23304f, 0x1b1c20, 0x8c2b30, 0x3d5a4a, 0xc9a24a, 0x55698a];
const KID_TOPS = [0xc96a5a, 0x6fa8dc, 0xd8bb4c, 0x7fc276, 0xd889bd, 0xd9925a, 0x9a88d8, 0xcfd2d6];

/** One person, walking with a party or sitting at a table. */
export interface Person { look: Look; wash: number; kid: boolean; pose: Pose; x: number; y: number; z: number; yaw: number; speed: number; phase: number; hold: Hold; /** height of the seat above z */ seat: number; far: number; fig: Figure | null; lift: number; shown: boolean }
interface Dog { breed: number; coat: number; side: number; x: number; y: number; z: number; yaw: number; speed: number; phase: number; roam: number }
export interface Party {
  home: boolean; rank: number; company: Company[]; people: Person[]; dog: Dog | null; pram: number; kidSide: 1 | -1;
  /** the stretch being walked, how far along it, and how far to its right */
  a: number; b: number; t: number; right: number; aim: number; taste: number;
  x: number; y: number; hx: number; hy: number; v: number; pace: number;
  /** a delivery robot, which travels alone */ bot?: Bot;
  /** a rider of src/riders.ts, walking to a platform (`bound`) or away from one */ guest?: boolean; bound?: { far: Float64Array; node: number; done: boolean } | null;
  stop: number; checked: number; tick: number; /** time not yet walked, for those far off */ owed: number;
}
interface Way { to: number; len: number; kind: string; half: number }
export interface Seat { x: number; y: number; z: number; yaw: number; seat: number; pose: 'sit' | 'stand'; out: () => boolean }

/** Repeatable random numbers, so the same people are out on every visit. */
function dice(seed: number) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Pedestrians {
  group = new T.Group();
  readonly wardrobe = new Wardrobe();
  /** people drawn with a face and a real walk at once */
  cap = 20;
  range = 200;
  /** Is a moving car within r metres of (x, y)? Set by main.ts. */
  car: ((x: number, y: number, r: number) => boolean) | null = null;
  private about: Party[] = [];
  /** Is it safe to step out between two points? Set by main.ts. */
  safe: ((ax: number, ay: number, bx: number, by: number) => boolean) | null = null;
  parties: Party[] = [];
  robots: Party[] = [];
  private guests: Party[] = [];
  /** Others to draw who do not walk by these rules, and everyone who may ever be among them. Set by src/riders.ts. */
  extra: () => Person[] = () => [];
  also: () => Person[] = () => [];
  /** Are the robots at work at this hour? */
  private working = true;
  private seated: { person: Person; out: () => boolean }[] = [];
  private points: [number, number][] = [];
  private ways: Way[][] = [];
  private inHome: boolean[] = [];
  private things = new Map<string, { x: number; y: number; r: number }[]>();
  private near: Party[] = [];
  private frame = 0;
  private sorted = 0;
  private frustum = new T.Frustum();
  private roll = dice(20261230);
  private kit: ReturnType<typeof this.build>;

  constructor(net: RoadNet, private open: (x: number, y: number) => boolean, private surface: Ground, private life: StreetLife['people'], things: { x: number; y: number; r: number }[]) {
    this.group.name = 'pedestrians';
    for (const t of things) { const k = this.cell(t.x, t.y); if (!this.things.has(k)) this.things.set(k, []); this.things.get(k)!.push(t); }
    const feet = new Footways(net, open, new Set(['sidewalk', 'crossing', 'path', 'pedestrian']));
    const map = feet.network(150);
    this.points = map.points;
    // some mapped walks pass under a building, which is solid here
    const clear = (a: number, b: number) => { const [ax, ay] = map.points[a], [bx, by] = map.points[b], n = Math.ceil(Math.hypot(bx - ax, by - ay)); for (let i = 0; i <= n; i++) if (!open(ax + (bx - ax) * i / (n || 1), ay + (by - ay) * i / (n || 1))) return false; return true; };
    this.ways = map.links.map((l, a) => l.filter((q) => clear(Math.min(a, q.to), Math.max(a, q.to))).map((q) => { const r = q.road === undefined ? undefined : net.roads[q.road]; return { to: q.to, len: q.len, kind: r?.kind ?? 'sidewalk', half: Math.min(2.6, Math.max(0.05, (r?.w ?? 1.8) / 2 - 0.4)) }; }));
    this.inHome = this.points.map(([x, y]) => inPolygon([life.ring], x, y));
    this.kit = this.build();
    this.populate();
  }
  private cell(x: number, y: number) { return `${Math.floor(x / 4)},${Math.floor(y / 4)}`; }

  // ------------------------------------------------------------------ who is out
  private populate() {
    for (const home of [true, false]) {
      const list: { a: number; w: Way }[] = [];
      let total = 0;
      this.ways.forEach((ways, a) => ways.forEach((w) => { if (a < w.to && this.inHome[a] === home && this.inHome[w.to] === home && w.kind !== 'crossing') { list.push({ a, w }); total += w.len; } }));
      const n = Math.round(total / SPACING[home ? 'home' : 'away'] / 20) * 20, share = home ? this.life.share : this.life.elsewhere;
      const spots = Array.from({ length: n }, (_, i) => ((i + this.roll()) / n) * total);
      const ranks = this.shuffled(n);
      // in every twenty parties by rank, the share holds, so it holds at any hour
      const kinds: Company[][] = [];
      for (let k = 0; k < n; k += 20) { const with_ = Math.round(share * 20), block = Array.from({ length: 20 }, (_, i) => (i < with_ ? COMPANY[(i + k / 20 * 7) % COMPANY.length] : [])); kinds.push(...this.shuffled(20).map((i) => block[i])); }
      let i = 0, passed = 0;
      for (const { a, w } of list) {
        while (i < n && spots[i] < passed + w.len) { const rank = ranks[i]; this.parties.push(this.party(home, (rank + 0.5) / n, kinds[rank], a, w, spots[i] - passed)); i++; }
        passed += w.len;
      }
    }
  }
  /** The neighbourhood's two pigs, each out with its own person. They take the places of two dogs near (x, y), well apart, so that the share of parties with company stays as it is. */
  drove(pigs: NonNullable<StreetLife['pigs']>, x: number, y: number) {
    const fit = this.parties.filter((p) => p.home && p.people.length === 1 && p.company.join() === 'dog' && !this.parties.some((o) => o !== p && Math.hypot(o.x - p.x, o.y - p.y) < 14)).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
    this.pigHours = pigs.hours;
    for (const [i, { owner }] of pigs.each.entries()) {
      const s = fit.find((p) => this.pigs.every((o) => Math.hypot(o.x - p.x, o.y - p.y) > 150));
      if (!s) return;
      s.company = ['pig']; s.pace = 0.72; s.people[0].look = owner === 'man' ? 'student' : 'resident';
      s.dog!.breed = this.kit.breeds.length - pigs.each.length + i; s.dog!.coat = 1 + i;
      this.settle(s);
      this.pigs.push(s);
    }
  }
  /** in the order of `pigs.each` */
  pigs: Party[] = [];
  private pigHours: [number, number] = [0, 24];
  pigsOut(minutes: number) { const h = (minutes / 60) % 24; return h >= this.pigHours[0] && h < this.pigHours[1]; }
  /** Delivery robots, spread over the neighbourhood's sidewalks. */
  deploy(robots: StreetLife['robots']) {
    const roll = dice(20261231), list = this.ways.flatMap((ways, a) => ways.filter((w) => a < w.to && this.inHome[a] && this.inHome[w.to] && w.kind === 'sidewalk' && w.half > 0.3).map((w) => ({ a, w }))), total = list.reduce((n, q) => n + q.w.len, 0);
    this.shift = robots.hours;
    let i = 0, passed = 0;
    for (const { a, w } of list) {
      while (i < robots.count && (i + 0.5) * total / robots.count < passed + w.len) {
        const flip = roll() < 0.5, pace = 1.35 + roll() * 0.25;
        const s: Party = { home: true, rank: 0, company: [], people: [], dog: null, pram: 0, kidSide: 1, a: flip ? w.to : a, b: flip ? a : w.to, t: (i + 0.5) * total / robots.count - passed, right: 0, aim: 0, taste: roll() * 0.5, x: 0, y: 0, hx: 1, hy: 0, v: pace, pace, stop: Infinity, checked: 0, owed: 0, tick: i,
          bot: { z: 0, pitch: 0, phase: 0, front: NaN, back: 0, wait: 0, blink: roll() * 4, gaze: 0 } };
        if (flip) s.t = w.len - s.t;
        this.settle(s);
        this.robots.push(s);
        i++;
      }
      passed += w.len;
    }
  }
  private shift: [number, number] = [0, 24];
  private shuffled(n: number) { const o = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(this.roll() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; }
  private person(look: Look, kid = false, pose: Pose = 'walk'): Person {
    return { look, wash: Math.floor(this.roll() * 8), kid, pose, x: 0, y: 0, z: 0, yaw: 0, speed: 0, phase: this.roll() * 6, hold: 0, seat: 0, far: Infinity, fig: null, lift: NaN, shown: false };
  }
  private party(home: boolean, rank: number, company: Company[], a: number, w: Way, t: number): Party {
    const flip = this.roll() < 0.5, [p, q] = flip ? [w.to, a] : [a, w.to], kidSide = this.roll() < 0.5 ? 1 : -1;
    const grown = () => GROWN[Math.floor(this.roll() * GROWN.length)];
    const people = [this.person(grown(), false, company.includes('stroller') ? 'push' : 'walk')];
    if (company.includes('kid')) { people[0].hold = kidSide; people.push(this.person(KIDS[Math.floor(this.roll() * 3)], true)); }
    else if (this.roll() < (company.length ? 0.14 : 0.3)) people.push(this.person(grown()));
    let dog: Dog | null = null;
    if (company.includes('dog')) {
      const side = company.includes('kid') ? -kidSide : this.roll() < 0.5 ? 1 : -1;
      if (!people[0].hold) people[0].hold = side as Hold;
      dog = { breed: Math.floor(this.roll() * 4), coat: Math.floor(this.roll() * 20), side, x: 0, y: 0, z: 0, yaw: 0, speed: 0, phase: 0, roam: this.roll() * 9 };
    }
    const pace = (company.includes('kid') ? 0.92 : company.includes('stroller') ? 1.15 : company.includes('dog') ? 1.18 : 1.38) * (0.92 + this.roll() * 0.18);
    const s: Party = { home, rank, company, people, dog, pram: PRAMS[Math.floor(this.roll() * PRAMS.length)], kidSide, a: p, b: q, t: flip ? w.len - t : t, right: 0, aim: 0, taste: this.roll(), x: 0, y: 0, hx: 1, hy: 0, v: pace, pace, stop: 25 + this.roll() * 70, checked: 0, owed: 0, tick: Math.floor(this.roll() * 6) };
    this.settle(s);
    return s;
  }
  /** Put a party straight onto its line, facing the way it walks. */
  private settle(s: Party) {
    const [ax, ay] = this.points[s.a], [bx, by] = this.points[s.b], l = Math.hypot(bx - ax, by - ay) || 1;
    s.hx = (bx - ax) / l; s.hy = (by - ay) / l;
    s.x = ax + s.hx * s.t; s.y = ay + s.hy * s.t;
    if (s.dog) { const [x, y] = this.slot(s, 0.8, s.dog.side * 0.5); s.dog.x = x; s.dog.y = y; }
  }
  /** Someone who stays put: at a table, on a bar stool or behind the bar. */
  seat(at: Seat) {
    const p = this.person(GROWN[(this.seated.length * 5 + 4) % GROWN.length], false, at.pose);
    Object.assign(p, { x: at.x, y: at.y, z: at.z, yaw: at.yaw, seat: at.seat });
    this.seated.push({ person: p, out: at.out });
  }

  // ------------------------------------------------------------------ guests, for src/riders.ts
  newcomer() { const p = this.person(GROWN[Math.floor(Math.random() * GROWN.length)]); p.wash = Math.floor(Math.random() * 8); return p; }
  spot(node: number) { return this.points[node]; }
  /** The nearest corner of the sidewalk network with open ground all the way, or -1. */
  access(x: number, y: number, reach: number) {
    let best = -1, d = reach;
    this.points.forEach(([px, py], i) => {
      const l = Math.hypot(px - x, py - y);
      if (l >= d || !this.ways[i].length) return;
      for (let t = 0; t <= l; t += .4) if (!this.open(x + (px - x) * t / l, y + (py - y) * t / l)) return;
      d = l; best = i;
    });
    return best;
  }
  /** Metres on foot from everywhere to a corner of the network. */
  field(node: number) {
    const far = new Float64Array(this.points.length).fill(Infinity), todo = [node];
    far[node] = 0;
    for (let i = 0; i < todo.length; i++) for (const w of this.ways[todo[i]]) if (far[todo[i]] + w.len < far[w.to] - 1e-6) { far[w.to] = far[todo[i]] + w.len; todo.push(w.to); }
    return far;
  }
  /** Out of sight at the last frame. */
  hidden(x: number, y: number) { return !this.frustum.intersectsSphere(S.set(A.set(x, this.surface(x, y) + 1, -y), 3)); }
  /** A corner between `least` and `most` metres from the goal, out of sight. */
  hiddenStart(far: Float64Array, least: number, most: number) {
    const fit: number[] = [];
    far.forEach((d, i) => { if (d > least && d < most) fit.push(i); });
    for (let n = 0; n < 12 && fit.length; n++) { const i = fit[Math.floor(Math.random() * fit.length)]; if (this.hidden(...this.points[i])) return i; }
    return -1;
  }
  /** Walk with the others from a corner: to the goal, or anywhere. */
  guest(p: Person, from: number, bound: Party['bound'] | null): Party {
    const ways = this.ways[from], w = bound ? ways.reduce((a, b) => (bound.far[b.to] < bound.far[a.to] ? b : a)) : ways[Math.floor(Math.random() * ways.length)], pace = 1.38 * (.92 + Math.random() * .18);
    const s: Party = { home: false, rank: 0, company: [], people: [p], dog: null, pram: 0, kidSide: 1, a: from, b: w.to, t: 0, right: 0, aim: 0, taste: Math.random(), x: 0, y: 0, hx: 1, hy: 0, v: bound ? pace : p.speed, pace, stop: Infinity, checked: 0, owed: 0, tick: 0, guest: true, bound };
    const { x, y } = p;
    this.settle(s);
    if (!bound) { s.x = x; s.y = y; s.hx = Math.sin(p.yaw); s.hy = -Math.cos(p.yaw); } else { p.x = s.x; p.y = s.y; p.z = p.lift = this.surface(s.x, s.y); p.yaw = Math.atan2(s.hx, -s.hy); }
    this.guests.push(s);
    return s;
  }
  dismiss(s: Party) { const i = this.guests.indexOf(s); if (i >= 0) this.guests.splice(i, 1); }
  /** Take back the figure of someone who is gone. */
  release(p: Person) { if (p.fig) { this.wardrobe.give(p.fig); p.fig = null; } }

  // ------------------------------------------------------------------ walking
  private slot(s: Party, ahead: number, right: number): [number, number] { return [s.x + s.hx * ahead + s.hy * right, s.y + s.hy * ahead - s.hx * right]; }
  private way(s: Party) { return this.ways[s.a].find((w) => w.to === s.b)!; }
  private next(s: Party) {
    const from = this.points[s.a], at = this.points[s.b], ways = this.ways[s.b], l = Math.hypot(at[0] - from[0], at[1] - from[1]) || 1;
    let best = s.a, score = -Infinity;
    if (s.bound) { const { far } = s.bound; best = ways.reduce((p, q) => (far[q.to] < far[p.to] ? q : p)).to; } else for (const w of ways) {
      if (w.to === s.a) continue;
      const to = this.points[w.to], ahead = ((to[0] - at[0]) * (at[0] - from[0]) + (to[1] - at[1]) * (at[1] - from[1])) / (w.len || 1) / l;
      const dead = this.ways[w.to].length < 2 ? 3 : 0, away = !s.guest && this.inHome[w.to] !== s.home ? 6 : 0;
      const v = ahead * 0.6 + Math.random() * 1.8 - dead - away - (w.kind === 'crossing' ? 0.5 : 0);
      if (v > score && away === 0) { score = v; best = w.to; }
    }
    s.a = s.b; s.b = best; s.t = 0;
  }
  /** The point the party is heading for: along its line, and to the right of it. */
  private carrot(s: Party, right = s.right): [number, number] {
    const [ax, ay] = this.points[s.a], [bx, by] = this.points[s.b], l = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / l, uy = (by - ay) / l;
    return [ax + ux * s.t + uy * right, ay + uy * s.t - ux * right];
  }
  /** Keep right, but step round trees, benches, walls, other people and you. */
  private steer(s: Party, player: { x: number; y: number } | null) {
    const { half } = this.way(s), like = Math.min(half, 0.25 + s.taste * Math.max(0.2, half - 0.3)), wide = s.company.includes('kid') || s.dog ? 0.62 : s.bot ? 0.5 : 0.42;
    let best = Infinity;
    for (let r = -half; r <= half + 0.01; r += Math.max(0.1, half / 4)) {
      const [x, y] = this.carrot(s, r);
      let cost = Math.abs(r - like) * 0.5 + Math.abs(r - s.aim) * 0.25;
      const gx = Math.floor(x / 4), gy = Math.floor(y / 4);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of this.things.get(`${gx + i},${gy + j}`) ?? []) cost += Math.max(0, o.r + wide - Math.hypot(o.x - x, o.y - y)) * 9;
      const [dx, dy] = [s.hy * wide, -s.hx * wide];
      if (!this.open(x + dx, y + dy)) cost += 4;
      if (!this.open(x - dx, y - dy)) cost += 4;
      for (const o of this.near) if (o !== s && Math.abs(o.x - x) < 3 && Math.abs(o.y - y) < 3) cost += Math.max(0, 1.25 - Math.hypot(o.x - x, o.y - y)) * 4;
      if (player) cost += Math.max(0, 1.3 - Math.hypot(player.x - x, player.y - y)) * 5;
      if (cost < best) { best = cost; s.aim = r; }
    }
  }
  private walk(s: Party, dt: number, player: { x: number; y: number } | null) {
    for (let i = 0; i < 14; i++) {
      const [x, y] = this.carrot(s);
      if (Math.hypot(x - s.x, y - s.y) >= LEAD) break;
      s.t += 0.2;
      if (s.t < this.way(s).len) continue;
      if (s.bound && s.b === s.bound.node) { s.bound.done = true; break; }
      const before = this.way(s).kind;
      this.next(s);
      const w = this.way(s);
      if (s.bot && w.kind === 'crossing' && before !== 'crossing') s.bot.wait = 1.5 + Math.random() * 2; // look both ways
      s.right = Math.max(-w.half, Math.min(w.half, s.right));
    }
    if ((s.checked -= dt) < 0) { s.checked = 0.22; this.steer(s, player); }
    s.right += (s.aim - s.right) * Math.min(1, dt * 1.7);
    const [cx, cy] = this.carrot(s), want = Math.atan2(cy - s.y, cx - s.x), have = Math.atan2(s.hy, s.hx), off = turn(want - have);
    const face = have + Math.max(-2.6 * dt, Math.min(2.6 * dt, off));
    s.hx = Math.cos(face); s.hy = Math.sin(face);
    // stand still for you, or for the dog
    let go = s.pace * Math.max(0.15, Math.cos(Math.min(1.4, Math.abs(off))));
    if (player) { const ax = player.x - s.x, ay = player.y - s.y, d = Math.hypot(ax, ay), reach = s.company[0] === 'pig' ? 3.2 : s.company.includes('stroller') ? 2 : 1.1; if (d < reach && (ax * s.hx + ay * s.hy) / (d || 1) > 0.8) go = 0; }
    const b = s.bot;
    if (b) {
      if (b.wait > 0) { b.wait -= dt; go = 0; }
      // hang back behind people, or let them by
      for (const o of this.near) if (o !== s) { const ax = o.x - s.x, ay = o.y - s.y, d = Math.hypot(ax, ay); if (d < 1.7 && (ax * s.hx + ay * s.hy) / (d || 1) > 0.75) go = Math.min(go, 0.45); }
    }
    // look first, and wait at the curb; once out in the street keep going
    if (this.safe && this.way(s).kind === 'crossing' && this.over(s) < CURB && !this.safe(...this.points[s.a], ...this.points[s.b])) go = 0;
    // nor walk into the side of a car
    if (this.car && this.way(s).kind === 'crossing' && [0.5, 1, 1.5].some((d) => this.car!(...this.slot(s, d, 0), s.people.length > 1 || s.dog ? 0.75 : 0.35))) go = 0;
    s.stop -= dt;
    if (s.stop < 0 && this.way(s).kind !== 'crossing') { if (s.stop > -(s.dog ? 5 : 2.5)) go = s.dog || s.company.length ? 0 : go; else s.stop = 40 + Math.random() * 80; }
    s.v += Math.max(-3 * dt, Math.min(1.6 * dt, go - s.v));
    s.x += s.hx * s.v * dt; s.y += s.hy * s.v * dt;
  }
  /** Set everyone in the party around its middle. */
  private place(s: Party, dt: number) {
    const yaw = Math.atan2(s.hx, -s.hy), fresh = s.tick++ % 3 === 0;
    if (s.bot) return this.roll4(s, s.bot, dt, fresh);
    const put = (p: { x: number; y: number; z: number }, x: number, y: number) => { p.x = x; p.y = y; const lift = p as Person; if (fresh || !(lift.lift > -99)) lift.lift = this.surface(x, y); p.z = Math.abs(lift.lift - p.z) > 1 ? lift.lift : p.z + (lift.lift - p.z) * Math.min(1, dt * 14); };
    s.people.forEach((p, i) => {
      const [x, y] = i === 0 ? [s.x, s.y] : p.kid ? this.slot(s, 0.06, s.kidSide * 0.5) : this.slot(s, -0.08, (s.dog ? -s.dog.side : 1) * 0.72);
      put(p, x, y);
      p.yaw = yaw; p.speed = s.v; p.phase += s.v * dt * (p.kid ? 7 : 4.3);
    });
    const d = s.dog;
    if (!d) return;
    d.roam += dt;
    const nose = s.company.includes('stroller') ? 0.35 : 0.85, idle = s.v < 0.2;
    let beside = d.side * (.52 + Math.sin(d.roam * .37) * .14);
    if (s.company[0] === 'pig') { const edge = this.way(s).half + .12; beside = Math.max(-edge - s.right, Math.min(edge - s.right, beside)); } // off the curb and the parked cars
    const [tx, ty] = this.slot(s, nose + Math.sin(d.roam * 0.6) * 0.28 + (idle ? Math.sin(d.roam * 1.1) * 0.3 : 0), beside);
    const dx = tx - d.x, dy = ty - d.y, gap = Math.hypot(dx, dy);
    if (gap > 4) { d.x = tx; d.y = ty; }
    const v = Math.min(gap * 3.2, s.pace * 2);
    const step = Math.min(gap, v * dt);
    if (gap > 1e-4) { d.x += dx / gap * step; d.y += dy / gap * step; }
    d.speed += (v - d.speed) * Math.min(1, dt * 6);
    const want = d.speed > 0.35 && gap > 0.05 ? Math.atan2(dx * 0.6 + s.hx * gap, -(dy * 0.6 + s.hy * gap)) : yaw + Math.sin(d.roam * 0.5) * 0.7;
    d.yaw += turn(want - d.yaw) * Math.min(1, dt * 5);
    put(d, d.x, d.y);
    d.phase += (d.speed * dt * Math.PI * 2) / (1.9 * this.kit.breeds[d.breed].hip);
  }

  /** Set a robot on its wheels, tilted with the ground. */
  private roll4(s: Party, b: Bot, dt: number, fresh: boolean) {
    if (fresh || Number.isNaN(b.front)) [b.front, b.back] = [WHEEL.z, -WHEEL.z].map((d) => this.surface(...this.slot(s, d, 0)));
    const z = (b.front + b.back) / 2, k = Math.abs(z - b.z) > 1 ? 1 : Math.min(1, dt * 12);
    b.z += (z - b.z) * k;
    b.pitch += (Math.atan2(b.front - b.back, 2 * WHEEL.z) - b.pitch) * k;
    b.phase += s.v * dt / WHEEL.r;
    if ((b.blink -= dt) < -0.14) b.blink = 1.5 + Math.random() * 4;
  }

  // ------------------------------------------------------------------ drawing
  private build() {
    const mat = lampLit(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }));
    const many = (g: T.BufferGeometry, n: number, name: string, material: T.Material = mat) => {
      const m = new T.InstancedMesh(g, material, n);
      m.name = name; m.count = 0; m.frustumCulled = false; m.castShadow = material === mat; m.receiveShadow = true;
      m.setColorAt(0, new T.Color(1, 1, 1));
      this.group.add(m);
      return m;
    };
    const dogs = [...breeds(), ...pigs()], far = farFigure(), robot = robotParts();
    // the same kind of material throughout, so that robots need no shader of their own
    const shell = mat.clone(), glow = mat.clone();
    shell.roughness = 0.42;
    glow.emissive.set(0xffe9ac); glow.emissiveIntensity = 0.75;
    const bots = [many(robot.body, 40, 'robots', shell), many(robot.wheel, 160, 'robot-wheels', shell), many(robot.open, 40, 'robot-eyes', glow), many(robot.shut, 40, 'robot-blinks', glow)];
    bots[0].castShadow = bots[1].castShadow = true;
    const shade = many(contactPlane(1, 1, 0.022), 160, 'walker-shade', contactMaterial(contactTexture(1, 0.05, 1), 0.6));
    shade.receiveShadow = false;
    return {
      breeds: dogs, bodies: dogs.map((b) => many(b.body, b.own ? 1 : 90, `dog-${b.name}`)), legs: many(dogLeg(), 900, 'dog-legs'), tails: many(dogTail(), 220, 'dog-tails'),
      top: many(far.top, 300, 'far-tops'), leg: many(far.leg, 600, 'far-legs'), head: many(far.head, 300, 'far-heads'), shade, bots,
      leash: many(new T.CylinderGeometry(0.0055, 0.0055, 1, 5).translate(0, 0.5, 0).setAttribute('color', new T.Float32BufferAttribute(new Float32Array(200 * 3).fill(1), 3)), 500, 'leashes'),
      brolly: many(umbrella(), 120, 'umbrellas'),
      pram: null as { canvas: T.InstancedMesh; frame: T.InstancedMesh } | null, many,
    };
  }
  private add(m: T.InstancedMesh, matrix: T.Matrix4, colour?: number) {
    if (m.count >= m.instanceMatrix.count) return;
    m.setMatrixAt(m.count, matrix);
    if (colour !== undefined) m.setColorAt(m.count, C.set(colour));
    m.count++;
  }
  /** The nearest people get a face; the rest are plain figures. */
  private choose(eye: T.Vector3, ahead: T.Vector3, people: Person[]) {
    for (const p of people) {
      const dx = p.x - eye.x, dz = -p.y - eye.z, d = Math.hypot(dx, p.z + 1 - eye.y, dz);
      p.far = d * (d > 6 && (dx * ahead.x + dz * ahead.z) / d < 0.2 ? 2.4 : 1) * (p.fig ? 0.85 : 1);
    }
    const chosen = new Set(people.filter((p) => p.far < 62 && this.wardrobe.has(p.look)).sort((a, b) => a.far - b.far).slice(0, this.cap));
    for (const s of this.everyone()) if (s.fig && !chosen.has(s)) { this.wardrobe.give(s.fig); s.fig = null; }
    for (const p of chosen) {
      if (p.fig) continue;
      p.fig = this.wardrobe.take(p.look, p.wash);
      if (!p.fig.root.parent) this.group.add(p.fig.root);
      p.fig.root.rotation.y = p.yaw;
      p.fig.set(p.pose);
    }
  }
  private *everyone() { for (const s of this.parties) yield* s.people; for (const s of this.seated) yield s.person; yield* this.also(); }

  /** Loads the people. The rest of the model works without them. */
  load() {
    return this.wardrobe.load().then(() => { const p = this.wardrobe.pram; if (p && !this.kit.pram) this.kit.pram = { canvas: this.kit.many(p.canvas, 90, 'pram-canvas'), frame: this.kit.many(p.frame, 90, 'pram-frames') }; this.sorted = 0; });
  }
  hourly = 1;
  /** `eye` is the camera; people are kept walking around (x, y). */
  update(dt: number, camera: T.PerspectiveCamera, x: number, y: number, minutes: number, on: boolean, player: { x: number; y: number } | null) {
    const eye = camera.position;
    this.group.visible = on && eye.y < 260;
    if (!this.group.visible) return;
    dt = Math.min(dt, 0.1);
    const h = (minutes / 60) % 24, i = Math.floor(h), f = h - i;
    this.hourly = (HOURS[i] * (1 - f) + HOURS[(i + 1) % 24] * f) * (1 - 0.6 * ENV.uWet.value) * (1 - 0.35 * ENV.uSnow.value);
    this.working = h >= this.shift[0] && h < this.shift[1];
    const wide = this.range + 25, about = [...this.parties, ...this.robots, ...this.guests].filter((s) => (s.bot ? this.working : s.company[0] === 'pig' ? this.pigsOut(minutes) : s.rank < this.hourly) && Math.abs(s.x - x) < wide && Math.abs(s.y - y) < wide), close = (s: Party) => Math.abs(s.x - x) < CLOSE && Math.abs(s.y - y) < CLOSE;
    this.near = about.filter(close);
    this.about = about;
    this.frame++;
    about.forEach((s, i) => {
      s.owed += dt;
      if (close(s) || (i + this.frame) % 4 === 0) { this.walk(s, Math.min(s.owed, 0.4), player); this.place(s, Math.min(s.owed, 0.4)); s.owed = 0; }
    });
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const shown = about.filter((s) => Math.hypot(s.x - eye.x, s.y + eye.z) < this.range), seats = this.seated.filter((s) => s.out() && Math.hypot(s.person.x - eye.x, s.person.y + eye.z) < this.range).map((s) => s.person);
    const people = [...shown.flatMap((s) => s.people), ...seats, ...this.extra()];
    if (performance.now() - this.sorted > 280) { this.sorted = performance.now(); this.choose(eye, camera.getWorldDirection(A), people); }
    for (const m of this.meshes()) m.count = 0;
    for (const p of people) this.draw(p, dt);
    for (const p of this.everyoneRigged(people)) p.fig!.root.visible = false;
    for (const s of shown) if (s.bot) this.robot(s, s.bot, dt, player); else { this.company(s); if (ENV.rain.value > .15) this.shelter(s); }
    for (const m of this.meshes()) { m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  /** Metres past the start of the stretch being walked. */
  private over(s: Party) { const [px, py] = this.points[s.a], [qx, qy] = this.points[s.b]; return ((s.x - px) * (qx - px) + (s.y - py) * (qy - py)) / (Math.hypot(qx - px, qy - py) || 1); }
  /** People and robots on a crossing, whom cars let pass, and where they will be in a moment (`soon`). */
  crossers(): { x: number; y: number; soon?: boolean }[] {
    if (!this.group.visible) return [];
    return this.about.filter((s) => this.way(s).kind === 'crossing' && (s.v > .1 || this.over(s) > CURB - .2)).flatMap((s) => {
      const left = this.way(s).len - this.over(s), next = [1.3, 2.6, 3.9].filter((d) => s.v > 0.1 && d < left).map((d) => { const [x, y] = this.slot(s, d, 0); return { x, y, soon: true }; });
      return [s, ...s.people.slice(1), ...(s.dog ? [s.dog] : []), ...next];
    });
  }
  /** Rigs whose owner has left the view since the last choice. */
  private *everyoneRigged(shown: Person[]) { const s = new Set(shown); for (const p of this.everyone()) if (p.fig && !s.has(p)) yield p; }
  private meshes() { const k = this.kit; return [...k.bodies, k.legs, k.tails, k.top, k.leg, k.head, k.leash, k.shade, k.brolly, ...k.bots, ...(k.pram ? [k.pram.canvas, k.pram.frame] : [])]; }

  private draw(p: Person, dt: number) {
    const k = this.kit, size = p.kid ? 0.62 : 1;
    p.shown = this.frustum.intersectsSphere(S.set(A.set(p.x, p.z + 1, -p.y), 2.6));
    if (p.fig) {
      p.fig.root.visible = p.shown;
      if (!p.shown) return;
      p.fig.root.rotation.y = p.yaw;
      p.fig.root.position.set(p.x, p.z + (p.pose === 'sit' ? p.seat - 0.86 : 0), -p.y);
      p.fig.animate(dt, p.speed, p.hold);
      p.fig.root.updateMatrixWorld(true);
    } else if (p.shown) {
      const sit = p.pose === 'sit', drop = sit ? p.seat - 0.86 : 0;
      M.makeRotationY(p.yaw).scale(A.setScalar(size)).setPosition(p.x, p.z + drop, -p.y);
      this.add(k.top, M, p.kid ? KID_TOPS[p.wash] : TOPS[p.look]);
      this.add(k.head, M, p.look === 'student' || p.look === 'medical_female' ? 0xa97a5c : 0xd8a98d);
      for (const side of [-1, 1]) {
        const swing = sit ? -1.5 : p.speed > 0.1 ? Math.sin(p.phase + (side > 0 ? Math.PI : 0)) * 0.42 : 0;
        N.makeRotationX(swing).setPosition(side * 0.09, 0.9, 0);
        this.add(k.leg, N.premultiply(M), 0x3a4152);
      }
    } else return;
    if (p.far < 45 && p.pose !== 'sit') this.add(k.shade, N.makeRotationY(p.yaw).scale(A.set(0.72 * size, 1, 0.92 * size)).setPosition(p.x, p.z, -p.y));
  }
  private robot(s: Party, b: Bot, dt: number, player: { x: number; y: number } | null) {
    if (!this.frustum.intersectsSphere(S.set(A.set(s.x, b.z + 0.7, -s.y), 1))) return;
    const [body, wheels, open, shut] = this.kit.bots, yaw = Math.atan2(s.hx, -s.hy);
    M.makeRotationFromEuler(E.set(-b.pitch, yaw, 0, 'YXZ')).setPosition(s.x, b.z, -s.y);
    this.add(body, M, 0xffffff);
    for (const x of [-1, 1]) for (const z of [-1, 1]) this.add(wheels, N.makeRotationX(b.phase).setPosition(x * WHEEL.x, WHEEL.r, z * WHEEL.z).premultiply(M), 0xffffff);
    // its eyes follow you when you are near and in front
    let look = 0;
    if (player) { const ax = player.x - s.x, ay = player.y - s.y, d = Math.hypot(ax, ay), side = (ay * s.hx - ax * s.hy) / (d || 1); if (d < 8 && ax * s.hx + ay * s.hy > 0) look = side; }
    b.gaze += (look - b.gaze) * Math.min(1, dt * 5);
    this.add(b.blink < 0 ? shut : open, N.makeTranslation(b.gaze * 0.045, 0, 0).premultiply(M), 0xffffff);
    this.add(this.kit.shade, N.makeRotationY(yaw).scale(A.set(0.95, 1, 1.25)).setPosition(s.x, b.z, -s.y));
  }
  /** Umbrellas in the rain, for grown-ups with a hand free. About one in five goes without. */
  private shelter(s: Party) {
    s.people.forEach((p, i) => {
      if (!p.shown || p.kid || p.pose !== 'walk' || (Math.floor(s.taste * 997) + i * 3) % 5 === 0) return;
      const side = (p.hold ? -p.hold : 1) as 1 | -1, right = side * .15, z = p.z + 1.24 + Math.sin(p.phase * 2) * .012;
      A.set(p.x + s.hx * .2 + s.hy * right, z, -(p.y + s.hy * .2 - s.hx * right));
      if (p.fig) p.fig.reach(side, A.clone());
      // over the head, and into the wind
      const lean = new T.Vector3(-s.hx * .19 - s.hy * right - ENV.uWind.value.x * .022, 1, s.hy * .19 - s.hx * right - ENV.uWind.value.y * .022).normalize();
      this.add(this.kit.brolly, N.compose(A, new T.Quaternion().setFromUnitVectors(T.Object3D.DEFAULT_UP, lean), new T.Vector3(1, 1, 1)), BROLLIES[(p.wash * 5 + i) % BROLLIES.length]);
    });
  }
  private company(s: Party) {
    const k = this.kit, first = s.people[0], kid = s.people.find((p) => p.kid);
    const palm = (side: 1 | -1, out: T.Vector3) => first.fig && first.shown ? first.fig.hand(side, out) : out.set(first.x + s.hy * side * 0.27, first.z + 0.84, -(first.y - s.hx * side * 0.27));
    if (kid?.fig && kid.shown) kid.fig.reach(-s.kidSide as 1 | -1, palm(s.kidSide, A.clone()));
    if (s.company.includes('stroller') && k.pram) {
      const [x, y] = this.slot(s, this.wardrobe.ahead, 0), z = this.surface(x, y);
      M.makeRotationY(first.yaw).setPosition(x, z, -y);
      this.add(k.pram.canvas, M, s.pram);
      this.add(k.pram.frame, M, 0xffffff);
      if (first.far < 45) this.add(k.shade, N.makeRotationY(first.yaw).scale(A.set(0.86, 1, 1.25)).setPosition(x, z, -y));
    }
    const d = s.dog;
    if (!d || !this.frustum.intersectsSphere(S.set(A.set(d.x, d.z + 0.4, -d.y), 1.5))) return;
    const b = k.breeds[d.breed], coat = b.coats[d.coat % b.coats.length], stir = Math.min(1, d.speed / 0.6);
    // pigs waddle, and root about when they stand
    if (b.own) M.makeRotationFromEuler(E.set((1 - stir) * .05 * (1 + Math.sin(d.roam * 2.3)), d.yaw, Math.sin(d.phase) * .05 * stir, 'YXZ')); else M.makeRotationY(d.yaw);
    M.setPosition(d.x, d.z + Math.abs(Math.sin(d.phase)) * 0.012 * stir, -d.y);
    this.add(k.bodies[d.breed], M, b.own ? 0xffffff : coat);
    b.legs.forEach(([x, y, z], i) => {
      N.makeRotationX(Math.sin(d.phase + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.48 * stir).scale(A.set(b.thick, b.hip, b.thick)).setPosition(x, y, z);
      this.add(k.legs, N.premultiply(M), coat);
    });
    if (b.tail) { N.makeRotationY(Math.sin(d.roam * (stir > 0.5 ? 7 : 12)) * 0.45).scale(A.setScalar(b.tailSize)).setPosition(...b.tail); this.add(k.tails, N.premultiply(M), coat); }
    if (first.far < 45) this.add(k.shade, N.makeRotationY(d.yaw).scale(A.set(b.hip * (b.own ? 2.2 : 1.1), 1, b.hip * (b.own ? 4.4 : 2.4))).setPosition(d.x, d.z, -d.y));
    if (first.far > 90) return;
    // a leash that hangs a little
    const from = palm((first.hold && !kid ? first.hold : d.side) as 1 | -1, new T.Vector3()), to = new T.Vector3(...b.collar).applyMatrix4(M), last = from.clone(), at = new T.Vector3(), parts = 6;
    for (let i = 1; i <= parts; i++) {
      const t = i / parts;
      at.lerpVectors(from, to, t).y -= Math.sin(t * Math.PI) * 0.09;
      const len = at.distanceTo(last);
      N.compose(last, Q.setFromUnitVectors(UP, B.subVectors(at, last).normalize()), A.set(1, len, 1));
      this.add(k.leash, N, d.coat % 2 ? 0x8c2f2b : 0x26282c);
      last.copy(at);
    }
  }

  /** Test hook: let `seconds` pass around (x, y) and report anyone who ends up in a wall, in the water or stuck. */
  rehearse(seconds: number, x: number, y: number, step = 0.05, around = 85) {
    const near = this.parties.filter((s) => s.rank < this.hourly && Math.abs(s.x - x) < around && Math.abs(s.y - y) < around), from = near.map((s) => [s.x, s.y]), gone = near.map(() => 0);
    let shut = 0, seen = 0;
    this.near = near;
    for (let t = 0, n = 0; t < seconds; t += step, n++) for (const s of near) {
      const [px, py] = [s.x, s.y];
      this.walk(s, step, null); this.place(s, step);
      gone[near.indexOf(s)] += Math.hypot(s.x - px, s.y - py);
      if (n % 20 === 0) for (const p of s.people) { seen++; if (!this.open(p.x, p.y)) shut++; }
    }
    return { parties: near.length, seen, shut, stuck: gone.filter((g) => g < seconds * 0.35).length, slowest: Math.min(...gone), moved: near.filter((s, i) => Math.hypot(s.x - from[i][0], s.y - from[i][1]) > 3).length };
  }

  /** Test hook: let the robots work for `seconds`, and report any that hit a wall, leave the area or get stuck. */
  patrol(seconds: number, step = 0.1) {
    const from = this.robots.map((s) => [s.x, s.y]), far = this.robots.map(() => 0);
    let shut = 0, off = 0, seen = 0;
    this.near = this.robots;
    for (let t = 0, n = 0; t < seconds; t += step, n++) this.robots.forEach((s, i) => {
      this.walk(s, step, null); this.place(s, step);
      if (n % 10) return;
      seen++; far[i] = Math.max(far[i], Math.hypot(s.x - from[i][0], s.y - from[i][1]));
      if (!this.open(s.x, s.y)) shut++;
      if (!inPolygon([this.life.ring], s.x, s.y)) off++;
    });
    return { robots: this.robots.length, seen, shut, off, least: Math.min(...far) };
  }

  /** How many are out near a place and what they have with them. */
  stats(home = true) {
    const out = this.parties.filter((s) => s.home === home && s.rank < this.hourly);
    return { parties: out.length, all: this.parties.length, withCompany: out.filter((s) => s.company.length).length, dogs: out.filter((s) => s.dog).length, strollers: out.filter((s) => s.company.includes('stroller')).length, kids: out.filter((s) => s.company.includes('kid')).length, faces: [...this.everyone()].filter((p) => p.fig).length };
  }
}
const A = new T.Vector3(), B = new T.Vector3(), M = new T.Matrix4(), N = new T.Matrix4(), Q = new T.Quaternion(), S = new T.Sphere(), C = new T.Color(), UP = new T.Vector3(0, 1, 0), E = new T.Euler();
