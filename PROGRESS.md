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

## 2026-12-29: stage 3, building fronts

- [x] Fronts for rowhouses, walk-ups, lofts, prewar and modern apartments, glass and office towers, civic buildings and shops.
- [x] Materials and storeys from tax codes, OpenStreetMap and four National Register surveys, each with its source. The rest follow rules in `BASELINE.md`.
- [x] 125 of 127 mapped businesses have a shopfront and a sign.
- [x] Street shaders are prepared while loading: the first step into walk mode stalls 0.1 s, down from 1.2 s.
- [x] The inspector separates what is recorded, estimated and illustrative.
- [x] New checks for fronts in `verify` and `screenshots`.
- [x] 60 fps at 1440 × 900 on Intel UHD 770 integrated graphics. Not yet tried on a real laptop or phone.

## Next

4. Waterfront, piers, PATH and Light Rail, trees, ground imagery.
5. Lower Manhattan skyline as a backdrop, if performance allows.

`scripts/lib/street_objects.mjs` is kept for stage 4 and is not run yet.
