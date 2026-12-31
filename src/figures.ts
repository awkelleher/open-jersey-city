// People, prams and dogs for the sidewalks. Everything here is ILLUSTRATIVE: nobody in the model is real.
//
// The people are rigged Microsoft Rocketbox characters (MIT). They share one kind of skeleton, so one walk
// and one idle loop serve all of them, and an arm can be pointed at a pram handle or at a child's hand.
// The dogs, the leashes and the plain figures drawn far away are made here.
import * as T from 'three';
import { lampLit } from './env';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { nextFrame } from './data';

export type Look = Kid | 'student' | 'medical_female' | 'young_professional' | 'older' | 'resident' | 'parent_stroller';
/** Children: the student's hoodie and jeans, with a face from another character so nobody has a beard. */
export type Kid = 'kid_short' | 'kid_bun' | 'kid_long';
export const KIDS: Kid[] = ['kid_short', 'kid_bun', 'kid_long'];
const FACES: Record<Kid, { from: Look; hair: boolean }> = { kid_short: { from: 'medical_female', hair: false }, kid_bun: { from: 'medical_female', hair: true }, kid_long: { from: 'resident', hair: true } };
/** smallest file first; `walk` is false for the two that come with an idle loop only */
const FILES: { look: Look; walk: boolean }[] = [
  { look: 'student', walk: true }, { look: 'resident', walk: false }, { look: 'parent_stroller', walk: false },
  { look: 'medical_female', walk: true }, { look: 'older', walk: true }, { look: 'young_professional', walk: true },
];
/** Clothing washes, so two people with the same clothes do not match. */
const WASH = [0xffffff, 0x9fb9e6, 0xe8b594, 0x9ccfae, 0xcfb0dc, 0xefdc98, 0x97a5b6, 0xe79f98];
const KID_WASH = [0xff7a66, 0x7fc0ff, 0xffd84f, 0x8fe084, 0xff9fdc, 0xffa65c, 0xb49dff, 0xffffff];
/** Height of a child next to the grown-up the figure was made as, and how much bigger the head is for the body. */
const KID = 0.6, KID_HEAD = 1.42;
const MOVES = /^Bip01_(Pelvis|Spine\d?|Neck|Head|[LR]_(Clavicle|UpperArm|Forearm|Hand|Thigh|Calf|Foot|Toe0))$/;
const ARM = /^Bip01_[LR]_(Clavicle|UpperArm|Forearm|Hand|Finger\d+)$/;

interface Rig { scene: T.Object3D; walk: T.AnimationClip; idle: T.AnimationClip; natural: number; rest: Map<string, T.Quaternion> }
export type Pose = 'walk' | 'push' | 'sit' | 'stand';
/** A grown-up's free arm, or the arm held still because a child or a leash is on that side. */
export type Hold = 0 | 1 | -1;

export class Wardrobe {
  private rigs = new Map<Look, Rig>();
  private cloth = new Map<string, T.Material>();
  private free = new Map<string, Figure[]>();
  /** the canvas, which comes in different colours, and everything else */
  pram: { canvas: T.BufferGeometry; frame: T.BufferGeometry } | null = null;
  /** middle of the pram's handle, in the pram's own frame */
  private handle = new T.Vector3(0, 1.05, -0.5);
  private loading: Promise<void> | null = null;

  has(look: Look) { return this.rigs.has(look); }
  get looks() { return [...this.rigs.keys()]; }

  load(base = import.meta.env.BASE_URL) {
    return this.loading ??= (async () => {
      const loader = new GLTFLoader(), url = (f: string) => `${base}models/blender/${f}.glb`;
      const pram = loader.loadAsync(url('stroller')).then((g) => {
        this.pram = { canvas: oneMesh(g.scene, true), frame: oneMesh(g.scene, false) };
        const grip = new T.Box3();
        g.scene.traverse((n) => { if ((n as T.Mesh).isMesh && /leather/i.test(((n as T.Mesh).material as T.Material).name)) grip.expandByObject(n); });
        // the grip is the back end of the leather
        if (!grip.isEmpty()) this.handle.set(0, grip.max.y - 0.02, grip.min.z + 0.02);
      }).catch((e) => console.warn('No pram model', e));
      const got = new Map<Look, { scene: T.Object3D; clip: T.AnimationClip }>();
      const todo = [...FILES];
      const worker = async () => {
        for (let f = todo.shift(); f; f = todo.shift()) {
          try {
            const g = await loader.loadAsync(url(`person_${f.look}_anim`));
            soften(g.scene);
            repairClip(g.animations[0]);
            got.set(f.look, { scene: g.scene, clip: g.animations[0] });
          } catch (e) { console.warn(`The figure "${f.look}" is unavailable.`, e); }
          await nextFrame();
        }
      };
      await Promise.all([worker(), worker(), pram]);
      const strolling = got.get('young_professional') ?? got.get('medical_female') ?? got.get('student'), waiting = got.get('resident') ?? got.get('parent_stroller');
      if (!strolling) return;
      for (const { look, walk } of FILES) {
        const own = got.get(look);
        if (!own) continue;
        const gait = walk ? own : strolling;
        const clip = fit('walk', gait.clip, own.clip), idle = fit('idle', (waiting ?? own).clip, own.clip);
        // arms hanging as they do on average through a stride
        const rest = new Map<string, T.Quaternion>();
        for (const t of clip.tracks) { const [bone, what] = split(t.name); if (what === 'quaternion' && ARM.test(bone)) rest.set(bone, average(t.values)); }
        for (const t of own.clip.tracks) { const [bone, what] = split(t.name), b = own.scene.getObjectByName(bone); if (b && what === 'quaternion' && !MOVES.test(bone)) b.quaternion.fromArray(t.values); }
        this.rigs.set(look, { scene: own.scene, walk: clip, idle, natural: stride(own.scene, clip), rest });
      }
      const body = this.rigs.get('student');
      if (body) for (const kid of KIDS) {
        const face = this.rigs.get(FACES[kid].from);
        if (face) this.rigs.set(kid, { ...body, scene: withFace(body.scene, face.scene, FACES[kid].hair) });
      }
    })();
  }
  /** How far ahead of a person's feet the pram's origin is, for the handle to be at arm's length. */
  get ahead() { return GRIP - this.handle.z; }
  get handleHeight() { return this.handle.y; }

