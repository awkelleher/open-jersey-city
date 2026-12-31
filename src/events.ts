// Two boards of things to do: a big one on the billboard of the Exchange Place PATH station, and one with
// events for children at the playground in Paulus Hook Park.
//
// The events come from config/events.json and are never made up: with none to show, a board says so. They
// follow today's real date in New York, not the model's clock. The boards themselves are illustrative.
import * as THREE from 'three';
import type { EventBoard, LocalEvent, StationFront } from './data';
import { pairs } from './data';
import { Solid } from './waterfront';

interface Listed { e: LocalEvent; /** the next day it happens */ on: string }
const ROWS = 4, EVERY = 20_000; // rows on a board; ms between looks at the date
const FONT = '"Segoe UI", Helvetica, Arial, sans-serif';
const LOOK = {
  station: { back: '#10141b', band: '#1f7a66', head: '#fff', chip: '#ffc44d', chipText: '#1a1408', title: '#fff', small: '#b4bfcc', rule: '#29313c' },
  playground: { back: '#fff8e6', band: '#e8583e', head: '#fff', chip: '#2a7fb8', chipText: '#fff', title: '#23303a', small: '#5a6670', rule: '#ecdfc0' },
};

/** Date and time in New York as text that sorts: 2026-12-30 and 19:05. */
export function newYork(ms: number): [string, string] {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map((q) => [q.type, q.value]));
  return [`${p.year}-${p.month}-${p.day}`, `${p.hour}:${p.minute}`];
}
/** What is still to come, soonest first. An event with several dates is listed once, at its next one. */
export function upcoming(events: LocalEvent[], ms: number): Listed[] {
  const [today, time] = newYork(ms);
  return events.flatMap((e) => {
    const over = !!e.end && (!e.start || e.end > e.start) && time >= e.end; // one that runs past midnight stays up all evening
    const on = e.dates.find((d) => d > today || (d === today && !over));
    return on ? [{ e, on }] : [];
  }).sort((a, b) => (a.on + (a.e.start ?? '')).localeCompare(b.on + (b.e.start ?? '')));
}
const noon = (d: string) => new Date(`${d}T12:00:00Z`);
const say = (d: string, o: Intl.DateTimeFormatOptions) => noon(d).toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
const day = (d: string, today: string) => {
  const n = Math.round((noon(d).getTime() - noon(today).getTime()) / 864e5);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : say(d, { weekday: 'short', month: 'short', day: 'numeric' });
};
const clock = (t: string) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`; };
const hours = (e: LocalEvent) => e.start ? clock(e.start) + (e.end ? ` to ${clock(e.end)}` : '') : '';

class Board {
  group = new THREE.Group();
  /** what it says, a line at a time */
  lines: string[] = [];
  private drawn = '';
  private canvas = document.createElement('canvas');
  private map: THREE.CanvasTexture;

  constructor(readonly spec: EventBoard, wide: number, high: number, readonly pickables: THREE.Mesh[]) {
    this.group.name = `events-${spec.id}`;
    this.canvas.width = spec.kids ? 1280 : 1792; this.canvas.height = Math.round(this.canvas.width * high / wide);
    this.map = new THREE.CanvasTexture(this.canvas);
    this.map.colorSpace = THREE.SRGBColorSpace; this.map.anisotropy = 8;
  }
  /** a sheet facing the way (nx, ny) */
  face(x: number, y: number, z: number, wide: number, high: number, nx: number, ny: number) {
    // the station's is a lit screen, the playground's a painted board you can still read after dark
    const m = this.spec.kids ? new THREE.MeshStandardMaterial({ map: this.map, emissiveMap: this.map, emissive: 0xffffff, emissiveIntensity: .3, roughness: .7 }) : new THREE.MeshBasicMaterial({ map: this.map, toneMapped: false });
    const f = new THREE.Mesh(new THREE.PlaneGeometry(wide, high), m);
    f.position.set(x, z, -y);
    f.rotation.y = Math.atan2(nx, -ny);
    f.userData.events = this.spec.id;
    this.pickables.push(f);
    this.group.add(f);
  }

  draw(list: Listed[], today: string, other: string) {
    const rows = list.slice(0, ROWS), more = list.length - rows.length;
    this.lines = rows.length ? rows.map(({ e, on }) => `${day(on, today)}: ${e.title}, ${[hours(e), e.place].filter(Boolean).join(', ')}`) : ['Nothing listed right now'];
    const key = `${today}|${more}|${this.lines.join('|')}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const c = this.canvas.getContext('2d')!, W = this.canvas.width, H = this.canvas.height, k = LOOK[this.spec.kids ? 'playground' : 'station'], pad = W * .025, head = H * .19, foot = H * .1;
    const font = (px: number, weight = 600) => { c.font = `${weight} ${Math.round(px)}px ${FONT}`; };
    const text = (t: string, x: number, y: number, room: number) => {
      if (c.measureText(t).width > room * 1.12) { while (t.length > 4 && c.measureText(`${t}…`).width > room * 1.12) t = t.slice(0, -1); t = `${t.trimEnd()}…`; }
      c.fillText(t, x, y, room);
    };
    c.fillStyle = k.back; c.fillRect(0, 0, W, H);
    c.fillStyle = k.band; c.fillRect(0, 0, W, head);
    c.textBaseline = 'middle'; c.fillStyle = k.head;
    font(head * .62, 700); c.textAlign = 'left'; c.fillText(this.spec.title, pad, head * .53);
    font(head * .36, 500); c.textAlign = 'right'; c.fillText(say(today, { weekday: 'long', month: 'long', day: 'numeric' }), W - pad, head * .54);
    c.textAlign = 'left';
    if (!rows.length) {
      c.textAlign = 'center'; c.fillStyle = k.title; font(H * .11); c.fillText(this.lines[0], W / 2, H * .52);
    } else {
      const step = (H - head - foot) / Math.max(this.spec.kids ? 2 : 3, rows.length), chip = W * (this.spec.kids ? .25 : .2);
      rows.forEach(({ e, on }, i) => {
        const y = head + step * i, x = pad * 2 + chip;
        c.fillStyle = k.chip; c.beginPath(); c.roundRect(pad, y + step * .16, chip, step * .72, step * .12); c.fill();
        c.fillStyle = k.chipText; c.textAlign = 'center'; font(Math.min(step * .34, H * .062), 700); text(day(on, today), pad + chip / 2, y + step * .53, chip * .9);
        c.textAlign = 'left'; c.fillStyle = k.title; font(Math.min(step * .4, H * .095), 650); text(e.title, x, y + step * .35, W - x - pad);
        c.fillStyle = k.small; font(Math.min(step * .3, H * .066), 500); text([hours(e), e.ages, e.place, e.cost].filter(Boolean).join('  ·  '), x, y + step * .73, W - x - pad);
        if (i) { c.fillStyle = k.rule; c.fillRect(pad, y + 1, W - pad * 2, 2); }
      });
    }
    c.textAlign = 'center'; c.fillStyle = k.small; font(foot * .52, 500);
    text([more > 0 ? `${more} more: tap to see them all` : rows.length ? 'Tap for details' : '', other].filter(Boolean).join('  ·  '), W / 2, H - foot * .52, W - pad * 2);
    this.map.needsUpdate = true;
  }
}

