// People who use the Light Rail: they walk to a platform, wait near a door, let others off, get on, and get off
// further along. ILLUSTRATIVE, like the trams and everyone else out walking: nobody is real, and how many there
// are is made up. Tracks, platforms and sidewalks are the mapped ones, and so are the ways between them.
// src/pedestrians.ts draws them, and walks them along the sidewalks as its guests.
import type { World } from './data';
import { inPolygon } from './land';
import type { Party, Pedestrians, Person } from './pedestrians';
import { DOORS, SLOPE, type Trams } from './transit';

type Point = [number, number];
type Ground = (x: number, y: number) => number;
/** Where one direction of travel is boarded at one stop. */
interface Bay {
  halt: string; run: number; stop: number; last: boolean;
  /** a point s metres along the track and `out` metres from its middle, towards the platform */
  at: (s: number, out: number) => Point;
  /** facing the track */ yaw: number; ring: number[]; edge: number;
  /** places to stand, each near a door */ slots: { x: number; y: number; door: number; by: Rider | null }[];
  /** the ways off: from the end of the platform to the sidewalk network */ ends: { foot: Point; node: number; far: Float64Array }[];
  busy: number; due: number[];
}
type Stage = 'come' | 'walk' | 'wait' | 'board' | 'in' | 'ride' | 'out' | 'leave';
interface Rider {
  p: Person; stage: Stage; bay: Bay | null; run: number; /** index of the stop to get off at */ off: number;
  path: Point[]; /** the leg over the street, by how many points are left in the path */ street: number; hold: number; slot: number; door: number; seat: number;
  party: Party | null; end: number; stuck: number; /** position inside the first car */ u: number; v: number; inner: Point[];
}

const NEAR = 190, FAR = 240, PACE = 1.35;
/** Seats in the first car, clear of the two a passenger can take. */
const SEATS: Point[] = [[-5.2, .85], [-5.2, -.85], [-4.1, .85], [-4.1, -.85], [-1.3, .85], [-1.3, -.85], [-.2, .85]];
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Nose of the tram to each door. */
const NOSE = DOORS.map((d) => d.back);

export class Riders {
  bays: Bay[] = [];
  list: Rider[] = [];
  counts = { on: 0, off: 0 };
  private awake = new Set<string>();
  private here: (string | null)[] = [];

  constructor(world: World, private trams: Trams, private people: Pedestrians, private surface: Ground) {
    const rings = world.transit.platforms.map((p) => p.c), fields = new Map<number, Float64Array>();
    trams.lines().forEach((line, run) => line.stops.forEach((stop, i) => {
      const mid = stop.s - 14, frame = (s: number) => { const [x, y] = line.at(s), [p, q] = line.at(s + .5), [a, b] = line.at(s - .5), l = Math.hypot(p - a, q - b) || 1; return { x, y, hx: (p - a) / l, hy: (q - b) / l }; };
      let best: { side: number; ring: number[]; edge: number; wide: number } | null = null;
      for (const side of [1, -1]) {
        const f = frame(mid), to = (o: number): Point => [f.x - f.hy * side * o, f.y + f.hx * side * o], ring = rings.find((r) => inPolygon([r], ...to(2.1)));
        if (!ring) continue;
        let edge = 2.1, wide = 2.1;
        while (inPolygon([ring], ...to(edge - .05)) && edge > 1) edge -= .05;
        while (inPolygon([ring], ...to(wide + .05)) && wide < 9) wide += .05;
        if (!best || wide - edge > best.wide) best = { side, ring, edge, wide: wide - edge };
      }
      if (!best) return;
      const { side, ring, edge, wide } = best, at = (s: number, out: number): Point => { const f = frame(s); return [f.x - f.hy * side * out, f.y + f.hx * side * out]; };
      const lane = edge + .6, on = (q: Point) => inPolygon([ring], ...q), f = frame(mid);
      const slots: Bay['slots'] = [];
      NOSE.forEach((back, door) => { for (const ds of [-1.2, 1.3, -2.1, 2.2]) for (const out of wide > 5 ? [1.1, 1.75] : [1.1]) { const q = at(stop.s - back + ds, edge + out); if (on(q) && on(at(stop.s - back + ds - SLOPE, lane)) && on(at(stop.s - back + ds + SLOPE, lane))) slots.push({ x: q[0], y: q[1], door, by: null }); } });
      const ends: Bay['ends'] = [];
      for (const dir of [1, -1]) {
        let s = mid;
        while (on(at(s + dir * .5, lane)) && Math.abs(s - mid) < 60) s += dir * .5;
        const foot = at(s, lane), node = people.access(...foot, 34);
        if (node < 0) continue;
        if (!fields.has(node)) fields.set(node, people.field(node));
        ends.push({ foot, node, far: fields.get(node)! });
      }
      if (!ends.length || !slots.length) return;
      this.bays.push({ halt: stop.halt.id, run, stop: i, last: i === line.stops.length - 1, at, yaw: Math.atan2(f.hy * side, f.hx * side), ring, edge, slots, ends, busy: 2 + ((i * 5 + run * 3) % 4), due: [] });
    }));
    this.here = trams.lines().map(() => null);
    trams.lines().forEach((_, run) => { for (let i = 0; i < 4; i++) this.embark(run); });
    people.extra = () => this.shown();
    people.also = () => this.list.map((r) => r.p);
  }

