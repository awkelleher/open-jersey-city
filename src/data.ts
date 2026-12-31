// Types and loaders for the baked layers in public/data/.
// Coordinates are local metres: [x east, y north]. In three.js space a data
// point (x, y) at elevation e becomes Vector3(x, e, -y).

import { inPolygon } from './land';

export type Provenance = 'measured' | 'estimated' | 'verified';

export interface CorrectionRecord {
  id: string;
  date: string;
  method?: string;
  source: string;
  sourceUrl?: string;
  note?: string;
  photo?: string;
  contributor?: string;
  evidence?: string;
  fields: string[];
}

interface Correctable {
  id: string;
  verified?: boolean;
  corrections?: CorrectionRecord[];
  baseline?: Record<string, unknown>;
  note?: string;
}

/** What a building's front looks like. `*Src` says how each fact is known; `*Why` cites the record or rule. */
export interface Facade {
  kind: 'rowhouse' | 'tenement' | 'apartment' | 'loft' | 'townhouse' | 'midrise' | 'slab' | 'homes' | 'glass' | 'office' | 'civic' | 'church' | 'garage' | 'shop' | 'shed';
  kindSrc: Provenance; kindWhy: string;
  wall: 'brick' | 'brownstone' | 'stone' | 'stucco' | 'siding' | 'concrete' | 'glass' | 'metal' | 'panel';
  wallSrc: Provenance; wallWhy: string;
  floors: number; floorsSrc: Provenance; floorsWhy: string;
  style?: 'greek' | 'italianate' | 'tenement';
  basement?: boolean;
  colour: string; colourSrc: 'illustrative' | 'verified';
  /** outward directions of the walls that face a street, in degrees from east, the address street first */
  faces?: number[];
  shops?: { name: string; poi: string; x: number; y: number; /** closed for good: no sign */ shut?: boolean; /** year it is due to open */ opens?: string }[];
  shopSrc?: 'measured' | 'estimated' | 'verified';
  /** parts of the walls described from a resident's photograph; the first that fits wins */
  zones?: Zone[]; roofs?: Roof[]; relief?: Relief[]; porches?: Porch[]; steps?: FrontSteps[]; escapes?: FireEscape[]; yard?: Courtyard; entry?: Entry; /** letters on the wall in place of a sign board, by business; `u` metres along `line` */ letters?: { /** left out for old lettering that names no business here */ poi?: string; serif?: boolean; /** stretched to `wide` */ fit?: boolean; text: string; line: [number, number][]; u: number; z: number; wide: number; tall: number; colour: string }[]; /** businesses with no sign on this front */ unsigned?: string[]; zonesWhy?: string; zonesFrom?: string;
}
/** A sloping roof over an outline. A mansard slopes in by `inset` to a flat top; a pyramid comes to a point. An arch or a gable stands on four corners, the first two along its front. */
/** For `ridge`, a roof with a ridge (src/roofs.ts), the first side of `ring` runs along it: `ridge` is how far across it stands (0 to 1), `slope` its rise per metre on either side, `hips` how far in from each end it stops where that end slopes too, `side` the colour under it. */
export interface Roof { ridge?: number; slope?: [number, number]; hips?: [number | null, number | null]; side?: string; shape: 'mansard' | 'pyramid' | 'arch' | 'gable' | 'ridge'; ring: [number, number][]; eave: number; top: number; inset: number; colour: string; /** metres between vents and chimneys */ every?: number }
/** Stone that stands out from a wall. `line` runs along the wall with the outside on its right; places are metres along it. */
export interface Relief {
  line: [number, number][]; /** stands free of the building, as a garden wall does */ loose?: boolean;
  parts: { /** the top climbs this much from one end to the other */ climb?: number; z: [number, number]; /** how far it stands out; for a column, how far out its middle is */ out: number; colour: string;
    /** left out, it runs the whole length */ wide?: number; at?: number[]; /** repeated every so many metres */ every?: number;
    /** crosses cut in a panel */ crosses?: boolean; round?: boolean; /** an arch of this radius springing from the lower height */ arch?: number; /** a flatter arch: how high it climbs */ rise?: number; /** laid in brick, like the wall */ brick?: boolean; /** an iron fence, `out` from the wall */ pickets?: boolean }[];
}
/** Balconies one above another. `line` runs along the wall with the outside on its right; `z` are the floors. */
export interface Porch { line: [number, number][]; z: number[]; deep: number; colour: string; rail: string; /** the end with an open side and a post */ open?: 'start' | 'end' }
/** Steps up to a front door, its middle `at` metres along `line` and its sill `z` above the ground. `cheeks` are stone sides in place of iron railings. */
export interface FrontSteps { line: [number, number][]; at: number; z: number; wide: number; run: number; colour: string; cheeks?: boolean }
/** A fire escape: landings at heights `z` between `from` and `to` metres along `line`, with stairs from one to the next. */
export interface FireEscape { line: [number, number][]; from: number; to: number; z: number[]; deep: number }
interface Spot { x: number; y: number }
/** What stands along the water at Exchange Place (src/promenade.ts). Lines are x and y in turn; heights are above the ground there. */
export interface Promenade {
  posts: (Spot & { lamp?: boolean })[]; seatWalls: { line: number[]; bed: number; /** from, to and depth of the part that reaches further back */ wide?: [number, number, number] }[];
  /** `ring`, `bands` and `panels` are metres along `axis` and in from it; a box is from, to, from, to */ paving: { axis: number[]; ring: number[]; bands: number[][]; panels: { box: number[]; ring?: number[] }[] }; planter: { ring: number[]; top: number };
  walkways: { id: string; roof: number[]; top: number; thick?: number; columns: number[] }[];
  memorial: { stone: Spot & { turn: number }; beams: { path: [number, number, number][]; deep: number; wide: number; twist: number }[]; poles: (Spot & { top: number; flag?: 'us' | 'red' })[]; steps: { line: number[]; back: number[]; count: number; rise: number; rail: [number, number] } };
  pier: { ring: number[]; middle: [number, number]; along: number };
  umbrellas: (Spot & { across: number; rim: number; top: number })[]; twinLamps: (Spot & { top: number; turn: number })[];
  pavilions: { building: string; ring: number[]; peak: [number, number]; eave: number; top: number }[];
  tables: number[]; benches: (Spot & { turn: number })[];
  playground: { ring: number[]; fence: number[]; tower: [number, number]; turn: number; slide: [number, number, number][]; chute: [number, number]; small: [number, number]; planters: number[][]; pots: number[] };
  hand: Spot & { turn: number };
}
/** A raised courtyard with a pool. All places are metres along and in from `axis`, a line in local metres; heights are above the building's ground. */
export interface Courtyard {
  axis: [number, number][]; z: number; terraces: number[][]; pool?: number[][]; tub?: [number, number, number]; beds: number[][]; evergreens: number[][]; hedges: number[][];
  /** where each way in stands, and how high the sidewalk is there. All are alike: `stairs`, `gate`, `sign` and `bushes` are measured from this point */ entrances: [number, number, number][]; bushes: number[][];
  /** where the flights start and end, and the front and back of them */ stairs: { from: number; to: number; landing: [number, number]; front: number; back: number; rise: number };
  gate: { from: number; to: number; at: number; height: number }; fences: number[][]; sign: { text: string[]; at: number; in: number; z: number; wide: number; tall: number }; loungers: number[][];
}
/** A porch on posts, with steps and a ramp that doubles back. Metres along `line` (the outside on its right) and out from it; heights are above the building's ground. */
export interface Entry {
  line: [number, number][]; number: string; porch: [number, number]; deep: number; floor: number; /** the sidewalk at the foot of the steps */ foot: number; /** its front edge, and where it meets the wall */ roof: [number, number]; steps: [number, number]; run: number;
  /** the first lane runs from `from` to `to`, turns on a level place that ends at `back`, and comes down to `end` */ ramp: { from: number; to: number; back: number; end: number; top: number; turn: number; foot: number; wide: [number, number] };
}
/** Walls inside `ring`, between two heights above the ground, that look different from the rest of the building. */
export interface Zone {
  ring: [number, number][]; z: [number, number]; /** windows are counted along this line, so they carry on across a wall mapped in pieces */ line?: [number, number][]; kind?: Facade['kind']; /** no windows or doors, even at street level */ bare?: boolean; wall: Facade['wall']; colour: string;
  /** cream window frames and panels */ pale?: boolean; /** a bracketed cornice along the top */ cornice?: boolean;
  /** windows with sizes of their own, in metres; `first` is the height of the lowest floor and `floor` the step to the next */
  windows?: { /** `pane` is plain glass with one post, `shop` a shopfront under `first`, `units` rows of small-paned sashes side by side, `porch` an opening with no glass and shaded wall behind */ style: 'sash' | 'grid' | 'pane' | 'shop' | 'units' | 'porch'; count?: number; bay?: number; first: number; floor: number; width: number; sill: number; height: number; /** `low` rises a fifth of its width, `basket` a third */ arch?: 'round' | 'segment' | 'low' | 'basket'; /** `steel` is a thick dark post, or heavy bars across a big window */ frame?: 'green' | 'red' | 'brown' | 'steel'; /** no blinds or curtains */ clear?: boolean };
  /** small dark vents in a glass wall */ vents?: boolean;
  /** heights of stone bands */ belts?: number[];
  /** round shafts up the wall, at its ends or `every` so many metres */ pipes?: { z: [number, number]; width: number; ends?: boolean; every?: number; colour: string };
  /** heights of metal boxes, and of three-cornered balconies, on this stretch of wall */ boxes?: number[]; balconies?: number[];
}

