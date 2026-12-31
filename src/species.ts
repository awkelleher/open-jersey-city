// Street trees with a shape of their own. The city's inventory gives each tree's species, place and
// trunk width; treeForm() turns the width into a height. The six growth habits below follow how each
// genus usually grows. Limbs and leaves are ILLUSTRATIVE: nobody has measured these trees' crowns.
import * as THREE from 'three';
import type { Tree } from './data';
import { ENV, LAMP_GLSL, lampUniforms, lampLit } from './env';
import { dress, dressed, seasonal, seasonShader, seasonShadow, twigSheet, type Look } from './season';

type LeafShape = 'lobed' | 'oak' | 'oval' | 'long' | 'heart';
interface Habit {
  /** height and crown radius against treeForm() */
  tall: number; wide: number;
  /** where the crown starts, and where limbs leave the trunk, as shares of the height */
  base: number; from: [number, number];
  limbs: number; rise: number;
  /** crown radius at share t of its depth, 0 at the bottom */
  profile: (t: number) => number;
  cards: number; size: number; leaf: LeafShape; hue: number; tint: string; bark: string; mottled?: boolean;
}
const dome = (from: number, to: number, power: number) => (t: number) => Math.pow(Math.max(0, Math.sin(Math.PI * (from + (to - from) * t))), power);

const HABITS = {
  /** London plane: a tall open crown on heavy limbs, over pale flaking bark */
  plane: { tall: 1.12, wide: 1.36, base: .33, from: [.27, .52], limbs: 8, rise: .55, profile: dome(.13, .95, .62), cards: 1250, size: .215, leaf: 'lobed', hue: 74, tint: '#c3c7a2', bark: '#b3a78c', mottled: true },
  /** maples and lindens: a dense, even oval */
  round: { tall: 1, wide: 1.2, base: .29, from: [.24, .57], limbs: 9, rise: .75, profile: dome(.12, .97, .7), cards: 1350, size: .21, leaf: 'lobed', hue: 80, tint: '#b0b893', bark: '#8b8177' },
  /** pin oak: a straight leader with low limbs that reach out and droop */
  oak: { tall: 1.08, wide: 1.26, base: .27, from: [.26, .84], limbs: 15, rise: .1, profile: (t) => Math.min(1, .62 + t * 2.4) * Math.pow(1 - t * .93, .62), cards: 1250, size: .2, leaf: 'oak', hue: 77, tint: '#abb38c', bark: '#786e65' },
  /** callery pear and hornbeam: an upright teardrop, dense and dark */
  pear: { tall: 1, wide: 1.02, base: .27, from: [.21, .44], limbs: 11, rise: 1.5, profile: (t) => 1.62 * Math.pow(t + .03, .42) * Math.pow(1.02 - t, .66), cards: 1400, size: .195, leaf: 'oval', hue: 84, tint: '#a3b18a', bark: '#80776d' },
  /** zelkova: limbs fan up from one fork into a wide, flat-topped vase */
  vase: { tall: 1, wide: 1.42, base: .34, from: [.22, .3], limbs: 11, rise: 1.15, profile: (t) => (.34 + .7 * THREE.MathUtils.smoothstep(t, 0, .68)) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, t - .66) / .345, 2))), cards: 1300, size: .185, leaf: 'long', hue: 78, tint: '#b4bd97', bark: '#8c847a' },
  /** plum, redbud and tree lilac: small and low, wider than tall */
  small: { tall: .74, wide: 1.32, base: .36, from: [.27, .44], limbs: 8, rise: .7, profile: dome(.16, .96, .6), cards: 950, size: .235, leaf: 'heart', hue: 76, tint: '#b6bd98', bark: '#6e5f56' },
} satisfies Record<string, Habit>;
export type HabitName = keyof typeof HABITS;

const OF: Record<string, HabitName> = {
  Platanus: 'plane', Acer: 'round', Tilia: 'round', Quercus: 'oak', Pyrus: 'pear', Carpinus: 'pear', Zelkova: 'vase', Ulmus: 'vase',
  Prunus: 'small', Cercis: 'small', Syringa: 'small', Malus: 'small', Amelanchier: 'small',
};
export const habitOf = (t: Tree): HabitName => OF[t.genus ?? ''] ?? 'round';

