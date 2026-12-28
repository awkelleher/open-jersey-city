#!/usr/bin/env node
// Fetch every public source Open Brookline uses into data/raw/ (cache-first).
//
//   node scripts/fetch_all.mjs            # use cache where present
//   node scripts/fetch_all.mjs --refresh  # re-download everything
//   node scripts/fetch_all.mjs osm terrain  # only some groups
//
// Groups: brookline, massgis, osm, mbta, terrain, traffic, ortho

import { arcgisLayer, overpass, cachedJSON, cachedBinary, writeJSON, rawPath } from './lib/fetchers.mjs';
import { BBOX, OSM_RELATION } from './lib/geo.mjs';

const want = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const run = (g) => want.length === 0 || want.includes(g);

const BKL = 'https://services1.arcgis.com/Oknk0tvfHOElpgGU/arcgis/rest/services';
const MASSGIS = 'https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services';

// Parcel owner names / mailing addresses are public assessor records, but Open
// Brookline deliberately does NOT download or republish them: a 3D map does not
// need personal names attached to homes.
const PARCEL_FIELDS = [
  'OBJECTID', 'PARCEL_ID', 'BLOCK', 'LOT', 'SUB', 'CLASS_CODE', 'CLASS_CODE_DESC', 'N_CODE', 'N_CODE_DESC',
  'PAR_ADD_NO_1', 'PAR_ADD_NO_2', 'PAR_ADD_ST_1', 'PAR_ADD_ST_2', 'TOT_LND_AREA', 'TOT_FIN_AREA',
  'LAND_VALUE', 'BLDG_VALUE', 'TOT_VALUE', 'LOC_ID', 'PARCELID',
].join(',');
const MASSGIS_PARCEL_FIELDS = 'LOC_ID,MAP_PAR_ID,PROP_ID,YEAR_BUILT,STYLE,STORIES,UNITS,USE_CODE,SITE_ADDR,FY,ZONING,BLD_AREA,RES_AREA,NUM_ROOMS,LOT_SIZE';

async function brookline() {
  console.log('Town of Brookline GIS (ArcGIS Online org "Town-of-Brookline.MA")');
  await arcgisLayer('brookline_buildings.geojson', `${BKL}/BuildingFootprint/FeatureServer/0`);
  await arcgisLayer('brookline_parcels.geojson', `${BKL}/Parcels/FeatureServer/0`, { outFields: PARCEL_FIELDS });
  await arcgisLayer('brookline_addresses.geojson', `${BKL}/AddressPoint/FeatureServer/1`, {
    outFields: 'OBJECTID,FullAddress,SiteAddress,AddNum,FullStreetName,Unit,ZIP,PARCEL_ID,PARCELID,BUILDING_ID,ADDRESS_ID,CLASS_CODE_DESC,ZONECLASS,ZONEDESC,LU_DESC',
    pageSize: 2000,
  });
  await arcgisLayer('brookline_trees.geojson', `${BKL}/Brookline_Tree_Viewer_Web_WFL1/FeatureServer/0`, {
    outFields: 'OBJECTID,TAG_ID,ID,ADDRESS,STRNUM,STREETNAME,DBH,YR_PLANT,CONDITION,PARKTREE,MULTITRUNK,OV_WIRE,CommonName,ScientificName,Genus,Species,Cultivar,TreeCode,IsStump,last_edited_date',
    pageSize: 2000,
  });
  await arcgisLayer('brookline_storefronts.geojson', `${BKL}/Storefront_Survey_View_Layer/FeatureServer/0`, {
    outFields: 'ObjectID,BusinessName,Address,AddressNumber,AddressStreet,CommercialArea,SurveyArea,ActiveorVacant,BusinessType,ChainType,Surveyed2025,EditDate',
  });
  await arcgisLayer('brookline_commercial_areas.geojson', `${BKL}/CommercialAreas/FeatureServer/4`);
}

async function massgis() {
  console.log('MassGIS (Commonwealth of Massachusetts)');
  await arcgisLayer('massgis_l3_parcels_brookline_attrs.json', `${MASSGIS}/Massachusetts_Property_Tax_Parcels/FeatureServer/0`, {
    where: 'TOWN_ID=46',
    outFields: MASSGIS_PARCEL_FIELDS,
    geometry: false,
    pageSize: 2000,
  });
  await arcgisLayer('massgis_mhc_inventory_brookline.geojson', `${MASSGIS}/MHC_Inventory_GDB/FeatureServer/0`, {
    where: "TOWN_NAME='Brookline'",
  });
}

