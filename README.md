# Open Jersey City

A 3D model of Paulus Hook and Exchange Place in Jersey City, New Jersey, that runs in a browser. It is built from public records, and every feature shows where its numbers came from.

![Paulus Hook and Exchange Place from the Hudson](screenshots/01-overview.png)

This is stage 3: buildings now have fronts. Rowhouses, apartments, towers and shops follow recorded materials, storeys and business names where they exist. Colours, windows, doors and trim are illustrative. Trees, piers, stations and ground imagery come next.

## Run it

```bash
npm install
npm run dev        # http://127.0.0.1:5173/
```

The baked data is in the repository, so nothing else is needed. The viewer makes no outside requests.

- **Orbit** by dragging, **zoom** with the wheel, **search** an address, street or landmark.
- **Click** a building, street, park, pier or the water to see its record and sources.
- **Walk**, **Bike** and **Jet pack** drop you in at the centre of the view. **Walk here** in a record takes you to that building.
- **Look** switches between the realistic fronts, plain blocks, and colours for use, height source, year built or height.
- **X-ray** shows tax lots through the buildings.

| | Move | Also |
|---|---|---|
| Walk | <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrows, drag to look | <kbd>Shift</kbd> hurry, <kbd>I</kbd> inspect what you face |
| Bike | <kbd>W</kbd>/<kbd>S</kbd> pedal and brake, <kbd>A</kbd>/<kbd>D</kbd> steer | <kbd>Shift</kbd> sprint, <kbd>Space</kbd> hop, <kbd>R</kbd> back to the street, <kbd>J</kbd> jet pack |
| Jet pack | <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> fly, <kbd>Space</kbd>/<kbd>Q</kbd> up and down | <kbd>Shift</kbd> faster, <kbd>J</kbd> drop and land on a roof or street |

<kbd>Esc</kbd> returns to the map. Phones get a joystick and buttons. Walls, open water and the edge of the area stop you on foot and by bike.

![Rowhouses on Grand Street](screenshots/20-rowhouses.png)

![Biking on York Street](screenshots/14-bike.png)

## What the labels mean

| Label | Meaning |
|---|---|
| Measured | Read from a public dataset or survey |
| Estimated | Derived by a rule in [BASELINE.md](BASELINE.md) |
| Community-verified | Changed by a dated, sourced file in [`corrections/`](corrections/README.md) |
| Illustrative | Drawn for appearance only |

## Sources