export const KIND_LABELS: Record<Facade['kind'], string> = {
  rowhouse: 'Rowhouse', tenement: 'Walk-up apartments', apartment: 'Prewar apartments', loft: 'Prewar loft or offices', townhouse: 'Modern townhouse',
  midrise: 'Modern mid-rise', slab: 'Postwar tower', homes: 'Glass residential tower', glass: 'Glass office tower', office: 'Office block',
  civic: 'Civic building', church: 'Place of worship', garage: 'Garage', shop: 'Single-storey shop', shed: 'Small structure',
};
export const WALL_LABELS: Record<Facade['wall'], string> = { brick: 'Brick', brownstone: 'Brownstone', stone: 'Stone', stucco: 'Stucco or painted plaster', panel: 'Metal panels', siding: 'Siding on a wood frame', concrete: 'Concrete', glass: 'Glass', metal: 'Metal' };

export interface Building extends Correctable {
  /** drawn by src/promenade.ts */
  drawn?: 'promenade';
  /** a roof on posts with no walls, such as a station canopy */
  open?: boolean;
  facade: Facade;
  rings: number[][];
  h: number;
  hProv: Provenance;
  hSource: string;
  base: number;
  gnd: number;
  type: string;
  use?: string;
  name?: string;
  nameSource?: string;
  address?: string;
  addressSource?: string;
  useSource?: string;
  stories?: number;
  footprintM2: number;
  /** Measured steps above ground, lowest first. No rings means the whole footprint. */
  tiers?: { z0: number; h: number; rings?: number[][]; /** told by a resident, not measured, and not counted in `h` */ by?: 'resident'; /** where its walls differ from the rest of the building */ material?: Facade['wall']; colour?: string }[];
  /** A floor laid on the roof, inside a wall round its edge, in metres. */
  deck?: { floor: 'teak'; wall: number; ring: number[]; /** each along its wall, with the open roof on the left */ doors: { to: string; line: number[] }[]; furniture?: RoofFurniture; source: string; date: string; why: string };
  survey?: { p95: number; p99: number; max: number; points: number };
  /** why a person should check this building */
  review?: string;
  parcel?: string;
  parcelClass?: string;
  yearBuilt?: number;
  yearSource?: string;
  /** Set when the building is missing from OpenStreetMap and drawn from its tax lot. */
  outline?: { src: 'estimated'; why: string; source: string; date: string };
  osm?: { id?: string; levels?: number; height?: number; roof?: string; material?: string };
  facadeMaterial?: string;
  facadeColour?: string;
  roofShape?: string;
  roofColour?: string;
  storefrontName?: string;
  historicNote?: string;
  c: [number, number];
}

