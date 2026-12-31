// Roofs with a ridge: the shape behind both the drawing (src/facades.ts) and landing on them (src/buildings.ts).
// A large roof is several of these standing in one another; what shows is the highest at each place.
import type { Roof } from './data';

type P = [number, number];
/** The first side of the outline runs along the ridge. `along` and `across` are metres from its first corner. */
export function ridged(r: Roof) {
  const [A, B, , D] = r.ring, long = Math.hypot(B[0] - A[0], B[1] - A[1]), wide = Math.hypot(D[0] - A[0], D[1] - A[1]);
  const ax = (B[0] - A[0]) / long, ay = (B[1] - A[1]) / long, cx = (D[0] - A[0]) / wide, cy = (D[1] - A[1]) / wide;
  const [s0, s1] = r.slope!, [h0, h1] = r.hips ?? [null, null], s = (s0 + s1) / 2, mid = r.ridge! * wide;
  // each slope as height = k + a * along + c * across; the roof is the lowest of them
  const planes = [[r.top - mid * s0, 0, s0], [r.top + mid * s1, 0, -s1]];
  if (h0 != null) planes.push([r.top - h0 * s, s, 0]);
  if (h1 != null) planes.push([r.top + (long - h1) * s, -s, 0]);
  const z = (p: number[], [a, c]: P) => p[0] + p[1] * a + p[2] * c;
  return {
    long, wide, height: (a: number, c: number) => Math.min(...planes.map((p) => z(p, [a, c]))),
    at: (a: number, c: number): P => [A[0] + ax * a + cx * c, A[1] + ay * a + cy * c],
    into: (x: number, y: number): P => [(x - A[0]) * ax + (y - A[1]) * ay, (x - A[0]) * cx + (y - A[1]) * cy],
    /** each slope's outline, reaching `out` past the walls */
    faces: (out: number) => planes.map((p) => {
      let poly: P[] = [[-out, -out], [long + out, -out], [long + out, wide + out], [-out, wide + out]];
      for (const q of planes) if (q !== p) {
        const d = (v: P) => z(q, v) - z(p, v), next: P[] = [];
        poly.forEach((v, i) => { const w = poly[(i + 1) % poly.length], e = d(v), f = d(w); if (e >= 0) next.push(v); if (e * f < 0) { const t = e / (e - f); next.push([v[0] + (w[0] - v[0]) * t, v[1] + (w[1] - v[1]) * t]); } });
        poly = next;
      }
      return poly;
    }).filter((p) => p.length > 2),
  };
}

const known = new WeakMap<Roof, ReturnType<typeof ridged>>();
/** Height of the sloping roof above the ground at a point, or -Infinity where there is none. */
export function slopeAt(roofs: Roof[] | undefined, x: number, y: number) {
  let best = -Infinity;
  for (const r of roofs ?? []) if (r.shape === 'ridge') {
    if (!known.has(r)) known.set(r, ridged(r));
    const k = known.get(r)!, [a, c] = k.into(x, y);
    if (a >= -.3 && a <= k.long + .3 && c >= -.3 && c <= k.wide + .3) best = Math.max(best, k.height(a, c));
  }
  return best;
}
