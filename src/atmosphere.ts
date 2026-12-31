// Sky, image-based lighting, fog, weather (clear / overcast / fog / rain / snow),
// precipitation particles, tone mapping, optional bloom, and quality levels.
import { StreetLight } from './streetLight';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ENV, GLSL_COMMON } from './env';

export type Weather = 'clear' | 'overcast' | 'fog' | 'rain' | 'snow';
export type Strength = 'light' | 'steady' | 'heavy';
/** What goes with a kind of weather. `wind` is in metres a second, `from` its compass bearing. */
export interface Sky { strength: Strength; wind: number; from: number; thunder: boolean; /** snow on the ground, 0 to 1; left out, it is as much as is falling */ lying?: number }
const STILL: Sky = { strength: 'steady', wind: 0, from: 270, thunder: false };
/** Against steady rain or snow: how many drops, how fast and long they are, how wet or white the ground, how thick the air. */
const FALL: Record<Strength, { drops: number; speed: number; ground: number; air: number }> = {
  light: { drops: .28, speed: .62, ground: .5, air: .5 }, steady: { drops: 1, speed: 1, ground: 1, air: 1 }, heavy: { drops: 1.8, speed: 1.25, ground: 1, air: 2 },
};
export type Quality = 'low' | 'medium' | 'high';
/** ACES filmic exposure: sunlit brick keeps texture, shade under trees keeps detail */
const EXPOSURE = .96;

interface Preset {
  label: string; sun: number; hemi: number; env: number; fog: number; haze: number; wet: number; snow: number; grip: number;
  zenith: string; horizon: string; ground: string; particles: 'rain' | 'snow' | null;
}
// Lighting presets are artistic choices (illustrative); grip values are a simple
// rule of thumb for tyre friction relative to dry pavement.
export const WEATHER: Record<Weather, Preset> = {
  clear: { label: 'Clear', sun: 1, hemi: 1.5, env: 1, fog: 0.0005, haze: 1 / 7000, wet: 0, snow: 0, grip: 1, zenith: '#287ac2', horizon: '#f2e6d6', ground: '#8f8a7e', particles: null },
  overcast: { label: 'Overcast', sun: 0.16, hemi: 1.35, env: 1.15, fog: 0.00022, haze: 1 / 6000, wet: 0, snow: 0, grip: 1, zenith: '#9aa3ad', horizon: '#c7ccd1', ground: '#8a877f', particles: null },
  fog: { label: 'Fog', sun: 0.08, hemi: 1.2, env: 1.0, fog: 0.0026, haze: 1 / 330, wet: 0.35, snow: 0, grip: 0.9, zenith: '#b9bec2', horizon: '#c9ccce', ground: '#8f8d88', particles: null },
  rain: { label: 'Rain', sun: 0.06, hemi: 1.0, env: 0.9, fog: 0.0009, haze: 1 / 1700, wet: 1, snow: 0, grip: 0.68, zenith: '#6d7680', horizon: '#9aa1a8', ground: '#6f6d68', particles: 'rain' },
  snow: { label: 'Snow', sun: 0.18, hemi: 1.3, env: 1.1, fog: 0.0011, haze: 1 / 1500, wet: 0, snow: 1, grip: 0.45, zenith: '#aeb5bd', horizon: '#d8dce1', ground: '#d6d8db', particles: 'snow' },
};

