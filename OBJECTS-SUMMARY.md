# Open Brookline street objects

The **Street objects & people** layer defaults on with streets. It draws nearby objects below 110 m camera altitude, with an 85 m radius for people and 145 m for furniture. Eight instanced primitive batches share geometry across object types and refresh after 4 m of camera movement.

## What was added

The offline bake writes 4,175 features in `public/data/objects.json`. Each mapped record retains its OSM ID. Illustrations reference the mapped path, rack or dock that generated them.

| Type | Measured records | Illustrative placements |
|---|---:|---:|
| Benches | 304 | 0 |
| Traffic signals | 233 | 0 |
| Picnic tables | 55 | 0 |
| Bicycle racks | 45 | 0 |
| Waste baskets | 44 | 0 |
| Fire hydrants | 37 | 0 |
| Street lamps | 26 | 229 |
| Public transport shelters | 23 | 0 |
| Drinking fountains | 22 | 0 |
| US collection boxes | 13 | 0 |
| Bike-share stations | 10 | 0 |
| Parked bikes | 0 | 73 |
| People | 0 | 3,061 |
| **Total** | **812** | **3,363** |

The transit layer also replaces its 105 measured MBTA bus-stop blocks with slender signs and preserves their picking IDs. They are counted only in transit.

## Sources and interpretation

- © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0. The supplied Overpass cache contains 3,239 elements fetched on 2026-12-26. The bake selects relevant categories within the baked town boundary. Of the mapped records, 795 are nodes and 17 use representative bounds centres. All model appearances and orientations are illustrative.
- Existing Town of Brookline public GIS storefronts, buildings and trees, OSM paths, streets and tracks, and MBTA V3 stops and route shapes under the MassDOT Developers License Agreement inform placement. No Google Street View, Google imagery, photo-derived people or borrowed scene assets were used.
- Generic, faceless figures stand in varied poses and clothing on mapped sidewalks, pedestrian ways and paths, including park paths. Candidates occur every 6 m near storefronts or bus stops, with one in eight considered elsewhere. Clearance checks exclude roads, tracks, crossings, buildings and nearby obstacles. People are static. Their appearance and density have no demographic or observational basis.
- Extra lamps follow existing sidewalk lighting at 17 m then every 34 m near storefronts or stops. No additional light pools were added. Bikes illustrate occupancy at mapped racks and docks. See [BASELINE.md](BASELINE.md#street-objects-and-people) for the full rules.

## Verification

Production build, local Chromium, 1440 × 900, device scale 1. The same Coolidge Corner walk view used local coordinates (1433, 1943), heading 340°, summer 15:30, with simulated traffic off to isolate the change. Median of five readings from `window.ob.stats()` after settling.

| Build | fps | Draw calls | Triangles |
|---|---:|---:|---:|
| Before | 60.0 | 67 | 5,327,702 |
| After | 60.0 | 80 | 5,545,674 |

The extra 13 calls include shadow rendering. This single view reached the browser's observed 60 fps ceiling. It does not establish performance on other devices or with traffic on.

- `npm run bake` and `npm run build` passed. `npm run verify` passed 198 checks with zero warnings or failures.
- Chromium reported no page or console errors or WebGL warnings. Switching the layer off reduced draw calls. For another run, serve the production build with `npm run preview -- --host 127.0.0.1 --port 4187 --strictPort` and run `node scripts/objects-view.mjs`.
- Reviewed [Coolidge Corner](screenshots/objects-corner.png), [bike rack](screenshots/objects-bikes.png), [collection box](screenshots/objects-mailbox.png), [Brookline Village](screenshots/objects-village.png) and [park seating](screenshots/objects-park.png). Adjustments included level bike footings, rail clearance and contact shadows.

## Known gaps

OSM coverage is incomplete. Broad road widths sometimes overlap mapped furniture and sidewalks. Mapped anchors are preserved, so some objects can appear on asphalt. Slopes and raised surface edges can still obscure feet or legs. Signal nodes mark intersections and the masts and lens colors are illustrative. Signals do not control traffic. There are no moving cyclists, individual object inspectors or new collision rules. The layer is intended for visual context and cannot establish real availability or accessibility.
