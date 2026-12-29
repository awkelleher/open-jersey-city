import * as THREE from 'three';
import { isFood, type Poi, type World } from './data';

/** Where a shopfront's sign hangs, in data coordinates, and the way it faces. */
export interface Front { poi: string; x: number; y: number; z: number; nx: number; ny: number }

interface Item { p: Poi; at: Front; el: HTMLElement; url?: string; width: number }
const MAX = 3, HIGH = 40;
const FORK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v7m-3-7v4a3 3 0 0 0 6 0V3M7 10v11M17 21v-7m0 0V3c-2.500 1-4 4-4 8 0 2 1.500 3 4 3Z"/></svg>';
const link = (u?: string) => (u && /^https:\/\//i.test(u) ? u : undefined);

/** Opens a menu in its own small window beside the model. Returns false when the browser would not. */
function popUp(url: string) {
  const w = Math.min(560, Math.round(screen.availWidth * 0.42)), h = Math.round(screen.availHeight * 0.88);
  const win = window.open('about:blank', '_blank', `popup,width=${w},height=${h},left=${screen.availWidth - w - 24},top=${Math.round(screen.availHeight * 0.05)}`);
  if (!win) return false;
  win.opener = null; // the restaurant's page gets no handle on this one
  win.location.href = url;
  return true;
}

/** An icon over each place to eat or drink that you are standing near. It opens the menu. */
export class NearbyPlaces {
  private items: Item[] = [];
  private shown = new Set<HTMLElement>();
  private v = new THREE.Vector3();
  private first: HTMLElement | null = null;

  constructor(root: HTMLElement, world: World, fronts: Map<string, Front>, ground: (x: number, y: number) => number, record: (id: string) => void) {
    for (const p of world.places.pois) {
      if (!isFood(p)) continue;
      const url = p.closed ? undefined : link(p.menu) ?? link(p.website);
      const label = p.closed ? 'Reported closed' : link(p.menu) ? 'Menu' : url ? 'Website' : 'No menu found';
      const el = document.createElement(url ? 'a' : 'button');
      el.className = `eat${url ? '' : ' none'}`;
      el.dataset.poi = p.id;
      el.innerHTML = `${FORK}<span><b></b><small></small></span><kbd>F</kbd>`;
      el.querySelector('b')!.textContent = label;
      el.querySelector('small')!.textContent = p.name;
      if (el instanceof HTMLAnchorElement) {
        el.href = url!; el.target = '_blank'; el.rel = 'noopener noreferrer';
        el.title = `Opens ${new URL(url!).hostname.replace(/^www\./, '')}`;
        el.addEventListener('click', (e) => {
          if (!document.body.classList.contains('touch') && popUp(url!)) e.preventDefault();
        });
      } else el.addEventListener('click', () => record(p.id));
      el.hidden = true;
      root.appendChild(el);
      this.items.push({ p, el, url, width: 0, at: fronts.get(p.id) ?? { poi: p.id, x: p.x, y: p.y, z: ground(p.x, p.y) + 3, nx: 0, ny: 0 } });
    }
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'KeyF' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      this.first?.click();
    });
  }

  /** (x, y) is the person, `feet` their height. `on` is false in the map views and while a record is open. */
  update(on: boolean, camera: THREE.PerspectiveCamera, x: number, y: number, feet: number, w: number, h: number, top: number) {
    const near: { i: Item; d: number }[] = [];
    if (on) for (const i of this.items) {
      const dx = x - i.at.x, dy = y - i.at.y, d = Math.hypot(dx, dy), stay = this.shown.has(i.el) ? 1.15 : 1;
      if (d > 18 * stay || Math.abs(feet - i.at.z) > 12 * stay) continue;
      if (dx * i.at.nx + dy * i.at.ny < -1) continue; // behind the wall
      near.push({ i, d });
    }
    near.sort((a, b) => a.d - b.d);
    const next = new Set<HTMLElement>(), rects: number[][] = [];
    this.first = null;
    for (const { i } of near) {
      if (next.size === MAX) break;
      this.v.set(i.at.x, i.at.z + 0.45, -i.at.y).project(camera);
      if (this.v.z >= 1 || Math.abs(this.v.x) > 1.05) continue;
      i.el.hidden = false;
      i.width ||= i.el.offsetWidth;
      const half = i.width / 2, sx = Math.max(half + 8, Math.min(w - half - 8, (this.v.x * 0.5 + 0.5) * w));
      let sy = Math.max(top + HIGH, Math.min(h * 0.62, (-this.v.y * 0.5 + 0.5) * h));
      const hit = () => rects.some((r) => sx - half < r[2] + 6 && sx + half > r[0] - 6 && sy - HIGH < r[3] + 6 && sy > r[1] - 6);
      for (let n = 0; n < MAX && hit(); n++) sy += HIGH + 8;
      if (hit()) { i.el.hidden = true; continue; }
      rects.push([sx - half, sy - HIGH, sx + half, sy]);
      i.el.style.transform = `translate(${Math.round(sx - half)}px, ${Math.round(sy - HIGH)}px)`;
      i.el.classList.toggle('first', !this.first);
      this.first ??= i.el;
      next.add(i.el);
    }
    for (const el of this.shown) if (!next.has(el)) el.hidden = true;
    this.shown = next;
  }
}
