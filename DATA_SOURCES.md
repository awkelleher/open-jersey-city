# Data sources

What each layer is built from, how it is requested and under what terms. `layers/catalog.json` holds the same facts for each layer, with counts and gaps.

## OpenStreetMap

Requested through the Overpass API by `scripts/fetch_all.mjs` on 2026-12-29: buildings and building parts, highways, parks, water, piers, addresses, named places and points of interest.

Terms: © OpenStreetMap contributors, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Databases derived from it must be shared under the same license.

## USGS 3DEP lidar

Project `NJ_NE6County_B23`, flown 2025-03-24, tiles K6D14, K6D15, K7B2 and K7B3. Coordinates are NAD83(2011) New Jersey state plane in US survey feet (EPSG:6527), heights NAVD88. Everything is converted to metres. Public domain.

`scripts/python/measure_elevation.py` writes `data/derived/building_heights.json`, which is committed so a bake does not need the raw tiles.

## USGS 3DEP elevation model

The 1 m bare-earth model from the same survey, resampled to 5 m. Public domain.

## New Jersey parcels

New Jersey Office of GIS, Parcels and MOD-IV Composite. Only block, lot, location, class, building description, year built and geometry are requested. The layer also carries owner names, mailing addresses, values and sales. Those are never requested, and `npm run verify` checks for them.

Terms: public data, credit NJOGIS. The full terms were not confirmed.

The building code in the parcel layer (for example `3S-BT-B-D-4U-H`) is read with the table on page 18 of the [MOD-IV User Manual](https://www.nj.gov/treasury/taxation/pdf/lpt/modIVmanual.pdf), October 2018.

## National Register surveys

Nomination forms for the Paulus Hook (1980, extended 1984) and Van Vorst Park (1977, extended 1984) historic districts, published on Jersey City's open data portal. Building types, facings and storey counts were read by hand from scanned text into `config/historic_inventory.json`.

Terms: the portal states no license. Only facts were copied. The Paulus Hook extension form lists owners; that list was not copied, and neither were any photographs.

## New Jersey 2025 aerial imagery

NJ Office of Information Technology, Office of GIS. Used by eye only so far: to confirm the two Vantage towers and trace the outline of one. No imagery is included in the repository.

## Published heights

[List of tallest buildings in Jersey City](https://en.wikipedia.org/wiki/List_of_tallest_buildings_in_Jersey_City), revision 1386335969, read on 2026-12-29. Used to test the model, and as the drawn height of Vantage Tower Two only.

## Planned, not used yet

- **Jersey City 2021 tree inventory**, Office of Sustainability, collected from 2020-11-23 to 2021-08-05. 1,322 records in the area. No license is stated.
- **Transit**: OpenStreetMap tracks and stops for PATH, Hudson-Bergen Light Rail, buses and ferries. The published PATH schedule feed expired on 2026-06-01.
- **Traffic**: federal HPMS 2023 volumes. Terms not confirmed.

## Not used

Google Street View, Google 3D Tiles, Yelp photos, or anything else that cannot be redistributed. No paid service or API key.

## Coordinates

Local metres east and north of 40.715, −74.0375, on an equirectangular tangent plane. Heights are NAVD88.