export const QUALITY: Record<Quality, { label: string; pixelRatio: number; shadowMap: number; shadowSoft: number; particles: number; interior: boolean; bloom: boolean; traffic: number }> = {
  low: { label: 'Low', pixelRatio: 1.35, shadowMap: 1024, shadowSoft: 1, particles: 3000, interior: false, bloom: false, traffic: 180 },
  medium: { label: 'Medium', pixelRatio: 1.5, shadowMap: 2048, shadowSoft: 2.2, particles: 8000, interior: true, bloom: false, traffic: 450 },
  high: { label: 'High', pixelRatio: 1.5, shadowMap: 2048, shadowSoft: 2.6, particles: 14000, interior: true, bloom: true, traffic: 800 },
};

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const SKY_FRAG = /* glsl */ `
${GLSL_COMMON}
uniform vec3 zenith; uniform vec3 horizon; uniform vec3 groundCol; uniform vec3 sunDir; uniform float sunGlow; uniform float night; uniform float flash; uniform float clearSky; uniform vec4 moon; uniform vec3 moonSun;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 c = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.26));
  c = mix(c, groundCol, 1.-smoothstep(-.08,0.,h));
  float s = max(dot(d, normalize(sunDir)), 0.0);
  // Project through a cloud layer, with a sunward sample for silver edges.
  vec2 p = 1.85*d.xz/(max(h,0.)+.19)+vec2(14.,23.);
  p += .17*vec2(obFbm(p*2.1),obFbm(p*2.4+7.));
  float wisps=obFbm(p*vec2(8.,24.))-.5;
  float mass = obFbm(p)+.16*obFbm(p*4.2)+.12*wisps+.047*(obFbm(p*62.)-.5);
  float cover = smoothstep(.555,.706,mass)*smoothstep(.008,.135,h)*sunGlow;
  float shade = obFbm(p+.18*sunDir.xz);
  vec3 cloud = mix(vec3(.52,.62,.75),vec3(1.,.974,.921),
    smoothstep(-.025,.32,mass-shade+.08*h));
  c=mix(c,cloud*(.94+.28*wisps),cover);
  c+=vec3(.038)*smoothstep(.46,.82,obFbm(p*vec2(1.7,8.)))*sunGlow;
  c += vec3(1.0, 0.86, 0.62) * (pow(s, 900.0) * 2.2 + pow(s, 12.0) * 0.33) * sunGlow;
  c *= mix(1.0, 0.06, night);
  if (night > .01) {
    // the city lights the haze low down and the undersides of clouds; the moon silvers those around it
    float m = max(dot(d, moon.xyz), 0.), up = smoothstep(.0, .12, h), halo = (pow(m, 1500.) * .22 + pow(m, 160.) * .11 + pow(m, 18.) * .03) * moon.w;
    float deck = mix(.75 + .25 * smoothstep(.3, .7, mass), smoothstep(.47, .70, mass), clearSky) * up, edge = smoothstep(-.06, .22, mass - shade);
    vec3 n = vec3(.0055, .0075, .0135) + vec3(.030, .024, .019) * exp(-max(h, 0.) * 7.);
    n += deck * (vec3(.017, .0155, .015) * (.45 + .75 * edge) + vec3(1., .93, .82) * halo * (.35 + .9 * edge)) + vec3(.8, .88, 1.) * halo * .25;
    vec3 off = (d - moon.xyz * dot(d, moon.xyz)) / .0062; // the disc, a little larger than life
    float r = dot(off, off);
    if (moon.w > 0. && r < 1. && dot(d, moon.xyz) > 0.) {
      vec3 face = off - moon.xyz * sqrt(1. - r);
      float seas = .82 + .18 * smoothstep(.35, .65, obNoise(off.xy * 2.3 + off.z * 1.7 + 4.));
      n += vec3(1., .96, .88) * 1.5 * seas * (.015 + smoothstep(-.06, .2, dot(face, moonSun))) * smoothstep(1., .82, r) * clearSky * (1. - .55 * deck);
    }
    c += n * night;
  }
  c += vec3(.42, .48, .62) * flash * (.4 + .6 * obFbm(p * .9));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

/** Reflection-probe surroundings: a low ring of brick rooflines and tree crowns around the horizon,
 * so glass, clearcoats and alloy reflect a street rather than an empty sky (illustrative, not mapped). */
function skylineBand() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 128;
  const ctx = c.getContext('2d')!;
  let seed = 11;
  const rand = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  for (let x = 0; x < 1024;) {
    const w = 24 + rand() * 70, h = 30 + rand() * 70;
    if (rand() < 0.35) {
      // tree crowns
      ctx.fillStyle = `rgb(${38 + rand() * 18},${52 + rand() * 20},${34 + rand() * 12})`;
      for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(x + rand() * w, 128 - h * (0.55 + 0.4 * rand()), 10 + rand() * 16, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillRect(x, 128 - h * 0.6, w, h * 0.6);
    } else {
      const tone = 0.6 + rand() * 0.5;
      ctx.fillStyle = `rgb(${120 * tone},${68 * tone},${52 * tone})`; // weathered brick
      ctx.fillRect(x, 128 - h, w, h);
      ctx.fillStyle = 'rgba(205,195,175,.55)'; ctx.fillRect(x, 128 - h, w, 3); // stone cornice
      ctx.fillStyle = 'rgba(20,24,30,.55)';
      for (let y = 128 - h + 10; y < 120; y += 13) for (let wx = x + 4; wx < x + w - 6; wx += 9) ctx.fillRect(wx, y, 4, 7);
    }
    x += w;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(60, 60, 14, 48, 1, true),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, transparent: true, alphaTest: 0.05 }));
  band.position.y = 5; // horizon at the bottom fifth; street below it comes from the sky dome's ground colour
  band.name = 'env-skyline';
  return band;
}

export class Atmosphere {
  weather: Weather = 'clear';
  conditions: Sky = { ...STILL };
  /** the kind of weather with its strength worked in */
  preset: Preset = WEATHER.clear;
  private wind = new THREE.Vector3();
  private hemiBase = 1; private bolt = Infinity; private nextBolt = 4;
  private still = window.matchMedia('(prefers-reduced-motion: reduce)');
  /** Lightning, 0 to 1. */
  flash = 0;
  realistic = true;
  sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private envScene = new THREE.Scene();
  private envSky: THREE.Mesh;
  private envBand: THREE.Mesh;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envDirty = true;
  private lastEnvAt = 0;
  private streetLight = new StreetLight();
  private nearGround = false;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  /** Under a roof: no rain or snow falls round the camera. */
  sheltered = false;
  private rain: THREE.LineSegments | null = null;
  private snow: THREE.Points | null = null;
  private pUniforms = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(140, 70, 140) }, uOpacity: { value: 0.5 }, uFell: { value: 0 }, uDrift: { value: new THREE.Vector2() }, uSlant: { value: new THREE.Vector3(0, 1, 0) } };
  private sunDir = new THREE.Vector3(0, 1, 0);
  private sunEl = 45;
  fog: THREE.FogExp2;
  /** called when quality changes (e.g. to rescale traffic) */
  onQuality: ((q: Quality) => void) | null = null;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera, private sun: THREE.DirectionalLight, private hemi: THREE.HemisphereLight, public quality: Quality) {
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
      uniforms: { zenith: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, groundCol: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunGlow: { value: 1 }, night: { value: 0 }, flash: { value: 0 }, clearSky: { value: 1 }, moon: ENV.uMoon, moonSun: { value: new THREE.Vector3(0, 1, 0) } },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = 10; // after everything solid, so clouds are only worked out where the sky shows
    this.sky.name = 'sky';
    scene.add(this.sky);
    this.envSky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), this.skyMat);
    this.envScene.add(this.envSky);
    this.envBand = skylineBand();
    this.envScene.add(this.envBand);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.fog = new THREE.FogExp2('#cddbe6', 0.00007);
    scene.fog = this.fog;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = EXPOSURE;
    this.buildParticles();
    this.apply();
  }

  private settle() {
    const base = WEATHER[this.weather], c = this.conditions, f = FALL[base.particles ? c.strength : 'steady'], a = c.from * Math.PI / 180;
    const snow = c.lying ?? base.snow * f.ground;
    // the sky is brighter behind light rain or snow
    const lift = base.particles && c.strength === 'light' ? WEATHER.overcast : base;
    this.preset = { ...base, sun: (base.sun + lift.sun) / 2, hemi: lift.hemi, env: lift.env, zenith: lift.zenith, horizon: lift.horizon, wet: base.wet * f.ground, snow, fog: base.fog * f.air, haze: base.haze * f.air, grip: Math.min(1 - (1 - base.grip) * f.ground, 1 - .5 * snow) };
    this.wind.set(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(c.wind);
    ENV.uWind.value.set(this.wind.x, this.wind.z).clampLength(0, 16);
    ENV.rain.value = base.particles === 'rain' ? f.drops : 0; ENV.snowing.value = base.particles === 'snow' ? f.drops : 0;
    // drops lean with the wind; a streak shows how far one falls in an instant
    this.pUniforms.uSlant.value.set(-this.wind.x * .7, 9 * f.speed, -this.wind.z * .7).multiplyScalar(.05 * f.speed);
    for (const [o, per] of [[this.rain, 2], [this.snow, 1]] as const) o?.geometry.setDrawRange(0, Math.round(QUALITY[this.quality].particles * f.drops) * per);
  }
  grip() { return this.preset.grip; }

  setWeather(w: Weather, sky: Partial<Sky> = {}) { this.weather = w; this.conditions = { ...STILL, ...sky }; this.apply(); }
  setRealistic(on: boolean) { if (this.realistic === on) return; this.realistic = on; this.apply(); }
  /** 1 draws every pixel; less draws fewer and stretches them. */
  setQuality(q: Quality, scale = 1) {
    const changed = this.quality !== q;
    this.quality = q;
    const Q = QUALITY[q];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pixelRatio) * scale);
    if (this.sun.shadow.mapSize.x !== Q.shadowMap) {
      this.sun.shadow.mapSize.set(Q.shadowMap, Q.shadowMap);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    // three r188 removed PCFSoftShadowMap: PCFShadowMap filters with a Vogel disk scaled by radius
    this.sun.shadow.radius = Q.shadowSoft;
    ENV.uInterior.value = Q.interior ? 1 : 0;
    if (changed) this.buildParticles();
    this.resize(window.innerWidth, window.innerHeight);
    this.apply();
    this.onQuality?.(q);
  }

  /** Called by the sun study whenever the solar position changes. */
  /** `sun`: the way to the sun from the moon, for its phase. `lit`: how much of the moon is lit. */
  setMoon(dir: THREE.Vector3, lit: number, sun: THREE.Vector3) {
    this.moonLit = THREE.MathUtils.smoothstep(dir.y, -.01, .05) * Math.sqrt(lit);
    ENV.uMoon.value.set(dir.x, dir.y, dir.z, 0);
    (this.skyMat.uniforms.moonSun.value as THREE.Vector3).copy(sun);
  }
  private moonLit = 0;
  setSun(dir: THREE.Vector3, elevationDeg: number) {
    this.sunDir.copy(dir);
    this.sunEl = elevationDeg;
    this.apply();
  }

  private apply() {
    this.settle();
    const P = this.preset;
    const el = this.sunEl;
    const day = THREE.MathUtils.smoothstep(el, -6, 8); // 0 night … 1 day
    const golden = 1 - THREE.MathUtils.smoothstep(el, 4, 22);
    ENV.uNight.value = 1 - THREE.MathUtils.smoothstep(el, -5, 6);
    ENV.uLampOn.value = this.realistic ? 1 - THREE.MathUtils.smoothstep(el, -2.5, 2) : 0; // on at dusk
    ENV.uWet.value = P.wet;
    ENV.uSnow.value = P.snow;

    const zen = new THREE.Color(P.zenith), hor = new THREE.Color(P.horizon), gnd = new THREE.Color(P.ground);
    if (P.particles === null && this.weather === 'clear') hor.lerp(new THREE.Color('#f0c79a'), golden * day * 0.55);
    const nightZen = new THREE.Color('#0b1424'), nightHor = new THREE.Color('#1c2536');
    zen.lerp(nightZen, 1 - day); hor.lerp(nightHor, 1 - day);
    const su = this.skyMat.uniforms;
    (su.zenith.value as THREE.Color).copy(zen);
    (su.horizon.value as THREE.Color).copy(hor);
    (su.groundCol.value as THREE.Color).copy(gnd).multiplyScalar(0.5 + 0.5 * day);
    (su.sunDir.value as THREE.Vector3).copy(this.sunDir);
    su.sunGlow.value = P.sun * (el > -1 ? 1 : 0);
    su.night.value = 1-day;
    su.clearSky.value = this.weather === 'clear' ? 1 : 0;
    ENV.uMoon.value.w = this.weather === 'clear' ? this.moonLit * (1 - day) : 0;
    ENV.uSkyCol.value.copy(hor);
    // the reflected street darkens with the daylight and takes on the sky's tint in bad weather
    (this.envBand.material as THREE.MeshBasicMaterial).color.setScalar(0.12 + 0.88 * day).lerp(hor, this.weather === 'clear' ? 0.1 : 0.45);

    const up = el > 0;
    const k = Math.max(0, Math.min(1, el / 25));
    if (this.realistic) {
      this.sun.intensity = up ? (2.25 + 3.0 * k) * P.sun * Math.min(1, el / 3) : 0;
      this.sun.color.set(new THREE.Color('#ffb070').lerp(new THREE.Color('#ffe7cc'), k));
      this.hemi.intensity = (0.34 + 0.48 * day) * P.hemi;
      this.hemi.color.copy(zen).lerp(new THREE.Color('#c5dcff'), .68);
      this.hemi.groundColor.copy(gnd).lerp(new THREE.Color('#bba491'),.27).multiplyScalar(.9);
      this.scene.environmentIntensity = (0.08 + 0.31 * day) * P.env; // 0.39 in clear daylight
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = EXPOSURE;
      this.scene.background = null;
      this.sky.visible = true;
      this.fog.color.copy(hor);
    } else {
      // v0.1 thematic look: flat paper sky, no tone mapping, so the legend colours stay true
      this.sun.intensity = up ? (2.1 + 1.0 * k) * (0.35 + 0.65 * P.sun) : 0;
      this.sun.color.set(new THREE.Color('#ffb070').lerp(new THREE.Color('#fff4e0'), k));
      this.hemi.intensity = (up ? 0.68 + 0.17 * k : 0.55) * (0.85 + 0.15 * P.hemi);
      this.hemi.color.set('#f6f4ee');
      this.hemi.groundColor.set('#a99c86');
      this.scene.environmentIntensity = 0.3;
      this.renderer.toneMapping = THREE.NoToneMapping;
      const sky = new THREE.Color(up ? '#e8e3d8' : '#c9cbd0').lerp(new THREE.Color('#efd9c0'), up ? (1 - k) * 0.5 : 0);
      if (this.weather !== 'clear') sky.lerp(hor, 0.45);
      this.scene.background = sky;
      this.sky.visible = false;
      this.fog.color.copy(sky);
    }
    this.hemiBase = this.hemi.intensity;
    if (this.rain) this.rain.visible = P.particles === 'rain';
    if (this.snow) this.snow.visible = P.particles === 'snow';
    this.envDirty = true;
    this.setupComposer();
  }

  private buildParticles() {
    for (const o of [this.rain, this.snow]) if (o) { this.scene.remove(o); o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    const n = Math.round(QUALITY[this.quality].particles * FALL.heavy.drops);
    // few drops on a phone, so they fall closer to you (half the box: its drift must still start over unseen)
    if (this.quality === 'low') this.pUniforms.uBox.value.set(70, 40, 70); else this.pUniforms.uBox.value.set(140, 70, 140);
    // rain: streaks
    {
      const pos = new Float32Array(n * 2 * 3), end = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const x = Math.random(), y = Math.random(), z = Math.random();
        for (let e = 0; e < 2; e++) { pos.set([x, y, z], (i * 2 + e) * 3); end[i * 2 + e] = e; }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
      const m = new THREE.ShaderMaterial({
        uniforms: this.pUniforms, transparent: true, depthWrite: false, fog: false,
        vertexShader: /* glsl */ `
          uniform float uFell; uniform vec2 uDrift; uniform vec3 uSlant; uniform vec3 uCam; uniform vec3 uBox; attribute float aEnd; varying float vA;
          void main() {
            vec3 p = position * uBox;
            p.y = mod(p.y - uFell * 9.0 * (0.85 + 0.3 * position.x), uBox.y); p.xz += uDrift * .7;
            vec3 w = vec3(mod(p.x - uCam.x, uBox.x), p.y, mod(p.z - uCam.z, uBox.z)) - uBox * 0.5 + uCam;
            w.y = uCam.y + p.y - uBox.y * 0.5;
            w += (vec3(0.06, 0., 0.03) + uSlant) * aEnd;
            vA = (1.0 - aEnd * 0.7)*.48;
            gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
          }`,
        fragmentShader: /* glsl */ `uniform float uOpacity; varying float vA; void main() { gl_FragColor = vec4(0.75, 0.8, 0.86, uOpacity * vA); }`,
      });
      this.rain = new THREE.LineSegments(g, m);
      this.rain.frustumCulled = false;
      this.rain.renderOrder = 20;
      this.rain.name = 'rain';
      this.scene.add(this.rain);
    }
    // snow: soft points
    {
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n * 3; i++) pos[i] = Math.random();
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const m = new THREE.ShaderMaterial({
        uniforms: this.pUniforms, transparent: true, depthWrite: false, fog: false,
        vertexShader: /* glsl */ `
          uniform float uTime; uniform float uFell; uniform vec2 uDrift; uniform vec3 uCam; uniform vec3 uBox; varying float vA;
          void main() {
            vec3 p = position * uBox;
            p.y = mod(p.y - uFell * 1.1 * (0.7 + 0.6 * position.z), uBox.y); p.xz += uDrift * .7;
            p.x += sin(uTime * 0.7 + position.y * 40.0) * 1.2;
            p.z += cos(uTime * 0.5 + position.x * 30.0) * 1.2;
            vec3 w = vec3(mod(p.x - uCam.x, uBox.x), 0.0, mod(p.z - uCam.z, uBox.z)) - uBox * 0.5 + uCam;
            w.y = uCam.y + p.y - uBox.y * 0.5;
            vec4 mv = viewMatrix * vec4(w, 1.0);
            gl_PointSize = clamp(260.0 / -mv.z, 1.5, 9.0);
            vA = clamp(1.0 - (-mv.z) / 80.0, 0.0, 1.0);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `uniform float uOpacity; varying float vA; void main() { float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(1.0, 1.0, 1.0, (1.0 - d * 2.0) * vA * min(1.0, uOpacity * 1.8)); }`,
      });
      this.snow = new THREE.Points(g, m);
      this.snow.frustumCulled = false;
      this.snow.renderOrder = 20;
      this.snow.name = 'snow';
      this.scene.add(this.snow);
    }
    if (this.rain) this.rain.visible = this.preset.particles === 'rain';
    if (this.snow) this.snow.visible = this.preset.particles === 'snow';
  }

  private setupComposer() {
    const want = QUALITY[this.quality].bloom;
    if (want && this.realistic && !this.composer) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
      rt.depthTexture = new THREE.DepthTexture(size.x,size.y,THREE.UnsignedIntType);
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.composer.addPass(this.streetLight.pass);
      // threshold above 1: sunlit paint and white crosswalks (non-emissive, <= 1 after lighting in most views) never bloom
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.35, 0.4, 1.2);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
      this.composer.setPixelRatio(1);
      this.composer.setSize(size.x, size.y);
    } else if (!want && this.composer) {
      this.bloom?.dispose();
      this.composer.passes.at(-1)?.dispose();
      this.composer.dispose();
      this.composer = null;
      this.bloom = null;
    }
    if (this.bloom) this.bloom.strength = 0.06 + 0.55 * ENV.uNight.value;
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.composer.setSize(size.x, size.y);
    }
  }

  /** Per-frame: follow the camera, animate particles, refresh environment lighting, set fog. */
  update(dt: number, groundUnderCamera: number, needsReflections: boolean) {
    ENV.uTime.value += dt;
    this.pUniforms.uTime.value = ENV.uTime.value;
    this.pUniforms.uFell.value += dt * FALL[this.conditions.strength].speed;
    const drift = this.pUniforms.uDrift.value; // the box of drops repeats, so its drift can start over
    drift.set((drift.x + this.wind.x * dt) % 200, (drift.y + this.wind.z * dt) % 200);
    // lightning: two soft pulses, seconds apart from the next pair, and none for visitors who ask for less motion
    if (this.conditions.thunder && this.weather === 'rain' && !this.still.matches) {
      if ((this.nextBolt -= dt) < 0) { this.bolt = 0; this.nextBolt = 8 + Math.random() * 14; }
      this.bolt += dt;
      this.flash = this.bolt < .5 ? .55 * Math.exp(-(((this.bolt - .06) / .05) ** 2)) + Math.exp(-(((this.bolt - .3) / .09) ** 2)) : 0;
    } else this.flash = 0;
    this.skyMat.uniforms.flash.value = this.flash;
    this.hemi.intensity = this.hemiBase + this.flash * 1.5;
    this.pUniforms.uCam.value.copy(this.camera.position);
    if (this.rain) this.rain.visible = !this.sheltered && this.preset.particles === 'rain';
    if (this.snow) this.snow.visible = !this.sheltered && this.preset.particles === 'snow';
    const alt = Math.max(1, this.camera.position.y - groundUnderCamera);
    this.nearGround = alt < 26;
    this.pUniforms.uOpacity.value = (this.weather === 'snow' ? 0.9 : 0.42) * THREE.MathUtils.clamp(1.4 - alt / 400, 0.15, 1);
    this.sky.position.copy(this.camera.position);
    this.sky.scale.setScalar(this.camera.far * 0.9);
    // ground fog is densest near the ground: thin it when looking from high up
    const base = this.preset.fog;
    const thin = alt > 120 ? Math.pow(120 / alt, this.weather === 'fog' ? 0.85 : 0.5) : 1;
    this.fog.density = this.realistic ? base * thin : Math.min(base * thin, 0.00012 + (base > 0.0005 ? base * thin * 0.6 : 0));
    ENV.uHaze.value = this.realistic ? this.preset.haze : Math.min(this.preset.haze, 1 / 3000) * .3;
    const now = performance.now();
    // Coarse Lambert materials do not use a prefiltered environment map.
    if (needsReflections && this.envDirty && now - this.lastEnvAt > 250) {
      this.envDirty = false;
      this.lastEnvAt = now;
      const prev = this.envRT;
      this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 1000);
      this.scene.environment = this.envRT.texture;
      prev?.dispose();
    }
  }

  /**
   * Prepares the street view's shaders while the map is showing, so entering it does not freeze.
   * `stand` moves the camera to the street and returns a function that puts it back.
   * With the finishing passes on, returns how long the graphics chip needs for one such frame, in ms.
   */
  async prewarm(stand: () => () => void): Promise<number | undefined> {
    if (this.realistic) return;
    let leave = stand();
    this.realistic = true;
    this.apply();
    this.renderer.setRenderTarget(this.composer?.readBuffer ?? null);
    const ready = this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.realistic = false;
    this.apply();
    leave();
    await ready;
    if (this.realistic) return;
    leave = stand();
    if (!this.composer) {
      // Drivers finish a shader when it is first drawn with: draw one frame into a corner of 2 pixels.
      const r = this.renderer, size = r.getSize(new THREE.Vector2()), near = this.nearGround;
      this.realistic = this.nearGround = true;
      this.apply();
      r.setScissorTest(true);
      r.setScissor(0, 0, 2, 2);
      r.setViewport(0, 0, 2, 2);
      this.render();
      r.setScissorTest(false);
      r.setScissor(0, 0, size.x, size.y);
      r.setViewport(0, 0, size.x, size.y);
      this.nearGround = near;
      this.realistic = false;
      this.apply();
      leave();
      return;
    }
    // the finishing passes only compile when used: draw one frame that is never shown
    const near = this.nearGround;
    this.realistic = this.nearGround = true;
    this.apply();
    this.composer.renderToScreen = false;
    // the first frame compiles, the rest are timed; reading a pixel back waits for the chip to finish
    const gl = this.renderer.getContext(), px = new Uint8Array(4), frames = 4;
    const wait = () => { this.renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    this.render();
    wait();
    const from = performance.now();
    for (let i = 0; i < frames; i++) this.render();
    wait();
    const took = (performance.now() - from) / frames;
    this.composer.renderToScreen = true;
    this.nearGround = near;
    this.realistic = false;
    this.apply();
    leave();
    return took;
  }

  render() {
    // Used at every height: drawing straight to the screen needs a second version of every shader,
    // and building those on the way up froze the view for 2.5 seconds.
    if (this.realistic && this.composer && this.bloom) {
      this.streetLight.pass.enabled=this.nearGround;
      this.bloom.enabled=this.sunEl<12;
      if(this.nearGround) this.streetLight.prepare(this.camera,this.composer.readBuffer);
      this.composer.render();
    } else this.renderer.render(this.scene, this.camera);
  }
}
