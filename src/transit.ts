// Light Rail platforms, wires, shelters and trams, PATH entrances, map lines.
//
// Tracks, platforms, stations, entrances and routes are OpenStreetMap's.
// Shelter, pole and sign designs are ILLUSTRATIVE. So are the trams: they run
// to no timetable.
import * as THREE from 'three';
import type { Stop, World } from './data';
import { pairs } from './data';
import type { Footprints } from './footprints';
import type { RoadNet } from './roadnet';
import type { Carrier, Halt, Seat, Service } from './passenger';
import { Solid } from './waterfront';
import { ENV } from './env';
import { inPolygon } from './land';

type Ground = (x: number, y: number) => number;
/** Top of the running rail above the ground, as the track ribbon is drawn. */
const RAIL = .35;
const PLATFORM = RAIL + .33; // low-floor platform, about 33 cm above the rail
export const MODE_COLOUR: Record<string, string> = { path: '#2a5caa', light_rail: '#00818a', ferry: '#0f6fa3' };

const nearestOn = (c: number[], x: number, y: number) => {
  let best = { d: Infinity, x: 0, y: 0, a: 0 };
  for (let i = 0; i + 3 < c.length; i += 2) {
    const [ax, ay, bx, by] = c.slice(i, i + 4), l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2));
    const px = ax + t * (bx - ax), py = ay + t * (by - ay), d = Math.hypot(x - px, y - py);
    if (d < best.d) best = { d, x: px, y: py, a: Math.atan2(by - ay, bx - ax) };
  }
  return best;
};

/** Length of the slope at each end of a platform. How people get on and off is not mapped, so it is illustrative. */
export const SLOPE = 4;
/** The top of a platform, sloping down at both ends, and the outline cut where the slopes begin. */
function deck(c: number[], ground: Ground) {
  const ring = pairs(c);
  let a = 0, L = 0;
  ring.forEach(([ax, ay], i) => { const [bx, by] = ring[(i + 1) % ring.length], l = Math.hypot(bx - ax, by - ay); if (l > L) { L = l; a = Math.atan2(by - ay, bx - ax); } });
  const along = (x: number, y: number) => x * Math.cos(a) + y * Math.sin(a), us = ring.map((q) => along(...q)), u0 = Math.min(...us), u1 = Math.max(...us), LOW = .12;
  const top = (x: number, y: number) => { const u = along(x, y), d = Math.max(0, Math.min(u - u0, u1 - u)); return ground(x, y) + LOW + (PLATFORM - LOW) * Math.min(1, d / SLOPE); };
  const cut: [number, number][] = [];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length], up = us[i], uq = us[(i + 1) % ring.length];
    cut.push(p);
    for (const t of [u0 + SLOPE, u1 - SLOPE].map((u) => (u - up) / (uq - up || 1e-9)).filter((t) => t > 1e-6 && t < 1 - 1e-6).sort((x, y) => x - y)) cut.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
  });
  const part = (lo: number, hi: number) => cut.filter((q) => { const u = along(...q); return u > lo - 1e-3 && u < hi + 1e-3; }).flat();
  return { top, cut, parts: [part(u0, u0 + SLOPE), part(u0 + SLOPE, u1 - SLOPE), part(u1 - SLOPE, u1)].filter((q) => q.length >= 6) };
}

/** Raised platforms. A separate mesh, because walkers stand on it. */
export function buildPlatforms(world: World, ground: Ground) {
  const s = new Solid(), rails = world.transit.rails.filter((r) => r.kind === 'light_rail');
  for (const p of world.transit.platforms) {
    const { top, cut: ring, parts } = deck(p.c, ground);
    for (const q of parts) s.face([q], top, 0xb9b4a8);
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length], len = Math.hypot(bx - ax, by - ay);
      if (len < .1) return;
      s.quad([ax, ground(ax, ay) - .1, -ay], [bx, ground(bx, by) - .1, -by], [bx, top(bx, by), -by], [ax, top(ax, ay), -ay], 0x8f8a7f);
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      if (len < 8 || Math.min(...rails.map((r) => nearestOn(r.c, mx, my).d)) > 3) return;
      // yellow tactile strip on the track side
      const cx = ring.reduce((q, v) => q + v[0], 0) / ring.length, cy = ring.reduce((q, v) => q + v[1], 0) / ring.length;
      let nx = -(by - ay) / len, ny = (bx - ax) / len;
      if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny; }
      const P = (x: number, y: number, o: number) => [x + nx * o, top(x, y) + .015, -(y + ny * o)];
      s.quad(P(ax, ay, .06), P(bx, by, .06), P(bx, by, .62), P(ax, ay, .62), 0xd9b13b);
    });
  }
  return s.mesh('platforms');
}

