// Address, street and place matching for the search box.
import type { SearchEntry } from './data';

const SHORT: Record<string, string> = {
  street: 'st', avenue: 'ave', av: 'ave', boulevard: 'blvd', drive: 'dr', place: 'pl', plaza: 'plz', road: 'rd', saint: 'st',
  north: 'n', south: 's', east: 'e', west: 'w', first: '1st', second: '2nd', third: '3rd', centre: 'center',
};
export const norm = (s: string) => s.toLowerCase()
  .normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/[.'’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
  .split(' ').map((w) => SHORT[w] ?? w).join(' ');
/** A pasted address often ends in the city, state and ZIP. Every record here is in Jersey City. */
const trimCity = (s: string) => s.replace(/(\S.*?)[,\s]+jersey\s+city\b(?:[,\s]+(?:nj|new\s+jersey))?(?:[,\s]+\d{5}(?:-\d{4})?)?\s*$/i, '$1')
  .replace(/(\S.*?)[,\s]+(?:nj|new\s+jersey)(?:[,\s]+\d{5}(?:-\d{4})?)?\s*$/i, '$1');

const RANK: Record<string, number> = { neighborhood: 0, landmark: 1, neighbor: 1, transit: 1, waterfront: 1, park: 1, street: 2, building: 3, address: 4, place: 5 };
export interface Match { entries: SearchEntry[]; note?: string }

export class SearchIndex {
  private rows: { e: SearchEntry; names: string[] }[];
  constructor(entries: SearchEntry[]) {
    this.rows = entries.map((e) => ({ e, names: [norm(e[0]), ...(e[6] ? [norm(e[6]), norm(`${e[0]} ${e[6]}`)] : [])] })); // the last form lets words come from both names
  }

  /** Someone to be found besides the places. */
  add(e: SearchEntry) { this.rows.push({ e, names: [norm(e[0]), ...(e[6] ? [norm(e[6])] : [])] }); }

  private match(q: string, limit: number) {
    const words = q.split(' '), scored: [number, SearchEntry][] = [];
    for (const { e, names } of this.rows) {
      let best = Infinity;
      for (const n of names) {
        // every typed word must begin a word of the name; a whole house number must match exactly
        const parts = n.split(' ');
        if (!words.every((w, i) => parts.some((p) => (i < words.length - 1 && /^\d+$/.test(w) ? p === w : p.startsWith(w))))) continue;
        let s = (RANK[e[1]] ?? 6) + n.length / 60;
        if (n === q) s -= 6;
        else if (n.startsWith(q + ' ')) s -= 3;
        else if (n.startsWith(q)) s -= 2.5;
        else if (parts.includes(words[0])) s -= 1;
        best = Math.min(best, s);
      }
      if (best < Infinity) scored.push([best, e]);
    }
    // a building named after its own address is one result, not two
    const seen = new Set<string>();
    return scored.sort((a, b) => a[0] - b[0]).map((x) => x[1]).filter((e) => {
      const key = `${norm(e[0])}|${e[4]}`;
      return !seen.has(key) && seen.add(key);
    }).slice(0, limit);
  }

  find(input: string, limit = 12): Match {
    const full = norm(input), q = norm(trimCity(input));
    if (full.length < 2) return { entries: [] };
    const entries = this.match(q, limit);
    if (entries.length) return { entries };
    if (full !== q) { const whole = this.match(full, limit); if (whole.length) return { entries: whole }; }
    // No record of that number: say so, and offer the street and the closest numbers that are recorded.
    const [, number, street] = q.match(/^(\d+)[a-z]? (.{2,})$/) ?? [];
    if (!number) return { entries };
    const streets = this.match(street, 60).filter((e) => e[1] === 'street');
    if (!streets.length) return { entries };
    const name = norm(streets[0][0]), near = this.rows
      .filter(({ e, names }) => e[1] === 'address' && names[0].endsWith(' ' + name))
      .map(({ e, names }) => ({ e, gap: Math.min(...names[0].slice(0, -name.length).trim().split(' ').map((p) => Math.abs(parseInt(p) - +number)).filter(Number.isFinite)) }))
      .sort((a, b) => a.gap - b.gap).slice(0, 5).map((r) => r.e);
    return { entries: [streets[0], ...near], note: `No record of number ${number} here. The closest that are recorded:` };
  }
}