const seeded = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** Four sprigs of leaves on one sheet. */
function leafSheet(h: Habit, seed: number) {
  const S = 256, c = document.createElement('canvas'), rnd = seeded(seed); c.width = c.height = S * 2;
  const x = c.getContext('2d')!;
  // Transparent pixels keep a leaf colour, so edges do not go dark as the picture shrinks.
  x.fillStyle = `hsl(${h.hue} 30% 42%)`; x.globalAlpha = 1 / 255; x.fillRect(0, 0, S * 2, S * 2); x.globalAlpha = 1;
  const leaf = (r: number) => {
    x.beginPath();
    if (h.leaf === 'oval') x.ellipse(0, -r * .5, r * .36, r * .55, 0, 0, 7);
    else if (h.leaf === 'long') { x.moveTo(0, 0); x.quadraticCurveTo(r * .42, -r * .45, 0, -r * 1.15); x.quadraticCurveTo(-r * .42, -r * .45, 0, 0); }
    else if (h.leaf === 'heart') { x.moveTo(0, 0); x.bezierCurveTo(r * .75, r * .05, r * .5, -r * .75, 0, -r); x.bezierCurveTo(-r * .5, -r * .75, -r * .75, r * .05, 0, 0); }
    else {
      const points = h.leaf === 'oak' ? 7 : 5, deep = h.leaf === 'oak' ? .42 : .56;
      x.moveTo(0, 0);
      for (let i = 0; i <= points * 2; i++) { const a = -2.35 + 4.7 * i / (points * 2), q = r * (i % 2 ? .62 : .62 * deep + .1) * (1 + .35 * Math.cos(a)); x.lineTo(Math.sin(a) * q, -r * .42 - Math.cos(a) * q); }
    }
    x.closePath(); x.fill();
  };
  for (let k = 0; k < 4; k++) {
    x.save(); x.beginPath(); x.rect((k % 2) * S + 2, (k >> 1) * S + 2, S - 4, S - 4); x.clip(); x.translate((k % 2) * S + S / 2, (k >> 1) * S + S / 2);
    const stems = 7, spots: [number, number, number][] = [];
    x.strokeStyle = 'hsl(45 22% 30%)';
    for (let s = 0; s < stems; s++) {
      const a = s / stems * 6.28 + rnd() * .8, bend = (rnd() - .5) * 1.1;
      x.lineWidth = 2.4; x.beginPath(); x.moveTo(0, 0);
      for (let i = 1; i <= 9; i++) { const r = i / 9 * S * .43, q = a + bend * i / 9, px = Math.cos(q) * r, py = Math.sin(q) * r; x.lineTo(px, py); for (const side of [-1, 1]) spots.push([px, py, q + Math.PI / 2 + side * (.75 + rnd() * .5)]); }
      x.stroke();
    }
    spots.sort(() => rnd() - .5);
    for (const [px, py, a] of spots) {
      const r = S * (h.leaf === 'lobed' ? .092 : h.leaf === 'oak' ? .095 : .08) * (.75 + rnd() * .5), light = 40 + rnd() * 25;
      x.save(); x.translate(px, py); x.rotate(a); x.scale(.72 + rnd() * .28, 1);
      x.fillStyle = `hsl(${h.hue + (rnd() - .5) * 18} ${19 + rnd() * 11}% ${light}%)`; leaf(r);
      x.strokeStyle = `hsl(${h.hue - 8} 30% ${light + 10}%)`; x.lineWidth = 1; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -r * .85); x.stroke();
      x.restore();
    }
    x.restore();
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}

function barkSheet(h: Habit, seed: number) {
  const c = document.createElement('canvas'), rnd = seeded(seed); c.width = c.height = 256;
  const x = c.getContext('2d')!; x.fillStyle = h.bark; x.fillRect(0, 0, 256, 256);
  if (h.mottled) for (let i = 0; i < 210; i++) { // plates of older bark over fresh cream and olive
    x.fillStyle = ['#7d7560', '#cfc6a6', '#8f8c6b', '#a79b80', '#6c6554'][Math.floor(rnd() * 5)];
    const px = rnd() * 256, py = rnd() * 256, r = 5 + rnd() * 13;
    for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) { x.beginPath(); x.ellipse(px + ox, py + oy, r * .6, r, rnd(), 0, 7); x.fill(); }
  } else for (let i = 0; i < 1500; i++) { x.strokeStyle = rnd() < .62 ? '#2a221c55' : '#e0d2bd3a'; x.lineWidth = 1 + rnd() * 2.2; const px = rnd() * 256, py = rnd() * 300 - 44; x.beginPath(); x.moveTo(px, py); x.lineTo(px + rnd() * 6 - 3, py + 8 + rnd() * 38); x.stroke(); }
  const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}

