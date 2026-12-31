// "Right now": the model at this minute, with the real date, time and weather.
//
// Nothing is asked until a visitor turns it on. Then the latest reading comes straight from the National
// Weather Service (api.weather.gov), at most every ten minutes and only while the page is in view. A reading
// is never made up: when none is fresh, the card says so and the time still follows. How a reading becomes one
// of the model's five kinds of weather is a rule of ours (BASELINE.md).
import type { Sky, Strength, Weather } from './atmosphere';
import type { World } from './data';
import { newYork, upcoming } from './events';
import { formatTime, solarPositionOn } from './sun';

/** A station's latest reading, as far as it is used here. */
export interface Reading { station: string; at: number; words: string; kind: Weather; /** °F */ temp?: number; /** mph */ wind?: number; gust?: number; from?: string; /** the wind's compass bearing */ bearing?: number; strength: Strength; thunder: boolean }
/** Snow on the ground in Central Park, measured once a day. */
export interface Depth { /** inches; 0.5 stands for a trace */ inches: number; trace: boolean; day: string }
export interface Moment { year: number; month: number; day: number; /** 0 = Monday */ dow: number; minutes: number }
const FRESH = 3 * 3600_000, EVERY = 10 * 60_000, RETRY = 2 * 60_000, STEP = 10_000;
const SKY = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

/** The date and time in New York, whatever the visitor's own clock is set to. */
export function moment(ms: number): Moment {
  const [d, t] = newYork(ms), [year, month, day] = d.split('-').map(Number), [h, m] = t.split(':').map(Number);
  return { year, month, day, dow: (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7, minutes: h * 60 + m };
}
/** Sunrise and sunset in minutes after midnight, the middle of the sun 0.833° below the horizon. */
export function sunTimes(lat: number, lon: number, n: Moment) {
  const up = (m: number) => solarPositionOn(lat, lon, n.month, n.day, m, n.year).elevation > -0.833;
  let rise = 0, set = 1439;
  while (rise < 1439 && !up(rise)) rise++;
  while (set > 0 && !up(set)) set--;
  return { rise, set };
}

interface Observation { timestamp?: string; textDescription?: string; temperature?: { value: number | null }; windSpeed?: { value: number | null }; windDirection?: { value: number | null }; visibility?: { value: number | null }; windGust?: { value: number | null }; presentWeather?: { weather?: string | null; intensity?: string | null }[]; cloudLayers?: { amount?: string }[] }
/** One reading, or null when it is old or says nothing about the sky. */
export function read(p: Observation, station: string, now: number): Reading | null {
  const at = Date.parse(p.timestamp ?? '');
  if (!Number.isFinite(at) || now - at > FRESH) return null;
  const falls = (p.presentWeather ?? []).map((w) => w.weather ?? '').join(' '), clouds = (p.cloudLayers ?? []).map((c) => c.amount ?? ''), words = (p.textDescription ?? '').trim();
  if (!words && !falls && !clouds.length) return null;
  const all = `${falls} ${words}`.toLowerCase(), far = p.visibility?.value ?? Infinity;
  const kind: Weather = /snow|ice_pellets|ice pellets|sleet/.test(all) ? 'snow'
    : /rain|drizzle|thunder|shower|precipitation|hail/.test(all) ? 'rain'
      : /fog|mist|haze|smoke/.test(all) && far < 3000 ? 'fog'
        : clouds.some((c) => /BKN|OVC|VV/.test(c)) || (!clouds.length && /mostly cloudy|overcast|^cloudy/i.test(words)) ? 'overcast' : 'clear';
  // the strongest of what is falling; nothing said means moderate
  const wet = /rain|drizzle|snow|sleet|ice_pellets|hail|shower|precipitation/, said = (p.presentWeather ?? []).filter((q) => wet.test(q.weather ?? '')).map((q): Strength => /light/.test(q.intensity ?? '') ? 'light' : q.intensity === 'heavy' ? 'heavy' : /drizzle/.test(q.weather!) ? 'light' : 'steady');
  const strength: Strength = said.length ? (['heavy', 'steady', 'light'] as const).find((q) => said.includes(q))! : /heavy/.test(all) ? 'heavy' : /light|drizzle/.test(all) ? 'light' : 'steady';
  const gust = p.windGust?.value, c = p.temperature?.value, w = p.windSpeed?.value, d = p.windDirection?.value;
  return { station, at, words: words || kind, kind, strength, thunder: /thunder/.test(all), ...(gust == null ? {} : { gust: Math.round(gust / 1.609) }), ...(c == null ? {} : { temp: Math.round(c * 1.8 + 32) }), ...(w == null ? {} : { wind: Math.round(w / 1.609) }),
    ...(d == null || !w ? {} : { bearing: d, from: ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(d / 45) % 8] }) };
}

