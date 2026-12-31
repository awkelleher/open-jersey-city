// The view across the river: Manhattan's towers, the far shores and the water between.
//
// Outlines, heights and roof shapes are OpenStreetMap's (scripts/lib/skyline.mjs).
// Windows, lights, haze and unrecorded colours are ILLUSTRATIVE. Everything here is
// scenery: one mesh for the towers, no shadows, nothing to click.
import * as THREE from 'three';
import type { SkylineData, World } from './data';
import { pairs } from './data';
import { ENV, GLSL_COMMON, farHaze } from './env';
import { liberty } from './liberty';
import { waterMaterial } from './waterfront';

export const LAND = 1.6; // height of the far shore, NAVD88 metres
const REACH = 14000; // how far the river is drawn
/** Which windows are lit: whole office floors, in runs, or the odd window of a home. `s` is how many windows one light stands for. */
const NIGHT = /* glsl */ `
float obLit(vec2 cell, float s, vec3 t) {
  vec2 id = floor(cell / s); float k = floor(t.x * 251.);
  float one = obH21(id + k), shine = .25 + .75 * pow(obH21(id * 1.7 + k + 3.), 1.6);
  if (t.z < .5) return step(.90 - .12 * fract(t.x * 17.), one) * shine;
  float busy = .05 + .27 * fract(t.x * 13.), floors = step(1. - busy, obH21(vec2(id.y, k + 5.))), stack = step(.89, obH21(vec2(floor(cell.y / 7.), k + 9.)));
  float run = step(.22, obH21(vec2(floor(cell.x / 7.), id.y + k)));
  return max(max(floors * run * .6, stack * step(.15, one) * step(.3, obH21(vec2(id.y, k + 2.)))), step(.93, one) * .7) * (.45 + .55 * shine);
}`;
/** Used where OpenStreetMap records no colour. */
const STONE = ['#b9a88f', '#a8937c', '#c9bda6', '#9a8574', '#b3aca0', '#8f8a84', '#a4755c', '#cfc6b6'], GLASS = ['#7f98a8', '#6d8798', '#8fa6b2', '#5f7a8c', '#93a4ab'];

/** How a tower is lit after dark (illustrative): its own number, the height of its lit crown (0: none), and offices 1, homes 0 or a floodlit mast 2. */
function night(f: SkylineData['features'][number], k: number) {
  const own = (k * 1597334677 % 4294967296) / 4294967296, ring = pairs(f.c), xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  const wide = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (f.z0 > 250 && wide < 24 && f.z1 - f.z0 > 60) return [own, 0, 2];
  const office = f.glass ? own < .8 : f.z1 > 90 && own < .55;
  return [own, f.z1 > 110 && wide > 18 && (own * 7.3) % 1 > .74 ? LAND + f.z1 - (f.rh ?? 0) : 0, office ? 1 : 0];
}

/** Extruded outlines with pointed, domed or sloping roofs where they are mapped. */
export function towers(features: SkylineData['features']) {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], tow: number[] = [], c = new THREE.Color();
  let rgb = [0, 0, 0, 0], own = [0, 0, 0];
  const v = (x: number, y: number, z: number, n: number[]) => { pos.push(x, z, -y); nor.push(n[0] * 127, n[2] * 127, -n[1] * 127, 0); col.push(...rgb); tow.push(...own); };
  const tri = (a: number[], b: number[], d: number[]) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
    for (const p of [a, b, d]) v(p[0], p[1], p[2], n.map((q) => q / l));
  };
  features.forEach((f, k) => {
    const ring = pairs(f.c), n = ring.length, hash = (k * 2654435761 % 4294967296) / 4294967296;
    const glass = f.glass || !f.col && f.z1 > 150 && hash > .35;
    c.set(f.col ?? (glass ? GLASS : STONE)[Math.floor(hash * 97) % (glass ? GLASS : STONE).length]);
    // Mapped colours are often pure white or black; far off, everything is softer.
    c.lerp(new THREE.Color('#a39b90'), f.col ? .3 : .1);
    rgb = [c.r * 255, c.g * 255, c.b * 255, glass ? 255 : f.bare ? 128 : 0];
    own = night(f, k);
    const lo = LAND + f.z0, hi = LAND + f.z1, eave = hi - (f.rh ?? 0), cx = ring.reduce((s, p) => s + p[0], 0) / n, cy = ring.reduce((s, p) => s + p[1], 0) / n;
    const a = (f.dir ?? 0) * Math.PI / 180, dx = Math.sin(a), dy = Math.cos(a), slope = ring.map(([x, y]) => x * dx + y * dy), s0 = Math.min(...slope), s1 = Math.max(...slope);
    const top = (i: number) => (f.r === 3 ? hi - f.rh! * (slope[i] - s0) / (s1 - s0 || 1) : eave);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, [ax, ay] = ring[i], [bx, by] = ring[j], l = Math.hypot(bx - ax, by - ay) || 1, m = [(by - ay) / l, -(bx - ax) / l, 0];
      for (const p of [[ax, ay, lo], [bx, by, lo], [bx, by, top(j)], [ax, ay, lo], [bx, by, top(j)], [ax, ay, top(i)]]) v(p[0], p[1], p[2], m);
      if (f.r === 1) tri([ax, ay, eave], [bx, by, eave], [cx, cy, hi]);
      if (f.r === 2) for (let q = 0; q < 3; q++) {
        const ring2 = (x: number, y: number, t: number) => [cx + (x - cx) * Math.cos(t * Math.PI / 2), cy + (y - cy) * Math.cos(t * Math.PI / 2), eave + f.rh! * Math.sin(t * Math.PI / 2)];
        const A = ring2(ax, ay, q / 3), B = ring2(bx, by, q / 3), C = ring2(bx, by, (q + 1) / 3), D = ring2(ax, ay, (q + 1) / 3);
        tri(A, B, C);
        if (q < 2) tri(A, C, D);
      }
    }
    if (f.r !== 1 && f.r !== 2) for (const t of THREE.ShapeUtils.triangulateShape(ring.map(([x, y]) => new THREE.Vector2(x, y)), [])) tri(...t.map((i) => [ring[i][0], ring[i][1], top(i)]) as [number[], number[], number[]]);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(nor, Math.round), 4, true));
  g.setAttribute('aTow', new THREE.Float32BufferAttribute(tow, 3));
  g.setAttribute('aCol', new THREE.BufferAttribute(Uint8Array.from(col, Math.round), 4, true));
  return g;
}

