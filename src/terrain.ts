import * as THREE from 'three';
import type { World } from './data';
import { nextFrame, pairs } from './data';
import { ENV, GLSL_COMMON, LAMP_GLSL, lampUniforms, surfaceWear } from './env';

export const LANDCOVER_COLORS: Record<string, string> = {
  park: '#cbd9a8',
  grass: '#d3dcb2',
  wood: '#a9bf8a',
  golf: '#c4d6a0',
  cemetery: '#c9d1b0',
  pitch: '#bfd39a',
  playground: '#d7d9ae',
  wetland: '#b7cdb9',
  pier: '#cdbfa6',
  water: '#9fc3d3',
};

/** A decimated DEM with directional hill shading. No canvas or aerial downloads yet. */
export function buildCoarseTerrain(world: World, ground: (x: number, y: number) => number) {
  const { w, h, cell, x0, y0 } = world.meta.terrain;
  const width = (w - 1) * cell, height = (h - 1) * cell;
  const geo = new THREE.PlaneGeometry(width, height, Math.ceil(w / 2), Math.ceil(h / 2));
  geo.rotateX(-Math.PI / 2).translate(x0 + width / 2, 0, -y0 - height / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, ground(pos.getX(i), -pos.getZ(i)));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: '#bcc4a3' }));
  mesh.receiveShadow = true;
  mesh.name = 'coarse-terrain';
  return mesh;
}

export interface TerrainLayer {
  loadOrtho: (onReady?: () => void) => void;
  mesh: THREE.Mesh;
  /** switch between the painted map (v0.1) and aerial imagery */
  setGround: (aerial: boolean) => void;
  aerialReady: () => boolean;
  repaint: (opts: { parks: boolean; water: boolean }) => void;
  extent: { x0: number; y0: number; x1: number; y1: number };
}

