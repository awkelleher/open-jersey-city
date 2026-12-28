import { MovementKeys, trackPointer } from './input';
import * as THREE from 'three';
import type { Building } from './data';
import { pairs } from './data';

type Ground = (x: number, y: number) => number;

/** Street-level first-person walking: WASD/arrows to move, drag to look. Buildings block movement. */
export class WalkControls {
  enabled = false;
  yaw = 0; // radians, 0 = looking north
  pitch = 0;
  eye = 1.7;
  private keys = new MovementKeys();
  resetDrag: () => void;
  private footprintGrid = new Map<number, number[]>();
  private rings: [number, number][][] = [];

  constructor(private camera: THREE.PerspectiveCamera, dom: HTMLElement, private surface: Ground, buildings: Building[]) {
    buildings.forEach((b, i) => {
      const r = pairs(b.rings[0]);
      this.rings[i] = r;
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (const [x, y] of r) { minx = Math.min(minx, x); miny = Math.min(miny, y); maxx = Math.max(maxx, x); maxy = Math.max(maxy, y); }
      for (let gx = Math.floor(minx / 40); gx <= Math.floor(maxx / 40); gx++)
        for (let gy = Math.floor(miny / 40); gy <= Math.floor(maxy / 40); gy++) {
          const k = gx * 100003 + gy;
          if (!this.footprintGrid.has(k)) this.footprintGrid.set(k, []);
          this.footprintGrid.get(k)!.push(i);
        }
    });
    window.addEventListener('keydown', (e) => {
      if (!this.enabled || (e.target as HTMLElement).tagName === 'INPUT') return;
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    this.resetDrag = trackPointer(dom, () => this.enabled, (_, dx, dy) => {
      this.yaw -= dx * 0.004;
      this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch - dy * 0.004));
    }, () => {});
  }

  insideBuilding(x: number, y: number) {
    const k = Math.floor(x / 40) * 100003 + Math.floor(y / 40);
    for (const i of this.footprintGrid.get(k) || []) {
      const r = this.rings[i];
      let inside = false;
      for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
        const [xi, yi] = r[a], [xj, yj] = r[b];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) return true;
    }
    return false;
  }

  /** Place the walker at data-space (x, y) looking along heading (degrees clockwise from north). */
  start(x: number, y: number, headingDeg: number) {
    this.yaw = (-headingDeg * Math.PI) / 180;
    this.pitch = 0.02;
    // nudge out of a building if we landed in one
    if (this.insideBuilding(x, y)) {
      outer: for (let r = 3; r < 60; r += 3)
        for (let a = 0; a < 16; a++) {
          const nx = x + Math.cos((a / 16) * Math.PI * 2) * r, ny = y + Math.sin((a / 16) * Math.PI * 2) * r;
          if (!this.insideBuilding(nx, ny)) { x = nx; y = ny; break outer; }
        }
    }
    this.camera.position.set(x, this.surface(x, y) + this.eye, -y);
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
    const speed = (k.has('ShiftLeft') || k.has('ShiftRight') ? 14 : 4.5) * dt;
    let f = 0, s = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
    if (k.has('KeyA')) s -= 1;
    if (k.has('KeyD')) s += 1;
    if (k.has('ArrowLeft') || k.has('KeyQ')) this.yaw += 1.6 * dt;
    if (k.has('ArrowRight') || k.has('KeyE')) this.yaw -= 1.6 * dt;
    if (f || s) {
      const fx = -Math.sin(this.yaw), fy = Math.cos(this.yaw); // data-space forward
      const rx = Math.cos(this.yaw), ry = Math.sin(this.yaw);
      const x = this.camera.position.x, y = -this.camera.position.z;
      const nx = x + (fx * f + rx * s) * speed, ny = y + (fy * f + ry * s) * speed;
      if (!this.insideBuilding(nx, ny)) { this.camera.position.x = nx; this.camera.position.z = -ny; }
      else if (!this.insideBuilding(nx, y)) this.camera.position.x = nx;
      else if (!this.insideBuilding(x, ny)) this.camera.position.z = -ny;
    }
    const gx = this.camera.position.x, gy = -this.camera.position.z;
    const target = this.surface(gx, gy) + this.eye;
    this.camera.position.y += (target - this.camera.position.y) * Math.min(1, dt * 10);
    this.apply();
  }
}
