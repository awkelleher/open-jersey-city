// The next PATH trains at Exchange Place, from the Port Authority's public feed.
//
// However many people ask, the feed is read at most once in HOLD. When it fails, the last
// good answer is kept: every train carries the time it was reported, so the sign knows its age.
// No key is needed, nothing about the person asking is read or kept.

export const FEED = 'https://www.panynj.gov/bin/portauthority/ridepath.json';
export const HOLD = 30_000; // ms between two readings of the feed
const SIDES = { ToNY: 'NY', ToNJ: 'NJ' };

/** The feed counts seconds from its own `lastUpdated`, so the two together give the time a train comes. */
export function read(feed) {
  const here = feed?.results?.find((r) => r.consideredStation === 'EXP');
  if (!Array.isArray(here?.destinations)) throw new Error('Exchange Place is not in the feed');
  const trains = [];
  for (const d of here.destinations) for (const m of d.messages ?? []) {
    const seen = Date.parse(m.lastUpdated), wait = Number(m.secondsToArrival), to = String(m.headSign ?? '').replace(/[^\p{L}\p{N} .,'/&-]/gu, '').trim().slice(0, 32);
    const colours = String(m.lineColor ?? '').split(',').filter((c) => /^[0-9a-f]{6}$/i.test(c)).slice(0, 2);
    if (!SIDES[d.label] || !to || !Number.isFinite(seen) || !Number.isFinite(wait) || wait < 0 || wait > 7200) continue;
    trains.push({ side: SIDES[d.label], to, colours, at: seen + wait * 1000, seen });
  }
  return trains.sort((a, b) => a.at - b.at).slice(0, 12);
}

export class Board {
  trains = []; ok = false; next = 0; busy = null;
  constructor(get = (...q) => fetch(...q), clock = () => Date.now()) { this.get = get; this.clock = clock; }

  async answer() {
    // everyone who asks while the feed is being read waits for that one reading
    if (this.clock() >= this.next) await (this.busy ??= this.refresh().finally(() => { this.busy = null; }));
    return { ok: this.ok, trains: this.trains, next: this.next };
  }

  async refresh() {
    try {
      const r = await this.get(FEED, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
      if (!r.ok) throw new Error(`the feed answered ${r.status}`);
      this.trains = read(await r.json());
      this.ok = true;
    } catch { this.ok = false; }
    this.next = this.clock() + HOLD; // after a failure too, so a broken feed is not asked again and again
  }
}
