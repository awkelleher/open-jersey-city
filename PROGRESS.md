# Progress

The history before this fork is in the [Open Brookline](https://github.com/citizenlee/openbrookline) repository.

## 2026-12-29: stage 1, massing

- [x] Area, sources and checks moved to `config/area.json`.
- [x] Footprints, streets, water, parks and piers from OpenStreetMap; tax lots from New Jersey.
- [x] Heights and roof steps from 2025 lidar; 5 m terrain.
- [x] Found and fixed two towers the lidar missed.
- [x] Content specific to the original town removed, along with storefronts, facades, parking, permit signs, traffic volumes and transit rides.
- [x] Checks rewritten, with 23 published heights.
- [x] Screenshot run and loading test rewritten.

## Next

2. Walk, bike and jet pack, click to inspect, address search.
3. Facades: rowhouses, glass towers, apartments, ground-floor retail.
4. Waterfront, piers, PATH and Light Rail, trees, ground imagery.
5. Lower Manhattan skyline as a backdrop, if performance allows.

`scripts/check_riders.mjs` and `scripts/lib/street_objects.mjs` are kept for stages 2 and 4 and are not run yet.
