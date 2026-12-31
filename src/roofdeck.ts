// Floors laid on roofs, from residents (config/local_features.json, `roofDecks`).
// The wall round the edge is a step of the building (scripts/build_layers.mjs), so src/buildings.ts makes it solid.
import * as THREE from 'three';
import type { Building, RoofFurniture } from './data';
import { pairs } from './data';
import { ENV } from './env';
import { Solid, toShape } from './waterfront';

/** Eight teak boards, 14 cm wide, with a joint in each. */
function boards() {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = c.height = 256;
  for (let i = 0; i < 8; i++) {
    g.fillStyle = ['#a9743f', '#9d6a38', '#b27d47', '#a26f3c'][(i * 5 + (i >> 1)) % 4]; g.fillRect(0, i * 32, 256, 32);
    g.fillStyle = '#4a2f1a'; g.fillRect(0, i * 32, 256, 2); g.fillRect((i * 97) % 256, i * 32, 2, 32);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** A couch, a fire pit, an umbrella and plants in pots. Their looks are illustrative. */
function furnish(f: RoofFurniture, z: number, group: THREE.Group) {
  const [ox, oy, px, py] = f.corner, a = Math.atan2(py - oy, px - ox), ex = Math.cos(a), ey = Math.sin(a);
  const at = (u: number, v: number): [number, number] => [ox + ex * u + ey * v, oy + ey * u - ex * v], s = new Solid();
  const box = (u0: number, v0: number, u1: number, v1: number, z0: number, z1: number, c: number) => { const [x, y] = at((u0 + u1) / 2, (v0 + v1) / 2); s.box(x, y, z + z0, z + z1, u1 - u0, v1 - v0, a, c); };
  const add = (g: THREE.BufferGeometry, m: THREE.Material, u: number, v: number, h: number) => { const q = new THREE.Mesh(g, m), [x, y] = at(u, v); q.position.set(x, z + h, -y); q.castShadow = q.receiveShadow = true; group.add(q); return q; };
  const WOOD = 0x6e4c2e, CUSHION = 0xd8d2c5, SEAM = .025;

  const [[a0, b0, a1, b1], [c0, d0, c1, d1]] = f.couch;
  box(a0, b0, a1, b1, .06, .26, WOOD); box(c0, d0, c1, d1, .06, .26, WOOD);
  box(a0, b0, a1, b0 + .1, .26, .72, WOOD); box(c0, b0, c0 + .1, d1, .26, .72, WOOD);
  const seats = (from: number, to: number, n: number, put: (p: number, q: number) => void) => { for (let i = 0; i < n; i++) put(from + (to - from) * i / n + SEAM / 2, from + (to - from) * (i + 1) / n - SEAM / 2); };
  seats(a0 + .1, a1, 3, (p, q) => { box(p, b0 + .1, q, b1, .26, .46, CUSHION); box(p + .02, b0 + .1, q - .02, b0 + .3, .46, .84, CUSHION); });
  seats(d0, d1, 2, (p, q) => { box(c0 + .1, p, c1, q, .26, .46, CUSHION); box(c0 + .1, p + .02, c0 + .3, q - .02, .46, .84, CUSHION); });
  box(a1 - .5, b0 + .3, a1 - .1, b0 + .42, .47, .8, 0x3f6470); box(c0 + .3, d1 - .5, c0 + .42, d1 - .1, .47, .8, 0xb5673e);

  const metal = new THREE.MeshStandardMaterial({ color: '#2b2d2f', roughness: .5, metalness: .5 }), stone = new THREE.MeshStandardMaterial({ color: '#85817b', roughness: .9 });
  const fire = new THREE.MeshStandardMaterial({ color: '#f08a2c', emissive: '#ff7a1e', emissiveIntensity: .6, roughness: 1 });
  const [fu, fv] = f.pit;
  add(new THREE.CylinderGeometry(.48, .42, .4, 24), stone, fu, fv, .2);
  add(new THREE.CylinderGeometry(.38, .38, .03, 20), metal, fu, fv, .4);
  for (const [du, dv, h] of [[0, 0, .36], [.13, .05, .25], [-.11, .08, .27], [.02, -.13, .23]]) add(new THREE.ConeGeometry(.08, h, 7), fire, fu + du, fv + dv, .41 + h / 2).castShadow = false;
  // after dark the fire shows more and lights the boards around it
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = c.height = 128;
  const spread = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  spread.addColorStop(0, '#ff9a45'); spread.addColorStop(.4, '#8a4313'); spread.addColorStop(1, '#000');
  g.fillStyle = spread; g.fillRect(0, 0, 128, 128);
  const light = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 });
  const pool = add(new THREE.CircleGeometry(1.75, 32), light, fu, fv, .03);
  pool.rotation.x = -Math.PI / 2; pool.castShadow = pool.receiveShadow = false;
  pool.onBeforeRender = () => { light.opacity = ENV.uNight.value * .75; fire.emissiveIntensity = .6 + ENV.uNight.value * 2.4; };

  // an umbrella on a side pole, its arm reaching over the couch
  const { pole, middle, radius, height } = f.umbrella, [ax, ay] = at(...pole), [mx, my] = at(...middle), reach = Math.hypot(mx - ax, my - ay);
  const cloth = new THREE.MeshStandardMaterial({ color: '#e9e2d2', roughness: .95, side: THREE.DoubleSide });
  add(new THREE.BoxGeometry(.75, .1, .75), metal, pole[0], pole[1], .05).rotation.y = a;
  add(new THREE.CylinderGeometry(.045, .045, height + .75, 10), metal, pole[0], pole[1], (height + .75) / 2);
  add(new THREE.BoxGeometry(reach, .06, .06), metal, (pole[0] + middle[0]) / 2, (pole[1] + middle[1]) / 2, height + .7).rotation.y = Math.atan2(my - ay, mx - ax);
  add(new THREE.ConeGeometry(radius, .55, 8, 1, true), cloth, middle[0], middle[1], height + .3);
  add(new THREE.CylinderGeometry(radius, radius, .16, 8, 1, true), cloth, middle[0], middle[1], height - .05);

  f.plants.forEach(([u, v, kind, size], n) => {
    let seed = n * 97.13 + 1;
    const r = () => { seed = Math.sin(seed * 12.9898 + 4.1) * 43758.5453; return seed -= Math.floor(seed); };
    const [x, y] = at(u, v), tall = (kind === 'tree' ? .42 : .36) * size, wide = (kind === 'grass' ? .2 : .24) * size;
    add(new THREE.CylinderGeometry(wide, wide * .74, tall, 18), POTS[n % POTS.length], u, v, tall / 2);
    add(new THREE.CylinderGeometry(wide * .9, wide * .9, .02, 18), SOIL, u, v, tall + .002);
    if (kind === 'grass') {
      for (let i = 0; i < 46; i++) {
        const t = r() * 6.283, h = (.5 + r() * .4) * size, out = (.1 + r() * .34) * size, w = .014, cx = Math.cos(t), sx = Math.sin(t), P = (q: number, lift: number, side: number) => [x + cx * q - sx * side, z + tall + lift, -(y + sx * q + cx * side)];
        const green = [0x6f8a3c, 0x86a04a, 0x5c7a35][i % 3];
        s.quad(P(.03, 0, -w), P(.03, 0, w), P(out * .45, h * .7, w), P(out * .45, h * .7, -w), green);
        s.quad(P(out * .45, h * .7, -w), P(out * .45, h * .7, w), P(out, h, .002), P(out, h, -.002), green);
      }
      return;
    }
    const tree = kind === 'tree', middleUp = tall + (tree ? 1.05 : .28) * size, ball = (tree ? .36 : .34) * size;
    if (tree) add(new THREE.CylinderGeometry(.018, .026, middleUp - tall, 6), BARK, u, v, (tall + middleUp) / 2);
    for (let i = 0; i < (tree ? 260 : 220); i++) {
      // leaves all through a rounded crown, thickest near its outside
      const t = r() * 6.283, k = r() * 2 - 1, q = ball * (.45 + .6 * Math.sqrt(r())), flat = Math.sqrt(1 - k * k), L = (.05 + r() * .035) * Math.sqrt(size);
      const p = [x + Math.cos(t) * flat * q, z + middleUp + k * q * (tree ? 1.05 : .85), -(y + Math.sin(t) * flat * q)], d1 = [r() - .5, r() - .5, r() - .5], d2 = [r() - .5, r() - .5, r() - .5], go = (m: number, o: number) => p.map((e, w) => e + d1[w] * m * L * 2 + d2[w] * o * L * 1.1);
      s.quad(go(-1, 0), go(0, 1), go(1, 0), go(0, -1), (tree ? [0x5d7550, 0x6d8660, 0x4c6443] : [0x3f6b33, 0x4e7d3d, 0x335a2b])[i % 3]);
    }
  });
  const all = s.mesh('roof-furniture');
  group.add(all);
}
const POTS = ['#b5653f', '#e6e2d9', '#44484a'].map((color) => new THREE.MeshStandardMaterial({ color, roughness: .85 }));
const SOIL = new THREE.MeshStandardMaterial({ color: '#33271d', roughness: 1 }), BARK = new THREE.MeshStandardMaterial({ color: '#6b5640', roughness: 1 });

