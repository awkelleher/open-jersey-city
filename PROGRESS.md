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

## 2026-12-29: stage 2, moving around

- [x] Walk, bike and jet pack turned on. Driving stays hidden.
- [x] Walls, open water and the edge of the area stop walkers and bikes. Mapped piers, paths and bridges over water stay open.
- [x] Riders glance off walls instead of sticking to them. The jet pack lands on every drawn roof level and hovers over water.
- [x] "Walk here" stands back from the building with a clear view of it.
- [x] Parks, piers and water can be inspected.
- [x] Search handles abbreviations, pasted city and ZIP, and other names OpenStreetMap records. Every entry opens a record. An unknown number offers the closest ones.
- [x] `scripts/test_movement.mjs` replaces `check_riders.mjs`.

## Next

3. Facades: rowhouses, glass towers, apartments, ground-floor retail.
4. Waterfront, piers, PATH and Light Rail, trees, ground imagery.
5. Lower Manhattan skyline as a backdrop, if performance allows.

`scripts/lib/street_objects.mjs` is kept for stage 4 and is not run yet.
