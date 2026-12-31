// Pigeons, gulls and gray squirrels. ILLUSTRATIVE: nobody has counted them. Pigeons peck about in parks and squares and
// fly off when you come close, gulls circle over the water or sit on it, and squirrels run for the nearest trunk.
// They are out by day, and most take cover from heavy rain. Shown and hidden with the people.
import * as T from 'three';
import type { World } from './data';
import { ENV, lampLit } from './env';
import { Clay } from './figures';
import { inPolygon } from './land';
import type { RoadNet } from './roadnet';

type Ground = (x: number, y: number) => number;
type P = [number, number];
interface Bird { x: number; y: number; z: number; yaw: number; tx: number; ty: number; wait: number; peck: number; tone: number; /** in the air: from, to, how far along, how high, seconds before it starts */ fly?: { a: [number, number, number]; b: [number, number, number]; t: number; time: number; up: number; late: number } }
interface Flock { spots: P[]; at: number; calm: number; birds: Bird[] }
interface Gull { cx: number; cy: number; r: number; h: number; a: number; dir: number; beat: number; afloat: boolean }
interface Squirrel { home: P; r: number; x: number; y: number; z: number; yaw: number; tx: number; ty: number; wait: number; up: number; side: number; hop: number; state: 'about' | 'run' | 'climb' | 'high' | 'down'; safe: number }

