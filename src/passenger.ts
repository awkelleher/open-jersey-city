// Riding the ferries and the Light Rail: the card that offers a ride at a stop,
// and what the passenger can do on board.
//
// Stops and routes are the mapped ones. When boats and trams call, and what they
// look like inside, is ILLUSTRATIVE.
import * as THREE from 'three';
import type { WalkControls } from './walk';

export interface Halt { id: string; name: string; x: number; y: number }
/** One way to go from a stop. `next` is where that vehicle calls after it. */
export interface Service { vehicle: number; next: string; label: string }
export interface Seat { name: string; /** forward, left and up from the middle of the vehicle, in metres */ at: [number, number, number]; /** degrees left of straight ahead */ face: number; pitch?: number }
/** What trams and ferries have in common for a passenger. */
export interface Carrier {
  kind: 'ferry' | 'light_rail';
  title: string;
  /** how near a stop you must be to board */
  reach: number;
  group: THREE.Object3D;
  halts: Halt[];
  seats: Seat[];
  services(halt: string): Service[];
  /** Where a vehicle is calling now, if anywhere, and where it goes next, if it goes on inside the model. */
  call(vehicle: number): { here: Halt | null; next: Halt | null };
  /** Stopped between stops, giving way or waiting for the landing. */
  held?(vehicle: number): boolean;
  /** Run the clock forward, without drawing, until something is true. */
  skip(until: () => boolean): boolean;
  /** Leave soon rather than after the full stop. */
  depart(vehicle: number): void;
  /** Note which vehicle has the passenger, or none. */
  carry(vehicle: number | null): void;
  /** The moving object a seat is fixed to, pointing along its own +x. */
  body(vehicle: number): THREE.Object3D;
}
/** Somewhere to step off, and which way to face. */
type Landing = [x: number, y: number, headingDeg: number];

const ICON = {
  ferry: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 14h18l-2.500 5h-13ZM6 14V9h12v5M9 9V5h6v4M2 22c2 0 2-1.200 4-1.200S8 22 10 22s2-1.200 4-1.200S16 22 18 22s2-1.200 4-1.200"/></svg>',
  light_rail: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="14" height="13" rx="3"/><path d="M5 11h14M9 4l3-3 3 3M8.500 14h.1M15.500 14h.1M8 17l-2 4M16 17l2 4"/></svg>',
};
const button = (act: string, text: string, note = '', key = '') => {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.act = act;
  b.innerHTML = '<span><b></b><small></small></span>';
  b.querySelector('b')!.textContent = text;
  b.querySelector('small')!.textContent = note;
  if (key) b.insertAdjacentHTML('beforeend', `<kbd>${key}</kbd>`);
  return b;
};

export class Passenger {
  aboard: { carrier: Carrier; vehicle: number; seat: number } | null = null;
  /** The stop you are standing at. */
  at: { carrier: Carrier; halt: Halt } | null = null;
  private card = document.getElementById('boarding')!;
  private fade = document.getElementById('ride-fade')!;
  private shown = '';
  private busy = false;
  private eye = new THREE.Vector3();
  private exit: { key: string; spot: Landing | null } = { key: '', spot: null };

