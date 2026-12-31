// "Parking": what is known about parking along each curb.
//
// Red: state law bars parking there, by a distance measured on the map. Blue: the city's list puts the street in a
// permit zone. Gray: nothing is known. No curb is ever called legal, because meters, loading zones, street cleaning,
// stop signs and most driveways are on no list we have. The sign on the street decides. Rules: BASELINE.md.
import * as THREE from 'three';
import type { CurbData, ParkingZone, World } from './data';
import { nextFrame } from './data';
import type { RoadNet, Seg } from './roadnet';
import { moment, type Moment } from './now';
import { formatTime } from './sun';

export const LAW = { name: 'N.J.S.A. 39:4-138', url: 'https://law.justia.com/codes/new-jersey/title-39/section-39-4-138/', hydrant: 10 * .3048, corner: 25 * .3048 };
const STREETS = new Set(['residential', 'unclassified', 'living_street', 'tertiary', 'secondary', 'primary']);
const TINT = { no: '#e0362c', zone: '#2f7fe0', unknown: '#8e9297' };
const WHY: Record<string, [string, string]> = {
  hydrant: ['Within 10 feet of a fire hydrant', 'State law'],
  crosswalk: ['Within 25 feet of a crosswalk', 'State law. It is 10 feet where the curb is built out at the crosswalk, and a town can set its own distance.'],
  corner: ['Within 25 feet of a corner', 'State law. A town can set its own distance.'],
  driveway: ['In front of a driveway', 'State law'],
  tagged: ['Mapped as no parking', 'OpenStreetMap'],
  bus: ['A bus stop is here', 'How far its no-parking stretch reaches is not known.'],
  rail: ['Light Rail tracks run along this curb', 'No rule for it has been found.'],
  bike: ['A bike lane runs along this curb', 'No rule for it has been found.'],
  none: ['No rule found for this curb', 'It is not on the city\'s list of permit zones.'],
};
export interface Curb { id: string; name: string; kind: keyof typeof TINT; why: string; zones: ParkingZone[]; metres: number; hydrant?: string; /** along the curb, then its line a step toward the street */ c: number[]; inner: number[] }