interface Parts { pos: number[]; nor: number[]; uv: number[]; col: number[]; idx: number[] }
const empty = (): Parts => ({ pos: [], nor: [], uv: [], col: [], idx: [] });
function geometry(p: Parts) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(p.col, 3)); g.setIndex(p.idx);
  return g;
}

/** One tree one unit tall whose crown is one unit in radius, close up and from a distance. */
function grow(h: Habit, seed: number) {
  const rnd = seeded(seed), V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), wood = [empty(), empty()], leaves = [empty(), empty()];
  const tube = (path: THREE.Vector3[], r0: number, r1: number, around: number, far: boolean) => {
    for (const [lod, n] of [[0, around], [1, Math.max(3, around - 3)]]) {
      if (lod && !far) continue;
      const w = wood[lod], start = w.pos.length / 3, side = V(1, 0, 0), dir = V(0, 0, 0), up = V(0, 0, 0);
      let along = 0;
      path.forEach((p, i) => {
        dir.copy(path[Math.min(path.length - 1, i + 1)]).sub(path[Math.max(0, i - 1)]).normalize();
        side.addScaledVector(dir, -side.dot(dir)).normalize(); up.crossVectors(dir, side);
        const t = i / (path.length - 1), r = r0 + (r1 - r0) * t; if (i) along += p.distanceTo(path[i - 1]);
        for (let k = 0; k <= n; k++) { const a = k / n * Math.PI * 2, q = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a)); w.pos.push(p.x + q.x * r, p.y + q.y * r * .3, p.z + q.z * r); w.nor.push(q.x, q.y, q.z); w.uv.push(k / n * Math.max(1, Math.round(r0 * 26)), along * 5); w.col.push(1, 1, 1); }
      });
      for (let i = 0; i < path.length - 1; i++) for (let k = 0; k < n; k++) { const a = start + i * (n + 1) + k, b = a + n + 1; w.idx.push(a, b, a + 1, a + 1, b, b + 1); }
    }
  };
  const lean = V((rnd() - .5) * .1, 0, (rnd() - .5) * .1), top = h.base + (1 - h.base) * (h.limbs > 12 ? .9 : .5);
  const trunkAt = (y: number) => V(lean.x * y + .025 * Math.sin(y * 7 + seed), y, lean.z * y + .025 * Math.cos(y * 6 + seed));
  const girth = (y: number) => .072 * (1 - .72 * y / top) + .035 * Math.exp(-y * 45);
  const stem = Array.from({ length: 10 }, (_, i) => trunkAt(-.02 + (top + .02) * (i / 9) ** 1.4));
  // the trunk swells at the foot, so it is built ring by ring
  for (let i = 0; i < 9; i++) tube([stem[i], stem[i + 1]], girth(Math.max(0, stem[i].y)), girth(stem[i + 1].y), 10, true);

  const inside = (t: number, a: number, r: number) => { const q = r * h.profile(Math.min(1, Math.max(0, t))); return V(Math.cos(a) * q + lean.x, h.base + (1 - h.base) * t, Math.sin(a) * q + lean.z); };
  const tips: THREE.Vector3[] = [];
  const reach = (a: THREE.Vector3, b: THREE.Vector3, rise: number) => { // out first and then up, or the other way for upright trees
    const mid = V(a.x + (b.x - a.x) * (rise > 1 ? .32 : .55), a.y + (b.y - a.y) * (rise > 1 ? .52 : rise < .3 ? .75 : .42), a.z + (b.z - a.z) * (rise > 1 ? .32 : .55));
    return new THREE.QuadraticBezierCurve3(a, mid, b);
  };
  for (let i = 0; i < h.limbs; i++) {
    const s = (i + .5) / h.limbs, y = h.from[0] + (h.from[1] - h.from[0]) * s, az = i * 2.4 + rnd() * .5;
    const t = h.limbs > 12 ? Math.max(.03, (y - h.base) / (1 - h.base) + .02) : .2 + .68 * ((i * .618) % 1), root = trunkAt(y), end = inside(t, az, .72);
    if (end.y < root.y - .06) end.y = root.y - .06;
    const thick = girth(y) * (h.limbs > 12 ? .36 : .5), curve = reach(root, end, h.rise);
    tube(curve.getPoints(6), thick, thick * .36, 6, true);
    tips.push(end);
    for (let j = 0; j < 4; j++) {
      const p = curve.getPoint(.42 + j * .17), q = inside(t + (rnd() - .4) * .3, az + (j % 2 ? 1 : -1) * (.28 + rnd() * .5), .78 + rnd() * .16);
      tube(reach(p, q, h.rise).getPoints(4), thick * .34, thick * .1, 4, false);
      tips.push(q, p.clone().lerp(q, .62));
    }
  }
  for (let i = 0; i < 7; i++) tips.push(inside(.62 + .055 * i, i * 2.4, .45 * rnd() + .12));

  const n = h.cards, out = V(0, 0, 0), a1 = V(0, 0, 0), a2 = V(0, 0, 0);
  for (let i = 0; i < n; i++) {
    const loose = rnd() < .34, p = loose ? inside((i / n * 1.618 * 7) % 1, rnd() * 6.28, .62 + .4 * Math.sqrt(rnd())) : tips[i % tips.length].clone().add(V(rnd() - .5, (rnd() - .5) * .5, rnd() - .5).multiplyScalar(.42));
    const t = (p.y - h.base) / (1 - h.base), r = Math.hypot(p.x - lean.x, p.z - lean.z), rim = h.profile(Math.min(1, Math.max(0, t)));
    if (t < -.04 || r > rim * 1.12 + .05) continue;
    out.set(p.x - lean.x, (t - .38) * 1.25, p.z - lean.z).normalize();
    // cards lie roughly across the way out of the crown, each turned its own way
    const face = out.clone().add(V(rnd() - .5, rnd() - .3, rnd() - .5).multiplyScalar(1.7)).normalize();
    a1.set(rnd() - .5, rnd() - .5, rnd() - .5).cross(face).normalize(); a2.crossVectors(face, a1);
    const deep = THREE.MathUtils.smoothstep(r / Math.max(.05, rim), .25, 1), light = (.5 + .5 * deep) * (.8 + .28 * Math.min(1, Math.max(0, t))) * (.9 + rnd() * .2), cell = Math.floor(rnd() * 4);
    for (const lod of i % 2 ? [0] : [0, 1]) {
      const L = leaves[lod], v = L.pos.length / 3, half = h.size * (.82 + rnd() * .36) * (lod ? .74 : .5);
      for (const [u, w] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        // y is stretched by the tree's height, x and z by its spread; .32 keeps the cards about square
        L.pos.push(p.x + (a1.x * u + a2.x * w) * half, p.y + (a1.y * u + a2.y * w) * half * .32, p.z + (a1.z * u + a2.z * w) * half);
        const q = out.clone().addScaledVector(face, .28).normalize(); L.nor.push(q.x, q.y, q.z);
        L.uv.push((cell % 2 + (u + 1) / 2) / 2, ((cell >> 1) + (w + 1) / 2) / 2); L.col.push(light, light, light * .96);
      }
      L.idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
  }
  return { wood: wood.map(geometry), leaves: leaves.map(geometry) };
}