  take(look: Look, wash: number): Figure {
    const kid = look in FACES, f = this.free.get(look)?.pop() ?? new Figure(look, kid, this.rigs.get(look)!, this.handle.y);
    f.wear((m) => {
      if (!/_body$/.test(m.name)) return m;
      const id = `${m.name}${kid}${wash % 8}`, tint = (kid ? KID_WASH : WASH)[wash % 8];
      let c = this.cloth.get(id);
      if (!c) { c = lampLit(dye(m as T.MeshStandardMaterial, tint)); this.cloth.set(id, c); }
      return c;
    });
    f.root.visible = true;
    return f;
  }
  give(f: Figure) {
    f.root.visible = false;
    if (!this.free.has(f.look)) this.free.set(f.look, []);
    this.free.get(f.look)!.push(f);
  }
}

export class Figure {
  root = new T.Group();
  private body: T.Object3D;
  private mixer: T.AnimationMixer;
  private walk: T.AnimationAction;
  private idle: T.AnimationAction;
  private bones = new Map<string, T.Object3D>();
  private skins: { mesh: T.SkinnedMesh; own: T.Material }[] = [];
  private pose: Pose = 'walk';
  private moving = 1;
  private size: number;

  constructor(readonly look: Look, readonly kid: boolean, private rig: Rig, private handle: number) {
    this.body = cloneSkinned(rig.scene);
    this.size = kid ? KID : 1;
    this.body.scale.setScalar(this.size);
    this.root.add(this.body);
    let shared: T.Skeleton | undefined;
    this.body.traverse((n) => {
      if (n.name.startsWith('Bip01')) this.bones.set(n.name, n);
      const m = n as T.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      // body, head and hair hang on the same bones: work those out once
      if (shared && m.skeleton.bones.length === shared.bones.length && m.skeleton.bones.every((b, i) => b === shared!.bones[i] && m.skeleton.boneInverses[i].equals(shared!.boneInverses[i]))) m.bind(shared, m.bindMatrix);
      shared ??= m.skeleton;
      this.skins.push({ mesh: m, own: lampLit(m.material as T.Material) });
    });
    if (kid) this.bones.get('Bip01_Head')?.scale.setScalar(KID_HEAD);
    this.mixer = new T.AnimationMixer(this.body);
    this.walk = this.mixer.clipAction(rig.walk);
    this.idle = this.mixer.clipAction(rig.idle);
    this.walk.play(); this.idle.play();
    this.walk.time = Math.random() * rig.walk.duration;
    this.idle.time = Math.random() * rig.idle.duration;
  }
  wear(choose: (own: T.Material) => T.Material) { for (const s of this.skins) s.mesh.material = choose(s.own); }

