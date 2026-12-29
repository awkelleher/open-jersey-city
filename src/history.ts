// The history walk: stops where something happened, a way to walk between them, and the battle monument.
//
// The stories and their sources are in public/data/history.json, baked from config/history_tour.json.
// The dots that show the way are an aid, not part of the place.
import * as THREE from 'three';
import type { HistoryData, HistoryStop } from './data';
import { Footways, pathLength } from './route';

const REACH = 13, NEAR = 32, DOTS = 60, STEP = 3;
const BOOK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.500C9.500 4.800 6.500 4.500 3 5v13.500c3.500-.5 6.500-.2 9 1.500 2.500-1.700 5.500-2 9-1.500V5c-3.500-.5-6.500-.2-9 1.500ZM12 6.500V20"/></svg>';
const ARROW = '<svg class="way" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V5M5.500 11.500 12 5l6.500 6.500"/></svg>';

/** Metres rounded the way a person would say them. */
const say = (m: number) => (m < 95 ? `${Math.max(5, Math.round(m / 5) * 5)} m` : m < 995 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
const node = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const button = (act: string, text: string, note = '', key = '') => {
  const b = node('button');
  b.type = 'button';
  b.dataset.act = act;
  const words = node('span');
  words.append(node('b', '', text));
  if (note) words.append(node('small', '', note));
  b.append(words);
  if (key) b.append(node('kbd', '', key));
  return b;
};

export interface Guide { path: number[]; stops: { x: number; y: number }[]; to: number }
interface View { on: boolean; x: number; y: number; heading: number; /** metres above the ground */ up: number; camera: THREE.PerspectiveCamera; w: number; h: number }

export class HistoryWalk {
  /** The stop you are heading for or reading about; null when no walk is under way. */
  at: number | null = null;
  reading = false;
  readonly group = new THREE.Group();
  private card = document.getElementById('story')!;
  private pin = document.getElementById('story-pin') as HTMLButtonElement;
  private fade = document.getElementById('ride-fade')!;
  private list = document.getElementById('history-list')!;
  private dots: THREE.InstancedMesh;
  private ways: Footways | null = null;
  private path: number[] = [];
  private routed = { x: Infinity, y: Infinity, at: -1 };
  private metres = 0;
  private shown = '';
  private pinned = -1;
  private read = false;
  private v = new THREE.Vector3();
  private m = new THREE.Matrix4();

  constructor(
    private data: HistoryData,
    private ground: (x: number, y: number) => number,
    private hooks: { ways: () => Footways; place: (s: HistoryStop) => void; street: () => boolean; guide: (g: Guide | null) => void; toast: (s: string) => void },
  ) {
    const disc = new THREE.CircleGeometry(0.32, 20).rotateX(-Math.PI / 2);
    this.dots = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ color: '#ffb52e', transparent: true, opacity: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), DOTS);
    this.dots.count = 0;
    this.dots.frustumCulled = false;
    this.dots.renderOrder = 6;
    this.group.add(this.dots);
    this.list.append(...data.stops.map((s, i) => {
      const li = node('li'), b = node('button', '', s.title);
      b.type = 'button';
      b.append(node('small', '', s.years));
      b.addEventListener('click', () => void this.jump(i));
      li.append(b);
      return li;
    }));
    document.getElementById('history-panel')!.hidden = false;
    this.pin.addEventListener('click', () => this.open(this.pinned));
    this.card.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('button[data-act]');
      if (b) this.act(b.dataset.act!);
    });
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'KeyH' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      if (!this.card.hidden) this.card.querySelector<HTMLElement>('button:has(kbd)')?.click();
      else if (!this.pin.hidden) this.pin.click();
    });
  }
  private act(what: string) {
    const i = this.at!;
    if (what === 'walk') this.head(i + 1);
    else if (what === 'back') this.head(i - 1);
    else if (what === 'jump') void this.jump(i);
    else if (what === 'read') this.open(i);
    else if (what === 'close') this.close();
    else if (what === 'end') {
      if (this.reading && i === this.data.stops.length - 1) this.hooks.toast('That was the last stop. Every story stays in the Tour panel.');
      this.end();
    }
  }
  /** Set off for a stop on foot. */
  private head(i: number) {
    this.at = i;
    this.reading = this.read = false;
    this.changed();
  }
  open(i: number) {
    this.at = i;
    this.reading = this.read = true;
    this.changed();
  }
  close() { this.reading = false; this.shown = ''; }
  end() {
    this.at = null;
    this.reading = this.read = false;
    this.changed();
  }
  private changed() {
    this.shown = '';
    this.path = [];
    this.routed.at = -1;
    this.list.querySelectorAll('li').forEach((li, k) => li.classList.toggle('active', k === this.at));
    this.hooks.guide(this.at === null ? null : { path: [], stops: this.data.stops, to: this.at });
  }
  /** Straight to a stop, behind a short fade so nothing is seen to jump. */
  async jump(i: number) {
    this.fade.classList.add('on');
    await new Promise((r) => setTimeout(r, 260));
    try { this.hooks.place(this.data.stops[i]); if (this.hooks.street()) this.open(i); } finally { this.fade.classList.remove('on'); }
  }

  /** `on` is false in the map views, on a ferry or tram, and while a record is open. */
  update(v: View) {
    const { stops } = this.data, { at } = this;
    if (v.on && at !== null && !this.reading) {
      const s = stops[at], far = Math.hypot(s.x - v.x, s.y - v.y);
      if (!this.read && far < REACH && v.up < 20) this.open(at);
      else if (!this.read && (this.routed.at !== at || Math.hypot(v.x - this.routed.x, v.y - this.routed.y) > STEP)) this.route(s, at, v.x, v.y);
    }
    this.group.visible = v.on && at !== null && !this.read;
    this.place(v);
    this.draw(v);
  }
  private route(s: HistoryStop, at: number, x: number, y: number) {
    this.ways ??= this.hooks.ways();
    this.routed = { x, y, at };
    this.path = this.ways.find(x, y, s.x, s.y);
    this.metres = pathLength(this.path);
    // dots on the next stretch, evenly spaced from the goal so they stand still as you walk along them
    let left = this.metres, n = 0, next = Math.floor((left - 2) / STEP) * STEP;
    for (let i = 2; i < this.path.length && n < DOTS; i += 2) {
      const [ax, ay, bx, by] = this.path.slice(i - 2, i + 2), d = Math.hypot(bx - ax, by - ay);
      for (; next > left - d && next > 0 && n < DOTS; next -= STEP) {
        const t = (left - next) / d, px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
        this.dots.setMatrixAt(n++, this.m.makeTranslation(px, this.ground(px, py) + 0.16, -py));
      }
      left -= d;
    }
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
    this.hooks.guide({ path: this.path, stops: this.data.stops, to: at });
  }

  /** The marker over the stop you are heading for or, when no walk is on, over one you happen to be near. */
  private place({ on, x, y, up, camera, w, h }: View) {
    const { stops } = this.data;
    let i = -1;
    if (on && !this.reading) {
      if (this.at !== null) i = this.read ? -1 : this.at;
      else if (up < 20) { let near = NEAR; stops.forEach((s, k) => { const d = Math.hypot(s.x - x, s.y - y); if (d < near) { near = d; i = k; } }); }
    }
    let seen = false;
    if (i >= 0) {
      const s = stops[i], d = Math.hypot(s.x - x, s.y - y), a = (s.heading * Math.PI) / 180, ahead = this.at === null ? 9 : 0;
      const px = s.x + Math.sin(a) * ahead, py = s.y + Math.cos(a) * ahead;
      this.v.set(px, this.ground(s.x, s.y) + 3.2, -py).project(camera);
      if (this.v.z < 1 && Math.abs(this.v.x) < 1.02) {
        const text = this.at === null ? s.title : `Stop ${i + 1}`, note = this.at === null ? s.years : say(this.path.length ? this.metres : d), key = `${text}|${note}`;
        if (this.pin.dataset.key !== key) {
          this.pin.dataset.key = key;
          this.pin.innerHTML = BOOK;
          const words = node('span');
          words.append(node('b', '', text), node('small', '', note));
          this.pin.append(words);
          if (this.at === null) this.pin.append(node('kbd', '', 'H'));
        }
        this.pinned = i;
        this.pin.hidden = false;
        seen = true;
        const half = this.pin.offsetWidth / 2, sx = Math.max(half + 8, Math.min(w - half - 8, (this.v.x * 0.5 + 0.5) * w)), sy = Math.max(170, Math.min(h * 0.6, (-this.v.y * 0.5 + 0.5) * h));
        this.pin.style.transform = `translate(${Math.round(sx - half)}px, ${Math.round(sy - 44)}px)`;
        this.pin.classList.toggle('goal', this.at !== null);
      }
    }
    if (!seen) this.pin.hidden = true;
  }

  private draw({ on, x, y, heading }: View) {
    const { stops } = this.data, { at } = this;
    this.card.hidden = !on || at === null;
    document.body.classList.toggle('story-open', !this.card.hidden && this.reading);
    if (this.card.hidden || at === null) return;
    const s = stops[at], mode = this.reading ? 'story' : this.read ? 'done' : 'way', far = say(this.path.length ? this.metres : Math.hypot(s.x - x, s.y - y)), key = `${mode}${at}`;
    if (key !== this.shown) {
      this.shown = key;
      this.card.className = mode;
      this.card.replaceChildren(...(mode === 'story' ? this.story(s, at) : this.chip(s, at, mode === 'done')));
      this.card.scrollTop = 0;
    }
    if (mode === 'way') {
      const dist = this.card.querySelector('.far')!;
      if (dist.textContent !== far) dist.textContent = far;
      // point along the route a few metres ahead, not through the houses
      let [tx, ty] = [s.x, s.y], left = 12;
      for (let i = 2; i < this.path.length; i += 2) { const d = Math.hypot(this.path[i] - this.path[i - 2], this.path[i + 1] - this.path[i - 1]); [tx, ty] = [this.path[i], this.path[i + 1]]; if ((left -= d) <= 0) break; }
      const turn = (Math.atan2(tx - x, ty - y) * 180) / Math.PI - heading;
      this.card.querySelector<SVGElement>('.way')!.style.transform = `rotate(${Math.round(turn)}deg)`;
    }
  }
  private chip(s: HistoryStop, i: number, done: boolean) {
    const head = node('header'), words = node('span'), acts = node('div', 'acts'), last = i === this.data.stops.length - 1;
    head.innerHTML = done ? BOOK : ARROW;
    words.append(node('strong', '', s.title));
    const note = node('small', '', `Stop ${i + 1} of ${this.data.stops.length}`);
    if (!done) note.append(' · ', node('span', 'far'));
    words.append(note);
    head.append(words);
    acts.append(...(done ? [button('read', 'Read again'), last ? button('end', 'Finish', '', 'H') : button('walk', 'Next stop', '', 'H')] : [button('jump', 'Take me there')]), ...(done && last ? [] : [button('end', 'End walk')]));
    return [head, acts];
  }
  private story(s: HistoryStop, i: number) {
    const { stops } = this.data, body = node('div', 'body'), acts = node('div', 'acts'), next = stops[i + 1];
    const close = node('button', 'close', '×');
    close.type = 'button';
    close.dataset.act = 'close';
    close.setAttribute('aria-label', 'Close this story');
    body.append(node('div', 'insp-kind', `History walk · stop ${i + 1} of ${stops.length}`), node('h2', '', s.title), node('p', 'years', s.years));
    for (const p of s.pictures) {
      const fig = node('figure'), img = node('img'), cap = node('figcaption', '', `${p.caption}. `), link = node('a', '', p.credit);
      img.src = `${import.meta.env.BASE_URL}data/${p.file}`; img.width = p.w; img.height = p.h; img.alt = p.caption; img.decoding = 'async';
      link.href = p.page; link.target = '_blank'; link.rel = 'noopener noreferrer';
      cap.append(link);
      fig.append(img, cap);
      body.append(fig);
    }
    body.append(...s.text.map((t) => node('p', '', t)));
    if (s.unsure) { const p = node('p', 'unsure'); p.append(node('b', '', 'Not certain: '), s.unsure); body.append(p); }
    const more = node('details'), ul = node('ul');
    more.append(node('summary', '', `Sources (${s.sources.length})`), ul);
    for (const q of s.sources) { const li = node('li'), a = node('a', '', q.name); a.href = q.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.append(a); ul.append(li); }
    body.append(more);
    if (i) acts.append(button('back', 'Previous'));
    acts.append(next ? button('walk', 'Walk to the next stop', next.title, 'H') : button('end', 'Finish the walk', '', 'H'));
    return [close, body, acts];
  }

  state() { return { at: this.at, reading: this.reading, metres: Math.round(this.metres), path: this.path, dots: this.dots.count, pin: !this.pin.hidden, card: !this.card.hidden }; }
}

