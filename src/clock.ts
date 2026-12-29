// The Colgate Clock.
//
// Where it stands, how wide it is and which way it faces are measured from lidar
// (scripts/python/measure_clock.py); the dial and the hands have their published sizes.
// The frame, slats, markers, lettering and lights are ILLUSTRATIVE, drawn after photographs.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ClockFacts } from './data';
import { ENV } from './env';

const SIGN_TOP = 7.6, SIGN_FOOT = 2.8; // of the red board, above the ground
const T8 = Math.tan(Math.PI / 8);

/** White lettering; the font is whatever heavy italic the device has. */
function lettering(width: number, height: number) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.font = 'italic 900 250px "Trebuchet MS", "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillText('Colgate', 512, 196, 980);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshStandardMaterial({ map: t, alphaTest: .5, roughness: .7, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0 }));
  return m;
}

export class ColgateClock {
  group = new THREE.Group();
  private minute = new THREE.Group();
  private hour = new THREE.Group();
  private neon = new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: .5, emissive: '#ff5a3c', emissiveIntensity: 0 });
  private words: THREE.MeshStandardMaterial[];
  readonly pickables: THREE.Mesh[] = [];

  constructor(k: ClockFacts) {
    const R = k.width / 2, dial = k.dial / 2, mid = k.top - R - k.ground;
    const steel = new THREE.MeshStandardMaterial({ color: '#8d9194', roughness: .6, metalness: .3 }), dark = new THREE.MeshStandardMaterial({ color: '#2b2826', roughness: .75 });
    const rim = new THREE.MeshStandardMaterial({ color: '#5d5347', roughness: .9 }), slat = new THREE.MeshStandardMaterial({ color: '#d9dcdc', roughness: .45, metalness: .25 }), red = new THREE.MeshStandardMaterial({ color: '#c23a22', roughness: .7 });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, to: THREE.Object3D = this.group) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; to.add(m); return m; };
    /** a beam between two points */
    const beam = (a: number[], b: number[], w: number, mat: THREE.Material = steel) => {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), m = add(new THREE.BoxGeometry(w, w, A.distanceTo(B)), mat);
      m.position.copy(A).lerp(B, .5);
      m.lookAt(B);
    };
    // Built facing +z with its foot at the origin, then turned to the measured direction.
    const oct = (r: number) => [[-T8, 1], [T8, 1], [1, T8], [1, -T8], [T8, -1], [-T8, -1], [-1, -T8], [-1, T8]].map(([x, y]) => new THREE.Vector2(x * r, y * r));
    const ring = new THREE.Shape(oct(R));
    ring.holes.push(new THREE.Path().absarc(0, 0, dial, 0, Math.PI * 2, true) as THREE.Path);
    add(new THREE.ExtrudeGeometry(ring, { depth: .35, bevelEnabled: false, curveSegments: 40 }), rim, 0, mid, -.1);
    const slats = new THREE.InstancedMesh(new THREE.BoxGeometry(1, .2, .06), slat, 40), M = new THREE.Matrix4();
    for (let i = 0; i < 40; i++) {
      const y = (i - 19.5) * (dial * 2 / 40), w = 2 * Math.sqrt(Math.max(0, dial * dial - y * y));
      slats.setMatrixAt(i, M.makeScale(w, 1, 1).setPosition(0, mid + y, 0));
    }
    slats.castShadow = slats.receiveShadow = true;
    this.group.add(slats);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6, big = i % 3 === 0, s = new THREE.Shape([[-.28, 0], [-.38, 1.5], [0, big ? 2.3 : 1.9], [.38, 1.5], [.28, 0]].map(([x, y]) => new THREE.Vector2(x, y - (big ? 2.4 : 2))));
      const g = new THREE.ExtrudeGeometry(s, { depth: .22, bevelEnabled: false });
      const m = add(g, dark, Math.sin(a) * (dial - .2), mid + Math.cos(a) * (dial - .2), .1);
      m.rotation.z = -a;
      const line = add(new THREE.BoxGeometry(.13, big ? 1.7 : 1.35, .04), this.neon, 0, big ? -1.3 : -1.1, .25, m);
      line.castShadow = false;
    }
    const face = lettering(k.dial * .74, k.dial * .185);
    face.position.set(0, mid - 2.1, .12);
    this.group.add(face);
    // hands: the published lengths are tip to tail
    const hand = (g: THREE.Group, length: number, w: number, z: number) => {
      const tail = length * .2, tip = length - tail;
      const s = new THREE.Shape([[-w * .35, -tail], [-w * .5, 0], [-w * .3, tip * .45], [-w * .5, tip * .72], [0, tip], [w * .5, tip * .72], [w * .3, tip * .45], [w * .5, 0], [w * .35, -tail]].map(([x, y]) => new THREE.Vector2(x, y)));
      add(new THREE.ExtrudeGeometry(s, { depth: .18, bevelEnabled: false }), dark, 0, 0, 0, g);
      add(new THREE.BoxGeometry(.14, tip * .86, .05), this.neon, 0, tip * .43, .2, g).castShadow = false;
      g.position.set(0, mid, z);
      this.group.add(g);
    };
    hand(this.hour, k.hourHand, 1.25, .4);
    hand(this.minute, k.minuteHand, .95, .66);
    add(new THREE.CylinderGeometry(.6, .6, .9, 20).rotateX(Math.PI / 2), dark, 0, mid, .5);

    // the red board below, and the frame that props it all up from behind
    add(new THREE.BoxGeometry(k.width, SIGN_TOP - SIGN_FOOT, .25), red, 0, (SIGN_TOP + SIGN_FOOT) / 2, 0);
    const board = lettering(k.width * .9, k.width * .225);
    board.position.set(0, (SIGN_TOP + SIGN_FOOT) / 2 - .1, .14);
    this.group.add(board);
    this.words = [face.material, board.material];
    const top = k.top - k.ground - 2.5;
    for (const x of [-1, -.36, .36, 1].map((u) => u * (R - .5))) {
      const high = Math.abs(x) > R * .6 ? mid + R * .35 : top;
      beam([x, 0, -.4], [x, high, -.4], .28);
      beam([x, 0, -7.5], [x, high, -.8], .24);
      for (let i = 1; i < 5; i++) { const y = high * i / 5; beam([x, y, -.5], [x, y, -7.5 + 6.7 * i / 5], .14); beam([x, y, -.5], [x, high * (i - 1) / 5, -7.5 + 6.7 * (i - 1) / 5], .1); }
    }
    for (const u of [.12, .35, .6, .85]) beam([-(R - .5), (mid + R * .35) * u, -.55], [R - .5, (mid + R * .35) * u, -.55], .16);
    const a = k.facing * Math.PI / 180;
    this.group.position.set(k.x, k.ground, -k.y);
    this.group.rotation.y = a + Math.PI / 2;
    this.group.name = 'colgate-clock';
    this.group.updateMatrixWorld(true);
    this.merge(this.group);
    this.group.traverse((m) => { m.userData.poi = k.id; if (m instanceof THREE.Mesh) this.pickables.push(m); });
  }

  /** Joins the parts of each finish into one mesh; the hands stay apart so they can turn. */
  private merge(to: THREE.Group) {
    const parts = new Map<THREE.Material, THREE.BufferGeometry[]>(), gone: THREE.Object3D[] = [];
    to.updateMatrixWorld(true);
    const home = to.matrixWorld.clone().invert();
    const take = (o: THREE.Object3D) => {
      if (o !== to && o instanceof THREE.Group) { this.merge(o); return; }
      if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && !this.words.includes(o.material)) {
        const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(home.clone().multiply(o.matrixWorld));
        parts.set(o.material, [...parts.get(o.material) ?? [], g]);
        gone.push(o);
      }
      for (const c of [...o.children]) take(c);
    };
    take(to);
    for (const o of gone) o.removeFromParent();
    for (const [mat, list] of parts) { const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = m.receiveShadow = true; to.add(m); }
  }

  /** Shows the time of day of the model, in minutes after midnight. */
  update(minutes: number) {
    this.minute.rotation.z = -(minutes % 60) / 60 * Math.PI * 2;
    this.hour.rotation.z = -(minutes % 720) / 720 * Math.PI * 2;
    this.neon.emissiveIntensity = ENV.uNight.value * 2.2;
    for (const w of this.words) w.emissiveIntensity = ENV.uNight.value * .55;
  }
  /** The time the hands show, for the tests. */
  reads() {
    const turn = (g: THREE.Group) => ((-g.rotation.z / (Math.PI * 2)) % 1 + 1) % 1;
    return { hour: turn(this.hour) * 12, minute: turn(this.minute) * 60 };
  }
}