  set(pose: Pose) { this.pose = pose; this.moving = pose === 'walk' || pose === 'push' ? 1 : 0; this.animate(0, 0, 0); }
  /** `speed` in m/s sets the pace of the feet. `hold` keeps the right (1) or left (-1) arm from swinging. */
  animate(dt: number, speed: number, hold: Hold) {
    this.moving += ((speed > 0.12 ? 1 : 0) - this.moving) * Math.min(1, dt * 7);
    const walking = this.pose === 'walk' || this.pose === 'push' ? this.moving : 0;
    this.walk.setEffectiveWeight(walking);
    this.idle.setEffectiveWeight(1 - walking);
    this.walk.timeScale = Math.max(0.35, speed / (this.rig.natural * this.size));
    this.mixer.update(dt);
    if (this.pose !== 'push' && hold && walking) for (const part of ['Clavicle', 'UpperArm', 'Forearm', 'Hand']) {
      const name = `Bip01_${hold > 0 ? 'R' : 'L'}_${part}`, q = this.rig.rest.get(name);
      if (q) this.bones.get(name)?.quaternion.slerp(q, 0.85 * walking);
    }
    if (this.pose === 'sit') this.sit();
    if (this.pose === 'push') {
      this.root.updateWorldMatrix(true, true);
      for (const side of [1, -1] as const) this.reach(side, this.root.localToWorld(H.set(-side * 0.16, this.handle + 0.035, GRIP - 0.03)));
    }
  }
  /** World position of the right (1) or left (-1) palm. Call after updateMatrixWorld. */
  hand(side: 1 | -1, out: T.Vector3) {
    const h = this.bones.get(`Bip01_${side > 0 ? 'R' : 'L'}_Finger2`) ?? this.bones.get(`Bip01_${side > 0 ? 'R' : 'L'}_Hand`);
    return h ? h.getWorldPosition(out) : out.copy(this.root.position);
  }
  /** Put a palm on a point in the world, such as a pram's handle or a grown-up's hand, bending the elbow to fit. */
  reach(side: 1 | -1, target: T.Vector3) {
    const S = `Bip01_${side > 0 ? 'R' : 'L'}_`, bone = (n: string) => this.bones.get(S + n);
    const upper = bone('UpperArm'), fore = bone('Forearm'), hand = bone('Hand'), palm = bone('Finger2');
    if (!upper || !fore || !hand || !palm) return;
    const from = upper.getWorldPosition(new T.Vector3()), elbow = fore.getWorldPosition(new T.Vector3()), end = palm.getWorldPosition(new T.Vector3());
    const a = from.distanceTo(elbow), b = elbow.distanceTo(end), way = target.clone().sub(from), d = Math.min(way.length(), (a + b) * 0.995);
    way.normalize();
    const along = (a * a + d * d - b * b) / (2 * d), out = Math.sqrt(Math.max(0, a * a - along * along));
    // elbows point down and back
    const back = new T.Vector3(0, -1, -0.35).applyAxisAngle(UP, yawOf(this.root.getWorldQuaternion(Q)));
    back.addScaledVector(way, -back.dot(way)).normalize();
    this.point(S + 'UpperArm', S + 'Forearm', from.addScaledVector(way, along).addScaledVector(back, out));
    this.point(S + 'Forearm', S + 'Hand', target);
    this.point(S + 'Hand', S + 'Finger2', target);
  }
  private sit() {
    this.root.updateWorldMatrix(true, true);
    const yaw = this.root.rotation.y, at = new T.Vector3();
    for (const [S, x] of [['L', 0.03], ['R', -0.03]] as const) {
      const thigh = this.bones.get(`Bip01_${S}_Thigh`), calf = () => this.bones.get(`Bip01_${S}_Calf`)!;
      if (!thigh) continue;
      const out = new T.Vector3(x, -0.1, 1).applyAxisAngle(UP, yaw);
      this.point(`Bip01_${S}_Thigh`, `Bip01_${S}_Calf`, thigh.getWorldPosition(at).clone().add(out));
      this.point(`Bip01_${S}_Calf`, `Bip01_${S}_Foot`, calf().getWorldPosition(at).clone().add(new T.Vector3(0, -1, 0.12).applyAxisAngle(UP, yaw)));
      this.point(`Bip01_${S}_Foot`, `Bip01_${S}_Toe0`, this.bones.get(`Bip01_${S}_Foot`)!.getWorldPosition(at).clone().add(new T.Vector3(0, -0.62, 1).applyAxisAngle(UP, yaw)));
      // forearms come forward to the table
      this.point(`Bip01_${S}_UpperArm`, `Bip01_${S}_Forearm`, this.bones.get(`Bip01_${S}_UpperArm`)!.getWorldPosition(at).clone().add(new T.Vector3(x * 9, -1, 0.42).applyAxisAngle(UP, yaw)));
      this.point(`Bip01_${S}_Forearm`, `Bip01_${S}_Hand`, this.bones.get(`Bip01_${S}_Forearm`)!.getWorldPosition(at).clone().add(new T.Vector3(-x * 9, 0.05, 1).applyAxisAngle(UP, yaw)));
    }
  }
  /** Height of the hips above the root, so a seated figure can be set on a bench. */
  hips() { const p = this.bones.get('Bip01_Pelvis'); this.root.updateWorldMatrix(true, true); return p ? p.getWorldPosition(new T.Vector3()).y - this.root.position.y : 0.95; }
  private point(bone: string, child: string, target: T.Vector3) {
    const b = this.bones.get(bone), c = this.bones.get(child);
    if (!b || !c) return;
    b.getWorldPosition(P);
    b.parent!.getWorldQuaternion(Q).invert();
    A.copy(target).sub(P).applyQuaternion(Q).normalize();
    B.copy(c.position).normalize().applyQuaternion(b.quaternion);
    b.quaternion.premultiply(Q.setFromUnitVectors(B, A));
    b.updateWorldMatrix(false, true);
  }
}
const H = new T.Vector3(), P = new T.Vector3(), A = new T.Vector3(), B = new T.Vector3(), Q = new T.Quaternion(), UP = new T.Vector3(0, 1, 0);

