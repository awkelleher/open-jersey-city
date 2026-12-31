// The sign over the doors of the Exchange Place PATH station: the next real trains.
//
// This is the only part of the viewer that asks for anything beyond its own files. It asks the helper
// (helper/README.md) named in CONFIG.departures, only while someone is near the sign, and twice a minute
// at most. Times are never made up: old or missing ones leave the sign saying so. Its place and look are illustrative.
import * as THREE from 'three';
import type { StationFront } from './data';
import { pairs } from './data';
import { Solid } from './waterfront';

interface Train { side: 'NY' | 'NJ'; to: string; colours: string[]; /** ms since 1970: when it comes, and when that was reported */ at: number; seen: number }
const NEAR = 130, EVERY = 30_000, OLD = 5 * 60_000; // m, ms, ms

/** `?departures=local` tries the helper running on this computer. It works only on a page served from here. */
export function helperUrl(set: string) {
  const local = ['127.0.0.1', 'localhost'].includes(location.hostname) && new URLSearchParams(location.search).get('departures') === 'local';
  return local ? 'http://127.0.0.1:8788/exchange-place' : set;
}

export class DepartureSign {
  group = new THREE.Group();
  /** what the sign says, a line at a time */
  lines: string[] = [];
  private trains: Train[] = [];
  private state: 'waiting' | 'heard' | 'failed' = 'waiting';
  private skew = 0;
  private due = 0;
  private busy = false;
  private drawn = '';
  private looked = 0;
  private x: number;
  private y: number;
  private canvas = document.createElement('canvas');
  private map: THREE.CanvasTexture;

  constructor(f: StationFront, private url: string) {
    const { at, z: [z0, z1], wide } = f.sign, [[ax, ay], [bx, by]] = pairs(f.line), l = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / l, dy = (by - ay) / l, a = Math.atan2(dy, dx), out = f.canopy.out;
    this.x = ax + dx * at - dy * out; this.y = ay + dy * at + dx * out;
    this.group.name = 'departure-sign';
    const s = new Solid(), g = f.ground;
    s.box(this.x, this.y, g + z0 - .08, g + z1 + .08, wide + .16, .2, a, 0x1b1d1f);
    for (const u of [-wide * .36, wide * .36]) s.box(this.x + dx * u, this.y + dy * u, g + f.canopy.edge, g + z0, .1, .1, a, 0x1b1d1f);
    this.canvas.width = 1280; this.canvas.height = Math.round(1280 * (z1 - z0) / wide);
    this.map = new THREE.CanvasTexture(this.canvas);
    this.map.colorSpace = THREE.SRGBColorSpace; this.map.anisotropy = 8;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(wide, z1 - z0), new THREE.MeshBasicMaterial({ map: this.map, toneMapped: false }));
    face.position.set(this.x - dy * .11, g + (z0 + z1) / 2, -(this.y + dx * .11));
    face.rotation.y = Math.atan2(-dy, -dx); // towards the plaza
    this.group.add(s.mesh('departure-sign-case'), face);
    this.draw();
  }

  /** Call every frame with the eye's position. Far from the sign it does nothing. */
  tick(eye: THREE.Vector3, now = Date.now()) {
    if (now - this.looked < 500) return;
    this.looked = now;
    if (!this.group.visible || document.hidden || Math.hypot(eye.x - this.x, eye.z + this.y) > NEAR) return;
    if (now >= this.due && !this.busy) void this.ask();
    this.draw();
  }

  private async ask() {
    this.busy = true;
    try {
      const r = await fetch(this.url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(9000) });
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json() as { trains: Train[]; now: number };
      if (!Array.isArray(d.trains) || !Number.isFinite(d.now)) throw new Error('not an answer');
      this.trains = d.trains; this.skew = d.now - Date.now(); // the visitor's clock may be wrong
      this.state = 'heard';
    } catch { this.state = 'failed'; } // times already known stay up until they are old
    this.busy = false; this.due = Date.now() + EVERY;
  }

  private draw() {
    const now = Date.now() + this.skew, fresh = this.trains.filter((t) => now - t.seen < OLD), clock = new Date(now).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
    const sides = (['NY', 'NJ'] as const).map((side) => fresh.filter((t) => t.side === side && t.at > now - 20_000).sort((p, q) => p.at - q.at).slice(0, 2)
      .map((t) => ({ t, wait: t.at - now < 30_000 ? 'Now' : `${Math.max(1, Math.round((t.at - now) / 60_000))} min` })));
    const word = fresh.length ? '' : this.state === 'waiting' ? 'Getting live times' : 'No live times';
    this.lines = word ? [word] : sides.flatMap((q, i) => q.map(({ t, wait }) => `${i ? 'NJ' : 'NY'}: ${t.to} ${wait}`));
    const key = `${clock}|${this.lines.join('|')}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const c = this.canvas.getContext('2d')!, W = this.canvas.width, H = this.canvas.height, font = (px: number, weight = 600) => { c.font = `${weight} ${px}px "Segoe UI", Helvetica, Arial, sans-serif`; };
    c.fillStyle = '#0b0d10'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#1d3f8a'; c.fillRect(0, 0, W, H * .22);
    c.textBaseline = 'middle'; c.fillStyle = '#fff';
    font(H * .13); c.textAlign = 'left'; c.fillText('PATH trains', 28, H * .115);
    c.textAlign = 'right'; c.fillText(clock, W - 28, H * .115);
    if (word) { font(H * .17); c.textAlign = 'center'; c.fillStyle = '#c9ced6'; c.fillText(word, W / 2, H * .62); } else sides.forEach((list, i) => {
      const x0 = i ? W / 2 + 26 : 28, x1 = i ? W - 28 : W / 2 - 26;
      font(H * .09, 500); c.textAlign = 'left'; c.fillStyle = '#9fb0c8'; c.fillText(i ? 'To New Jersey' : 'To New York', x0, H * .32);
      if (!list.length) { font(H * .12); c.fillText('None listed', x0, H * .54); }
      list.forEach(({ t, wait }, n) => {
        const y = H * (.53 + n * .27), R = H * .055;
        (t.colours.length ? t.colours : ['9fb0c8']).forEach((colour, k, all) => { c.fillStyle = `#${colour}`; c.beginPath(); c.arc(x0 + R, y, R, Math.PI * (all.length > 1 ? k + .5 : 0), Math.PI * (all.length > 1 ? k + 1.5 : 2)); c.fill(); });
        font(H * .15); c.textAlign = 'right'; c.fillStyle = '#ffc44d'; c.fillText(wait, x1, y);
        const room = x1 - c.measureText(wait).width - x0 - R * 2 - 34;
        font(H * .13); c.textAlign = 'left'; c.fillStyle = '#fff'; c.fillText(t.to, x0 + R * 2 + 14, y, room);
      });
    });
    if (!word) { c.fillStyle = '#2a3038'; c.fillRect(W / 2 - 1, H * .3, 2, H * .62); }
    this.map.needsUpdate = true;
  }
}