export interface Parcel extends Correctable {
  rings: number[][][];
  parcelId: string;
  address?: string;
  classCode?: string;
  classDesc?: string;
  block?: string;
  lot?: string;
  buildingDesc?: string;
  landAreaM2?: number;
  yearBuilt?: number;
  units?: number;
  taxRecords?: number;
  historicNote?: string;
}

export interface Tree extends Correctable {
  x: number; y: number; g: number;
  dbh?: number; dbhSuspect?: boolean; common?: string; sci?: string; genus?: string; planted?: number; condition?: string; site?: string;
  park?: boolean; wires?: boolean; address?: string; src: 'city' | 'osm'; leafType?: string; surveyed?: string;
  /** metres it was moved, to stand on the bank instead of in the water */
  moved?: number;
}

export type BikeSideKind = 'track' | 'buffered' | 'lane' | 'shared';
export interface Road extends Correctable {
  // Runtime estimates derived from projected parking candidates.
  parkLeft?: boolean; parkRight?: boolean;
  /** parking tagged in OpenStreetMap, left and right of the stored direction */
  parkL?: 'lane' | 'no'; parkR?: 'lane' | 'no';
  /** width in the data when the viewer drew the street narrower to fit its mapped sidewalks (roadFit.ts) */
  wTag?: number;
  kind: 'road' | 'sidewalk' | 'crossing' | 'cycleway' | 'path' | 'steps' | 'pedestrian';
  hw: string; name?: string; ref?: string; w: number; wSrc: string; lanes?: number; oneway?: boolean; maxspeed?: string;
  surface?: string; /** light rail tracks in the street */ tracks?: boolean; /** cobblestones */ sett?: boolean; bike?: string; bikeKind?: 'track' | 'buffered' | 'lane' | 'shared'; bikeContra?: boolean;
  /** per-side bike facility relative to the stored direction of c; Dir: 1 with it, -1 against, 0 both ways */
  bikeL?: BikeSideKind; bikeR?: BikeSideKind; bikeLDir?: number; bikeRDir?: number; osmWidthSuspect?: string; bridge?: boolean; tunnel?: boolean; layer?: number; c: number[];
}

