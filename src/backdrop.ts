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
/** Used where OpenStreetMap records no colour. */
const STONE = ['#b9a88f', '#a8937c', '#c9bda6', '#9a8574', '#b3aca0', '#8f8a84', '#a4755c', '#cfc6b6'], GLASS = ['#7f98a8', '#6d8798', '#8fa6b2', '#5f7a8c', '#93a4ab'];

/** Extruded outlines with pointed, domed or sloping roofs where they are mapped. */
export function towers(features: SkylineData['features']) {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], c = new THREE.Color();
  let rgb = [0, 0, 0, 0];
  const v = (x: number, y: number, z: number, n: number[]) => { pos.push(x, z, -y); nor.push(n[0] * 127, n[2] * 127, -n[1] * 127, 0); col.push(...rgb); };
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
  g.setAttribute('aCol', new THREE.BufferAttribute(Uint8Array.from(col, Math.round), 4, true));
  return g;
}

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
      vertexHead: 'attribute vec4 aCol; varying vec4 vCol; varying vec3 vN;', vertex: 'vCol = aCol; vN = normal;',
      fragmentHead: `uniform float uNearest, uPlain, uNight, uSnow; uniform vec3 uSkyCol; varying vec4 vCol; varying vec3 vN;\n${GLSL_COMMON}`,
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
  float some = step(.52, obH21(id + 7.7)) * (.45 + .55 * obH21(id + 1.3)), many = mix(.27, .12 + .75 * obH21(block + 9.2) * step(.6, obH21(block + 5.5)), 1. - smoothstep(.9, 1.7, px));
  lit = mix(many, some * pane, fine) * wall;
}
diffuseColor.rgb = mix(tone, mix(tone, vec3(.62, .60, .55), .45), uPlain);
vec3 glow = mix(vec3(1., .72, .42), vec3(.85, .92, 1.), step(.6, obH21(floor(cell / vec2(14., 30.))))) * lit * uNight * .8 + tone * bare * uNight * .3;`,
      light: 'totalEmissiveRadiance += glow;',
    });
    this.towers = new THREE.Mesh(towers(sky.features), m);
    this.towers.name = 'skyline';
    this.group.add(this.river, this.shore, this.towers);
    if (sky.statue) this.group.add(this.statue = liberty(sky.statue, LAND, this.nearest));
    // Always drawn: the camera stands in the middle of it.
    for (const o of this.group.children) { o.frustumCulled = false; o.matrixAutoUpdate = false; o.raycast = () => {}; }
    this.setLook(false);
  }

  setLook(real: boolean) { this.river.material = real ? this.real : this.flat; }

  /** `street`: walking, riding or flying. `target`: distance to what the map view is centred on. */
  update(street: boolean, target: number, showTowers: boolean) {
    this.towers.visible = showTowers;
    if (this.statue) this.statue.visible = showTowers;
    this.plain.value = street ? 0 : 1;
    this.nearest.value = street ? 0 : target * 1.05;
    this.land.color.set(street ? '#8d917d' : '#e4ddd0').lerp(new THREE.Color('#dfe3e6'), ENV.uSnow.value * .8);
  }
}
