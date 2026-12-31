// The trees through the year. Each tree's kind is the city's record; the dates below are ILLUSTRATIVE, a general
// habit for this climate, since nobody has written down when these trees come into leaf or drop it (BASELINE.md).
import * as THREE from 'three';
import type { Tree } from './data';

/** Days of the year: leaves open, are full, start to turn, have turned, start to fall, are gone. */
type Year = [number, number, number, number, number, number];
const USUAL: Year = [105, 128, 286, 308, 302, 336];
interface Habit { /** days earlier (-) or later than usual, in spring and in autumn */ spring?: number; autumn?: number; /** autumn colours, one per tree */ turns: string[]; /** flowers before the leaves: colour, first day, last day */ bloom?: [string, number, number] }
const BY_GENUS: Record<string, Habit> = {
  Acer: { turns: ['#d9702a', '#c8402a', '#e2a13a', '#b5472c'] },
  Platanus: { spring: 8, autumn: 9, turns: ['#b08a48', '#a27a40', '#bd9a4e'] },
  Gleditsia: { spring: 9, autumn: -9, turns: ['#e3bd3c', '#dcb145'] },
  Pyrus: { spring: -10, autumn: 15, turns: ['#9c3b2c', '#b8552c', '#7f2f33'], bloom: ['#f7f5ec', 88, 107] },
  Tilia: { autumn: -5, turns: ['#d6b440', '#c9a742'] },
  Zelkova: { turns: ['#b9622f', '#c98638', '#a5502f'] },
  Prunus: { spring: -4, autumn: -2, turns: ['#c9682f', '#b34a30'], bloom: ['#f3cdd6', 95, 114] },
  Quercus: { spring: 5, autumn: 13, turns: ['#9d4a2b', '#a8622f', '#8a4a2c'] },
  Ginkgo: { spring: 3, autumn: 6, turns: ['#f0c832', '#ecc03a'] },
  Styphnolobium: { spring: 8, autumn: 3, turns: ['#cdbb55'] },
  Ulmus: { turns: ['#d2ac42', '#c49a40'] },
  Carpinus: { turns: ['#d39a3c', '#c27a35'] },
  Cercis: { autumn: -4, turns: ['#d6b344'], bloom: ['#d58bb6', 104, 121] },
  Malus: { turns: ['#c9963c'], bloom: ['#f6dfe2', 107, 122] },
  Magnolia: { spring: -2, turns: ['#b8924a'], bloom: ['#f0dbe2', 88, 106] },
  Liquidambar: { autumn: 8, turns: ['#a83434', '#cf6a2c', '#7b2f4a'] },
};
const EVERGREEN = new Set(['Pinus', 'Picea', 'Abies', 'Tsuga', 'Cedrus', 'Juniperus', 'Thuja', 'Ilex', 'Taxus', 'Chamaecyparis', 'Cupressus']);
const OTHER: Habit = { turns: ['#d0a441', '#c48a3a', '#b9702f'] };

export const dayOfYear = (month: number, day: number) => Math.round((Date.UTC(2026, month - 1, day) - Date.UTC(2026, 0, 1)) / 864e5) + 1;
const ramp = (x: number, a: number, b: number) => THREE.MathUtils.smoothstep(x, a, b);

export interface Look { /** share of the leaves on the tree */ leaf: number; /** a colour laid over the leaves, and how much of it */ coat: THREE.Color; mix: number }
/** How the `i`th tree looks on a day of the year. */
export function look(t: Pick<Tree, 'genus'> & { leafType?: string }, i: number, day: number): Look {
  if (EVERGREEN.has(t.genus ?? '') || t.leafType === 'needleleaved') return { leaf: 1, coat: new THREE.Color(), mix: 0 };
  const h = BY_GENUS[t.genus ?? ''] ?? OTHER, own = (i * 2654435761 >>> 0) / 4294967296, early = (own - .5) * 11;
  const s = (h.spring ?? 0) + early * .6, a = (h.autumn ?? 0) + early, y = USUAL;
  const open = ramp(day, y[0] + s, y[1] + s), turned = ramp(day, y[2] + a, y[3] + a), gone = ramp(day, y[4] + a, y[5] + a);
  if (h.bloom && day < h.bloom[2] + early * .3) {
    const flower = ramp(day, h.bloom[1] + early * .3, h.bloom[1] + 7 + early * .3) * .85;
    if (flower > open) return { leaf: flower, coat: new THREE.Color(h.bloom[0]), mix: 1 };
  }
  if (turned > 0) return { leaf: 1 - gone, coat: new THREE.Color(h.turns[(i * 7919) % h.turns.length]), mix: turned * .94 };
  return { leaf: open, coat: new THREE.Color('#a9c94e'), mix: .55 * (1 - ramp(day, y[1] + s, y[1] + s + 26)) };
}