export interface LandcoverFeature { id: string; kind: string; name?: string; nameSource?: string; operator?: string; access?: string; area: number; rings: number[][];
  /** piers: deck height, NAVD88 metres */
  deck?: number; deckSrc?: Provenance; floating?: boolean }
/** A dock or finger pier mapped as a line. */
export interface Dock { id: string; w: number; wSrc: string; deck: number; deckSrc: Provenance; floating?: boolean; c: number[] }
export interface Waterway { id: string; kind: string; name?: string; c: number[] }

export interface Stop extends Correctable {
  name: string; operator?: string; routes?: string[]; x: number; y: number; g: number; wheelchair?: boolean;
  mode?: 'path' | 'light_rail' | 'ferry'; underground?: boolean; opened?: number; entrances?: number; stopNumber?: string; shelter?: boolean; onStreet?: string; atStreet?: string;
}
export interface TransitData {
  lines: { id: string; route: string; name: string; source: string; c: number[] }[];
  rails: { id: string; kind: string; name?: string; tunnel?: boolean; bridge?: boolean; wire?: boolean; c: number[];
    /** Paved stretches, [from, to, bed] in metres along the track. The rest has ties in gravel. `street`: the asphalt of a street that crosses. */
    beds?: [number, number, 'sett' | 'slab' | 'street'][] }[];
  platforms: { id: string; shelter?: boolean; canopy?: string; c: number[] }[];
  entrances: { id: string; x: number; y: number; g: number; wheelchair?: boolean; lift?: boolean }[];
  /** `run`: the whole route, beyond the modelled area, for the ferries that are drawn moving */
  ferries: { id: string; name: string; c: number[]; run?: number[] }[];
  stations: Stop[];
  busRoutes: { id: string; ref: string; name?: string; operator?: string; segs: number[][] }[];
  busStops: Stop[];
}

