// The city's permit parking zones, and hydrants a resident has recorded.
import { project } from './geo.mjs';

const r1 = (v) => Math.round(v * 10) / 10;
/** "Van Vorst Street", "Van Vorst From Dudley St" and "York St., South side" all give the bare name. */
export const bareStreet = (s) => s.replace(/\(.*?\)/g, ' ').split(/\b(?:from|between|entire)\b|,/i)[0].toLowerCase().replace(/christopher |\b(street|st|boulevard|blvd|avenue|ave?|drive|dr|parkway|pkwy|place|pl)\b\.?/g, ' ').replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim();
const clock = (h, half) => (+h % 12 + (/^p/i.test(half) ? 12 : 0)) * 60;

/** One record of the city's list, with its rule read into numbers. The city's own words are kept beside them. */
export function parkingZone(rec, i) {
  const text = rec.right_rule.trim(), path = rec.right_path.replace(/\s+/g, ' ').trim(), named = `${rec.right_zone} ${text.split('No person')[0]}`;
  const limit = +text.match(/\((\d+)\)\s*(?:hours|hrs)/i)?.[1], t = text.match(/(\d{1,2})(?::00)?\s*([ap])\.?m\.?\s*(?:and|&)\s*(\d{1,2})(?::00)?\s*(?:([ap])\.?m)?/i);
  if (!limit || !t || !/mon(day)? thr(ough|u) fri(day)?|M - F/i.test(text)) throw new Error(`parking zone ${i}: cannot read "${text}"`);
  const g = rec.geo_shape.geometry, lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
  return {
    id: `zone-${i}`, zones: [...new Set([...named.matchAll(/(?<=zones? |and )\d+/gi)].map((m) => +m[0]))], street: bareStreet(path), path, text,
    side: /north side/i.test(path + text) ? 'north' : /south side/i.test(path + text) ? 'south' : undefined,
    limit, from: clock(t[1], t[2]), to: clock(t[3], t[4] ?? 'p'), lines: lines.map((l) => l.flatMap(([lon, lat]) => project(lon, lat).map(r1))),
  };
}

/** Where two pieces of line cross, if they do. */
function meet([ax, ay], [bx, by], [cx, cy], [dx, dy]) {
  const k = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx), t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / k, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / k;
  return k && t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [ax + (bx - ax) * t, ay + (by - ay) * t] : null;
}
const TOWARD = { north: [0, 1], south: [0, -1], east: [1, 0], west: [-1, 0] };
/**
 * Where a hydrant from config/local_features.json stands. It is given as a latitude and longitude, as the
 * address it is outside (`near`), or as a street, the street it crosses, the side it is on and the way along it.
 */
export function placeHydrant(h, { roads, buildings }) {
  if (h.lat) return { at: project(h.lon, h.lat).map(r1), src: 'measured' };
  const segs = (street) => roads.filter((r) => r.kind === 'road' && r.name === street).flatMap((r) => Array.from({ length: r.c.length / 2 - 1 }, (_, i) => ({ r, a: r.c.slice(i * 2, i * 2 + 2), b: r.c.slice(i * 2 + 2, i * 2 + 4) })));
  const on = (list, x, y) => list.map((s) => {
    const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], len = Math.hypot(dx, dy) || 1, t = Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (y - s.a[1]) * dy) / len ** 2)), p = [s.a[0] + dx * t, s.a[1] + dy * t];
    return { ...s, p, u: [dx / len, dy / len], d: Math.hypot(x - p[0], y - p[1]) };
  }).sort((p, q) => p.d - q.d)[0];
  let hit, out;
  if (h.near) {
    const b = buildings.find((q) => q.address?.toLowerCase() === h.near.toLowerCase());
    if (!b) throw new Error(`${h.id}: no building at ${h.near}`);
    hit = on(segs(h.near.replace(/^\S+ /, '')), ...b.c);
    out = [b.c[0] - hit.p[0], b.c[1] - hit.p[1]];
  } else {
    const mine = segs(h.street), cross = segs(h.corner);
    // where the two lines cross; a straight street has no point of its own at the corner
    const x = mine.flatMap((s) => cross.map((q) => meet(s.a, s.b, q.a, q.b))).find(Boolean) ?? [...mine.flatMap((s) => [s.a, s.b]).map((p) => [on(cross, ...p)?.d, p]), ...cross.flatMap((s) => [s.a, s.b]).map((p) => [on(mine, ...p)?.d, p])].filter(([d]) => d < 3).sort((p, q) => p[0] - q[0])[0]?.[1];
    if (!x) throw new Error(`${h.id}: ${h.street} and ${h.corner} do not meet`);
    const [tx, ty] = TOWARD[h.toward], gap = on(cross, ...x).r.w / 2 + 4;
    hit = on(mine, x[0] + tx * gap, x[1] + ty * gap);
    out = TOWARD[h.side];
  }
  let n = [-hit.u[1], hit.u[0]];
  if (n[0] * out[0] + n[1] * out[1] < 0) n = [-n[0], -n[1]];
  // just behind the curb: the near edge of the sidewalk, or of the street
  let reach = hit.r.w / 2;
  for (const r of roads) if (r.kind === 'sidewalk') for (let i = 0; i + 3 < r.c.length; i += 2) {
    const dx = r.c[i + 2] - r.c[i], dy = r.c[i + 3] - r.c[i + 1], len = Math.hypot(dx, dy) || 1;
    if (Math.abs(dx * hit.u[0] + dy * hit.u[1]) / len < .9) continue;
    const t = Math.max(0, Math.min(1, ((hit.p[0] - r.c[i]) * dx + (hit.p[1] - r.c[i + 1]) * dy) / len ** 2)), v = [r.c[i] + dx * t - hit.p[0], r.c[i + 1] + dy * t - hit.p[1]], d = Math.hypot(...v);
    if (d < hit.r.w / 2 + 3 && v[0] * n[0] + v[1] * n[1] > d * .8) reach = Math.min(reach, d - r.w / 2);
  }
  return { at: [r1(hit.p[0] + n[0] * (reach + .45)), r1(hit.p[1] + n[1] * (reach + .45))], src: 'estimated', angle: Math.atan2(hit.u[1], hit.u[0]) };
}
