// Adapted from Jetpack City (c) 2026 dannomayernotabot, MIT. See public/THIRD-PARTY-LICENSES.txt.
import * as THREE from 'three';
import { ENV } from '../env';

export const world = {
  time: ENV.uTime, night: ENV.uNight, wet: ENV.uWet, snow: ENV.uSnow,
  low: ENV.uSkyCol, sunColour: { value: new THREE.Color() }, sun: { value: new THREE.Vector3() },
};
export const RUBBER = 0, PAINTED = 1, METAL = 3, LEATHER = 6, WEAVE = 7;
export const NOISE = /* glsl */ `
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for(int i=0;i<4;i++){ s += a*vnoise(p); p = p*2.03+17.; a *= .5; } return s; }
`;

const SKIN = /* glsl */ `
uniform vec3 uLow, uSunColour, uSun;
float grey(vec3 c) { return dot(c, vec3(.3, .59, .11)); }
/** What curved lacquer mirrors: the same street, but nothing in it has a sharp edge, and below the horizon lies the road. */
vec3 street_(vec3 r) {
  float flat_ = length(r.xz) + 1e-3, high = r.y / flat_; vec2 d = r.xz / flat_;
  float roof = .2 + .5 * vnoise(d * 2.1 + 9.) + .16 * vnoise(d * 6.7 + 3.);
  vec3 sky = uLow * (1. - .35 * max(r.y, 0.));
  vec3 front = mix(vec3(.17, .14, .11), vec3(.27, .25, .21), vnoise(d * 3.4 + 21.)) * (uLow + .15) * (.6 + .3 * vnoise(d * 4. + 5.)) * (1. - .6 * uNight), road = vec3(.13, .13, .135) * (uLow + uSunColour * .25 + .1);
  vec3 all = mix(front, sky, smoothstep(roof - .16, roof + .2, high));
  return mix(road, all, smoothstep(-.12, .07, high)) + uSunColour * pow(max(dot(r, uSun), 0.), 900.) * 14.;
}
`;
export function patch(m: THREE.MeshStandardMaterial, key: string, vertex: [string, string], fragment: [string, string, string], last = (s: string) => s, own: Record<string, THREE.IUniform> = {}) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, ENV, { uLow: world.low, uSun: world.sun, uSunColour: world.sunColour }, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${vertex[0]}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertex[1]}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime, uNight, uWet;\n${NOISE}\n${SKIN}\n\n${fragment[0]}`)
      .replace('#include <color_fragment>', fragment[1])
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = sRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = sMetal;')
      .replace('#include <normal_fragment_maps>', fragment[2])
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += sGlow;');
    s.fragmentShader = last(s.fragmentShader);
  };
  m.customProgramCacheKey = () => key;
  return m;
}