function sign(text: string, w: number, h: number, colour: string) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = Math.round(512 * h / w);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = colour; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `600 ${Math.round(c.height * .56)}px "Segoe UI", Arial, sans-serif`;
  ctx.fillText(text, c.width / 2, c.height * .53, c.width * .9);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map, roughness: .6, side: THREE.FrontSide });
  const g = new THREE.Group();
  for (const turn of [0, Math.PI]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.rotation.y = turn; m.position.z = turn ? -.035 : .035; g.add(m); }
  return g;
}

/** Shelters, name signs, wire and poles, PATH entrances. */
export function buildStations(world: World, ground: Ground, net: RoadNet, footprints: Footprints) {
  const group = new THREE.Group(), s = new Solid();
  group.name = 'stations';
  const stats = { canopies: 0, shelters: 0, poles: 0, entrances: 0, indoors: 0 };
  const stop = (x: number, y: number) => world.transit.stations.filter((q) => q.mode === 'light_rail').sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  for (const p of world.transit.platforms) {
    const ring = pairs(p.c), cx = ring.reduce((q, v) => q + v[0], 0) / ring.length, cy = ring.reduce((q, v) => q + v[1], 0) / ring.length;
    let a = 0, L = 0;
    ring.forEach(([ax, ay], i) => { const [bx, by] = ring[(i + 1) % ring.length], l = Math.hypot(bx - ax, by - ay); if (l > L) { L = l; a = Math.atan2(by - ay, bx - ax); } });
    const at = (u: number, v: number) => [cx + u * Math.cos(a) - v * Math.sin(a), cy + u * Math.sin(a) + v * Math.cos(a)] as const;
    const roof = p.canopy && world.buildings.find((b) => b.id === p.canopy);
    if (roof) {
      stats.canopies++;
      const under = roof.gnd + roof.h - .35, us = pairs(roof.rings[0]).map(([x, y]) => (x - cx) * Math.cos(a) + (y - cy) * Math.sin(a)), u0 = Math.min(...us) + 1.2, u1 = Math.max(...us) - 1.2;
      const n = Math.max(1, Math.round((u1 - u0) / 7));
      for (let i = 0; i <= n; i++) { const [x, y] = at(u0 + (u1 - u0) * i / n, 0); s.box(x, y, ground(x, y) + .1, under, .26, .26, a, 0x4b5960); }
      for (let i = 0; i < n; i += 2) { const [x, y] = at(u0 + (u1 - u0) * (i + .5) / n, 0), z = ground(x, y) + PLATFORM; s.box(x, y, z + .42, z + .5, 2.6, .5, a, 0x8a6a48); s.box(x, y, z, z + .42, 2.2, .1, a, 0x3f4a50); }
    } else if (p.shelter) for (const u of [-L * .2, L * .2]) {
      const [x, y] = at(u, 0), z = ground(x, y) + PLATFORM;
      stats.shelters++;
      s.box(x, y, z + 2.55, z + 2.7, 7.4, 2.1, a, 0x56646b);
      for (const du of [-3.2, 0, 3.2]) { const [px, py] = at(u + du, 0); s.box(px, py, z, z + 2.55, .14, .14, a, 0x3f4a50); }
      const [bx, by] = at(u, .3); s.box(bx, by, z + .42, z + .5, 3.6, .42, a, 0x8a6a48);
      for (const du of [-1.4, 1.4]) { const [px, py] = at(u + du, .3); s.box(px, py, z, z + .42, .1, .36, a, 0x3f4a50); }
    }
    const name = stop(cx, cy);
    if (name) {
      const [x, y] = at(0, 0), z = ground(x, y) + PLATFORM, board = sign(name.name, 3, .42, '#17455c');
      board.position.set(x, z + 2.5, -y); board.rotation.y = a;
      s.box(x, y, z, z + 2.3, .1, .1, a, 0x3f4a50);
      group.add(board);
    }
  }
  // Bus shelters and other small roofs mapped by outline: a post at each corner.
  for (const b of world.buildings) if (b.open && !b.drawn && !world.transit.platforms.some((p) => p.canopy === b.id)) {
    stats.shelters++;
    for (const [x, y] of pairs(b.rings[0])) { const px = x + (b.c[0] - x) * .08, py = y + (b.c[1] - y) * .08; s.box(px, py, ground(px, py) - .1, b.gnd + b.h - .12, .09, .09, 0, 0x3f4a50); }
  }
  // Contact wire over the electrified tracks, on poles spaced clear of the roadway.
  const wire: number[] = [];
  for (const r of world.transit.rails.filter((q) => q.wire && !q.tunnel)) {
    const pts = pairs(r.c);
    let next = 12, along = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], len = Math.hypot(bx - ax, by - ay);
      if (len < .01) continue;
      const hx = (bx - ax) / len, hy = (by - ay) / len, h = (x: number, y: number) => ground(x, y) + RAIL + 5.2;
      wire.push(ax, h(ax, ay), -ay, bx, h(bx, by), -by, ax, h(ax, ay) + .9, -ay, bx, h(bx, by) + .9, -by);
      for (; next < along + len; next += 34) {
        const t = next - along, x = ax + hx * t, y = ay + hy * t;
        // right-hand side: outside the pair of tracks
        for (const off of [2.7, 3.4, 4.2]) {
          const px = x + hy * off, py = y - hx * off;
          if (net.nearest(px, py, 12, (q) => q.drive, (q, _, d) => d < q.halfW + .4) || footprints.inside(px, py)) continue;
          if (world.transit.rails.some((q) => q !== r && q.kind === 'light_rail' && nearestOn(q.c, px, py).d < 1.9)) continue;
          const z = ground(px, py);
          s.box(px, py, z - .2, z + 6.9, .2, .2, Math.atan2(hy, hx), 0x59666b);
          s.box((px + x) / 2, (py + y) / 2, z + 6.35, z + 6.45, off, .07, Math.atan2(-hx, hy), 0x59666b);
          stats.poles++;
          break;
        }
      }
      along += len;
    }
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  group.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: '#2b2f31' })));
  // PATH entrances in the open. Those inside a building are only listed.
  for (const e of world.transit.entrances) {
    if (footprints.inside(e.x, e.y)) { stats.indoors++; continue; }
    stats.entrances++;
    const near = net.nearest(e.x, e.y, 40, (q) => q.drive), a = near ? Math.atan2(near.seg.hy, near.seg.hx) : 0, z = Math.max(...[[0, 0], [2.6, 1.3], [2.6, -1.3], [-2.6, 1.3], [-2.6, -1.3]].map(([u, v]) => ground(e.x + u * Math.cos(a) - v * Math.sin(a), e.y + u * Math.sin(a) + v * Math.cos(a)))) - .05;
    const at = (u: number, v: number) => [e.x + u * Math.cos(a) - v * Math.sin(a), e.y + u * Math.sin(a) + v * Math.cos(a)] as const;
    if (e.lift) {
      s.box(e.x, e.y, z - .8, z + 3, 2.3, 2.3, a, 0x6f8791);
      s.box(e.x, e.y, z + 3, z + 3.2, 2.7, 2.7, a, 0x3a4348);
    } else {
      s.box(e.x, e.y, z - .8, z + .32, 5, 2.4, a, 0x7f8488);
      s.box(e.x, e.y, z + .32, z + .34, 4.4, 1.8, a, 0x17191b); // the stair opening
      for (const v of [-1.1, 1.1]) { const [x, y] = at(0, v); s.box(x, y, z + 1, z + 1.08, 5, .07, a, 0x2e4a72); for (const u of [-2.4, -1.2, 0, 1.2, 2.4]) { const [px, py] = at(u, v); s.box(px, py, z, z + 1, .06, .06, a, 0x2e4a72); } }
      const [x, y] = at(2.45, 0); s.box(x, y, z + 1, z + 1.08, .07, 2.2, a, 0x2e4a72);
    }
    const [x, y] = at(-2.6, 1.5), post = sign('PATH', 1.1, .42, '#1f4e8c');
    s.box(x, y, z - .8, z + 2.9, .1, .1, a, 0x2e3a44);
    post.position.set(x, z + 3.05, -y); post.rotation.y = a;
    group.add(post);
  }
  group.add(s.mesh('station-furniture'));
  return { group, stats };
}