export function roofDecks(buildings: Building[]) {
  const group = new THREE.Group();
  group.name = 'roof-decks';
  const decked = buildings.filter((b) => b.deck);
  if (!decked.length) return group;
  const teak = new THREE.MeshStandardMaterial({ map: boards(), roughness: .75, side: THREE.DoubleSide });
  for (const b of decked) {
    // boards run along the longest wall
    const p = pairs(b.deck!.ring), long = p.map(([x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return [u - x, v - y]; }).sort((q, r) => Math.hypot(r[0], r[1]) - Math.hypot(q[0], q[1]))[0];
    const l = Math.hypot(long[0], long[1]), ex = long[0] / l, ey = long[1] / l, [ox, oy] = p[0], z = b.gnd + b.h + .05;
    const g = new THREE.ShapeGeometry(toShape([b.deck!.ring])), pos = g.getAttribute('position'), uv = g.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      uv.setXY(i, ((x - ox) * ex + (y - oy) * ey) / 2.2, (-(x - ox) * ey + (y - oy) * ex) / 1.12);
      pos.setXYZ(i, x, z, -y);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, teak);
    m.receiveShadow = true;
    group.add(m);
    if (b.deck!.furniture) furnish(b.deck!.furniture, z, group);
    if (!b.deck!.doors.length) continue;
    const s = new Solid(), panes = new Solid();
    for (const { line: [ax, ay, bx, by] } of b.deck!.doors) {
      const w = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / w, dy = (by - ay) / w, a = Math.atan2(dy, dx);
      const part = (from: number, to: number, lo: number, hi: number, out: number, c: number, into = s) => into.box(ax + dx * (from + to) / 2 - dy * out / 2, ay + dy * (from + to) / 2 + dx * out / 2, z + lo, z + hi, to - from, out, a, c);
      part(-.06, w + .06, 0, 2.14, .05, 0x2b2e30); // frame, then one sheet of glass in it
      part(.05, w - .05, .1, 2.05, .07, 0x9fb6bf, panes);
      const on = (u: number, h: number) => [ax + dx * u - dy * .073, z + h, -(ay + dy * u + dx * .073)];
      for (const [h, tall] of [[.55, .34], [1.05, .14]]) panes.quad(on(.05, h), on(w - .05, h + .5), on(w - .05, h + .5 + tall), on(.05, h + tall), 0xd3e0e4); // light caught by the glass
      part(w - .13, w - .1, .85, 1.25, .12, 0xc4c7c8); // handle
    }
    const glass = panes.mesh('roof-glass');
    Object.assign(glass.material as THREE.MeshStandardMaterial, { roughness: .15, envMapIntensity: .8 });
    group.add(s.mesh('roof-doors'), glass);
  }
  return group;
}