export interface Poi extends Correctable {
  name: string; cat: string; x: number; y: number; g: number; landmark?: boolean; kind?: string; addr?: string;
  /** a photograph it was drawn from, and what is measured */ drawnFrom?: string; drawnWhy?: string;
  website?: string; wikidata?: string; wikipedia?: string; heritage?: string;
  /** The restaurant's own menu page. `linkSrc`: site opened and checked, found by searching the site's own domain, or the restaurant's page on the ordering service Toast. */
  menu?: string; linkSrc?: 'opened' | 'search' | 'toast';
  /** Reported closed or moved, with the page that says so. */
  closed?: string; closedSrc?: string;
  /** Not open yet: the year it is expected, and why. */
  opens?: string; opensWhy?: string;
  /** Not on the map: added from local knowledge. `placed` says how its building was chosen. */
  local?: { source: string; sourceUrl?: string; date: string; placed: string; placedSrc: 'measured' | 'estimated' | 'verified' };
}
const FOOD = new Set(['restaurant', 'cafe', 'bar', 'pub', 'fast_food', 'ice_cream', 'food_court', 'biergarten', 'bakery']);
export const isFood = (p: Poi) => FOOD.has(p.kind ?? '');
export interface PlacesData {
  neighborhoods: { id: string; name: string; place: string; x: number; y: number; g: number }[];
  pois: Poi[];
  historic: Poi[];
  promenade?: Promenade; clock?: ClockFacts; landmarks?: { katyn?: MemorialFacts; 'path-front'?: StationFront };
}
/** The Colgate Clock: place, size and direction measured from lidar, dial and hands from published sizes. */
/** Sizes in metres, heights above `ground`, lines as [x, y, x, y, ...] */
export interface MemorialFacts { id: string; x: number; y: number; ground: number; /** the way he faces, degrees anticlockwise from east */ facing: number; wide: number; deep: number; /** top of the pedestal */ base: number; top: number; wall: number[]; wallHeight: number; seats: number[][]; seatHeight: number }
/** Positions run along `line`, which has the plaza on its left. */
export interface StationFront {
  id: string; ground: number; line: number[]; /** live departures, over the edge of the canopy (illustrative) */ sign: { at: number; z: [number, number]; wide: number }; drum: number; revolving: number[]; doors: [number, number][]; windows: [number, number][];
  canopy: { from: number; to: number; /** height at the wall */ wall: number; /** height at the outer edge */ edge: number; out: number };
  glass: { from: number; to: number; low: number; high: number; deep: number }; billboard: { from: number; to: number; z: [number, number] };
}
/** Placed from `corner` (a point, then one a metre along the first wall): metres along that wall, then metres out from it, to its right. */
export interface RoofFurniture {
  corner: number[]; /** an L: the first part has its back to the first wall, the second to the other */ couch: [number, number, number, number][]; pit: [number, number];
  umbrella: { pole: [number, number]; middle: [number, number]; radius: number; height: number };
  plants: [number, number, 'tree' | 'shrub' | 'grass', number][];
}
export interface ClockFacts { id: string; x: number; y: number; ground: number; width: number; top: number; facing: number; dial: number; minuteHand: number; hourHand: number }

/** Far-off towers. z0, z1: metres above ground; r: 1 pointed, 2 domed, 3 sloping roof, rh metres high; dir: compass direction a slope faces. */
export interface SkylineData {
  features: { id: string; z0: number; z1: number; c: number[]; r?: number; rh?: number; dir?: number; col?: string; glass?: number; /** no windows */ bare?: number; /** height worked out from a floor count */ est?: number; name?: string }[];
  shores: number[][];
  statue?: StatueFacts;
}

/** The Statue of Liberty: place, base height and direction from OpenStreetMap, sizes in metres from the National Park Service. */
export interface StatueFacts {
  id: string; name: string; x: number; y: number; /** top of the pedestal above the ground */ base: number; /** the way she faces, degrees clockwise from north */ dir: number;
  /** heels to the top of the head, and to the tip of the torch */ head: number; torch: number;
  face: number; headWidth: number; waist: number; arm: number; armThick: number; ray: number; tablet: [number, number, number];
}

/** history.json: the history walk. `up` is how far above level to look, in degrees. */
export interface HistoryStop {
  key: string; title: string; years: string; x: number; y: number; heading: number; up: number; text: string[]; unsure?: string;
  pictures: { file: string; w: number; h: number; page: string; caption: string; credit: string; rights: string }[];
  sources: { name: string; url: string }[];
}
export interface HistoryData { checked: string; monument: { x: number; y: number; ground: number; height: number; /** [height, width] pairs */ widths: [number, number][] }; stops: HistoryStop[] }

