// Traffic volumes for the simulated vehicles.
//
// Base volume: MassDOT Road Inventory 2024 (Traffic Inventory year-end layer),
// AADT per segment, matched to OSM road ways by geometry, heading and name.
// Only 5 Brookline segments are "Actual" counts; the rest are grown,
// pulled back or modeled by MassDOT. Unmatched OSM roads get a road-class
// default, labelled estimated.
//
// Time profiles (hour of day, day of week, month) are ESTIMATED: MassDOT's
// count portal and seasonal factor PDFs were not reachable (HTTP 403) from our
// network on 2026-12-26, and FHWA TMAS downloads returned errors earlier. The
// shapes below are a typical urban pattern, normalised so that the average day
// of the year equals AADT. If MassDOT seasonal factors become available, note
// that they convert a short count TO AADT, so monthly volume = AADT / factor.

export const DERIV = {
  1: 'Actual count',
  3: 'Grown',
  6: 'Pulled back from HPMS network estimation',
  14: 'Grown from prior-year HPMS network',
  25: 'Modeled count',
};

// Typical urban weekday hourly shares (bimodal), weekend (midday peak). Each sums to 1.
const WEEKDAY = [0.8, 0.5, 0.4, 0.4, 0.7, 1.8, 4.4, 7.0, 7.3, 5.6, 5.0, 5.3, 5.6, 5.6, 5.9, 6.7, 7.6, 7.8, 6.3, 4.6, 3.6, 3.0, 2.3, 1.5];
const WEEKEND = [1.6, 1.1, 0.8, 0.6, 0.6, 0.9, 1.6, 2.6, 3.9, 5.3, 6.4, 7.1, 7.4, 7.4, 7.3, 7.2, 7.0, 6.7, 6.0, 5.0, 4.2, 3.6, 2.9, 2.2];
const norm = (a) => { const s = a.reduce((x, y) => x + y, 0); return a.map((v) => Math.round((v / s) * 10000) / 10000); };
// day-of-week (Mon..Sun) and month (Jan..Dec) multipliers, normalised to mean 1
const DOW = [1.0, 1.03, 1.04, 1.05, 1.08, 0.92, 0.8];
const MONTH = [0.9, 0.93, 0.98, 1.01, 1.04, 1.05, 1.01, 1.0, 1.03, 1.03, 0.99, 0.95];
const mean1 = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return a.map((v) => Math.round((v / m) * 1000) / 1000); };

export const PROFILES = {
  weekdayHourShare: norm(WEEKDAY),
  weekendHourShare: norm(WEEKEND),
  dayOfWeek: mean1(DOW),
  month: mean1(MONTH),
  provenance: 'estimated',
  basis: 'Typical urban traffic pattern (weekday AM/PM peaks, weekend midday peak, lower winter volumes), normalised so the yearly average day equals AADT. Not a Brookline or MassDOT measurement.',
};

// Two-way AADT defaults by OSM highway class where no MassDOT segment matches.
export const CLASS_DEFAULT = { motorway: 100000, trunk: 30000, trunk_link: 8000, primary: 16000, primary_link: 5000, secondary: 9000, secondary_link: 3000, tertiary: 5000, tertiary_link: 2000, residential: 1100, unclassified: 1500, living_street: 300, service: 250 };

const DRIVABLE = new Set(Object.keys(CLASS_DEFAULT));

function segsOf(flat) {
  const out = [];
  for (let i = 0; i + 3 < flat.length; i += 2) out.push([flat[i], flat[i + 1], flat[i + 2], flat[i + 3]]);
  return out;
}
const normName = (s) => (s || '').toUpperCase().replace(/\bSTREET\b/g, 'ST').replace(/\bAVENUE\b/g, 'AVE').replace(/\bROAD\b/g, 'RD').replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Match MassDOT segments to OSM road ways.
 * @param roads baked roads (with .c flat coords, .hw, .name, .oneway)
 * @param massdot features: [{ props, coords: [[x,y],...] }] in local metres
 */
