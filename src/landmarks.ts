// The Katyn Memorial and the front of the Exchange Place PATH station.
//
// Places, heights and widths come from lidar and the aerial photo, the rest from a resident's photographs
// (config/local_features.json, `landmarks`). The figure is a plain likeness built from simple shapes, after its
// outline in the photograph. No advertising is drawn: src/events.ts puts local events on the station's billboard.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MemorialFacts, StationFront } from './data';
import { pairs } from './data';
import { Solid } from './waterfront';

type V3 = [number, number, number];
type Block = (x: number, y: number) => boolean;

const canvasTexture = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};
const distance = (x: number, y: number, line: number[][]) => {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i], dx = bx - ax, dy = by - ay, t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
};
/** A line moved sideways, to its left when `by` is positive. */
const beside = (line: number[][], by: number) => line.map(([x, y], i) => {
  const [ax, ay] = line[Math.max(0, i - 1)], [bx, by2] = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(bx - ax, by2 - ay) || 1;
  return [x - ((by2 - ay) / l) * by, y + ((bx - ax) / l) * by];
});

/** The soldier, bound and bayoneted. x is to the right as you face him, y up, z towards you; metres from his feet. */
function soldier(height: number) {
  const parts: THREE.BufferGeometry[] = [], up = new THREE.Vector3(0, 1, 0);
  const limb = (a: V3, b: V3, r0: number, r1: number) => {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), l = d.length();
    const g = new THREE.CylinderGeometry(r1, r0, l, 9, 1).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d.normalize()));
    parts.push(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), new THREE.SphereGeometry(r1, 9, 6).translate(...b));
  };
  const slab = (at: V3, size: V3, tilt: number, turn = 0) => parts.push(new THREE.BoxGeometry(...size).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(turn, 0, tilt))).translate(...at));
  // legs: one knee bent forward with the foot on a rock, the other stretched back
  limb([-.2, 1.9, .14], [-.98, 1.36, .2], .22, .16);
  limb([-.98, 1.36, .2], [-.42, .62, .2], .16, .1);
  slab([-.55, .5, .2], [.42, .13, .16], .35);
  slab([-.42, .2, .15], [.55, .42, .6], -.25);
  limb([-.1, 1.9, -.14], [.2, 1.14, -.16], .22, .16);
  limb([.2, 1.14, -.16], [.68, .28, -.18], .16, .1);
  slab([.72, .13, -.18], [.36, .14, .17], -.35);
  // tunic: hips, a waist bent back, and the chest thrown forward
  limb([-.02, 1.66, 0], [-.22, 2.02, 0], .33, .26);
  limb([-.22, 2.02, 0], [-.46, 2.42, 0], .26, .3);
  limb([-.46, 2.42, 0], [-.22, 2.78, 0], .3, .26);
  limb([-.2, 2.76, -.3], [-.2, 2.76, .3], .15, .15);
  // arms, tied behind the back
  for (const s of [-1, 1]) {
    limb([-.18, 2.74, .32 * s], [.38, 2.56, .3 * s], .13, .11);
    limb([.38, 2.56, .3 * s], [.58, 2.02, .1 * s], .11, .07);
    for (const f of [-.12, 0, .12]) limb([.58, 2.0, .1 * s], [.68 + f, 1.76 + Math.abs(f) * .4, .12 * s], .035, .02);
  }
  // head thrown back, with a four-cornered cap
  limb([-.18, 2.8, 0], [-.12, 3.0, 0], .1, .1);
  parts.push(new THREE.SphereGeometry(.17, 12, 9).scale(1, 1.18, .95).translate(-.12, 3.1, 0));
  slab([-.1, 3.27, 0], [.36, .16, .34], -.12);
  slab([-.09, 3.36, 0], [.42, .05, .42], -.12, .0);
  slab([-.29, 3.2, 0], [.16, .03, .28], .25);
  // rifle through the back, its bayonet out at the chest
  const from: V3 = [-.78, 2.42, 0], to: V3 = [1.82, 3.82, 0], tilt = Math.atan2(to[1] - from[1], to[0] - from[0]), on = (t: number): V3 => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, 0];
  limb(on(0), on(.3), .008, .025);
  limb(on(.3), on(.62), .028, .035);
  slab(on(.62), [.8, .09, .07], tilt);
  slab(on(.76), [.44, .15, .08], tilt);
  slab(on(.85), [.3, .12, .07], tilt);
  slab(on(.94), [.4, .2, .08], tilt);
  const g = mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p))!;
  // the cap is the highest thing the lidar could be sure of
  return g.scale(height / 3.39, height / 3.39, height / 3.39);
}