/** The battle monument: place, height and taper from lidar. Its base, seams and rough granite are illustrative. */
export function battleMonument({ x, y, ground, height, widths }: HistoryData['monument']) {
  const at: [number, number][] = [[0.95, widths[0][1] + 0.12], ...widths, [height, widths[widths.length - 1][1] * 0.72]];
  const width = (h: number) => { for (let i = 1; i < at.length; i++) if (h <= at[i][0]) { const [a, b] = [at[i - 1], at[i]]; return a[1] + ((b[1] - a[1]) * (h - a[0])) / (b[0] - a[0]); } return at[at.length - 1][1]; };
  const rough = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5; return (s - Math.floor(s) - 0.5) * 0.09; };
  const rows = 14, side = 3, around = side * 4, points: number[] = [], shades: number[] = [], ring = (r: number) => {
    const h = 0.95 + ((height - 0.95) * r) / rows, w = width(h) / 2;
    return Array.from({ length: around }, (_, k) => {
      const e = Math.floor(k / side), t = ((k % side) / side) * 2 - 1, edge = r === rows ? 0.4 : 1;
      const [u, v] = [[t, -1], [1, t], [-t, 1], [-1, -t]][e];
      return [(u * w + rough(r + 1, k)) * (r === rows ? 0.9 : 1), h + rough(k, r) * edge, (v * w + rough(k + 40, r)) * (r === rows ? 0.9 : 1)];
    });
  };
  const rings = Array.from({ length: rows + 1 }, (_, r) => ring(r)), colour = new THREE.Color();
  const tri = (a: number[], b: number[], c: number[], seed: number) => { points.push(...a, ...b, ...c); colour.set('#a39d94').multiplyScalar(1 + rough(seed, 7) * 2.2); for (let i = 0; i < 3; i++) shades.push(colour.r, colour.g, colour.b); };
  for (let r = 0; r < rows; r++) for (let k = 0; k < around; k++) {
    const n = (k + 1) % around, a = rings[r][k], b = rings[r][n], c = rings[r + 1][n], d = rings[r + 1][k];
    tri(a, d, c, r * 31 + k); tri(a, c, b, r * 31 + k + 0.5);
  }
  const top = [0, height, 0];
  for (let k = 0; k < around; k++) tri(rings[rows][k], top, rings[rows][(k + 1) % around], 500 + k);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  g.computeVertexNormals();
  const group = new THREE.Group(), add = (geo: THREE.BufferGeometry, mat: THREE.Material, h = 0) => { const m = new THREE.Mesh(geo, mat); m.position.y = h; m.castShadow = m.receiveShadow = true; m.userData.story = 0; group.add(m); };
  add(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  const stone = new THREE.MeshStandardMaterial({ color: '#8f8a82', roughness: 0.95 });
  add(new THREE.BoxGeometry(2.6, 0.5, 2.6), stone, 0.1);
  add(new THREE.BoxGeometry(2, 0.7, 2), stone, 0.65);
  group.position.set(x, ground, -y);
  group.rotation.y = 0.15; // in line with the streets
  group.name = 'battle-monument';
  return group;
}
