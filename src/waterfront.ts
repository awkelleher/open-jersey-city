// Water, sea walls, pier edges and docks.
//
// Outlines are OpenStreetMap's; deck heights are measured from lidar (see
// scripts/python/measure_waterfront.py). Wall and deck finishes, piles, ripples
// and the colour of the water are ILLUSTRATIVE.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { LandcoverFeature, World } from './data';
import { pairs } from './data';
import { ENV, GLSL_COMMON, farHaze, hazePatch } from './env';
import { inPolygon } from './land';

type Ground = (x: number, y: number) => number;
const WALL = 0x8d887c, COPING = 0xb3ada0, DECK = 0x9c968a, UNDER = 0x4a4740, PILE = 0x5d5448, DOCK = 0x9b8f7c;
const FOOT = 1.4; // how far walls and piles continue below the surface

/** Gathers coloured quads and boxes into one mesh. */
export class Solid {
  private pos: number[] = [];
  private col: number[] = [];
  private c = new THREE.Color();
  quad(a: number[], b: number[], c: number[], d: number[], colour: number) {
    this.c.set(colour);
    for (const v of [a, b, c, a, c, d]) { this.pos.push(v[0], v[1], v[2]); this.col.push(this.c.r, this.c.g, this.c.b); }
  }
  /** Box standing on data point (x, y), from height z0 to z1, its length along `angle`. */
  box(x: number, y: number, z0: number, z1: number, length: number, width: number, angle: number, colour: number) {
    const cx = Math.cos(angle), sx = Math.sin(angle), l = length / 2, w = width / 2;
    const P = (u: number, v: number, z: number) => [x + u * cx - v * sx, z, -(y + u * sx + v * cx)];
    const at = (z: number) => [P(-l, -w, z), P(l, -w, z), P(l, w, z), P(-l, w, z)];
    const lo = at(z0), hi = at(z1);
    this.quad(hi[0], hi[1], hi[2], hi[3], colour);
    this.quad(lo[3], lo[2], lo[1], lo[0], colour);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(lo[i], lo[j], hi[j], hi[i], colour); }
  }
  /** Flat polygon at a height that may vary by corner. */
  face(rings: number[][], z: (x: number, y: number) => number, colour: number) {
    const shape = toShape(rings), g = new THREE.ShapeGeometry(shape).toNonIndexed(), p = g.getAttribute('position');
    this.c.set(colour);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); this.pos.push(x, z(x, y), -y); this.col.push(this.c.r, this.c.g, this.c.b); }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
  mesh(name: string) {
    const m = new THREE.Mesh(this.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .93, side: THREE.DoubleSide, shadowSide: THREE.BackSide, envMapIntensity: .4 }));
    m.name = name;
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}

export function toShape(rings: number[][]) {
  const path = (r: number[]) => pairs(r).map(([x, y]) => new THREE.Vector2(x, y));
  const s = new THREE.Shape(path(rings[0]));
  s.holes.push(...rings.slice(1).map((r) => new THREE.Path(path(r))));
  return s;
}

/** Fixed piers are part of the ground; floating ones are drawn as docks at their own level. */
export const isFixedPier = (l: LandcoverFeature) => l.kind === 'pier' && !l.floating;