| Data | Source | Terms |
|---|---|---|
| Footprints, streets, water, parks, piers, places | [OpenStreetMap](https://www.openstreetmap.org/copyright), 2026-12-29 | © OpenStreetMap contributors, ODbL 1.0 |
| Building heights | USGS 3DEP lidar `NJ_NE6County_B23`, flown 2025-03-24 | Public domain |
| Terrain | USGS 3DEP 1 m elevation model from the same survey | Public domain |
| Tax lots, class, year built, building code | New Jersey Office of GIS, Parcels and MOD-IV | Public data, credit NJOGIS. Full terms not confirmed |
| Rowhouse types, facings and storeys | National Register surveys of [Paulus Hook](https://data.jerseycitynj.gov/explore/dataset/paulus-hook-historic-district-designation-report-1980/) and [Van Vorst Park](https://data.jerseycitynj.gov/explore/dataset/van-vorst-park-historic-district-designation-report-1977/), 1977 to 1984 | Facts only. The city's pages state no license |

Planned for stage 4:

- **Jersey City 2021 tree inventory** (Office of Sustainability). **The city's data page states no license.** It will be credited. Ask the city before relying on it for anything beyond this project.
- **New Jersey 2025 aerial imagery** (NJ Office of Information Technology, Office of GIS).

Details, URLs and the fields requested are in [DATA_SOURCES.md](DATA_SOURCES.md). Property owner names, mailing addresses, values and sales are never downloaded.

## How accurate are the heights?

566 of 583 buildings have a lidar height. `npm run verify` compares 23 of them with [published heights](https://en.wikipedia.org/wiki/List_of_tallest_buildings_in_Jersey_City). 20 are within 10%, and 30 Hudson Street is within 0.1 m. The full table is in [BASELINE.md](BASELINE.md#height-check).

## Known gaps

- **Two towers the lidar missed.** The survey recorded only the podiums of the Vantage towers at 155 Marin Boulevard. Their tower heights are published or tagged figures, not measurements.
- **55 Hudson Street** was unfinished when the lidar was flown. It is drawn at 97.6 m and is planned at 197.8 m.
- **15 small outlines have no measurement.** They are drawn one storey high and flagged. Some may be newer than the survey or gone.
- **235 Grand Street** measures 143.9 m against a published 163.7 m. The reason is unknown.
- **Newer buildings may be missing.** Anything OpenStreetMap lacks is not drawn. Harborside 4 and 8 and the second Urby tower (201 Hudson Street) need a manual check.
- **Fronts are not portraits.** 410 of 583 wall materials are on record, but no photographs were used, so colours, windows and doors will not match the real buildings.
- **Glass towers are mostly estimated.** Tax records give their structure, not their cladding. 30 Hudson Street is recorded as glass.
- **Historic surveys are about 45 years old**, and fronts may have been altered or restored since.
- **Bay windows, balconies, fire escapes and rooftop equipment are not drawn.** You can walk through stoops.
- **Roofs are flat steps.** Thin crowns and masts are left out, which is why Exchange Place Centre reads low.
- **Piers are painted flat** at the level of the ground or water below, so walking on the ferry pier puts you at water level. Narrow finger piers are not drawn yet.
- **Some addresses are missing.** Search knows 1 address per tax lot plus those in OpenStreetMap, and offers the closest numbers when it has no match.
- **The PATH and Light Rail stations are not in search yet.** They come with stage 4.
- **The riders, the bike and the jet pack are illustrative**, and so is how they handle. Bike lanes and one-way streets are as mapped.
- **A tax lot has one year built**, even when it holds several buildings.
- **No Jersey City source was found** for the original project's parking regulations, permit signs or transit rides, so those features were removed.

## Add another neighborhood

The area and its sources are in [`config/area.json`](config/area.json).

1. Change `bbox`, `origin`, `home` and `place`.
2. List the lidar tiles and elevation file that cover the new box under `sources`. The [USGS National Map downloader](https://apps.nationalmap.gov/downloader/) shows tile names. Keep the `crs` in step with the survey.
3. Update `checks` with streets and water that must be present and sensible minimum counts.
4. Replace `review`, `lidarGaps`, `names` and `publishedHeights` with entries for the new area. Add any historic survey to [`config/historic_inventory.json`](config/historic_inventory.json); without one, building kinds are estimated.
5. Rewrite the stops in `layers/tour.source.json`.
6. Rebuild and check:

```bash
python -m venv .venv
.venv/Scripts/activate                          # macOS and Linux: source .venv/bin/activate
pip install -r scripts/python/requirements.txt
npm run fetch -- --refresh                      # OpenStreetMap and tax lots
npm run elevation                               # lidar and terrain, a large download
npm run bake
npm run verify
npm run build && npm run screenshots && npm run test:loading && npm run test:movement
```

Read the warnings before trusting the result. The bake flags towers whose OpenStreetMap height is far above the lidar roof, but it can only do that where OpenStreetMap has one. Compare tall buildings with an aerial photo too.

A wider area such as all of downtown should work the same way. Citywide needs the data split into tiles first, because the viewer now loads one file per layer.

## Credits

- Forked from [Open Brookline](https://github.com/citizenlee/openbrookline) (MIT), which was inspired by [Open Cambridge](https://github.com/burhanazeem/open-cambridge).
- Map data © OpenStreetMap contributors, available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/) (ODbL).
- More in [SOURCES.md](SOURCES.md) and [public/THIRD-PARTY-LICENSES.txt](public/THIRD-PARTY-LICENSES.txt).

Code is MIT. Data keeps its own terms: see [LICENSE](LICENSE). To help, see [CONTRIBUTING.md](CONTRIBUTING.md).
