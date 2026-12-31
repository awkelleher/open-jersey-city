// Inspector panel content + "Suggest a correction" generator.
import type { Building, Fence, LandcoverFeature, Parcel, Poi, Road, Stop, Tree, World, CorrectionRecord } from './data';
import { isFood, toLonLat, KIND_LABELS, WALL_LABELS } from './data';
import { treeForm } from './trees';
import { stopTitle } from './transit';
import { useCategory, USE_COLOURS } from './buildings';
import { zillowArea, zillowAround, zillowHome } from './zillow';
import { CONFIG } from './config';
import { curbFacts, LAW, type Curb } from './curbs';

export type Selection =
  | { kind: 'building'; index: number; f: Building }
  | { kind: 'parcel'; index: number; f: Parcel }
  | { kind: 'tree'; index: number; f: Tree }
  | { kind: 'road'; index: number; f: Road }
  | { kind: 'station' | 'busstop'; index: number; f: Stop }
  | { kind: 'poi'; index: number; f: Poi }
  | { kind: 'landcover'; index: number; f: LandcoverFeature }
  | { kind: 'fence'; index: number; f: Fence }
  | { kind: 'curb'; index: number; f: Curb };

const LAND: Record<string, string> = { water: 'Water', park: 'Park or garden', grass: 'Grass', pier: 'Pier', pitch: 'Sports pitch', playground: 'Playground' };

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const num = (n?: number, d = 0) => (n == null ? '' : n.toLocaleString('en-US', { maximumFractionDigits: d }));

function kv(rows: [string, unknown, string?][]) {
  const r = rows.filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (!r.length) return '';
  return `<dl class="kv">${r.map(([k, v, note]) => `<dt>${esc(k)}</dt><dd>${v}${note ? ` <small>${esc(note)}</small>` : ''}</dd>`).join('')}</dl>`;
}
function section(title: string, body: string, note?: string) {
  if (!body) return '';
  return `<div class="insp-section"><h3>${esc(title)}</h3>${body}${note ? `<p class="src-note">${note}</p>` : ''}</div>`;
}
function badge(kind: 'measured' | 'estimated' | 'verified' | 'illustrative', text: string) {
  return `<span class="badge ${kind}">${esc(text)}</span>`;
}
function correctionsBlock(list?: CorrectionRecord[]) {
  if (!list?.length) return '';
  return section(
    'Community corrections',
    list
      .map((c) => kv([
        ['Correction', `<span class="id-chip">${esc(c.id)}</span>`],
        ['Fields', esc(c.fields.join(', '))],
        ['Date', esc(c.date)],
        ['Method', esc(c.method)],
        ['Source', c.sourceUrl ? `<a href="${esc(c.sourceUrl)}" target="_blank" rel="noopener">${esc(c.source)}</a>` : esc(c.source)],
        ['Contributor', esc(c.contributor)],
        ['Evidence', esc(c.evidence || c.photo)],
        ['Note', esc(c.note)],
      ]))
      .join('<hr style="border:0;border-top:1px dashed #d9d0bf">')
  );
}

function trafficSection(r: Road, world: World) {
  const t = world.traffic?.segments[r.id];
  if (!t || !world.traffic) return '';
  const [aadt, deriv, year, k, d, share] = t;
  const isDefault = deriv < 0;
  return section('Traffic volume', kv([
    ['AADT', `${num(aadt)} vehicles/day <small>(two-way)</small>`, isDefault ? 'estimated: road-class default' : `${world.traffic.deriv[String(deriv)] || 'measured or modeled'}${year ? `, ${year}` : ''}`],
    ['Design-hour K', k ? `${k}%` : undefined],
    ['Peak direction D', d ? `${d}%` : undefined],
    ['This way carries', r.oneway ? `${Math.round(share * 100)}% (one-way)` : '50% each direction'],
  ]), isDefault ? 'No counted segment matched this street, so its simulated traffic uses an estimated default.' : `${esc(world.traffic.source)}, matched by position, heading and name.`);
}

