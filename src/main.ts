import { fieldNotes, type Pin } from './notes';
import { riderSurface } from './rider/surface';
import { world as riderLight } from './rider/materials';
import { StreetObjects } from './objects';
import { Lamps, lampPlan } from './lamps';
import { Wildlife } from './wildlife';
import { ENV } from './env';
import { objectGround } from './objectGround';
import './style.css';
import './touch.css';
import './hud.css';
import { setupTouch } from './touch';
import { MiniMap } from './minimap';
import { NearbyPlaces, type Front } from './nearby';
import { Passenger, type Carrier } from './passenger';
import { battleMonument, HistoryWalk } from './history';
import { Footways } from './route';
import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { DownloadError, loadLayout, loadSkyline, loadStreets, loadFeatures, nextFrame, makeGround, toLonLat, pairs, type SearchEntry, type Catalog } from './data';
import { buildBlocks, buildRoadSketch } from './coarse';
import { buildCoarseTerrain, buildTerrain, pickGround, LANDCOVER_COLORS } from './terrain';
import { BuildingLayer, USE_COLOURS, PROV_COLOURS, AGE_RAMP, HEIGHT_RAMP, type ColourMode } from './buildings';
import { buildMissingWalks, buildStreets, buildParcelLines, buildTransitLines, buildStops, STREET_LEGEND, RAIL_COLOUR } from './linear';
import { TreeLayer } from './trees';
import { Boardwalk } from './boardwalk';
import { buildPaving } from './paving';
import { ParkedCars, parkingPlan } from './parking';
import { curbFacts, curbPlan, Curbs } from './curbs';
import { Driving } from './driving';
import { Pace } from './pace';
import { Backdrop, LAND } from './backdrop';
import { Lookout } from './lookout';
import { Boats, Ferries } from './boats';
import { ColgateClock } from './clock';
import { KatynMemorial, PathFront } from './landmarks';
import { Promenade } from './promenade';
import { roofDecks } from './roofdeck';
import { courtyard, yardTop } from './courtyard';
import { entry, entryTop } from './entry';
import { DepartureSign, helperUrl } from './departures';
import { EventBoards } from './events';
import { RightNow, sunTimes, type Moment } from './now';
import { Riders } from './riders';
import { Waterfront } from './waterfront';
import { Fences } from './fence';
import { Garage } from './garage';
import { Pedestrians } from './pedestrians';
import { buildStations, MODE_COLOUR, Trams } from './transit';
import { LabelLayer, type LabelSpec } from './labels';
import { WalkControls } from './walk';
import { inPolygon, Land } from './land';
import { dayOfYear, lawn } from './season';
import { solarDirection, solarPositionOn, moonPositionOn, formatTime, SEASONS, type Season } from './sun';
import { Footprints } from './footprints';
import { RoadNet, type Seg } from './roadnet';
import { fitWidths } from './roadFit';
import { RideControls, brakingDecel, type RideKind } from './ride';
import { Atmosphere, WEATHER, QUALITY, type Sky, type Strength, type Weather, type Quality } from './atmosphere';
import { TrafficSim, DAYS, MONTHS } from './traffic';
import { loadPhotos, PHOTO } from './photos';
import { CONFIG, STREET_DETAIL } from './config';
import { SearchIndex } from './search';
import { renderInspector, correctionTemplate, selectionCentre, type Selection } from './inspector';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export type Mode = 'atlas' | 'walk' | 'bike' | 'drive' | 'jet' | 'xray';
const RIDE_MODES: Mode[] = ['bike', 'drive', 'jet'];
const isRide = (m: Mode) => RIDE_MODES.includes(m);
const isStreet = (m: Mode) => m === 'walk' || isRide(m);
type LayerKey = 'objects' | 'buildings' | 'parcels' | 'streets' | 'bike' | 'trees' | 'parks' | 'transit' | 'landmarks' | 'boats' | 'skyline' | 'people' | 'cars';

/** animated pedestrians within 75 m: fewer on phones and fanless laptops */
const PEOPLE_CAP: Record<Quality, number> = { low: 9, medium: 18, high: 26 };
/** how far off walkers are drawn, in metres */
const PEOPLE_RANGE: Record<Quality, number> = { low: 110, medium: 170, high: 220 };

