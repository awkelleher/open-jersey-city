import * as THREE from 'three';
import { isFood, type Building, type Poi, type World } from './data';
import { isHome, zillowAround, zillowHome } from './zillow';

/** Where a shopfront's sign hangs, in data coordinates, and the way it faces. */
export interface Front { poi: string; x: number; y: number; z: number; nx: number; ny: number }

interface Item { p: Poi; at: Front; el: HTMLElement; url?: string; width: number }
const MAX = 3, HIGH = 40;
const FORK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v7m-3-7v4a3 3 0 0 0 6 0V3M7 10v11M17 21v-7m0 0V3c-2.500 1-4 4-4 8 0 2 1.500 3 4 3Z"/></svg>';
const HOUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5 12 4l8 7.5M6.5 9.5V20h11V9.5M10 20v-5.5h4V20"/></svg>';
/** How near the wall you look at must be, how far along it the icon may stand from that spot, and how high. */
const DOORSTEP = 14, SWAY = 3, OVER_DOOR = 3.4;
const link = (u?: string) => (u && /^https:\/\//i.test(u) ? u : undefined);

/** Opens a page in its own small window beside the model. Returns false when the browser would not. */
function popUp(url: string) {
  const w = Math.min(560, Math.round(screen.availWidth * 0.42)), h = Math.round(screen.availHeight * 0.88);
  const win = window.open('about:blank', '_blank', `popup,width=${w},height=${h},left=${screen.availWidth - w - 24},top=${Math.round(screen.availHeight * 0.05)}`);
  if (!win) return false;
  win.opener = null; // the page gets no handle on this one
  win.location.href = url;
  return true;
}

/** An icon over each place to eat or drink that you are standing near, which opens the menu, and one on the home you are facing, which opens Zillow. */
export class NearbyPlaces {
  private items: Item[] = [];
  private shown = new Set<HTMLElement>();
  private v = new THREE.Vector3();
  private first: HTMLElement | null = null;
  private walls: { b: Building; home: boolean; box: number[]; turn: number }[] = [];
  private home = document.createElement('a');
  private at: { b: Building; x: number; y: number; z: number; width: number } | null = null;

  constructor(root: HTMLElement, private world: World, fronts: Map<string, Front>, private ground: (x: number, y: number) => number, record: (id: string) => void) {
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
    for (const b of world.buildings) {
      const r = b.rings[0], xs = r.filter((_, i) => i % 2 === 0), ys = r.filter((_, i) => i % 2 === 1);
      let area = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) area += r[j] * r[i + 1] - r[i] * r[j + 1];
      this.walls.push({ b, home: isHome(b), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], turn: Math.sign(area) });
    }
    const h = this.home;
    h.className = 'eat home'; h.hidden = true; h.target = '_blank'; h.rel = 'noopener noreferrer';
    h.innerHTML = `${HOUSE}<span><b>Zillow</b><small></small></span><kbd>Z</kbd>`;
    h.addEventListener('click', (e) => { if (!document.body.classList.contains('touch') && popUp(h.href)) e.preventDefault(); });
    root.appendChild(h);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyZ' && !this.home.hidden && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) this.home.click();
      if (e.code !== 'KeyF' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      this.first?.click();
    });
  }

  /** The home you are looking at from nearby, and where on its wall the icon goes. Anything else in the way hides it. */
  private facing(camera: THREE.PerspectiveCamera, x: number, y: number, feet: number) {
    camera.getWorldDirection(this.v);
    const l = Math.hypot(this.v.x, this.v.z) || 1, fx = this.v.x / l, fy = -this.v.z / l;
    let best = DOORSTEP, found: { b: Building; x: number; y: number } | null = null;
    for (const { b, home, box, turn } of this.walls) {
      if (x < box[0] - best || x > box[2] + best || y < box[1] - best || y > box[3] + best) continue;
      const r = b.rings[0];
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        const ax = r[j], ay = r[j + 1], len = Math.hypot(r[i] - ax, r[i + 1] - ay);
        if (!len) continue;
        const dx = (r[i] - ax) / len, dy = (r[i + 1] - ay) / len, nx = dy * turn, ny = -dx * turn, into = -(fx * nx + fy * ny);
        if (into < .3) continue; // seen from behind, or looking along it
        const d = ((x - ax) * nx + (y - ay) * ny) / into, along = (x + fx * d - ax) * dx + (y + fy * d - ay) * dy;
        if (d < 0 || d >= best || along < 0 || along > len) continue;
        const mid = Math.max(along - SWAY, Math.min(along + SWAY, len / 2));
        best = d; found = home ? { b, x: ax + dx * mid, y: ay + dy * mid } : null;
      }
    }
    return found && Math.abs(feet - this.ground(x, y)) < 12 ? found : null;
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
    // one home at a time, and only where the menus leave room
    const f = on && next.size < MAX ? this.facing(camera, x, y, feet) : null;
    let placed = false;
    if (f) {
      const { b } = f, el = this.home;
      if (this.at?.b !== b) {
        const own = zillowHome(b, this.world.meta), name = b.name ?? b.address;
        el.href = own ?? zillowAround(b, this.world.meta);
        el.dataset.home = b.id;
        el.title = own ? 'Opens this home on zillow.com' : 'Opens a map of homes for sale here on zillow.com';
        el.querySelector('small')!.textContent = own ? b.address! : name ? `Homes at ${name}` : 'Homes around here';
        this.at = { b, x: f.x, y: f.y, z: this.ground(f.x, f.y) + OVER_DOOR, width: 0 };
      }
      const at = this.at!; // glides along a long wall instead of jumping
      at.x += (f.x - at.x) * .2; at.y += (f.y - at.y) * .2;
      this.v.set(at.x, at.z, -at.y).project(camera);
      if (this.v.z < 1) {
        el.hidden = false;
        at.width ||= el.offsetWidth;
        const half = at.width / 2, sx = Math.max(half + 8, Math.min(w - half - 8, (this.v.x * .5 + .5) * w));
        let sy = Math.max(top + HIGH, Math.min(h * .62, (-this.v.y * .5 + .5) * h));
        const hit = () => rects.some((r) => sx - half < r[2] + 6 && sx + half > r[0] - 6 && sy - HIGH < r[3] + 6 && sy > r[1] - 6);
        for (let n = 0; n < MAX && hit(); n++) sy += HIGH + 8;
        placed = !hit();
        if (placed) el.style.transform = `translate(${Math.round(sx - half)}px, ${Math.round(sy - HIGH)}px)`;
      }
    }
    if (!placed) { this.home.hidden = true; if (!f) this.at = null; }
    for (const el of this.shown) if (!next.has(el)) el.hidden = true;
    this.shown = next;
  }
}