export function matchTraffic(roads, massdot) {
  // grid of MassDOT segment pieces
  const G = 40;
  const grid = new Map();
  massdot.forEach((m, mi) => {
    for (let i = 0; i < m.coords.length - 1; i++) {
      const [ax, ay] = m.coords[i], [bx, by] = m.coords[i + 1];
      const minx = Math.min(ax, bx), maxx = Math.max(ax, bx), miny = Math.min(ay, by), maxy = Math.max(ay, by);
      for (let gx = Math.floor(minx / G); gx <= Math.floor(maxx / G); gx++)
        for (let gy = Math.floor(miny / G); gy <= Math.floor(maxy / G); gy++) {
          const k = gx * 100003 + gy;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push([mi, ax, ay, bx, by]);
        }
    }
  });
  const out = {};
  const stats = { matched: 0, defaulted: 0, byDeriv: {} };
  // divided carriageways: oneway ways with a same-name oneway way running the other way nearby
  const onewayByName = new Map();
  roads.forEach((r, i) => { if (r.kind === 'road' && r.oneway && r.name) { const n = normName(r.name); if (!onewayByName.has(n)) onewayByName.set(n, []); onewayByName.get(n).push(i); } });
  const mid = (r) => { const s = segsOf(r.c); const t = s[Math.floor(s.length / 2)]; return [(t[0] + t[2]) / 2, (t[1] + t[3]) / 2, Math.atan2(t[3] - t[1], t[2] - t[0])]; };
  const dirShareOf = (r, ri) => {
    if (!r.oneway) return 0.5;
    const rn = normName(r.name);
    const [mx, my, mh] = mid(r);
    for (const j of onewayByName.get(rn) || []) {
      if (j === ri) continue;
      const [ox, oy, oh] = mid(roads[j]);
      if (Math.hypot(ox - mx, oy - my) < 60 && Math.cos(oh - mh) < -0.7) return 0.5;
    }
    return 1;
  };
  stats.dividedCarriageways = 0;
  roads.forEach((r, ri) => {
    if (r.kind !== 'road' || !DRIVABLE.has(r.hw) || r.tunnel && r.hw === 'motorway') return;
    const votes = new Map();
    const rn = normName(r.name);
    const dirShare = dirShareOf(r, ri);
    // MassDOT draws a divided boulevard as ONE centreline with two-way AADT. On Beacon Street it follows
    // one carriageway, so the opposite carriageway (across the Green Line reservation) is 25-40 m away:
    // allow a wider search for a same-name MassDOT segment on a divided carriageway only (dirShare 0.5
    // then splits the two-way AADT). Everything else must be within 14 m (18 m with a name match).
    const divided = r.oneway && dirShare === 0.5;
    if (divided) stats.dividedCarriageways++;
    const maxD = 14, maxNamed = divided ? 42 : 18;
    const reach = Math.max(maxD, maxNamed);
    for (const [ax, ay, bx, by] of segsOf(r.c)) {
      const len = Math.hypot(bx - ax, by - ay);
      const n = Math.max(1, Math.round(len / 12));
      const hx = (bx - ax) / (len || 1), hy = (by - ay) / (len || 1);
      for (let k = 0; k < n; k++) {
        const px = ax + ((bx - ax) * (k + 0.5)) / n, py = ay + ((by - ay) * (k + 0.5)) / n;
        let best = null, bestScore = Infinity;
        const seen = new Set();
        // search every grid cell the reach touches, not only the sample's own cell
        for (let gx = Math.floor((px - reach) / G); gx <= Math.floor((px + reach) / G); gx++)
          for (let gy = Math.floor((py - reach) / G); gy <= Math.floor((py + reach) / G); gy++)
            for (const piece of grid.get(gx * 100003 + gy) || []) {
              if (seen.has(piece)) continue;
              seen.add(piece);
              const [mi, sx, sy, ex, ey] = piece;
              const dx = ex - sx, dy = ey - sy, L2 = dx * dx + dy * dy || 1;
              const t = Math.max(0, Math.min(1, ((px - sx) * dx + (py - sy) * dy) / L2));
              const d = Math.hypot(px - (sx + t * dx), py - (sy + t * dy));
              const cos = Math.abs((hx * dx + hy * dy) / Math.sqrt(L2));
              if (cos < 0.85) continue;
              const nameOk = rn && normName(massdot[mi].props.St_Name) === rn;
              // geometric cutoff first, then rank (a name match only breaks near-ties)
              if (d > (nameOk ? maxNamed : maxD)) continue;
              const score = d - (nameOk ? 4 : 0);
              if (score < bestScore) { bestScore = score; best = mi; }
            }
        if (best != null) votes.set(best, (votes.get(best) || 0) + len / n);
      }
    }
    let total = 0;
    for (const v of votes.values()) total += v;
    const roadLen = segsOf(r.c).reduce((s, [a, b, c, d]) => s + Math.hypot(c - a, d - b), 0);
    if (total >= Math.min(25, roadLen * 0.4)) {
      // AADT weighted by matched length
      let best = null, bv = -1;
      for (const [mi, v] of votes) if (v > bv) { bv = v; best = mi; }
      const p = massdot[best].props;
      if (p.AADT > 0) {
        out[r.id] = [p.AADT, p.AADT_Deriv ?? 0, p.AADT_Year ?? 0, p.K_Factor ?? 0, p.D_Factor ?? 0, dirShare];
        stats.matched++;
        stats.byDeriv[p.AADT_Deriv] = (stats.byDeriv[p.AADT_Deriv] || 0) + 1;
        return;
      }
    }
    out[r.id] = [CLASS_DEFAULT[r.hw], -1, 0, 0, 0, dirShare];
    stats.defaulted++;
  });
  return { segments: out, stats };
}
