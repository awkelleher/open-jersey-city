#!/usr/bin/env node
// Fetch the public sources for the area in config/area.json into data/raw/ (cache-first).
//
//   node scripts/fetch_all.mjs            # use cache where present
//   node scripts/fetch_all.mjs --refresh  # re-download everything
//   node scripts/fetch_all.mjs osm        # only some groups
//
// Groups: parcels, osm, transit, trees, parking, skyline, history. Lidar, terrain and aerial imagery are
// large binary files, fetched by the scripts in scripts/python/.

import fs from 'node:fs';
import { arcgisLayer, cachedBinary, cachedJSON, overpass } from './lib/fetchers.mjs';
import { AREA } from './lib/area.mjs';
import { BBOX, project, unproject } from './lib/geo.mjs';

const want = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const run = (g) => want.length === 0 || want.includes(g);

// The state layer also carries owner names, mailing addresses and sale
// records. They are deliberately never requested: a 3D map does not need
// personal details attached to homes. `npm run verify` checks this list.
const PARCEL_FIELDS = [
  'OBJECTID', 'PAMS_PIN', 'PCLBLOCK', 'PCLLOT', 'PCLQCODE', 'PROP_CLASS', 'PROP_LOC', 'BLDG_DESC', 'LAND_DESC',
  'CALC_ACRE', 'PROP_USE', 'BLDG_CLASS', 'YR_CONSTR', 'DWELL', 'COMM_DWELL', 'MUN_NAME', 'PCLLASTUPD',
].join(',');

async function parcels() {
  const { url, municipalityField, municipalityValue } = AREA.sources.parcels;
  console.log('Parcels + MOD-IV (NJOGIS)');
  await arcgisLayer('parcels.geojson', url, {
    where: `${municipalityField}='${municipalityValue}'`, outFields: PARCEL_FIELDS, bbox: BBOX, pageSize: 1000,
  });
}

async function osm() {
  console.log('OpenStreetMap via Overpass API');
  const box = (b) => `(${b.south},${b.west},${b.north},${b.east})`;
  const bb = box(BBOX);
  // Water continues past the modelled area so the river does not stop at its edge.
  const [x0, y0] = project(BBOX.west, BBOX.south), [x1, y1] = project(BBOX.east, BBOX.north), m = AREA.contextMargin + 50;
  const [west, south] = unproject(x0 - m, y0 - m), [east, north] = unproject(x1 + m, y1 + m);
  const wide = box({ south, west, north, east });
  const head = '[out:json][timeout:180];';
  await overpass('osm_buildings.json', `${head}(way[building]${bb};rel[building]${bb};way["building:part"]${bb};rel["building:part"]${bb};);out geom;`);
  await overpass('osm_highways.json', `${head}way[highway]${bb};out geom;`);
  await overpass('osm_places.json', `${head}node[place]${bb};out;`);
  await overpass('osm_addresses.json', `${head}node["addr:housenumber"]["addr:street"]${bb};out;`);
  await overpass('osm_green_water.json', `${head}(
      way[leisure~"^(park|garden|nature_reserve|playground|pitch|recreation_ground|common|dog_park|track)$"]${bb};
      rel[leisure~"^(park|garden|nature_reserve|recreation_ground|common)$"]${bb};
      way[landuse~"^(grass|recreation_ground|cemetery|forest|meadow|village_green)$"]${bb};
      rel[landuse~"^(grass|recreation_ground|cemetery|forest|meadow)$"]${bb};
      way[natural~"^(wood|scrub|grassland)$"]${bb};
      way[natural~"^(water|wetland)$"]${wide};
      rel[natural~"^(water|wetland)$"]${wide};
      way[natural=coastline]${wide};
      way[man_made=pier]${bb};
      rel[man_made=pier]${bb};
    );out geom;`);
  await overpass('osm_pois.json', `${head}(
      nwr[name][amenity]${bb};
      nwr[name][tourism]${bb};
      nwr[name][historic]${bb};
      nwr[name][leisure~"^(park|garden|nature_reserve|playground|sports_centre|marina)$"]${bb};
      nwr[name][shop]${bb};
      nwr[name][office=government]${bb};
    );out center tags;`);
}

