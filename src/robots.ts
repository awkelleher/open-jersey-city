// The sidewalk delivery robots seen around Paulus Hook. That they are Avride's and roam these sidewalks is
// local knowledge, from a resident and their photograph (config/local_features.json). The shape follows
// that photograph by eye; size, number, hours, routes and manners are ILLUSTRATIVE. No logo is drawn.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** What a robot has besides its place on the sidewalk. */
export interface Bot {
  z: number; pitch: number; phase: number; /** height under the front and back wheels */ front: number; back: number;
  /** seconds left to wait at the curb */ wait: number;
  /** counts down to the next blink */ blink: number;
  /** where the eyes look, -1 to 1 */ gaze: number;
}
export const WHEEL = { r: 0.125, x: 0.31, z: 0.27 };
const WHITE = 0xeef0f0, BLACK = 0x15171a, GREY = 0x8d9296, RED = 0xe0231c, GREEN = 0x35b24a;

function tint(g: T.BufferGeometry, hex: number) {
  const q = g.index ? g.toNonIndexed() : g, n = q.getAttribute('position').count, a = new Float32Array(n * 3), c = new T.Color(hex);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  q.deleteAttribute('uv');
  return q.setAttribute('color', new T.BufferAttribute(a, 3));
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: number, r = 0) => tint((r ? new RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d)).translate(x, y, z), c);

/** Solids of one robot, standing on y = 0 and facing +z; +x is its left. */
export function robotParts() {
  const rod = (r: number, h: number, x: number, y: number, z: number, c: number, n = 14) => tint(new T.CylinderGeometry(r, r, h, n).translate(x, y, z), c);
  // the flag is a pennant with a notch in the top and a point at the bottom
  const flag = new T.Shape([[-0.085, 0.09], [0, 0.045], [0.085, 0.09], [0.085, -0.055], [0, -0.1], [-0.085, -0.055]].map(([x, y]) => new T.Vector2(x, y)));
  const body = mergeGeometries([
    box(0.58, 0.42, 0.86, 0, 0.5, 0, WHITE, 0.07),
    box(0.52, 0.02, 0.74, 0, 0.705, -0.01, 0xd9dcdc, 0.009), // lid
    box(0.44, 0.15, 0.66, 0, 0.245, 0, BLACK, 0.03), // chassis
    box(0.5, 0.27, 0.05, 0, 0.525, 0.42, BLACK, 0.024), // face
    tint(new T.SphereGeometry(0.011, 8, 6).translate(0, 0.632, 0.444), 0x4a5056), // camera
    rod(0.062, 0.05, 0, 0.735, 0.27, GREY, 18), rod(0.054, 0.075, 0, 0.795, 0.27, BLACK, 18), rod(0.058, 0.022, 0, 0.843, 0.27, GREY, 18), // lidar
    rod(0.006, 0.56, 0.17, 0.98, -0.2, 0xf4f4f2, 6),
    tint(new T.ExtrudeGeometry(flag, { depth: 0.006, bevelEnabled: false }).translate(0.17, 1.24, -0.2), RED),
    box(0.006, 0.05, 0.13, 0.291, 0.5, -0.22, GREEN), // sticker
    ...[-1, 1].map((s) => box(0.03, 0.05, 0.6, s * 0.235, 0.17, 0, 0x2a2d31)), // the arms the wheels hang from
  ])!;
  const tyre = tint(new T.CylinderGeometry(WHEEL.r, WHEEL.r, 0.075, 20).rotateZ(Math.PI / 2), 0x1b1c1e);
  const hubs = [-1, 1].flatMap((s) => [tint(new T.CylinderGeometry(0.07, 0.07, 0.008, 14).rotateZ(Math.PI / 2).translate(s * 0.04, 0, 0), 0x34383d), ...[0, 1, 2].map((k) => tint(new T.BoxGeometry(0.01, 0.13, 0.016).rotateX(k * Math.PI / 3).translate(s * 0.042, 0, 0), GREY))]);
  // eyes made of square dots, as on the real ones: little steps, or a line while blinking
  const px = 0.0135, eyes = (rows: number[]) => mergeGeometries([-1, 1].flatMap((s) => rows.map((n, i) => box(n * px - 0.0015, px - 0.0015, 0.004, s * 0.1, 0.525 + (rows.length / 2 - i - 0.5) * px, 0.4465, 0xfff3cf))))!;
  return { body, wheel: mergeGeometries([tyre, ...hubs])!, open: eyes([2, 4, 4, 6, 6]), shut: eyes([6]) };
}