const split = (name: string) => { const i = name.lastIndexOf('.'); return [name.slice(0, i), name.slice(i + 1)] as const; };
function average(v: ArrayLike<number>) {
  const s = [0, 0, 0, 0];
  for (let i = 0; i < v.length; i += 4) { const sign = v[i] * v[0] + v[i + 1] * v[1] + v[i + 2] * v[2] + v[i + 3] * v[3] < 0 ? -1 : 1; for (let k = 0; k < 4; k++) s[k] += sign * v[i + k]; }
  return new T.Quaternion(s[0], s[1], s[2], s[3]).normalize();
}
const yawOf = (q: T.Quaternion) => { const f = new T.Vector3(0, 0, 1).applyQuaternion(q); return Math.atan2(f.x, f.z); };
/** Handle to feet, for someone walking behind a pram. */
const GRIP = 0.47;

/** One character's body with another's head. Both hang on the same kind of skeleton, so the head follows the body's bones. */
function withFace(body: T.Object3D, face: T.Object3D, hair: boolean) {
  const out = cloneSkinned(body), drop: T.Object3D[] = [], heads: T.SkinnedMesh[] = [];
  let at: T.Object3D | null = null;
  const named = (m: T.Object3D) => ((m as T.Mesh).material as T.Material)?.name ?? '';
  out.traverse((n) => { if (!(n as T.SkinnedMesh).isSkinnedMesh) return; if (/_body$/.test(named(n))) at = n.parent; else drop.push(n); });
  face.traverse((n) => { if ((n as T.SkinnedMesh).isSkinnedMesh && (/_head$/.test(named(n)) || hair && /_opacity$/.test(named(n)))) heads.push(n as T.SkinnedMesh); });
  for (const d of drop) d.removeFromParent();
  for (const h of heads) {
    const m = new T.SkinnedMesh(h.geometry, h.material);
    m.name = h.name; m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
    m.position.copy(h.position); m.quaternion.copy(h.quaternion); m.scale.copy(h.scale);
    (at ?? out).add(m);
    m.bind(new T.Skeleton(h.skeleton.bones.map((b) => out.getObjectByName(b.name) as T.Bone), h.skeleton.boneInverses), h.bindMatrix);
  }
  return out;
}

/** The same clothes in another colour. Skin in the picture keeps its own. */
function dye(own: T.MeshStandardMaterial, tint: number) {
  const m = own.clone(), src = own.map?.image as CanvasImageSource & { width: number; height: number } | undefined;
  if (tint === 0xffffff) return m;
  if (!src) { m.color.multiply(new T.Color(tint)); return m; }
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(512, src.width); canvas.height = Math.min(512, src.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  const px = ctx.getImageData(0, 0, canvas.width, canvas.height), d = px.data, c = [(tint >> 16) / 255, ((tint >> 8) & 255) / 255, (tint & 255) / 255];
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], strength = (r - b) / (r + 1);
    const skin = r > 70 && r > g && g > b && strength > 0.2 && strength < 0.68 && (g - b) / (r - b) > 0.18 && (g - b) / (r - b) < 0.75;
    if (!skin) for (let k = 0; k < 3; k++) d[i + k] *= c[k];
  }
  ctx.putImageData(px, 0, 0);
  m.map = own.map!.clone();
  m.map.source = new T.TextureSource(canvas);
  m.map.needsUpdate = true;
  return m;
}

/** A loop for one body: joint turns from `from`, and the hips bobbing around the height this body has. */
function fit(name: string, from: T.AnimationClip, own: T.AnimationClip) {
  const tracks: T.KeyframeTrack[] = [], hips = (c: T.AnimationClip) => c.tracks.find((t) => t.name === 'Bip01_Pelvis.position');
  const mean = (t: T.KeyframeTrack) => [0, 1, 2].map((k) => { let s = 0; for (let i = k; i < t.values.length; i += 3) s += t.values[i]; return s / (t.values.length / 3); });
  for (const t of from.tracks) { const [bone, what] = split(t.name); if (what === 'quaternion' && MOVES.test(bone)) tracks.push(t); }
  const a = hips(from), b = hips(own);
  if (a && b) {
    const m = mean(a), n = mean(b);
    tracks.push(new T.VectorKeyframeTrack(a.name, Array.from(a.times), Array.from(a.values, (v, i) => v - m[i % 3] + n[i % 3])));
  }
  return new T.AnimationClip(name, from.duration, tracks);
}
/** The speed at which planted feet do not slide: the length of a step over the time a foot is down. */
function stride(scene: T.Object3D, clip: T.AnimationClip) {
  const body = cloneSkinned(scene), mixer = new T.AnimationMixer(body), v = new T.Vector3(), foot = body.getObjectByName('Bip01_L_Foot');
  if (!foot) return 1.25;
  mixer.clipAction(clip).play();
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 40; i++) { mixer.setTime(clip.duration * i / 40); body.updateMatrixWorld(true); foot.getWorldPosition(v); lo = Math.min(lo, v.z); hi = Math.max(hi, v.z); }
  return T.MathUtils.clamp((hi - lo) / (0.6 * clip.duration), 0.6, 1.8);
}