/** The parts of the weather kept in the address: "heavy.wind13.thunder.snowy". */
function skyOf(s: string | null): Partial<Sky> {
  const l = (s ?? '').split('.'), wind = l.map((q) => /^wind(\d{1,2})$/.exec(q)?.[1]).find(Boolean), strength = l.find((q) => q === 'light' || q === 'heavy') as Strength | undefined;
  return { ...(strength && { strength }), ...(wind && { wind: Math.min(20, +wind), from: 270 }), ...(l.includes('thunder') && { thunder: true }), ...(l.includes('snowy') && { lying: 1 }) };
}
async function main() {
  function meter(id: 'loading' | 'refine', value: number) {
    const bar = $(`#${id}-bar`);
    const label = $(`#${id}-percent`);
    if (bar.style.width === value + '%') return;
    bar.style.width = label.textContent = value + '%';
    bar.parentElement!.setAttribute('aria-valuenow', String(value));
  }
  const hash = new URLSearchParams(location.hash.slice(1));
  const mobile = matchMedia('(pointer: coarse)').matches || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || innerWidth < 768;
  const defaultQuality = mobile ? 'low' : 'high';
  const requested = hash.get('quality') as Quality;
  const quality = Object.hasOwn(QUALITY, requested) ? requested : defaultQuality;
  const { world, blocks, roads } = await loadLayout(f => { meter('loading', Math.round(f * 85)); });
  $('#loading-text').textContent = 'Drawing the area…';
  await nextFrame();
  const ground = makeGround(world);

  // ------------------------------------------------------------ renderer & scene
  const canvas = $('#scene') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1 : 2));
  renderer.info.autoReset = false; // reset once per frame in tick()
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 30000);

  const hemi = new THREE.HemisphereLight('#f6f4ee', '#a99c86', 1.0);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff4e0', 2.4);
  sun.castShadow = true;
  const initShadow = QUALITY[quality].shadowMap;
  sun.shadow.mapSize.set(initShadow, initShadow);
  sun.shadow.bias = -0.000003;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 6000;
  sun.shadow.radius = 1.65;
  scene.add(sun, sun.target);
  const atmosphere = new Atmosphere(renderer, scene, camera, sun, hemi, quality);

  // ------------------------------------------------------------ layers
  const terrainSketch = buildCoarseTerrain(world, ground);
  let massing: ReturnType<typeof buildBlocks> | null = buildBlocks(blocks);
  let roadSketch: ReturnType<typeof buildRoadSketch> | null = buildRoadSketch(roads, ground);
  scene.add(terrainSketch, massing, roadSketch);

  let terrain: Awaited<ReturnType<typeof buildTerrain>>;
  let boardwalk: Boardwalk | undefined;
  let infill: Awaited<ReturnType<typeof buildMissingWalks>>;
  let paving: Awaited<ReturnType<typeof buildPaving>> | undefined, parked: ParkedCars | undefined, driving: Driving | undefined;
  let streets: Awaited<ReturnType<typeof buildStreets>>;
  let transit: THREE.Group | undefined, waterfront: Waterfront | undefined, trams: Trams | undefined, boats: Boats | undefined, ferries: Ferries | undefined, clock: ColgateClock | undefined, katyn: KatynMemorial | undefined, pathFront: PathFront | undefined, promenade: Promenade | undefined, decks: THREE.Group | undefined, departures: DepartureSign | undefined, riders: Riders | undefined, backdrop: Backdrop | undefined, stations: ReturnType<typeof buildStations> | undefined;
  let roadNet: RoadNet, traffic: TrafficSim | undefined, labels: LabelLayer;
  let footprints: Footprints, land: Land, buildings: BuildingLayer, walk: WalkControls, ride: RideControls;
  let trees: TreeLayer | undefined, objects: StreetObjects | undefined, stops: ReturnType<typeof buildStops> | undefined;
  let lamps: Lamps | undefined, wildlife: Wildlife | undefined;
  let parcelLines: THREE.LineSegments;
  let colour: ColourMode = 'real';
  const HOME = world.meta.home;
  const goHome = () => jumpTo(HOME.x, HOME.y, HOME.distance, HOME.heading, HOME.pitch);

  // ------------------------------------------------------------ controls
  const controls = new MapControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.panSpeed = 1.15;
  controls.rotateSpeed = 0.9;
  controls.zoomSpeed = 1.15;
  controls.screenSpacePanning = false;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 8;
  controls.maxDistance = 9000;
  controls.zoomToCursor = true;
  function frame(x: number, y: number, dist: number, heading: number, pitch: number) {
    const h = (heading * Math.PI) / 180, p = (pitch * Math.PI) / 180;
    const target = new THREE.Vector3(x, ground(x, y), -y);
    const pos = target.clone().add(new THREE.Vector3(-Math.sin(h) * dist * Math.cos(p), dist * Math.sin(p), Math.cos(h) * dist * Math.cos(p)));
    // Centre shallow neighbourhood orbits on the elevation, leaving room
    // for the roofline. Raise both points equally to preserve orbit angles.
    const lift = Math.min(10.5, dist*.20) * THREE.MathUtils.smoothstep(dist, 12, 30)
      * (1-THREE.MathUtils.smoothstep(dist, 58, 80)) * (1-THREE.MathUtils.smoothstep(pitch, 18, 26));
    target.y += lift;
    pos.y += lift;
    return { target, pos };
  }
  let anim: { t0: number; dur: number; fromPos: THREE.Vector3; fromTgt: THREE.Vector3; toPos: THREE.Vector3; toTgt: THREE.Vector3 } | null = null;
  function flyTo(x: number, y: number, dist = 400, heading?: number, pitch = 40, dur = 1400) {
    if (isStreet(mode)) setMode('atlas');
    if (heading == null) {
      const d = camera.position.clone().sub(controls.target);
      heading = (Math.atan2(-d.x, d.z) * 180) / Math.PI;
    }
    const f = frame(x, y, dist, heading, pitch);
    anim = { t0: performance.now(), dur, fromPos: camera.position.clone(), fromTgt: controls.target.clone(), toPos: f.pos, toTgt: f.target };
  }
  function jumpTo(x: number, y: number, dist: number, heading: number, pitch: number) {
    anim = null; // an instant jump cancels any fly-to still in progress
    const f = frame(x, y, dist, heading, pitch);
    camera.position.copy(f.pos);
    controls.target.copy(f.target);
    controls.update();
  }

  // ------------------------------------------------------------ labels
  function buildLabels() {
    const specs: LabelSpec[] = [];
    for (const n of world.places.neighborhoods) specs.push({ text: n.name, cls: 'nbhd', x: n.x, y: n.g + 40, z: -n.y, priority: 100, maxDist: 9000, layer: 'landmarks' });
    world.transit.stations.forEach((s, i) => {
      specs.push({ text: `${s.name}${{ path: ' PATH', light_rail: ' Light Rail', ferry: /Ferry/.test(s.name) ? '' : ' ferry' }[s.mode ?? 'light_rail']}`, cls: 'stn', x: s.x, y: s.g + 13, z: -s.y, priority: 80, maxDist: 2600, layer: 'transit', fill: MODE_COLOUR[s.mode ?? 'light_rail'], onClick: () => select({ kind: 'station', index: i, f: s }, true) });
    });
    const CAT_STYLE: Record<string, [number, number, string]> = {
      civic: [62, 2600, '#a8442a'], library: [62, 2600, '#a8442a'], museum: [64, 3200, '#7a4a8a'], culture: [58, 2200, '#7a4a8a'], historic: [50, 1800, '#8a6d2a'],
      park: [52, 2400, '#5a8a3a'], school: [42, 1500, '#2f5d8a'], worship: [36, 1200, '#6a6a6a'], tourism: [40, 1500, '#7a4a8a'], business: [8, 250, '#b07a3a'], amenity: [10, 420, '#888'],
    };
    world.places.pois.forEach((p, i) => {
      const st = CAT_STYLE[p.cat] || CAT_STYLE.amenity;
      if (!p.landmark && p.cat !== 'business') return;
      specs.push({ text: p.name, cls: 'poi', dot: st[2], x: p.x, y: p.g + (p.id === world.places.clock?.id ? 30 : p.id === world.places.landmarks?.katyn?.id ? 11 : 8), z: -p.y, priority: st[0], maxDist: st[1], minDist: p.cat === 'business' ? 55 : 0, layer: 'landmarks', onClick: () => select({ kind: 'poi', index: i, f: p }, true) });
    });
    labels = new LabelLayer($('#labels'), specs);
  }

  // ------------------------------------------------------------ layer toggles
  const layerState: Record<LayerKey, boolean> = { people: true, cars: true, objects: true, buildings: true, parcels: false, streets: true, bike: true, trees: true, parks: true, transit: true, landmarks: true, boats: true, skyline: true };
  function renderLayers() {
    const n = world.meta.counts;
    const LAYERS: { key: LayerKey; name: string; sw: string; count: number | undefined }[] = [
      { key: 'buildings', name: 'Buildings', sw: '#e6d3b3', count: n.buildings },
      { key: 'parcels', name: 'Tax lots', sw: '#8c6a48', count: n.parcels },
      { key: 'streets', name: 'Streets & sidewalks', sw: '#b5aea2', count: n.roads + n.sidewalks + n.crossings + n.paths },
      { key: 'bike', name: 'Bike lanes & cycleways', sw: '#3f9a5d', count: n.roadsWithBikeFacility + n.cycleways },
      { key: 'parks', name: 'Parks, piers & water', sw: LANDCOVER_COLORS.park, count: n.landcover },
      { key: 'landmarks', name: 'Landmarks & names', sw: '#a8442a', count: labels ? world.places.pois.filter((p) => p.landmark).length + world.places.neighborhoods.length : undefined },
      // Listed only once the bake has data for them.
      ...(n.trees ? [{ key: 'trees' as const, name: 'Trees', sw: '#7d9b58', count: n.trees }] : []),
      ...(n.stops ? [{ key: 'transit' as const, name: 'Transit', sw: RAIL_COLOUR, count: n.stops }] : []),
      ...(n.objects ? [{ key: 'objects' as const, name: 'Street objects', sw: '#356277', count: n.objects }] : []),
      ...(world.life ? [{ key: 'people' as const, name: 'People, animals & robots (illustrative)', sw: '#b5652f', count: undefined }] : []),
      ...(STREET_DETAIL ? [{ key: 'cars' as const, name: 'Cars (illustrative)', sw: '#5c6166', count: undefined }] : []),
      ...(n.docks ? [{ key: 'boats' as const, name: 'Boats & ferries (illustrative)', sw: '#1f5fa8', count: undefined }] : []),
      ...(n.skyline ? [{ key: 'skyline' as const, name: 'Skyline and Statue of Liberty', sw: '#8fa6b2', count: undefined }] : []),
    ];
    $('#layer-list').innerHTML = LAYERS.map((l) => `<label class="layer"><input type="checkbox" data-layer="${l.key}" ${layerState[l.key] ? 'checked' : ''}/><span class="sw" style="background:${l.sw}"></span><span class="name">${l.name}</span><span class="count">${l.count?.toLocaleString() ?? '…'}</span></label>`).join('');
  }
  renderLayers();
  function applyLayers() {
    if (infill) infill.mesh.visible = layerState.streets;
    if (paving) paving.mesh.visible = layerState.streets;
    for (const m of boardwalk?.meshes ?? []) m.visible = layerState.streets;
    // made-up cars would hide the curbs, and seem to say where you may park
    if (parked) { parked.group.visible = layerState.cars && layerState.streets && !parking.curbs?.on; parked.refresh(); }
    if (parking.curbs?.mesh) parking.curbs.mesh.visible = parking.curbs.on && layerState.streets;
    if (driving) driving.group.visible = layerState.cars && layerState.streets && mode !== 'xray';
    (massing ?? buildings.group).visible = layerState.buildings;
    (roadSketch ?? streets.streets).visible = layerState.streets;
    if (parcelLines) parcelLines.visible = layerState.parcels;
    else if (layerState.parcels) void ensureParcels();
    if (streets) streets.bike.visible = layerState.bike;
    if (trees) trees.group.visible = layerState.trees;
    if (transit) transit.visible = layerState.transit;
    if (stations) stations.group.visible = layerState.transit;
    // a hidden layer does not take the deck from under your feet
    if (trams) trams.group.visible = layerState.transit || passenger.aboard?.carrier === trams;
    if (boats) boats.group.visible = layerState.boats;
    if (ferries) ferries.group.visible = layerState.boats || passenger.aboard?.carrier === ferries;
    for (const q of [clock, katyn, pathFront, promenade]) if (q) q.group.visible = layerState.buildings;
    if (monument) monument.visible = layerState.buildings;
    if (decks) decks.visible = layerState.buildings;
    if (departures) departures.group.visible = layerState.buildings;
    for (const b of eventBoards?.boards ?? []) b.group.visible = b.spec.landmark ? layerState.buildings : layerState.objects;
    if (fences) fences.group.visible = layerState.parks;
    showGarages();
    if (stops) { stops.group.visible = layerState.transit; }
    if (labels) {
      labels.hiddenLayers.clear();
      if (!layerState.landmarks) labels.hiddenLayers.add('landmarks');
      if (!layerState.transit) labels.hiddenLayers.add('transit');
    }
    document.querySelectorAll<HTMLInputElement>('[data-layer]').forEach((el) => (el.checked = layerState[el.dataset.layer as LayerKey]));
  }
  function setLayer(k: LayerKey, on: boolean) {
    layerState[k] = on;
    if (k === 'parks') terrain?.repaint({ parks: on, water: on });
    applyLayers();
    updateHash();
  }
  $('#layer-list').addEventListener('change', event => {
    const el = event.target as HTMLInputElement;
    if (el.dataset.layer) setLayer(el.dataset.layer as LayerKey, el.checked);
  });

  // ------------------------------------------------------------ collapsible panels (keep Date/time and Tour above the fold)
  document.querySelectorAll<HTMLElement>('#sidebar .panel').forEach((panel) => {
    const h2 = panel.querySelector('h2')!;
    const btn = document.createElement('button');
    btn.className = 'ptoggle';
    btn.type = 'button';
    while (h2.firstChild) btn.appendChild(h2.firstChild);
    const chev = document.createElement('span'); chev.className = 'chev'; chev.textContent = '▼'; chev.setAttribute('aria-hidden', 'true');
    btn.appendChild(chev);
    h2.appendChild(btn);
    const sync = () => btn.setAttribute('aria-expanded', String(!panel.classList.contains('collapsed')));
    btn.addEventListener('click', () => { panel.classList.toggle('collapsed'); sync(); });
    sync();
  });

  // ------------------------------------------------------------ colour modes & legend
  function legend(m: ColourMode) {
    const rows = (o: Record<string, { label: string; color: string }>) => Object.values(o).map((v) => `<div class="legend-row"><i style="background:${v.color}"></i>${v.label}</div>`).join('');
    const rampRow = (r: { from: number; to: number; stops: string[] }, unit: string) => `<div class="legend-ramp" style="background:linear-gradient(90deg,${r.stops.join(',')})"></div><div class="legend-ends"><span>${r.from}${unit}</span><span>${r.to}${unit}+</span></div>`;
    let html = '';
    if (m === 'real') html = '<p class="fine">Fronts are drawn from recorded facts where there are any: wall material and storeys from tax records and historic surveys, shop names from OpenStreetMap. Colours, windows, doors, stoops, cornices, signs and street lamps are illustrative, and so are the dates trees change through the year. Select a building to see what is known.</p>';
    if (m === 'plain') html = '<p class="fine">Plain blocks: OpenStreetMap footprints raised to lidar heights, with steps where a roof has clear levels.</p>';
    if (m === 'use') html = rows(USE_COLOURS);
    if (m === 'provenance') {
      const c = world.meta.counts;
      html = rows(PROV_COLOURS) + `<p class="fine">${c.buildingsMeasuredHeight.toLocaleString()} measured · ${c.buildingsEstimatedHeight.toLocaleString()} estimated · ${c.buildingsVerified} verified</p>`;
    }
    if (m === 'age') html = rampRow(AGE_RAMP, '') + '<div class="legend-row"><i style="background:#d9d6cf"></i>No year on record</div><p class="fine">Year built from New Jersey tax records. One year covers a whole tax lot.</p>';
    if (m === 'height') html = rampRow(HEIGHT_RAMP, ' m') + '<p class="fine">Square-root scale, so low blocks and tall towers both read.</p>';
    html += `<div style="margin-top:8px;border-top:1px solid var(--rule);padding-top:8px">${STREET_LEGEND.map(([l, c]) => `<div class="legend-row"><i style="background:${c}"></i>${l}</div>`).join('')}${world.meta.counts.stops ? `<div class="legend-row"><i style="background:${RAIL_COLOUR}"></i>Rail</div>` : ''}<div class="legend-row"><i style="background:${LANDCOVER_COLORS.park}"></i>Park / open space</div><div class="legend-row"><i style="background:${LANDCOVER_COLORS.pier}"></i>Pier</div><div class="legend-row"><i style="background:${LANDCOVER_COLORS.water}"></i>Water</div></div>`;
    $('#legend').innerHTML = html;
  }
  function showGarages() { for (const g of garages) g.group.visible = layerState.buildings && !!buildings?.realistic; }
  function applyLook() {
    const real = !!buildings?.realistic;
    showGarages();
    // The ground ends 350 m past the area, so the map view keeps its plain sky.
    atmosphere.setRealistic(real && isStreet(mode));
    terrain?.setGround(real && terrain.aerialReady());
    if (terrain) waterfront?.setLook(real, terrain.mesh.material as THREE.Material);
    backdrop?.setLook(real);
    streets?.setRealistic(real);
    infill?.setRealistic(real);
    paving?.setRealistic(real);
    boardwalk?.setRealistic(real);
    buildings?.facades.setStreet(isStreet(mode));
    trees?.setRealistic(real);
  }
  function setColour(m: ColourMode) {
    colour = m;
    buildings?.recolour(m);
    document.querySelectorAll<HTMLButtonElement>('[data-colour]').forEach((b) => b.classList.toggle('active', b.dataset.colour === m));
    legend(m);
    applyLook();
  }
  document.querySelectorAll<HTMLButtonElement>('[data-colour]').forEach((b) => b.addEventListener('click', () => setColour(b.dataset.colour as ColourMode)));

  // ------------------------------------------------------------ sun & shadows
  // the date drives the sun; the month and weekday also drive simulated traffic
  let season: Season | null = 'equinox';
  let month = 9, day = 22; // 1-12, day of month
  let dow = 2; // 0 = Monday
  const defaultMinutes = 10 * 60 + 30; // morning light on the waterfront
  let minutes = defaultMinutes, year = 2026;
  const sunDir = new THREE.Vector3(0, 1, 0);
  const monthSel = $<HTMLSelectElement>('#month'), dowSel = $<HTMLSelectElement>('#dow');
  monthSel.innerHTML = MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
  dowSel.innerHTML = DAYS.map((d, i) => `<option value="${i}">${d}</option>`).join('');
  function updateSun() {
    const { lat, lon } = world.meta.origin;
    const sp = solarPositionOn(lat, lon, month, day, minutes, year);
    sunDir.set(...solarDirection(sp.azimuth, sp.elevation));
    const mp = moonPositionOn(lat, lon, month, day, minutes, year), aim = (az: number, el: number) => new THREE.Vector3().setFromSphericalCoords(1, (90 - el) * Math.PI / 180, (180 - az) * Math.PI / 180);
    atmosphere.setMoon(aim(mp.azimuth, mp.elevation), mp.lit, aim(sp.azimuth, sp.elevation));
    atmosphere.setSun(sunDir, sp.elevation);
    trees?.setDate(month, day);
    lawn(dayOfYear(month, day), ENV.uLawn.value);
    const up = sp.elevation > 0;
    $('#time-label').textContent = formatTime(minutes);
    const dateLabel = season ? SEASONS[season].label : `${MONTHS[month - 1]} ${day}`;
    $('#sun-readout').textContent = up
      ? `${dateLabel}: sun ${sp.elevation.toFixed(1)}° above horizon, azimuth ${sp.azimuth.toFixed(0)}° · ${sp.tz}`
      : `${dateLabel}: sun below the horizon (${sp.elevation.toFixed(1)}°) · ${sp.tz}`;
    monthSel.value = String(month);
    dowSel.value = String(dow);
    document.querySelectorAll<HTMLButtonElement>('[data-season]').forEach((x) => x.classList.toggle('active', x.dataset.season === season));
    if (!traffic) return;
    traffic.minutes = minutes; traffic.month = month - 1; traffic.day = dow;
    updateTrafficReadout();
  }
  $<HTMLInputElement>('#time').addEventListener('input', (e) => { ownTime(); minutes = +(e.target as HTMLInputElement).value; updateSun(); });
  $<HTMLInputElement>('#time').addEventListener('change', () => updateHash());
  /** Season buttons and window.ob.setSun share this, so the sun position always uses the season's month and day. */
  function setSeason(s: Season) {
    season = s;
    month = SEASONS[s].month; day = SEASONS[s].day;
    updateSun();
    updateHash();
  }
  document.querySelectorAll<HTMLButtonElement>('[data-season]').forEach((b) => b.addEventListener('click', () => { ownTime(); setSeason(b.dataset.season as Season); }));
  monthSel.addEventListener('change', () => { ownTime(); month = +monthSel.value; day = 15; season = null; updateSun(); updateHash(); });
  dowSel.addEventListener('change', () => { ownTime(); dow = +dowSel.value; updateSun(); updateHash(); });
  $<HTMLInputElement>('#shadows').addEventListener('change', (e) => { sun.castShadow = (e.target as HTMLInputElement).checked; });

  // ------------------------------------------------------------ right now: the real date, time and weather
  let rightNow: RightNow | null = null;
  const parking: { curbs: Curbs | null } = { curbs: null };
  let before: { m: Moment; season: Season | null; weather: Weather; sky: Partial<Sky> } | null = null; // what was set by hand
  function showTime(m: Moment, s: Season | null) {
    ({ year, month, day, dow, minutes } = m); season = s;
    $<HTMLInputElement>('#time').value = String(minutes);
    updateSun();
  }
  /** Setting a time or weather yourself turns "right now" off, and keeps what you set. */
  function ownTime() { if (rightNow?.on) { rightNow.stop(true); year = 2026; before = null; } }

  // ------------------------------------------------------------ weather & quality
  let sky: Partial<Sky> = {};
  const WINDS: [string, number][] = [['Calm', 0], ['Breezy', 6], ['Strong', 13]];
  const NAMES: Record<Strength, Record<'rain' | 'snow', string>> = { light: { rain: 'Light rain', snow: 'Light snow' }, steady: { rain: 'Rain', snow: 'Snow' }, heavy: { rain: 'Heavy rain', snow: 'Heavy snow' } };
  function setWeather(w: Weather, more: Partial<Sky> = {}) {
    sky = more;
    atmosphere.setWeather(w, more);
    const falls = w === 'rain' || w === 'snow', c = atmosphere.conditions;
    $('#strength').hidden = !falls; $('#thunder-row').hidden = w !== 'rain'; $('#lying-row').hidden = w === 'snow';
    document.querySelectorAll<HTMLButtonElement>('[data-strength]').forEach((b) => b.classList.toggle('active', b.dataset.strength === c.strength));
    document.querySelectorAll<HTMLButtonElement>('[data-wind]').forEach((b) => b.classList.toggle('active', +b.dataset.wind! === WINDS.reduce((a, q) => Math.abs(q[1] - c.wind) < Math.abs(a - c.wind) ? q[1] : a, 0)));
    $<HTMLInputElement>('#thunder').checked = c.thunder; $<HTMLInputElement>('#lying').checked = (c.lying ?? 0) > .3;
    document.querySelectorAll<HTMLButtonElement>('[data-weather]').forEach((b) => b.classList.toggle('active', b.dataset.weather === w));
    const P = { ...atmosphere.preset, label: falls ? NAMES[c.strength][w] : WEATHER[w].label };
    $('#weather-readout').textContent = `${P.label}. Road grip ${Math.round(P.grip * 100)}% of dry${P.grip < 1 ? ': bikes and cars brake later and slide in turns' : ''}. ${rightNow?.on ? 'Matched to the latest reading nearby.' : 'Weather is a simulation, not a forecast.'}`;
    $('#shadow-note').hidden = w === 'clear';
    $('#weather-sum').textContent = P.label;
    updateHash();
  }
  /** Moves the camera to the street nearest the home view, with what is only drawn up close; returns the way back. */
  function standOnStreet() {
    buildings?.facades.setStreet(true);
    const near = roadNet.nearest(HOME.x, HOME.y, 300, (s) => s.drive), at = camera.position.clone(), turn = camera.quaternion.clone();
    if (near) {
      const { px: x, py: y, seg } = near;
      camera.position.set(x, ground(x, y) + 1.7, -y);
      camera.lookAt(x + seg.hx * 30, ground(x, y) + 3, -(y + seg.hy * 30));
      trees?.updateLod(camera.position, true);
      parked?.update(camera.position);
      objects?.update(camera.position, true, 1.7); lamps?.update(camera.position, true);
      people?.update(0.02, camera, x, y, 720, true, null);
      camera.updateMatrixWorld();
    }
    return () => { buildings?.facades.setStreet(isStreet(mode)); camera.position.copy(at); camera.quaternion.copy(turn); camera.updateMatrixWorld(); };
  }
  // Quality follows the device until someone picks a level or opens a link that names one.
  let picked = Object.hasOwn(QUALITY, requested), scale = 1, loaded = false, rehearsal = 0;
  const pace = new Pace(renderer.getContext(), () => {
    if (picked) return false;
    const q = atmosphere.quality;
    if (q === 'low') { if (scale < .72) return false; scale -= .15; }
    if (q === 'high') toast('Drawing at a lower quality to keep up with this device. Change it under Weather.');
    setQuality(q === 'high' ? 'medium' : 'low', scale);
    if (q === 'high' && !isStreet(mode)) void atmosphere.prewarm(standOnStreet); // its shaders were made for the higher level
    return true;
  });
  function setQuality(q: Quality, size = 1) {
    scale = size;
    atmosphere.setQuality(q, size);
    if (traffic) traffic.cap = QUALITY[q].traffic;
    if (people) { people.cap = PEOPLE_CAP[q]; people.range = PEOPLE_RANGE[q]; }
    if (trees) { trees.quality = q; trees.refresh(); }
    if (parked) { parked.quality = q; parked.refresh(); }
    if (driving) driving.quality = q;
    document.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((b) => b.classList.toggle('active', b.dataset.quality === q));
    updateHash();
  }
  document.querySelectorAll<HTMLButtonElement>('[data-weather]').forEach((b) => b.addEventListener('click', () => { ownTime(); const k = b.dataset.weather as Weather, { lying, ...rest } = sky, keep = k === 'rain' ? rest : { ...rest, thunder: false }; setWeather(k, k === 'snow' ? keep : sky.lying ? { ...keep, lying: 1 } : keep); }));
  const retouch = (more: Partial<Sky>) => { ownTime(); const { lying, ...keep } = { ...sky, ...more }; setWeather(atmosphere.weather, lying ? { ...keep, lying } : keep); };
  document.querySelectorAll<HTMLButtonElement>('[data-strength]').forEach((b) => b.addEventListener('click', () => retouch({ strength: b.dataset.strength as Strength })));
  document.querySelectorAll<HTMLButtonElement>('[data-wind]').forEach((b) => b.addEventListener('click', () => retouch({ wind: +b.dataset.wind!, from: 270 })));
  $<HTMLInputElement>('#thunder').addEventListener('change', (e) => retouch({ thunder: (e.target as HTMLInputElement).checked }));
  $<HTMLInputElement>('#lying').addEventListener('change', (e) => retouch({ lying: (e.target as HTMLInputElement).checked ? 1 : 0 }));
  document.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((b) => b.addEventListener('click', () => { picked = true; setQuality(b.dataset.quality as Quality); pace.settle(); }));
  $('#shadow-clear').addEventListener('click', (e) => { e.preventDefault(); ownTime(); setWeather('clear'); });

  // ------------------------------------------------------------ traffic readout
  function updateTrafficReadout() {
    if (!traffic) return;
    const f = traffic.factor();
    const st = traffic.stats();
    $('#traffic-sum').textContent = traffic.enabled ? traffic.levelLabel(f) : 'off';
    $('#traffic-readout').innerHTML = `<b>${traffic.levelLabel(f)}</b> · ${DAYS[dow]} ${formatTime(minutes)}, ${MONTHS[month - 1]}: ${f.toFixed(2)}× an average hour
      <div class="meter"><i style="width:${Math.min(100, (f / 2) * 100).toFixed(0)}%"></i></div>
      ${traffic.enabled ? `${st.shown} vehicles shown near the view${st.expected > st.cap ? ` (capped at ${st.cap}; about ${st.expected} expected)` : ''}.` : 'Traffic hidden.'}<br>${esc(traffic.basis())}`;
  }
  $<HTMLInputElement>('#traffic-on').addEventListener('change', (e) => { if (!traffic) return; traffic.enabled = (e.target as HTMLInputElement).checked; if (!traffic.enabled) traffic.clear(); updateTrafficReadout(); });

  // ------------------------------------------------------------ modes
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => (b.hidden = !CONFIG.modes.includes(b.dataset.mode as Mode)));
  document.body.classList.toggle('no-travel', !CONFIG.modes.some((m) => m !== 'atlas' && m !== 'xray'));
  let mode: Mode = 'atlas';
  let preXray: { colour: ColourMode; parcels: boolean } | null = null;
  /** The keys you need first; everything else is behind the "?" button (or the ? key). */
  const HELP: Record<'walk' | RideKind, [string, string]> = {
    walk: ['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk · <kbd>Shift</kbd> 3× speed · drag to look · <kbd>Esc</kbd> atlas',
      '<kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd> also move · <kbd>F</kbd> open the nearest menu · <kbd>Z</kbd> open the home you face on Zillow · <kbd>B</kbd> board at a stop · <kbd>H</kbd> history walk · <kbd>M</kbd> map size · <kbd>I</kbd> inspect the centre of the view · <kbd>N</kbd> leave a note'],
    bike: ['<kbd>W</kbd>/<kbd>S</kbd> pedal, brake · <kbd>A</kbd>/<kbd>D</kbd> steer · <kbd>Shift</kbd> 3× speed · <kbd>Esc</kbd> atlas',
      '<kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd> also ride · <kbd>Space</kbd> hop · <kbd>J</kbd> jet pack · <kbd>V</kbd> first person · <kbd>R</kbd> back to street · <kbd>F</kbd> nearest menu · <kbd>M</kbd> map size · drag to look'],
    drive: ['<kbd>W</kbd>/<kbd>S</kbd> go, brake · <kbd>A</kbd>/<kbd>D</kbd> steer · <kbd>Esc</kbd> atlas',
      '<kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd> also drive · hold <kbd>S</kbd> to reverse · <kbd>J</kbd> jet pack · <kbd>V</kbd> first person · <kbd>R</kbd> back to street · drag to look'],
    jet: ['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> fly · <kbd>Space</kbd>/<kbd>Q</kbd> up, down · <kbd>Shift</kbd> 3× speed · <kbd>Esc</kbd> atlas',
      '<kbd>V</kbd> first person · drag or <kbd>←</kbd><kbd>→</kbd> to turn · <kbd>J</kbd> drop straight down (lands on street, ground or roof) · <kbd>F</kbd> nearest menu · <kbd>M</kbd> map size'],
  };
  let helpOpen = false;
  function renderHelp() {
    if (!isStreet(mode)) return;
    const [short, full] = HELP[mode as 'walk' | RideKind];
    $(mode === 'walk' ? '#walk-help' : '#ride-help').innerHTML = `${helpOpen ? `<div class="help-more">${full}</div>` : ''}<div class="help-row"><span>${short}</span><button type="button" class="help-toggle" aria-expanded="${helpOpen}" aria-label="${helpOpen ? 'Hide' : 'Show'} all keys" title="All keys (?)">?</button></div>`;
  }
  function toggleHelp() { helpOpen = !helpOpen; renderHelp(); }
  for (const id of ['#walk-help', '#ride-help']) $(id).addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('.help-toggle')) toggleHelp();
  });
  const touch = setupTouch();
  $('#hop').addEventListener('pointerdown', () => ride.bunnyHop());
  let toldFast = false;
  function syncModeUi() {
    walk.resetDrag();
    ride.resetDrag();
    touch.sync(mode, isStreet(mode));
    if (!toldFast && (mode === 'walk' || mode === 'jet') && document.body.classList.contains('touch')) { toldFast = true; toast('Push the stick past its rim to go 3× faster'); }
    document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
    document.body.classList.toggle('walk', mode === 'walk');
    document.body.classList.toggle('ride', isRide(mode));
    $('#walk-help').hidden = mode !== 'walk';
    $('#ride-help').hidden = !isRide(mode);
    $('#ride-hud').hidden = !isRide(mode);
    renderHelp();
    updateHash();
  }
  function streetFocus(): [number, number, number] {
    if (mode === 'walk') return [camera.position.x, -camera.position.z, walk.heading()];
    if (isRide(mode)) return [ride.x, ride.y, ride.headingDeg()];
    const t = controls.target;
    const d = camera.position.clone().sub(t);
    return [t.x, -t.z, (Math.atan2(-d.x, d.z) * 180) / Math.PI];
  }
  let toastTimer = 0;
  function toast(msg: string) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (t.hidden = true), 4500);
  }
  type Start = [number, number, number, number?];
  /**
   * The nearest street, sidewalk or path to stand on, facing (x, y). Used when the wanted spot is inside
   * a building's outline, in the water or outside the model.
   */
  function standNear(x: number, y: number): Start | null {
    const spot = (s: Seg): [number, number] => {
      const d = Math.max(0, Math.min(s.len, (x - s.ax) * s.hx + (y - s.ay) * s.hy));
      return [s.ax + s.hx * d, s.ay + s.hy * d];
    };
    const open = (s: Seg) => {
      const r = world.roads[s.ri], [px, py] = spot(s);
      return !r.tunnel && r.hw !== 'service' && standable(px, py);
    };
    const n = roadNet.nearest(x, y, 60, open) ?? roadNet.nearest(x, y, 800, open);
    if (!n) return null;
    return [n.px, n.py, (Math.atan2(x - n.px, y - n.py) * 180) / Math.PI];
  }
  /** A spot on a street with a clear view of building bi, far enough back to take in a good part of it. */
  function standFacing(bi: number): Start | null {
    const f = world.buildings[bi], [x, y] = f.c, want = THREE.MathUtils.clamp(f.h * 0.6, 12, 90);
    let best: Start | null = null, bestScore = Infinity;
    for (const s of roadNet.segs) {
      const r = world.roads[s.ri];
      if (r.tunnel || r.hw === 'service' || Math.hypot(s.ax - x, s.ay - y) > 260 + s.len) continue;
      for (let d = 0; d <= s.len; d += 6) {
        const px = s.ax + s.hx * d, py = s.ay + s.hy * d, far = Math.hypot(x - px, y - py);
        if (far > 260 || far < 5 || Math.abs(far - want) > bestScore + 80 || !standable(px, py)) continue;
        // walk the sight line until it meets this building, or something in front of it
        let gap = 0, hit = -1;
        while (gap < far && (hit = footprints.at(px + ((x - px) * gap) / far, py + ((y - py) * gap) / far)) < 0) gap += 1.5;
        if (gap < far && hit !== bi) continue;
        const score = Math.abs(gap - want) + (r.kind === 'road' ? 0 : 3);
        if (score >= bestScore) continue;
        bestScore = score;
        best = [px, py, (Math.atan2(x - px, y - py) * 180) / Math.PI, THREE.MathUtils.clamp(Math.atan2(f.h * 0.4, Math.max(6, gap)), 0.02, 0.3)];
      }
    }
    return best;
  }
  const standable = (x: number, y: number) => !footprints.inside(x, y) && !land.wet(x, y) && !land.outside(x, y) && !land.fenced(x, y);
  /** Walk to whatever is selected and look at it. */
  function walkTo(sel: Selection) {
    const [x, y] = selectionCentre(sel);
    if (sel.kind === 'road') {
      const c = sel.f.c, i = Math.min(Math.floor(c.length / 4) * 2, c.length - 4);
      return walkAt(x, y, (Math.atan2(c[i + 2] - c[i], c[i + 3] - c[i + 1]) * 180) / Math.PI);
    }
    if (sel.kind === 'landcover' && standable(x, y)) return walkAt(x, y, streetFocus()[2]);
    const at = (sel.kind === 'building' && standFacing(sel.index)) || standNear(x, y);
    if (at) walkAt(...at);
    else toast('No street or path near enough to walk to.');
  }
  /** Move to a spot picked on the corner map, or to the pavement in front of a shop, without leaving the current mode. */
  function goTo(x: number, y: number, front?: Front) {
    if (!isStreet(mode)) return;
    if (land.outside(x, y)) return toast('That is outside the model.');
    select(null);
    pace.settle();
    let heading = streetFocus()[2];
    if (mode === 'jet') {
      const height = ride.z;
      ride.start('jet', x, y, heading, false, true);
      ride.z = Math.max(ride.z, height);
      return;
    }
    let spot: [number, number] | null = null;
    if (front) for (const d of [7, 5, 3.5]) if (!spot && standable(front.x + front.nx * d, front.y + front.ny * d)) spot = [front.x + front.nx * d, front.y + front.ny * d];
    if (!spot && standable(x, y)) spot = [x, y];
    if (!spot) { const at = standNear(x, y); if (at) spot = [at[0], at[1]]; }
    if (!spot) return toast('No street or path near enough to go to.');
    if (front) heading = (Math.atan2(front.x - spot[0], front.y - spot[1]) * 180) / Math.PI;
    if (mode === 'walk') walk.start(spot[0], spot[1], heading);
    else if (!ride.start(mode as RideKind, spot[0], spot[1], heading, false, true)) toast(ride.lastError);
  }
  const minimap = new MiniMap(world, () => buildings!.facades.fronts, goTo);
  let eventBoards: EventBoards | null = null;
  let nearby: NearbyPlaces | null = null, lookout: Lookout | null = null;
  let fences: Fences | null = null, people: Pedestrians | null = null;
  const garages: Garage[] = [];
  let historyWalk: HistoryWalk | null = null, monument: THREE.Group | null = null;
  const passenger = new Passenger(() => walk, () => [trams, ferries].filter((c): c is NonNullable<typeof c> => !!c), {
    enterWalk: () => { if (mode !== 'walk') setMode('walk'); select(null); pace.settle(); },
    stepOff,
    changed: () => { pace.settle(); atmosphere.sheltered = passenger.aboard?.carrier.kind === 'light_rail'; applyLayers(); },
    toast,
  });
  /** Where a passenger stands after getting off: the platform beside the tram's doors, or dry land nearest the ferry. */
  function stepOff(halt: { x: number; y: number }, from: THREE.Object3D, kind: Carrier['kind']): [number, number, number] | null {
    if (land.outside(halt.x, halt.y)) return null;
    const bx = from.position.x, by = -from.position.z, a = from.rotation.y;
    const facing = (x: number, y: number) => (Math.atan2(x - bx, y - by) * 180) / Math.PI;
    if (kind === 'light_rail') for (const v of [2.4, 2.8, 3.3]) for (const u of [2.6, -2.6, 0]) for (const side of [-1, 1]) {
      const x = bx + u * Math.cos(a) - side * v * Math.sin(a), y = by + u * Math.sin(a) + side * v * Math.cos(a);
      if (world.transit.platforms.some((p) => inPolygon([p.c], x, y)) && standable(x, y)) return [x, y, 90 - ((a + side * Math.PI / 2) * 180) / Math.PI];
    }
    for (let r = 0; r <= 60; r += 1.5) for (let k = 0, n = Math.max(1, Math.round(r * 2)); k < n; k++) {
      const x = halt.x + r * Math.cos((k / n) * Math.PI * 2), y = halt.y + r * Math.sin((k / n) * Math.PI * 2);
      if (standable(x, y)) return [x, y, facing(x, y)];
    }
    return null;
  }
  let pendingStart: Start | undefined;
  let pendingMode = hash.get('mode') as Mode | null;
  function setMode(m: Mode, start?: Start) {
    if (!CONFIG.modes.includes(m)) return;
    pace.settle();
    if (m === 'xray') void ensureParcels();
    if (!buildings && m !== 'atlas') {
      pendingStart = start;
      pendingMode = m;
      toast('This mode will open when buildings are ready.');
      return;
    }
    pendingMode = null;
    if (m === mode) return;
    const afloat = !!passenger.aboard && land.outside(camera.position.x, -camera.position.z);
    if (afloat && isStreet(m)) { toast('Too far out: wait until you are back inside the model.'); syncModeUi(); return; }
    const prev = mode;
    ($('#search-results') as HTMLElement).hidden = true; // never leave a search dropdown over the view
    let [fx, fy, fh, look] = start ?? streetFocus();
    if (m === 'walk' && !standable(fx, fy)) {
      const at = standNear(fx, fy);
      if (at) [fx, fy] = at;
    }
    // bike and car need a street: refuse rather than start off the network
    if ((m === 'bike' || m === 'drive') && !(isRide(prev) && ride.enabled) && !ride.canStart(m, fx, fy)) {
      toast(`No ${m === 'drive' ? 'street' : 'street or path'} within 250 m of the view centre: move closer to a street to ${m === 'drive' ? 'drive' : 'ride'}.`);
      syncModeUi();
      return;
    }
    mode = m;
    camera.fov = m === 'walk' ? (mobile ? 70 : 62) : m === 'bike' || m === 'drive' ? 56 : 42;
    camera.updateProjectionMatrix();
    if (prev === 'xray' && preXray) {
      buildings.setXray(false);
      trees?.setEmphasis(false);
      layerState.parcels = preXray.parcels;
      setColour(preXray.colour);
      preXray = null;
    }
    if (m === 'xray') {
      preXray = { colour: buildings.mode, parcels: layerState.parcels };
      buildings.setXray(true);
      trees?.setEmphasis(true);
      layerState.parcels = true;
      setColour('provenance');
    }
    applyLook();
    if (prev === 'walk') walk.enabled = false;
    if (isRide(prev) && !isRide(m)) ride.stop();
    if (isStreet(m)) {
      select(null);
      anim = null;
      controls.enabled = false;
      camera.near = 0.3;
      camera.updateProjectionMatrix();
      if (m === 'walk') { walk.enabled = true; walk.start(fx, fy, fh, look); }
      else if (!ride.start(m as RideKind, fx, fy, fh, false, isStreet(prev))) {
        // stay in the mode that was running rather than leave the rider in the air
        toast(ride.lastError);
        mode = isRide(prev) ? prev : 'atlas';
        if (mode === 'atlas') { controls.enabled = true; camera.near = 0.5; }
        camera.fov = mode === 'bike' ? 56 : 42;
        camera.updateProjectionMatrix();
      }
    } else if (isStreet(prev)) {
      controls.enabled = true;
      camera.near = 0.5;
      camera.updateProjectionMatrix();
      const ahead = [fx + Math.sin((fh * Math.PI) / 180) * 60, fy + Math.cos((fh * Math.PI) / 180) * 60];
      if (afloat) goHome(); else jumpTo(ahead[0], ahead[1], 320, fh, 38);
    }
    syncModeUi();
    applyLayers();
  }
  function rideAt(kind: RideKind, x: number, y: number, heading = 0) {
    setMode('atlas');
    jumpTo(x, y, 200, heading, 40);
    setMode(kind, [x, y, heading]);
  }
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    if (mode === 'atlas' && b.dataset.mode === 'atlas') {
      anim = null;
      goHome();
    }
    setMode(b.dataset.mode as Mode);
  }));
  function walkAt(x: number, y: number, heading?: number, look?: number) {
    setMode('atlas');
    jumpTo(x, y, 200, heading ?? 0, 40);
    setMode('walk', [x, y, heading ?? 0, look]);
  }

  // ------------------------------------------------------------ selection & inspector
  const idIndex = new Map<string, Selection>();
  let pendingSearch: string | null = null;
  let current: Selection | null = null;
  let hashReady = false; // do not rewrite the hash until the initial deep link has been applied
  /** Deep link: #select / mode / weather / view / time / month / day / dow / look / quality. */
  function updateHash() {
    if (!hashReady) return;
    const h = new URLSearchParams();
    if (current && current.kind !== 'curb') h.set('select', current.f.id);
    if (parking.curbs?.on) h.set('parking', '1');
    if (mode !== 'atlas') h.set('mode', mode);
    if (rightNow?.on) h.set('now', '1');
    else {
      if (atmosphere.weather !== 'clear') h.set('weather', atmosphere.weather);
      const { strength, wind, thunder, lying } = atmosphere.conditions, say = [strength === 'steady' || !WEATHER[atmosphere.weather].particles ? '' : strength, wind ? `wind${Math.round(wind)}` : '', thunder ? 'thunder' : '', lying ? 'snowy' : ''].filter(Boolean).join('.');
      if (say) h.set('sky', say);
    }
    if (mode === 'atlas' || mode === 'xray') {
      const t = controls.target, d = camera.position.clone().sub(t);
      const dist = d.length(), hd = (Math.atan2(-d.x, d.z) * 180) / Math.PI, pt = (Math.asin(Math.min(1, d.y / dist)) * 180) / Math.PI;
      h.set('view', [t.x, -t.z, dist, hd, pt].map((v) => v.toFixed(0)).join(','));
    }
    if (!rightNow?.on) {
      if (minutes !== defaultMinutes) h.set('time', String(minutes));
      if (season) { if (season !== 'equinox') h.set('season', season); }
      else { h.set('month', String(month)); h.set('day', String(day)); }
      if (dow !== 2) h.set('dow', String(dow));
    }
    if (colour !== 'real') h.set('look', colour);
    if (picked && atmosphere.quality !== defaultQuality) h.set('quality', atmosphere.quality);
    const str = h.toString();
    history.replaceState(null, '', str ? `#${str}` : location.pathname + location.search);
  }
  let viewHashTimer = 0;
  controls.addEventListener('end', () => { clearTimeout(viewHashTimer); viewHashTimer = window.setTimeout(updateHash, 300); });
  const selMarker = new THREE.Mesh(new THREE.RingGeometry(3, 4.2, 40), new THREE.MeshBasicMaterial({ color: '#c4502f', side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.9 }));
  selMarker.rotation.x = -Math.PI / 2;
  selMarker.renderOrder = 10;
  selMarker.visible = false;
  scene.add(selMarker);
  let selLine: THREE.Line | null = null;

  function select(sel: Selection | null, fly = false) {
    pendingSearch = null;
    current = sel;
    buildings?.select(sel?.kind === 'building' ? sel.index : -1);
    trees?.select(sel?.kind === 'tree' ? sel.index : -1);
    if (selLine) { scene.remove(selLine); selLine.geometry.dispose(); selLine = null; }
    selMarker.visible = false;
    const insp = $('#inspector');
    if (!sel) { insp.hidden = true; updateHash(); return; }
    const [cx, cy] = selectionCentre(sel);
    if (sel.kind === 'parcel' || sel.kind === 'road' || sel.kind === 'landcover' || sel.kind === 'fence' || sel.kind === 'curb') {
      const pts: number[] = [];
      const add = (ring: number[], closed: boolean) => {
        const r = pairs(ring);
        if (closed) r.push(r[0]);
        for (let i = 1; i < r.length; i++) for (const [x, y] of [r[i - 1], r[i]]) pts.push(x, ground(x, y) + 1.2, -y);
      };
      if (sel.kind === 'parcel') sel.f.rings.forEach((poly) => poly.forEach((ring) => add(ring, true)));
      else if (sel.kind === 'landcover') sel.f.rings.forEach((ring) => add(ring, true));
      else if (sel.kind === 'fence') sel.f.pieces.forEach((c) => add(c, false));
      else add(sel.f.c, false);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      selLine = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#c4502f', depthTest: false }));
      selLine.renderOrder = 10;
      scene.add(selLine);
    } else if (sel.kind !== 'building' && sel.kind !== 'tree') {
      selMarker.position.set(cx, ground(cx, cy) + 0.8, -cy);
      selMarker.visible = true;
    }
    $('#inspector-body').innerHTML = renderInspector(sel, world);
    addNoteAction();
    insp.hidden = false;
    insp.scrollTop = 0;
    updateHash();
    if (fly) {
      const dist = sel.kind === 'building' ? Math.max(140, sel.f.h * 6 + Math.sqrt(sel.f.footprintM2) * 4) : sel.kind === 'tree' ? 70 : sel.kind === 'road' ? 260 : 220;
      flyTo(cx, cy, dist, undefined, 42);
    }
  }
  $('#inspector-close').addEventListener('click', () => { select(null); });
  $('#inspector-body').addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const goto = t.closest<HTMLElement>('[data-goto]');
    if (goto) {
      e.preventDefault();
      const id = goto.dataset.goto!;
      if (id.startsWith('parcel-')) {
        setLayer('parcels', true);
        void ensureParcels().then(() => { if (layerState.parcels && goto.isConnected) api.select(id); });
      } else api.select(id);
      return;
    }
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (!act || !current) return;
    if (act === 'correct') openCorrection(current);
    if (act === 'walk') walkTo(current);
    if (act === 'copylink') navigator.clipboard?.writeText(location.href).catch(() => {});
  });
  $('#inspector-body').addEventListener('click', (e) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>('[data-copy]');
    if (c) { e.preventDefault(); navigator.clipboard?.writeText(c.dataset.copy!).then(() => (c.textContent = 'copied'), () => (c.textContent = 'select it to copy')); }
  });

  // picking
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let downAt: [number, number] | null = null, tapTimer = 0;
  canvas.addEventListener('pointerdown', e => {
    downAt = e.isPrimary ? [e.clientX, e.clientY] : null;
    if (!e.isPrimary) { clearTimeout(tapTimer); tapTimer = 0; }
  });
  canvas.addEventListener('pointercancel', () => { downAt = null; });
  canvas.addEventListener('pointerup', (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
    downAt = null;
    if (e.pointerType !== 'touch') { pick(e.clientX, e.clientY); return; }
    // Delay touch picking in both Atlas and street modes. A pinch or a
    // second tap must never leave a full-screen inspector over the map.
    if (tapTimer) { clearTimeout(tapTimer); tapTimer = 0; return; }
    const at = mode;
    tapTimer = window.setTimeout(() => { tapTimer = 0; if (mode === at) pick(e.clientX, e.clientY); }, 280);
  });
  const parcelGrid = new Map<number, number[]>();
  let parcelLoad: Promise<void> | undefined;
  function ensureParcels() {
    return parcelLoad ??= buildParcels().catch(error => {
      parcelLoad = undefined;
      console.warn(error);
      setLayer('parcels', false);
      toast('Could not load parcels. Enable the layer to retry.');
    });
  }
  async function buildParcels() {
    await loadFeatures(world, 'parcels');
    world.parcels.forEach((f, index) => idIndex.set(f.id, { kind: 'parcel', index, f }));
    world.parcels.forEach((p, i) => {
      const r = p.rings[0][0];
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (let k = 0; k < r.length; k += 2) { a = Math.min(a, r[k]); b = Math.min(b, r[k + 1]); c = Math.max(c, r[k]); d = Math.max(d, r[k + 1]); }
      for (let gx = Math.floor(a / 60); gx <= Math.floor(c / 60); gx++) for (let gy = Math.floor(b / 60); gy <= Math.floor(d / 60); gy++) {
        const k = gx * 100003 + gy;
        if (!parcelGrid.has(k)) parcelGrid.set(k, []);
        parcelGrid.get(k)!.push(i);
      }
    });
    parcelLines = buildParcelLines(world, ground);
    parcelLines.visible = layerState.parcels;
    scene.add(parcelLines);
  }
  const inRing = (r: number[], x: number, y: number) => { let ins = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; };
  const inRings = (rings: number[][], x: number, y: number) => inRing(rings[0], x, y) && !rings.slice(1).some((r) => inRing(r, x, y));
  function landcoverAt(x: number, y: number) {
    for (let i = world.landcover.length - 1; i >= 0; i--) if (inRings(world.landcover[i].rings, x, y)) return i;
    return -1;
  }
  function parcelAt(x: number, y: number) {
    for (const i of parcelGrid.get(Math.floor(x / 60) * 100003 + Math.floor(y / 60)) || [])
      if (world.parcels[i].rings.some((poly) => inRings(poly, x, y))) return i;
    return -1;
  }
  function pick(cx: number, cy: number, locate?: (point:THREE.Vector3|null,sel?:Selection)=>void) {
    if (!buildings) return;
    const rect = canvas.getBoundingClientRect();
    ndc.set(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const targets: THREE.Object3D[] = [];
    if (layerState.buildings) targets.push(...buildings.chunks.map((c) => c.mesh));
    if (trees && layerState.trees) targets.push(trees.crowns);
    if (stops && layerState.transit) targets.push(...stops.pickables);
    if (clock && layerState.buildings) targets.push(...clock.pickables);
    if (katyn && layerState.buildings) targets.push(...katyn.pickables);
    if (eventBoards) targets.push(...eventBoards.pickables.filter((p) => p.parent!.visible));
    if (fences && layerState.parks) targets.push(...fences.pickables);
    if (monument && layerState.buildings) targets.push(...monument.children);
    if (parking.curbs?.on && parking.curbs.mesh && layerState.streets) targets.push(parking.curbs.mesh);
    if (layerState.streets) targets.push(streets.streets);
    if (layerState.bike) targets.push(streets.bike);
    if (layerState.streets && infill) targets.push(infill.mesh);
    const hits = raycaster.intersectObjects(targets, false);
    const g = pickGround(raycaster.ray, ground);
    const groundDist = g ? g.distanceTo(raycaster.ray.origin) : Infinity;
    const hit = hits.find((h) => h.distance <= groundDist + 3);
    const choose=(sel:Selection|null)=>{
      if(locate)locate(hit?.point ?? g,sel??undefined);
      else select(sel);
    };
    // parcels win over streets/terrain when the parcel layer is on
    const preferParcel = layerState.parcels && (!hit || hit.object === streets.streets || hit.object === streets.bike);
    if (preferParcel && g) {
      const pi = parcelAt(g.x, -g.z);
      if (pi >= 0) return choose({ kind: 'parcel', index: pi, f: world.parcels[pi] });
    }
    if (!hit) {
      // the last one drawn is the one on top: a pier over the river, a playground in a park
      const li = g && layerState.parks ? landcoverAt(g.x, -g.z) : -1;
      return choose(li < 0 ? null : { kind: 'landcover', index: li, f: world.landcover[li] });
    }
    const o = hit.object;
    if (o.userData.layer === 'buildings') { const bi = buildings.hitToBuilding(hit); if (bi >= 0) return choose({ kind: 'building', index: bi, f: world.buildings[bi] }); }
    if (trees && o === trees.crowns && hit.instanceId != null) return choose({ kind: 'tree', index: hit.instanceId, f: world.trees[hit.instanceId] });
    if (o === parking.curbs?.mesh && hit.faceIndex != null) { const i = o.userData.curbOwner[hit.faceIndex]; return choose({ kind: 'curb', index: i, f: parking.curbs!.list[i] }); }
    if (o.userData.fence !== undefined) return choose({ kind: 'fence', index: o.userData.fence, f: world.fences[o.userData.fence] });
    if (o.userData.story !== undefined && historyWalk && !locate) { select(null); if (isStreet(mode)) historyWalk.open(o.userData.story); else void historyWalk.jump(o.userData.story); return; }
    if (o.userData.events && eventBoards && !locate) { select(null); $('#modal-body').innerHTML = eventBoards.html(o.userData.events, esc); $('#modal').hidden = false; return; }
    if (o.userData.poi) return choose(idIndex.get(o.userData.poi) ?? null);
    if (o.userData.layer === 'station') { const i = o.userData.index; return choose({ kind: 'station', index: i, f: world.transit.stations[i] }); }
    if (o.userData.layer === 'busstop' && hit.instanceId != null) return choose({ kind: 'busstop', index: hit.instanceId, f: world.transit.busStops[hit.instanceId] });
    if ((o === infill?.mesh || o === streets.streets || o === streets.bike) && hit.faceIndex != null) {
      const ri = (o.userData.faceOwner as Uint32Array)[hit.faceIndex];
      return choose({ kind: 'road', index: ri, f: world.roads[ri] });
    }
    choose(null);
  }


  function locateNote(selected=false):Pin {
    let point=camera.position.clone(), item:Selection|undefined;
    let place='Current viewpoint',target:string|undefined;
    const ray=camera.getWorldDirection(new THREE.Vector3());
    if(selected && current){
      item=current;
      const [x,y]=selectionCentre(item);
      point.set(x,ground(x,y),-y);
    }else{
      pick(innerWidth/2,innerHeight/2,(p,sel)=>{
        if(p && p.distanceTo(camera.position)<800){
          point.copy(p);item=sel;place='Center of view';
        }
      });
    }
    if(item){
      const f=item.f as {name?:string,address?:string,id:string};
      target=f.id;place=f.name||f.address||item.kind+' · '+target;
    }
    const [lon,lat]=toLonLat(world.meta,point.x,-point.z);
    return {place,mode,target,lat:+lat.toFixed(6),lon:+lon.toFixed(6),
      heading:(Math.round(Math.atan2(ray.x,-ray.z)*180/Math.PI)+360)%360,
      height:+(point.y-ground(point.x,-point.z)).toFixed(1)};
  }
  const notes=fieldNotes(()=>locateNote(),()=>{
    pick(innerWidth/2,innerHeight/2);
    if(!current)toast('Aim at a building, street or tree, or tap it directly.');
  },()=>isStreet(mode)&&!!$('#modal').hidden);
  function addNoteAction(){
    const b=document.createElement('button');
    b.className='note-selected';b.textContent='＋ Leave a note or photo';
    b.onclick=()=>notes.open(locateNote(true));
    const title=$('#inspector-body h2');
    if(title)title.after(b);else $('#inspector-body').prepend(b);
  }
  // ------------------------------------------------------------ correction & about modals
  const modal = $('#modal');
  const closeModal = () => (modal.hidden = true);
  $('#modal-close').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  function openCorrection(sel: Selection) {
    const t = correctionTemplate(sel, world);
    $('#modal-body').innerHTML = `
      <h2>Suggest a correction</h2>
      <p>Help get this block right. Edit the values you know are wrong, add a dated source (a photo, permit, assessor card, historic atlas or site visit), and either open an issue or save the JSON as a file in <code>corrections/</code> in a pull request. See <code>CONTRIBUTING.md</code>.</p>
      <div class="tabs"><button class="active" data-tab="json">Correction JSON</button><button data-tab="issue">Issue text</button></div>
      <pre id="corr-text">${esc(t.jsonText)}</pre>
      <div class="actions">
        <button class="btn" id="corr-copy">Copy</button>
        ${t.issueUrl ? `<a class="btn ghost" href="${esc(t.issueUrl)}" target="_blank" rel="noopener">Open GitHub issue</a>` : '<span class="fine">Repository URL not configured yet (src/config.ts) — copy the issue text instead.</span>'}
      </div>`;
    let which: 'json' | 'issue' = 'json';
    modal.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      which = b.dataset.tab as 'json' | 'issue';
      modal.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x === b));
      $('#corr-text').textContent = which === 'json' ? t.jsonText : t.issue;
    }));
    $('#corr-copy').addEventListener('click', () => {
      navigator.clipboard?.writeText(which === 'json' ? t.jsonText : t.issue).then(() => ($('#corr-copy').textContent = 'Copied'), () => ($('#corr-copy').textContent = 'Select & copy manually'));
    });
    modal.hidden = false;
  }
  let catalog: Catalog | null = null;
  $('#about-link').addEventListener('click', async (e) => {
    e.preventDefault();
    if (!catalog) catalog = await fetch(`${import.meta.env.BASE_URL}data/catalog.json`).then((r) => r.json()).catch(() => null);
    const c = world.meta.counts;
    $('#modal-body').innerHTML = `<div class="about">
      <h2>About ${esc(world.meta.name)}</h2>
      <p>A 3D model of ${esc(world.meta.place)} in ${esc(world.meta.municipality)}, ${esc(world.meta.state)}, built from public records. Every feature carries its source. <b>Measured</b> means read from a public dataset. <b>Estimated</b> means derived by a documented rule, such as a height from a storey count. <b>Community-verified</b> means a dated correction in <code>corrections/</code> was applied. Weather, trams, ferries and boats are simulations. The trams and ferries follow mapped tracks and routes, and you can ride them from their stops, but they run to no timetable, and the boats at the docks are made up.</p>
      <p>${c.buildings.toLocaleString()} buildings (${c.buildingsMeasuredHeight.toLocaleString()} with measured height, ${c.buildingsForReview} flagged for review) · ${c.parcels.toLocaleString()} tax lots · ${c.namedStreets} named streets. Lidar flown ${esc(world.meta.snapshots.lidar)}. Data baked ${esc(world.meta.built.slice(0, 10))}.</p>
      ${CONFIG.repoUrl ? `<p>The code, the data and the list of known gaps are <a href="${esc(CONFIG.repoUrl)}" target="_blank" rel="noopener">on GitHub</a>. Something wrong? Click it and choose <b>Suggest a correction</b>.</p>` : ''}
      <h3>Credits</h3>
      <p>A fork of <a href="https://github.com/citizenlee/openbrookline" target="_blank" rel="noopener">Open Brookline</a> (MIT), which was inspired by Open Cambridge. Riders, bicycle and jetpack adapted from Jetpack City © 2026 dannomayernotabot, with the Microsoft Rocketbox avatar © 2020 Microsoft. Drawn with three.js. All are <a href="${import.meta.env.BASE_URL}THIRD-PARTY-LICENSES.txt" target="_blank" rel="noopener">MIT licensed</a>.</p>
      ${CONFIG.departures ? '<p>The sign at the Exchange Place PATH station shows live times from the Port Authority of New York and New Jersey, which has not reviewed or endorsed this site. They are fetched, through a small helper, only while you are near the sign.</p>' : ''}
      ${CONFIG.stations.length ? '<p>"Right now" follows the real date and time, and asks the National Weather Service for the latest reading nearby. Nothing is asked until you turn it on. The service has not reviewed or endorsed this site.</p>' : ''}
      <h3>Layers & sources</h3>
      <table><tr><th>Layer</th><th>Source</th><th>Snapshot</th><th>Count</th><th>Licence</th></tr>
      ${(catalog?.layers || []).map((l) => `<tr><td>${esc(l.title)}<br><small class="fine">${esc(l.provenance)}</small></td><td>${esc(l.source)}</td><td>${esc(l.snapshot)}</td><td>${l.featureCount.toLocaleString()}</td><td><small>${esc(l.license)}</small></td></tr>`).join('')}
      </table>
      <h3>Known gaps</h3>
      <ul>${(catalog?.layers || []).filter((l) => l.gaps).map((l) => `<li><b>${esc(l.title)}:</b> ${esc(l.gaps)}</li>`).join('')}</ul>
      <p class="fine">Code MIT. Map data © OpenStreetMap contributors (ODbL). Tax lots: New Jersey Office of GIS. Aerial imagery: State of New Jersey 2025, NJ Office of Information Technology, Office of GIS; tones altered. Trees: Jersey City Office of Sustainability, from the city's open data portal, and OpenStreetMap. Lidar and terrain: U.S. Geological Survey 3DEP.</p>
    </div>`;
    modal.hidden = false;
  });

  // ------------------------------------------------------------ search
  const input = $<HTMLInputElement>('#search-input');
  const results = $('#search-results');
  let searchIdx: SearchIndex | undefined;
  input.disabled = true;
  let shown: SearchEntry[] = [];
  let active = 0;
  function runSearch() {
    if (input.value.trim().length < 2 || !searchIdx) { results.hidden = true; return; }
    const { entries, note } = searchIdx.find(input.value);
    shown = entries;
    active = 0;
    results.innerHTML = shown.length
      ? (note ? `<li class="empty">${esc(note)}</li>` : '') + shown.map((e, i) => `<li role="option" data-i="${i}" aria-selected="${i === 0}"><span class="kind">${esc(e[1])}</span><span class="label">${esc(e[0])}</span>${e[5] ? `<span class="extra">${esc(e[5])}</span>` : ''}</li>`).join('')
      : '<li class="empty">No match in Paulus Hook or Exchange Place. Try a street name.</li>';
    results.hidden = false;
  }
  /** Stand a few steps in front of one of the two pigs, wherever its walk has taken it. */
  function meetPig(i: number) {
    const s = people?.pigs[i];
    if (!s || !people!.pigsOut(minutes)) return toast('The pig is home for the night. Try between 7 am and 9 pm.');
    for (const [ahead, side] of [[4.8, 0], [4.8, .6], [4.8, -.6], [3.4, 0], [3, .6], [3, -.6], [-3, 0]]) {
      const x = s.x + s.hx * ahead + s.hy * side, y = s.y + s.hy * ahead - s.hx * side;
      if (standable(x, y)) return walkAt(x, y, Math.atan2(s.x - x, s.y - y) * 180 / Math.PI, innerHeight > innerWidth ? -.42 : -.3);
    }
    walkAt(s.x, s.y);
  }
  let choice = {};
  function choose(e: SearchEntry) {
    results.hidden = true;
    input.value = e[0];
    input.blur();
    if (e[4]?.startsWith('pig-')) return meetPig(+e[4].slice(4));
    pendingSearch = !buildings && e[4]?.startsWith('bldg-') ? e[4] : null;
    if (e[4]?.startsWith('parcel-') && !idIndex.has(e[4])) {
      // tax lots load on demand: show the lot once it is here, unless something else was chosen meanwhile
      const token = (choice = {});
      flyTo(e[2], e[3], 220, undefined, 40);
      void ensureParcels().then(() => { const lot = idIndex.get(e[4]!); if (lot && choice === token) select(lot); });
      return;
    }
    choice = {};
    const sel = e[4] ? idIndex.get(e[4]) : undefined;
    if (sel?.kind === 'landcover') { select(sel); flyTo(e[2], e[3], 480, undefined, 40); return; }
    if (sel && e[1] !== 'street' && e[1] !== 'neighborhood') { select(sel, true); return; }
    const dist = e[1] === 'neighborhood' ? 900 : e[1] === 'street' ? 420 : 220;
    if (sel && e[1] === 'street') select(sel);
    flyTo(e[2], e[3], dist, undefined, e[1] === 'neighborhood' ? 45 : 40);
  }
  input.addEventListener('input', runSearch);
  input.addEventListener('focus', runSearch);
  input.addEventListener('keydown', (ev) => {
    const items = results.querySelectorAll<HTMLElement>('li[data-i]');
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      active = (active + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % Math.max(1, items.length);
      items.forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    } else if (ev.key === 'Enter' && shown[active]) choose(shown[active]);
    else if (ev.key === 'Escape') { results.hidden = true; input.blur(); }
  });
  results.addEventListener('mousedown', (ev) => {
    const li = (ev.target as HTMLElement).closest<HTMLElement>('li[data-i]');
    if (li) { ev.preventDefault(); choose(shown[+li.dataset.i!]); }
  });
  input.addEventListener('blur', () => setTimeout(() => (results.hidden = true), 120));

  // ------------------------------------------------------------ tour
  $('#tour-list').innerHTML = world.tour.map((t, i) => `<li data-tour="${i}" title="${esc(t.blurb)}">${esc(t.title)}</li>`).join('');
  function tourStop(i: number) {
    const t = world.tour[i];
    document.querySelectorAll('#tour-list li').forEach((li, k) => li.classList.toggle('active', k === i));
    select(null);
    flyTo(t.x, t.y, t.dist, t.heading, t.pitch, 1800);
    $('#inspector-body').innerHTML = `<div class="insp-kind">Tour · ${i + 1} of ${world.tour.length}</div><h2 class="insp-title">${esc(t.title)}</h2><p>${esc(t.blurb)}</p>
      <p class="src-note">Camera framing is an editorial choice. The stop is anchored to <span class="id-chip">${esc(t.anchoredTo)}</span>. Click any building or street to inspect its record.</p>
      <div class="actions"><button class="btn ghost" data-tour-nav="-1">← Previous</button><button class="btn" data-tour-nav="1">Next stop →</button>${CONFIG.modes.includes('walk') ? `<button class="btn ghost" data-tour-walk="${i}">Walk here</button>` : ''}</div>`;
    $('#inspector').hidden = false;
  }
  $('#tour-list').addEventListener('click', (e) => { const li = (e.target as HTMLElement).closest<HTMLElement>('[data-tour]'); if (li) tourStop(+li.dataset.tour!); });
  $('#inspector-body').addEventListener('click', (e) => {
    const nav = (e.target as HTMLElement).closest<HTMLElement>('[data-tour-nav]');
    const active = [...document.querySelectorAll('#tour-list li')].findIndex((li) => li.classList.contains('active'));
    if (nav) tourStop((active + +nav.dataset.tourNav! + world.tour.length) % world.tour.length);
    const w = (e.target as HTMLElement).closest<HTMLElement>('[data-tour-walk]');
    if (w) {
      const t = world.tour[+w.dataset.tourWalk!], sel = idIndex.get(t.anchoredTo);
      if (sel?.kind === 'building') walkTo(sel);
      else walkAt(t.x, t.y, t.heading);
    }
  });

  // ------------------------------------------------------------ keyboard
  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.key === 'Escape') { if (!modal.hidden) closeModal(); else if(current) select(null); else if (isStreet(mode) && historyWalk?.reading) historyWalk.close(); else if (isStreet(mode)) setMode('atlas'); else select(null); }
    const KEYS: Record<string, Mode> = { '1': 'atlas', '2': 'walk', '3': 'xray', '4': 'bike', '5': 'drive', '6': 'jet' };
    if (KEYS[e.key]) setMode(KEYS[e.key]);
    if (e.key === '?' && isStreet(mode)) { toggleHelp(); return; }
    if (e.key === '/' ) { e.preventDefault(); input.focus(); }
  });

  // ------------------------------------------------------------ resize & loop
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    atmosphere.resize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  const statusCoords = $('#status-coords');
  let frames = 0, fpsT = performance.now(), fps = 0, last = performance.now(), hudAt = 0, trafficTick = 0;
  const hudEl = $('#ride-hud');

  function renderHud() {
    const h = ride.hud!;
    const warning = document.body.classList.contains('touch')
      ? h.warning?.replace('hold Space', 'hold Up').replace('Space to take off', 'Up to take off')
        .replace('Steer and press W or S', 'Steer and move forward or back')
        .replace('press J again', 'tap the travel mode again')
      : h.warning;
    const mph = h.speedKmh / 1.609;
    const rows: [string, string][] = [];
    if (h.street) rows.push(['Street', esc(h.street)]);
    if (h.kind === 'drive') rows.push(['Speed limit', esc(h.maxspeed || 'not tagged in OSM')]);
    if (h.kind === 'bike' && h.bikeLane) rows.push(['Bike lane', esc(h.bikeLane)]);
    if (h.kind === 'jet') rows.push(['Altitude', `${(h.altitude ?? 0).toFixed(0)} m above ground`]);
    const gripCls = h.grip >= 0.95 ? '' : h.grip >= 0.5 ? 'low' : 'vlow';
    hudEl.innerHTML = `<div class="spd">${mph.toFixed(0)}<small>mph</small> <small>${h.speedKmh.toFixed(0)} km/h</small></div>
      ${rows.map(([k, v]) => `<div class="row"><span>${k}</span><span>${v}</span></div>`).join('')}
      ${h.kind !== 'jet' ? `<div class="grip ${gripCls}">Grip ${Math.round(h.grip * 100)}% · ${esc(h.gripLabel)}${h.sliding ? ' · <span class="slide">sliding</span>' : ''}</div>` : ''}
      ${warning ? `<div class="warn">${esc(warning)}</div>` : ''}`;
  }
  const shadowAhead = new THREE.Vector3(), shadowRight = new THREE.Vector3(), shadowUp = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1);
  let stopped = '', waterNoted = false;
  function tick(now: number) {
    // The first RAF timestamp can predate initialization after a long scene build.
    const dt = THREE.MathUtils.clamp((now - last) / 1000, 0, .1);
    last = now;
    if (anim) {
      const t = Math.min(1, (now - anim.t0) / anim.dur);
      const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      camera.position.lerpVectors(anim.fromPos, anim.toPos, k);
      // arc up mid-flight for long hops
      const hop = anim.fromTgt.distanceTo(anim.toTgt);
      camera.position.y += Math.sin(Math.PI * k) * Math.min(1200, hop * 0.25);
      controls.target.lerpVectors(anim.fromTgt, anim.toTgt, k);
      if (t >= 1) anim = null;
    }
    // Vehicles move first, so a passenger's view is never a frame behind the deck.
    trams?.tick(dt);
    departures?.tick(camera.position);
    eventBoards?.tick();
    rightNow?.tick();
    boats?.tick(dt);
    ferries?.tick(dt);
    if(notes.paused() || (isStreet(mode) && !$('#inspector').hidden)) walk.follow(); // hold the viewpoint while reading or typing
    else if (mode === 'walk') {
      walk.update(dt);
      if (walk.stopped !== stopped) {
        stopped = walk.stopped;
        if (stopped === 'edge') toast('This is the edge of the model.');
        if (stopped === 'water' && !waterNoted) { waterNoted = true; toast('Water: use a pier, path or bridge, or the jet pack.'); }
      }
    }
    else if (isRide(mode)) ride.update(dt);
    else {
      controls.update();
      // keep the orbit target on the ground and the camera above it
      const tg = controls.target;
      // close views may aim a few metres up a wall; far views keep the target on the ground
      const tgGround = ground(tg.x, -tg.z), camDist = camera.position.distanceTo(tg);
      if (camDist > 80 || tg.y < tgGround || tg.y > tgGround + 15) tg.y += (tgGround - tg.y) * 0.2;
      const minY = ground(camera.position.x, -camera.position.z) + (camDist < 80 ? 2.5 : 6);
      if (camera.position.y < minY) camera.position.y = minY;
    }
    // sun & shadow frustum follow the view
    const dist = isStreet(mode) ? (mode === 'jet' ? 350 : 220) : camera.position.distanceTo(controls.target);
    // street level: a tight frustum (≈3–5 cm texels at 2048) centred a little ahead of the eye, so people,
    // the bike, cars and tree trunks cast crisp, grounded shadows where the viewer is looking
    const streetS = mode === 'walk' ? 52 : mode === 'bike' ? 60 : 85;
    const S = isStreet(mode) && mode !== 'jet' ? streetS : Math.max(57, Math.min(1800, dist * 1.1));
    let focus = isStreet(mode) ? camera.position : controls.target;
    if (isStreet(mode) && mode !== 'jet') {
      camera.getWorldDirection(shadowAhead);
      shadowAhead.y = 0;
      if (shadowAhead.lengthSq() > 1e-6) shadowAhead.normalize().multiplyScalar(S * 0.45);
      focus = shadowAhead.add(camera.position);
      // snap to whole shadow texels in the light's view plane so edges don't crawl as the camera moves
      const texel = (2 * S) / sun.shadow.mapSize.x;
      shadowRight.crossVectors(sunDir, Math.abs(sunDir.y) > 0.999 ? FWD : UP).normalize();
      shadowUp.crossVectors(shadowRight, sunDir).normalize();
      const r = focus.dot(shadowRight), u = focus.dot(shadowUp), f = focus.dot(sunDir);
      focus.copy(sunDir).multiplyScalar(f)
        .addScaledVector(shadowRight, Math.round(r / texel) * texel)
        .addScaledVector(shadowUp, Math.round(u / texel) * texel);
    }
    sun.shadow.normalBias = S * .92 / sun.shadow.mapSize.x;
    const cam = sun.shadow.camera;
    if (Math.abs(cam.right - S) > S * 0.04) { cam.left = -S; cam.right = S; cam.top = S; cam.bottom = -S; cam.updateProjectionMatrix(); }
    riderLight.sun.value.copy(sunDir);
    riderLight.sunColour.value.copy(sun.color).multiplyScalar(sun.intensity * 0.25);
    sun.target.position.copy(focus);
    sun.position.copy(focus).addScaledVector(sunDir, 2500);
    selMarker.scale.setScalar(Math.max(1, dist / 250));

    const gCam = ground(camera.position.x, -camera.position.z);
    const tfx = isStreet(mode) ? camera.position.x : controls.target.x, tfy = isStreet(mode) ? -camera.position.z : -controls.target.z;
    lamps?.update(camera.position, layerState.objects && layerState.streets && atmosphere.realistic && camera.position.y - gCam < 700);
    objects?.update(camera.position, layerState.objects && layerState.streets, camera.position.y - gCam);
    for (const g of garages) g.update(minutes);
    { const [px, py] = isStreet(mode) ? streetFocus() : [tfx, tfy];
      riders?.update(dt, px, py, !!people?.group.visible && !!trams?.group.visible);
      people?.update(dt, camera, px, py, minutes, layerState.people && layerState.streets && mode !== 'xray', (mode === 'walk' || mode === 'bike') && !passenger.aboard ? { x: px, y: py } : null);
      wildlife?.update(dt, camera, layerState.people && layerState.streets && mode !== 'xray', isStreet(mode) && !passenger.aboard && (mode !== 'jet' || camera.position.y - gCam < 6) ? { x: px, y: py } : null); }
    if (driving) {
      const [px, py] = isStreet(mode) ? streetFocus() : [tfx, tfy];
      driving.player = (mode === 'walk' || mode === 'bike') && !passenger.aboard ? { x: px, y: py } : null;
      driving.update(dt, camera, px, py, minutes);
    }
    clock?.update(minutes);
    backdrop?.update(isStreet(mode), dist, layerState.skyline, camera.position);
    if (traffic) {
      traffic.player = passenger.aboard ? null : mode === 'walk' ? { x: camera.position.x, y: -camera.position.z } : isRide(mode) && ride.kind !== 'jet' ? { x: ride.x, y: ride.y, car: ride.kind === 'drive' } : null;
      traffic.update(dt, tfx, tfy, layerState.streets && (isStreet(mode) || dist < 2600));
    }
    atmosphere.update(dt, gCam, !!terrain);
    const real = !!buildings?.realistic;
    // close realistic views show the track itself; route lines are for the wider map
    // oversized map symbols and curb-zone tints give way too (zones stay clickable).
    const close = real && (isStreet(mode) || mode === 'atlas' && dist < 320);
    transit?.userData.streetView(close);
    if (stops) stops.markers.visible = !close;
    buildings?.updateLod(camera.position);
    parking.curbs?.update(isStreet(mode) ? 0 : dist);
    trees?.updateLod(camera.position,isStreet(mode) && mode!=='jet',mode==='jet');
    parked?.update(camera.position);
    lookout?.update(mode === 'walk' && layerState.skyline && $('#inspector').hidden && $('#modal').hidden && !document.body.matches('.touch.story-open'), camera, window.innerWidth, window.innerHeight);
    camera.updateMatrixWorld();
    renderer.info.reset(); // count every pass of the frame (bloom composer included)
    atmosphere.render();
    if (loaded) pace.frame(now);
    if (isStreet(mode)) minimap.draw(now, ...streetFocus());
    const reading = !$('#inspector').hidden || !$('#modal').hidden;
    { const [px, py] = streetFocus(); passenger.update((mode === 'walk' || mode === 'bike') && !reading, mode === 'walk', px, py); }
    fences?.update(camera.position);
    promenade?.update(camera.position);
    if (historyWalk) {
      const [px, py, heading] = streetFocus();
      historyWalk.update({ on: isStreet(mode) && !reading && !passenger.aboard, x: px, y: py, heading, up: mode === 'jet' ? ride.z - ground(px, py) : 0, camera, w: window.innerWidth, h: window.innerHeight });
    }
    if (buildings && world.places.pois.length) {
      nearby ??= new NearbyPlaces($('#eats'), world, buildings.facades.fronts, ground, (id) => { const s = idIndex.get(id); if (s) select(s); });
      const [px, py] = streetFocus(), feet = mode === 'walk' ? camera.position.y - walk.eye : ride?.z ?? 0;
      nearby.update(isStreet(mode) && layerState.buildings && !reading && !passenger.aboard && !document.body.matches('.touch.story-open'), camera, px, py, feet, window.innerWidth, window.innerHeight, Math.max(document.body.classList.contains('touch') ? 190 : 110, passenger.bottom + 8));
    }
    if (isRide(mode) && ride.hud && now - hudAt > 100) { hudAt = now; renderHud(); }
    if (labels) {
      // A low Atlas camera can look straight through a landmark to distant labels.
      labels.distScale = isStreet(mode) ? 0.22 : dist < 80 || camera.position.y - gCam < 16 ? 0.04 : THREE.MathUtils.clamp(Math.round(dist / 40) / 7, 0.2, 1);
      labels.street = isStreet(mode) && mode !== 'jet';
      const phone = document.body.classList.contains('touch');
      labels.inset.left = phone || isStreet(mode) ? 16 : 84;
      labels.inset.top = phone ? 78 : 68;
    }
    labels?.update(camera, window.innerWidth, window.innerHeight);
    frames++;
    if (now - fpsT > 500) {
      fps = (frames * 1000) / (now - fpsT);
      frames = 0;
      fpsT = now;
      const p = isStreet(mode) ? camera.position : controls.target;
      const [lon, lat] = toLonLat(world.meta, p.x, -p.z);
      const gnd = ground(p.x, -p.z);
      statusCoords.textContent = `${lat.toFixed(5)}°N ${Math.abs(lon).toFixed(5)}°W · ground ${gnd.toFixed(0)} m${mode === 'walk' ? ` · heading ${((360-Math.atan2(camera.matrixWorld.elements[8],camera.matrixWorld.elements[10])*180/Math.PI)%360).toFixed(0)}°` : isRide(mode) ? ` · heading ${ride.headingDeg().toFixed(0)}°` : ''} · ${fps.toFixed(0)} fps`;
      if (++trafficTick % 4 === 0) updateTrafficReadout();
    }
    requestAnimationFrame(tick);
  }

  // ------------------------------------------------------------ initial view (hash deep links)
  goHome();
  if (hash.get('view')) {
    const [x, y, d, h, p] = hash.get('view')!.split(',').map(Number);
    jumpTo(x, y, d, h, p);
  }
  if (hash.get('weather') && hash.get('weather')! in WEATHER) setWeather(hash.get('weather') as Weather, skyOf(hash.get('sky')));
  else setWeather('clear', skyOf(hash.get('sky')));
  if (hash.get('time')) minutes = Math.max(0, Math.min(1435, +hash.get('time')!));
  const hs = hash.get('season') as Season | null;
  if (hs && hs in SEASONS) { season = hs; month = SEASONS[hs].month; day = SEASONS[hs].day; }
  if (hash.get('month')) { month = Math.max(1, Math.min(12, +hash.get('month')!)); day = Math.max(1, Math.min(31, +(hash.get('day') || 15))); season = null; }
  if (hash.get('dow')) dow = Math.max(0, Math.min(6, +hash.get('dow')!));
  ($('#time') as HTMLInputElement).value = String(minutes);
  updateSun();
  rightNow = new RightNow($('#app'), world, CONFIG.stations, {
    time: (m) => {
      if (m) { before ??= { m: { year, month, day, dow, minutes }, season, weather: atmosphere.weather, sky }; if (m.minutes !== minutes || m.day !== day || m.month !== month || m.year !== year || season) showTime(m, null); }
      else if (before) showTime(before.m, before.season);
    },
    weather: (w, more = {}) => { if (!w) setWeather(before?.weather ?? 'clear', before?.sky); else if (w !== atmosphere.weather || JSON.stringify(more) !== JSON.stringify(sky)) setWeather(w, more); },
    changed: () => { if (!rightNow!.on) before = null; updateHash(); },
    opened: () => parking.curbs?.show(false),
  });
  if (hash.get('now') === '1') rightNow.start(false);
  const look = hash.get('look');
  setColour(look && ['plain', 'use', 'provenance', 'age', 'height'].includes(look) ? (look as ColourMode) : 'real');
  setQuality(quality);
  applyLayers();
  requestAnimationFrame(tick);
  await nextFrame();
  meter('loading', 100);
  $('#loading').classList.add('done');
  const status = $('#refine-status');
  const completedStages = new Set<string>();
  let failedStage: string | null = null;
  let error: string | null = null;
  let stage = 'streets', percent = 0;
  let selected: string | null = null;

  // ------------------------------------------------------------ test / automation hooks
  const api = {
    coarseReady: true,
    fullReady: false,
    ready: false,
    stage: 'coarse',
    retryRefinement,
    progress: () => ({ percent, stage, failedStage, error }),
    world,
    jumpTo,
    flyTo,
    setMode: (m: Mode) => setMode(m),
    setColour,
    tourStop,
    walkAt,
    select: (id: string, fly = true) => { const s = idIndex.get(id); if (s) select(s, fly); return !!s; },
    setSun: (s: Season, min: number) => { minutes = min; ($('#time') as HTMLInputElement).value = String(min); setSeason(s); return { month, day }; },
    groundAt: (x: number, y: number) => ground(x, y),
    /** Atlas camera at (x, y, z) looking at (tx, ty, tz), all data coordinates (tests and screenshots). */
    lookFrom: (x: number, y: number, z: number, tx: number, ty: number, tz: number) => {
      if (mode !== 'atlas') setMode('atlas');
      anim = null;
      camera.position.set(x, z, -y);
      controls.target.set(tx, tz, -ty);
      controls.update();
    },
    sunState: () => ({ season, month, day, minutes, elevation: Math.asin(sunDir.y) * 180 / Math.PI }),
    toast,
    setWeather,
    setQuality: (q: Quality) => { picked = true; setQuality(q); },
    quality: () => ({ level: atmosphere.quality, scale, picked, rehearsal }),
    rideAt,
    get ride() { return ride; },
    get walk() { return walk; },
    get land() { return land; },
    walkTo: (id: string) => { const s = idIndex.get(id); if (s) walkTo(s); return !!s; },
    selected: () => current?.f.id ?? null,
    get traffic() { return traffic; },
    get objects() { return objects; },
    get waterfront() { return waterfront; },
    get trees() { return trees; },
    get lamps() { return lamps; },
    get wildlife() { return wildlife; },
    env: ENV,
    get stations() { return stations; },
    get trams() { return trams; },
    get boats() { return boats; },
    get ferries() { return ferries; },
    passenger,
    get history() { return historyWalk; },
    get clock() { return clock; },
    get people() { return people; },
    get parked() { return parked; },
    get driving() { return driving; },
    photos: PHOTO,
    get paving() { return paving; },
    garages,
    get backdrop() { return backdrop; },
    get lookout() { return lookout; },
    minimap,
    goTo,
    aerial: () => !!terrain?.aerialReady(),
    atmosphere,
    get buildings() { return buildings; },
    get footprints() { return footprints; },
    get roadNet() { return roadNet; },
    setDate: (m: number, d: number, dayOfWeek: number) => { month = m; day = d; dow = dayOfWeek; season = null; updateSun(); updateHash(); },
    setTime: (min: number) => { minutes = min; ($('#time') as HTMLInputElement).value = String(min); updateSun(); updateHash(); },
    mode: () => mode,
    /** Simulated stopping distance (m) from v0 m/s with the brake held, using the live ride physics on the current street. */
    brakeTest: (kind: 'bike' | 'drive', weather: Weather, v0: number) => {
      if (!ride) return null;
      const prevW = atmosphere.weather;
      atmosphere.setWeather(weather);
      const r = ride as unknown as { keys: Set<string>; stepGround: (dt: number) => void; obstacleAt: unknown };
      const savedObs = ride.obstacleAt;
      ride.obstacleAt = null;
      const x0 = ride.x, y0 = ride.y, h0 = ride.heading;
      ride.kind = kind;
      ride.vx = Math.sin(ride.heading) * v0; ride.vy = Math.cos(ride.heading) * v0;
      r.keys.clear(); r.keys.add('KeyS');
      let dist = 0, t = 0;
      while (ride.speed() > 0.05 && t < 30) { const px = ride.x, py = ride.y; r.stepGround(1 / 120); dist += Math.hypot(ride.x - px, ride.y - py); t += 1 / 120; }
      r.keys.clear();
      ride.x = x0; ride.y = y0; ride.heading = h0; ride.vx = ride.vy = 0;
      ride.obstacleAt = savedObs;
      atmosphere.setWeather(prevW, sky);
      return { kind, weather, v0, distance: +dist.toFixed(2), seconds: +t.toFixed(2), decel: brakingDecel(kind, WEATHER[weather].grip) };
    },
    setLayer,
    layerState: () => ({ ...layerState }),
    search: (q: string) => { input.value = q; runSearch(); return shown.map((e) => e[0]); },
    chooseFirst: () => shown[0] && choose(shown[0]),
    pickAt: pick,
    stats: () => ({ fps, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
    get departures() { return departures; },
    get eventBoards() { return eventBoards; },
    get rightNow() { return rightNow; },
    get curbs() { return parking.curbs; },
    curbFacts,
    sunTimes: (m: Moment) => sunTimes(world.meta.origin.lat, world.meta.origin.lon, m),
    get riders() { return riders; },
    _three: { scene, renderer, sun, camera },
    find: (re: string) => world.buildings.find((b) => b.name && new RegExp(re, 'i').test(b.name))?.id,
  };
  (window as unknown as { ob: typeof api }).ob = api;

  async function refineStreets() {
    if (!terrain) {
      const parks = layerState.parks;
      terrain = await buildTerrain(world, renderer, mobile, parks);
      if (parks !== layerState.parks) terrain.repaint({ parks: layerState.parks, water: layerState.parks });
      scene.add(terrain.mesh);
      terrainSketch.removeFromParent();
      terrainSketch.geometry.dispose();
      terrainSketch.material.dispose();
      waterfront = new Waterfront(world, ground, terrain.extent);
      scene.add(waterfront.group);
      if (world.fences.length) { fences = new Fences(world.fences, ground); scene.add(fences.group); }
      if (world.meta.counts.groundImagery) terrain.loadOrtho(applyLook);
    }
    applyLook();
    await nextFrame();
    advance(23);
    if (!roadNet) { roadNet = new RoadNet(world.roads); await fitWidths(roadNet); }
    await nextFrame();
    if (roadSketch) {
      streets = await buildStreets(world.roads, ground, roadNet, world.transit.rails, world.places.promenade && Promenade.boarded(world.places.promenade));
      scene.add(streets.streets, streets.bike);
      if (world.places.promenade) { boardwalk = new Boardwalk(world.places.promenade.paving, ground); scene.add(...boardwalk.meshes); }
      roadSketch.removeFromParent();
      roadSketch.geometry.dispose();
      roadSketch.material.dispose();
      roadSketch = null;
    }
    applyLayers();
    applyLook();
    await nextFrame();
    advance(27);
    if (world.traffic && !traffic) {
      traffic = new TrafficSim(roadNet, world.roads, world.traffic, ground, scene);
      traffic.cap = QUALITY[atmosphere.quality].traffic;
      traffic.enabled = $<HTMLInputElement>('#traffic-on').checked;
    }
    $('#traffic-panel').hidden = !traffic;
    updateSun();
    await nextFrame();
    if (!transit && world.transit.rails.length) {
      transit = buildTransitLines(world, ground, streets!);
      scene.add(transit);
    }
    applyLayers();
    await nextFrame();
    world.roads.forEach((f, index) => idIndex.set(f.id, { kind: 'road', index, f }));
    world.transit.stations.forEach((f, index) => idIndex.set(f.id, { kind: 'station', index, f }));
    world.transit.busStops.forEach((f, index) => idIndex.set(f.id, { kind: 'busstop', index, f }));
    world.landcover.forEach((f, index) => idIndex.set(f.id, { kind: 'landcover', index, f }));
    world.fences.forEach((f, index) => idIndex.set(f.id, { kind: 'fence', index, f }));
    world.places.pois.forEach((f, index) => idIndex.set(f.id, { kind: 'poi', index, f }));
    world.places.historic.forEach((f, index) => idIndex.set(f.id, { kind: 'poi', index, f }));

    if (!labels) buildLabels();
    searchIdx = new SearchIndex(world.search);
    input.disabled = false;
    await nextFrame();
    renderLayers();
    applyLayers();
  }

  let streetSurface = ground;
  async function refineBuildings() {
    if (!footprints) { footprints = new Footprints(world.buildings); footprints.raised.push(...world.buildings.filter((b) => b.facade?.yard).map(yardTop), ...world.buildings.filter((b) => b.facade?.entry).map(entryTop)); }
    if (!infill) {
      infill = await buildMissingWalks(roadNet, ground, footprints, world.transit.rails);
      scene.add(infill.mesh);
      applyLook();
    }
    await nextFrame();
    advance(56);
    buildings ??= await BuildingLayer.create(world.buildings, footprints, world.life?.venues);
    buildings.recolour(colour);
    applyLook();
    if (massing) {
      massing.removeFromParent();
      massing.dispose();
      massing.geometry.dispose();
      massing.material.dispose();
      massing = null;
      scene.add(buildings.group);
    }
    world.buildings.forEach((f, index) => idIndex.set(f.id, { kind: 'building', index, f }));
    if (STREET_DETAIL && !paving) {
      const street = riderSurface([streets.streets, infill.mesh], ground);
      paving = await buildPaving(world, roadNet, infill.walks, street, ground, footprints);
      await nextFrame();
      const laid = riderSurface([streets.streets, infill.mesh, paving.mesh], ground);
      parked = new ParkedCars(parkingPlan(world, roadNet, laid, ground, footprints), laid);
      parked.quality = atmosphere.quality;
      footprints.clutter.push((x, y) => parked!.blocked(x, y));
      scene.add(paving.mesh, parked.group);
      applyLook();
    }
    if (world.places.promenade && !promenade) { promenade = new Promenade(world.places.promenade, ground); footprints.clutter.push(promenade.blocked); scene.add(promenade.group); }
    const drawn = riderSurface([streets.streets, streets.bike, infill.mesh, ...(promenade ? [promenade.floor, promenade.terrace] : []), ...(paving ? [paving.mesh] : []), ...(boardwalk?.meshes ?? []), ...(transit ? [transit.getObjectByName('rails') as THREE.Mesh, transit.getObjectByName('track-paving') as THREE.Mesh, transit.getObjectByName('platforms') as THREE.Mesh] : [])], ground);
    if (!garages.length) for (const v of world.life?.venues ?? []) {
      const g = new Garage(v, drawn), bi = world.buildings.findIndex((b) => b.id === v.building);
      garages.push(g);
      footprints.rooms.set(bi, g);
      footprints.clutter.push((x, y) => g.blocked(x, y));
      scene.add(g.group);
    }
    const surface = (x: number, y: number, lift = 0) => { for (const g of garages) { const z = g.floorAt(x, y); if (z !== undefined) return z; } return drawn(x, y, lift); };
    land ??= new Land(world.landcover, world.boundary, roadNet, world.fences);
    walk ??= new WalkControls(camera, canvas, surface, footprints, land);
    ride ??= new RideControls(camera, canvas, ground, footprints, roadNet, world.roads, scene, surface, land, world.boundary);
    ride.getGrip = () => atmosphere.grip();
    streetSurface = surface;
    if (traffic) traffic.surface = surface;
    // Bare asphalt or lane paint, off the crossings.
    ride.openRoad = (x, y) => surface(x, y) - streets.roadTop(x, y) < .05 &&
      !roadNet.nearest(x, y, 12, s => world.roads[s.ri].kind === 'crossing', (s, _, d) => d < s.halfW + .3);
    ride.obstacleAt = (x, y, r) => !!traffic?.enabled && traffic.near(x, y, r) || !!driving?.blocked(x, y, r * .4);
    ride.onKindChange = (k) => { if (mode !== k && isRide(mode)) { mode = k; syncModeUi(); } };

    applyLayers();
    selected = pendingSearch ?? hash.get('select');
    if (selected?.startsWith('parcel-')) void ensureParcels().then(() => api.select(selected!));
    else if (selected) api.select(selected);
    if (pendingMode && ['walk', 'bike', 'drive', 'jet', 'xray'].includes(pendingMode)) setMode(pendingMode, pendingStart);
    hashReady = true;
    updateHash();
    await nextFrame();
  }

  async function refineTrees() {
    if (!trees) {
      trees = new TreeLayer(world, streets.streets, streets.bike, footprints, streetSurface, roadNet);
      trees.quality = atmosphere.quality;
      trees.setDate(month, day);
      scene.add(trees.group);
    }
    world.trees.forEach((f, index) => idIndex.set(f.id, { kind: 'tree', index, f }));
    trees.setEmphasis(api.mode() === 'xray');
    applyLook();
    applyLayers();
    if (selected?.startsWith('tree-')) api.select(selected);
  }

  async function refineObjects() {
    const heights = objectGround(world, ground, [streets.streets, streets.bike, ...(boardwalk?.meshes ?? [])]);
    await nextFrame();
    objects ??= new StreetObjects(world.objects, heights);
    stops ??= buildStops(world, heights, roadNet, streetSurface);
    if (!lamps) {
      const boards = world.events?.boards ?? [], keep = [...world.transit.busStops.map((b) => [b.x, b.y, 3]), ...(world.history?.stops ?? []).map((q) => [q.x, q.y, 3]),
        ...garages.flatMap((g) => g.venue.tables.map((t) => [...g.at(t.along, t.out), 3])), ...boards.filter((b) => 'x' in b).map((b) => [(b as unknown as { x: number }).x, (b as unknown as { y: number }).y, 5])] as [number, number, number][];
      lamps = new Lamps(lampPlan(world, roadNet, standable, keep, world.places.promenade && Promenade.lamps(world.places.promenade)), world, streetSurface);
      scene.add(lamps.group);
    }
    if (!people && world.life) {
      const things = [...lamps.made.map((l) => ({ x: l.x, y: l.y, r: .3 })), ...world.trees.map((t) => ({ x: t.x, y: t.y, r: 0.3 })), ...world.objects.map((o) => ({ x: o.x, y: o.y, r: o.kind === 'bench' || o.kind === 'station' ? 0.9 : 0.35 })),
        ...garages.flatMap((g) => g.venue.tables.map((t) => { const [x, y] = g.at(t.along, t.out); return { x, y, r: 1.1 }; }))];
      people = new Pedestrians(roadNet, standable, streetSurface, world.life.people, things);
      people.cap = PEOPLE_CAP[atmosphere.quality]; people.range = PEOPLE_RANGE[atmosphere.quality];
      for (const g of garages) g.seats().forEach((s) => people!.seat(s));
      people.deploy(world.life.robots);
      if (world.life.pigs) {
        people.drove(world.life.pigs, -60, -55);
        world.life.pigs.each.forEach((p, i) => searchIdx?.add([`Potbellied pig, ${p.look}`, 'neighbor', 0, 0, `pig-${i}`, 'Out for a walk', 'Pot belly pigs']));
      }
      scene.add(people.group);
      wildlife = new Wildlife(world, roadNet, standable, (x, y) => land.wet(x, y), streetSurface, (x, y) => footprints.inside(x, y));
      scene.add(wildlife.group);
      void loadPhotos();
      // on a slow connection they arrive after everything else is ready, and get their shaders then
      void people.load().then(() => { if (loaded && !isStreet(mode)) void atmosphere.prewarm(standOnStreet); });
    }
    if (!stations) { stations = buildStations(world, ground, roadNet, footprints); trams = new Trams(world, ground); if (people) riders = new Riders(world, trams, people, streetSurface); }
    if (parked && people && !driving) {
      const d = driving = new Driving(roadNet, streetSurface);
      d.quality = atmosphere.quality;
      d.trams = () => trams!.sweeps();
      d.walkers = () => [...people!.crossers(), ...(riders?.crossing() ?? [])];
      trams!.ahead = d.ahead; trams!.skipped = () => d.clearTrack(); people.safe = d.safe; people.car = (x, y, r) => d.blocked(x, y, r); objects.signal = d.signal;
      footprints.clutter.push((x, y) => d.blocked(x, y));
      scene.add(d.group);
      // they find their lanes once everything else is there
      const plan = () => void d.plan(world, (x, y) => parked!.find(x, y) >= 0, (x, y) => { const i = parked!.find(x, y); if (i >= 0) parked!.tow(i); }, () => nextFrame());
      const wait = setInterval(() => { if (loaded) { clearInterval(wait); plan(); } }, 200);
    }
    boats ??= new Boats(world);
    ferries ??= new Ferries(world);
    if (world.places.clock) clock ??= new ColgateClock(world.places.clock);
    scene.add(objects.group, stops.group, stations.group, trams!.group, boats.group, ferries.group);
    if (clock) scene.add(clock.group);
    const known = world.places.landmarks;
    if (known?.katyn && !katyn) { katyn = new KatynMemorial(known.katyn, ground); footprints.clutter.push(katyn.blocked); scene.add(katyn.group); }
    if (known?.['path-front'] && !pathFront) { pathFront = new PathFront(known['path-front']); scene.add(pathFront.group); }
    const helper = helperUrl(CONFIG.departures);
    if (helper && known?.['path-front'] && !departures) { departures = new DepartureSign(known['path-front'], helper); scene.add(departures.group); }
    if (world.events && !eventBoards) {
      eventBoards = new EventBoards(world.events.boards, world.events.events, known?.['path-front'], ground);
      footprints.clutter.push(eventBoards.blocked);
      for (const b of eventBoards.boards) scene.add(b.group);
    }
    if (!decks) { scene.add(decks = roofDecks(world.buildings)); for (const b of world.buildings) { if (b.facade?.yard) scene.add(courtyard(b)); if (b.facade?.entry) scene.add(entry(b)); } }
    if (world.curbs?.zones.length && !parking.curbs && rightNow) {
      const { curbs } = world;
      parking.curbs = new Curbs(rightNow.row, rightNow.box, world.objects.filter((o) => o.kind === 'hydrant').length, scene,
        async () => ({ list: await curbPlan(world, roadNet, curbs), surface: streetSurface }),
        { opened: () => rightNow!.fold(), changed: () => { if (current?.kind === 'curb' && !parking.curbs!.on) select(null); applyLayers(); updateHash(); } });
      if (hash.get('parking') === '1') void parking.curbs.start(false);
    }
    if (world.history && !historyWalk) {
      monument = battleMonument(world.history.monument);
      historyWalk = new HistoryWalk(world.history, ground, {
        ways: () => new Footways(roadNet, standable),
        place: (s) => {
          select(null);
          pace.settle();
          const up = (s.up * Math.PI) / 180;
          if (mode === 'walk') walk.start(s.x, s.y, s.heading, up); else setMode('walk', [s.x, s.y, s.heading, up]);
        },
        street: () => isStreet(mode),
        guide: (g) => minimap.follow(g),
        toast,
      });
      scene.add(monument, historyWalk.group);
    }
    applyLayers();
    await nextFrame();
  }

  // Reserve the last part of each interval for geometry and scene setup.
  const stages = [
    { id: 'streets', name: 'Streets', title: 'Loading streets & terrain', start: 0, downloaded: 20, end: 30, build: refineStreets },
    { id: 'buildings', name: 'Buildings', title: 'Raising buildings', start: 30, downloaded: 54, end: 65, build: refineBuildings },
    ...(world.meta.counts.trees ? [{ id: 'trees' as const, name: 'Trees', title: 'Loading trees', start: 65, downloaded: 80, end: 85, build: refineTrees }] : []),
    ...(world.meta.counts.objects ? [{ id: 'objects' as const, name: 'Details', title: 'Placing street objects', start: 85, downloaded: 95, end: 99, build: refineObjects }] : []),
  ] as const;
  $('#milestones').innerHTML = stages.map((s) => `<li>${s.name}</li>`).join('');
  const milestones = Array.from(status.querySelectorAll('li'));
  const title = $('#refine-title');
  const actions = $('#refine-actions');
  let downloaded = false;

  function advance(value: number) {
    percent = Math.max(percent, Math.floor(value));
    meter('refine', percent);
  }

  function showStage(message: string) {
    status.hidden = false;
    status.classList.toggle('paused', !!failedStage);
    status.classList.toggle('complete', stage === 'full');
    title.textContent = message;
    actions.hidden = !failedStage;
    stages.forEach(({ id }, i) => {
      milestones[i].className = completedStages.has(id) ? 'done' : id === failedStage ? 'error' : id === stage ? 'active' : '';
    });
  }

  async function refine() {
    for (const step of stages) {
      if (completedStages.has(step.id)) continue;
      stage = step.id;
      advance(step.start);
      showStage(step.title);
      await nextFrame();
      try {
        if (!downloaded) {
          const progress = (f: number) => advance(step.start + f * (step.downloaded - step.start));
          if (step.id === 'streets') await loadStreets(world, progress);
          else await loadFeatures(world, step.id, progress);
          downloaded = true;
          await nextFrame();
        }
        await step.build();
      } catch (err) {
        failedStage = stage;
        error = err instanceof Error ? err.message : String(err);
        const name = milestones[stages.indexOf(step)].textContent;
        const reason = err instanceof DownloadError ? 'connection interrupted' : 'could not prepare details';
        showStage(`Paused at ${name} — ${reason}`);
        return;
      }
      downloaded = false;
      completedStages.add(stage);
      advance(step.end);
      api.stage = stage;
    }
    stage = 'full';
    // The view across the river is scenery: without it everything else still works.
    if (world.meta.counts.skyline && !backdrop) {
      showStage('Raising the skyline');
      try {
        const sky = await loadSkyline();
        backdrop = new Backdrop(world, sky, terrain.extent);
        minimap.beyond(sky.shores, (ferries?.halts ?? []).filter((h) => land.outside(h.x, h.y)));
        scene.add(backdrop.group);
        if (sky.statue) lookout = new Lookout($('#eats'), sky.statue, LAND, footprints);
        applyLook();
        await nextFrame();
      } catch (err) { console.warn('The skyline could not be loaded.', err); }
    }
    advance(100);
    showStage('Preparing street view');
    // the ground photo is part of street view, but a missing one must not hold things up
    if (world.meta.counts.groundImagery) for (let i = 0; i < 40 && !terrain.aerialReady(); i++) await new Promise((next) => setTimeout(next, 100));
    if (people) await Promise.race([people.load(), new Promise((next) => setTimeout(next, 600))]);
    if (!isStreet(mode)) {
      const took = await atmosphere.prewarm(standOnStreet);
      if (took) rehearsal = Math.round(took);
      // 16.7 ms is one refresh of a 60 Hz screen
      if (took && took > 18 && !picked) { setQuality(took > 26 ? 'low' : 'medium', took > 32 ? .7 : took > 29 ? .85 : 1); await atmosphere.prewarm(standOnStreet); }
    }
    showStage('Ready ·');
    await new Promise(resolve => setTimeout(resolve, 1400));
    status.hidden = true;
    api.stage = 'full';
    api.fullReady = api.ready = loaded = true;
    pace.settle();
  }

  function retryRefinement() {
    if (!failedStage) return;
    failedStage = error = null;
    return refine();
  }
  $('#retry-refinement').addEventListener('click', retryRefinement);
  $('#dismiss-refinement').addEventListener('click', () => { status.hidden = true; });
  await refine();
}

main().catch((err) => {
  console.error(err);
  const t = document.getElementById('loading-text');
  if (t) t.textContent = `Could not load the model: ${err.message}. Run "npm run bake" to generate public/data.`;
});