async function transit() {
  console.log('Transit and street furniture (OpenStreetMap)');
  const bb = `(${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east})`, head = '[out:json][timeout:180];';
  await overpass('osm_transit.json', `${head}(
      way[railway~"^(light_rail|tram|subway|rail)$"]${bb};
      way[railway=platform]${bb};
      node[railway~"^(station|halt|stop|subway_entrance)$"]${bb};
      nwr[amenity=ferry_terminal]${bb};
      way[route=ferry]${bb};
      node[highway=bus_stop]${bb};
    );out geom;`);
  await overpass('osm_bus_routes.json', `${head}rel[route=bus]${bb};out geom${bb};`);
  await overpass('osm_furniture.json', `${head}(
      nwr[amenity~"^(bench|post_box|waste_basket|bicycle_parking|bicycle_rental|drinking_water)$"]${bb};
      nwr[amenity=shelter][shelter_type=public_transport]${bb};
      nwr[leisure=picnic_table]${bb};
      node[emergency=fire_hydrant]${bb};
      node[highway~"^(street_lamp|traffic_signals)$"]${bb};
    );out center tags;`);
}

// The city's records also name the surveyor who last edited each tree, in two
// fields. Like parcel owners, those are never requested.
const TREE_FIELDS = ['id', 'geo_point_2d', 'active', 'spp_com', 'spp_bot', 'dbh', 'cond', 'spacetype', 'ohutility', 'length', 'width', 'address', 'street', 'onstr', 'inspect_dt'];

async function trees() {
  const { url } = AREA.sources.trees;
  console.log('Trees (Jersey City inventory, OpenStreetMap)');
  const q = new URLSearchParams({ select: TREE_FIELDS.join(','), where: `in_bbox(geo_point_2d,${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east})` });
  await cachedJSON('city_trees.json', `${url}/exports/json?${q}`);
  const bb = `(${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east})`;
  await overpass('osm_trees.json', `[out:json][timeout:120];(node[natural=tree]${bb};way[natural=tree_row]${bb};);out geom;`);
}

// The city's permit parking zones, street by street.
async function parking() {
  if (!AREA.sources.parking) return;
  console.log('Parking zones (Jersey City)');
  const list = await cachedJSON('parking_zones.json', `${AREA.sources.parking.url}/exports/json?${new URLSearchParams({ select: 'geo_shape,right_zone,right_path,right_rule' })}`);
  console.log(`  ${list.length} records`);
}

// Buildings and shoreline across the river, for the view only.
async function skyline() {
  if (!AREA.backdrop) return;
  const { buildings, shoreFetch: s } = AREA.backdrop;
  console.log('Skyline (OpenStreetMap)');
  for (const [i, b] of buildings.entries()) {
    const box = `(${b.south},${b.west},${b.north},${b.east})`, at = b.levels ? `[~"^(height|building:levels)$"~"."]${box}` : `[height]${box}(if:number(t["height"])>=${b.minHeight})`;
    await overpass(`osm_skyline_${i + 1}.json`, `[out:json][timeout:180];(way[building]${at};rel[building]${at};way["building:part"]${at};rel["building:part"]${at};);out geom;`);
  }
  if (AREA.backdrop.statue) await overpass('osm_statue.json', `[out:json][timeout:60];node(${AREA.backdrop.statue.osm.split('/')[1]});out;`);
  await overpass('osm_shoreline.json', `[out:json][timeout:180];way[natural=coastline](${s.south},${s.west},${s.north},${s.east});out geom;`);
}

// Old pictures for the history walk, one at a time: the archives limit how fast they can be read.
async function history() {
  const file = new URL('../config/history_tour.json', import.meta.url);
  if (!fs.existsSync(file)) return;
  console.log('History pictures (Library of Congress, Wikimedia Commons)');
  for (const p of Object.values(JSON.parse(fs.readFileSync(file, 'utf8')).pictures)) await cachedBinary(`history/${p.raw}`, p.url);
}

const groups = { parcels, osm, transit, trees, parking, skyline, history };
for (const [name, fn] of Object.entries(groups)) {
  if (!run(name)) continue;
  try {
    await fn();
  } catch (e) {
    console.error(`!! ${name} failed: ${e.stack || e}`);
    process.exitCode = 1;
  }
}
