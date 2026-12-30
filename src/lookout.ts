// A name over the Statue of Liberty wherever you have a clear view of her, and a closer look on a tap,
// like the coin binoculars along the waterfront.
import * as THREE from 'three';
import type { StatueFacts } from './data';
import type { Footprints } from './footprints';

/** Up and down view of the closer look, in degrees; how far buildings are checked; how often. */
const CLOSE = 5, REACH = 1300, STEP = 4;
const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9 7 4h3v5M19 9l-2-5h-3v5M10 9h4M10 15h4"/><circle cx="6.500" cy="15" r="3.500"/><circle cx="17.500" cy="15" r="3.500"/></svg>';

export class Lookout {
  /** looking closer now */
  zoomed = false;
  private el = document.createElement('button');
  private small: HTMLElement;
  private v = new THREE.Vector3();
  private lens = 0;
  private from = new THREE.Vector3(Infinity, 0, 0);
  private open = false;
  private fov = 0;
  private width = 0;
  private middle: THREE.Vector3;
  private top: THREE.Vector3;

  constructor(root: HTMLElement, k: StatueFacts, foot: number, private footprints: Footprints) {
    this.middle = new THREE.Vector3(k.x, foot + (k.base + k.torch) * .5, -k.y);
    this.top = new THREE.Vector3(k.x, foot + k.base + k.torch, -k.y);
    this.el.className = 'eat far';
    this.el.innerHTML = `${EYE}<span><b></b><small></small></span>`;
    this.el.querySelector('b')!.textContent = k.name;
    this.small = this.el.querySelector('small')!;
    this.el.hidden = true;
    this.el.addEventListener('click', () => { this.zoomed = !this.zoomed; this.el.blur(); });
    root.appendChild(this.el);
    // anything else you do brings you back
    window.addEventListener('keydown', (e) => { if (!this.el.contains(e.target as Node)) this.zoomed = false; });
    window.addEventListener('pointerdown', (e) => { if (!this.el.contains(e.target as Node)) this.zoomed = false; });
  }

  /** Is anything in the model in the way of her head and torch? */
  private clear(eye: THREE.Vector3) {
    const dx = this.top.x - eye.x, dz = this.top.z - eye.z, d = Math.hypot(dx, dz), rise = (this.top.y - 25 - eye.y) / d;
    for (let s = STEP; s < Math.min(d, REACH); s += STEP) if (this.footprints.topAt(eye.x + dx / d * s, -(eye.z + dz / d * s)) > eye.y + rise * s) return false;
    return true;
  }

  /** Call when the camera is in place. `on`: walking, with nothing open on screen. */
  update(on: boolean, camera: THREE.PerspectiveCamera, w: number, h: number) {
    if (on && this.from.distanceToSquared(camera.position) > 9) { this.from.copy(camera.position); this.open = this.clear(camera.position); }
    if (!on || !this.open) this.zoomed = false;
    if (this.zoomed) {
      this.fov ||= camera.fov;
      camera.fov = CLOSE;
      camera.lookAt(this.middle);
    } else if (this.fov) {
      if (camera.fov === CLOSE) camera.fov = this.fov;
      this.fov = 0;
    }
    if (camera.fov !== this.lens) { this.lens = camera.fov; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
    this.v.copy(this.top).project(camera);
    const seen = on && this.open && this.v.z < 1 && Math.abs(this.v.x) < 1 && Math.abs(this.v.y) < 1;
    this.el.hidden = !seen;
    if (!seen) return;
    const say = this.zoomed ? 'Step back' : 'Look closer';
    if (this.small.textContent !== say) this.small.textContent = say;
    this.width ||= this.el.offsetWidth;
    const half = this.width / 2, x = Math.max(half + 8, Math.min(w - half - 8, (this.v.x * .5 + .5) * w)), y = (-this.v.y * .5 + .5) * h - 12;
    this.el.style.transform = `translate(${Math.round(x - half)}px, ${Math.round(Math.max(110, y) - this.el.offsetHeight)}px)`;
  }
}