/** The exported walk loops contain isolated keys where a bone flips ~180° for one frame. A key that disagrees
 * with at least 3 of its 4 neighbours by more than 0.8 rad is replaced by one between the nearest good keys. */
function repairClip(clip: T.AnimationClip) {
  const a = new T.Quaternion(), b = new T.Quaternion(), q = new T.Quaternion();
  for (const track of clip.tracks) {
    if (!(track instanceof T.QuaternionKeyframeTrack)) continue;
    const v = track.values, n = track.times.length;
    if (n < 5) continue;
    const at = (i: number, out: T.Quaternion) => out.fromArray(v, (((i % n) + n) % n) * 4);
    const bad = Array.from({ length: n }, (_, i) => { at(i, a); return [-2, -1, 1, 2].filter((d) => a.angleTo(at(i + d, b)) > 0.8).length >= 3; });
    if (!bad.includes(true) || bad.every(Boolean)) continue;
    for (let i = 0; i < n; i++) {
      if (!bad[i]) continue;
      let lo = i - 1, hi = i + 1;
      while (bad[((lo % n) + n) % n]) lo--;
      while (bad[hi % n]) hi++;
      q.slerpQuaternions(at(lo, a), at(hi, b), (i - lo) / (hi - lo)).toArray(v, i * 4);
    }
  }
}
/** Hair and lashes are cut out instead of blended, so they sort and shadow correctly. */
function soften(scene: T.Object3D) {
  scene.traverse((n) => {
    const mesh = n as T.SkinnedMesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false; // bounds come from the bind pose; Pedestrians decides what is in view
    const m = mesh.material as T.MeshStandardMaterial;
    if (/_opacity$/.test(m.name) || m.transparent) { m.alphaTest = 0.36; m.transparent = false; m.depthWrite = true; m.side = T.DoubleSide; }
    m.metalness = Math.min(m.metalness, 0.1);
    m.envMapIntensity = 0.6;
  });
}
/** One mesh from many plain-coloured parts, so every pram on the street is drawn at once. */
function oneMesh(scene: T.Object3D, canvas: boolean) {
  const parts: T.BufferGeometry[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((n) => {
    const m = n as T.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as T.MeshStandardMaterial;
    if (/canvas/i.test(mat.name) !== canvas) return;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    parts.push(paint(g.applyMatrix4(m.matrixWorld), canvas ? new T.Color(0xffffff) : mat.color));
  });
  return mergeGeometries(parts);
}

// ------------------------------------------------------------------ shapes made here
function paint(g: T.BufferGeometry, c: T.Color) {
  const n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new T.BufferAttribute(a, 3));
  return g;
}
export class Clay {
  private parts: T.BufferGeometry[] = [];
  constructor(private fluff = 0) {}
  private add(g: T.BufferGeometry, c: number, fluff = this.fluff) {
    g.deleteAttribute('uv');
    if (fluff) {
      const p = g.getAttribute('position'), n = g.getAttribute('normal');
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), d = fluff * (Math.sin(x * 71 + y * 37) * Math.sin(y * 63 + z * 41) + Math.sin(z * 83 + x * 29) * 0.6);
        p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
      }
      g.computeVertexNormals();
    }
    this.parts.push(paint(g, new T.Color(c)));
    return this;
  }
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, c = 0xffffff, tilt = 0, roll = 0, fine = 12) {
    return this.add(new T.SphereGeometry(1, fine, Math.round(fine * 0.7)).scale(rx, ry, rz).rotateX(tilt).rotateZ(roll).translate(x, y, z), c, rx > 0.03 ? this.fluff : 0);
  }
  /** a rounded limb from one point to another */
  limb(a: [number, number, number], b: [number, number, number], ra: number, rb: number, c = 0xffffff, sides = 10) {
    const p = new T.Vector3(...a), d = new T.Vector3(...b).sub(p), len = d.length();
    const g = new T.CylinderGeometry(rb, ra, len, sides, 3).translate(0, len / 2, 0).applyQuaternion(new T.Quaternion().setFromUnitVectors(UP, d.normalize())).translate(...a);
    return this.add(g, c);
  }
  /** One smooth skin through upright ovals, each [z, top, bottom, half width], coloured point by point. */
  hull(rings: number[][], colour: (x: number, y: number, z: number) => number, sides = 20, between = 3) {
    const pos: number[] = [], col: number[] = [], index: number[] = [], c = new T.Color(), n = (rings.length - 1) * between;
    const path = [0, 1, 2, 3].map((q) => new T.SplineCurve(rings.map((r, i) => new T.Vector2(i, r[q]))));
    for (let i = 0; i <= n; i++) {
      const [z, top, low, wide] = path.map((p) => p.getPoint(i / n).y);
      for (let j = 0; j < sides; j++) {
        const a = j / sides * Math.PI * 2, x = Math.sin(a) * wide, y = (top + low) / 2 + Math.cos(a) * (top - low) / 2;
        pos.push(x, y, z); c.set(colour(x, y, z)).toArray(col, col.length);
        const b = (j + 1) % sides;
        if (i < n) index.push(i * sides + j, (i + 1) * sides + j, i * sides + b, i * sides + b, (i + 1) * sides + j, (i + 1) * sides + b);
      }
    }
    const g = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(pos, 3)).setIndex(index);
    g.computeVertexNormals(); g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    this.parts.push(g);
    return this;
  }
  /** any other shape, not indexed or not as the rest are */
  piece(g: T.BufferGeometry, c: number) { return this.add(g, c, 0); }
  done() { return mergeGeometries(this.parts.some((g) => !g.index) ? this.parts.map((g) => (g.index ? g.toNonIndexed() : g)) : this.parts); }
}

