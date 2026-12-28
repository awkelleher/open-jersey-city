import * as T from 'three';
import { ENV } from './env';

// Shared illustrative finishes for the modelled storefronts: painted signs that take sun and shade,
// and matte woven canvas for awnings.

export function signMaterial(canvas: HTMLCanvasElement, glow = .3, nightGain = 2.2) {
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const m = new T.MeshStandardMaterial({ map, roughness: .5, emissiveMap: map, emissive: 0xfff1da, emissiveIntensity: glow });
  m.onBeforeCompile = s => {
    s.uniforms.uNight = ENV.uNight;
    s.uniforms.uNightGain = { value: nightGain };
    // sign lamps come on after dark
    s.fragmentShader = 'uniform float uNight, uNightGain;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1. + uNightGain * uNight;');
  };
  m.customProgramCacheKey = () => 'ob-sign';
  return m;
}

/** Letters cut from the board: a cast shadow below right, a lit edge above left, then the face. */
export function cutLetters(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, ink: string, size: number, max?: number) {
  const d = Math.max(1.5, size * .045);
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,.62)';
  for (let i = 3; i >= 1; i--) ctx.fillText(text, x + d * i * .5, y + d * i * .62, max);
  ctx.fillStyle = 'rgba(255,255,255,.5)';
  ctx.fillText(text, x - d * .32, y - d * .36, max);
  ctx.fillStyle = ink;
  ctx.fillText(text, x, y, max);
  ctx.restore();
}

/** Board with a shallow moulded edge: light on the top lip, shade under it. */
export function paintBoard(ctx: CanvasRenderingContext2D, w: number, h: number, bg: string, line?: string) {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(0,0,0,.4)'); g.addColorStop(.16, 'rgba(0,0,0,.06)');
  g.addColorStop(.55, 'rgba(255,255,255,.07)'); g.addColorStop(1, 'rgba(0,0,0,.2)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  if (!line) return;
  ctx.strokeStyle = line;
  ctx.lineWidth = Math.max(2, h * .024);
  ctx.strokeRect(h * .07, h * .07, w - h * .14, h * .86);
}

let weave: { map: T.CanvasTexture; bump: T.CanvasTexture } | undefined;
/** Plain-weave canvas with sewn panel seams, tiled over the awning's own UVs. */
function fabric() {
  if (weave) return weave;
  const S = 256, make = (seams: boolean) => {
    const c = document.createElement('canvas'); c.width = c.height = S;
    const ctx = c.getContext('2d')!, img = ctx.createImageData(S, S);
    let seed = 97;
    const rnd = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    const warp = Array.from({ length: S / 4 }, rnd), weft = Array.from({ length: S / 4 }, rnd);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = x >> 2, j = y >> 2, over = (i + j) % 2;
      const round = Math.sin(((over ? x : y) % 4 + .5) / 4 * Math.PI);
      let v = seams ? 214 + 22 * round + 18 * ((over ? warp[i] : weft[j]) - .5) : 90 + 150 * round;
      if (x < 5) v *= x === 2 ? .62 : .8;
      const k = (y * S + x) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.repeat.set(5, 2);
    t.anisotropy = 8;
    return t;
  };
  const map = make(true);
  map.colorSpace = T.SRGBColorSpace;
  return weave = { map, bump: make(false) };
}
export function awningCanvas(color: number) {
  const { map, bump } = fabric();
  return new T.MeshStandardMaterial({ color, map, bumpMap: bump, bumpScale: .6, roughness: .88, metalness: 0, envMapIntensity: .35, side: T.DoubleSide });
}

/** Striped awnings are instanced boxes without usable UVs, so the weave is computed from position. */
export const stripedCanvas = new T.MeshStandardMaterial({ roughness: .88, metalness: 0, envMapIntensity: .35 });
stripedCanvas.onBeforeCompile = s => {
  s.vertexShader = 'varying vec3 clothAt;\n' + s.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\nclothAt=(instanceMatrix*vec4(position,1.)).xyz;');
  s.fragmentShader = 'varying vec3 clothAt;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
    vec2 thread=vec2(clothAt.x,clothAt.y+clothAt.z)*330.;
    float close=1.-smoothstep(.25,1.6,length(fwidth(thread)));
    diffuseColor.rgb*=.93+.11*close*sin(thread.x)*sin(thread.y);`);
};
stripedCanvas.customProgramCacheKey = () => 'ob-striped-canvas';