const DOWN = 78, SHY = 5.2, WARY = 6.5;
const TONES = [0x8d939b, 0x7b828c, 0xa3a7ab, 0x6b6f77, 0x9c8f88, 0xc9c7c2];
const M = new T.Matrix4(), N = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), V = new T.Vector3(), ONE = new T.Vector3(1, 1, 1), C = new T.Color();
const dice = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** A wing reaching along x from the shoulder, tapering back. `side` 1 is the bird's left. */
function wing(side: 1 | -1, span: number, chord: number, tip: number) {
  const pos: number[] = [], col: number[] = [], rows = 6, dark = new T.Color(tip), light = new T.Color(0xffffff);
  const at = (i: number, back: boolean): [number, number, number] => { const s = i / rows, c = chord * (1 - .72 * s * s); return [side * span * s, .05 * span * Math.sin(s * Math.PI), chord * .35 - s * s * chord * .55 - (back ? c : 0)]; };
  for (let i = 0; i < rows; i++) {
    const [a, b, c, d] = [at(i, false), at(i + 1, false), at(i + 1, true), at(i, true)];
    for (const [p, s] of [[a, i], [b, i + 1], [c, i + 1], [a, i], [c, i + 1], [d, i]] as const) { pos.push(...p); const q = C.copy(light).lerp(dark, s / rows > .8 ? 1 : 0); col.push(q.r, q.g, q.b); }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  return g;
}
const shapes = () => ({
  // grey body, darker head with a green neck, pink feet; the tone of each bird multiplies it
  pigeon: new Clay().ball(0, .13, 0, .062, .062, .115, 0xffffff, -.35, 0, 9).ball(0, .195, .085, .034, .05, .036, 0x5f8a78, .3, 0, 7).ball(0, .238, .102, .029, .029, .033, 0x8a93a0, 0, 0, 7)
    .limb([0, .236, .13], [0, .228, .152], .008, .003, 0x4a4a4a, 5).limb([0, .125, -.09], [0, .1, -.2], .04, .03, 0x9aa0a8, 6)
    .ball(.05, .137, -.02, .02, .042, .1, 0xc8ccd2, -.3, 0, 7).ball(-.05, .137, -.02, .02, .042, .1, 0xc8ccd2, -.3, 0, 7)
    .limb([.024, .08, 0], [.024, 0, .012], .006, .006, 0xc56a62, 4).limb([-.024, .08, 0], [-.024, 0, .012], .006, .006, 0xc56a62, 4).done(),
  flier: new Clay().ball(0, 0, 0, .055, .05, .125, 0xffffff, 0, 0, 9).ball(0, .02, .12, .028, .028, .035, 0x8a93a0, 0, 0, 7).limb([0, 0, -.1], [0, 0, -.21], .035, .05, 0x9aa0a8, 6).done(),
  wings: [wing(1, .31, .13, 0x4d525a), wing(-1, .31, .13, 0x4d525a)],
  gull: new Clay().ball(0, 0, 0, .075, .07, .21, 0xf4f4f0, 0, 0, 10).ball(0, .03, .2, .045, .045, .06, 0xffffff, 0, 0, 8).limb([0, .025, .25], [0, .012, .31], .013, .006, 0xd9a92e, 5).limb([0, 0, -.18], [0, 0, -.31], .05, .065, 0xf2f2ee, 6).done(),
  gullWings: [wing(1, .66, .17, 0x23262b), wing(-1, .66, .17, 0x23262b)],
  /** folded, on the water */
  floater: new Clay().ball(0, .05, 0, .085, .08, .22, 0xf4f4f0, .06, 0, 10).ball(0, .1, -.05, .08, .05, .2, 0xaeb4ba, .06, 0, 8).ball(0, .17, .17, .045, .048, .06, 0xffffff, 0, 0, 8).limb([0, .1, .15], [0, .16, .165], .04, .036, 0xffffff, 7).limb([0, .165, .22], [0, .152, .28], .013, .006, 0xd9a92e, 5).done(),
  running: new Clay(.004).ball(0, .075, 0, .045, .048, .1, 0x8a7f73, .08, 0, 9).ball(0, .105, .115, .03, .03, .04, 0x8a7a69, 0, 0, 8).ball(.017, .137, .103, .009, .015, .007, 0x7b6d5f, 0, 0, 5).ball(-.017, .137, .103, .009, .015, .007, 0x7b6d5f, 0, 0, 5)
    .limb([.028, .06, .07], [.03, 0, .1], .014, .009, 0x857a6e, 5).limb([-.028, .06, .07], [-.03, 0, .1], .014, .009, 0x857a6e, 5).limb([.034, .06, -.06], [.038, 0, -.03], .022, .011, 0x857a6e, 5).limb([-.034, .06, -.06], [-.038, 0, -.03], .022, .011, 0x857a6e, 5)
    .limb([0, .09, -.08], [0, .13, -.18], .022, .042, 0x857d73, 7).ball(0, .13, -.18, .042, .042, .042, 0x8d857b, 0, 0, 7).limb([0, .13, -.18], [0, .12, -.32], .042, .018, 0x948d83, 7).ball(0, .12, -.32, .019, .019, .019, 0x948d83, 0, 0, 5).done(),
  sitting: new Clay(.004).ball(0, .1, 0, .05, .085, .055, 0x8a7f73, .16, 0, 9).ball(0, .1, .028, .034, .062, .035, 0xd8d2c8, .16, 0, 7).ball(0, .2, .035, .031, .031, .041, 0x8a7a69, 0, 0, 8).ball(.018, .235, .022, .009, .016, .007, 0x7b6d5f, 0, 0, 5).ball(-.018, .235, .022, .009, .016, .007, 0x7b6d5f, 0, 0, 5)
    .limb([.03, .14, .035], [.012, .135, .078], .012, .008, 0x857a6e, 5).limb([-.03, .14, .035], [-.012, .135, .078], .012, .008, 0x857a6e, 5).ball(.036, .03, .012, .022, .03, .046, 0x857a6e, 0, 0, 6).ball(-.036, .03, .012, .022, .03, .046, 0x857a6e, 0, 0, 6)
    .limb([0, .03, -.05], [0, .1, -.11], .024, .042, 0x857d73, 7).limb([0, .1, -.11], [0, .22, -.09], .042, .04, 0x8d857b, 7).ball(0, .1, -.11, .042, .042, .042, 0x857d73, 0, 0, 7).ball(0, .225, -.09, .041, .041, .041, 0x8d857b, 0, 0, 7).limb([0, .23, -.095], [0, .262, -.14], .036, .014, 0x989187, 7).ball(0, .262, -.14, .015, .015, .015, 0x989187, 0, 0, 5).done(),
});

export class Wildlife {
  group = new T.Group();
  flocks: Flock[] = []; gulls: Gull[] = []; squirrels: Squirrel[] = [];
  private kit: Record<'pigeon' | 'flier' | 'wingL' | 'wingR' | 'gull' | 'gullL' | 'gullR' | 'floater' | 'running' | 'sitting', T.InstancedMesh>;
  private roll = dice(20261230);
  private time = 0;

  /** `free`: open ground. `roofed`: is there a building here? */
  constructor(world: World, net: RoadNet, private free: (x: number, y: number) => boolean, wet: (x: number, y: number) => boolean, private surface: Ground, private roofed: (x: number, y: number) => boolean) {
    const roll = this.roll, parks = world.landcover.filter((l) => l.kind === 'park' || l.kind === 'grass'), apart = (l: P[], p: P, d: number) => l.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > d);
    // most of them near Paulus Hook, fewer further out
    const ring = world.life?.people.ring ?? [0, 0], mid: P = [0, 1].map((k) => ring.filter((_, i) => i % 2 === k).reduce((a, v) => a + v, 0) / (ring.length / 2)) as P;
    const near = <A>(l: A[], at: (a: A) => P, east = 0) => l.map((a) => ({ a, d: Math.hypot(at(a)[0] - mid[0] - east, at(a)[1] - mid[1]) + roll() * 420 })).sort((p, q) => p.d - q.d).map((q) => q.a);
    // ground with room for a flock: in a park or beside a walk, off the middle of the walks and clear of traffic
    const open: P[] = [];
    const room = (x: number, y: number) => [[0, 0], [2.2, 0], [-2.2, 0], [0, 2.2], [0, -2.2]].every(([a, b]) => free(x + a, y + b)) && !net.nearest(x, y, 20, (q) => q.drive, (q, _, d) => d < q.halfW + 3.5) && !net.nearest(x, y, 8, (q) => !q.drive, (_, __, d) => d < 1.6);
    for (const l of parks) { const r = l.rings[0], xs = r.filter((_, i) => i % 2 === 0), ys = r.filter((_, i) => i % 2); for (let x = Math.min(...xs) + 3; x < Math.max(...xs); x += 9) for (let y = Math.min(...ys) + 3; y < Math.max(...ys); y += 9) if (inPolygon(l.rings, x, y) && room(x, y)) open.push([x, y]); }
    for (const s of net.segs) if (world.roads[s.ri].kind === 'pedestrian') for (let d = 4; d < s.len; d += 12) for (const v of [2.4, -2.4]) { const x = s.ax + s.hx * d - s.hy * v, y = s.ay + s.hy * d + s.hx * v; if (room(x, y)) open.push([x, y]); }
    const homes: P[] = [];
    for (const p of near(open, (q) => q)) {
      if (this.flocks.length >= 30) break;
      if (!apart(homes, p, 32)) continue;
      const spots = [p, ...open.filter((q) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); return d > 16 && d < 60 && this.clear(p, q); }).slice(0, 3)];
      if (spots.length < 2) continue;
      homes.push(p);
      this.flocks.push({ spots, at: 0, calm: 0, birds: Array.from({ length: 4 + Math.floor(roll() * 6) }, () => { const [x, y] = this.about(p, 2); return { x, y, z: NaN, yaw: roll() * 6.28, tx: x, ty: y, wait: roll() * 4, peck: roll() * 6, tone: TONES[Math.floor(roll() * TONES.length)] }; }) });
    }
    // over the water, within sight of the shore
    const river: P[] = [], [bx, by] = [world.meta.terrain.x0, world.meta.terrain.y0], { w, h, cell } = world.meta.terrain;
    for (let x = bx + 10; x < bx + w * cell; x += 12) for (let y = by + 10; y < by + h * cell; y += 12) if (wet(x, y) && [0, 1, 2, 3, 4, 5, 6, 7].some((i) => free(x + Math.cos(i * .785) * 26, y + Math.sin(i * .785) * 26))) river.push([x, y]);
    const taken: P[] = [];
    for (const p of near(river, (q) => q, 430)) {
      if (taken.length >= 46) break;
      if (!apart(taken, p, 26)) continue;
      const afloat = taken.length % 3 === 0, r = 9 + roll() * 17;
      if (!afloat && Array.from({ length: 16 }, (_, i) => i * .393).some((a) => this.roofed(p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r))) continue;
      taken.push(p);
      this.gulls.push({ cx: p[0], cy: p[1], r: afloat ? .8 : r, h: world.waterLevel + (afloat ? 0 : 4.5 + roll() * 12), a: roll() * 6.28, dir: roll() < .5 ? 1 : -1, beat: roll() * 9, afloat });
    }
    // squirrels each keep to one park tree
    const trees = world.trees.filter((t) => t.condition !== 'Dead' && parks.some((l) => inPolygon(l.rings, t.x, t.y)) && [0, 1, 2, 3].filter((i) => free(t.x + Math.cos(i * 1.57) * 2, t.y + Math.sin(i * 1.57) * 2)).length > 2), dens: P[] = [];
    for (const t of near(trees, (q) => [q.x, q.y])) {
      if (dens.length >= 34) break;
      if (!apart(dens, [t.x, t.y], 11)) continue;
      dens.push([t.x, t.y]);
      const [x, y] = this.about([t.x, t.y], 4);
      this.squirrels.push({ home: [t.x, t.y], r: Math.max(.09, Math.min(.36, (t.dbh && !t.dbhSuspect ? t.dbh : 12) * .0127)), x, y, z: NaN, yaw: roll() * 6, tx: x, ty: y, wait: roll() * 4, up: 0, side: 0, hop: 0, state: 'about', safe: 0 });
    }
    const s = shapes(), mat = lampLit(new T.MeshStandardMaterial({ vertexColors: true, roughness: .85, side: T.DoubleSide }));
    const many = (g: T.BufferGeometry, n: number, name: string, shade = true) => { const m = new T.InstancedMesh(g, mat, n); m.name = name; m.count = 0; m.frustumCulled = false; m.castShadow = shade; m.receiveShadow = true; m.setColorAt(0, C.set(0xffffff)); this.group.add(m); return m; };
    this.kit = { pigeon: many(s.pigeon, 90, 'pigeons'), flier: many(s.flier, 90, 'pigeons-flying'), wingL: many(s.wings[0], 90, 'pigeon-wings'), wingR: many(s.wings[1], 90, 'pigeon-wings'), gull: many(s.gull, 46, 'gulls', false), gullL: many(s.gullWings[0], 46, 'gull-wings', false), gullR: many(s.gullWings[1], 46, 'gull-wings', false), floater: many(s.floater, 40, 'gulls-afloat', false), running: many(s.running, 40, 'squirrels'), sitting: many(s.sitting, 40, 'squirrels-sitting') };
    this.group.name = 'wildlife';
  }
  /** No building under the straight way between two places. */
  private clear([ax, ay]: P, [bx, by]: P) { const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 2); for (let i = 1; i < n; i++) if (this.roofed(ax + (bx - ax) * i / n, ay + (by - ay) * i / n)) return false; return true; }
  private about([x, y]: P, far: number): P { for (let i = 0; i < 8; i++) { const a = this.roll() * 6.28, d = far * Math.sqrt(this.roll()), p: P = [x + Math.cos(a) * d, y + Math.sin(a) * d]; if (this.free(...p)) return p; } return [x, y]; }

  /** `player`: someone on the ground to be shy of. */
  update(dt: number, camera: T.PerspectiveCamera, on: boolean, player: { x: number; y: number } | null) {
    const eye = camera.position, day = ENV.uNight.value < .6;
    this.group.visible = on && day && eye.y < 260;
    if (!this.group.visible) return;
    dt = Math.min(dt, .1); this.time += dt;
    const k = this.kit, all = Object.values(k), near = (x: number, y: number, d: number) => Math.abs(x - eye.x) < d && Math.abs(y + eye.z) < d && Math.hypot(x - eye.x, y + eye.z, eye.y - 4) < d + 12;
    for (const m of all) m.count = 0;
    if (ENV.rain.value < 1.2 && ENV.snowing.value < 1.2) for (const f of this.flocks) if (f.spots.some((p) => near(p[0], p[1], DOWN))) this.peck(f, dt, player);
    if (ENV.rain.value < .6) for (const s of this.squirrels) if (near(s.home[0], s.home[1], DOWN)) this.scurry(s, dt, player);
    for (const g of this.gulls) if (near(g.cx, g.cy, 300)) this.soar(g, dt);
    for (const m of all) { m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  private add(m: T.InstancedMesh, matrix: T.Matrix4, colour = 0xffffff) { if (m.count >= m.instanceMatrix.count) return; m.setMatrixAt(m.count, matrix); m.setColorAt(m.count++, C.set(colour)); }
  private pose(x: number, y: number, z: number, pitch: number, yaw: number, roll = 0) { return M.compose(V.set(x, z, -y), Q.setFromEuler(E.set(pitch, yaw, roll, 'YXZ')), ONE); }
  private flap(l: T.InstancedMesh, r: T.InstancedMesh, angle: number, x: number, colour: number) {
    this.add(l, N.makeRotationZ(angle).setPosition(x, .015, 0).premultiply(M), colour); this.add(r, N.makeRotationZ(-angle).setPosition(-x, .015, 0).premultiply(M), colour);
  }

  private peck(f: Flock, dt: number, player: { x: number; y: number } | null) {
    f.calm -= dt;
    const [hx, hy] = f.spots[f.at], up = f.birds.some((b) => b.fly);
    if (player && !up && f.calm < 0 && (Math.hypot(player.x - hx, player.y - hy) < SHY || f.birds.some((b) => Math.hypot(player.x - b.x, player.y - b.y) < 2.6))) {
      // off to the spot furthest from you, one after another
      const far = f.spots.map((p, i) => [i === f.at || !this.clear(f.spots[f.at], p) ? -1 : Math.hypot(p[0] - player.x, p[1] - player.y), i]).sort((a, b) => b[0] - a[0])[0];
      if (far[0] > 0) {
        f.at = far[1]; f.calm = 3;
        for (const b of f.birds) { const [x, y] = this.about(f.spots[f.at], 2), d = Math.hypot(x - b.x, y - b.y); b.fly = { a: [b.x, b.y, b.z], b: [x, y, this.surface(x, y)], t: 0, time: 1 + d / 9, up: 3 + d * .08 + this.roll() * 2, late: this.roll() * .45 }; }
      }
    }
    for (const b of f.birds) {
      if (b.fly && (b.fly.late -= dt) < 0) {
        const { a, b: to } = b.fly, s = Math.min(1, b.fly.t += dt / b.fly.time), e = s * s * (3 - 2 * s);
        b.x = a[0] + (to[0] - a[0]) * e; b.y = a[1] + (to[1] - a[1]) * e; b.z = a[2] + (to[2] - a[2]) * e + b.fly.up * Math.sin(Math.PI * Math.pow(s, .8));
        b.yaw += turn(Math.atan2(to[0] - a[0], -(to[1] - a[1])) - b.yaw) * Math.min(1, dt * 8);
        this.pose(b.x, b.y, b.z + .1, s < .5 ? -.35 * (1 - s) : .3 * (s - .5), b.yaw);
        this.add(this.kit.flier, M, b.tone);
        // hard beats going up, a glide, then beats to land
        this.flap(this.kit.wingL, this.kit.wingR, s > .55 && s < .82 ? .22 : Math.sin(this.time * 48 + b.peck) * .85 + .15, .035, b.tone);
        if (s >= 1) { b.fly = undefined; b.tx = b.x; b.ty = b.y; b.wait = this.roll() * 2; }
        continue;
      }
      if (Number.isNaN(b.z)) b.z = this.surface(b.x, b.y);
      const dx = b.tx - b.x, dy = b.ty - b.y, d = Math.hypot(dx, dy);
      let bow = 0, bob = 0;
      if (d > .05) {
        b.yaw += turn(Math.atan2(dx, -dy) - b.yaw) * Math.min(1, dt * 6);
        const v = Math.min(d, .34 * dt); b.x += dx / d * v; b.y += dy / d * v; b.z = this.surface(b.x, b.y); bob = Math.sin(this.time * 14 + b.peck) * .05;
      } else if ((b.wait -= dt) < 0) { [b.tx, b.ty] = this.about(f.spots[f.at], 2.1); b.wait = 1 + this.roll() * 5; }
      else { const s = Math.sin(this.time * 5.5 + b.peck * 3); bow = Math.sin(this.time * .7 + b.peck) > -.2 ? Math.max(0, s) * .85 : 0; }
      this.add(this.kit.pigeon, this.pose(b.x, b.y, b.z, bow + bob, b.yaw), b.tone);
    }
  }

  private soar(g: Gull, dt: number) {
    if (g.afloat) { g.a += g.dir * dt * .06; this.add(this.kit.floater, this.pose(g.cx + Math.cos(g.a) * g.r, g.cy + Math.sin(g.a) * g.r, g.h + Math.sin(this.time * 1.3 + g.beat) * .03, Math.sin(this.time * 1.1 + g.beat) * .05, g.a * 2)); return; }
    g.a += g.dir * dt * 8 / g.r;
    const x = g.cx + Math.cos(g.a) * g.r, y = g.cy + Math.sin(g.a) * g.r, hx = -Math.sin(g.a) * g.dir, hy = Math.cos(g.a) * g.dir;
    this.pose(x, y, g.h + Math.sin(this.time * .35 + g.beat) * 1.6, 0, Math.atan2(hx, -hy), g.dir * -(.12 + 5 / g.r));
    this.add(this.kit.gull, M);
    const beats = Math.max(0, Math.sin(this.time * .55 + g.beat)) > .55;
    this.flap(this.kit.gullL, this.kit.gullR, beats ? .1 + Math.sin(this.time * 15 + g.beat) * .42 : .13 + Math.sin(this.time * 1.2 + g.beat) * .03, .05, 0xdfe2e4);
  }

  private scurry(s: Squirrel, dt: number, player: { x: number; y: number } | null) {
    const [hx, hy] = s.home, away = player ? Math.hypot(player.x - s.x, player.y - s.y) : Infinity;
    if (Number.isNaN(s.z)) s.z = this.surface(s.x, s.y);
    if (s.state === 'about' && away < WARY) s.state = 'run';
    const at = (a: number): P => [hx + Math.cos(a) * (s.r + .03), hy + Math.sin(a) * (s.r + .03)];
    if (s.state === 'about' || s.state === 'run') {
      const quick = s.state === 'run';
      if (quick) { s.side = Math.atan2(s.y - hy, s.x - hx); [s.tx, s.ty] = at(s.side); }
      const dx = s.tx - s.x, dy = s.ty - s.y, d = Math.hypot(dx, dy);
      if (d > .06) {
        const v = Math.min(d, (quick ? 5.5 : 2) * dt);
        s.x += dx / d * v; s.y += dy / d * v; s.z = this.surface(s.x, s.y); s.hop += v * 9;
        s.yaw += turn(Math.atan2(dx, -dy) - s.yaw) * Math.min(1, dt * 12);
        this.add(this.kit.running, this.pose(s.x, s.y, s.z + Math.abs(Math.sin(s.hop)) * .06, -Math.cos(s.hop) * .2, s.yaw));
      } else if (quick) { s.state = 'climb'; s.up = 0; this.climber(s, at, 1); }
      else {
        if ((s.wait -= dt) < 0) { [s.tx, s.ty] = this.about(s.home, 5.5); s.wait = 1.2 + this.roll() * 5; }
        this.add(this.kit.sitting, this.pose(s.x, s.y, s.z, Math.sin(this.time * 11 + s.hop) * .03, s.yaw));
      }
      return;
    }
    // round to the far side of the trunk from you
    if (player && s.state !== 'down') s.side += turn(Math.atan2(hy - player.y, hx - player.x) - s.side) * Math.min(1, dt * 2.5);
    if (s.state === 'climb') { s.up += dt * 2.6; if (s.up > 2.7) { s.state = 'high'; s.safe = 4; } }
    else if (s.state === 'high') { s.safe = away < WARY + 2.5 ? 3 + this.roll() * 3 : s.safe - dt; if (s.safe < 0) s.state = 'down'; }
    else if (away < WARY) s.state = 'climb';
    else if ((s.up -= dt * 1.5) <= 0) { s.up = 0; s.state = 'about'; [s.x, s.y] = at(s.side); [s.tx, s.ty] = this.about(s.home, 5); }
    this.climber(s, at, s.state === 'down' ? -1 : 1);
  }
  /** Flat against the trunk, head up or down. */
  private climber(s: Squirrel, at: (a: number) => P, head: 1 | -1) {
    [s.x, s.y] = at(s.side);
    const out = Math.atan2(Math.cos(s.side), -Math.sin(s.side));
    this.add(this.kit.running, this.pose(s.x, s.y, s.z + s.up + .12, head > 0 ? -Math.PI / 2 : Math.PI / 2, head > 0 ? out + Math.PI : out));
  }
}