export interface Breed { name: string; body: T.BufferGeometry; hip: number; legs: [number, number, number][]; thick: number; tail: [number, number, number] | null; tailSize: number; collar: [number, number, number]; coats: number[]; /** the body has colours of its own; the coat is for legs and tail */ own?: boolean }
const NOSE = 0x0b0a0a, EYE = 0x050404;
/** Coats multiply the colours below, so white takes the coat as it is. */
export function breeds(): Breed[] {
  const lab = new Clay()
    .ball(0, 0.47, 0.16, 0.115, 0.145, 0.2).ball(0, 0.475, -0.04, 0.105, 0.125, 0.24).ball(0, 0.475, -0.23, 0.108, 0.13, 0.15)
    .limb([0, 0.51, 0.24], [0, 0.68, 0.38], 0.095, 0.066).ball(0, 0.71, 0.41, 0.076, 0.076, 0.098).ball(0, 0.685, 0.525, 0.043, 0.041, 0.075)
    .ball(0, 0.703, 0.596, 0.017, 0.014, 0.012, NOSE)
    .ball(0.034, 0.737, 0.487, 0.011, 0.011, 0.009, EYE).ball(-0.034, 0.737, 0.487, 0.011, 0.011, 0.009, EYE)
    .ball(0.076, 0.708, 0.39, 0.016, 0.062, 0.04, 0xb8b0a8, 0.1, 0.16).ball(-0.076, 0.708, 0.39, 0.016, 0.062, 0.04, 0xb8b0a8, 0.1, -0.16);
  const doodle = new Clay(0.0085)
    .ball(0, 0.47, 0.14, 0.15, 0.16, 0.2, 0xffffff, 0, 0, 20).ball(0, 0.475, -0.06, 0.145, 0.155, 0.22, 0xf3f0ec, 0, 0, 20).ball(0, 0.475, -0.23, 0.145, 0.155, 0.15, 0xffffff, 0, 0, 20)
    .limb([0, 0.52, 0.22], [0, 0.68, 0.34], 0.115, 0.095, 0xffffff, 16).ball(0, 0.73, 0.37, 0.112, 0.112, 0.115, 0xffffff, 0, 0, 20).ball(0, 0.685, 0.47, 0.066, 0.06, 0.07, 0xf6efe6, 0, 0, 16)
    .ball(0, 0.71, 0.545, 0.019, 0.016, 0.012, NOSE)
    .ball(0.043, 0.748, 0.468, 0.013, 0.013, 0.011, EYE).ball(-0.043, 0.748, 0.468, 0.013, 0.013, 0.011, EYE)
    .ball(0.112, 0.7, 0.35, 0.035, 0.085, 0.055, 0xdcd2c6, 0, 0.12, 16).ball(-0.112, 0.7, 0.35, 0.035, 0.085, 0.055, 0xdcd2c6, 0, -0.12, 16);
  const frenchie = new Clay()
    .ball(0, 0.235, 0.09, 0.115, 0.115, 0.12).ball(0, 0.245, -0.05, 0.092, 0.092, 0.15).ball(0, 0.24, -0.13, 0.09, 0.09, 0.09)
    .limb([0, 0.27, 0.12], [0, 0.36, 0.17], 0.088, 0.08).ball(0, 0.385, 0.2, 0.086, 0.078, 0.076).ball(0, 0.36, 0.262, 0.056, 0.04, 0.034, 0x6a605a)
    .ball(0, 0.375, 0.294, 0.015, 0.011, 0.008, NOSE)
    .ball(0.046, 0.4, 0.262, 0.014, 0.014, 0.01, EYE).ball(-0.046, 0.4, 0.262, 0.014, 0.014, 0.01, EYE)
    .ball(0.056, 0.468, 0.185, 0.026, 0.05, 0.012, 0xd8b7ab, 0, -0.18).ball(-0.056, 0.468, 0.185, 0.026, 0.05, 0.012, 0xd8b7ab, 0, 0.18);
  const terrier = new Clay(0.0045)
    .ball(0, 0.225, 0.12, 0.078, 0.085, 0.12).ball(0, 0.225, -0.03, 0.072, 0.076, 0.18).ball(0, 0.225, -0.17, 0.074, 0.08, 0.09)
    .limb([0, 0.25, 0.17], [0, 0.35, 0.25], 0.06, 0.05).ball(0, 0.375, 0.27, 0.058, 0.054, 0.07).ball(0, 0.355, 0.345, 0.034, 0.032, 0.05, 0xe0d4c4)
    .ball(0, 0.367, 0.394, 0.013, 0.011, 0.008, NOSE)
    .ball(0.026, 0.393, 0.325, 0.009, 0.009, 0.007, EYE).ball(-0.026, 0.393, 0.325, 0.009, 0.009, 0.007, EYE)
    .ball(0.046, 0.42, 0.25, 0.022, 0.036, 0.011, 0xa89a8c, 0, -0.35).ball(-0.046, 0.42, 0.25, 0.022, 0.036, 0.011, 0xa89a8c, 0, 0.35);
  const legs = (w: number, y: number, f: number, b: number): [number, number, number][] => [[w, y, f], [-w, y, f], [w, y, b], [-w, y, b]];
  return [
    { name: 'retriever', body: lab.done(), hip: 0.42, legs: legs(0.068, 0.42, 0.19, -0.27), thick: 1, tail: [0, 0.53, -0.35], tailSize: 1, collar: [0, 0.6, 0.31], coats: [0xd9b47a, 0x2a2623, 0x6d4427, 0xe8d3ac] },
    { name: 'doodle', body: doodle.done(), hip: 0.41, legs: legs(0.078, 0.41, 0.17, -0.25), thick: 1.75, tail: [0, 0.56, -0.35], tailSize: 1.05, collar: [0, 0.61, 0.28], coats: [0xe9d8bb, 0xb98350, 0x5a4031, 0xf2ece1, 0x33302e] },
    { name: 'bulldog', body: frenchie.done(), hip: 0.2, legs: legs(0.074, 0.2, 0.1, -0.13), thick: 1.05, tail: null, tailSize: 0, collar: [0, 0.32, 0.15], coats: [0xb99470, 0x4a4746, 0xe6d9c6, 0x7b7f86] },
    { name: 'terrier', body: terrier.done(), hip: 0.18, legs: legs(0.045, 0.18, 0.13, -0.18), thick: 0.72, tail: [0, 0.27, -0.24], tailSize: 0.6, collar: [0, 0.31, 0.22], coats: [0xf1ebdf, 0x8a5a34, 0x3a332f, 0xc7a578] },
  ];
}
/** The two potbellied pigs: a sway back, a belly near the ground, short legs, a flat snout and small upright ears. Colours are made up. */
export function pigs(): Breed[] {
  const pig = (name: string, size: number, hide: number, belly: number, snout: number, ear: number, strap: number, patch?: number): Breed => {
    const k = size, c = new Clay(0.0016), at = (x: number, y: number, z: number): [number, number, number] => [x * k, y * k, z * k];
    const ball = (x: number, y: number, z: number, rx: number, ry: number, rz: number, colour: number, tilt = 0, roll = 0, fine = 16) => c.ball(...at(x, y, z), rx * k, ry * k, rz * k, colour, tilt, roll, fine);
    // one skin from rump to snout: [ahead, back, belly, half width]
    c.hull([[-.36, .335, .30, .02], [-.345, .40, .235, .075], [-.29, .445, .17, .125], [-.2, .448, .112, .152], [-.09, .415, .064, .17], [.03, .41, .058, .174], [.13, .438, .098, .163], [.21, .455, .15, .146], [.28, .462, .175, .13], [.345, .47, .19, .117], [.4, .462, .205, .104], [.44, .425, .215, .086], [.47, .378, .228, .066], [.495, .356, .24, .056], [.51, .35, .246, .053]].map((r) => r.map((q) => q * k)), (x, y, z) => {
      if (patch !== undefined && Math.sin(x * 13 / k + 1.1) + Math.sin(z * 11.5 / k + .7) * 1.15 + Math.sin(y * 9 / k) * .5 > 1.05) return patch;
      return y < .19 * k ? belly : hide;
    });
    ball(0, .298, .511, .0525, .0515, .011, snout);
    for (const q of [1, -1]) ball(q * .062, .245, .39, .052, .062, .07, patch === undefined ? hide : belly, 0, 0, 14); // jowls
    for (const q of [1, -1]) {
      ball(q * .02, .302, .5205, .0095, .013, .004, NOSE, 0, 0, 8);
      ball(q * .069, .378, .432, .0125, .0125, .0125, EYE, 0, 0, 8); ball(q * .067, .396, .43, .021, .011, .018, hide, .3, 0, 8);
      ball(q * .068, .482, .352, .038, .058, .011, ear, -.25, -q * .35, 12); ball(q * .068, .478, .362, .025, .042, .008, snout, -.25, -q * .35, 10);
    }
    for (const [y, z, rx, ry, lean] of [[.268, .10, .170, .176, 0], [.318, .245, .143, .148, .12]]) { // harness: round the chest and the neck
      const g = new T.TorusGeometry(1, .055, 6, 26).scale(rx * k, ry * k, .13 * k).rotateX(lean).translate(...at(0, y, z)).toNonIndexed(); c.piece(g, strap);
    }
    c.limb(at(0, .444, .1), at(0, .466, .245), .013 * k, .013 * k, strap, 6);
    ball(0, .456, .11, .012, .012, .012, 0xb9bcc0, 0, 0, 8);
    const w = .083 * k, y = .19 * k;
    return { name, body: c.done(), hip: y, legs: [[w, y, .165 * k], [-w, y, .165 * k], [w, y, -.215 * k], [-w, y, -.215 * k]], thick: 1.2 * k, tail: at(0, .385, -.335), tailSize: .62 * k, collar: at(0, .462, .11), coats: [hide], own: true };
  };
  return [pig('pig-black', 1, 0x2d2b2d, 0x3a3738, 0x5b4c4c, 0x353234, 0xc23b34), pig('pig-spotted', .9, 0xcdb3a8, 0xd9beb2, 0xd99f98, 0xb8968c, 0x2f7f8c, 0x46403f)];
}
/** A leg hanging from its hip, 1 m long before scaling, with a paw. */
export const dogLeg = () => new Clay().limb([0, 0.06, 0], [0, -0.5, -0.02], 0.052, 0.031).limb([0, -0.48, -0.02], [0, -0.97, 0.01], 0.031, 0.024).ball(0, -0.95, 0.03, 0.034, 0.05, 0.052).done();
export const dogTail = () => new Clay().limb([0, 0, 0], [0, 0.05, -0.16], 0.028, 0.022).limb([0, 0.045, -0.15], [0, 0.17, -0.27], 0.022, 0.009).done();

