// Adapted from Jetpack City (c) 2026 dannomayernotabot, MIT. See public/THIRD-PARTY-LICENSES.txt.
import * as THREE from 'three';

async function ask<T>(url: string, decode: (response: Response) => Promise<T>) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Rider asset ${url}: HTTP ${response.status}`);
  return decode(response);
}

export type Piece = [at: number, length: number];
type Kind<T> = new (b: ArrayBuffer, at: number, n: number) => T;
export async function unpack<H>(url: string): Promise<{ head: H; view: <T>(kind: Kind<T>, p: Piece) => T }> {
  const file = await ask(url, (res) => {
    if (!res.body) throw new Error(`${url} is empty`);
    return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  });
  const n = new DataView(file).getUint32(0, true);
  return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, n))) as H, view: (kind, [at, length]) => new kind(file, 4 + n + at, length) };
}

/** A picture with an alpha channel that means something else than how solid it is. size: smaller than it is, for phones. */
export async function sheet(url: string, size?: [number, number]): Promise<THREE.Texture> {
  const blob = await ask(url, (r) => r.blob());
  const t = new THREE.Texture(await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(size ? { resizeWidth: size[0], resizeHeight: size[1], resizeQuality: 'medium' as const } : {}) }));
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
/** Phones have little memory for pictures. */
export const small = () => matchMedia('(pointer: coarse)').matches;