  /** Someone already on board, from a stop nobody is watching. */
  private embark(run: number) {
    const later = this.trams.lines()[run].stops.map((s, i) => ({ s, i })).filter(({ s }) => s.s > this.trams.lines()[run].s + 1);
    if (!later.length || this.list.filter((r) => r.run === run && r.stage === 'ride').length > 14) return;
    const r = this.rider(run, null);
    r.stage = 'ride'; r.off = later[Math.floor(Math.random() * later.length)].i;
    r.door = Math.random() < .5 ? 0 : 2 + Math.floor(Math.random() * 2);
    r.seat = r.door < 2 ? this.free(run) : -1;
    if (r.seat < 0) r.door = 2 + Math.floor(Math.random() * 2);
    else [r.u, r.v] = SEATS[r.seat];
  }
  private rider(run: number, bay: Bay | null): Rider {
    const r: Rider = { p: this.people.newcomer(), stage: 'walk', bay, run, off: -1, path: [], street: -1, hold: 0, slot: -1, door: 0, seat: -1, party: null, end: 0, stuck: 0, u: 0, v: 0, inner: [] };
    this.list.push(r);
    return r;
  }
  private free(run: number) { const taken = new Set(this.list.filter((r) => r.run === run && (r.stage === 'ride' || r.stage === 'in' || r.stage === 'board')).map((r) => r.seat)), open = SEATS.map((_, i) => i).filter((i) => !taken.has(i)); return open.length ? open[Math.floor(Math.random() * open.length)] : -1; }
  private remove(r: Rider) {
    if (r.party) this.people.dismiss(r.party);
    this.people.release(r.p);
    this.vacate(r);
    this.list.splice(this.list.indexOf(r), 1);
  }
  private vacate(r: Rider) { if (r.bay && r.slot >= 0 && r.bay.slots[r.slot].by === r) r.bay.slots[r.slot].by = null; r.slot = -1; }
  /** A free place to stand, apart from the others and by the door with the shortest wait. */
  private claim(r: Rider, b: Bay) {
    const crowd = (d: number) => b.slots.filter((s) => s.by && s.door === d).length;
    let best = -1, score = Infinity;
    b.slots.forEach((s, i) => { const v = crowd(s.door) * 2 + Math.random() * 3; if (!s.by && v < score && !b.slots.some((o) => o.by && Math.hypot(o.x - s.x, o.y - s.y) < .75)) { score = v; best = i; } });
    if (best < 0) return false;
    r.slot = best; r.door = b.slots[best].door; b.slots[best].by = r;
    return true;
  }
  private want(b: Bay) { return b.last ? 0 : Math.min(6, Math.round(b.busy * this.people.hourly + (this.people.hourly > .2 ? .3 : 0))); }
  private put(p: Person, x: number, y: number) { p.x = x; p.y = y; p.z = p.lift = this.surface(x, y); }