/** The snow depth in the Weather Service's daily report for Central Park, or null when it is old or has none. */
export function readDepth(p: { issuanceTime?: string; productText?: string }, now: number): Depth | null {
  const at = Date.parse(p.issuanceTime ?? ''), m = /SNOW DEPTH\s+(T|\d+)\b/.exec(p.productText ?? ''), day = /SUMMARY FOR ([A-Z]+ \d+)/.exec(p.productText ?? '');
  if (!Number.isFinite(at) || now - at > 36 * 3600_000 || !m || !day) return null;
  return { inches: m[1] === 'T' ? .5 : +m[1], trace: m[1] === 'T', day: day[1][0] + day[1].slice(1).toLowerCase() };
}
/** How white the ground is: by the measured depth, or by what is falling if that is more. A rule of ours (BASELINE.md). */
export function cover(depth: Depth | null, r: Reading | null) {
  const lying = !depth || !depth.inches ? 0 : depth.trace ? .1 : Math.min(1, .35 + depth.inches * .22);
  return Math.max(lying, r?.kind === 'snow' ? { light: .15, steady: .5, heavy: .85 }[r.strength] : 0);
}

interface Hooks { /** show this moment, or the one before "right now" when null */ time: (m: Moment | null) => void; weather: (w: Weather | null, sky?: Partial<Sky>) => void; changed: () => void; opened: () => void }

export class RightNow {
  on = false;
  reading: Reading | null = null;
  depth: Depth | null = null;
  private depthDue = 0;
  private failed = false;
  private open = false;
  private due = 0;
  private looked = 0;
  private asking = 0;
  private shown = '';
  box = document.createElement('section');
  /** the buttons in a line; "Parking" stands here too */
  row = document.createElement('div');
  private pill = document.createElement('button');
  private card = document.createElement('div');

