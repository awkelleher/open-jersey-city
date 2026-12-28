// Adapted from Jetpack City (c) 2026 dannomayernotabot, MIT. See public/THIRD-PARTY-LICENSES.txt.
import * as THREE from 'three';
export const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
/** A round bar between two points. */
export function bar(a: [number, number, number], b: [number, number, number], r0: number, r1 = r0, n = 10) {
  const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p);
  return new THREE.CylinderGeometry(r1, r0, d.length(), n).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())).translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
}