/** PATH tunnels, Light Rail and ferries as lines on the wider map. */
export function buildRouteLines(world: World, ground: Ground) {
  const group = new THREE.Group();
  group.name = 'route-lines';
  const line = (list: number[][], lift: Ground, colour: string, dash: [number, number] | null, width: number, name: string) => {
    const s = new Solid();
    for (const c of list) {
      const pts = pairs(c);
      let along = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1], len = Math.hypot(bx - ax, by - ay);
        if (len < .01) continue;
        const nx = -(by - ay) / len * width / 2, ny = (bx - ax) / len * width / 2, step = dash ? dash[0] + dash[1] : 8;
        for (let t = dash ? -(along % step) : 0; t < len; t += step) {
          const a = Math.max(0, t), b = Math.min(len, t + (dash ? dash[0] : step));
          if (b <= a) continue;
          const P = (d: number, k: number) => { const x = ax + (bx - ax) * d / len + nx * k, y = ay + (by - ay) * d / len + ny * k; return [x, lift(x, y), -y]; };
          s.quad(P(a, -1), P(b, -1), P(b, 1), P(a, 1), 0xffffff);
        }
        along += len;
      }
    }
    const m = new THREE.Mesh(s.geometry(), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: .75, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
    m.name = name;
    m.renderOrder = 2;
    group.add(m);
  };
  const { rails, ferries } = world.transit;
  line(rails.filter((r) => r.kind === 'subway').map((r) => r.c), (x, y) => ground(x, y) + 1, MODE_COLOUR.path, [9, 6], 2.6, 'path-tunnels');
  line(rails.filter((r) => r.kind === 'light_rail').map((r) => r.c), (x, y) => ground(x, y) + .9, MODE_COLOUR.light_rail, null, 3.4, 'light-rail-route');
  line(ferries.map((r) => r.c), () => world.waterLevel + .5, MODE_COLOUR.ferry, [14, 12], 2.2, 'ferry-routes');
  return group;
}

