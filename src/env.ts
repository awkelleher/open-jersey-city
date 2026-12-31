// Uniforms shared by every custom shader (facades, roads, terrain, trees).
// atmosphere.ts writes them each frame from the weather and the time of day.
import * as THREE from 'three';

function blank() { const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); t.needsUpdate = true; return t; }

export const ENV = {
  uTime: { value: 0 },
  /** 0 = full daylight, 1 = night (drives lit windows) */
  uNight: { value: 0 },
  /** 0 dry … 1 soaked (rain) */
  uWet: { value: 0 },
  /** 0 none … 1 fully snow covered */
  uSnow: { value: 0 },
  /** 1 = interior mapping behind windows (high quality) */
  uInterior: { value: 1 },
  /** colour of the sky near the horizon, for cheap wet reflections */
  uSkyCol: { value: new THREE.Color('#c9d3dc') },
  /** wind in metres a second, east and south; how hard rain and snow are falling, 0 to 1.8 */
  uWind: { value: new THREE.Vector2() },
  rain: { value: 0 },
  snowing: { value: 0 },
  /** 0 = street lamps off, 1 = on, and where their light falls (lamps.ts): strength over the map, and the map's corner and size */
  uLampOn: { value: 0 },
  uLampMap: { value: blank() as THREE.Texture },
  uLampBox: { value: new THREE.Vector4(0, 0, 1, 1) },
  /** lawns on the day shown: their colour, and how much of it is laid over the photo (season.ts) */
  uLawn: { value: new THREE.Vector4(.1, .17, .045, .7) },
  /** the moon: direction in the scene, and how bright, 0 when it is down, new or behind cloud */
  uMoon: { value: new THREE.Vector4(0, -1, 0, 0) },
  /** what the skyline's lights send over the water, by compass bearing from the camera: colour, and how high it reaches (backdrop.ts) */
  uCityGlow: { value: blank() as THREE.Texture },
  /** how fast far-off things fade into the sky, per metre */
  uHaze: { value: 1 / 7000 },
};

/** GLSL helpers shared by the shaders. */
export const GLSL_COMMON = /* glsl */ `
// Wrap first: at scene coordinates (kilometres x frequency) the products outgrow 32-bit floats and the
// noise collapses into a visible dot grid.
float obH21(vec2 p) { p = mod(p, 289.0); p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float obNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(obH21(i), obH21(i + vec2(1.0, 0.0)), f.x), mix(obH21(i + vec2(0.0, 1.0)), obH21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float obFbm(vec2 p) { return obNoise(p) * 0.55 + obNoise(p * 2.13 + 7.1) * 0.3 + obNoise(p * 4.7 + 3.3) * 0.15; }
`;

/** Light from the street lamps on whatever stands at `xz`, `up` metres above the street. One picture for all of them: real lamps would cost far more. */
export const LAMP_GLSL = /* glsl */ `
uniform float uLampOn; uniform sampler2D uLampMap; uniform vec4 uLampBox;
vec3 obLamp(vec2 xz, float up) {
  float l = texture2D(uLampMap, vec2(xz.x - uLampBox.x, uLampBox.y - xz.y) / uLampBox.zw).r * uLampOn, h = max(0., up - 2.6) / 2.7;
  return l * exp(-h * h) * vec3(1.0, .74, .45);
}`;
export const lampUniforms = () => ({ uLampOn: ENV.uLampOn, uLampMap: ENV.uLampMap, uLampBox: ENV.uLampBox });
/** Lets the street lamps light a material that has no shader of its own. The height is taken from where each copy stands. */
const lit = new WeakSet<THREE.Material>();
export function lampLit<M extends THREE.Material>(m: M, share = .5): M {
  if (lit.has(m)) return m;
  lit.add(m);
  const before = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, r) => {
    before.call(m, sh, r);
    Object.assign(sh.uniforms, lampUniforms());
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLampAt;').replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 lp = vec4(transformed, 1.); float base = 0.;
#ifdef USE_INSTANCING
lp = instanceMatrix * lp; base = instanceMatrix[3].y;
#endif
lp = modelMatrix * lp; vLampAt = vec3(lp.x, lp.y - modelMatrix[3].y - base, lp.z); }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vLampAt;${LAMP_GLSL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * obLamp(vLampAt.xz, vLampAt.y) * ${share.toFixed(2)};`);
  };
  m.customProgramCacheKey = () => key() + '-lamp' + share;
  return m;
}

// Packed linear texture. R is aggregate, G is unsealed cracks, B is tar repairs.
// World-space sampling keeps wear continuous across adjoining road ribbons.
let wear: THREE.CanvasTexture | undefined;
export function surfaceWear() {
  if (wear) return wear;
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d')!;
  let seed = 743;
  const rand = () => (seed = Math.imul(seed,1664525)+1013904223 >>> 0)/4294967296;
  const pixels = ctx.createImageData(1024,1024);
  for(let i=0;i<pixels.data.length;i+=4) {
    pixels.data[i]=rand()*255;
    pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  ctx.globalCompositeOperation='lighter';
  const crack=(x:number,y:number,a:number,n:number,seal:boolean)=>{
    ctx.beginPath(); ctx.moveTo(x,y);
    for(let i=0;i<n;i++) {
      a+=(rand()-.5)*.87;
      x+=Math.cos(a)*6; y+=Math.sin(a)*6;
      ctx.lineTo(x+rand()*4,y+rand()*4);
    }
    ctx.strokeStyle=seal?'#0000ca':'#00ed00';
    ctx.lineWidth=seal?4.7:.65+rand()*1.5;
    ctx.stroke();
  };
  for(let i=0;i<22;i++){
    const x=rand()*1024,y=rand()*1024;
    crack(x,y,rand()*6,15+rand()*52,i<3);
    crack(x,y,rand()*6,19,false);
  }
  wear=new THREE.CanvasTexture(c);
  wear.wrapS=wear.wrapT=THREE.RepeatWrapping;
  wear.anisotropy=4;
  return wear;
}

/**
 * Gives a material the gentle haze of things kilometres away in place of the street's fog.
 * `first` runs before anything is drawn; the other pieces go where their names say.
 */
export function farHaze<M extends THREE.Material>(m: M, first = '', o: { uniforms?: Record<string, THREE.IUniform>; vertexHead?: string; vertex?: string; fragmentHead?: string; colour?: string; light?: string } = {}): M {
  m.onBeforeCompile = (sh) => hazePatch(sh, first, o);
  m.customProgramCacheKey = () => `jc-far-${first}${o.colour ?? ''}`;
  return m;
}
export function hazePatch(sh: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }, first = '', o: Parameters<typeof farHaze>[2] = {}) {
  Object.assign(sh.uniforms, { uHaze: ENV.uHaze }, o.uniforms);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vFar;\n${o.vertexHead ?? ''}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nvFar = (modelMatrix * vec4(position, 1.)).xyz;\n${o.vertex ?? ''}`);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vFar; uniform float uHaze;\n${o.fragmentHead ?? ''}`)
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${first}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${o.colour ?? ''}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.light ?? ''}`)
    .replace('#include <fog_fragment>', '#ifdef USE_FOG\ngl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1. - exp(-vFogDepth * uHaze));\n#endif');
}