/** Lawns by day of the year: colour, and how much of it covers the photo, which was flown in March before the grass greened up. */
const LAWN: [number, string, number][] = [[1, '#8e8859', .66], [68, '#8e8859', .6], [92, '#81884a', .7], [112, '#678c3c', .84], [160, '#5d8237', .86], [215, '#71843d', .84], [262, '#618136', .85], [305, '#6e7d3c', .8], [335, '#878451', .7], [352, '#8e8859', .66], [366, '#8e8859', .66]];
export function lawn(day: number, out: THREE.Vector4) {
  const i = Math.max(1, LAWN.findIndex(([d]) => d >= day)), [a, ca, wa] = LAWN[i - 1], [b, cb, wb] = LAWN[i], t = THREE.MathUtils.clamp((day - a) / (b - a), 0, 1);
  const c = new THREE.Color(ca).lerp(new THREE.Color(cb), t);
  return out.set(c.r, c.g, c.b, wa + (wb - wa) * t);
}

/** What a leaf card needs to know of its tree, one entry per tree drawn. */
export function seasonal(g: THREE.BufferGeometry, n: number) {
  g.setAttribute('aLeaf', new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1));
  g.setAttribute('aCoat', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
  return g;
}
export function dress(g: THREE.BufferGeometry, slot: number, l: Look) {
  (g.getAttribute('aLeaf') as THREE.InstancedBufferAttribute).setX(slot, l.leaf);
  (g.getAttribute('aCoat') as THREE.InstancedBufferAttribute).setXYZW(slot, l.coat.r, l.coat.g, l.coat.b, l.mix);
}
export function dressed(g: THREE.BufferGeometry) { g.getAttribute('aLeaf').needsUpdate = g.getAttribute('aCoat').needsUpdate = true; }

type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string };
interface Cards { /** corners per card */ corners: number; /** share of bare cards worth drawing as twigs */ keep: number; twig: THREE.Texture; /** makes up for thin twigs fading as the picture shrinks */ boost: number }
/** Cards of leaves that fall one at a time and leave twigs behind. `shadow`: the pass that only draws shapes. */
export function seasonShader(sh: Shader, { corners, keep, twig, boost }: Cards, shadow = false) {
  sh.uniforms.uTwig = { value: twig };
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLeaf; attribute vec4 aCoat; flat varying float vBare; flat varying vec4 vCoat;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
float card = floor(float(gl_VertexID) / ${corners}. + .001), dice = fract(sin(card * 12.9898 + 4.1) * 4375.85);
vBare = step(aLeaf, dice); vCoat = aCoat;`)
    .replace('#include <project_vertex>', `if (vBare > .5 && fract(card * .618) > ${keep.toFixed(2)}) transformed = vec3(0.);\n#include <project_vertex>`);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uTwig; flat varying float vBare; flat varying vec4 vCoat;')
    .replace('#include <map_fragment>', `vec4 twig = texture2D(uTwig, vMapUv);
twig.a *= 1. + ${boost.toFixed(2)} * clamp(log2(max(1., 512. * length(fwidth(vMapUv)))), 0., 4.);
vec4 sampledDiffuseColor = mix(texture2D(map, vMapUv), twig, vBare);
diffuseColor *= sampledDiffuseColor;`);
  if (!shadow) sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb = vBare > .5 ? sampledDiffuseColor.rgb : mix(diffuseColor.rgb, vCoat.rgb * min(1.15, 4.6 * dot(diffuseColor.rgb, vec3(.3, .55, .15))), vCoat.a);`);
}
/** The same cards in the shadow pass, or bare trees would throw the shade of full ones. */
export function seasonShadow(cards: Cards) {
  const m = new THREE.MeshDepthMaterial();
  m.onBeforeCompile = (sh) => seasonShader(sh, cards, true);
  m.customProgramCacheKey = () => `jc-season-shadow-${cards.corners}-${cards.keep}-${cards.boost}`;
  return m;
}

/** Bare twigs, forking from the middle of each of `cells` x `cells` squares. */
export function twigSheet(cells: number, seed: number, width: number) {
  const S = 512 / cells, c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d')!; let r = seed;
  const rnd = () => (r = Math.imul(1664525, r) + 1013904223 >>> 0) / 4294967296;
  x.fillStyle = '#6a5d50'; x.globalAlpha = 1 / 255; x.fillRect(0, 0, 512, 512); x.globalAlpha = 1; x.lineCap = 'round';
  const grow = (px: number, py: number, a: number, len: number, w: number, deep: number) => {
    let ax = px, ay = py, b = a;
    x.lineWidth = w; x.strokeStyle = `hsl(${26 + rnd() * 10} ${9 + rnd() * 7}% ${36 + rnd() * 18}%)`; x.beginPath(); x.moveTo(ax, ay);
    const forks: [number, number, number][] = [];
    for (let i = 1; i <= 5; i++) { b += (rnd() - .5) * .42; ax += Math.cos(b) * len / 5; ay += Math.sin(b) * len / 5; x.lineTo(ax, ay); forks.push([ax, ay, b]); }
    x.stroke();
    if (deep) for (const [fx, fy, q] of forks) for (const side of deep > 1 || rnd() < .3 ? [rnd() < .5 ? -1 : 1] : []) grow(fx, fy, q + side * (.4 + rnd() * .5), len * (.38 + rnd() * .22), w * .62, deep - 1);
  };
  for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) {
    x.save(); x.beginPath(); x.rect(i * S + 2, j * S + 2, S - 4, S - 4); x.clip();
    for (let k = 0; k < 5; k++) grow((i + .5) * S, (j + .5) * S, k / 5 * 6.28 + rnd() * 1.3, S * (.2 + rnd() * .26), width, 2);
    x.restore();
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}