const web = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : undefined);
const host = (u: string) => new URL(u).hostname.replace(/^www\./, '');
/** Menu and Website buttons. They open the restaurant's own page in a new tab. */
function linkButtons(p: Poi) {
  const menu = web(p.menu), site = web(p.website);
  const link = (url: string, label: string, ghost: boolean) => `<a class="btn${ghost ? ' ghost' : ''}" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="Opens ${esc(host(url))}" aria-label="${esc(`${label}, ${p.name}, opens ${host(url)} in a new tab`)}">${label} ↗</a>`;
  return (menu ? link(menu, 'Menu', false) : '') + (site && site !== menu ? link(site, 'Website', true) : '');
}
const soonNote = (p: Poi) => (p.opens ? `<p class="closed-note">Not open yet: expected in ${esc(p.opens)}. ${esc(p.opensWhy)} ${web(p.local?.sourceUrl) ? `<a href="${esc(p.local!.sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(host(p.local!.sourceUrl!))}</a>` : ''}</p>` : '');
const closedNote = (p: Poi) => (p.closed ? `<p class="closed-note">Reported: ${esc(p.closed)}. ${web(p.closedSrc) ? `<a href="${esc(p.closedSrc)}" target="_blank" rel="noopener noreferrer">${esc(host(p.closedSrc!))}</a>` : ''}</p>` : '');
/** The businesses with a shopfront on this building, those with a menu first. */
function placesHere(b: Building, world: World) {
  const ids = new Set(b.facade?.shops?.map((q) => q.poi));
  const list = world.places.pois.filter((p) => ids.has(p.id)).sort((p, q) => Number(!!q.menu) - Number(!!p.menu) || Number(!!q.website) - Number(!!p.website));
  return list.map((p) => `<div class="place-row"><div><a href="#" data-goto="${esc(p.id)}">${esc(p.name)}</a> <small>${esc(p.kind?.replace(/_/g, ' '))}</small></div><div class="links">${linkButtons(p)}</div>${closedNote(p)}${soonNote(p)}</div>`).join('');
}

/** A front that opens onto the street, as described by someone who knows it. */
function openFront(b: Building, world: World) {
  const v = world.life?.venues.find((q) => q.building === b.id);
  return v ? section('Open front', `<p>${esc(v.about)}</p>`, `Local knowledge, ${esc(v.date)}. Illustrative: ${esc(v.illustrative)}.`) : '';
}

/** Links to Zillow for this building. */
function forSale(b: Building, world: World) {
  const home = zillowHome(b, world.meta), out = (url: string, label: string, cls: string) => `<a${cls} href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="Opens zillow.com">${label}</a>`;
  return section('On Zillow', `<div class="links">${home ? out(home, 'This home ↗', ' class="btn"') : ''}${out(zillowAround(b, world.meta), 'For sale around here ↗', ` class="btn${home ? ' ghost' : ''}"`)}</div>`,
    `This model holds no listings or prices. ${out(zillowArea(world.meta), 'See everything for sale in the area', '')}`);
}

export function renderInspector(sel: Selection, world: World): string {
  const snap = world.meta.snapshots;
  const actions = `<div class="actions"><button class="btn" data-act="correct">Suggest a correction</button>${CONFIG.modes.includes('walk') ? '<button class="btn ghost" data-act="walk">Walk here</button>' : ''}<button class="btn ghost" data-act="copylink">Copy link</button></div>`;
  switch (sel.kind) {
    case 'building': {
      const b = sel.f;
      const cat = USE_COLOURS[useCategory(b)].label;
      const heightBadge = b.hProv === 'verified' ? badge('verified', 'Height: community-verified') : b.hProv === 'measured' ? badge('measured', 'Height: measured') : badge('estimated', 'Height: estimated');
      const title = b.name || b.address || 'Building';
      const f = b.facade, recorded = { measured: 'recorded', estimated: 'estimated', verified: 'community-verified' };
      const steps = [...new Set(b.tiers?.filter((t) => t.h > t.z0 && !t.by).map((t) => Math.round(t.h)))].sort((p, q) => p - q);
      return `
        <div class="insp-kind">${b.open ? (b.footprintM2 < 20 ? 'Shelter' : 'Station canopy') : 'Building'}</div>
        <h2 class="insp-title">${esc(title)}</h2>
        <p class="insp-sub">${esc(b.name && b.address ? b.address : cat)}</p>
        <div class="badges">${b.outline ? badge('estimated', 'Footprint: tax lot') : badge('measured', 'Footprint: OpenStreetMap')}${heightBadge}${badge(f.wallSrc, `Walls: ${recorded[f.wallSrc]}`)}${badge('illustrative', 'Colours and details: illustrative')}${b.verified ? badge('verified', 'Community-verified') : ''}${b.review ? badge('estimated', 'Needs a check') : ''}</div>
        ${section('Places here', placesHere(b, world), 'Names from OpenStreetMap. Menu and Website open the business’s own page.')}
        ${openFront(b, world)}
        ${b.open ? '' : forSale(b, world)}
        ${b.outline ? section('Outline', `<p>${esc(b.outline.why)}</p>`, `${esc(b.outline.source)}, ${esc(b.outline.date)}.`) : ''}
        ${b.review ? section('Needs a check', `<p>${esc(b.review)}</p>`) : ''}
        ${b.deck ? section('On the roof', `<p>${esc(b.deck.why)}</p>`, `${esc(b.deck.source)}, ${esc(b.deck.date)}.`) : ''}
        ${section('Form', kv([
          ['Height', `${num(b.h, 1)} m <small>(${num(b.h / 0.3048, 0)} ft)</small>`],
          ['Height source', esc(b.hSource)],
          ['Drawn steps', steps.length > 1 ? `${steps.join(', ')} m` : undefined, b.hProv === 'measured' ? 'measured roof levels' : 'measured, except the top'],
          ['Highest return', b.survey && b.survey.max - b.h > 2 ? `${num(b.survey.max, 1)} m` : undefined, 'mast, plant or parapet, not drawn'],
          ['Tagged height', b.osm?.height ? `${num(b.osm.height, 1)} m` : undefined, 'OpenStreetMap'],
          ['Footprint', `${num(b.footprintM2)} m² <small>(${num(b.footprintM2 * 10.7639)} sq ft)</small>`],
          ['Ground elev.', `${num(b.gnd, 1)} m`, b.survey ? 'lidar, NAVD88' : 'terrain model, NAVD88'],
        ]), `${b.outline ? `Footprint: New Jersey Office of GIS tax lot, ${esc(snap.parcels)}.` : `Footprint © OpenStreetMap contributors, ${esc(snap.osm)}.`} Lidar: U.S. Geological Survey, flown ${esc(snap.lidar)}. Roof shape is not measured: steps are drawn flat.`)}
        ${b.open ? section('Drawn as', '<p>An open roof on posts, because it is mapped as a shelter or lies on a Light Rail platform. The posts are illustrative.</p>') : section('Front', kv([
          ['Drawn as', KIND_LABELS[f.kind], `${recorded[f.kindSrc]}: ${f.kindWhy}`],
          ['Walls', WALL_LABELS[f.wall], `${recorded[f.wallSrc]}: ${f.wallWhy}`],
          ...(f.zones ? [['Seen in a photo', [...new Set(f.zones.map((z) => WALL_LABELS[z.wall]))].join(' and '), `${f.zonesFrom}. ${f.zonesWhy}`] as [string, string, string]] : []),
          ['Storeys', f.floors, `${recorded[f.floorsSrc]}: ${f.floorsWhy}`],
          ['Shops', !f.shops && f.shopSrc ? 'Shopfront drawn, tenant not known' : undefined, 'estimated: commercial lot with no mapped business'],
        ]), 'Colours, window sizes, doors, stoops, cornices and signs are illustrative. No photographs of this building were used.')}
        ${section('Use & tax lot', kv([
          ['Use', b.use ? esc(cat) : undefined, b.useSource],
          ['Address from', b.address ? esc(b.addressSource) : undefined],
          ['Tax lot', b.parcel ? `<a href="#" data-goto="${esc(b.parcel)}">${esc(b.parcel.replace('parcel-', ''))}</a>` : undefined],
          ['Lot class', esc(b.parcelClass)],
          ['Year built', b.yearBuilt ? esc(b.yearBuilt) : undefined, b.yearSource === 'tax lot' ? 'tax record for the whole lot' : b.yearSource],
        ]), `New Jersey Office of GIS, Parcels and MOD-IV, ${esc(snap.parcels)}. Owner names are never downloaded.`)}
        ${b.historicNote ? section('Historic note', `<p>${esc(b.historicNote)}</p>`) : ''}
        ${correctionsBlock(b.corrections)}
        ${actions}
        <p class="src-note id-chip">${esc(b.id)}${b.osm?.id ? ` · <a href="https://www.openstreetmap.org/${esc(b.osm.id)}" target="_blank" rel="noopener">OSM ${esc(b.osm.id)}</a>` : ' · not in OpenStreetMap'}</p>`;
    }
    case 'parcel': {
      const p = sel.f;
      return `
        <div class="insp-kind">Tax lot</div>
        <h2 class="insp-title">${esc(p.address || p.parcelId)}</h2>
        <p class="insp-sub">${esc(p.classDesc || '')}</p>
        <div class="badges">${badge('measured', 'Tax record')}${p.verified ? badge('verified', 'Community-verified') : ''}</div>
        ${section('Tax record', kv([
          ['Block / lot', esc(`${p.block} / ${p.lot}`)],
          ['Class', esc([p.classCode, p.classDesc].filter(Boolean).join(' · '))],
          ['Land area', p.landAreaM2 ? `${num(p.landAreaM2)} m² <small>(${num(p.landAreaM2 * 10.7639)} sq ft)</small>` : undefined, 'from the lot outline'],
          ['Year built', p.yearBuilt ? esc(p.yearBuilt) : undefined],
          ['Residential units', p.units ? num(p.units) : undefined, 'condominium records'],
          ['Building code', esc(p.buildingDesc), 'as recorded'],
          ['Tax records', p.taxRecords && p.taxRecords > 1 ? num(p.taxRecords) : undefined, 'merged into this lot'],
        ]), `New Jersey Office of GIS, Parcels and MOD-IV, ${esc(snap.parcels)}. Owner names, mailing addresses and values are never downloaded. Lot lines are not a survey.`)}
        ${p.historicNote ? section('Historic note', `<p>${esc(p.historicNote)}</p>`) : ''}
        ${correctionsBlock(p.corrections)}
        ${actions}
        <p class="src-note id-chip">${esc(p.id)} · ${esc(p.parcelId)}</p>`;
    }
    case 'tree': {
      const t = sel.f;
      const form = treeForm(t);
      return `
        <div class="insp-kind">${t.park ? 'Park tree' : 'Street tree'}</div>
        <h2 class="insp-title">${esc(t.common || t.sci || 'Tree')}</h2>
        <p class="insp-sub"><em>${esc(t.sci || '')}</em></p>
        <div class="badges">${t.src === 'city' ? badge('measured', 'City tree inventory') : badge('measured', 'OpenStreetMap')}${t.moved ? badge('estimated', `Moved ${num(t.moved, 1)} m onto the bank`) : ''}${badge('illustrative', 'Crown shape illustrative')}${t.verified ? badge('verified', 'Community-verified') : ''}</div>
        ${section('Inventory record', kv([
          ['Trunk diameter', t.dbh ? `${esc(t.dbh)} in DBH <small>(${num(t.dbh * 2.54)} cm)</small>${t.dbhSuspect ? ' <span class="badge estimated">unusually large: please verify</span>' : ''}` : undefined],
          ['Condition', esc(t.condition)],
          ['Surveyed', esc(t.surveyed)],
          ['Site', esc(t.site)],
          ['Near', esc(t.address)],
          ['Under wires', t.wires ? 'Yes' : undefined],
          ['Genus', esc(t.genus)],
        ]), t.src === 'city' ? `Jersey City Office of Sustainability tree inventory, ${esc(snap.trees)}. City open data, used with credit.` : `OpenStreetMap natural=tree (snapshot ${esc(snap.osm)}).`)}
        ${section('As drawn', kv([
          ['Drawn height', `${num(form.height, 1)} m`],
          ['Drawn crown', `${num(form.crownR * 2, 1)} m wide`],
        ]), 'Illustrative only: derived from DBH with a generic rule, not a canopy measurement.')}
        ${t.note ? section('Note', `<p>${esc(t.note)}</p>`) : ''}
        ${correctionsBlock(t.corrections)}
        ${actions}
        <p class="src-note id-chip">${esc(t.id)}</p>`;
    }
    case 'road': {
      const r = sel.f;
      const kindLabel: Record<string, string> = { road: 'Street', sidewalk: 'Sidewalk', crossing: 'Crosswalk', cycleway: 'Cycleway', path: 'Path', steps: 'Steps', pedestrian: 'Pedestrian way' };
      return `
        <div class="insp-kind">${esc(kindLabel[r.kind] || 'Way')}</div>
        <h2 class="insp-title">${esc(r.name || kindLabel[r.kind])}</h2>
        <p class="insp-sub">OSM highway=${esc(r.hw)}${r.ref ? ` · Route ${esc(r.ref)}` : ''}</p>
        <div class="badges">${badge('measured', 'Centreline: OpenStreetMap')}${r.wSrc === 'osm' && r.wTag == null ? badge('measured', 'Width: OSM') : badge('estimated', 'Width: estimated')}${r.verified ? badge('verified', 'Community-verified') : ''}</div>
        ${section('Attributes', kv([
          ['Class', esc(r.hw)],
          ['Drawn width', `${num(r.w, 1)} m`, r.wTag != null ? `fitted between mapped sidewalks; ${r.wSrc === 'osm' ? 'OSM tag' : 'class and lanes'} gave ${num(r.wTag, 1)} m` : r.wSrc === 'osm' ? 'OSM width=*' : 'from class & lanes'],
          ['Lanes', r.lanes ? esc(r.lanes) : undefined],
          ['One-way', r.oneway ? 'Yes' : undefined],
          ['Speed limit', esc(r.maxspeed)],
          ['Surface', esc(r.surface)],
          ['Shared with', r.tracks ? 'Light Rail: tracks in the street' : undefined],
          ['Bike facility', esc(r.bike)],
          ['OSM width tag', r.osmWidthSuspect ? `${esc(r.osmWidthSuspect)} <small>ignored: looks like a right-of-way width</small>` : undefined],
          ['Bridge', r.bridge ? 'Yes' : undefined],
          ['Bikes against one-way', r.bikeContra ? 'Allowed (OSM)' : undefined],
        ]), `© OpenStreetMap contributors, ODbL. Snapshot ${esc(snap.osm)}. <a href="https://www.openstreetmap.org/way/${esc(r.id.replace('osm-way-', '').replace(/~\d+$/, ''))}" target="_blank" rel="noopener">View on OSM</a>`)}
        ${trafficSection(r, world)}
        ${correctionsBlock(r.corrections)}
        ${actions}
        <p class="src-note id-chip">${esc(r.id)}</p>`;
    }
    case 'station':
    case 'busstop': {
      const s = sel.f;
      return `
        <div class="insp-kind">${sel.kind === 'station' ? stopTitle(s) : 'Bus stop'}</div>
        <h2 class="insp-title">${esc(s.name)}</h2>
        <p class="insp-sub">${esc([s.operator, ...(s.routes || [])].filter(Boolean).join(' · '))}</p>
        <div class="badges">${badge('measured', 'OpenStreetMap')}${s.verified ? badge('verified', 'Community-verified') : ''}</div>
        ${section('Stop', kv([
          ['Accessible', s.wheelchair ? 'Wheelchair accessible' : 'Not recorded as accessible'],
          ['Platforms', s.underground ? 'Underground, not drawn' : undefined],
          ['Entrances', s.entrances ? `${s.entrances} mapped at street level` : undefined],
          ['Opened', esc(s.opened)],
          ['Stop number', esc(s.stopNumber)],
          ['Shelter', s.shelter ? 'Yes' : undefined],
          ['Ground elev.', `${num(s.g, 1)} m`],
        ]), `© OpenStreetMap contributors, ${esc(snap.osm)}.${sel.kind === 'busstop' ? ' Routes are those mapped within 14 m of the stop.' : s.mode === 'light_rail' ? ' Shelters, signs, poles and trams are illustrative; the trams run to no timetable.' : s.mode === 'path' ? ' The design of the street entrances is illustrative.' : ''}`)}
        ${correctionsBlock(s.corrections)}
        ${actions}
        <p class="src-note id-chip">${esc(s.id)}</p>`;
    }
    case 'poi': {
      const p = sel.f;
      return `
        <div class="insp-kind">Place</div>
        <h2 class="insp-title">${esc(p.name)}</h2>
        <p class="insp-sub">${esc([p.kind?.replace(/_/g, ' '), p.addr].filter(Boolean).join(' · '))}</p>
        <div class="badges">${p.local ? badge('verified', p.opens ? 'News reports' : 'Local knowledge') + badge(p.local.placedSrc, p.local.placedSrc === 'measured' ? 'Building: by address' : p.local.placedSrc === 'verified' ? 'Building: seen in a photo' : 'Building: estimated') : badge('measured', 'OpenStreetMap')}${p.verified ? badge('verified', 'Community-verified') : ''}</div>
        ${closedNote(p)}${soonNote(p)}
        ${p.baseline?.name ? `<p class="src-note">On the map as ${esc(p.baseline.name)}.</p>` : ''}
        ${p.local ? `<p class="src-note">Not on the map. ${esc(p.local.placed)}</p>` : ''}
        ${p.drawnFrom ? `<p class="src-note">Drawn from: ${esc(p.drawnFrom)}. ${esc(p.drawnWhy)}</p>` : ''}
        ${linkButtons(p) ? `<div class="links">${linkButtons(p)}</div>` : ''}
        ${p.linkSrc ? `<p class="src-note">${{ opened: 'Site opened and checked', search: 'Found by searching the business’s own site, which turns away automated checks', toast: 'No working site of its own was found. The menu is the restaurant’s page on Toast, an ordering service, found by search' }[p.linkSrc]}, ${esc(world.meta.linksChecked)}. Menus change, so ask the restaurant if it matters.</p>` : isFood(p) && !p.closed ? `<p class="src-note">No website or menu of its own was found, ${esc(world.meta.linksChecked)}.</p>` : ''}
        ${section('Details', kv([
          ['Heritage', esc(p.heritage)],
          ['Website', p.website && /^https?:\/\//i.test(p.website) ? `<a href="${esc(p.website)}" target="_blank" rel="noopener noreferrer">${esc(host(p.website))}</a>` : undefined],
          ['Wikipedia', p.wikipedia ? `<a href="https://en.wikipedia.org/wiki/${esc(p.wikipedia.replace(/^en:/, ''))}" target="_blank" rel="noopener">${esc(p.wikipedia.replace(/^en:/, ''))}</a>` : undefined],
        ]))}
        ${correctionsBlock(p.corrections)}
        ${actions}
        <p class="src-note id-chip">${esc(p.id)}</p>`;
    }
    case 'fence': {
      const f = sel.f;
      return `
        <div class="insp-kind">Fence</div>
        <h2 class="insp-title">${esc(f.name)}</h2>
        <div class="badges">${badge('verified', 'Local knowledge')}${badge(f.heightSrc as 'estimated', 'Height: estimated')}${badge('illustrative', 'Design: illustrative')}</div>
        ${section('Details', kv([
          ['Material', esc(f.material)],
          ['Height', `${num(f.height, 2)} m <small>(${num(f.height / 0.3048)} ft)</small>`, esc(f.heightWhy)],
          ['Length', `${num(f.metres)} m`],
          ['Openings', `${f.openings}`, 'where a mapped dock or path meets the shore; real gates may differ'],
        ]), `Described by someone who knows the place, ${esc(f.date)}. No public dataset records it. It is drawn along the OpenStreetMap shoreline.`)}
        <div class="actions">${CONFIG.modes.includes('walk') ? '<button class="btn ghost" data-act="walk">Walk here</button>' : ''}<button class="btn ghost" data-act="copylink">Copy link</button></div>
        <p class="src-note id-chip">${esc(f.id)}</p>`;
    }
    case 'curb': {
      const c = sel.f, q = curbFacts(c), city = world.curbs!;
      return `
        <div class="insp-kind">Curb, ${esc(c.name)}</div>
        <h2 class="insp-title">${esc(q.title)}</h2>
        <div class="badges">${c.kind === 'zone' ? badge('measured', 'City record, 2020') : c.kind === 'no' ? badge('estimated', 'Reach: estimated from the map') : ''}</div>
        ${section('Parking', kv([
          ['Why', q.why ? esc(q.why) : undefined, q.note],
          ['Rule', esc(q.rule), q.unsure ? 'The city\'s records for this street disagree.' : c.kind === 'unknown' && q.rule ? 'The rest of the street. It may not hold here.' : undefined],
          ['Right now', esc(q.today)],
          ['Length', `${num(c.metres / .3048)} ft`],
        ]), `<b>The sign on the street decides.</b> Meters, street cleaning, loading zones and stop signs are not in this map.${c.kind === 'no' && c.why !== 'tagged' ? ` Law: <a href="${LAW.url}" target="_blank" rel="noopener">${LAW.name}</a>. Crosswalks${c.why === 'hydrant' ? ' and hydrants' : ''}: © OpenStreetMap contributors${c.hydrant?.startsWith('local') ? '; this hydrant was recorded by a resident' : ''}.` : ''}${q.texts.length ? ` Zones: <a href="${esc(city.page)}" target="_blank" rel="noopener">City of Jersey City</a>, as of ${esc(city.updated)}.` : ''}`)}
        ${q.texts.length ? `<details><summary>The city's words</summary>${q.texts.map((t) => `<p class="src-note">${esc(t)}</p>`).join('')}</details>` : ''}
        <p class="src-note id-chip">${esc(c.id)}</p>`;
    }
    case 'landcover': {
      const l = sel.f, label = LAND[l.kind] ?? l.kind;
      const [, type, id] = l.id.split('~')[0].match(/^osm-(\w+)-(\d+)$/) ?? [];
      return `
        <div class="insp-kind">${esc(label)}</div>
        <h2 class="insp-title">${esc(l.name ?? `Unnamed ${label.toLowerCase()}`)}</h2>
        <div class="badges">${badge('measured', 'OpenStreetMap')}</div>
        ${section('Details', kv([
          ['Operator', esc(l.operator)],
          ['Access', esc(l.access)],
          ['Area drawn', l.kind === 'water' ? undefined : `${num(l.area)} m²`],
          ['Deck height', l.deck === undefined ? undefined : `${num(l.deck, 1)} m`, l.deckSrc === 'measured' ? `NAVD88, lidar ${esc(snap.lidar)}${l.floating ? ', at that day\'s tide' : ''}` : 'estimated from similar docks'],
          ['Type', l.kind === 'pier' ? (l.floating ? 'Floating' : 'Fixed') : undefined],
          ['Record', type ? `<a href="https://www.openstreetmap.org/${type}/${id}" target="_blank" rel="noopener">${type}/${id}</a>` : undefined],
        ]), `© OpenStreetMap contributors, ${esc(snap.osm)}.${l.nameSource ? ` Name from ${esc(l.nameSource)}.` : ''}${l.kind === 'pier' ? ' Edges, piles and finishes are illustrative.' : l.kind === 'water' ? ' Drawn at the level in the elevation model, −0.7 m. Ripples and colour are illustrative.' : ''}`)}
        <div class="actions">${l.kind !== 'water' && CONFIG.modes.includes('walk') ? '<button class="btn ghost" data-act="walk">Walk here</button>' : ''}<button class="btn ghost" data-act="copylink">Copy link</button></div>
        <p class="src-note id-chip">${esc(l.id)}</p>`;
    }
  }
}

/** Fields offered in the correction template, with current values. */
function editableSnapshot(sel: Selection): { layer: string; set: Record<string, unknown> } {
  switch (sel.kind) {
    case 'building': {
      const b = sel.f;
      return { layer: 'buildings', set: { name: b.name ?? null, height_m: b.h, stories: b.stories ?? b.osm?.levels ?? null, address: b.address ?? null, year_built: b.yearBuilt ?? null, use: b.use ?? null, historic_note: b.historicNote ?? null } };
    }
    case 'parcel': return { layer: 'parcels', set: { address: sel.f.address ?? null, historic_note: sel.f.historicNote ?? null } };
    case 'tree': return { layer: 'trees', set: { common_name: sel.f.common ?? null, scientific_name: sel.f.sci ?? null, dbh_in: sel.f.dbh ?? null, condition: sel.f.condition ?? null, planted: sel.f.planted ?? null } };
    case 'road': return { layer: 'roads', set: { name: sel.f.name ?? null, bike: sel.f.bike ?? null, width_m: sel.f.wTag ?? sel.f.w, surface: sel.f.surface ?? null } };
    case 'station': case 'busstop': return { layer: 'stops', set: { name: sel.f.name, wheelchair: !!sel.f.wheelchair } };
    case 'poi': return { layer: 'pois', set: { name: sel.f.name, website: sel.f.website ?? null } };
    case 'curb': return { layer: 'curbs', set: {} }; // hydrants are kept in config/local_features.json
    case 'fence': return { layer: 'fences', set: {} }; // kept in config/local_features.json
    case 'landcover': return { layer: 'landcover', set: {} }; // not correctable here; the inspector links to OpenStreetMap instead
  }
}

export function selectionCentre(sel: Selection): [number, number] {
  const f = sel.f as unknown as { c?: number[]; x?: number; y?: number; rings?: number[][][] };
  if (sel.kind === 'building') return sel.f.c;
  if (sel.kind === 'fence') { const c = [...sel.f.pieces].sort((a, b) => b.length - a.length)[0], m = Math.floor(c.length / 4) * 2; return [c[m], c[m + 1]]; }
  if (sel.kind === 'road' || sel.kind === 'curb') { const c = sel.f.c; const m = Math.floor(c.length / 4) * 2; return [c[m], c[m + 1]]; }
  if (sel.kind === 'parcel' || sel.kind === 'landcover') { const r = sel.kind === 'parcel' ? sel.f.rings[0][0] : sel.f.rings[0]; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; } return [x / (r.length / 2), y / (r.length / 2)]; }
  return [f.x!, f.y!];
}

export function correctionTemplate(sel: Selection, world: World) {
  const [x, y] = selectionCentre(sel);
  const [lon, lat] = toLonLat(world.meta, x, y);
  const today = new Date().toISOString().slice(0, 10);
  const snap = editableSnapshot(sel);
  const json = {
    id: `c-${today.replace(/-/g, '')}-${sel.f.id.replace(/[^a-z0-9]/gi, '').slice(-8)}`,
    target: sel.f.id,
    set: Object.fromEntries(Object.entries(snap.set).filter(([, v]) => v !== null)),
    method: 'field-observation | photo | documentary | permit | measurement | local-knowledge',
    source: 'Describe your source: site visit, photo, building permit, assessor card, historic atlas…',
    sourceUrl: '',
    date: today,
    observed: today,
    photo: 'evidence/YYYY-MM-DD-short-description.jpg',
    contributor: 'your name or handle',
    note: 'Edit only the fields in "set" you are correcting and delete the rest.',
    _context: { layer: snap.layer, lat: +lat.toFixed(6), lon: +lon.toFixed(6), current: snap.set, editable: Object.keys(snap.set), viewer: `#select=${sel.f.id}` },
  };
  const jsonText = JSON.stringify(json, null, 2);
  const title = `Correction: ${(sel.f as { name?: string; address?: string }).name || (sel.f as { address?: string }).address || sel.f.id}`;
  const issue = `### Feature\n\`${sel.f.id}\` (${snap.layer}) at ${lat.toFixed(6)}, ${lon.toFixed(6)}\n\n### What is wrong?\n<!-- e.g. "This building is 4 storeys, not 3" -->\n\n### What should it be?\n\n### Evidence (date + source or photo)\n- Date observed: ${today}\n- Source / link / photo:\n\n### Current values\n\`\`\`json\n${JSON.stringify(snap.set, null, 2)}\n\`\`\`\n\n### Ready-to-merge correction (optional)\n\`\`\`json\n${jsonText}\n\`\`\`\n`;
  const issueUrl = CONFIG.repoUrl ? `${CONFIG.repoUrl}/issues/new?${new URLSearchParams({ title, body: issue, labels: 'correction' })}` : '';
  return { jsonText, issue, issueUrl, title };
}
