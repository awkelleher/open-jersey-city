# AGENTS.md: guide for humans and coding agents

## What this is
Open Jersey City: a local-first 3D model of Paulus Hook and Exchange Place in Jersey City, NJ, forked from Open Brookline. It is a Vite + TypeScript + three.js viewer (`src/`) over data baked from public sources (`scripts/` → `public/data/`).

## Golden rules
1. **Never fabricate data.** Every value is one of three kinds:
   - *measured*: read from a public record;
   - *estimated*: derived by a documented rule, stored in `hSource`, `wSrc` and similar fields;
   - *community-verified*: from a correction in `corrections/`.

   Anything else is *illustrative* and must be labelled as such. Update `BASELINE.md` if you change a rule.
2. **No personal data.** Do not request parcel owner names or addresses, or contact details. `npm run verify` checks parcels.
3. **The viewer is offline at runtime.** It only fetches `public/data/*`. There are two exceptions. The live PATH sign (`src/departures.ts`) asks only when `departures` in `src/config.ts` is set. "Right now" (`src/now.ts`) asks the National Weather Service only after a visitor turns it on. Never show made-up or old times or weather there, and never put a key in the viewer or in `helper/`.
4. **Keep the provenance chain intact.** Every catalog entry needs source, sourceUrl, license, snapshot, featureCount, provenance and gaps.

## Commands
```bash
npm run dev            # http://127.0.0.1:5173/
npm run build          # tsc --noEmit + vite build (must be clean)
npm run verify         # scripts/check_project.mjs (must pass)
npm run links          # opens every restaurant link and reports dead ones (needs the internet)
npm run fetch          # cached downloads → data/raw/ (add -- --refresh to force)
npm run elevation      # lidar + DEM → data/derived/ (Python, see README)
npm run imagery        # aerial photo → public/data/ground_ortho*.jpg (Python)
npm run bake           # data/raw + data/derived + corrections → public/data + layers/catalog.json
npm run test:loading   # after build: slow phone and failed downloads
npm run test:movement  # after build: random routes, jet pack, touch controls, inspect and search
npm run test:signs     # the helper behind the live PATH sign (add -- --live to read the real feed)
npm run signs          # that helper on this computer, for /?departures=local
npm run test:publish   # after build: serves it the way GitHub Pages would (add -- --share to retake public/share.jpg)
npm run screenshots    # after build: headless Chromium, fails on console/WebGL errors
```
Playwright's Chromium lives in `node_modules` (`PLAYWRIGHT_BROWSERS_PATH=0`).

