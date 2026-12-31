import { toLonLat, type Building, type Meta } from './data';

// Links only. The viewer never contacts Zillow and holds no listings or prices.
const forSale = (west: number, south: number, east: number, north: number, mapZoom: number) =>
  `https://www.zillow.com/homes/for_sale/?searchQueryState=${encodeURIComponent(JSON.stringify({ isMapVisible: true, isListVisible: true, mapBounds: { west, east, south, north }, mapZoom, filterState: {} }))}`;

/** Do people live here, by the city's record of the lot? Shops with flats above on a residential lot count. */
export const isHome = (b: Building) => b.use === 'residential' || b.use === 'multifamily' || !!b.parcelClass?.startsWith('Residential');

/**
 * Zillow's page for a small house. Not offered for bigger buildings, where Zillow opens one unit at random,
 * nor for addresses it cannot match, such as "163 1/2" or a street with no number.
 */
export function zillowHome(b: Building, meta: Meta) {
  const small = b.use === 'residential' || (b.h < 25 && !(b.use === 'multifamily' && b.name) && !!b.parcelClass?.startsWith('Residential'));
  if (!small || !/^\d+[A-Z]? [A-Z]{2}/i.test(b.address ?? '')) return undefined;
  const { state, zip } = meta.postal; // without the ZIP code Zillow can pick another town
  return `https://www.zillow.com/homes/${encodeURIComponent(`${b.address}, ${meta.municipality}, ${state} ${zip}`.replace(/ /g, '-')).replace(/%2C/g, ',')}_rb/`;
}

/** Homes for sale on Zillow's map: a tower on its own, or the block around a smaller building. */
export function zillowAround(b: Building, meta: Meta) {
  const xs = b.rings[0].filter((_, i) => i % 2 === 0), ys = b.rings[0].filter((_, i) => i % 2 === 1), round = (v: number) => +v.toFixed(5);
  const tower = b.h >= 25, frame = (v: number[]) => { const lo = Math.min(...v), hi = Math.max(...v), half = Math.max((hi - lo) / 2 + 12, tower ? 0 : 90); return [(lo + hi) / 2 - half, (lo + hi) / 2 + half]; };
  const [x0, x1] = frame(xs), [y0, y1] = frame(ys);
  const [west, south] = toLonLat(meta, x0, y0).map(round), [east, north] = toLonLat(meta, x1, y1).map(round);
  return forSale(west, south, east, north, tower ? 19 : 18);
}

/** Homes for sale across the whole modelled area. */
export const zillowArea = ({ bbox: b }: Meta) => forSale(b.west, b.south, b.east, b.north, 16);