/** Plain figures for people too far off to show a face. Parts are tinted: clothes, trousers, skin. */
export function farFigure() {
  const hair = 0x2a211c;
  return {
    top: new Clay().ball(0, 1.18, 0, 0.19, 0.31, 0.12).ball(0, 0.95, 0, 0.165, 0.14, 0.12).ball(0, 1.36, 0, 0.215, 0.085, 0.085).limb([0.185, 1.37, 0], [0.25, 0.84, 0.04], 0.055, 0.04).limb([-0.185, 1.37, 0], [-0.25, 0.84, 0.04], 0.055, 0.04).done(),
    leg: new Clay().limb([0, 0, 0], [0, -0.82, 0], 0.085, 0.055).ball(0, -0.85, 0.05, 0.05, 0.045, 0.12, 0x333333).done(),
    head: new Clay().limb([0, 1.4, 0], [0, 1.52, 0.01], 0.05, 0.05).ball(0, 1.6, 0.02, 0.078, 0.11, 0.095).ball(0, 1.64, -0.018, 0.088, 0.1, 0.095, hair).ball(0.262, 0.81, 0.045, 0.035, 0.05, 0.035).ball(-0.262, 0.81, 0.045, 0.035, 0.05, 0.035).done(),
  };
}

/** An open umbrella over the hand that holds it. */
export function umbrella() {
  const ribs = 8, rim = .52, skin: T.BufferGeometry[] = [];
  for (const inside of [false, true]) {
    const g = new T.SphereGeometry(1, ribs, 4, 0, Math.PI * 2, 0, 1.12).scale(rim / Math.sin(1.12), .42, rim / Math.sin(1.12)).translate(0, .43, 0).toNonIndexed(), p = g.getAttribute('position');
    for (let i = 0; inside && i < p.count; i += 3) { const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]; p.setXYZ(i, p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)); p.setXYZ(i + 1, x, y, z); }
    g.deleteAttribute('uv'); g.computeVertexNormals();
    skin.push(paint(g, new T.Color(inside ? 0x9a9a9a : 0xffffff)));
  }
  const pole = new T.CylinderGeometry(.009, .009, .92, 5).translate(0, .4, 0).toNonIndexed(); pole.deleteAttribute('uv');
  return mergeGeometries([...skin, paint(pole, new T.Color(0x55585c))]);
}
