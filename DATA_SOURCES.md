# Data sources

What each layer is built from, how it is requested and under what terms. `layers/catalog.json` holds the same facts for each layer, with counts and gaps.

## OpenStreetMap

Requested through the Overpass API by `scripts/fetch_all.mjs` on 2026-12-29: buildings and building parts, highways, parks, water, piers, addresses, named places, points of interest, transit, trees and street furniture. For the view across the river: Manhattan buildings and building parts with a height tag, and the coastline.

Terms: © OpenStreetMap contributors, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Databases derived from it must be shared under the same license.

## USGS 3DEP lidar

Project `NJ_NE6County_B23`, flown 2025-03-24, tiles K6D14, K6D15, K7B2 and K7B3. Coordinates are NAD83(2011) New Jersey state plane in US survey feet (EPSG:6527), heights NAVD88. Everything is converted to metres. Public domain.

`scripts/python/measure_elevation.py` writes `data/derived/building_heights.json`, which is committed so a bake does not need the raw tiles.

## USGS 3DEP elevation model

The 1 m bare-earth model from the same survey, resampled to 5 m. Public domain.

## New Jersey parcels

New Jersey Office of GIS, Parcels and MOD-IV Composite. Only block, lot, location, class, building description, year built and geometry are requested. The layer also carries owner names, mailing addresses, values and sales. Those are never requested, and `npm run verify` checks for them.

Terms: public data, credit to NJOGIS requested. It is provided as is and is not survey data. The state's website conditions, which it also refers to, were not reviewed.