  constructor(root: HTMLElement, private world: World, private stations: { id: string; name: string }[], private hooks: Hooks) {
    this.box.id = 'now'; this.box.setAttribute('aria-label', 'Right now');
    this.pill.type = 'button'; this.pill.id = 'now-pill';
    this.card.id = 'now-card'; this.card.className = 'now-card'; this.row.id = 'now-row'; this.card.hidden = true;
    // the speed and altitude on a phone stand below these buttons, which can take one row or two
    new ResizeObserver(() => document.body.style.setProperty('--now-row', `${this.row.offsetHeight ? this.row.offsetHeight + 8 : 0}px`)).observe(this.row);
    this.pill.addEventListener('click', () => { if (this.on) { this.open = !this.open; this.draw(); } else this.start(); if (this.open) this.hooks.opened(); this.pill.blur(); });
    this.card.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (b?.id === 'now-stop') this.stop(); else if (b?.id === 'now-close') { this.open = false; this.draw(); } });
    this.row.append(this.pill);
    this.box.append(this.row, this.card);
    root.appendChild(this.box);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { this.looked = 0; this.tick(); } });
    this.draw();
  }

  start(open = true) {
    this.on = true; this.open = open; this.looked = 0;
    this.tick();
    this.hooks.changed();
  }
  /** `keep`: the visitor has set a time or weather of their own, so leave theirs. */
  stop(keep = false) {
    if (!this.on) return;
    this.on = this.open = false; this.asking++; this.reading = null; this.failed = false; this.due = this.depthDue = 0;
    if (!keep) { this.hooks.time(null); this.hooks.weather(null); }
    this.draw();
    this.hooks.changed();
  }

  /** Close the card and stay on. */
  fold() { if (this.open) { this.open = false; this.draw(); } }

  /** Call every frame. */
  tick(now = Date.now()) {
    if (!this.on || document.hidden || Math.abs(now - this.looked) < STEP) return;
    this.looked = now;
    this.hooks.time(moment(now));
    if (this.reading && now - this.reading.at > FRESH) { this.reading = null; this.failed = true; this.hooks.weather(null); }
    if (this.stations.length && now >= this.due) void this.ask(now);
    if (this.stations.length && now >= this.depthDue) void this.askDepth(now);
    this.draw(now);
  }

  private async askDepth(now: number) {
    this.depthDue = now + 6 * EVERY;
    try {
      const r = await fetch('https://api.weather.gov/products/types/CLI/locations/NYC/latest', { credentials: 'omit', referrerPolicy: 'no-referrer', headers: { Accept: 'application/ld+json' }, signal: AbortSignal.timeout(9000) });
      this.depth = r.ok ? readDepth(await r.json(), Date.now()) : null;
    } catch { this.depth = null; }
    if (!this.on) return;
    this.tell(); this.draw();
  }
  /** Pass on the weather with its strength, wind and lying snow. */
  private tell() {
    const r = this.reading;
    if (r) this.hooks.weather(r.kind, { strength: r.strength, wind: (r.wind ?? 0) * .447, from: r.bearing ?? 270, thunder: r.thunder, lying: cover(this.depth, r) });
  }

  private async ask(now: number) {
    this.due = now + EVERY;
    const turn = ++this.asking;
    let got: Reading | null = null;
    for (const s of this.stations) {
      try {
        const r = await fetch(`https://api.weather.gov/stations/${s.id}/observations/latest`, { credentials: 'omit', referrerPolicy: 'no-referrer', headers: { Accept: 'application/geo+json' }, signal: AbortSignal.timeout(9000) });
        if (r.ok) got = read((await r.json() as { properties: Observation }).properties, s.name, Date.now());
      } catch { /* the next station may answer */ }
      if (turn !== this.asking) return; // turned off meanwhile
      if (got) break;
    }
    if (got) { this.reading = got; this.failed = false; this.tell(); } else { this.failed = !this.reading; this.due = Date.now() + RETRY; }
    this.draw();
  }

  /** What the card says, a line at a time. */
  lines(now = Date.now()): string[] {
    const m = moment(now), { lat, lon } = this.world.meta.origin, { rise, set } = sunTimes(lat, lon, m), r = this.reading, out: string[] = [];
    out.push(r ? `${r.temp === undefined ? '' : `${r.temp}°F, `}${r.temp === undefined ? r.words : r.words.toLowerCase()}${r.wind === undefined ? '' : r.wind < 1 ? ', calm' : `, wind ${r.wind} mph${r.from ? ` from the ${r.from}` : ''}${r.gust && r.gust > r.wind ? `, gusts to ${r.gust}` : ''}`}` : this.failed ? 'No weather reading right now' : this.stations.length ? 'Getting the weather' : '');
    out.push(`Sunrise ${formatTime(rise)}, sunset ${formatTime(set)}`);
    return out.filter(Boolean);
  }
  /** The snow on the ground, in words, or nothing when there is none. */
  snowLine() { const d = this.depth; return !d?.inches ? '' : `${d.trace ? 'A trace' : `${d.inches} in`} of snow on the ground in Central Park, ${d.day}`; }

  private draw(now = Date.now()) {
    const time = formatTime(moment(now).minutes), r = this.reading, say = this.on ? `Right now · ${time}${r?.temp === undefined ? '' : ` · ${r.temp}°`}` : 'Right now', esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    let card = '';
    if (this.on && this.open) {
      const [today] = newYork(now), list = upcoming(this.world.events?.events ?? [], now), next = list.filter((q) => q.on === today), clock = (t?: string) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return formatTime(h * 60 + m); };
      const [sky, sun] = this.lines(now).length > 1 ? this.lines(now) : ['', this.lines(now)[0]];
      card = `<button type="button" id="now-close" aria-label="Close">×</button><h2>${esc(new Date(now).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric' }))}</h2>
        ${sky ? `<p><b>${esc(sky)}</b></p>` : ''}${this.snowLine() ? `<p>${esc(this.snowLine())}</p>` : ''}<p>${esc(sun)}</p>
        <h3>On today</h3>${next.length ? `<ul>${next.slice(0, 4).map(({ e }) => `<li>${esc(e.title)}<small>${esc([clock(e.start), e.place, e.kids ? 'for kids' : ''].filter(Boolean).join(' · '))}</small></li>`).join('')}</ul>` : `<p>Nothing listed for the rest of today.${list[0] ? ` Next: ${esc(list[0].e.title)}, ${esc(new Date(`${list[0].on}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long' }))}.` : ''}</p>`}
        <p class="fine">${r ? `Weather measured at ${esc(r.station)} at ${formatTime(moment(r.at).minutes)}, National Weather Service. ` : ''}People, cars, boats and trams are still made up.</p>
        <button type="button" id="now-stop">Turn off</button>`;
    }
    const key = `${say}|${this.on}|${card}`;
    if (key === this.shown) return;
    this.shown = key;
    this.pill.innerHTML = `${SKY}<span>${esc(say)}</span>`;
    this.pill.setAttribute('aria-expanded', String(this.on && this.open));
    this.pill.title = this.on ? 'What is on, and the weather' : 'See the neighborhood at this minute, with the real weather';
    this.box.classList.toggle('on', this.on);
    this.card.hidden = !card;
    this.card.innerHTML = card;
  }
}