/** street_life.json: who is out walking, and places whose front opens onto the street. */
export interface Venue {
  id: string; building: string; poi: string; name: string; about: string; illustrative: string; source: string; date: string;
  /** middle of the front wall, and the way out from it */
  front: { x: number; y: number; nx: number; ny: number };
  door: { width: number; height: number };
  room: { width: number; depth: number; height: number; bar: { back: number; length: number; stools: number } };
  /** pavement between the wall and the mapped sidewalk: its ends along the front, and how far out it runs at each */
  apron: { along: [number, number]; out: [number, number] };
  tables: { along: number; out: number }[];
  hours: [number, number];
}
export interface StreetLife {
  people: { area: string; areaSrc: Provenance; areaWhy: string; ring: number[]; share: number; elsewhere: number; elsewhereSrc: Provenance; note: string; source: string; date: string };
  /** sidewalk delivery robots; how many and when they are out is illustrative */
  robots: { name: string; count: number; hours: [number, number]; note: string; illustrative: string; source: string; date: string };
  /** the neighbourhood's two pigs, each walked on a leash by its own person; everything but that is illustrative */
  pigs?: { name: string; /** one owner each; they walk separately */ each: { look: string; owner: 'man' | 'woman' }[]; hours: [number, number]; note: string; illustrative: string; source: string; date: string };
  venues: Venue[];
}

/** events.json: things to do, and the boards that list them (illustrative). Only events someone has given or announced. */
export interface LocalEvent {
  id: string; title: string; /** every day it happens, soonest first */ dates: string[]; /** local time, 24-hour */ start?: string; end?: string;
  place: string; kids?: boolean; /** who it is for, when the organizer says */ ages?: string; cost?: string; note?: string; url?: string; source: string; added: string;
}
export interface EventBoard {
  id: string; title: string; kids: boolean; why: string; /** on a landmark, or standing at x, y */ landmark?: string;
  x?: number; y?: number; /** compass bearing of its front */ facing?: number; wide?: number; z?: [number, number];
}

/** fences.json: fences no dataset records. `pieces` are lines with an opening between each. */
export interface Fence {
  id: string; name: string; material: string; height: number; heightSrc: Provenance; heightWhy: string; source: string; date: string;
  metres: number; openings: number; pieces: number[][];
}

export interface TourStop { key: string; title: string; blurb: string; x: number; y: number; g: number; dist: number; heading: number; pitch: number; anchoredTo: string }
export type SearchEntry = [label: string, kind: string, x: number, y: number, ref: string | null, extra: string | null, alt?: string];

export interface Meta {
  name: string; place: string; municipality: string; state: string;
  /** Used to write addresses in links. */
  postal: { state: string; zip: string };
  bbox: { south: number; west: number; north: number; east: number };
  built: string;
  home: { x: number; y: number; distance: number; heading: number; pitch: number };
  origin: { lat: number; lon: number };
  terrain: { cell: number; x0: number; y0: number; w: number; h: number; min: number; max: number };
  counts: Record<string, number>;
  linksChecked?: string;
  snapshots: Record<string, string>;
  heightCounts: Record<string, number>;
  metresPerStorey: number;
  areaKm2: number;
  omitted: { osm: string; why: string }[];
}

export interface Catalog { layers: { id: string; title: string; source: string; sourceUrl: string; license: string; snapshot: string; featureCount: number; provenance: string; notes?: string; gaps?: string; illustrative?: string; estimated?: string }[] }

/** traffic.json: measured daily volumes matched to OSM roads, plus estimated time profiles */
export interface TrafficData {
  source: string; sourceUrl: string; snapshot: string; basis: string;
  deriv: Record<string, string>;
  classDefaults: Record<string, number>;
  profiles: { weekdayHourShare: number[]; weekendHourShare: number[]; dayOfWeek: number[]; month: number[]; provenance: string; basis: string };
  stats: { matched: number; defaulted: number; byDeriv: Record<string, number>; dividedCarriageways?: number };
  /** road id → [aadt, deriv (-1 = class default), year, K %, D %, dirShare] */
  segments: Record<string, [number, number, number, number, number, number]>;
}

export interface StreetObject {
  id: string;
  /** a bench of black slats in a wave, told by a resident */ wave?: boolean;
  kind: 'bench'|'picnic'|'mailbox'|'lamp'|'hydrant'|'signal'|'fountain'|'bin'|'bike'|'rack'|'station'|'shelter';
  x: number; y: number; angle: number; reach?: number;
  provenance: 'measured'|'estimated'|'illustrative';
  sourceId?: string;
}

/** One piece of the city's permit zones: which street, which side, and its limit. */
export interface ParkingZone { id: string; zones: number[]; street: string; path: string; /** the city's words */ text: string; side?: 'north' | 'south'; /** hours */ limit: number; /** minutes after midnight */ from: number; to: number; lines: number[][] }
export interface CurbData { updated: string; page: string; zones: ParkingZone[] }

