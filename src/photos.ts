// Photo textures for the test block's walls: colour and relief of brick, stone and stucco.
// The pictures and their makers are in config/assets.json. What a wall is made of comes from the data; the
// picture itself is illustrative. Add `?photo=off` to the address to see the drawn walls instead.
import * as THREE from 'three';
import { BLOCK } from './block';

const KINDS = ['brick', 'stone', 'stucco'] as const, SIZE = 512;
type Kind = typeof KINDS[number];
const on = BLOCK.on && (typeof location === 'undefined' || new URLSearchParams(location.search).get('photo') !== 'off');
/** Average colour of each picture, from scripts/python/photo_textures.py. */
const MEAN: Record<Kind, [number, number, number]> = { brick: [.2765, .1379, .0855], stone: [.3771, .2891, .1764], stucco: [.4073, .3662, .3512] };

export const photoKey = on ? 'photo' : 'drawn';

const srgb = (x: number) => Math.round(255 * (x <= .0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - .055));
const plain = (rgb: (k: Kind) => number[]) => new THREE.DataArrayTexture(new Uint8Array(KINDS.flatMap((k) => [...rgb(k), 255])), 1, 1, KINDS.length);
function finish(t: THREE.DataArrayTexture, colour: boolean) {
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
// Until the pictures arrive, or if they never do, walls are the plain colour of the house.
export const PHOTO = {
  uPhoto: { value: finish(plain((k) => MEAN[k].map(srgb)), true) },
  uBump: { value: finish(plain(() => [128, 128, 255]), false) },
};

/** One stack of pictures, one layer per kind, bottom row first. */
async function stack(file: (k: Kind) => string, colour: boolean) {
  const data = new Uint8Array(SIZE * SIZE * 4 * KINDS.length), canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const x = canvas.getContext('2d', { willReadFrequently: true })!;
  x.translate(0, SIZE); x.scale(1, -1);
  const pictures = await Promise.all(KINDS.map(async (k) => {
    const url = import.meta.env.BASE_URL + 'textures/' + file(k), r = await fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r; }).catch(() => fetch(url)); // one more try
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' });
  }));
  pictures.forEach((p, i) => { x.drawImage(p, 0, 0, SIZE, SIZE); p.close(); data.set(x.getImageData(0, 0, SIZE, SIZE).data, i * SIZE * SIZE * 4); });
  return finish(new THREE.DataArrayTexture(data, SIZE, SIZE, KINDS.length), colour);
}
export async function loadPhotos() {
  if (!on) return;
  try {
    const [colour, bump] = await Promise.all([stack((k) => k + '.webp', true), stack((k) => k + '_bump.jpg', false)]);
    PHOTO.uPhoto.value.dispose(); PHOTO.uBump.value.dispose();
    PHOTO.uPhoto.value = colour; PHOTO.uBump.value = bump;
  } catch (error) { console.warn('Photo textures did not load', error); }
}

const vec = (k: Kind) => `vec3(${MEAN[k].map((v) => v.toFixed(4)).join(', ')})`;
export const PHOTO_GLSL = !on ? '' : /* glsl */ `
#define PHOTO_WALLS
uniform mediump sampler2DArray uPhoto; uniform mediump sampler2DArray uBump;
/** Colour of a picture relative to its average: 1 leaves the wall's own colour alone. */
vec3 photoTone(vec3 c, vec3 mean, float hue) { return mix(vec3(dot(c, vec3(.3, .6, .1)) / dot(mean, vec3(.3, .6, .1))), c / mean, hue); }
/** Slope of the surface in a relief picture. */
vec2 photoSlope(vec3 t) { t = t * 2.0 - 1.0; return -t.xy / max(t.z, .3); }
const vec3 MEAN_BRICK = ${vec('brick')}, MEAN_STONE = ${vec('stone')}, MEAN_STUCCO = ${vec('stucco')};
// the bricks alone, without the mortar between them
const vec3 BRICK_FACE = vec3(.33, .145, .08);
`;