async function osm() {
  console.log('OpenStreetMap via Overpass API');
  const area = `area(id:${3600000000 + OSM_RELATION})->.bk;`;
  const bb = `(${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east})`;
  const head = '[out:json][timeout:180];';
  await overpass('osm_boundary.json', `${head}rel(${OSM_RELATION});out geom;`);
  await overpass('osm_places.json', `${head}${area}node(area.bk)[place];out;`);
  await overpass('osm_street_furniture.json', `${head}${area}(
  nwr(area.bk)[amenity~"^(bench|post_box|waste_basket|bicycle_parking|bicycle_rental|drinking_water|telephone|shelter|recycling|vending_machine|fountain|clock)$"];
  nwr(area.bk)[highway~"^(street_lamp|bus_stop|crossing|traffic_signals|stop|give_way)$"];
  nwr(area.bk)[public_transport~"^(platform|station)$"];
  nwr(area.bk)[emergency~"^(fire_hydrant|phone)$"];
  nwr(area.bk)[leisure~"^(playground|pitch|picnic_table)$"];
  nwr(area.bk)[man_made~"^(street_cabinet|flagpole|planter)$"];
);out center geom tags;`);
  await overpass('osm_highways.json', `${head}${area}way(area.bk)[highway];out geom;`);
  await overpass(
    'osm_green_water.json',
    `${head}(
      way[leisure~"^(park|garden|nature_reserve|golf_course|playground|pitch|recreation_ground|common|dog_park|sports_centre|track)$"]${bb};
      rel[leisure~"^(park|garden|nature_reserve|golf_course|recreation_ground|common)$"]${bb};
      way[landuse~"^(grass|recreation_ground|cemetery|forest|meadow|village_green|reservoir|basin)$"]${bb};
      rel[landuse~"^(grass|recreation_ground|cemetery|forest|meadow|reservoir|basin)$"]${bb};
      way[natural~"^(water|wood|wetland|scrub|grassland)$"]${bb};
      rel[natural~"^(water|wood|wetland|scrub)$"]${bb};
      way[amenity=grave_yard]${bb};
      way[waterway~"^(river|stream|canal|brook)$"]${bb};
    );out geom;`
  );
  await overpass('osm_trees.json', `${head}${area}(node(area.bk)[natural=tree];way(area.bk)[natural=tree_row];);out geom;`);
  await overpass(
    'osm_transit.json',
    `${head}(
      way[railway~"^(light_rail|tram|subway|rail)$"]${bb};
      node[railway~"^(station|halt|tram_stop|stop)$"]${bb};
      node[public_transport~"^(station|stop_position|platform)$"]["light_rail"="yes"]${bb};
      way[public_transport=platform][railway=platform]${bb};
    );out geom;`
  );
  await overpass('osm_bus_routes.json', `${head}${area}rel(area.bk)[route=bus];out geom;`);
  await overpass(
    'osm_pois.json',
    `${head}${area}(
      nwr(area.bk)[name][amenity];
      nwr(area.bk)[name][tourism];
      nwr(area.bk)[name][historic];
      nwr(area.bk)[name][leisure~"^(park|garden|nature_reserve|playground|sports_centre|golf_course|stadium)$"];
      nwr(area.bk)[name][shop];
      nwr(area.bk)[name][office~"^(government)$"];
      nwr(area.bk)[name][building~"^(civic|public|school|church|government|museum|library|university|college|hospital)$"];
    );out center tags;`
  );
  await overpass(
    'osm_building_tags.json',
    `${head}${area}(
      way(area.bk)[building][name];
      way(area.bk)[building]["building:levels"];
      way(area.bk)[building][height];
      way(area.bk)[building]["roof:shape"];
      way(area.bk)[building]["building:material"];
      rel(area.bk)[building][name];
    );out center tags;`
  );
}

async function mbta() {
  console.log('MBTA V3 API (public, no key; low rate limit so we make few calls)');
  const api = 'https://api-v3.mbta.com';
  for (const r of ['Green-C', 'Green-D', 'Green-B', 'Green-E']) {
    await cachedJSON(`mbta_stops_${r}.json`, `${api}/stops?filter[route]=${r}&fields[stop]=name,latitude,longitude,wheelchair_boarding,municipality,platform_name,description`);
    await cachedJSON(`mbta_shapes_${r}.json`, `${api}/shapes?filter[route]=${r}`);
    await new Promise((res) => setTimeout(res, 3500));
  }
  await cachedJSON('mbta_routes_light_rail.json', `${api}/routes?filter[type]=0,1`);
  await new Promise((res) => setTimeout(res, 3500));
  const lat = (BBOX.north + BBOX.south) / 2;
  const lon = (BBOX.east + BBOX.west) / 2;
  await cachedJSON(
    'mbta_bus_stops.json',
    `${api}/stops?filter[route_type]=3&filter[latitude]=${lat}&filter[longitude]=${lon}&filter[radius]=0.05&fields[stop]=name,latitude,longitude,wheelchair_boarding,municipality,on_street,at_street&include=route`
  );
}