export class EventBoards {
  readonly boards: Board[] = [];
  readonly pickables: THREE.Mesh[] = [];
  private looked = -Infinity;
  private stands: { x: number; y: number; dx: number; dy: number; half: number }[] = [];

  constructor(specs: EventBoard[], private events: LocalEvent[], front: StationFront | undefined, ground: (x: number, y: number) => number) {
    for (const s of specs) {
      if (s.x !== undefined && s.y !== undefined && s.z && s.wide) {
        const t = ((s.facing ?? 0) * Math.PI) / 180, nx = Math.sin(t), ny = Math.cos(t), dx = -ny, dy = nx, a = Math.atan2(dy, dx), g = ground(s.x, s.y), [z0, z1] = s.z, b = new Board(s, s.wide, z1 - z0, this.pickables), w = new Solid();
        w.box(s.x, s.y, g + z0 - .07, g + z1 + .07, s.wide + .14, .1, a, 0x2a7fb8);
        for (const u of [-1, 1]) w.box(s.x + dx * u * (s.wide / 2 + .12), s.y + dy * u * (s.wide / 2 + .12), g - .4, g + z1 + .28, .13, .13, a, 0xf0b429);
        const wood = w.mesh('events-playground-frame');
        wood.userData.events = s.id;
        this.pickables.push(wood);
        b.group.add(wood);
        for (const q of [-1, 1]) b.face(s.x + nx * .06 * q, s.y + ny * .06 * q, g + (z0 + z1) / 2, s.wide, z1 - z0, nx * q, ny * q); // read from both sides
        this.stands.push({ x: s.x, y: s.y, dx, dy, half: s.wide / 2 + .2 });
        this.boards.push(b);
      } else if (s.landmark && front) {
        const [[ax, ay], [bx, by]] = pairs(front.line), l = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / l, dy = (by - ay) / l, { from, to, z: [z0, z1] } = front.billboard, m = (from + to) / 2, rim = .16;
        const b = new Board(s, to - from - rim * 2, z1 - z0 - rim * 2, this.pickables);
        b.face(ax + dx * m - dy * .19, ay + dy * m + dx * .19, front.ground + (z0 + z1) / 2, to - from - rim * 2, z1 - z0 - rim * 2, -dy, dx);
        this.boards.push(b);
      }
    }
    this.tick();
  }

