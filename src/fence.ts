// Iron fences along the water. Where one runs is local knowledge and its height is an estimate
// (config/local_features.json). Pickets, rails, posts and colour are ILLUSTRATIVE.
import * as THREE from 'three';
import type { Fence } from './data';
import { pairs } from './data';
import { Solid } from './waterfront';

const IRON = 0x1b1e20, POST = 2.4, PICKET = 0.115, STRETCH = 24, REACH = 220;
const NEAR = 65; // past this, bars this thin only flicker, so a faint sheet stands in for them

/** Cut a line into pieces no longer than `max`. */
function* sections(c: number[], max: number) {
  const pts = pairs(c);
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / max));
    for (let k = 0; k < n; k++) yield [ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, ax + ((bx - ax) * (k + 1)) / n, ay + ((by - ay) * (k + 1)) / n] as const;
  }
}

export class Fences {
  group = new THREE.Group();
  readonly pickables: THREE.Mesh[] = [];
  private stretches: { at: THREE.Vector3; bars: THREE.Mesh }[] = [];

  constructor(fences: Fence[], ground: (x: number, y: number) => number) {
    const iron = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35, envMapIntensity: 0.5 });
    const faint = new THREE.MeshStandardMaterial({ color: IRON, roughness: 0.6, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
    faint.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.a *= smoothstep(${NEAR - 14}., ${NEAR + 6}., length(vViewPosition));`); };
    this.group.name = 'fences';
    fences.forEach((f, index) => {
      let frame = new Solid(), sheet = new Solid(), long = 0;
      let bars = new Solid(), run = 0, sum = new THREE.Vector3(), parts = 0;
      /** The bars, in short stretches: only those near you are drawn. */
      const close = () => {
        if (!parts) return;
        const b = new THREE.Mesh(bars.geometry(), iron);
        this.group.add(b);
        this.stretches.push({ at: sum.divideScalar(parts), bars: b });
        [bars, run, sum, parts] = [new Solid(), 0, new THREE.Vector3(), 0];
      };
      /** Posts, rails and the sheet, in long ones. */
      const finish = () => {
        if (!long) return;
        const m = new THREE.Mesh(frame.geometry(), iron), s = new THREE.Mesh(sheet.geometry(), faint);
        m.castShadow = m.receiveShadow = true;
        m.name = f.id;
        s.userData.fence = index;
        this.pickables.push(s);
        this.group.add(m, s);
        [frame, sheet, long] = [new Solid(), new Solid(), 0];
      };
      const foot = (x: number, y: number) => ground(x, y) + 0.07; // the wall's coping
      for (const c of f.pieces) {
        const post = (x: number, y: number, a: number) => {
          const z = foot(x, y);
          frame.box(x, y, z - 0.1, z + f.height + 0.05, 0.06, 0.06, a, IRON);
          frame.box(x, y, z + f.height + 0.05, z + f.height + 0.09, 0.085, 0.085, a, IRON);
        };
        let a = 0, end = [0, 0];
        for (const [ax, ay, bx, by] of sections(c, POST)) {
          const len = Math.hypot(bx - ax, by - ay), za = foot(ax, ay), zb = foot(bx, by), n = Math.max(1, Math.round(len / PICKET));
          a = Math.atan2(by - ay, bx - ax);
          end = [bx, by];
          post(ax, ay, a);
          const w = 0.02, nx = -Math.sin(a) * w, ny = Math.cos(a) * w, P = (x: number, y: number, z: number) => [x, z, -y];
          for (const [lo, hi] of [[0.1, 0.14], [f.height - 0.16, f.height - 0.12]]) for (const [s, t] of [[1, 1], [-1, -1]] as const) {
            // a rail: its two sides, then its top and underside
            const A = [ax + nx * s, ay + ny * s], B = [bx + nx * s, by + ny * s], C = [ax - nx * s, ay - ny * s], D = [bx - nx * s, by - ny * s], h = t > 0 ? hi : lo;
            frame.quad(P(B[0], B[1], zb + lo), P(A[0], A[1], za + lo), P(A[0], A[1], za + hi), P(B[0], B[1], zb + hi), IRON);
            frame.quad(P(B[0], B[1], zb + h), P(A[0], A[1], za + h), P(C[0], C[1], za + h), P(D[0], D[1], zb + h), IRON);
          }
          for (let i = 1; i < n; i++) {
            const t = i / n, z = za + (zb - za) * t;
            bars.box(ax + (bx - ax) * t, ay + (by - ay) * t, z + 0.05, z + f.height, 0.018, 0.018, a, IRON);
          }
          sheet.quad(P(ax, ay, za + 0.05), P(bx, by, zb + 0.05), P(bx, by, zb + f.height), P(ax, ay, za + f.height), IRON);
          sum.add(new THREE.Vector3((ax + bx) / 2, za, -(ay + by) / 2));
          parts++;
          if ((run += len) >= STRETCH) close();
          if ((long += len) >= REACH) finish();
        }
        post(end[0], end[1], a);
        close();
      }
      finish();
    });
  }

  update(eye: THREE.Vector3) {
    for (const s of this.stretches) s.bars.visible = s.at.distanceToSquared(eye) < NEAR * NEAR;
  }
}