const SECTIONS = [12, 3.2, 12], GAP = .35, LENGTH = SECTIONS.reduce((a, b) => a + b) + GAP * 2;
function tramSection(length: number, end: -1 | 0 | 1) {
  const s = new Solid(), white = 0xe4e6e4, glass = 0x1c262c, stripe = 0x2f6f8f, dark = 0x2b2e30;
  s.box(0, 0, .32, .9, length, 2.62, 0, stripe);
  s.box(0, 0, .9, 1.25, length, 2.65, 0, white);
  s.box(0, 0, 1.25, 2.35, length - .02, 2.6, 0, glass);
  s.box(0, 0, 2.35, 3.2, length, 2.65, 0, white);
  s.box(0, 0, 3.2, 3.5, length * .72, 1.7, 0, 0xa9adad);
  for (let u = -length / 2 + .1; u < length / 2; u += 1.96) s.box(u, 0, 1.2, 2.4, .14, 2.655, 0, white);
  if (length > 5) for (const u of [-2.6, 2.6]) s.box(u, 0, .4, 2.5, 1.3, 2.67, 0, 0x3a474e);
  s.box(0, 0, .06, .34, length * .8, 2.1, 0, dark);
  if (end) {
    s.box(end * length / 2, 0, 1.2, 2.45, .12, 2.3, 0, glass);
    s.box(end * (length / 2 + .02), 0, .55, .95, .16, 2.3, 0, dark);
    for (const v of [-.85, .85]) s.box(end * (length / 2 + .05), v, .7, .86, .16, .3, 0, 0xfff3d0);
  }
  return s.geometry();
}

