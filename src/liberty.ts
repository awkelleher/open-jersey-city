// The Statue of Liberty, seen across the harbour.
//
// Where she stands, the pedestal under her and the way she faces are OpenStreetMap's. Her height, head,
// arm, tablet and torch have the National Park Service's published sizes (config/area.json). The robe,
// pose between those points, colours and lights are ILLUSTRATIVE: a figure to be seen from kilometres away.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { StatueFacts } from './data';
import { ENV, farHaze } from './env';

const COPPER = '#5f9d88', GOLD = '#e8b64a';
type P = [number, number, number];

/** Built in metres with the heels at the origin: x to her right, y up, z behind her. */
function figure(k: StatueFacts) {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, hex = COPPER) => {
    const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), n = q.getAttribute('position').count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    q.deleteAttribute('uv');
    parts.push(q.setAttribute('color', new THREE.BufferAttribute(col, 3)));
  };
  /** ovals stacked up: height, half width, half depth, and the depth of the folds */
  const stack = (rows: [number, number, number, number][]) => {
    const N = 36, pos: number[] = [], idx: number[] = [];
    rows.forEach(([y, w, d, fold], r) => {
      for (let i = 0; i <= N; i++) {
        const a = i / N * Math.PI * 2, f = 1 + fold * Math.cos(a * 9 + y * .12);
        pos.push(Math.cos(a) * w * f, y, Math.sin(a) * d * f);
        if (r && i < N) { const p = r * (N + 1) + i, q = p - N - 1; idx.push(q, p, q + 1, q + 1, p, p + 1); }
      }
    });
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    add(g);
  };
  const limb = (a: P, b: P, ra: number, rb: number, hex = COPPER, sides = 12) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), up = B.clone().sub(A);
    add(new THREE.CylinderGeometry(rb, ra, up.length(), sides).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), hex);
  };
  const ball = (at: P, r: P, hex = COPPER) => add(new THREE.SphereGeometry(1, 14, 10).scale(...r).translate(...at), hex);
  const H = k.head, chin = H - k.face, waist = k.waist / 2;

  stack([[0, 5.7, 5, .07], [2, 5.4, 4.7, .08], [8, 5, 4.3, .07], [14, 5, 4.1, .05], [18, waist, 4.2, .05], [21.5, 5.2, 3.9, .04], [24, 4.9, 3.3, .02], [25.6, 3.9, 2.6, 0], [26.8, 2.1, 1.8, 0], [chin, 1.2, 1.3, 0], [chin + .7, 1.2, 1.4, 0]]);
  ball([0, chin + k.face / 2, 0], [k.headWidth / 2, k.face / 2, 1.9]);
  ball([0, chin + 2.3, 1.1], [1.35, 1.5, 1.5]); // the hair, gathered behind
  // the crown: a band and seven rays, fanned from ear to ear and leaning a little forward
  add(new THREE.TorusGeometry(k.headWidth / 2 + .12, .34, 6, 20).rotateX(Math.PI / 2 - .25).translate(0, H - 1.7, -.15));
  for (let i = 0; i < 7; i++) {
    const a = (i - 3) * .42, s = Math.sin(a), c = Math.cos(a), at = (r: number): P => [s * r, H - 1.7 + c * r, -.3 - r * .12];
    limb(at(1.6), at(1.9 + k.ray), .24, .03, COPPER, 5);
  }
  // her right arm holds up the torch
  const hand: P = [5.5, 25 + k.arm * .955, -1], tip = k.torch;
  ball([3.6, 24.4, 0], [2, 2.1, 1.9]);
  limb([3.7, 24.4, 0], [4.7, 31, -.5], k.armThick / 2, 1.25);
  limb([4.7, 31, -.5], hand, 1.2, .7);
  ball(hand, [.85, 1, .85]);
  limb([hand[0], hand[1] - 1.2, hand[2]], [hand[0], tip - 5.6, hand[2]], .35, .75);
  limb([hand[0], tip - 5.6, hand[2]], [hand[0], tip - 5, hand[2]], 1.75, 1.75, COPPER, 14);
  limb([hand[0], tip - 5, hand[2]], [hand[0], tip - 3.9, hand[2]], .8, 1, COPPER, 10);
  add(new THREE.LatheGeometry([[0, 0], [.95, .25], [1.25, 1.1], [.95, 2.2], [.4, 3.2], [0, 3.9]].map(([x, y]) => new THREE.Vector2(x, y)), 12).translate(hand[0], tip - 3.9, hand[2]), GOLD);
  // her left arm holds the tablet against her side
  ball([-3.6, 24.2, 0], [1.9, 2, 1.8]);
  limb([-3.8, 24, 0], [-5.3, 18.6, -.8], 1.7, 1.4);
  limb([-5.3, 18.6, -.8], [-4.6, 19.2, -4.2], 1.4, .8);
  const [long, wide, thick] = k.tablet;
  add(new THREE.BoxGeometry(wide, long, thick).rotateX(.16).rotateY(.5).rotateZ(-.14).translate(-4.7, 21.6, -4.1));
  const g = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return g;
}

/** `land`: height of the far shore. `nearest`: things nearer than this are not drawn in the map view. */
export function liberty(k: StatueFacts, land: number, nearest: THREE.IUniform) {
  // she is small from here, so she fades into the haze more slowly than the towers do
  const haze = { get value() { return ENV.uHaze.value * .4; } };
  const m = farHaze(new THREE.MeshLambertMaterial({ vertexColors: true }), 'if (vFogDepth < uNearest) discard;', {
    uniforms: { uHaze: haze, uNearest: nearest, uNight: ENV.uNight, uSnow: ENV.uSnow }, fragmentHead: 'uniform float uNearest, uNight, uSnow;',
    colour: 'float flame = step(.6, diffuseColor.r);\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8, .84, .86), uSnow * .25);',
    // floodlit from below after dark, with the torch brighter
    light: 'totalEmissiveRadiance += diffuseColor.rgb * uNight * mix(.55, 1.5, flame) + flame * vec3(.18, .1, .02);',
  });
  const mesh = new THREE.Mesh(figure(k), m);
  mesh.name = 'statue-of-liberty';
  mesh.position.set(k.x, land + k.base, -k.y);
  mesh.rotation.y = -k.dir * Math.PI / 180;
  mesh.updateMatrix();
  return mesh;
}
