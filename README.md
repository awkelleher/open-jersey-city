# Open Jersey City

**Walk, bike and jet pack through Paulus Hook and Exchange Place in Jersey City, New Jersey, in your browser.** It is built from public records, and everything you click shows where its numbers came from.

![Paulus Hook and Exchange Place from the Hudson](screenshots/01-overview.png)

Step up to a restaurant for its menu, ride the ferry or the Light Rail, take a history walk from 1779, or have a look inside the Lobster Garage. Manhattan stands across the river, and the Colgate Clock tells the model's time.

Positions, heights, names and tree species come from records. Finishes, tree crowns, station designs, boats, people and the moving trams and ferries are illustrative. It is a neighbors' project, not an official one, and is not connected with the city or any business shown.

## Run it

You need [Node.js](https://nodejs.org/) 22 or newer.

```bash
git clone --depth 1 https://github.com/awkelleher/open-jersey-city.git
cd open-jersey-city
npm install
npm run dev        # http://127.0.0.1:5173/
```

`--depth 1` skips old versions of the screenshots, which are most of the project's size.

The baked data is in the repository, so nothing else is needed. The viewer makes no outside requests, with two exceptions: near the Exchange Place PATH station it asks for the next trains ([helper/README.md](helper/README.md)), and "Right now" asks the National Weather Service once you turn it on. Links open only when you click them.

- **Orbit** by dragging, **zoom** with the wheel, **search** an address, street or landmark.
- **Click** a building, street, park, pier or the water to see its record and sources.
- **Menu** and **Website** buttons open a restaurant's own page in a new tab. Search for the restaurant, or click the building it is in. Walk, ride or fly up to one and an icon appears over its door: click it or press <kbd>F</kbd> for the menu.
- **Zillow** has an icon on the home you walk up to and face (or press Z), and buttons in a building's record. They open that house, or what is for sale around it, on zillow.com. The model itself holds no listings or prices.
- **The corner map** shows where you are in Walk, Bike and Jet pack. Click a spot or a restaurant to go there, drag to look around, and press <kbd>M</kbd> for a bigger one.
- **Walk**, **Bike** and **Jet pack** drop you in at the centre of the view. **Walk here** in a record takes you to that building.
- **Ride the ferry or the Light Rail.** Walk or bike to a landing or platform and a card lists where you can go. Click one, or press <kbd>B</kbd>. If it is not there yet, the clock runs forward until it is. On board, drag to look around, press <kbd>V</kbd> to change place, skip ahead to the next stop, or get off at any stop in the model.
- **Meet the neighbours.** People walk the sidewalks, and in Paulus Hook nine groups in ten have a dog, a stroller or a young child with them. Fewer are out at night and in the rain. Turn them off under **Layers**.
- **Step into the Lobster Garage** at 98 Morris Street. Its garage door is up from 10 in the morning to midnight, with a bar inside and picnic tables out front.
- **See the parking rules.** The **Parking** button colors each curb: red where state law bars parking near a corner, crosswalk or hydrant, blue for a city permit zone, gray where nothing is known. Tap one for its rule. The sign on the street decides.
- **Take the history walk.** Nine stops, about 2 km on foot, from the 1779 battle to the Pennsylvania Railroad terminal. Start from the **Tour** list, or press <kbd>H</kbd> when a marker shows near you. Each stop has a short story, its sources and what is uncertain, and some have old photographs. Dots on the ground lead to the next one, or **Take me there** skips the walk.
- **Look** switches between the realistic fronts, plain blocks, and colours for use, height source, year built or height.
- **X-ray** shows tax lots through the buildings.
- **Layers** turns trees, transit, street objects, parks and more on and off.

| | Move | Also |
|---|---|---|
| Walk | <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrows, drag to look | <kbd>Shift</kbd> 3× speed, <kbd>I</kbd> inspect what you face |
| Bike | <kbd>W</kbd>/<kbd>S</kbd> pedal and brake, <kbd>A</kbd>/<kbd>D</kbd> steer | <kbd>Shift</kbd> 3× speed, <kbd>Space</kbd> hop, <kbd>R</kbd> back to the street, <kbd>J</kbd> jet pack |
| Jet pack | <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> fly, <kbd>Space</kbd>/<kbd>Q</kbd> up and down | <kbd>Shift</kbd> 3× speed, <kbd>J</kbd> drop and land on a roof or street |

<kbd>Esc</kbd> returns to the map. Phones get a joystick and buttons; push the stick past its rim to go 3× faster. Walls, fences, open water and the edge of the area stop you on foot and by bike.

![Rowhouses on Grand Street](screenshots/20-rowhouses.png)

![Biking on York Street](screenshots/14-bike.png)

![Exchange Place Light Rail station](screenshots/30-light-rail.png)

## What the labels mean

| Label | Meaning |
|---|---|
| Measured | Read from a public dataset or survey |
| Estimated | Derived by a rule in [BASELINE.md](BASELINE.md) |
| Community-verified | Changed by a dated, sourced file in [`corrections/`](corrections/README.md) |
| Illustrative | Drawn for appearance only |

## Models and textures

[`config/assets.json`](config/assets.json) lists every model, picture and texture someone else made, with its creator, source, license and what was changed. `npm run verify` fails if a file is missing from it. New ones should be CC0 where possible. `scripts/slim_models.mjs` makes a model lighter.

## Photo walls

At street level every brick, brownstone and stucco wall uses a photo texture, with worn patches, curtains, windows set back in the wall and reflections. The pictures are stock photographs, not these houses. Concrete, siding and glass are drawn. Relief and wear show on walls close to you, and stoops get their railings within about 60 m, so phones keep up. The map view keeps simpler walls. Add `?photo=off` to the address to see drawn walls instead.

## Sidewalks, parked cars and trees

Concrete runs from the curb to the houses, cars are parked along the curbs and nearby trees are shaped by species. The cars are made up: a rule places them where they would fit, and you can switch them off under Layers. A few more drive about: they follow the one-way streets, stop at the lights and for people and trams, and share the tracks on Essex Street. Add `?block=off` to the address to see the streets without any of this. What is real and what is made up is in [BASELINE.md](BASELINE.md).

## Sources

| Data | Source | Terms |
|---|---|---|
| Footprints, streets, water, parks, piers, places | [OpenStreetMap](https://www.openstreetmap.org/copyright), 2026-12-29 | © OpenStreetMap contributors, ODbL 1.0 |
| Building heights | USGS 3DEP lidar `NJ_NE6County_B23`, flown 2025-03-24 | Public domain |
| Terrain | USGS 3DEP 1 m elevation model from the same survey | Public domain |
| Tax lots, class, year built, building code | New Jersey Office of GIS, Parcels and MOD-IV | Public data, credit NJOGIS. Not survey data |
| Rowhouse types, facings and storeys | National Register surveys of [Paulus Hook](https://data.jerseycitynj.gov/explore/dataset/paulus-hook-historic-district-designation-report-1980/) and [Van Vorst Park](https://data.jerseycitynj.gov/explore/dataset/van-vorst-park-historic-district-designation-report-1977/), 1977 to 1984 | Facts only, from the same city portal |
| Pier decks, sea walls | Same USGS lidar, matched to OpenStreetMap outlines | Public domain |
| Ground imagery | State of New Jersey 2025 orthoimagery, NJ Office of Information Technology, Office of GIS | Public, credit NJOGIS. **Altered here**: resampled, shadows softened, colours balanced |
| Tracks, stations, stops, ferry routes, street furniture | OpenStreetMap | ODbL 1.0 |
| Restaurant websites and menus | Each restaurant's own site, or its Toast page where it has none, looked up by 2026-12-30 and listed in [`config/food_links.json`](config/food_links.json) | Links only. Nothing is copied |
| Manhattan skyline, Newport and Hoboken, far shores | OpenStreetMap buildings, building parts and coastline | ODbL 1.0 |
| Statue of Liberty | Place, pedestal and direction from OpenStreetMap; sizes from the [National Park Service](https://www.nps.gov/stli/learn/historyculture/statue-statistics.htm) | ODbL 1.0; facts |
| History walk | Library of Congress, American Battlefield Trust, FBI, historical markers and others, listed at each stop. Written for this project in [`config/history_tour.json`](config/history_tour.json) | Facts only. Five old pictures with no known restrictions, credited in [the notices](public/THIRD-PARTY-LICENSES.txt) |
| Colgate Clock | Same USGS lidar for its place, size and direction; [published sizes](https://en.wikipedia.org/wiki/Colgate_Clock_(Jersey_City)) for the dial and hands | Public domain; facts only |
| Trees | [Jersey City tree inventory](https://data.jerseycitynj.gov/), Office of Sustainability, 2020 to 2021, plus OpenStreetMap | City open data. The portal's [general terms](https://data.jerseycitynj.gov/terms/terms-and-conditions/) allow reuse with credit |

Details, URLs and the fields requested are in [DATA_SOURCES.md](DATA_SOURCES.md). Property owner names, mailing addresses, values and sales are never downloaded, and neither are the surveyors' names in the tree records.

## How accurate are the heights?

567 of 584 buildings have a lidar height. `npm run verify` compares 23 of them with [published heights](https://en.wikipedia.org/wiki/List_of_tallest_buildings_in_Jersey_City). 20 are within 10%, and 30 Hudson Street is within 0.1 m. The full table is in [BASELINE.md](BASELINE.md#height-check).

## Known gaps

- **Two towers the lidar missed.** The survey recorded only the podiums of the Vantage towers at 155 Marin Boulevard. Their tower heights are published or tagged figures, not measurements.
- **55 Hudson Street** was unfinished when the lidar was flown. It is drawn at OpenStreetMap's 194 m; the published height is 197.8 m. The shape of its upper floors is a guess from the unfinished building.
- **15 small outlines have no measurement.** They are drawn one storey high and flagged. Some may be newer than the survey or gone.
- **235 Grand Street** measures 143.9 m against a published 163.7 m. The reason is unknown.
- **Newer buildings may be missing.** Anything OpenStreetMap lacks is not drawn. Harborside 4 and 8 and the second Urby tower (201 Hudson Street) need a manual check.
- **Fronts are not portraits.** 416 of 584 wall materials are on record. Only 24 buildings are drawn from a resident's photographs: 70 Greene Street, 61 Grand Street, 15 Exchange Place, the Exchange Place PATH station, 55, 70 and 90 Hudson Street, 63 to 75, 81 and 87 Sussex Street, 199 to 209 Washington Street, the Sugar House and Windsor at Liberty House on Morris Street. So are the Katyn Memorial, the 9/11 memorial, and the pier and boardwalk at Exchange Place. 100 Dudley Street is drawn as the mirror image of Windsor's Morris Street building, because a resident says the two look the same; no photograph of it has been used. For the rest, colours, windows and doors will not match the real buildings.
- **Glass towers are mostly estimated.** Tax records give their structure, not their cladding. 30 Hudson Street is recorded as glass.
- **Historic surveys are about 45 years old**, and fronts may have been altered or restored since.
- **Bay windows, balconies, fire escapes and rooftop equipment are not drawn.** You can walk through stoops.
- **Roofs are flat steps.** Thin crowns and masts are left out, which is why Exchange Place Centre reads low.
- **Each pier is one flat level**, measured by lidar. Two docks had no returns and use the height of similar ones. Floating docks sit at the tide of the survey day.
- **The water has no depth or tide.** It is drawn at the −0.7 m level in the elevation model.
- **Docks mapped as lines have estimated widths**, and you cannot walk on them. Railings are not mapped. The one drawn, the iron fence around the Morris Canal Basin, comes from local knowledge: its height is an estimate, its design is illustrative and its real gates may be elsewhere. Other waterfront fences are missing.
- **PATH is underground.** Its tunnels show as a line on the map. Three street entrances are drawn; five more are inside buildings.
- **The trams run to no timetable.** The inside of the car, shelters, wires, poles and signs are illustrative.
- **Manhattan is scenery.** Its towers have mapped outlines and heights but made-up windows and lights, and nothing there can be opened. Buildings under 20 m downtown and 70 m in Midtown are left out. Liberty State Park and Brooklyn are bare land beyond the modelled area.
- **Newport and Hoboken are scenery too, with many buildings missing.** Only those with a height or floor count in OpenStreetMap are drawn, so Hoboken Terminal is not. You can ride a ferry to Hoboken or Manhattan, but not get off there.
- **The parked and moving cars, the timing of the traffic lights, the paving beside the sidewalks and the shape of each tree are made up.** The trees' species, places and trunk widths are from the city. The strip between the mapped sidewalk and the houses is drawn as plain concrete, whatever is really there. Few streets have parking rules on OpenStreetMap, so cars may stand where parking is not allowed.
- **The people are made up.** There is no count of pedestrians. That nine in ten have a dog, a stroller or a child comes from a resident; the share outside Paulus Hook (35%) is invented, and so is everyone's look. Paulus Hook is taken as everything south of Montgomery Street and east of Marin Boulevard.
- **The delivery robots are drawn from one photograph.** That Avride's robots roam these sidewalks comes from a resident. Their number (16), hours (8 am to 11 pm), size and routes are invented, and they do not show where any real robot is.
- **The Lobster Garage is drawn from a description.** The garage door, the bar and the picnic tables are real. Sizes, layout, fittings and opening hours are invented.
- **The boats are made up.** They lie along mapped docks, but nobody has recorded which boats are there. Ferries follow five mapped routes at an invented pace and to no timetable.
- **The history walk rests on published accounts, and some disagree.** Each stop says what is uncertain. No historian has checked it.
- **The battle monument measures 10.0 m by lidar** against a published 7.6 m (25 ft). The published figure may leave out the base. Its base and rough stone are illustrative.
- **The way between history stops follows mapped paths.** Where the map has a short gap it goes straight across. It knows nothing of steps, closures or traffic.
- **The Colgate Clock's finishes follow a 2009 photograph** and may have changed since. Published hand lengths differ slightly between sources.
- **Trees date from 2020 and 2021.** Many park and private trees are missing. Crowns are drawn by a simple rule. They follow the seasons by dates that are usual for each kind of tree, not observed here.
- **Birds and squirrels are made up**, like the people. Snow on the ground in "Right now" is Central Park's daily measurement, not one from here, and no street is shown plowed.
- **Where the street lamps stand is made up.** Nobody has mapped them, so they are spaced along the streets by a rule. Their look is from a photograph of a real one.
- **The ground photo is soft up close** and shows the cars, shadows and building sites of the day it was flown.
- **Street furniture is only what volunteers have mapped**, so some blocks look emptier than they are.
- **Not every restaurant has a link.** Of 106 places to eat and drink, 70 link to a menu and 15 more to a website only. 2 of the menus are the restaurant's page on Toast, an ordering service, because it has no working site. For 13 nothing was found, and 8 are reported closed or moved, with the source shown. A resident went through Paulus Hook and gave a list of their own, which added 12 places. Food trucks and counters inside supermarkets are left out. A chain's menu can differ from what the branch here serves. Run `npm run links` to look for dead links.
- **Some addresses are missing.** Search knows 1 address per tax lot plus those in OpenStreetMap, and offers the closest numbers when it has no match.
- **Speed was tested on one desktop computer**, not on a real laptop or phone. Its NVIDIA RTX A2000 card holds 60 fps at the high setting. Its integrated Intel UHD 770 graphics hold 60 fps at 1440 × 900, but only at the low setting and 70% resolution, which the viewer picks by itself. Choose a level under Weather to override it.
- **The riders, the bike and the jet pack are illustrative**, and so is how they handle. Bike lanes and one-way streets are as mapped.
- **A tax lot has one year built**, even when it holds several buildings.
- **No Jersey City source was found** for the original project's parking regulations, permit signs or transit rides, so those features were removed.

## Something wrong?

Click it in the model and choose **Suggest a correction**. That fills in an issue for you: say what is wrong, when you saw it and how you know. No coding needed. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Publish it

The build is a folder of plain files, so any web host will do. This repository is set up for GitHub Pages, but only by hand: nothing goes online because of a push.

1. In the repository's **Settings → Pages**, set **Source** to **GitHub Actions**.
2. Under **Actions → Publish the site**, press **Run workflow**. It runs the data checks, builds, and puts the result online.

`npm run build && npm run test:publish` rehearses this first, on your own computer. In a fork, change `repoUrl` in `src/config.ts` and the addresses at the top of `index.html`.

## Add another neighborhood

The area and its sources are in [`config/area.json`](config/area.json).

1. Change `bbox`, `origin`, `home`, `place` and `postal`. Zillow links to houses use one ZIP code for the whole area.
2. List the lidar tiles, elevation file and aerial imagery tiles that cover the new box under `sources`. Point `trees` at a local inventory, or leave its records empty to use OpenStreetMap trees only. The [USGS National Map downloader](https://apps.nationalmap.gov/downloader/) shows tile names. Keep the `crs` in step with the survey.
3. Update `checks` with streets, water and stations that must be present and sensible minimum counts.
4. Remove or replace `backdrop` (the far view), `clock`, `coastWater`, `boatCourses` and `ferriesRunning`. Each can be left out.
5. Replace `review`, `lidarGaps`, `names` and `publishedHeights` with entries for the new area. Add any historic survey to [`config/historic_inventory.json`](config/historic_inventory.json); without one, building kinds are estimated.
6. Rewrite the stops in `layers/tour.source.json` and `config/history_tour.json`, empty the events and move the boards in `config/events.json`, empty the fences, open fronts, places and buildings and rewrite `people` in `config/local_features.json`, and give every place to eat or drink an entry in `config/food_links.json`.
7. Rebuild and check:

```bash
python -m venv .venv
.venv/Scripts/activate                          # macOS and Linux: source .venv/bin/activate
pip install -r scripts/python/requirements.txt
npm run fetch -- --refresh                      # OpenStreetMap and tax lots
npm run elevation                               # lidar, terrain and pier decks, a large download
npm run imagery                                 # aerial photo of the ground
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
