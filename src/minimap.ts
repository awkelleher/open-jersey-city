import { isFood, type World } from './data';
import type { Front } from './nearby';
import type { Guide } from './history';

/** Pixels per metre at each zoom step. */
const SCALES = [0.3, 0.55, 0.95, 1.7, 3];
const C = {
  outside: '#dcd8cf', land: '#f4f1ea', building: '#e6e0d5', wall: '#d6cfc1', casing: '#d3ccbf', road: '#ffffff', major: '#fde9a9', majorCasing: '#e3c876',
  path: '#c3b8a5', rail: '#8d7fa8', street: '#4c4a46', station: '#0c7c8c', food: '#d9682a', park: '#3f7a3a', place: '#6b5a8a', ferry: '#4f93b8', you: '#1a6fe0',
};
const LAND: Record<string, string> = { water: '#a5d3e8', park: '#cbe6c0', grass: '#d8ebcd', pier: '#ece6d9', pitch: '#b9dcae', playground: '#d8e6b8' };
const SHORT: Record<string, string> = { Street: 'St', Avenue: 'Ave', Boulevard: 'Blvd', Drive: 'Dr', Place: 'Pl', Road: 'Rd', Plaza: 'Plz' };
const abbreviate = (s: string) => s.replace(/\b(Street|Avenue|Boulevard|Drive|Place|Road|Plaza)$/, (w) => SHORT[w]);
const FORK = 'M-3-5v4m-2-4v2.500a2 2 0 0 0 4 0V-5M-3-1V5M3 5V1m0 0V-5C1.500-4 1-2.500 1-.5 1 .5 2 1 3 1Z';
const TRAM = 'M-3.500-4.500h7v7h-7ZM-3.500-1h7M-2 2.500-3.500 5M2 2.500 3.500 5';

interface Shape { path: Path2D; box: [number, number, number, number]; kind: string; w?: number }
interface Mark { x: number; y: number; name: string; kind: 'food' | 'station' | 'place'; at?: Front }
interface Street { name: string; x: number; y: number; angle: number; len: number }

function shape(rings: number[][], kind: string, close: boolean, w?: number): Shape {
  const path = new Path2D(), box: Shape['box'] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const c of rings) {
    for (let i = 0; i < c.length; i += 2) {
      if (i) path.lineTo(c[i], c[i + 1]); else path.moveTo(c[i], c[i + 1]);
      box[0] = Math.min(box[0], c[i]); box[1] = Math.min(box[1], c[i + 1]); box[2] = Math.max(box[2], c[i]); box[3] = Math.max(box[3], c[i + 1]);
    }
    if (close) path.closePath();
  }
  return { path, box, kind, w };
}

/**
 * The street map in the corner while walking, riding or flying, north up. It is drawn from the same
 * records as the model, so it needs no map service. A picture about twice the size of the view is kept
 * and slid along; it is redrawn only near its edge.
 */
export class MiniMap {
  private el = document.getElementById('mini')!;
  private canvas = this.el.querySelector('canvas')!;
  private ctx = this.canvas.getContext('2d')!;
  private tile = document.createElement('canvas');
  private area!: Shape;
  private land: Shape[] = [];
  private buildings: Shape[] = [];
  private roads: Shape[] = [];
  private rails: Shape[] = [];
  private marks: Mark[] = [];
  private shores: Shape[] = [];
  private routes: Shape[] = [];
  private streets: Street[] = [];
  private drawn: Mark[] = [];
  private built = false;
  private zoom = 2;
  private at = [Infinity, Infinity, 0];
  private pan = [0, 0];
  private centre = [Infinity, Infinity];
  private size = [0, 0, 1];
  private stale = true;
  private next = 0;
  private guide: Guide | null = null;
  big = false;
  redraws = 0;