## Map of the code
- `config/area.json`: boundary, sources, review notes, lidar gaps, published heights and check thresholds. Change the area here, not in code.
- `scripts/python/`: lidar heights, roof steps, terrain, pier decks, the battle monument, ground imagery and the history pictures.
- `scripts/lib/fetchers.mjs`: cache-first HTTP, ArcGIS paging with count validation, Overpass.
- `scripts/lib/geo.mjs`: local projection, clipping (`project`/`unproject`), geometry helpers.
- `scripts/lib/corrections.mjs`: correction schema, editable fields (`EDITABLE`), apply/validate.
- `scripts/build_layers.mjs`: all joins and provenance rules; writes every layer plus the catalog.
- `scripts/check_project.mjs`: integrity checks; add one for every new layer.
- `src/main.ts`: scene, modes (set in `src/config.ts`), layers, sun, search, picking, tour, `window.ob` test API.
- `src/buildings.ts`: chunked plain blocks with roof steps, colour modes, face→building picking.
- `src/facades.ts`: the realistic look: wall shader, window layout, stoops, cornices, shopfronts and signs. Window sizes set here are illustrative.
- `config/food_links.json`: restaurants' own websites and menus, keyed by OpenStreetMap id. Every place to eat or drink needs an entry; use `"website": null` when none is found.
- `scripts/lib/facades.mjs`: kind, material and storeys of each front, with sources. `config/historic_inventory.json` holds the survey facts.
- `src/terrain.ts`: heightfield mesh cut at the shoreline, aerial or painted ground, ray–ground picking.
- `src/linear.ts`: draped ribbons (streets, bike, rails), lot lines, stops.
- `src/trees.ts`: instanced trees (crowns are illustrative).
- `src/waterfront.ts`: water, sea walls, pier edges and docks.
- `src/transit.ts`: platforms, canopies, wires, PATH entrances, route lines and the illustrative trams.
- `src/backdrop.ts`: the skyline, far shores and river beyond the model. `scripts/lib/skyline.mjs` picks and shapes its data. `NIGHT` there decides which windows are lit, and `shine` what reaches the water (`ENV.uCityGlow`, read by `waterMaterial`).
- `src/liberty.ts`: the Statue of Liberty. `src/lookout.ts`: her name on screen and the closer look.
- `src/landmarks.ts`: the Katyn Memorial and the front of the Exchange Place PATH station, from `landmarks` in `config/local_features.json`. Draw no advertising.
- `src/events.ts`: the two event boards, on the station's billboard and at the playground, from `config/events.json`. Add only events someone has given or their organizer has announced, each with its source; never invent one, not even as a sample. They follow the real date, not the model's clock.
- `src/roofdeck.ts`: floors laid on roofs, with their doors and furniture, from `roofDecks` in `config/local_features.json`. The wall round the edge is a step of the building, so it is solid.
- `src/roofs.ts`: roofs with a ridge, for drawing and for landing on. A big roof is several of them standing in one another.
- `src/promenade.ts`: the boardwalk's posts and seat walls, the 9/11 memorial, the walkways beside 15 Exchange Place, and the pier with its playground, from `promenade` in `config/local_features.json`. The memorial shows its date only: do not add the names without asking. Its lamps go into the picture of light through `Promenade.lamps`.
- `src/boardwalk.ts`: the boardwalk's brick and stone, from `paving` under `promenade`, in metres along the railing and in from it. The patterns are surfaces 13 and 14 in `roadMaterial` (`src/linear.ts`). No path or sidewalk is drawn where it lies.
- `src/courtyard.ts`: courtyards raised above the street, from `yard` under `fronts`. Each of its `entrances` gets the same steps, gate and sign; the pool is optional. `raised` in `src/footprints.ts` makes it solid.
- `src/entry.ts`: a main entrance with a porch, steps and a ramp that doubles back, from `entry` under `fronts`.
- `src/departures.ts`: the live PATH sign. `helper/`: the small Cloudflare Worker that feeds it, with its own README.
- `src/riders.ts`: people waiting for, boarding, riding and leaving the trams. `src/pedestrians.ts` draws them and walks them along the sidewalks as `guests`.
- `src/now.ts`: "Right now", the button that sets the model to the real date, time and weather. Setting a time or weather by hand turns it off (`ownTime` in `src/main.ts`).
- `src/curbs.ts`: "Parking", the coloured curbs and their cards. Never call a curb legal: too much is on no list. `scripts/lib/parking.mjs` reads the city's zones and places `hydrants` from `config/local_features.json`, given as `near` (an address), or `street`, `corner`, `side` and `toward`, or `lat` and `lon`.
- `src/clock.ts`: the Colgate Clock. `src/boats.ts`: moored and moving boats, and `FerryRuns`, the ferries' rules without graphics.
- `src/pace.ts`: lowers the drawing quality when the graphics chip falls behind. Judge speed by finished frames, not by frame rate over a few seconds.
- `src/inspector.ts`: inspector HTML, provenance badges, correction template.
- `src/roadFit.ts`: narrows drawn streets to the gap between mapped sidewalks (estimated; see `BASELINE.md`).
- `src/paving.ts`: concrete from the sidewalks to the houses. `src/parking.ts`: where parked cars may stand, and the cars. `src/species.ts`: the trees near you, one of six habits by genus. `?block=off` leaves all three out. Cars and trees are detailed only near the camera, by quality level (`RANGE` in `src/parking.ts` and `src/trees.ts`): keep it so, or phones slow down.
- `src/atmosphere.ts`: sky, light and weather. `setWeather(kind, sky)` takes the strength, wind, thunder and lying snow. `ENV.rain` and `ENV.snowing` say what is falling; `ENV.uSnow` is snow on the ground, which can lie under a clear sky. Keep lightning to two soft pulses, and none for visitors who ask for less motion.
- `src/wildlife.ts`: pigeons, gulls and squirrels (illustrative). They move and are drawn only near the camera.
- `src/season.ts`: leaves, blossom, autumn colour and bare twigs by date and genus, and the colour of the lawns (`lawn`, used by `src/terrain.ts`). `src/lamps.ts`: the street lamps (their looks from a photograph, their places illustrative) and the picture of their light. A material gets that light from `lampLit` or `LAMP_GLSL` in `src/env.ts`; never add real lamps.
- `src/photos.ts`: the photo textures on every wall at street level (`?photo=off` shows them drawn; `scripts/python/photo_textures.py` makes the files). They are used under the `FINE_LOOK` flag in `src/facades.ts`. That shader leaves out what a distant wall cannot show, and stoop railings are built only near you: keep it so, or phones slow down.
- `src/driving.ts`: the moving cars and the traffic lights (illustrative). `plan` turns `src/roadnet.ts` into lanes and turns, `move` drives one car. Cars, trams (`ahead` in `src/transit.ts`) and people (`safe` and `car` in `src/pedestrians.ts`) each give way to the others: keep all three when changing one.
- `src/contact.ts`: soft contact shadow decals for people, bikes and cars.
- `src/hud.css`: HUD colour tokens, Atlas tool rail and phone layout; loads after the other stylesheets.
- `src/nearby.ts`: the menu icon over a restaurant you are near, and the Zillow icon on the home you are facing. `src/minimap.ts`: the corner map.
- `src/zillow.ts`: links from a building to Zillow. Links only: do not fetch or store listings.
- `src/walk.ts`: first-person walking, and being carried by a vehicle (`carry`).
- `src/passenger.ts`: riding the ferries and trams: the card at a stop, boarding, changing place and getting off. `Trams` and `Ferries` both implement its `Carrier`.
- `config/history_tour.json`: the history walk's stops, stories, sources and pictures. Two sources or more per stop, and say what is uncertain.
- `config/assets.json`: source and license of every model, picture and texture made by others. Add an entry with any new file, CC0 first; `npm run verify` checks. `scripts/slim_models.mjs` cuts a model's triangles and picture sizes.
- `config/local_features.json`: things nobody has mapped, from local knowledge. `fronts` are walls described from a resident's photograph, zone by zone (`zoned` in `src/facades.ts` draws them, `relief` their stonework, `slopes` their roofs; `letters` are signs fixed to the wall, with no `poi` when they name no business here; `porches` are balconies, `steps` stone steps to a door, `escapes` fire escapes, `pickets` in `relief` an iron fence, and `relief` marked `loose` is a garden wall); never commit the photograph without asking. `buildings` are ones OpenStreetMap lacks, drawn from their tax lots; run `npm run elevation` after adding one. `trackBeds` says what the light rail runs through; `layTrack` in `src/linear.ts` draws it. Fences follow one shoreline between two features (`shore`, `from`, `to`) or several (`shores`, `piers`): `src/fence.ts` draws them and `src/land.ts` makes them solid. Open fronts: `src/garage.ts` draws the room, `src/facades.ts` cuts the wall and `src/footprints.ts` lets you in on foot.
- `src/pedestrians.ts`: who is out walking, how they move and which are drawn in detail. `src/figures.ts`: the people, children, dogs and strollers themselves. `src/robots.ts`: the delivery robots' shape; they move in `src/pedestrians.ts`. The two potbellied pigs are `pigs` in `src/figures.ts`, walked separately by the parties `drove` picks; searching for one runs `meetPig` in `src/main.ts`.
- `src/history.ts`: the history walk's cards, markers and dots, and the battle monument. `src/route.ts`: the shortest walk between two points.
- `src/ride.ts`: bike and jet pack physics. It also holds the car, which `src/config.ts` keeps hidden.
- `src/footprints.ts`: walls and roofs. `src/land.ts`: open water and the edge of the area.
- `src/search.ts`: address, street and place matching.
- `src/sun.ts`: NOAA solar position.
- `.github/workflows/publish.yml`: puts the build on GitHub Pages, only when someone starts it by hand. Do not add a push trigger.

## Conventions
- Data coordinates are local metres `[x east, y north]`. three.js position is `(x, elevation, -y)`.
- Feature id prefixes: `bldg-` (`bldg-lot-` when drawn from a tax lot), `parcel-`, `tree-`, `osm-way-`, `osm-node-`, `osm-relation-`, `stop-`. Clipped pieces add `~2`, `~3`.
- Generated files (`public/data/*`, `layers/catalog.json`) are committed. Regenerate them with `npm run bake`; never hand-edit them.
- Update `PROGRESS.md` when you finish a stage.

## Build and serve

Use the commands above. For a production build, run `npm run build`, then `npm run preview` and open http://127.0.0.1:4173/.

Projects and posts that inspired the original are listed in [SOURCES.md](SOURCES.md).