  constructor(
    private walker: () => WalkControls,
    private carriers: () => Carrier[],
    private hooks: { enterWalk: () => void; stepOff: (halt: Halt, from: THREE.Object3D, kind: Carrier['kind']) => Landing | null; changed: () => void; toast: (s: string) => void },
  ) {
    this.card.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('button[data-act]');
      if (b) this.act(b);
    });
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || this.card.hidden || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      const b = e.code === 'KeyB' ? this.card.querySelector<HTMLElement>('button:has(kbd)') : e.code === 'KeyV' ? this.card.querySelector<HTMLElement>('[data-act=seat]') : null;
      if (b) this.act(b);
    });
  }
  private get walk() { return this.walker(); }
  private act(b: HTMLElement) {
    if (b.dataset.act === 'board') void this.board(this.at!.carrier, +b.dataset.vehicle!, this.at!.halt.id, b.dataset.next!);
    else if (b.dataset.act === 'off') void this.alight();
    else if (b.dataset.act === 'skip') void this.skip();
    else if (b.dataset.act === 'seat') this.sit((this.aboard!.seat + 1) % this.aboard!.carrier.seats.length);
  }

  /** Do something behind a short fade, so nothing is seen to jump. */
  private async behind(work: () => void) {
    if (this.busy) return;
    this.busy = true;
    this.fade.classList.add('on');
    await new Promise((r) => setTimeout(r, 260));
    try { work(); } finally {
      this.busy = false;
      this.fade.classList.remove('on');
    }
  }

  board(carrier: Carrier, vehicle: number, halt: string, next: string) {
    return this.behind(() => {
      const there = () => { const c = carrier.call(vehicle); return c.here?.id === halt && c.next?.id === next; };
      if (!there() && !carrier.skip(there)) return this.hooks.toast('That one is not running just now.');
      this.hooks.enterWalk();
      this.aboard = { carrier, vehicle, seat: 0 };
      this.at = null;
      carrier.carry(vehicle);
      carrier.depart(vehicle);
      this.sit(0);
      this.hooks.changed();
    });
  }
  private sit(i: number) {
    const a = this.aboard!, seat = a.carrier.seats[i], [u, v, w] = seat.at;
    a.seat = i;
    this.shown = '';
    this.walk.carry(() => {
      const body = a.carrier.body(a.vehicle);
      body.updateWorldMatrix(true, false);
      body.localToWorld(this.eye.set(u, w, -v));
      return { at: this.eye, angle: body.rotation.y };
    }, seat.face, seat.pitch);
  }
  /** On to the next stop. */
  skip() {
    const a = this.aboard;
    if (!a) return Promise.resolve();
    return this.behind(() => {
      const from = a.carrier.call(a.vehicle).here;
      let left = !from;
      a.carrier.skip(() => { const { here } = a.carrier.call(a.vehicle); left ||= !here; return left && !!here; });
      this.walk.follow();
      this.hooks.changed();
    });
  }
  alight() {
    const spot = this.wayOff();
    if (!spot) return Promise.resolve();
    return this.behind(() => { this.walk.start(...spot); this.leave(); });
  }
  /** Where you would stand if you got off now. Looked up once per call at a stop. */
  private wayOff() {
    const a = this.aboard, here = a?.carrier.call(a.vehicle).here;
    if (!a || !here) return null;
    const key = `${a.carrier.kind}${a.vehicle}|${here.id}`;
    if (this.exit.key !== key) this.exit = { key, spot: this.hooks.stepOff(here, a.carrier.body(a.vehicle), a.carrier.kind) };
    return this.exit.spot;
  }
  private leave() {
    this.aboard?.carrier.carry(null);
    this.aboard = null;
    this.shown = '';
    this.hooks.changed();
  }

  /** `on` is false in the map views and while a record is open. (x, y) is the person. */
  update(on: boolean, walking: boolean, x: number, y: number) {
    // Changing mode, or going somewhere on the corner map, also leaves the vehicle.
    if (this.aboard && (!walking || !this.walk.carried)) { this.walk.drop(); this.leave(); }
    this.at = null;
    if (on && !this.aboard) {
      let near = Infinity;
      for (const carrier of this.carriers()) if (carrier.group.visible) for (const halt of carrier.halts) {
        const d = Math.hypot(halt.x - x, halt.y - y);
        if (d < carrier.reach && d < near && carrier.services(halt.id).length) { near = d; this.at = { carrier, halt }; }
      }
    }
    document.body.classList.toggle('aboard', !!this.aboard);
    this.draw(on);
  }
  /** Lower edge of the card, so other things can stay clear of it. */
  get bottom() { return this.card.hidden ? 0 : this.card.getBoundingClientRect().bottom; }

  private draw(on: boolean) {
    const { aboard: a, at } = this;
    this.card.hidden = !on || !(a || at);
    if (this.card.hidden) return;
    let key: string, title: string, note: string, kind: Carrier['kind'], buttons: () => HTMLElement[];
    if (a) {
      const { here, next } = a.carrier.call(a.vehicle), off = this.wayOff(), held = !here && !!a.carrier.held?.(a.vehicle);
      kind = a.carrier.kind;
      title = here ? here.name : `Next stop: ${next?.name ?? ''}`;
      note = here ? (!next ? 'Last stop in this model' : off ? `Next stop: ${next.name}` : 'Scenery only here, so stay aboard') : held ? 'Waiting for another boat to clear' : 'Drag to look around';
      key = `a${here?.id}|${next?.id}|${!!off}|${a.seat}|${held}`;
      buttons = () => [
        ...(off ? [button('off', 'Get off here', '', 'B')] : []),
        ...(next ? [button('skip', 'Skip ahead', `to ${next.name}`)] : []),
        ...(here && !next ? this.back(a.carrier, here) : []),
        button('seat', 'Move', `to the ${a.carrier.seats[(a.seat + 1) % a.carrier.seats.length].name}`, ''),
      ];
    } else {
      const { carrier, halt } = at!, list = carrier.services(halt.id).map((s) => { const c = carrier.call(s.vehicle); return { s, now: c.here?.id === halt.id && c.next?.id === s.next }; });
      kind = carrier.kind;
      title = halt.name;
      note = 'The routes are real, the times are not';
      key = `s${halt.id}${list.map((q) => +q.now)}`;
      const first = Math.max(0, list.findIndex((q) => q.now));
      buttons = () => list.map(({ s, now }, i) => this.ride(s, now ? 'Here now' : 'Skips the wait', i === first));
    }
    if (key === this.shown) return;
    this.shown = key;
    this.card.innerHTML = `<header>${ICON[kind]}<span><strong></strong><small></small></span></header><div></div>`;
    this.card.querySelector('strong')!.textContent = title;
    this.card.querySelector('small')!.textContent = note;
    this.card.lastElementChild!.append(...buttons());
  }
  private ride(s: Service, note: string, first: boolean) {
    const b = button('board', s.label, note, first ? 'B' : '');
    b.dataset.vehicle = String(s.vehicle);
    b.dataset.next = s.next;
    return b;
  }
  /** At the end of the line, the ride back. */
  private back(carrier: Carrier, here: Halt) {
    return carrier.services(here.id).slice(0, 1).map((s) => {
      const b = button('back', 'Ride back', s.label);
      b.onclick = () => void this.board(carrier, s.vehicle, here.id, s.next);
      return b;
    });
  }
}