  // ------------------------------------------------------------------ coming and going
  private wake(b: Bay) {
    for (let i = 0; i < this.want(b); i++) {
      const r = this.rider(b.run, b);
      if (!this.claim(r, b)) { this.remove(r); break; }
      const s = b.slots[r.slot];
      this.put(r.p, s.x, s.y);
      r.p.yaw = b.yaw + (Math.random() - .5); r.stage = 'wait';
    }
  }
  private sleep(b: Bay) { for (const r of [...this.list]) if (r.bay === b && r.stage !== 'ride') this.remove(r); b.due = []; }
  /** Send someone along the sidewalks to the platform, starting where you cannot see them. */
  private send(b: Bay) {
    const e = Math.floor(Math.random() * b.ends.length), end = b.ends[e], from = this.people.hiddenStart(end.far, 30, 130);
    if (from < 0) return false;
    const r = this.rider(b.run, b);
    if (!this.claim(r, b)) { this.remove(r); return true; }
    r.stage = 'come'; r.end = e;
    r.party = this.people.guest(r.p, from, { far: end.far, node: end.node, done: false });
    return true;
  }
  private arrive(run: number, halt: string) {
    const bay = this.bays.find((b) => b.run === run && b.halt === halt), line = this.trams.lines()[run], stop = line.stops.findIndex((s) => s.halt.id === halt), off = this.list.filter((r) => r.run === run && r.stage === 'ride' && (r.off <= stop || stop === line.stops.length - 1));
    if (!bay || !this.awake.has(halt)) {
      for (const r of off) this.remove(r);
      for (let i = 0; i < 2; i++) this.embark(run);
      return;
    }
    const queue = [0, 0, 0, 0];
    for (const r of off) {
      r.bay = bay; r.stage = 'out'; r.hold = .9 + queue[r.door]++ * 1.1;
      const { u } = DOORS[r.door];
      r.inner = r.door < 2 ? [[r.u, 0], [u, 0], [u, this.side(bay) * 1.1]] : [];
    }
  }
  /** Which side of the tram the platform is on: 1 is left. */
  private side(b: Bay) { const [x, y] = b.at(20, 0), [px, py] = b.at(20, 2), [qx, qy] = b.at(20.5, 0); return (qx - x) * (py - y) - (qy - y) * (px - x) > 0 ? 1 : -1; }

  /** Call each frame, after the trams have moved and before the people are drawn. (x, y) is where the viewer is. */
  update(dt: number, x: number, y: number, on: boolean) {
    if (!on) return;
    dt = Math.min(dt, .1);
    for (const b of this.bays) {
      const h = this.trams.halts.find((q) => q.id === b.halt)!, d = Math.hypot(h.x - x, h.y - y);
      if (d < NEAR && !this.awake.has(b.halt)) { this.awake.add(b.halt); for (const o of this.bays) if (o.halt === b.halt) this.wake(o); }
      else if (d > FAR && this.awake.has(b.halt)) { this.awake.delete(b.halt); for (const o of this.bays) if (o.halt === b.halt) this.sleep(o); }
    }
    this.here.forEach((was, run) => {
      const now = this.trams.call(run).here?.id ?? null;
      if (now === was) return;
      this.here[run] = now;
      if (now) this.arrive(run, now);
    });
    for (const b of this.bays) if (this.awake.has(b.halt)) {
      const short = this.want(b) - this.list.filter((r) => r.bay === b && (r.stage === 'come' || r.stage === 'walk' || r.stage === 'wait')).length;
      while (b.due.length < short) b.due.push(4 + Math.random() * 50);
      b.due = b.due.map((t) => t - dt);
      if (b.due.length && Math.min(...b.due) < 0) { const i = b.due.findIndex((t) => t < 0); if (short <= 0 || this.send(b)) b.due.splice(i, 1); else b.due[i] = 1.5; }
    }
    for (const r of [...this.list]) this.step(r, dt, x, y);
  }

