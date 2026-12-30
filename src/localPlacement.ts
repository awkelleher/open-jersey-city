import type { StreetObject } from './data';

/** A number that is always the same for the same object, for small differences in looks. */
export function objectSeed(o:StreetObject) {
  let seed=0;
  for(const c of o.id) seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
  return Math.imul(seed,2654435761)>>>0;
}