/** Terrain mesh textured with a painted land-cover + hillshade canvas. */
export async function buildTerrain(world: World, renderer: THREE.WebGLRenderer, mobile: boolean, parks: boolean): Promise<TerrainLayer> {
  const { cell, x0, y0, w, h } = world.meta.terrain;
  const t = world.terrain;
  const pos = new Float32Array(w * h * 3);
  const uv = new Float32Array(w * h * 2);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      pos[k * 3] = x0 + i * cell;
      pos[k * 3 + 1] = t[k] / 10;
      pos[k * 3 + 2] = -(y0 + j * cell);
      uv[k * 2] = i / (w - 1);
      uv[k * 2 + 1] = j / (h - 1);
    }
  const idx = new Uint32Array((w - 1) * (h - 1) * 6);
  let n = 0;
  for (let j = 0; j < h - 1; j++)
    for (let i = 0; i < w - 1; i++) {
      const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
      // CCW when viewed from above (+y) given z = -north
      idx[n++] = a; idx[n++] = b; idx[n++] = c;
      idx[n++] = b; idx[n++] = d; idx[n++] = c;
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('uv1', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  await nextFrame();

  const x1 = x0 + (w - 1) * cell, y1 = y0 + (h - 1) * cell;
  const CW = mobile ? 2048 : 4096, CH = CW;
  const canvas = document.createElement('canvas');
  canvas.width = CW;
  canvas.height = CH;
  const ctx = canvas.getContext('2d')!;
  const sx = CW / (x1 - x0), sy = CH / (y1 - y0);
  const P = (x: number, y: number): [number, number] => [(x - x0) * sx, CH - (y - y0) * sy];

  // hillshade at grid resolution, drawn once into an offscreen canvas
  // Cuts the ground off at the shoreline and around piers, so the water, sea walls and decks show.
  // It has its own texture coordinates, so pier decks can share these materials without the cut.
  const cut = document.createElement('canvas');
  cut.width = cut.height = CW;
  const cctx = cut.getContext('2d')!;
  const hs = document.createElement('canvas');
  hs.width = w;
  hs.height = h;
  const hctx = hs.getContext('2d')!;
  const img = hctx.createImageData(w, h);
  const az = (315 * Math.PI) / 180, alt = (45 * Math.PI) / 180;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const e = (ii: number, jj: number) => t[Math.min(h - 1, Math.max(0, jj)) * w + Math.min(w - 1, Math.max(0, ii))] / 10;
      const dzdx = (e(i + 1, j) - e(i - 1, j)) / (2 * cell);
      const dzdy = (e(i, j + 1) - e(i, j - 1)) / (2 * cell);
      const slope = Math.atan(1.6 * Math.hypot(dzdx, dzdy));
      const aspect = Math.atan2(dzdy, -dzdx);
      let shade = Math.sin(alt) * Math.cos(slope) + Math.cos(alt) * Math.sin(slope) * Math.cos(az - aspect);
      shade = Math.max(0, Math.min(1, shade));
      const v = Math.round(255 * (0.72 + 0.28 * shade / Math.sin(alt)));
      const o = ((h - 1 - j) * w + i) * 4; // flip so north is up
      img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.min(255, v);
      img.data[o + 3] = 255;
    }
  hctx.putImageData(img, 0, 0);
  await nextFrame();

  const areaPath = new Path2D();
  for (const ring of world.boundary) {
    const pts = pairs(ring);
    pts.forEach(([x, y], k) => (k ? areaPath.lineTo(...P(x, y)) : areaPath.moveTo(...P(x, y))));
    areaPath.closePath();
  }

  function polyPath(rings: number[][]) {
    const p = new Path2D();
    for (const ring of rings) {
      const pts = pairs(ring);
      pts.forEach(([x, y], k) => (k ? p.lineTo(...P(x, y)) : p.moveTo(...P(x, y))));
      p.closePath();
    }
    return p;
  }

  cctx.fillStyle = '#fff';
  cctx.fillRect(0, 0, CW, CH);
  cctx.fillStyle = '#000';
  for (const f of world.landcover) if (f.kind === 'water' || f.kind === 'pier') cctx.fill(polyPath(f.rings), 'evenodd');
  cctx.fillStyle = '#fff';
  cctx.fillRect(0, CH - 8, 8, 8); // the corner the decks sample
  const land = new THREE.CanvasTexture(cut);
  land.channel = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;

  // Overlay for the realistic (aerial) ground: a light park / water tint and the dashed area edge, so the
  // "Parks & water" toggle and the area edge work in both looks.
  const OW = CW / 2, OH = OW;
  const ov = document.createElement('canvas');
  ov.width = OW; ov.height = OH;
  const octx = ov.getContext('2d')!;
  const osx = OW / CW, osy = OH / CH;
  const overlayTex = new THREE.CanvasTexture(ov);
  overlayTex.colorSpace = THREE.SRGBColorSpace;
  overlayTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  function paintOverlay(opts: { parks: boolean; water: boolean }) {
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, OW, OH);
    octx.setTransform(osx, 0, 0, osy, 0, 0);
    for (const f of world.landcover) {
      const water = f.kind === 'water' || f.kind === 'wetland';
      if (water || !opts.parks) continue;
      if (!['park', 'grass', 'golf', 'cemetery', 'wood'].includes(f.kind)) continue;
      const path = polyPath(f.rings);
      // Marks where lawns may be. The shader finds the grass there and gives it the season's colour.
      octx.fillStyle = 'rgba(96, 128, 62, 0.3)';
      octx.fill(path, 'evenodd');
    }
    // courts and artificial turf look the same all year
    octx.globalCompositeOperation = 'destination-out';
    octx.fillStyle = '#000';
    for (const f of world.landcover) if (f.kind === 'pitch') octx.fill(polyPath(f.rings), 'evenodd');
    octx.globalCompositeOperation = 'source-over';
    octx.strokeStyle = 'rgba(200, 70, 40, 0.9)';
    octx.lineWidth = 5;
    octx.setLineDash([22, 14]);
    octx.stroke(areaPath);
    octx.setLineDash([]);
    overlayTex.needsUpdate = true;
  }

  function repaint(opts: { parks: boolean; water: boolean }) {
    paintOverlay(opts);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#e4ded2';
    ctx.fillRect(0, 0, CW, CH);
    ctx.fillStyle = '#efe9dc';
    ctx.fill(areaPath, 'evenodd');
    // Shorelines go under the fills, so touching water polygons show no seam between them.
    if (opts.water) for (const f of world.landcover) if (f.kind === 'water') {
      ctx.strokeStyle = '#86b0c2';
      ctx.lineWidth = 2.4;
      ctx.stroke(polyPath(f.rings));
    }
    for (const f of world.landcover) {
      if (f.kind === 'water' || f.kind === 'wetland' ? !opts.water : !opts.parks) continue;
      ctx.fillStyle = LANDCOVER_COLORS[f.kind] || '#d3dcb2';
      ctx.fill(polyPath(f.rings), 'evenodd');
      if (f.kind === 'water') {
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 0.8;
        ctx.stroke(polyPath(f.rings));
      }
    }
    if (opts.water) {
      ctx.strokeStyle = LANDCOVER_COLORS.water;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const ww of world.waterways) {
        ctx.lineWidth = ww.kind === 'river' ? 7 : 3;
        const p = new Path2D();
        pairs(ww.c).forEach(([x, y], k) => (k ? p.lineTo(...P(x, y)) : p.moveTo(...P(x, y))));
        ctx.stroke(p);
      }
    }
    // outside the modelled area: soften, but keep the river
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(228, 222, 210, 0.45)';
    const outside = new Path2D();
    outside.rect(0, 0, CW, CH);
    outside.addPath(areaPath);
    ctx.fill(outside, 'evenodd');
    ctx.restore();
    // hillshade
    ctx.globalCompositeOperation = 'multiply';
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(hs, 0, 0, CW, CH);
    ctx.globalCompositeOperation = 'source-over';
    // area edge
    ctx.strokeStyle = 'rgba(168, 68, 42, 0.85)';
    ctx.lineWidth = 3;
    ctx.setLineDash([16, 10]);
    ctx.stroke(areaPath);
    ctx.setLineDash([]);
    texture.needsUpdate = true;
  }
  repaint({ parks, water: parks });

  const mat = new THREE.MeshLambertMaterial({ map: texture, alphaMap: land, alphaTest: .5 });
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';

  // aerial ground: orthophoto resampled to this grid at bake time
  let aerialTex: THREE.Texture | null = null;
  let aerialMat: THREE.MeshStandardMaterial | null = null;
  const loadOrtho = (onReady?: () => void) => new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}data/${mobile ? 'ground_ortho_2k' : 'ground_ortho'}.jpg`, (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    aerialTex = t;
    aerialMat = new THREE.MeshStandardMaterial({ map: t, alphaMap: land, alphaTest: .5, roughness: 1, metalness: 0, envMapIntensity: 0.4 });
    aerialMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uWet: ENV.uWet, uSnow: ENV.uSnow, uLawn: ENV.uLawn, uOverlay: { value: overlayTex }, uWear:{ value:surfaceWear() } }, lampUniforms());
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTW = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uWet; uniform float uSnow; uniform vec4 uLawn; uniform sampler2D uOverlay; uniform sampler2D uWear; varying vec3 vTW;\n${GLSL_COMMON}${LAMP_GLSL}`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * obLamp(vTW.xz, 0.);')
        .replace('#include <map_fragment>', `#include <map_fragment>
// slight lift so the leaf-off imagery is not too dark under the tone mapper
diffuseColor.rgb = pow(diffuseColor.rgb, vec3(1.05)) * 0.95;
vec4 ovl = texture2D(uOverlay, vMapUv);
float lawn = smoothstep(.01, .055, ovl.g - ovl.b) * step(.1, ovl.a), grass = 0.;
if (lawn > 0.) {
  // grass in the photo is olive to straw: more colour than concrete or asphalt, less red than brick
  vec3 seen = diffuseColor.rgb;
  float most = max(max(seen.r, seen.g), .004);
  grass = lawn * mix(.12, 1., smoothstep(.24, .44, (most - seen.b) / most)) * (1. - smoothstep(.24, .42, (seen.r - seen.g) / most));
  diffuseColor.rgb = mix(seen, uLawn.rgb * clamp(.36 + 1.3 * dot(seen, vec3(.3, .59, .11)), .36, .9), grass * uLawn.a);
}
vec3 wear = texture2D(uWear,vTW.xz/8.).rgb;
float fine = wear.r-.5;
float hardscape=(1.-smoothstep(.018,.06,diffuseColor.g-diffuseColor.r))*(1.-grass);
diffuseColor.rgb*=1.-hardscape*(.5*wear.g+.34*wear.b);
diffuseColor.rgb *= (1.+fine*.75*clamp(1.-length(fwidth(vTW.xz))*12.,0.,1.))*(1.0 - 0.28 * uWet);
float snowN = obNoise(vTW.xz * 0.35) * 0.5 + obNoise(vTW.xz * 0.05) * 0.5;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.95), uSnow * smoothstep(0.15, 0.55, snowN + 0.35));
diffuseColor.rgb = mix(diffuseColor.rgb, ovl.rgb, ovl.a * (1. - lawn));
float mottling = obFbm(mod(vTW.xz,512.)*2.8);
diffuseColor.rgb *= mix(1.,.5+.8*mottling+.95*fine,grass*(1.-uSnow));`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(1.0, 0.55, uWet);');
    };
    renderer.initTexture(t); // hand it to the graphics chip now, not when street view opens
    aerialMat.name = 'aerial';
    onReady?.();
  }, undefined, () => console.warn('ground imagery did not load'));
  const setGround = (aerial: boolean) => {
    mesh.material = aerial && aerialMat ? aerialMat : mat;
  };
  return { mesh, loadOrtho, repaint, extent: { x0, y0, x1, y1 }, setGround, aerialReady: () => !!aerialTex };
}

/** Intersect a ray with the heightfield by marching + bisection. Returns data-space [x, y, elev] or null. */
export function pickGround(ray: THREE.Ray, ground: (x: number, y: number) => number, maxDist = 20000): THREE.Vector3 | null {
  const p = new THREE.Vector3();
  let prevT = 0;
  let step = 2;
  for (let tt = 0; tt < maxDist; tt += step) {
    ray.at(tt, p);
    const g = ground(p.x, -p.z);
    if (p.y <= g) {
      let lo = prevT, hi = tt;
      for (let k = 0; k < 20; k++) {
        const mid = (lo + hi) / 2;
        ray.at(mid, p);
        if (p.y <= ground(p.x, -p.z)) hi = mid; else lo = mid;
      }
      ray.at(hi, p);
      return p.clone();
    }
    prevT = tt;
    step = Math.min(25, 2 + tt * 0.01);
  }
  return null;
}