  constructor(private world: World, private fronts: () => Map<string, Front>, private go: (x: number, y: number, face?: Front) => void) {
    const { canvas, el } = this;
    el.querySelector('#mini-size')!.addEventListener('click', () => this.resize(!this.big));
    el.querySelector('#mini-in')!.addEventListener('click', () => this.step(1));
    el.querySelector('#mini-out')!.addEventListener('click', () => this.step(-1));
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (performance.now() > this.wheelAt) { this.wheelAt = performance.now() + 140; this.step(e.deltaY < 0 ? 1 : -1); } }, { passive: false });
    let from: number[] | null = null, moved = false;
    canvas.addEventListener('pointerdown', (e) => { from = [e.clientX, e.clientY]; moved = false; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (!from) { const m = this.markAt(e); canvas.title = m ? m.name : 'Click to go there'; return; }
      const dx = e.clientX - from[0], dy = e.clientY - from[1];
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true;
      const s = SCALES[this.zoom];
      this.pan[0] -= dx / s; this.pan[1] += dy / s;
      from = [e.clientX, e.clientY];
      this.stale = true;
    });
    canvas.addEventListener('pointercancel', () => { from = null; });
    canvas.addEventListener('pointerup', (e) => {
      const click = from && !moved;
      from = null;
      if (!click) return;
      // On a phone the small map is too small to aim at: the first tap makes it bigger.
      if (!this.big && document.body.classList.contains('touch')) { this.resize(true); return; }
      const m = this.markAt(e), [x, y] = this.where(e);
      if (document.body.classList.contains('touch')) this.resize(false);
      if (m) this.go(m.x, m.y, m.at); else this.go(x, y);
    });
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || !el.offsetWidth || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      this.resize(!this.big);
    });
    window.addEventListener('resize', () => { this.stale = true; });
  }
  private wheelAt = 0;

  private step(by: number) {
    this.zoom = Math.max(0, Math.min(SCALES.length - 1, this.zoom + by));
    this.el.querySelector<HTMLButtonElement>('#mini-in')!.disabled = this.zoom === SCALES.length - 1;
    this.el.querySelector<HTMLButtonElement>('#mini-out')!.disabled = this.zoom === 0;
    this.centre = [Infinity, Infinity];
    this.stale = true;
  }
  resize(big: boolean) {
    this.big = big;
    this.el.classList.toggle('big', big);
    const b = this.el.querySelector('#mini-size')!;
    b.setAttribute('aria-expanded', String(big));
    b.setAttribute('aria-label', big ? 'Smaller map' : 'Bigger map');
    this.pan = [0, 0];
    this.centre = [Infinity, Infinity];
    this.stale = true;
  }

  /** Land and ferry landings beyond the model, once the skyline has loaded, so a ferry passenger still has a map. */
  beyond(shores: number[][], landings: { name: string; x: number; y: number }[]) {
    if (!this.built) this.build();
    this.shores = shores.map((c) => shape([c], 'shore', true));
    this.routes = this.world.transit.ferries.filter((f) => f.run).map((f) => shape([f.run!], 'ferry', false));
    for (const l of landings) this.marks.unshift({ ...l, kind: 'station' });
    this.centre = [Infinity, Infinity];
    this.stale = true;
  }

  /** The history walk: its stops, and the way to the next one. */
  follow(guide: Guide | null) { this.guide = guide; this.stale = true; }

  private where(e: MouseEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect(), s = SCALES[this.zoom];
    return [this.at[0] + this.pan[0] + (e.clientX - r.left - r.width / 2) / s, this.at[1] + this.pan[1] - (e.clientY - r.top - r.height / 2) / s];
  }
  private markAt(e: MouseEvent) {
    const [x, y] = this.where(e), s = SCALES[this.zoom];
    let best: Mark | undefined, near = 12 / s;
    for (const m of this.drawn) { const d = Math.hypot(m.x - x, m.y - y); if (d < near) { near = d; best = m; } }
    return best;
  }

  private build() {
    this.built = true;
    const { world } = this, fronts = this.fronts();
    this.area = shape(world.boundary, 'area', true);
    this.land = world.landcover.filter((f) => LAND[f.kind]).map((f) => shape(f.rings, f.kind, true));
    this.buildings = world.buildings.map((b) => shape(b.rings, 'building', true));
    this.rails = world.transit.rails.filter((r) => !r.tunnel).map((r) => shape([r.c], 'rail', false));
    for (const r of world.roads) {
      if (r.tunnel || r.kind === 'sidewalk' || r.kind === 'crossing') continue;
      const kind = r.kind !== 'road' ? 'path' : /^(primary|secondary|tertiary)/.test(r.hw) ? 'major' : r.hw === 'service' ? 'service' : 'road';
      this.roads.push(shape([r.c], kind, false, r.w));
      if (!r.name || (r.kind !== 'road' && r.kind !== 'pedestrian')) continue;
      // Straight stretches a name can sit on.
      const c = r.c;
      for (let i = 0; i + 3 < c.length;) {
        const a = Math.atan2(c[i + 3] - c[i + 1], c[i + 2] - c[i]);
        let j = i + 2;
        while (j + 3 < c.length && Math.abs(Math.sin(Math.atan2(c[j + 3] - c[j + 1], c[j + 2] - c[j]) - a)) < 0.12) j += 2;
        const dx = c[j] - c[i], dy = c[j + 1] - c[i + 1];
        this.streets.push({ name: abbreviate(r.name), x: c[i] + dx / 2, y: c[i + 1] + dy / 2, angle: Math.atan2(dy, dx), len: Math.hypot(dx, dy) });
        i = j;
      }
    }
    this.streets.sort((a, b) => b.len - a.len);
    for (const s of world.transit.stations) this.marks.push({ x: s.x, y: s.y, name: s.name, kind: 'station' });
    for (const p of world.places.pois) {
      if (isFood(p) && !p.closed) { const at = fronts.get(p.id); this.marks.push({ x: at?.x ?? p.x, y: at?.y ?? p.y, name: p.name, kind: 'food', at }); }
      else if (p.landmark) this.marks.push({ x: p.x, y: p.y, name: p.name, kind: 'place' });
    }
    this.marks.sort((a, b) => Number(b.kind === 'station') - Number(a.kind === 'station') || Number(b.kind === 'food') - Number(a.kind === 'food'));
  }

  private redraw(cx: number, cy: number, w: number, h: number, dpr: number) {
    this.redraws++;
    this.centre = [cx, cy];
    const s = SCALES[this.zoom], W = w * 2, H = h * 2, g = this.tile.getContext('2d')!;
    this.tile.width = W * dpr; this.tile.height = H * dpr;
    const box = [cx - w / s, cy - h / s, cx + w / s, cy + h / s];
    const seen = (q: Shape) => q.box[0] < box[2] + 20 && q.box[2] > box[0] - 20 && q.box[1] < box[3] + 20 && q.box[3] > box[1] - 20;
    const metres = () => g.setTransform(s * dpr, 0, 0, -s * dpr, (W / 2 - cx * s) * dpr, (H / 2 + cy * s) * dpr);
    g.fillStyle = C.outside; g.fillRect(0, 0, W * dpr, H * dpr);
    metres();
    if (this.shores.length) {
      g.fillStyle = LAND.water; g.fillRect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
      g.fillStyle = C.outside; for (const q of this.shores) if (seen(q)) g.fill(q.path);
    }
    g.save();
    g.fillStyle = C.land; g.fill(this.area.path);
    g.clip(this.area.path);
    for (const q of this.land) if (seen(q)) { g.fillStyle = LAND[q.kind]; g.fill(q.path, 'evenodd'); }
    g.fillStyle = C.building; g.strokeStyle = C.wall; g.lineWidth = 0.6 / s;
    for (const q of this.buildings) if (seen(q)) { g.fill(q.path, 'evenodd'); if (s > 0.5) g.stroke(q.path); }
    g.lineCap = g.lineJoin = 'round';
    const roads = this.roads.filter(seen), line = (kinds: string[], colour: string, width: (q: Shape) => number) => {
      g.strokeStyle = colour;
      for (const q of roads) if (kinds.includes(q.kind)) { g.lineWidth = width(q); g.stroke(q.path); }
    };
    if (s > 0.5) { g.setLineDash([3 / s, 2.5 / s]); line(['path'], C.path, () => 1 / s); g.setLineDash([]); }
    const wide = (q: Shape) => Math.max(q.kind === 'service' ? 1.6 / s : 3.5 / s, (q.w ?? 6) * (q.kind === 'service' ? 0.6 : 1));
    line(['service', 'road'], C.casing, (q) => wide(q) + 1.4 / s);
    line(['major'], C.majorCasing, (q) => wide(q) + 1.4 / s);
    line(['service', 'road'], C.road, wide);
    line(['major'], C.major, wide);
    g.strokeStyle = C.rail; g.lineWidth = Math.max(1.2 / s, 0.9);
    for (const q of this.rails) if (seen(q)) g.stroke(q.path);
    g.restore();
    g.strokeStyle = C.ferry; g.lineWidth = 1.4 / s; g.setLineDash([6 / s, 5 / s]);
    for (const q of this.routes) if (seen(q)) g.stroke(q.path);
    g.setLineDash([]);
    g.strokeStyle = '#a9a294'; g.lineWidth = 1 / s; g.setLineDash([5 / s, 4 / s]); g.stroke(this.area.path); g.setLineDash([]);

    // Names and icons, most useful first; anything that would touch one already placed is left out.
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.textBaseline = 'middle';
    const taken: number[][] = [], px = (x: number, y: number) => [W / 2 + (x - cx) * s, H / 2 - (y - cy) * s];
    const free = (dots: number[][]) => dots.every((p) => p[0] > 2 && p[0] < W - 2 && p[1] > 2 && p[1] < H - 2 && taken.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > p[2] + q[2]));
    const write = (text: string, x: number, y: number, colour: string) => { g.lineWidth = 3; g.strokeStyle = '#fffdf8e6'; g.strokeText(text, x, y); g.fillStyle = colour; g.fillText(text, x, y); };
    const sans = getComputedStyle(document.body).fontFamily;
    this.drawn = [];
    const icon = (m: Mark) => {
      const [x, y] = px(m.x, m.y), r = m.kind === 'place' ? 4 : this.big || s > 1 ? 8 : 7;
      if (!free([[x, y, r]])) return;
      taken.push([x, y, r]);
      this.drawn.push(m);
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = C[m.kind]; g.fill(); g.lineWidth = 1.2; g.strokeStyle = '#fff'; g.stroke();
      if (m.kind !== 'place') { g.save(); g.translate(x, y); g.scale(r / 9, r / 9); g.lineWidth = 1.5; g.stroke(new Path2D(m.kind === 'food' ? FORK : TRAM)); g.restore(); }
    };
    const name = (m: Mark, size: number) => {
      const [x, y] = px(m.x, m.y);
      g.font = `600 ${size}px ${sans}`; g.textAlign = 'left';
      const tw = g.measureText(m.name).width;
      for (const x0 of [x + 12, x - 12 - tw]) {
        const dots = []; for (let d = 4; d < tw; d += 8) dots.push([x0 + d, y, 6]);
        if (free(dots)) { taken.push(...dots); write(m.name, x0, y, C[m.kind]); return; }
      }
    };
    const stations = this.marks.filter((m) => m.kind === 'station'), others = this.marks.filter((m) => m.kind !== 'station');
    stations.forEach(icon);
    const road = () => {
      g.font = `600 ${this.big ? 11.5 : 10.5}px ${sans}`; g.textAlign = 'center';
      const used: { name: string; x: number; y: number }[] = [];
      for (const q of this.streets) {
        const [x, y] = px(q.x, q.y);
        if (x < 0 || y < 0 || x > W || y > H || used.some((u) => u.name === q.name && Math.hypot(u.x - x, u.y - y) < 190)) continue;
        const tw = g.measureText(q.name).width;
        if (q.len * s < tw * 0.8) continue;
        let a = -q.angle; if (Math.cos(a) < -0.01) a += Math.PI;
        const dots = []; for (let d = 4 - tw / 2; d < tw / 2; d += 8) dots.push([x + Math.cos(a) * d, y + Math.sin(a) * d, 6]);
        if (!free(dots)) continue;
        taken.push(...dots); used.push({ name: q.name, x, y });
        g.save(); g.translate(x, y); g.rotate(a); write(q.name, 0, 0, C.street); g.restore();
      }
    };
    road();
    if (s > 0.5) others.filter((m) => m.kind === 'food').forEach(icon);
    if (this.big) {
      others.filter((m) => m.kind === 'place').forEach(icon);
      this.drawn.filter((m) => m.kind === 'station').forEach((m) => name(m, 11.5));
      if (s > 0.9) this.drawn.filter((m) => m.kind !== 'station').forEach((m) => name(m, 11));
    }
  }

  /** (x, y) is where you stand and `heading` where you look, in degrees clockwise from north. */
  draw(now: number, x: number, y: number, heading: number) {
    if (now < this.next) return;
    this.next = now + 66;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (!w || !h) return;
    if (!this.built) this.build();
    const step = Math.hypot(x - this.at[0], y - this.at[1]);
    if (step > 0.5 && (this.pan[0] || this.pan[1])) { this.pan = [0, 0]; this.stale = true; }
    const same = w === this.size[0] && h === this.size[1] && dpr === this.size[2];
    if (same && !this.stale && step < 0.05 && Math.abs(heading - this.at[2]) < 0.3) return;
    this.at = [x, y, heading];
    this.stale = false;
    if (!same) { this.size = [w, h, dpr]; this.canvas.width = w * dpr; this.canvas.height = h * dpr; this.centre = [Infinity, Infinity]; }
    const s = SCALES[this.zoom], cx = x + this.pan[0], cy = y + this.pan[1];
    if (Math.abs(cx - this.centre[0]) * s > w * 0.42 || Math.abs(cy - this.centre[1]) * s > h * 0.42) this.redraw(cx, cy, w, h, dpr);
    const g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.tile, -Math.round((w / 2 + (cx - this.centre[0]) * s) * dpr), -Math.round((h / 2 - (cy - this.centre[1]) * s) * dpr));
    g.setTransform(dpr, 0, 0, dpr, (w / 2 - this.pan[0] * s) * dpr, (h / 2 + this.pan[1] * s) * dpr);
    if (this.guide) {
      const px = (qx: number, qy: number) => [(qx - x) * s, (y - qy) * s] as const, { path, stops, to } = this.guide;
      g.beginPath();
      for (let i = 0; i < path.length; i += 2) g.lineTo(...px(path[i], path[i + 1]));
      g.lineCap = g.lineJoin = 'round';
      g.lineWidth = 6; g.strokeStyle = '#fff'; g.stroke();
      g.lineWidth = 3.5; g.strokeStyle = '#c4502f'; g.stroke();
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 11px sans-serif';
      for (const i of [...stops.keys()].filter((k) => k !== to).concat(to)) {
        const [qx, qy] = px(stops[i].x, stops[i].y);
        g.beginPath(); g.arc(qx, qy, i === to ? 10 : 7.5, 0, 7); g.fillStyle = i === to ? '#c4502f' : '#8a5a48'; g.fill(); g.lineWidth = 1.6; g.strokeStyle = '#fff'; g.stroke();
        g.fillStyle = '#fff'; g.fillText(String(i + 1), qx, qy + 0.5);
      }
    }
    const a = (heading - 90) * Math.PI / 180, reach = 34, cone = g.createRadialGradient(0, 0, 4, 0, 0, reach);
    cone.addColorStop(0, '#1a6fe0aa'); cone.addColorStop(1, '#1a6fe000');
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, reach, a - 0.55, a + 0.55); g.closePath(); g.fillStyle = cone; g.fill();
    g.beginPath(); g.arc(0, 0, 6.5, 0, 7); g.fillStyle = C.you; g.fill(); g.lineWidth = 2.4; g.strokeStyle = '#fff'; g.stroke();
  }

  state() { return { big: this.big, scale: SCALES[this.zoom], at: this.at, icons: this.drawn.map((m) => m.name), redraws: this.redraws }; }
}