export interface World {
  objects: StreetObject[];
  meta: Meta;
  terrain: Int16Array;
  boundary: number[][];
  buildings: Building[];
  parcels: Parcel[];
  trees: Tree[];
  treeRows: { id: string; c: number[] }[];
  roads: Road[];
  landcover: LandcoverFeature[];
  waterways: Waterway[];
  docks: Dock[];
  fences: Fence[];
  curbs: CurbData | null;
  life: StreetLife | null; events: { boards: EventBoard[]; events: LocalEvent[] } | null;
  /** Made-up courses for boats under way: centre, half-lengths and tilt of an oval, and metres a second. */
  courses: { sail: boolean; x: number; y: number; a: number; b: number; tilt: number; v: number }[];
  waterLevel: number;
  transit: TransitData;
  places: PlacesData;
  tour: TourStop[];
  history: HistoryData | null;
  search: SearchEntry[];
  traffic: TrafficData | null;
  corrections: { applied: (CorrectionRecord & { target: string; layer: string })[]; errors: string[] };
}

const base = `${import.meta.env.BASE_URL}data/`;

export const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));

export interface CoarseBuildings { types: string[]; data: number[] }

type Progress = (fraction: number) => void;
const delays = [300, 900, 2000];

export class DownloadError extends Error {}

async function get(file: string, onProgress?: (loaded: number, total: number) => void) {
  for (let attempt = 0; ; attempt++) {
    let res: Response | undefined;
    try {
      res = await fetch(base + file);
      if (!res.ok) {
        void res.body?.cancel().catch(() => {});
        throw new DownloadError(`Failed to load ${file}: HTTP ${res.status}`);
      }
      const total = Number(res.headers.get('Content-Length'));
      // Fetch exposes decoded bytes, while compressed lengths describe wire bytes.
      if (!onProgress || !res.body || !(total > 0) || res.headers.has('Content-Encoding')) {
        return file.endsWith('.bin') ? await res.arrayBuffer() : await res.json();
      }
      const reader = res.body.getReader();
      const bytes = new Uint8Array(total);
      let loaded = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes.set(value, loaded);
        loaded += value.length;
        onProgress(loaded, total);
      }
      if (loaded !== total) throw new DownloadError(`Incomplete download of ${file}`);
      return file.endsWith('.bin') ? bytes.buffer : JSON.parse(new TextDecoder().decode(bytes));
    } catch (err) {
      const transient = !res || res.status >= 500 || [408, 429].includes(res.status)
        || (res.ok && (err instanceof TypeError || err instanceof DownloadError || err instanceof DOMException));
      if (!transient || attempt >= delays.length) {
        if (transient && !(err instanceof DownloadError)) throw new DownloadError(`${file}: ${err}`);
        throw err;
      }
      await new Promise(resolve => setTimeout(resolve, delays[attempt]));
    }
  }
}

// Equal file weights keep the denominator stable as response headers arrive.
async function download(files: string[], progress?: Progress) {
  const fractions = files.map(() => 0);
  let active = true;
  try {
    return await Promise.all(files.map(async (file, i) => {
      const report = (fraction: number) => {
        if (!active || !progress || fraction <= fractions[i]) return;
        fractions[i] = fraction;
        progress(fractions.reduce((a, b) => a + b, 0) / files.length);
      };
      const result = await get(file, progress && ((loaded, total) => report(loaded / total)));
      report(1);
      return result;
    }));
  } finally {
    active = false;
  }
}

export async function loadLayout(progress: (fraction: number) => void) {
  const files = ['meta.json', 'terrain.bin', 'boundary.json', 'tour.json', 'buildings_coarse.json', 'roads_coarse.json'];
  const [meta, terrain, boundary, tour, blocks, roads] = await download(files, progress);
  // Keep one world reference throughout refinement, including for automation.
  const world: World = {
    meta, terrain: new Int16Array(terrain), boundary: boundary.rings, tour,
    objects: [], buildings: [], parcels: [], trees: [], treeRows: [], roads: [], landcover: [], waterways: [], docks: [], fences: [], curbs: null, life: null, events: null, courses: [], waterLevel: 0,
    transit: { lines: [], rails: [], platforms: [], entrances: [], ferries: [], stations: [], busRoutes: [], busStops: [] },
    places: { neighborhoods: [], pois: [], historic: [] }, search: [], corrections: { applied: [], errors: [] },
    traffic: null, history: null,
  };
  return { world, blocks: blocks as CoarseBuildings, roads: roads as number[][] };
}