/** The inside of the leading car, drawn only while someone is riding in it. */
function tramInterior() {
  const s = new Solid(), L = SECTIONS[0], wall = 0xd9dcda, floor = 0x4a5054, seat = 0x2f6f8f, pole = 0xd9b13b, frame = 0x3a4348, W = 1.29;
  s.box(0, 0, .28, .36, L, 2.6, 0, floor);
  s.box(0, 0, 2.95, 3.02, L, 2.6, 0, 0xe9ebe8);
  for (const y of [-1, 1]) {
    s.box(0, y * W, 2.35, 2.98, L, .06, 0, wall);
    for (const [a, b] of [[-6, -3.25], [-1.95, 1.95], [3.25, 6]]) { s.box((a + b) / 2, y * W, .36, 1.2, b - a, .06, 0, wall); s.box((a + b) / 2, y * (W - .02), 1.2, 1.25, b - a, .1, 0, frame); }
    for (const u of [-2.6, 2.6]) { s.box(u, y * W, .36, .55, 1.3, .05, 0, frame); for (const d of [-.65, 0, .65]) s.box(u + d, y * W, .5, 2.4, d ? .1 : .07, .07, 0, frame); }
    for (const u of [-5.95, -4.6, -1.9, 1.9, 4.6, 5.95]) s.box(u, y * W, 1.25, 2.35, .1, .07, 0, wall);
    for (const u of [-5.2, -4.1, -1.3, -.2, .9]) { s.box(u, y * .85, .7, .82, .46, .8, 0, seat); s.box(u, y * .85, .36, .7, .3, .5, 0, frame); s.box(u - .24, y * .85, .8, 1.42, .08, .8, 0, seat); }
    for (const u of [-3.4, -1.8, 1.8, 3.4]) s.box(u, y * .48, .36, 2.95, .045, .045, 0, pole);
    s.box(0, y * .48, 2.3, 2.34, 6.8, .04, 0, pole);
    s.box(6, y * 1.22, 1.15, 2.5, .1, .16, 0, frame);
    s.box(0, y * .5, 2.92, 2.95, L - 1, .22, 0, 0xffffff);
  }
  s.box(6, 0, .36, 1.15, .08, 2.6, 0, wall);
  s.box(6, 0, 2.45, 2.98, .08, 2.6, 0, wall);
  s.box(5.72, 0, .36, 1.02, .5, 2.2, 0, frame);
  s.box(-6, 0, .36, 2.98, .08, 2.6, 0, wall);
  s.box(-5.94, 0, .36, 2.3, .06, 1.1, 0, frame);
  return s.geometry();
}

/** The doors: which car, how far along it from its middle, and how far behind the tram's nose. */
export const DOORS = [2.6, -2.6].map((u) => ({ car: 0, u, back: SECTIONS[0] / 2 - u })).concat([2.6, -2.6].map((u) => ({ car: 2, u, back: LENGTH - SECTIONS[2] / 2 - u })));
/** Open doors, drawn over the closed ones while a tram stands at a stop: the lit inside, and the leaves slid apart. */
function openDoors(side: 1 | -1) {
  const s = new Solid();
  for (const u of [2.6, -2.6]) {
    s.box(u, side * 1.345, .4, 2.42, 1.24, .02, 0, 0x202427);
    s.box(u, side * 1.347, .4, .62, 1.24, .02, 0, 0x55585a); // floor, far window, ceiling light and a pole, as seen from outside
    s.box(u, side * 1.347, 1.3, 2.05, .9, .02, 0, 0x4d5d66);
    s.box(u, side * 1.347, 2.26, 2.34, 1.1, .02, 0, 0xf1ead6);
    s.box(u + .3, side * 1.35, .55, 2.3, .045, .02, 0, 0xc9a23a);
    s.box(u, side * 1.35, .38, .44, 1.24, .05, 0, 0xc9a23a);
    for (const d of [-1, 1]) { s.box(u + d * .93, side * 1.37, .42, 2.46, .62, .05, 0, 0x4a575e); s.box(u + d * .93, side * 1.375, 1.15, 2.3, .44, .06, 0, 0x1c262c); }
  }
  return s.geometry();
}