/** Trees with a shape of their own, drawn at two levels of detail around the camera. */
export class SpeciesTrees {
  group = new THREE.Group();
  private sets: { trees: number[]; near: THREE.InstancedMesh[]; far: THREE.InstancedMesh[] }[] = [];
  private place = new Map<number, { m: THREE.Matrix4; tint: THREE.Color }>();

  constructor(private trees: Tree[], readonly mine: number[], form: (t: Tree) => { height: number; crownR: number }, floor: (x: number, y: number) => number) {
    this.group.name = 'species-trees';
    const m = (g: THREE.BufferGeometry, mat: THREE.Material, n: number) => { const o = new THREE.InstancedMesh(g, mat, n); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.count = 0; this.group.add(o); return o; };
    (Object.entries(HABITS) as [HabitName, Habit][]).forEach(([name, h], k) => {
      const list = mine.filter((i) => habitOf(trees[i]) === name);
      if (!list.length) return;
      const g = grow(h, 11 + k * 7), leaf = leafMaterial(leafSheet(h, 40 + k)), wood = lampLit(new THREE.MeshLambertMaterial({ map: barkSheet(h, 70 + k) }), .8);
      for (const q of g.leaves) seasonal(q, list.length);
      const colour = new THREE.Color(h.tint);
      for (const i of list) {
        const t = trees[i], f = form(t), a = i * 2.4, v = ((i * 7919) % 97) / 97;
        const wide = f.crownR * h.wide * (.94 + .14 * v);
        const mat = new THREE.Matrix4().compose(new THREE.Vector3(t.x, floor(t.x, t.y), -t.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a), new THREE.Vector3(wide, f.height * h.tall * (.95 + .12 * (1 - v)), wide));
        const tint = colour.clone().offsetHSL((v - .5) * .02, 0, (v - .5) * .05);
        if (t.condition === 'Poor') tint.lerp(new THREE.Color('#b5a868'), .4);
        this.place.set(i, { m: mat, tint });
      }
      this.sets.push({ trees: list, near: [m(g.wood[0], wood, list.length), m(g.leaves[0], leaf, list.length)], far: [m(g.wood[1], wood, list.length), m(g.leaves[1], leaf, list.length)] });
      const set = this.sets[this.sets.length - 1];
      for (const o of [set.near[1], set.far[1]]) o.customDepthMaterial = seasonShadow(cards());
    });
  }