The building code in the parcel layer (for example `3S-BT-B-D-4U-H`) is read with the table on page 18 of the [MOD-IV User Manual](https://www.nj.gov/treasury/taxation/pdf/lpt/modIVmanual.pdf), October 2018.

## National Register surveys

Nomination forms for the Paulus Hook (1980, extended 1984) and Van Vorst Park (1977, extended 1984) historic districts, published on Jersey City's open data portal. Building types, facings and storey counts were read by hand from scanned text into `config/historic_inventory.json`.

Terms: the datasets name no license, so the portal's [general terms](https://data.jerseycitynj.gov/terms/terms-and-conditions/) apply (see the tree inventory). Only facts were copied. The Paulus Hook extension form lists owners; that list was not copied, and neither were any photographs.

## New Jersey 2025 aerial imagery

State of New Jersey 2025 orthoimagery, NJ Office of Information Technology, Office of GIS ([page](https://nj.gov/njgin/edata/imagery/)). `scripts/python/fetch_imagery.py` reads only the blocks it needs from 12 public tiles. The result is stored as `public/data/ground_ortho.jpg` and a smaller copy for phones.

Terms: public, including redistribution, with credit to NJOGIS. Altered copies must say so. This one is altered: resampled, shadows softened, colours balanced.

It was also used by eye to confirm the two Vantage towers and trace the outline of one.

## Jersey City tree inventory

Jersey City Office of Sustainability, surveyed from 2020-11 to 2021-08. 1,322 records in the area: 1,288 trees and 34 stumps. Only tree facts are requested. The records also hold surveyors' names and free-text notes, which are never requested, and `npm run verify` checks for them.

Terms: the dataset names no license of its own. The portal's [general terms](https://data.jerseycitynj.gov/terms/terms-and-conditions/), read on 2026-12-30, say such datasets carry an open license: free, worldwide and lasting use, including publishing and changing them, with the source credited. That is this project's reading of them, not confirmed with the city.

## Transit

OpenStreetMap: PATH and Light Rail tracks, stations, platforms and entrances, bus stops and routes, ferry terminals and routes. Requested on the same day as the other OpenStreetMap layers. The published PATH schedule feed expired on 2026-06-01, so no timetable is used.

## Restaurant websites and menus

`config/food_links.json` lists 107 places to eat and drink, each looked up by 2026-12-30. It holds links and short notes only. No menu text, prices or photos are copied. 2 menus are the restaurant's own page on Toast. `npm run links` opens every link and reports sites that are gone, moved or taken over. Reports of closures link to the article or listing they come from, or are a resident's, recorded in `corrections/`. `config/local_features.json` adds ten restaurants that are not on the map.

A resident's own list of restaurants was used to find missing places. It was made from Google Places, whose terms do not allow copying into another public map. So only names were taken from it as leads. Each was then confirmed from the restaurant's own site or a news report, which is where its address comes from, and put on the building with that address. No Google coordinates, ratings, photos or identifiers are stored here, and the list itself is not in this repository.

## Other businesses

28 shops and offices come from [Overture Maps](https://overturemaps.org/) places, release 2026-12-16.0, used under CDLA-Permissive-2.0, with parts under Apache-2.0 (Foursquare) and CC0-1.0. Overture still lists many places that have closed, so it was used to find names, and a resident confirmed each one before it was added. Only the name, kind and street address are kept: no phone numbers, email addresses or social media pages. They are in `config/local_features.json`, each with its source.

## Colgate Clock

Place, size and direction come from USGS lidar tile K7B3. The dial and hand sizes are from [Wikipedia](https://en.wikipedia.org/wiki/Colgate_Clock_(Jersey_City)), read on 2026-12-29. Its look follows [a 2009 photograph](https://commons.wikimedia.org/wiki/File:Colgate_Clock_Jersey_City_(1_of_2)_(3157735699).jpg) by Tony, CC BY 2.0. The photograph was looked at, not copied: no image is included.

## History walk

`config/history_tour.json` holds nine stops, written for this project from the sources listed at each one, read on 2026-12-29. The pictures come from the Library of Congress ([HAER NJ-71](https://www.loc.gov/item/nj1226/), [Black Tom](https://www.loc.gov/item/2014702615/), [skyline](https://www.loc.gov/item/97519723/)) and [King's Handbook of New York City](https://commons.wikimedia.org/wiki/File:(King1893NYC)_pg123_PENNSYLVANIA_RAILROAD,_JERSEY-CITY_STATION.jpg), 1893. `npm run fetch` downloads the originals and `scripts/python/bake_history_images.py` crops them. The battle monument comes from the same USGS lidar as the buildings.

## Published heights

[List of tallest buildings in Jersey City](https://en.wikipedia.org/wiki/List_of_tallest_buildings_in_Jersey_City), revision 1386335969, read on 2026-12-29. Used to test the model, and as the drawn height of Vantage Tower Two only.

## Planned, not used yet

- **Traffic**: federal HPMS 2023 volumes. Terms not confirmed.

## Not used

New York City's building footprints were compared with the skyline's heights but are not included: OpenStreetMap's building parts give better shapes.

Google Street View, Google 3D Tiles, Yelp photos, or anything else that cannot be redistributed. No paid service or API key.

## Coordinates

Local metres east and north of 40.715, −74.0375, on an equirectangular tangent plane. Heights are NAVD88.

## Events

`config/events.json` lists things to do, each checked on its organizer's own page: the [Jersey City Free Public Library calendar](https://jclibrary.libcal.com/), [Liberty Science Center](https://lsc.org/) and [Saint Peter's University Athletics](https://saintpeterspeacocks.com/). Only the date, time, place, age range and a link are kept. The library asks automated readers to wait 10 seconds between requests. Resale sites and other listings are not used as sources.

## Weather

"Right now" reads the latest observation from the [National Weather Service API](https://www.weather.gov/documentation/services-web-api) in the visitor's browser. Its data is in the public domain and needs no key. Nothing is stored. The service has not reviewed or endorsed this project.

## Parking

Permit zones: [Parking Zones](https://data.jerseycitynj.gov/explore/dataset/parking-zones0/), City of Jersey City, updated 2020-03-03, ODC-BY 1.0. The 45 pieces that touch the area are used. Distances: [N.J.S.A. 39:4-138](https://law.justia.com/codes/new-jersey/title-39/section-39-4-138/). The city's Street Cleaning Schedule dates from 2019, and a new schedule was announced for 2022, so it is not used.