export async function loadStreets(world: World, onProgress?: Progress) {
  const names = ['landcover', 'roads', 'places', 'search', 'corrections_applied'];
  // Baked only when there is data for them.
  if (world.meta.counts.stops) names.push('transit');
  if (world.meta.counts.trafficWays) names.push('traffic');
  if (world.meta.counts.historyStops) names.push('history');
  if (world.meta.counts.fences) names.push('fences');
  if (world.meta.counts.openFronts !== undefined) names.push('street_life');
  if (world.meta.counts.eventBoards) names.push('events');
  if (world.meta.counts.curbZones) names.push('curbs');
  const files = await download(names.map(name => name + '.json'), onProgress);
  const got = Object.fromEntries(names.map((name, i) => [name, files[i]]));
  Object.assign(world, { landcover: got.landcover.features, waterways: got.landcover.waterways, docks: got.landcover.docks, courses: got.landcover.courses, waterLevel: got.landcover.waterLevel, roads: got.roads.features,
    places: got.places, search: got.search, corrections: got.corrections_applied });
  if (got.transit) world.transit = got.transit;
  if (got.traffic) world.traffic = got.traffic;
  if (got.history) world.history = got.history;
  if (got.fences) world.fences = got.fences.fences;
  if (got.street_life) world.life = got.street_life;
  if (got.events) world.events = got.events;
  if (got.curbs) world.curbs = got.curbs;
}

export async function loadFeatures(world: World, layer: 'buildings' | 'parcels' | 'trees' | 'objects', onProgress?: Progress) {
  const [data] = await download([layer + '.json'], onProgress);
  world[layer] = data.features;
  if (layer === 'trees') world.treeRows = data.rows;
  await nextFrame();
}

/** Height of the pier deck at a point, or undefined away from the piers. */
export function pierDecks(world: World) {
  let from: LandcoverFeature[] | null = null, piers: { f: LandcoverFeature; box: number[] }[] = [];
  return (x: number, y: number): number | undefined => {
    if (from !== world.landcover) { // land cover arrives after the first sketch of the ground
      from = world.landcover;
      piers = from.filter((f) => f.kind === 'pier' && f.deck !== undefined).map((f) => {
        const xs = f.rings[0].filter((_, i) => i % 2 === 0), ys = f.rings[0].filter((_, i) => i % 2 === 1);
        return { f, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
      });
    }
    for (const { f, box: b } of piers) if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inPolygon(f.rings, x, y)) return f.deck;
    return undefined;
  };
}

/** Bilinear terrain sampler in metres above sea level. Piers, once loaded, stand at their own level. */
export function makeGround(world: World) {
  const { cell, x0, y0, w, h } = world.meta.terrain, t = world.terrain, deckAt = pierDecks(world);
  return (x: number, y: number): number => {
    const deck = deckAt(x, y);
    if (deck !== undefined) return deck;
    const fx = (x - x0) / cell, fy = (y - y0) / cell;
    const i = Math.max(0, Math.min(w - 2, Math.floor(fx)));
    const j = Math.max(0, Math.min(h - 2, Math.floor(fy)));
    const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fy - j));
    const a = t[j * w + i], b = t[j * w + i + 1], c = t[(j + 1) * w + i], d = t[(j + 1) * w + i + 1];
    return (a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v) / 10;
  };
}

/** Convert local metres back to WGS84 (inverse of scripts/lib/geo.mjs project()). */
export function toLonLat(meta: Meta, x: number, y: number): [number, number] {
  const R = 6378137;
  const kx = (Math.PI / 180) * R * Math.cos((meta.origin.lat * Math.PI) / 180);
  const ky = (Math.PI / 180) * R;
  return [x / kx + meta.origin.lon, y / ky + meta.origin.lat];
}

export function pairs(flat: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
  return out;
}

/** The view across the river. */
export const loadSkyline = async (onProgress?: Progress) => (await download(['skyline.json'], onProgress))[0] as SkylineData;