const BEARINGS = 1024, DARK = ENV.uCityGlow.value;

export class Backdrop {
  group = new THREE.Group();
  readonly towers: THREE.Mesh;
  readonly statue?: THREE.Mesh;
  private shore: THREE.Mesh;
  private river: THREE.Mesh;
  private flat = farHaze(new THREE.MeshLambertMaterial({ color: '#9fc3d3', polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 40 }));
  private real = waterMaterial();
  private land: THREE.MeshLambertMaterial;
  /** towers nearer than this are not drawn, so they never stand between the map view and the city */
  private nearest = { value: 0 };
  private plain = { value: 1 };
  private lamps: THREE.Points;
  /** towers whose light reaches the water: place, half width, height and strength */
  private bright: { x: number; y: number; r: number; h: number; c: number[] }[] = [];
  private glow = new Float32Array(BEARINGS * 4);
  private glowMap = new THREE.DataTexture(new Uint16Array(BEARINGS * 4), BEARINGS, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  private seenFrom = new THREE.Vector3(1e9, 0, 0);

  constructor(world: World, sky: SkylineData, extent: { x0: number; y0: number; x1: number; y1: number }) {
    const { x0, y0, x1, y1 } = extent, level = world.waterLevel;
    this.real.polygonOffset = true;
    this.real.polygonOffsetUnits = 40;
    this.group.name = 'backdrop';

    // the river around the modelled ground
    const river = new THREE.Shape([[-REACH, -REACH], [REACH, -REACH], [REACH, REACH], [-REACH, REACH]].map(([x, y]) => new THREE.Vector2(x, y)));
    river.holes.push(new THREE.Path([[x0, y0], [x0, y1], [x1, y1], [x1, y0]].map(([x, y]) => new THREE.Vector2(x, y))));
    this.river = new THREE.Mesh(new THREE.ShapeGeometry(river).rotateX(-Math.PI / 2).translate(0, level, 0), this.flat);
    this.river.name = 'far-river';

    const pos: number[] = [];
    for (const r of sky.shores) {
      const ring = pairs(r), n = ring.length;
      for (const t of THREE.ShapeUtils.triangulateShape(ring.map(([x, y]) => new THREE.Vector2(x, y)), [])) for (const i of t) pos.push(ring[i][0], LAND, -ring[i][1]);
      for (let i = 0; i < n; i++) {
        const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % n];
        pos.push(ax, level - 1, -ay, bx, level - 1, -by, bx, LAND, -by, ax, level - 1, -ay, bx, LAND, -by, ax, LAND, -ay);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    this.land = farHaze(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), `
if (vFar.x > ${x0.toFixed(1)} && vFar.x < ${x1.toFixed(1)} && -vFar.z > ${y0.toFixed(1)} && -vFar.z < ${y1.toFixed(1)}) discard;`);
    this.shore = new THREE.Mesh(g, this.land);
    this.shore.name = 'far-shore';

    const m = farHaze(new THREE.MeshLambertMaterial(), 'if (vFogDepth < uNearest) discard;', {
      uniforms: { uNearest: this.nearest, uPlain: this.plain, uNight: ENV.uNight, uSkyCol: ENV.uSkyCol, uSnow: ENV.uSnow },
      vertexHead: 'attribute vec4 aCol; attribute vec3 aTow; varying vec4 vCol; varying vec3 vN, vTow;', vertex: 'vCol = aCol; vN = normal; vTow = aTow;',
      fragmentHead: `uniform float uNearest, uPlain, uNight, uSnow; uniform vec3 uSkyCol; varying vec4 vCol; varying vec3 vN, vTow;\n${GLSL_COMMON}${NIGHT}`,
      colour: `
vec3 tone = vCol.rgb * vCol.rgb;
float bare = step(.3, vCol.a) * step(vCol.a, .7), wall = (1. - step(.5, abs(vN.y))) * (1. - bare), glass = step(.7, vCol.a), lit = 0.;
vec2 cell = vec2(dot(vFar.xz, vec2(-vN.z, vN.x)) / 3.4, vFar.y / 3.9);
float px = max(length(dFdx(cell)), length(dFdy(cell))), fine = 1. - smoothstep(.3, .75, px);
{
  vec2 f = fract(cell), id = floor(cell), block = floor(cell / 2.);
  float pane = step(.22, f.x) * step(mix(.42, .2, glass), f.y), share = mix(.45, .62, glass);
  float dark = mix(share, pane, fine) * wall;
  tone = mix(tone, mix(tone * .42, mix(vec3(.10, .15, .19), uSkyCol * .5, .5), glass), dark * .8);
  tone *= 1. - .12 * wall * obH21(floor(cell / vec2(5., 4.)) + 3.1) * (1. - smoothstep(.9, 2.5, px));
  tone = mix(tone, vec3(.8, .82, .85), uSnow * (1. - wall) * .9);
  if (uNight > .01 && wall > .5) {
    // Lights never shrink below a pixel or two: far off, one stands for several windows.
    float size = max(0., log2(px * 1.7)), n = floor(size);
    lit = mix(obLit(cell, exp2(n), vTow), obLit(cell, exp2(n + 1.), vTow), smoothstep(.35, .65, size - n)) * mix(.8, pane * 1.25, fine);
  }
}
diffuseColor.rgb = mix(tone, mix(tone, vec3(.62, .60, .55), .45), uPlain);
float own = vTow.x, late = uNight * (1. - uPlain * .6), crown = step(1., vTow.y) * wall * smoothstep(5.5, 4.5, abs(vFar.y - vTow.y + 3.5) + 2.);
diffuseColor.rgb *= 1. - .86 * uNight * (1. - uPlain); // the lit windows stand out against dark walls
vec3 lamp = own < .62 ? vec3(1., .66, .30) : own < .92 ? vec3(1., .80, .50) : vec3(.93, .95, 1.);
vec3 glow = lamp * lit * late * (.62 + .4 * fract(own * 31.)) + (crown * vec3(1., .92, .78) * .62 + step(1.5, vTow.z) * vec3(1., .84, .55) * 1.2) * late + tone * bare * uNight * .3;`,
      light: 'totalEmissiveRadiance += glow;',
    });
    this.towers = new THREE.Mesh(towers(sky.features), m);
    this.towers.name = 'skyline';
    this.lamps = this.shoreLamps(sky, x0, y0, x1, y1);
    this.group.add(this.river, this.shore, this.towers, this.lamps);
    sky.features.forEach((f, k) => {
      const ring = pairs(f.c), n = ring.length, x = ring.reduce((q, p) => q + p[0], 0) / n, y = ring.reduce((q, p) => q + p[1], 0) / n;
      if (f.z1 < 45 || Math.hypot(x, y) > 6500) return;
      const [own, crown, kind] = night(f, k), lamp = own < .62 ? [1, .66, .3] : own < .92 ? [1, .8, .5] : [.93, .95, 1];
      const power = kind === 2 ? .2 : (kind ? .16 + .24 * (own * 13 % 1) : .1) + (crown ? .16 : 0);
      this.bright.push({ x, y, r: Math.max(6, ...ring.map((p) => Math.hypot(p[0] - x, p[1] - y) * .6)), h: f.z1, c: lamp.map((q) => q * power) });
    });
    this.glowMap.wrapS = THREE.RepeatWrapping; this.glowMap.minFilter = this.glowMap.magFilter = THREE.LinearFilter;
    if (sky.statue) this.group.add(this.statue = liberty(sky.statue, LAND, this.nearest));
    // Always drawn: the camera stands in the middle of it.
    for (const o of this.group.children) { o.frustumCulled = false; o.matrixAutoUpdate = false; o.raycast = () => {}; }
    this.setLook(false);
  }

  setLook(real: boolean) { this.river.material = real ? this.real : this.flat; }

  /** Lamps along the far shores and red lights on the tallest roofs (illustrative): one picture element or two each. */
  private shoreLamps(sky: SkylineData, x0: number, y0: number, x1: number, y1: number) {
    const pos: number[] = [], col: number[] = [];
    for (const r of sky.shores) pairs(r).forEach(([ax, ay], i, ring) => {
      const [bx, by] = ring[(i + 1) % ring.length], l = Math.hypot(bx - ax, by - ay), n = Math.floor(l / 34);
      if (l > 3000) return; // the edge of the map, not a shore
      for (let k = 0; k <= n; k++) {
        const x = ax + (bx - ax) * k / (n + 1), y = ay + (by - ay) * k / (n + 1);
        if (Math.hypot(x, y) > 7000 || x > x0 && x < x1 && y > y0 && y < y1) continue;
        const v = .45 + .55 * ((pos.length * .754877) % 1);
        pos.push(x, LAND + 6, -y); col.push(v, v * .86, v * .66);
      }
    });
    const high = sky.features.filter((f) => f.z1 > 190 && Math.hypot(f.c[0], f.c[1]) < 7000);
    for (const f of high) if (!high.some((o) => o !== f && (o.z1 > f.z1 || o.z1 === f.z1 && o.id < f.id) && Math.hypot(o.c[0] - f.c[0], o.c[1] - f.c[1]) < 70)) { pos.push(f.c[0], LAND + f.z1 + 1, -f.c[1]); col.push(.8, .06, .03); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const o = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uNight: ENV.uNight, uHaze: ENV.uHaze }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, fog: false,
      vertexShader: 'uniform float uHaze; varying vec3 vC; void main() { vec4 p = modelViewMatrix * vec4(position, 1.); vC = color * exp(p.z * uHaze); gl_Position = projectionMatrix * p; gl_PointSize = clamp(5200. / -p.z, 2., 5.); }',
      fragmentShader: 'uniform float uNight; varying vec3 vC; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vC * 1.6 * (1. - smoothstep(.3, 1., r)) * uNight, 1.);\n#include <colorspace_fragment>\n}',
    }));
    o.name = 'far-lamps'; o.renderOrder = 11;
    return o;
  }

  /** What the towers' lights send over the water, seen from `p`. */
  private shine(p: THREE.Vector3) {
    if (p.distanceToSquared(this.seenFrom) < 400) return;
    this.seenFrom.copy(p);
    const g = this.glow.fill(0), out = this.glowMap.image.data as unknown as Uint16Array;
    for (const b of this.bright) {
      const dx = b.x - p.x, dy = b.y + p.z, d = Math.hypot(dx, dy);
      if (d < 300 || d > 6500) continue;
      const mid = (Math.atan2(dx, dy) / (2 * Math.PI) + .5) * BEARINGS, half = Math.max(.7, b.r / d / (2 * Math.PI) * BEARINGS), up = b.h / d, near = Math.min(1, 2200 / d);
      for (let i = Math.floor(mid - half - 1); i <= mid + half + 1; i++) {
        const k = (i % BEARINGS + BEARINGS) % BEARINGS * 4, in_ = Math.max(0, Math.min(1, half + .5 - Math.abs(i + .5 - mid))) * near;
        for (let q = 0; q < 3; q++) g[k + q] = Math.max(g[k + q], b.c[q] * in_ * Math.min(1, up * 9));
        if (in_ > .2) g[k + 3] = Math.max(g[k + 3], up);
      }
    }
    for (let i = 0; i < BEARINGS; i++) for (let q = 0; q < 4; q++) {
      const at = (k: number) => g[((i + k + BEARINGS) % BEARINGS) * 4 + q];
      out[i * 4 + q] = THREE.DataUtils.toHalfFloat(at(-1) * .25 + at(0) * .5 + at(1) * .25);
    }
    this.glowMap.needsUpdate = true;
  }

  /** `street`: walking, riding or flying. `target`: distance to what the map view is centred on. */
  update(street: boolean, target: number, showTowers: boolean, eye: THREE.Vector3) {
    this.lamps.visible = showTowers && street && ENV.uNight.value > .01;
    if (this.lamps.visible) this.shine(eye);
    ENV.uCityGlow.value = this.lamps.visible ? this.glowMap : DARK;
    this.towers.visible = showTowers;
    if (this.statue) this.statue.visible = showTowers;
    this.plain.value = street ? 0 : 1;
    this.nearest.value = street ? 0 : target * 1.05;
    this.land.color.set(street ? '#8d917d' : '#e4ddd0').lerp(new THREE.Color('#dfe3e6'), ENV.uSnow.value * .8);
  }
}