  private step(r: Rider, dt: number, x: number, y: number) {
    const b = r.bay, p = r.p, at = b && this.here[r.run] === b.halt, left = at ? this.trams.left(r.run) : 0;
    if (r.stage === 'come') {
      if (!r.party!.bound!.done) { if (Math.hypot(p.x - x, p.y - y) > FAR) this.remove(r); return; }
      const end = b!.ends[r.end], slot = b!.slots[r.slot];
      this.people.dismiss(r.party!); r.party = null;
      r.stage = 'walk'; r.path = [this.people.spot(end.node), end.foot, this.beside(b!, slot), [slot.x, slot.y]]; r.street = 3;
    }
    if (r.stage === 'leave') {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d > 200 || (d > 45 && this.people.hidden(p.x, p.y))) this.remove(r);
      return;
    }
    if (r.stage === 'wait') {
      p.speed = 0;
      p.yaw += turn(b!.yaw + Math.sin(p.phase * 7) * .5 - p.yaw) * Math.min(1, dt * 2);
      if (!at || b!.last || left < 6.5) return;
      const queue = this.list.filter((o) => o !== r && o.bay === b && o.door === r.door && (o.stage === 'out' || o.stage === 'board')).length;
      r.stage = 'board'; r.hold = 1.6 + queue * 1.1 + Math.random() * .4;
      const s = this.trams.lines()[r.run].stops[b!.stop].s - NOSE[r.door];
      r.path = [b!.at(s, b!.edge + .35), b!.at(s, .85)]; r.street = -1;
      r.seat = r.door < 2 ? this.free(r.run) : -1;
      this.vacate(r);
    }
    if (r.stage === 'board') {
      // too late: stand back and wait for the next one
      if (!at || (left < 1.5 && r.path.length > 1)) {
        r.stage = 'walk'; r.seat = -1; r.hold = 0;
        if (this.claim(r, b!)) { const s = b!.slots[r.slot]; r.path = [[s.x, s.y]]; } else this.away(r);
        return;
      }
      if ((r.hold -= dt) > 0) { p.speed = 0; return; }
      if (!this.go(r, dt, x, y)) return;
      this.counts.on++;
      const stops = this.trams.lines()[r.run].stops.length, next = b!.stop + 1;
      r.off = next + Math.floor(Math.random() * (stops - next));
      if (r.door < 2 && r.seat >= 0) { const { u } = DOORS[r.door], [su, sv] = SEATS[r.seat]; r.stage = 'in'; r.u = u; r.v = this.side(b!) * .85; r.inner = [[u, 0], [su, 0], [su, sv]]; }
      else { r.stage = 'ride'; if (r.door < 2) r.door += 2; }
      r.bay = null;
      return;
    }
    if (r.stage === 'in') { if (this.inside(r, dt)) r.stage = 'ride'; return; }
    if (r.stage === 'ride') { p.speed = 0; return; }
    if (r.stage === 'out') {
      // the tram left first: get off at the next stop instead
      if (!at) { r.stage = 'ride'; r.off = Math.min(b!.stop + 1, this.trams.lines()[r.run].stops.length - 1); r.bay = null; if (r.seat >= 0) [r.u, r.v] = SEATS[r.seat]; return; }
      if ((r.hold -= dt) > 0) return;
      if (r.inner.length && !this.inside(r, dt)) return;
      const s = this.trams.lines()[r.run].stops[b!.stop].s - NOSE[r.door], from = b!.at(s, 1);
      this.put(p, ...from); p.z = p.lift = this.surface(...b!.at(s, b!.edge + .3)); p.yaw = b!.yaw + Math.PI; p.speed = .6;
      r.seat = -1; r.path = [b!.at(s, b!.edge + .45)];
      this.counts.off++;
      this.away(r);
    }
    if (r.stage === 'walk' && this.go(r, dt, x, y)) {
      if (r.slot >= 0) { r.stage = 'wait'; return; }
      r.stage = 'leave';
      r.party = this.people.guest(p, b!.ends[r.end].node, null);
    }
  }
  /** Off the platform and on to the sidewalk. */
  private away(r: Rider) {
    const b = r.bay!, e = Math.floor(Math.random() * b.ends.length), end = b.ends[e];
    r.stage = 'walk'; r.end = e; r.path.push(end.foot, this.people.spot(end.node)); r.street = 1;
  }
  /** The clear lane along the platform's edge, level with a place to stand. */
  private beside(b: Bay, s: { x: number; y: number }): Point { return [s.x + Math.sin(b.yaw) * .5, s.y - Math.cos(b.yaw) * .5]; }

  /** Walk on along the path, round other people. True at its end. */
  private go(r: Rider, dt: number, x: number, y: number): boolean {
    const p = r.p, b = r.bay!;
    while (r.path.length && Math.hypot(r.path[0][0] - p.x, r.path[0][1] - p.y) < (r.path.length > 1 ? .3 : .12)) { r.path.shift(); r.stuck = 0; }
    if (!r.path.length) { p.speed = 0; return true; }
    const [tx, ty] = r.path[0], dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1, crossing = r.path.length === r.street;
    let want = Math.min(PACE, .4 + d * 1.5);
    // look before stepping out
    if (crossing && r.stuck === 0 && this.people.safe && !this.people.safe(p.x, p.y, tx, ty)) want = 0;
    else r.stuck += dt;
    p.speed += Math.max(-4 * dt, Math.min(2.5 * dt, want - p.speed));
    let mx = dx / d * p.speed * dt, my = dy / d * p.speed * dt;
    if (r.stuck < 9 && want) for (const o of [...this.list.filter((o) => o !== r && o.bay === b && o.stage !== 'come' && o.stage !== 'out').map((o) => o.p), { x, y }]) {
      const ox = p.x - o.x, oy = p.y - o.y, q = Math.hypot(ox, oy);
      if (q > .75 || q < 1e-3 || ox * dx + oy * dy > .2 * d) continue;
      // step to the side they are not on
      const side = dx * oy - dy * ox >= 0 ? 1 : -1, k = (.75 - q) * 2.4 * dt;
      mx += -dy / d * side * k; my += dx / d * side * k;
    }
    const nx = p.x + mx, ny = p.y + my, kept = !inPolygon([b.ring], p.x, p.y) || crossing || r.stage === 'board' || inPolygon([b.ring], nx, ny);
    p.x = kept ? nx : p.x + dx / d * p.speed * dt; p.y = kept ? ny : p.y + dy / d * p.speed * dt;
    if (p.speed > .05) p.yaw += turn(Math.atan2(dx, -dy) - p.yaw) * Math.min(1, dt * 7);
    p.phase += p.speed * dt * 4.3;
    p.lift = r.stage === 'board' && r.path.length === 1 ? p.z : this.surface(p.x, p.y);
    p.z += (p.lift - p.z) * Math.min(1, dt * 12);
    return false;
  }
  /** Walk about in the first car. True when there. */
  private inside(r: Rider, dt: number) {
    if (!r.inner.length) return true;
    const [u, v] = r.inner[0], du = u - r.u, dv = v - r.v, d = Math.hypot(du, dv), k = Math.min(d, 1.15 * dt);
    r.p.speed = 1.15; r.p.phase += k * 4.3;
    if (d > 1e-3) { r.u += du / d * k; r.v += dv / d * k; r.p.yaw = Math.atan2(du, -dv) + this.trams.body(r.run).rotation.y; }
    if (d < .05) r.inner.shift();
    return !r.inner.length;
  }

  /** Those to draw now. People in a tram are hidden by its walls, unless you are in there with them. */
  private shown(): Person[] {
    const out: Person[] = [];
    for (const r of this.list) {
      const within = r.stage === 'in' || r.stage === 'ride' || r.stage === 'out';
      if (!within) { if (r.p.pose !== 'walk') this.pose(r.p, 'walk'); if (!r.party) out.push(r.p); continue; }
      if (!this.trams.within(r.run) || r.seat < 0) continue;
      const car = this.trams.body(r.run), a = car.rotation.y, c = Math.cos(a), s = Math.sin(a), sit = r.stage === 'ride' || (r.stage === 'out' && r.hold > 0);
      r.p.x = car.position.x + r.u * c - r.v * s; r.p.y = -car.position.z + r.u * s + r.v * c; r.p.z = car.position.y + .36 + r.u * Math.tan(car.rotation.z);
      if (sit) r.p.yaw = Math.atan2(c, -s);
      r.p.seat = .46;
      if (r.p.pose !== (sit ? 'sit' : 'walk')) this.pose(r.p, sit ? 'sit' : 'walk');
      out.push(r.p);
    }
    return out;
  }
  private pose(p: Person, pose: Person['pose']) { p.pose = pose; p.fig?.set(pose); }

  /** People between a platform and the sidewalk, whom cars let pass. */
  crossing() {
    return this.list.filter((r) => r.stage === 'walk' && r.path.length === r.street && r.stuck > 0).flatMap((r) => { const [tx, ty] = r.path[0], d = Math.hypot(tx - r.p.x, ty - r.p.y) || 1; return [{ x: r.p.x, y: r.p.y }, ...[1.3, 2.6, 3.9].filter((q) => q < d).map((q) => ({ x: r.p.x + (tx - r.p.x) / d * q, y: r.p.y + (ty - r.p.y) / d * q, soon: true }))]; });
  }

  /** Test hook. */
  stats() {
    const n = (s: Stage) => this.list.filter((r) => r.stage === s).length;
    return { bays: this.bays.map((b) => ({ halt: b.halt, run: b.run, last: b.last, ends: b.ends.length, slots: b.slots.length, waiting: this.list.filter((r) => r.bay === b && r.stage === 'wait').length })), come: n('come'), walk: n('walk'), wait: n('wait'), board: n('board'), in: n('in'), ride: n('ride'), out: n('out'), leave: n('leave'), ...this.counts };
  }
}