const bare = (s: string) => s.toLowerCase().replace(/christopher |\b(street|boulevard|avenue|drive|place)\b/g, ' ').replace(/\s+/g, ' ').trim();
/** From the middle of a street to its curb on one side (1 is left): the near edge of the sidewalk, or of the asphalt. */
export function curbAt(net: RoadNet, s: Seg, x: number, y: number, side: number) {
  const w = net.nearest(x, y, s.halfW + 6, (q) => net.roads[q.ri].kind === 'sidewalk' && Math.abs(q.hx * s.hx + q.hy * s.hy) > .9,
    (q) => { const t = Math.max(0, Math.min(q.len, (x - q.ax) * q.hx + (y - q.ay) * q.hy)); return (s.hx * (q.ay + q.hy * t - y) - s.hy * (q.ax + q.hx * t - x)) * side > 0; });
  return w ? Math.max(s.halfW, w.dist - w.seg.halfW) : s.halfW;
}
/** Distance from a point to a flat line of points. */
function off(x: number, y: number, l: number[]) {
  let best = Infinity;
  for (let i = 0; i + 3 < l.length; i += 2) {
    const dx = l[i + 2] - l[i], dy = l[i + 3] - l[i + 1], t = Math.max(0, Math.min(1, ((x - l[i]) * dx + (y - l[i + 1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(l[i] + dx * t - x, l[i + 1] + dy * t - y));
  }
  return best;
}

/** Every named street's two curbs, a metre at a time, joined into stretches with one answer each. */
export async function curbPlan(world: World, net: RoadNet, data: CurbData): Promise<Curb[]> {
  const roads = net.roads, out: Curb[] = [], ways = new Map<number, Seg[]>();
  for (const s of net.segs) { const r = roads[s.ri]; if (r.kind === 'road' && r.name && STREETS.has(r.hw) && !r.bridge && !r.tunnel) ways.set(s.ri, [...(ways.get(s.ri) ?? []), s]); }
  const rails = world.transit.rails.filter((r) => r.kind === 'light_rail' && !r.tunnel).map((r) => r.c), hydrants = world.objects.filter((o) => o.kind === 'hydrant');
  let start = performance.now();
  for (const [ri, segs] of ways) {
    const r = roads[ri], name = bare(r.name!), mine = data.zones.filter((z) => z.street === name);
    for (const side of [1, -1]) {
      const at: { s: Seg; x: number; y: number; reach: number }[] = [];
      for (const s of segs) for (let d = Math.ceil(s.s0) - s.s0; d < s.len; d++) { const x = s.ax + s.hx * d, y = s.ay + s.hy * d; at.push({ s, x, y, reach: curbAt(net, s, x, y, side) }); }
      // one mapped sidewalk ends and the next begins: a steady line, not a saw
      const reach = at.map((_, i) => at.slice(Math.max(0, i - 6), i + 7).map((q) => q.reach).sort((a, b) => a - b)), tag = side > 0 ? r.parkL : r.parkR, bike = side > 0 ? r.bikeL : r.bikeR;
      let run: Curb | null = null, key = '';
      const close = () => { if (run && run.c.length > 2) { run.id = `curb-${r.id.replace(/^osm-way-/, '')}${side > 0 ? 'l' : 'r'}${out.length}`; run.metres = run.c.length / 2 - 1; out.push(run); } run = null; key = ''; };
      for (const [i, { s, x, y }] of at.entries()) {
        if (performance.now() - start > 12) { await nextFrame(); start = performance.now(); }
        const v = reach[i][reach[i].length >> 1], nx = -s.hy * side, ny = s.hx * side, cx = x + nx * v, cy = y + ny * v, lx = cx - nx, ly = cy - ny;
        const same = (q: Seg) => roads[q.ri].name === r.name && Math.abs(q.hx * s.hx + q.hy * s.hy) > .8, street = (q: Seg) => q.drive && q.ri !== ri && !same(q) && !roads[q.ri].bridge && !roads[q.ri].tunnel;
        // the middle of a street mapped as two halves is no curb
        const middle = r.oneway && !!net.nearest(x, y, 26, (q) => q.ri !== ri && q.drive && !!roads[q.ri].oneway && same(q), (q) => ((q.ax + q.bx) / 2 - x) * nx + ((q.ay + q.by) / 2 - y) * ny > 2 && q.hx * s.hx + q.hy * s.hy < 0);
        const inside = !!net.nearest(lx, ly, 14, (q) => street(q) && roads[q.ri].hw !== 'service', (q, _, d) => d < q.halfW);
        if (middle || inside) { close(); continue; }
        /** Streets that leave from this side, not those that end at the other. */
        const leaves = (q: Seg, px: number, py: number) => { const t = Math.max(0, Math.min(q.len, (px - q.ax) * q.hx + (py - q.ay) * q.hy)); return (q.ax + q.hx * t - x) * nx + (q.ay + q.hy * t - y) * ny > v * .8; }, bx = cx + nx * 2, by = cy + ny * 2;
        const hydrant = hydrants.find((h) => Math.abs((h.x - cx) * s.hx + (h.y - cy) * s.hy) < LAW.hydrant && Math.abs((h.x - cx) * nx + (h.y - cy) * ny) < 6);
        let kind: Curb['kind'] = 'no', why = 'none', zones: ParkingZone[] = [];
        if (hydrant) why = 'hydrant';
        else if (net.nearest(lx, ly, 14, (q) => roads[q.ri].kind === 'crossing', (q, _, d) => d < q.halfW + LAW.corner)) why = 'crosswalk';
        else if (net.nearest(bx, by, 24, (q) => street(q) && roads[q.ri].hw !== 'service' && Math.abs(q.hx * s.hx + q.hy * s.hy) < .8, (q, _, d) => d < q.halfW + LAW.corner && leaves(q, bx, by))) why = 'corner';
        else if (net.nearest(bx, by, 9, (q) => street(q) && roads[q.ri].hw === 'service' && Math.abs(q.hx * s.hx + q.hy * s.hy) < .8, (q, _, d) => d < q.halfW && leaves(q, bx, by))) why = 'driveway';
        else if (tag === 'no') why = 'tagged';
        else {
          kind = 'unknown';
          zones = mine.filter((z) => (!z.side || (z.side === 'north') === ny > 0) && z.lines.some((l) => off(x, y, l) < 16));
          if (world.transit.busStops.some((b) => Math.hypot(b.x - cx, b.y - cy) < 15)) why = 'bus';
          else if (rails.some((l) => off(lx, ly, l) < 2)) why = 'rail';
          else if (bike && bike !== 'shared') why = 'bike';
          else if (zones.length) kind = 'zone';
        }
        const k = [kind, why, hydrant?.id, ...zones.map((z) => z.id)].join();
        if (k !== key) {
          const last = run as Curb | null, join = last && [last.c.slice(-2), last.inner.slice(-2)];
          close(); key = k;
          run = { id: '', name: r.name!, kind, why, zones, metres: 0, hydrant: hydrant?.id, c: join ? [...join[0]] : [], inner: join ? [...join[1]] : [] };
        }
        run!.c.push(cx, cy); run!.inner.push(lx, ly);
      }
      close();
    }
  }
  return out;
}

/** The federal holidays, which are the ones most likely to be the city's "public holidays". */
export function holiday({ month, day, dow }: Moment) {
  const nth = Math.ceil(day / 7);
  if (['1-1', '6-19', '7-4', '11-11', '12-25'].includes(`${month}-${day}`)) return true;
  return dow === 0 && ((month === 1 || month === 2) && nth === 3 || month === 5 && day > 24 || month === 9 && nth === 1 || month === 10 && nth === 2) || dow === 3 && month === 11 && nth === 4;
}
export const applies = (z: ParkingZone, m: Moment) => m.dow < 5 && m.minutes >= z.from && m.minutes < z.to;
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const span = (z: ParkingZone) => `${formatTime(z.from).replace(':00', '')} to ${formatTime(z.to).replace(':00', '')}`;
const either = (l: (string | number)[]) => [...new Set(l)].sort().join(' or ');

/** The parts of a curb's card. */
export function curbFacts(c: Curb, now = moment(Date.now())) {
  const [why, note] = WHY[c.why], z = c.zones, limits = either(z.map((q) => q.limit)), zone = either(z.flatMap((q) => q.zones));
  const title = c.kind === 'no' ? 'No parking' : c.kind === 'zone' ? `Permit zone ${zone}` : 'Not known';
  const rule = z.length ? `${limits} hours without a zone ${zone} permit, ${either(z.map(span))}, Monday to Friday, except public holidays` : undefined;
  const when = `${DAYS[now.dow]}, ${formatTime(now.minutes)}`, on = z.filter((q) => applies(q, now)).length;
  const today = c.kind !== 'zone' ? undefined : on && holiday(now) ? `${when}: today is a federal holiday, so the limit may not apply` : on === z.length ? `${when}: the limit applies` : on ? `${when}: the city's records disagree on whether the limit applies` : `${when}: this limit does not apply`;
  return { title, why: c.kind === 'zone' ? undefined : why, note: c.kind === 'zone' ? undefined : note, rule, today, texts: [...new Set(z.map((q) => q.text))], unsure: new Set(z.map((q) => `${q.limit} ${q.from} ${q.to}`)).size > 1 };
}

const P = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.500" y="3.500" width="17" height="17" rx="4"/><path d="M9.500 17V7.500h3.300a3 3 0 0 1 0 6H9.500"/></svg>';

/** The button, its key, and the coloured curbs. */
export class Curbs {
  on = false;
  mesh: THREE.Mesh | null = null;
  list: Curb[] = [];
  private wide = { value: 0 };
  private making: Promise<void> | undefined;
  private pill = document.createElement('button');
  private card = document.createElement('div');

  constructor(row: HTMLElement, box: HTMLElement, hydrants: number, private scene: THREE.Scene, private plan: () => Promise<{ list: Curb[]; surface: (x: number, y: number) => number }>, private hooks: { opened: () => void; changed: () => void }) {
    this.pill.type = 'button'; this.pill.id = 'curbs-pill'; this.pill.innerHTML = `${P}<span>Parking</span>`; this.pill.title = 'What is known about parking along each curb'; this.pill.setAttribute('aria-label', 'Parking');
    this.card.id = 'curbs-card'; this.card.className = 'now-card'; this.card.hidden = true;
    this.card.innerHTML = `<button type="button" class="x" aria-label="Close">×</button><h2>Parking</h2>
      <ul class="key"><li><i style="background:${TINT.no}"></i><span><b>No parking</b> by state law: near a corner, crosswalk, hydrant or driveway</span></li><li><i style="background:${TINT.zone}"></i><span><b>Permit zone</b>: a time limit without a permit</span></li><li><i style="background:${TINT.unknown}"></i><span><b>Not known</b></span></li></ul>
      <p>Tap a curb for its rule. <b>The sign on the street decides.</b></p>
      <p class="fine">City zones as of March 2020. Street cleaning, meters, loading zones and stop signs are not shown. Only ${hydrants} hydrants are mapped so far.</p><button type="button" class="off">Turn off</button>`;
    this.pill.addEventListener('click', () => { if (this.on) this.show(!!this.card.hidden); else this.start(); this.pill.blur(); });
    this.card.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (b?.className === 'x') this.show(false); else if (b?.className === 'off') this.stop(); });
    row.append(this.pill); box.append(this.card);
  }

  show(open: boolean) { this.card.hidden = !open; this.pill.setAttribute('aria-expanded', String(open)); if (open) this.hooks.opened(); }
  start(open = true) { this.on = true; this.pill.classList.add('on'); this.show(open); this.hooks.changed(); return this.making ??= this.make(); }
  stop() { this.on = false; this.pill.classList.remove('on'); this.show(false); this.hooks.changed(); }
  /** Curbs are thin from the air, so they are drawn wider the farther you are. */
  update(dist: number) { this.wide.value = THREE.MathUtils.clamp((dist - 160) / 330, 0, 5); }

  private async make() {
    const { list, surface } = await this.plan(), pos: number[] = [], col: number[] = [], into: number[] = [], owner: number[] = [], tint = new THREE.Color();
    this.list = list;
    list.forEach((c, k) => {
      tint.set(TINT[c.kind]);
      const n = c.c.length / 2, at = (i: number, inner: boolean) => {
        const x = c.c[i * 2], y = c.c[i * 2 + 1], dx = c.inner[i * 2] - x, dy = c.inner[i * 2 + 1] - y, w = inner ? .75 : -.12, px = x + dx * w, py = y + dy * w;
        pos.push(px, Math.max(surface(px, py), surface(x + dx, y + dy)) + .035, -py); into.push(inner ? dx : 0, inner ? -dy : 0); col.push(tint.r, tint.g, tint.b);
      };
      for (let i = 0; i + 1 < n; i++) { at(i, false); at(i, true); at(i + 1, true); at(i, false); at(i + 1, true); at(i + 1, false); owner.push(k, k); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aInto', new THREE.Float32BufferAttribute(into, 2));
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: .82, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -60 });
    m.onBeforeCompile = (sh) => { sh.uniforms.uWide = this.wide; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aInto; uniform float uWide;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.xz += aInto * uWide; transformed.y += uWide * .1;'); };
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'curbs'; this.mesh.renderOrder = 3; this.mesh.userData.curbOwner = owner;
    this.scene.add(this.mesh);
    this.hooks.changed();
  }
}