  private of(b: Board, now: number) { return upcoming(this.events.filter((e) => !!e.kids === b.spec.kids), now); }

  /** Call every frame: it looks at the date a few times a minute and redraws only what has changed. */
  tick(now = Date.now()) {
    if (Math.abs(now - this.looked) < EVERY) return;
    this.looked = now;
    const [today] = newYork(now);
    for (const b of this.boards) {
      const o = this.boards.find((q) => q !== b), n = o ? this.of(o, now).length : 0;
      b.draw(this.of(b, now), today, !o || !n ? '' : o.spec.kids ? 'Kids\' events: the playground in Paulus Hook Park' : 'More at Exchange Place station');
    }
  }
  /** For the tests: other events, or another moment. */
  show(events: LocalEvent[], now = Date.now()) { this.events = events; this.looked = -Infinity; this.tick(now); }

  /** The whole list, for the card a tap opens. */
  html(id: string, esc: (s: string) => string, now = Date.now()) {
    const b = this.boards.find((q) => q.spec.id === id);
    if (!b) return '';
    const [today] = newYork(now), list = this.of(b, now);
    return `<div class="events"><h2>${esc(b.spec.title)}</h2>${list.length ? `<ul>${list.map(({ e, on }) => {
      const later = e.dates.filter((d) => d > on);
      return `<li><b>${esc(e.title)}</b><span>${esc([day(on, today), hours(e), e.place, e.ages, e.cost].filter(Boolean).join(' · '))}</span>${e.note ? `<span>${esc(e.note)}</span>` : ''}${later.length ? `<span>Also ${esc(later.slice(0, 4).map((d) => say(d, { month: 'short', day: 'numeric' })).join(', '))}${later.length > 4 ? ' and later' : ''}</span>` : ''}${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">Details</a>` : ''}<small>From ${esc(e.source)}, added ${esc(say(e.added, { month: 'short', day: 'numeric', year: 'numeric' }))}</small></li>`;
    }).join('')}</ul><p class="fine">Plans change. Check with the organizer before you go.</p>` : '<p>Nothing listed right now.</p>'}<p class="fine">${esc(b.spec.why)}</p></div>`;
  }

  blocked = (x: number, y: number) => this.stands.some((s) => Math.abs((x - s.x) * s.dx + (y - s.y) * s.dy) < s.half && Math.abs((x - s.x) * s.dy - (y - s.y) * s.dx) < .32);
}