interface Call { s: number; halt: Halt }
/** One tram each way, stopping at the mapped platforms. */
export class Trams implements Carrier {
  kind = 'light_rail' as const;
  title = 'Light Rail';
  reach = 34;
  seats: Seat[] = [{ name: 'front window', at: [4.7, 0, 1.98], face: 0, pitch: -.03 }, { name: 'side window', at: [.2, -.35, 1.98], face: -80, pitch: -.04 }];
  halts: Halt[] = [];
  /** How far the line ahead is clear of cars, set by main.ts. */
  ahead: ((at: (d: number) => [number, number], reach: number) => number) | null = null;
  /** Called after a jump in time, to clear the track of cars; set by main.ts. */
  skipped: (() => void) | null = null;
  group = new THREE.Group();
  private inside: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private rider: number | null = null;
  private runs: { c: [number, number][]; at: number[]; len: number; stops: Call[]; s: number; v: number; wait: number; cars: THREE.Mesh[] }[] = [];
  private mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .42, metalness: .1 });
  /** open doors by run, stop and car */
  private doors: { run: number; halt: string; mesh: THREE.Mesh }[] = [];
  constructor(world: World, private ground: Ground) {
    this.group.name = 'trams';
    const geo = [tramSection(SECTIONS[0], 1), tramSection(SECTIONS[1], 0), tramSection(SECTIONS[2], -1)];
    this.inside = new THREE.Mesh(tramInterior(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7 }));
    this.inside.castShadow = this.inside.receiveShadow = true;
    this.inside.frustumCulled = false;
    this.inside.visible = false;
    this.group.add(this.inside);
    this.halts = world.transit.stations.filter((s) => s.mode === 'light_rail').map(({ id, name, x, y }) => ({ id, name, x, y }));
    // the two long mapped ways are the two directions of travel
    for (const r of world.transit.rails.filter((q) => q.kind === 'light_rail' && !q.tunnel)) {
      const c = pairs(r.c), at = [0];
      for (let i = 1; i < c.length; i++) at.push(at[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
      const len = at[at.length - 1];
      if (len < 800) continue;
      const stops: Call[] = [];
      for (const s of this.halts) {
        const near = nearestOn(r.c, s.x, s.y);
        if (near.d > 25) continue;
        let best = 0, d = Infinity;
        for (let t = 0; t < len; t += 2) { const p = this.point(c, at, t), e = Math.hypot(p[0] - s.x, p[1] - s.y); if (e < d) { d = e; best = t; } }
        // stand along the middle of the platform, so that every door opens on its level part
        const beside = (t: number) => { const a = this.point(c, at, t), b = this.point(c, at, t + 1), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return world.transit.platforms.filter((p) => [1, -1].some((k) => inPolygon([p.c], a[0] - (b[1] - a[1]) / l * k * 2.1, a[1] + (b[0] - a[0]) / l * k * 2.1))).map((p) => p.id); };
        const here = beside(best)[0];
        let lo = best, hi = best;
        if (here) { while (lo > 1 && beside(lo - 1).includes(here)) lo--; while (hi < len - 2 && beside(hi + 1).includes(here)) hi++; }
        stops.push({ s: Math.min(len - 1, (lo + hi) / 2 + LENGTH / 2), halt: s });
      }
      const cars = geo.map((g) => { const m = new THREE.Mesh(g, this.mat); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.group.add(m); return m; });
      this.runs.push({ c, at, len, stops: stops.sort((a, b) => a.s - b.s), s: len * (.25 + .4 * this.runs.length), v: 7, wait: 0, cars });
      const run = this.runs.length - 1, leaf = { '1': openDoors(1), '-1': openDoors(-1) };
      for (const q of this.runs[run].stops) for (const side of [1, -1] as const) {
        const [x, y] = this.point(c, at, q.s - LENGTH / 2), [px, py] = this.point(c, at, q.s - LENGTH / 2 + 1), px2 = x - (py - y) * side * 2.1, py2 = y + (px - x) * side * 2.1;
        if (world.transit.platforms.some((p) => inPolygon([p.c], px2, py2))) for (const car of [0, 2]) { const m = new THREE.Mesh(leaf[side], this.mat); m.visible = false; cars[car].add(m); this.doors.push({ run, halt: q.halt.id, mesh: m }); }
      }
    }
  }
  private point(c: [number, number][], at: number[], s: number): [number, number] {
    s = Math.max(0, Math.min(at[at.length - 1], s));
    let i = 1;
    while (i < at.length - 1 && at[i] < s) i++;
    const t = (s - at[i - 1]) / (at[i] - at[i - 1] || 1);
    return [c[i - 1][0] + (c[i][0] - c[i - 1][0]) * t, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t];
  }
  tick(dt: number) {
    if (!this.group.visible) return;
    this.mat.emissive.set('#ffe2ad').multiplyScalar(ENV.uNight.value * .05);
    this.inside.material.emissive.set('#fff0d6').multiplyScalar(.05 + ENV.uNight.value * .2);
    this.step(dt);
    this.pose();
  }
  /** `skipping`: time jumps for the trams alone, so the cars, which stand still meanwhile, do not count. */
  private step(dt: number, skipping = false) {
    this.runs.forEach((r, i) => {
      if (r.wait > 0) {
        r.v = 0;
        // the line goes on past the last stop, but the model does not: wait for the passenger to choose
        if (this.rider !== i || this.call(i).next) r.wait -= dt;
        return;
      }
      const next = r.stops.find((q) => q.s > r.s + .4)?.s, gap = next === undefined ? Infinity : next - r.s;
      const clear = skipping ? Infinity : this.ahead?.((d) => this.point(r.c, r.at, r.s + d), 34) ?? Infinity;
      const want = Math.min(8.5, Math.sqrt(2 * .9 * Math.max(0, gap - .2)), Math.sqrt(2 * 1.2 * Math.max(0, clear - 3)));
      r.v = Math.min(want, r.v + .9 * dt);
      r.s += Math.max(r.v, clear < 4 ? 0 : .15) * dt;
      if (gap < .5) { r.s = next! + .01; r.wait = 18; }
      if (r.s > r.len) { r.s = LENGTH; r.v = 7; }
    });
  }
  private pose() {
    this.runs.forEach((r, run) => {
      let head = r.s;
      r.cars.forEach((m, i) => {
        const L = SECTIONS[i], a = this.point(r.c, r.at, head - L * .15), b = this.point(r.c, r.at, head - L * .85);
        const za = this.ground(...a), zb = this.ground(...b), dx = a[0] - b[0], dy = a[1] - b[1];
        m.position.set((a[0] + b[0]) / 2, (za + zb) / 2 + RAIL, -(a[1] + b[1]) / 2);
        m.rotation.set(0, Math.atan2(dy, dx), Math.atan2(za - zb, Math.hypot(dx, dy)), 'YXZ');
        head -= L + GAP;
      });
      r.cars[0].visible = this.rider !== run;
      if (this.rider === run) { this.inside.position.copy(r.cars[0].position); this.inside.rotation.copy(r.cars[0].rotation); }
    });
    this.inside.visible = this.rider !== null;
    for (const d of this.doors) { const r = this.runs[d.run]; d.mesh.visible = r.wait > 1 && r.wait < 17.4 && r.stops.some((q) => q.halt.id === d.halt && Math.abs(q.s - r.s) < 1); }
  }
  services(halt: string): Service[] {
    return this.runs.flatMap((r, vehicle) => {
      const i = r.stops.findIndex((q) => q.halt.id === halt);
      return i < 0 || i === r.stops.length - 1 ? [] : [{ vehicle, next: r.stops[i + 1].halt.id, label: `Light Rail toward ${r.stops.at(-1)!.halt.name}` }];
    });
  }
  call(v: number) {
    const r = this.runs[v];
    return { here: r.wait > 0 ? r.stops.find((q) => Math.abs(q.s - r.s) < 1)?.halt ?? null : null, next: r.stops.find((q) => q.s > r.s + .4)?.halt ?? null };
  }
  depart(v: number) { this.runs[v].wait = Math.min(this.runs[v].wait, 4); }
  carry(v: number | null) { this.rider = v; this.pose(); }
  body(v: number) { return this.runs[v].cars[0]; }
  skip(until: () => boolean) {
    // the tram you are leaving, if any, runs on
    let n = 0;
    while (!until() && n++ < 12000) this.step(.1, true);
    if (n) this.skipped?.();
    this.pose();
    return until();
  }
  /** For src/riders.ts: each line's stops, a point along it, and where its tram is. */
  lines() { return this.runs.map((r) => ({ s: r.s, stops: r.stops, at: (d: number) => this.point(r.c, r.at, d) })); }
  /** Seconds until the tram leaves the stop it stands at. */
  left(v: number) { return Math.max(0, this.runs[v].wait); }
  within(v: number) { return this.rider === v; }
  /** Where each tram stands, and how much of the line ahead it is about to use. */
  sweeps() { return this.group.visible ? this.runs.map((r) => ({ at: (d: number) => this.point(r.c, r.at, r.s + d), long: LENGTH, /** the furthest it could come in `t` seconds */ within: (t: number) => Math.min(8.5 * t, r.v * t + .45 * Math.max(0, t - r.wait) ** 2), ahead: r.wait > 5 ? 1.5 : r.wait > 0 ? 14 : 6 + r.v * 4.5 })) : []; }
  positions() { return this.runs.map((r) => ({ s: +r.s.toFixed(1), waiting: r.wait > 0, at: this.point(r.c, r.at, r.s) })); }
}

export const stopTitle = (s: Stop) => ({ path: 'PATH station', light_rail: 'Light Rail station', ferry: 'Ferry landing' })[s.mode ?? 'light_rail'];
