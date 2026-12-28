import * as THREE from 'three';

/**
 * Soft contact shadows (illustrative ambient occlusion under wheels and shoes). The blur is computed
 * per pixel rather than with canvas filters, which Safari does not support.
 * aspect: width / length of the decal; core: solid share of each half axis; round: 1 for an ellipse.
 */
export function contactTexture(aspect: number, core: number, round = 0) {
  const H = 128, W = Math.max(16, Math.round(H * aspect));
  const data = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = Math.abs((i + 0.5) / W * 2 - 1), v = Math.abs((j + 0.5) / H * 2 - 1);
    // distance into the feathered border, measured in each half axis
    const a = Math.max(0, (u - core) / (1 - core)), b = Math.max(0, (v - core) / (1 - core));
    const d = round ? Math.max(0, (Math.hypot(u, v) - core) / (1 - core)) : Math.hypot(a, b);
    const s = Math.max(0, 1 - d);
    data[(j * W + i) * 4 + 3] = Math.round(255 * s * s * (3 - 2 * s));
  }
  const tex = new THREE.DataTexture(data, W, H);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function contactMaterial(texture: THREE.Texture, opacity: number) {
  return new THREE.MeshBasicMaterial({
    map: texture, color: '#0a080a', transparent: true, depthWrite: false, opacity,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
  });
}

/** A flat decal lying on y = height; width along x, length along z. */
export function contactPlane(width: number, length: number, height = 0.02) {
  return new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2).translate(0, height, 0);
}

let car: THREE.MeshBasicMaterial | undefined;
export const carContact = () => car ??= contactMaterial(contactTexture(0.5, 0.52), 0.78);