export function waterMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: '#44584f', roughness: .2, metalness: 0, envMapIntensity: 1.1 });
  m.onBeforeCompile = (sh) => {
    hazePatch(sh);
    Object.assign(sh.uniforms, { uTime: ENV.uTime, uNight: ENV.uNight, uMoon: ENV.uMoon, uCityGlow: ENV.uCityGlow });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWW = (modelMatrix * vec4(position, 1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uTime, uNight; uniform vec4 uMoon; uniform sampler2D uCityGlow; varying vec3 vWW;
${GLSL_COMMON}
float obWave(vec2 p) {
  return obNoise(p * .16 + vec2(uTime * .13, uTime * .05)) * 1.5 + obNoise(p.yx * .53 + vec2(-uTime * .31, uTime * .22)) * .55 + obNoise(p * 1.9 + uTime * .55) * .16;
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb *= .86 + .28 * obFbm(vWW.xz * .021 + uTime * .006);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  float px = max(length(dFdx(vWW.xz)), length(dFdy(vWW.xz)));
  float e = max(.12, px), here = obWave(vWW.xz);
  vec2 slope = vec2(obWave(vWW.xz + vec2(e, 0.)) - here, obWave(vWW.xz + vec2(0., e)) - here) / e;
  slope *= .23 * (1. - smoothstep(.6, 5., px));
  normal = normalize((viewMatrix * vec4(normalize(vec3(-slope.x, 1., -slope.y)), 0.)).xyz);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (uNight > .01) {
  // Lights across the river: each smears toward you as far as it is high, broken up by the waves.
  vec2 to = vWW.xz - cameraPosition.xz;
  float far = max(length(to), 1.), down = (cameraPosition.y - vWW.y) / far, step1 = max(length(dFdx(vWW.xz)), length(dFdy(vWW.xz)));
  vec2 w = vWW.xz + vec2(uTime * .5, uTime * .23);
  float tiny = obNoise(w.yx * 3.1 + uTime * .4), fine = obNoise(w * .95), mid = obNoise(w.yx * .31 + 5.), wide = obNoise(w * .085 + 11.);
  float wave = mix(mix(mix(tiny, fine, smoothstep(.05, .3, step1)), mid, smoothstep(.3, 1.2, step1)), wide, smoothstep(1.2, 5., step1)), chop = mix(wave, mix(fine, mid, smoothstep(.02, .3, step1)), .42);
  float glint = mix(smoothstep(.56, .82, chop) * 1.9, .55 + .5 * wave, smoothstep(5., 22., step1));
  float turn = atan(to.x, -to.y) / 6.2831853 + .5 + (mid - .5) * .006;
  vec4 city = texture2D(uCityGlow, vec2(turn, .5));
  vec3 shine = city.rgb * exp(-max(0., down - city.a * .55) / (.03 + city.a * .5)) * glint;
  float side = dot(to / far, normalize(uMoon.xz + 1e-5)), rise = uMoon.y / max(length(uMoon.xz), .05);
  shine += vec3(1., .95, .85) * uMoon.w * smoothstep(.9965, 1., side + (mid - .5) * .002) * exp(-abs(down - rise) * 1.5) * smoothstep(.55, .85, chop) * 1.3;
  totalEmissiveRadiance += shine * uNight * uNight;
}`);
  };
  m.customProgramCacheKey = () => 'jc-water-v3';
  return m;
}

export class Waterfront {
  group = new THREE.Group();
  private water: THREE.Mesh;
  private flat = farHaze(new THREE.MeshLambertMaterial({ color: '#9fc3d3' }));
  private real = waterMaterial();
  private decks: THREE.Mesh;
  /** tops of the fixed piers, which wear the same map or aerial photo as the ground */
  private tops: THREE.Mesh;
  stats = { wallMetres: 0, piles: 0, docks: 0 };

  constructor(world: World, ground: Ground, extent: { x0: number; y0: number; x1: number; y1: number }) {
    const level = world.waterLevel, waters = world.landcover.filter((l) => l.kind === 'water'), piers = world.landcover.filter((l) => l.kind === 'pier');
    const fixed = piers.filter(isFixedPier);
    // The mapped shoreline often runs along a pier's outer edge, so water is drawn under piers too.
    const g = [...waters, ...fixed].map((w) => new THREE.ShapeGeometry(toShape(w.rings)).rotateX(-Math.PI / 2).translate(0, level, 0));
    this.water = new THREE.Mesh(g.length ? mergeGeometries(g) : new THREE.BufferGeometry(), this.flat);
    this.water.name = 'water';
    this.water.receiveShadow = true;

    const s = new Solid();
    const wetAt = (x: number, y: number) => waters.some((w) => inPolygon(w.rings, x, y));
    const pierAt = (x: number, y: number) => fixed.some((p) => inPolygon(p.rings, x, y));
    const onEdge = (x: number, y: number) => x < extent.x0 + 2 || x > extent.x1 - 2 || y < extent.y0 + 2 || y > extent.y1 - 2;
    /** Walk a ring in short steps, with the direction square to each. */
    const walk = (ring: number[], visit: (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => void) => {
      const pts = pairs(ring);
      pts.forEach(([ax, ay], i) => {
        const [bx, by] = pts[(i + 1) % pts.length], len = Math.hypot(bx - ax, by - ay);
        if (len < .05) return;
        const n = Math.ceil(len / 4), nx = (by - ay) / len, ny = -(bx - ax) / len;
        for (let k = 0; k < n; k++) {
          const u = k / n, v = (k + 1) / n;
          visit(ax + (bx - ax) * u, ay + (by - ay) * u, ax + (bx - ax) * v, ay + (by - ay) * v, nx, ny);
        }
      });
    };
    const edge = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number, drop: (z: number) => number, face: number) => {
      // n points at the water
      const za = ground(ax - nx * .3, ay - ny * .3), zb = ground(bx - nx * .3, by - ny * .3);
      if (Math.max(za, zb) < level + .15) return false;
      const p = (x: number, y: number, z: number, off = 0) => [x + nx * off, z, -(y + ny * off)];
      s.quad(p(ax, ay, drop(za)), p(bx, by, drop(zb)), p(bx, by, zb + .07), p(ax, ay, za + .07), face);
      s.quad(p(ax, ay, za + .07), p(bx, by, zb + .07), p(bx, by, zb + .07, -.5), p(ax, ay, za + .07, -.5), COPING);
      s.quad(p(ax, ay, za + .07, -.5), p(bx, by, zb + .07, -.5), p(bx, by, zb - .15, -.5), p(ax, ay, za - .15, -.5), COPING);
      return true;
    };
    for (const w of waters) for (const ring of w.rings) walk(ring, (ax, ay, bx, by, nx, ny) => {
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      if (onEdge(mx, my)) return;
      const side = wetAt(mx + nx * .4, my + ny * .4), other = wetAt(mx - nx * .4, my - ny * .4);
      if (side === other || pierAt(mx, my)) return; // a seam between two water outlines, or under a pier
      const k = side ? 1 : -1;
      if (edge(ax, ay, bx, by, nx * k, ny * k, () => level - FOOT, WALL)) this.stats.wallMetres += Math.hypot(bx - ax, by - ay);
    });
    for (const pier of fixed) {
      for (const ring of pier.rings) walk(ring, (ax, ay, bx, by, nx, ny) => {
        const mx = (ax + bx) / 2, my = (ay + by) / 2, out = !inPolygon(pier.rings, mx + nx * .3, my + ny * .3), k = out ? 1 : -1;
        const ox = nx * k * .5, oy = ny * k * .5;
        if (pierAt(mx + ox, my + oy)) return;
        if (!wetAt(mx + ox, my + oy)) { // meets the land: a wall from the water up to whichever is higher
          const deck = pier.deck!, P = (x: number, y: number, z: number) => [x, z, -y];
          s.quad(P(ax, ay, level - FOOT), P(bx, by, level - FOOT), P(bx, by, Math.max(deck, ground(bx + ox, by + oy))), P(ax, ay, Math.max(deck, ground(ax + ox, ay + oy))), WALL);
          return;
        }
        edge(ax, ay, bx, by, nx * k, ny * k, (z) => z - .75, DECK);
        this.stats.piles++;
        s.box(ax - nx * k * .6, ay - ny * k * .6, level - FOOT, pier.deck! - .7, .42, .42, Math.atan2(ny, nx), PILE);
      });
      s.face(pier.rings, () => pier.deck! - .72, UNDER);
    }
    for (const pier of piers.filter((p) => p.floating)) {
      this.stats.docks++;
      s.face(pier.rings, () => pier.deck!, DECK);
      for (const ring of pier.rings) walk(ring, (ax, ay, bx, by) => s.quad([ax, level - .4, -ay], [bx, level - .4, -by], [bx, pier.deck!, -by], [ax, pier.deck!, -ay], DECK));
    }
    for (const d of world.docks) {
      this.stats.docks++;
      for (let i = 0; i + 3 < d.c.length; i += 2) {
        const [ax, ay, bx, by] = d.c.slice(i, i + 4), len = Math.hypot(bx - ax, by - ay);
        if (len > .1) s.box((ax + bx) / 2, (ay + by) / 2, d.floating ? level - .3 : d.deck - .4, d.deck, len + (d.c.length > 4 ? d.w * .4 : 0), d.w, Math.atan2(by - ay, bx - ax), d.floating ? DOCK : DECK);
      }
    }
    this.decks = s.mesh('sea-walls-and-docks');
    const W = extent.x1 - extent.x0, H = extent.y1 - extent.y0;
    const flats = fixed.map((p) => {
      const t = new THREE.ShapeGeometry(toShape(p.rings)), q = t.getAttribute('position'), uv = t.getAttribute('uv');
      for (let i = 0; i < q.count; i++) uv.setXY(i, (q.getX(i) - extent.x0) / W, (q.getY(i) - extent.y0) / H);
      t.setAttribute('uv1', new THREE.Float32BufferAttribute(new Float32Array(q.count * 2).fill(3 / 4096), 2));
      return t.rotateX(-Math.PI / 2).translate(0, p.deck!, 0);
    });
    this.tops = new THREE.Mesh(flats.length ? mergeGeometries(flats) : new THREE.BufferGeometry());
    this.tops.name = 'pier-decks';
    this.tops.receiveShadow = true;
    this.group.add(this.water, this.decks, this.tops);
    this.group.name = 'waterfront';
  }

  setLook(real: boolean, ground: THREE.Material) { this.water.material = real ? this.real : this.flat; this.tops.material = ground; }
}