// Terrarium-encoded elevation tiles (Mapzen / AWS Open Data "Terrain Tiles").
// In the US the underlying data is USGS 3DEP / NED.
export const TERRAIN_Z = 14;
async function terrain() {
  console.log(`AWS Terrain Tiles (terrarium, z${TERRAIN_Z})`);
  const { lonToTileX, latToTileY } = await import('./lib/geo.mjs');
  const x0 = Math.floor(lonToTileX(BBOX.west, TERRAIN_Z));
  const x1 = Math.floor(lonToTileX(BBOX.east, TERRAIN_Z));
  const y0 = Math.floor(latToTileY(BBOX.north, TERRAIN_Z));
  const y1 = Math.floor(latToTileY(BBOX.south, TERRAIN_Z));
  const tiles = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    await cachedBinary(`terrain/terrarium_${TERRAIN_Z}_${x}_${y}.png`, `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${TERRAIN_Z}/${x}/${y}.png`);
    tiles.push([x, y]);
  }
  writeJSON(rawPath('terrain/index.json'), { z: TERRAIN_Z, x0, x1, y0, y1, tiles, fetched: new Date().toISOString(), url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png' }, true);
  console.log(`  terrain tiles: ${tiles.length}`);
}


// MassDOT Road Inventory traffic attributes (AADT and its derivation) for Brookline
// (City = 46). Spatial envelope queries fail on this service; attribute queries work.
async function traffic() {
  console.log('MassDOT Traffic Inventory (year-end), City=46');
  await arcgisLayer('massdot_traffic_inventory_brookline.geojson', 'https://gis.massdot.state.ma.us/arcgis/rest/services/Roads/TrafficInventoryYearEnd/FeatureServer/1', {
    where: 'City=46',
    outFields: 'OBJECTID,route_id,from_measure,to_measure,St_Name,AADT,AADT_Year,AADT_Deriv,K_Factor,D_Factor,F_F_Class,Num_Lanes,Opp_Lanes,Facility,Av_Pct_SUT,Av_Pct_CT,Urban_Type,Length',
    pageSize: 1000,
  });
}

// MassGIS 2025 aerial imagery (public domain: "No restrictions apply to these data").
// Spring 2025, leaf-off, 15 cm source resolution; we cache z17 tiles (~0.88 m/pixel here)
// for roof colour sampling and a downsampled ground texture. See scripts/bake_ortho.mjs.
export const ORTHO_Z = 17;
export const ORTHO_URL = 'https://tiles.arcgis.com/tiles/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Aerial_Imagery_2025/MapServer/tile/{z}/{y}/{x}';
async function ortho() {
  console.log(`MassGIS 2025 aerial imagery tiles (z${ORTHO_Z})`);
  const { lonToTileX, latToTileY } = await import('./lib/geo.mjs');
  const x0 = Math.floor(lonToTileX(BBOX.west, ORTHO_Z)), x1 = Math.floor(lonToTileX(BBOX.east, ORTHO_Z));
  const y0 = Math.floor(latToTileY(BBOX.north, ORTHO_Z)), y1 = Math.floor(latToTileY(BBOX.south, ORTHO_Z));
  const jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push([x, y]);
  let done = 0, failed = 0;
  const worker = async () => {
    while (jobs.length) {
      const [x, y] = jobs.shift();
      const url = ORTHO_URL.replace('{z}', ORTHO_Z).replace('{y}', y).replace('{x}', x);
      try { await cachedBinary(`ortho/z${ORTHO_Z}_${x}_${y}.jpg`, url); } catch (e) { failed++; console.error(`  tile ${x},${y}: ${e.message}`); }
      if (++done % 100 === 0) console.log(`  ${done} tiles`);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  writeJSON(rawPath('ortho/index.json'), { z: ORTHO_Z, x0, x1, y0, y1, failed, fetched: new Date().toISOString(), url: ORTHO_URL, source: 'MassGIS Massachusetts Aerial Imagery 2025 (public domain)' }, true);
  console.log(`  ortho tiles: ${(x1 - x0 + 1) * (y1 - y0 + 1)} (${failed} failed)`);
}

const groups = { brookline, massgis, osm, mbta, terrain, traffic, ortho };
for (const [name, fn] of Object.entries(groups)) {
  if (!run(name)) continue;
  try {
    await fn();
  } catch (e) {
    console.error(`!! ${name} failed: ${e.stack || e}`);
    process.exitCode = 1;
  }
}
