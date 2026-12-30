import { MovementKeys, trackPointer } from './input';
import * as THREE from 'three';
import type { Footprints } from './footprints';
import type { Land } from './land';

type Ground = (x: number, y: number) => number;
/** Kept between the eye and a wall so the view never cuts through it. */
const REACH = 0.45;
/** Metres a second on foot, and how many times faster everything goes with Shift held. */
const PACE = 5;
export const FAST = 3;

/** Street-level first-person walking: WASD/arrows to move, drag to look. Walls, water and the edge of the model block movement. */
export class WalkControls {
  enabled = false;
  yaw = 0; // radians, 0 = looking north
  pitch = 0;
  eye = 1.7;
  /** what stopped the walker in the last frame, if anything */
  stopped: '' | 'wall' | 'water' | 'edge' = '';
  private keys = new MovementKeys();
  /** While aboard a boat or tram: where the eyes are, and which way the vehicle points (radians from east). */
  carried: (() => { at: THREE.Vector3; angle: number }) | null = null;
  private lastAngle = 0;
  resetDrag: () => void;

  constructor(private camera: THREE.PerspectiveCamera, dom: HTMLElement, private surface: Ground, private fp: Footprints, private land: Land) {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled || (e.target as HTMLElement).tagName === 'INPUT') return;
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    this.resetDrag = trackPointer(dom, () => this.enabled, (_, dx, dy) => {
      this.yaw -= dx * 0.004;
      this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch - dy * 0.004));
    }, () => {});
  }

  private barrier(x: number, y: number, clutter = true): typeof this.stopped {
    const wall = [[0, 0], [REACH, 0], [-REACH, 0], [0, REACH], [0, -REACH]].some(([dx, dy]) => this.fp.wall(x + dx, y + dy, true, clutter));
    return wall || this.land.fenced(x, y) ? 'wall' : this.land.outside(x, y) ? 'edge' : this.land.wet(x, y) ? 'water' : '';
  }

  /** Place the walker at data-space (x, y) looking along heading (degrees clockwise from north). */
  start(x: number, y: number, headingDeg: number, pitch = 0.02) {
    this.carried = null;
    this.keys.clear();
    this.yaw = (-headingDeg * Math.PI) / 180;
    this.pitch = pitch;
    this.stopped = '';
    this.camera.position.set(x, this.surface(x, y) + this.eye, -y);
    this.apply();
  }

  /** Ride along with something. `face` is degrees left of the way it points. */
  carry(where: NonNullable<WalkControls['carried']>, face = 0, pitch = 0) {
    this.keys.clear();
    this.carried = where;
    this.stopped = '';
    this.lastAngle = where().angle;
    this.yaw = this.lastAngle - Math.PI / 2 + (face * Math.PI) / 180;
    this.pitch = pitch;
    this.follow();
  }
  drop() { this.carried = null; }
  /** Keep up with the vehicle, turning as it turns. */
  follow() {
    if (!this.carried) return;
    const { at, angle } = this.carried();
    this.yaw += Math.atan2(Math.sin(angle - this.lastAngle), Math.cos(angle - this.lastAngle));
    this.lastAngle = angle;
    this.camera.position.copy(at);
    this.apply();
  }

  private apply() {
    const dir = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    this.camera.lookAt(this.camera.position.clone().add(dir));
  }

  heading() {
    return ((-this.yaw * 180) / Math.PI + 360) % 360;
  }

  update(dt: number) {
    if (!this.enabled) return;
    const k = this.keys;
    const speed = (k.has('ShiftLeft') || k.has('ShiftRight') ? PACE * FAST : PACE) * dt;
    let f = 0, s = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
    if (k.has('KeyA')) s -= 1;
    if (k.has('KeyD')) s += 1;
    if (k.has('ArrowLeft') || k.has('KeyQ')) this.yaw += 1.6 * dt;
    if (k.has('ArrowRight') || k.has('KeyE')) this.yaw -= 1.6 * dt;
    this.stopped = '';
    if (this.carried) {
      this.yaw -= s * 1.6 * dt;
      this.follow();
      return;
    }
    if (f || s) {
      const fx = -Math.sin(this.yaw), fy = Math.cos(this.yaw); // data-space forward
      const rx = Math.cos(this.yaw), ry = Math.sin(this.yaw);
      let x = this.camera.position.x, y = -this.camera.position.z;
      // short steps, so a slow frame cannot carry the walker through a thin wall
      const steps = Math.ceil(speed / 0.3), d = speed / steps / Math.hypot(f, s);
      for (let i = 0; i < steps; i++) {
        const dx = (fx * f + rx * s) * d, dy = (fy * f + ry * s) * d;
        // started somewhere closed off: let the walker out, but out of a table is not through a wall
        const inside = !!this.barrier(x, y, false), clutter = !this.barrier(x, y);
        const stops = (px: number, py: number) => (inside ? '' : this.barrier(px, py, clutter));
        this.stopped ||= stops(x + dx, y + dy);
        [x, y] = this.fp.slide(x, y, dx, dy, (px, py) => !!stops(px, py));
      }
      this.camera.position.x = x;
      this.camera.position.z = -y;
    }
    const target = this.surface(this.camera.position.x, -this.camera.position.z) + this.eye;
    this.camera.position.y += (target - this.camera.position.y) * Math.min(1, dt * 10);
    this.apply();
  }
}