/** Granite pedestal, bronze figure, curved name wall and curved seats. */
export class KatynMemorial {
  group = new THREE.Group();
  readonly pickables: THREE.Mesh[] = [];
  readonly blocked: Block;

  constructor(k: MemorialFacts, ground: (x: number, y: number) => number) {
    this.group.name = 'katyn-memorial';
    const face = (k.facing * Math.PI) / 180, turn = Math.atan2(Math.cos(face), -Math.sin(face));
    const granite = new THREE.MeshStandardMaterial({ color: '#4b4d4f', roughness: .45, envMapIntensity: .5 }), bronze = new THREE.MeshStandardMaterial({ color: '#3a3d38', roughness: .5, metalness: .55, envMapIntensity: .7 });
    const statue = new THREE.Group();
    statue.position.set(k.x, k.ground, -k.y);
    statue.rotation.y = turn;
    const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, name = '') => { const q = new THREE.Mesh(g, m); q.name = name; q.castShadow = q.receiveShadow = true; q.userData.poi = k.id; parent.add(q); this.pickables.push(q); return q; };
    add(new THREE.BoxGeometry(k.wide, k.base + .5, k.deep).translate(0, k.base / 2 - .25, 0), granite, statue);
    add(new THREE.BoxGeometry(k.wide + .12, .1, k.deep + .12).translate(0, k.base - .02, 0), granite, statue);
    add(soldier(k.top - k.base), bronze, statue, 'katyn-figure').position.y = k.base + .03;
    // the front of the pedestal: an eagle, the name, the year and a bronze panel
    const front = canvasTexture(360, 1080, (g) => {
      g.fillStyle = '#4b4d4f'; g.fillRect(0, 0, 360, 1080);
      g.fillStyle = '#23272a';
      g.beginPath(); g.moveTo(180, 110); g.quadraticCurveTo(205, 118, 200, 150); g.lineTo(212, 190); g.quadraticCurveTo(240, 130, 262, 105); g.quadraticCurveTo(280, 210, 232, 265); g.lineTo(212, 290); g.lineTo(236, 345); g.lineTo(180, 325); g.lineTo(124, 345); g.lineTo(148, 290); g.lineTo(128, 265); g.quadraticCurveTo(80, 210, 98, 105); g.quadraticCurveTo(120, 130, 148, 190); g.lineTo(162, 150); g.quadraticCurveTo(150, 118, 180, 110); g.fill();
      g.beginPath(); g.ellipse(180, 372, 82, 26, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#8f9190'; g.textAlign = 'center'; g.font = '600 74px Georgia, "Times New Roman", serif';
      for (const [t, y] of [['KATYN', 505], ['1940', 640]] as const) g.fillText(t, 180, y, 300);
      g.fillStyle = '#26241f'; g.fillRect(95, 735, 170, 270);
      g.strokeStyle = '#57513f'; g.lineWidth = 6; g.strokeRect(95, 735, 170, 270);
    });
    add(new THREE.PlaneGeometry(k.wide - .02, k.base - .1).translate(0, k.base / 2, k.deep / 2 + .012), new THREE.MeshStandardMaterial({ map: front, roughness: .5 }), statue);
    this.group.add(statue);

    // the name wall: `wall` runs along its middle with the street on the left
    const mid = smooth(pairs(k.wall), 5), out = beside(mid, .25), back = beside(mid, -.25), low = Math.min(...mid.map(([x, y]) => ground(x, y))), hi = low + k.wallHeight;
    const stone = new Solid();
    ribbon(stone, out, back, low - .4, hi, 0x1d1f21);
    const seats = k.seats.map((s) => smooth(pairs(s), 5));
    for (const s of seats) ribbon(stone, beside(s, .28), beside(s, -.28), Math.min(...s.map(([x, y]) => ground(x, y))) - .3, Math.min(...s.map(([x, y]) => ground(x, y))) + k.seatHeight, 0x8d8a83);
    // in front of it a planted bed inside a kerb and a low rail
    const kerb = beside(mid, 1.55), bed = beside(mid, 1.3), soil = Math.max(...kerb.map(([x, y]) => ground(x, y))) + .1; // clear of the paving
    ribbon(stone, kerb, bed, low - .4, soil + .14, 0x8a8781);
    ribbon(stone, beside(mid, 1.2), beside(mid, .35), low - .3, soil + .3, 0x2f3f27);
    for (let i = 1; i < bed.length; i++) {
      const [ax, ay] = bed[i - 1], [bx, by] = bed[i], l = Math.hypot(bx - ax, by - ay), a = Math.atan2(by - ay, bx - ax), n = Math.max(1, Math.round(l / .16));
      for (const z of [.2, .47]) stone.box((ax + bx) / 2, (ay + by) / 2, soil + z, soil + z + .035, l, .035, a, 0x17191a);
      for (let q = 0; q < n; q++) stone.box(ax + ((bx - ax) * q) / n, ay + ((by - ay) * q) / n, soil + .1, soil + .5, .018, .018, a, 0x17191a);
    }
    const built = stone.mesh('katyn-wall');
    built.userData.poi = k.id;
    this.pickables.push(built);
    this.group.add(built);
    const words = canvasTexture(1536, 256, (g) => {
      g.fillStyle = '#1b1d1f'; g.fillRect(0, 0, 1536, 256);
      g.fillStyle = '#b9b6ad'; g.textAlign = 'center';
      g.font = '500 92px Georgia, "Times New Roman", serif'; g.fillText('KATYN MEMORIAL', 768, 108, 860);
      g.font = '500 56px Georgia, "Times New Roman", serif'; g.fillText('EXCHANGE PLACE PLAZA', 768, 180, 800);
    });
    const sheet = beside(mid, .262), pos: number[] = [], uv: number[] = [], run = [0];
    for (let i = 1; i < sheet.length; i++) run.push(run[i - 1] + Math.hypot(sheet[i][0] - sheet[i - 1][0], sheet[i][1] - sheet[i - 1][1]));
    const all = run[run.length - 1], foot = low + .1;
    for (let i = 1; i < sheet.length; i++) {
      const P = (j: number, z: number) => { pos.push(sheet[j][0], z, -sheet[j][1]); uv.push(run[j] / all, (z - foot) / (hi - foot)); };
      for (const [j, z] of [[i - 1, foot], [i, foot], [i, hi], [i - 1, foot], [i, hi], [i - 1, hi]]) P(j, z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    // you read it with north on your left, and the wall runs from south to north
    words.wrapS = THREE.RepeatWrapping; words.repeat.x = -1; words.offset.x = 1;
    add(g, new THREE.MeshStandardMaterial({ map: words, roughness: .35, side: THREE.DoubleSide }), this.group, 'katyn-name').castShadow = false;

    const front2 = beside(mid, .75);
    this.blocked = (x, y) => {
      if (Math.abs(x - k.x) > 25 || Math.abs(y - k.y) > 25) return false;
      return Math.hypot(x - k.x, y - k.y) < Math.max(k.wide, k.deep) * .62 || distance(x, y, front2) < .85 || distance(x, y, mid) < .3 || seats.some((s) => distance(x, y, s) < .32);
    };
  }
}

/** Extra points on a gentle curve through the ones given. */
function smooth(line: number[][], n: number) {
  const c = new THREE.CatmullRomCurve3(line.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
  return c.getPoints((line.length - 1) * n).map((p) => [p.x, p.y]);
}
/** A wall between two lines that run side by side. */
function ribbon(s: Solid, left: number[][], right: number[][], z0: number, z1: number, colour: number) {
  const P = ([x, y]: number[], z: number) => [x, z, -y];
  for (let i = 1; i < left.length; i++) {
    const [a, b, c, d] = [left[i - 1], left[i], right[i], right[i - 1]];
    s.quad(P(d, z1), P(c, z1), P(b, z1), P(a, z1), colour);
    s.quad(P(b, z0), P(a, z0), P(a, z1), P(b, z1), colour);
    s.quad(P(d, z0), P(c, z0), P(c, z1), P(d, z1), colour);
  }
  for (const [a, b] of [[left[0], right[0]], [right[right.length - 1], left[left.length - 1]]]) s.quad(P(a, z0), P(b, z0), P(b, z1), P(a, z1), colour);
}

/** What stands on and against the front of the PATH building: canopy, doors, glass roof and signs. */
export class PathFront {
  group = new THREE.Group();

  constructor(f: StationFront) {
    this.group.name = 'path-front';
    const [[ax, ay], [bx, by]] = pairs(f.line), l = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / l, dy = (by - ay) / l, a = Math.atan2(dy, dx), g = f.ground;
    // s runs along the front from its south end, o is how far out from the wall
    const at = (s: number, o: number): [number, number] => [ax + dx * s - dy * o, ay + dy * s + dx * o], P = (s: number, o: number, z: number) => { const [x, y] = at(s, o); return [x, g + z, -y]; };
    const RED = 0x4a1a20, CHROME = 0xb9b7ae, frame = new Solid(), glass = new Solid(), chrome = new Solid();
    const box = (b: Solid, s: number, o: number, z0: number, z1: number, long: number, deep: number, colour: number) => { const [x, y] = at(s, o); b.box(x, y, g + z0, g + z1, long, deep, a, colour); };
    const top = f.canopy.wall;
    const pane = (s0: number, s1: number, z0: number, z1: number) => box(glass, (s0 + s1) / 2, .05, z0, z1, s1 - s0, .06, 0x1d2529);
    const bars = (s: number) => box(frame, s, .08, 0, top, .13, .16, RED);
    for (const [s0, s1] of f.windows) {
      pane(s0, s1, .4, top);
      box(frame, (s0 + s1) / 2, .1, 0, .4, s1 - s0, .2, 0x9a9285); // granite sill
      for (const z of [.42, 1.5, 2.35]) box(frame, (s0 + s1) / 2, .09, z, z + .09, s1 - s0, .12, RED);
      bars(s0); bars(s1);
    }
    const plate = canvasTexture(512, 320, (c) => {
      c.fillStyle = '#23318f'; c.fillRect(0, 0, 512, 320);
      c.fillStyle = '#eef0f4'; c.fillRect(0, 0, 150, 320);
      c.fillStyle = '#23318f'; c.fillRect(52, 78, 46, 150); // a lift, drawn as a plain cage with arrows
      c.beginPath(); c.moveTo(75, 28); c.lineTo(100, 62); c.lineTo(50, 62); c.fill();
      c.beginPath(); c.moveTo(75, 286); c.lineTo(100, 246); c.lineTo(50, 246); c.fill();
      c.fillStyle = '#fff'; c.font = '600 58px Helvetica, Arial, sans-serif';
      ['Elevator to', 'PATH Trains', 'Across Plaza'].forEach((t, i) => c.fillText(t, 174, 96 + i * 76, 322));
    }), sign = new THREE.MeshStandardMaterial({ map: plate, roughness: .5 });
    for (const [s0, s1] of f.doors) {
      const m = (s0 + s1) / 2;
      pane(s0, s1, .1, top);
      for (const s of [s0, m - .05, m + .05, s1]) box(frame, s, .1, 0, 2.3, .14, .16, RED);
      for (const z of [.02, 1.0, 2.2]) box(frame, m, .1, z, z + (z === 1.0 ? .08 : .22), s1 - s0, .14, RED);
      for (const s of [m - .16, m + .16]) box(chrome, s, .22, .95, 1.35, .03, .04, CHROME);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(s1 - s0, 1.05), sign), [x, y] = at(m, .2);
      board.position.set(x, g + 2.95, -y);
      board.rotation.y = Math.atan2(-dy, -dx); // towards the plaza
      this.group.add(board);
    }
    // revolving doors: a glass drum with four leaves under a polished band
    const drum: THREE.BufferGeometry[] = [], leaf: THREE.BufferGeometry[] = [], R = f.drum / 2;
    for (const s of f.revolving) {
      const [x, y] = at(s, R * .55), put = (q: THREE.BufferGeometry, z: number) => q.translate(x, g + z, -y);
      drum.push(put(new THREE.CylinderGeometry(R, R, .55, 22), 2.62));
      for (let i = 0; i < 6; i++) { const t = (i / 6) * Math.PI * 2 + a; drum.push(put(new THREE.BoxGeometry(.05, 2.35, .05).translate(Math.cos(t) * R, 0, Math.sin(t) * R), 1.18)); }
      drum.push(put(new THREE.CylinderGeometry(.04, .04, 2.35, 8), 1.18));
      leaf.push(put(new THREE.CylinderGeometry(R - .02, R - .02, 2.3, 22, 1, true), 1.18));
      for (let i = 0; i < 4; i++) leaf.push(put(new THREE.BoxGeometry(R - .1, 2.2, .03).translate(R / 2, 0, 0).applyMatrix4(new THREE.Matrix4().makeRotationY((i * Math.PI) / 2 + a + .5)), 1.2));
      pane(s - R - .08, s + R + .08, 0, top);
      box(frame, s, .12, 2.9, top, R * 2 + .1, .2, 0x2a2426);
    }
    const polished = new THREE.MeshStandardMaterial({ color: '#8f8c84', roughness: .25, metalness: .85 }), dim = new THREE.MeshStandardMaterial({ color: '#27343a', roughness: .1, metalness: .3, transparent: true, opacity: .4, depthWrite: false });
    const mesh = (q: THREE.BufferGeometry, m: THREE.Material, name: string) => { const o = new THREE.Mesh(q, m); o.name = name; o.castShadow = o.receiveShadow = true; this.group.add(o); return o; };
    mesh(mergeGeometries(drum)!, polished, 'path-revolving-doors');
    mesh(mergeGeometries(leaf)!, dim, 'path-door-leaves').castShadow = false;
    // canopy
    const { from, to, out, edge } = f.canopy, slope = (o: number) => top + ((edge - top) * o) / out;
    frame.quad(P(to, 0, top + .12), P(to, out, edge + .12), P(from, out, edge + .12), P(from, 0, top + .12), 0x77797c);
    frame.quad(P(to, out, edge), P(to, 0, top), P(from, 0, top), P(from, out, edge), 0x5b4b4d);
    box(frame, (from + to) / 2, out, edge - .16, edge + .16, to - from, .16, RED);
    for (let s = from; s <= to + .01; s += (to - from) / 13) { const [x, y] = at(s, out / 2); frame.box(x, y, g + slope(out / 2) - .2, g + slope(out / 2) - .06, out, .1, a + Math.PI / 2, RED); }
    // the sloping glass between the two blocks, and the slats beside it
    const n = f.glass, G = (s: number, k: number, lift = 0) => P(n.from + (n.to - n.from) * s, -n.deep * k, n.low + (n.high - n.low) * k + lift);
    glass.quad(G(0, 0, .06), G(0, 1, .06), G(1, 1, .06), G(1, 0, .06), 0x35454c);
    const bar = (p: number[], q: number[], w: number, up: number) => { const d = new THREE.Vector3(q[0] - p[0], 0, q[2] - p[2]).normalize().multiplyScalar(w / 2), A = [p[0] - d.z, p[1] + up, p[2] + d.x], B = [q[0] - d.z, q[1] + up, q[2] + d.x], C = [q[0] + d.z, q[1] + up, q[2] - d.x], D = [p[0] + d.z, p[1] + up, p[2] - d.x]; frame.quad(D, C, B, A, RED); };
    for (let i = 0; i <= 5; i++) bar(G(i / 5, 0), G(i / 5, 1), .09, .1);
    for (let i = 0; i <= 5; i++) bar(G(0, i / 5), G(1, i / 5), i ? .06 : .3, .1);
    for (let z = n.low + .3; z < n.high; z += .24) { const deep = ((z - n.low) / (n.high - n.low)) * n.deep, [x, y] = at(n.to - .07, -deep / 2); frame.box(x, y, g + z, g + z + .12, deep, .12, a + Math.PI / 2, 0x53575a); }
    // the billboard without its advertising, which changes and belongs to the advertisers: src/events.ts lists events on it
    const b = f.billboard;
    box(frame, (b.from + b.to) / 2, .1, b.z[0], b.z[1], b.to - b.from, .14, 0x2c7a66);
    this.group.add(frame.mesh('path-frame'));
    const shine = glass.mesh('path-glass'), m = shine.material as THREE.MeshStandardMaterial;
    m.roughness = .12; m.metalness = .35; m.envMapIntensity = 1;
    this.group.add(shine, chrome.mesh('path-handles'));
  }
}
