// The test block: one stretch of street that gets the new look before the rest of the area does.
// Add `?block=off` to the address to see it as it was.
import { CONFIG } from './config';

const B = CONFIG.testBlock, [ax, ay] = B.from, [bx, by] = B.to, long = Math.hypot(bx - ax, by - ay);
const dx = (bx - ax) / long, dy = (by - ay) / long;

export const BLOCK = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('block') !== 'off',
  long, dx, dy,
  /** Metres along the street from its first end, and to the left of its middle. */
  local(x: number, y: number): [number, number] { return [(x - ax) * dx + (y - ay) * dy, (y - ay) * dx - (x - ax) * dy]; },
  at(u: number, v: number): [number, number] { return [ax + dx * u - dy * v, ay + dy * u + dx * v]; },
  has(x: number, y: number, side = B.side) { if (!this.on) return false; const [u, v] = this.local(x, y); return u > -B.ends && u < long + B.ends && Math.abs(v) < side; },
};