  /** `shown`: the trees to draw; those within `close` metres get every leaf. */
  update(cam: THREE.Vector3, selected: number, shown: Set<number>, close: number, looks: Look[]) {
    const red = new THREE.Color('#ff7a4d'), plain = new THREE.Color(1, 1, 1);
    for (const s of this.sets) {
      let near = 0, far = 0;
      for (const i of s.trees) {
        if (!shown.has(i)) continue;
        const t = this.trees[i], p = this.place.get(i)!, by = Math.hypot(cam.x - t.x, cam.z + t.y, cam.y - t.g) < close, k = by ? near++ : far++;
        dress((by ? s.near : s.far)[1].geometry, k, looks[i]);
        (by ? s.near : s.far).forEach((o, j) => { o.setMatrixAt(k, p.m); o.setColorAt(k, i === selected ? red : j ? p.tint : plain); });
      }
      dressed(s.near[1].geometry); dressed(s.far[1].geometry);
      for (const [list, n] of [[s.near, near], [s.far, far]] as const) for (const o of list) { o.count = n; o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; }
    }
  }
}

let twigs: THREE.Texture | undefined;
const cards = () => ({ corners: 4, keep: .3, twig: twigs ??= twigSheet(2, 23, 2.8), boost: .3 });

function leafMaterial(map: THREE.Texture) {
  const m = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, vertexColors: true, alphaTest: .4, alphaToCoverage: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: ENV.uTime, uSnow: ENV.uSnow, uWind: ENV.uWind }, lampUniforms());
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec2 uWind; varying float vUpN; varying vec3 vLampAt;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vUpN = normal.y;
vLampAt = (instanceMatrix * vec4(position, 1.)).xyz - vec3(0., instanceMatrix[3].y, 0.);
float sway = uTime * 1.3 + instanceMatrix[3].x * .7 + position.y * 5.;
float blow = length(uWind);
transformed.xz += .012 * (1. + .13 * blow) * position.y * vec2(sin(sway + position.z * 4.), cos(sway * .83 + position.x * 4.));
// the crown leans with the wind and comes back between gusts
vec2 lean = uWind * (.011 + .009 * sin(uTime * 1.9 + dot(instanceMatrix[3].xz, vec2(.06, .04)))) * position.y * position.y;
transformed.xz += vec2(dot(instanceMatrix[0].xz, lean), dot(instanceMatrix[2].xz, lean)) / vec2(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz));
transformed.y += .0022 * sin(uTime * 3.1 + dot(position, vec3(31., 47., 23.)));`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSnow; varying float vUpN; varying vec3 vLampAt;' + LAMP_GLSL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * obLamp(vLampAt.xz, vLampAt.y - .8) * 1.2;')
      // Both sides of a leaf are lit by where it sits in the crown; flipping the back gives black blotches.
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      // pictures shrink with distance and lose their thin parts: make up for it, or the crown goes bald
      .replace('#include <alphatest_fragment>', 'diffuseColor.a *= 1. + (vBare > .5 ? 0. : .55) * clamp(log2(max(1., 512. * length(fwidth(vMapUv)))), 0., 3.);\n#include <alphatest_fragment>')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(.92, .94, .97), uSnow * (.35 + .5 * smoothstep(.0, .7, vUpN)) * (1. - .55 * vBare));')
      // sun through the leaves, strongest when looking towards it
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.indirectDiffuse *= 1.7; // light that filters down through the crown
#if NUM_DIR_LIGHTS > 0
{ float through = max(0., dot(-normalize(vViewPosition), directionalLights[0].direction));
  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.05, 1.02, .6) * directionalLights[0].color * RECIPROCAL_PI * (.05 + .2 * through * through) * smoothstep(.55, 1., vColor.r) * (1. - vBare); }
#endif`);
    seasonShader(sh, cards());
  };
  m.customProgramCacheKey = () => 'jc-leaf-v4';
  return m;
}
