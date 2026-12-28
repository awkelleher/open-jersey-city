# Mapping priorities and review

## Where evidence will help

A 2026-12-26 local snapshot has 13,703 buildings. 3,314 use estimated heights. Within 200 m of the model center at Harvard and Beacon (local 1570 east, 1970 north), 260 building centroids fall in range, 116 heights are estimated, and 206 features have a shopfront flag. A flag may represent one part of a building. It does not count individual stores. One correction concerns the theater name. None verifies the corner bay widths.

Start with the [photo route](PHOTO-GUIDE.md). A Panoramax API search on 2026-12-27 returned no features in the small bounding box [-71.123,42.341,-71.119,42.344]. Coverage elsewhere and on other instances may differ. No Mapillary images have been imported.

## Processing

Run `node scripts/survey.mjs` after a local bake. This creates a private GeoJSON review queue in `~/.open-brookline/survey.geojson`. It ranks the six Pierce roofs first, then favors historic, commercial, taller, less certain and nearby features. A reviewer can open it in QGIS. The priority is a work order, never an accuracy score. It includes links for Mapillary and Panoramax, building IDs, missing attributes and the filenames of matching inbox records. It omits photo bytes and note text.

For a second opinion, supply a local GeoJSON file of [Overture Buildings](https://docs.overturemaps.org/guides/buildings/) as the first argument. The queue reports polygons containing each centroid, including all ambiguous matches. Check footprint overlap, roof parts, dates and whether OSM is the shared upstream source. Keep ODbL data separate. No automatic height overrides. Use municipal records, aerial imagery and LiDAR together. Record observations and uncertainty separately from rendered details.

The private inbox is available for a trusted local town preview with `npm run dev` or `npm run preview`. It accepts same-origin POST submissions after confirmation, limits each request to 4 MiB and stores up to 500 JSON records outside the checkout under `~/.open-brookline/pending`. There is no web listing. Do not expose a dev server to the public. Restrict file access, treat every submission as untrusted, and delete files when review is complete. Keep the original note private. Check for unlinked pins without target IDs separately. For public intake at scale use authenticated, moderated storage with a deletion policy. Static Pages has no inbox.

Review the note beside the existing source record. For a facade, record which street and wall, order of bays, tenant, door and window count, finish, canopy, date, evidence and uncertainty. Compare front and oblique photos. Link an authorized public reference only after reviewing privacy and license. Create a minimal correction or change one shop profile, test the same view at street height and above, and obtain review before merging. Never publish a raw note as a correction.

## Design references

[City-building roundup](https://x.com/pabloheredia24/status/2137247872139559209) and [Toronto Three.js guide](https://x.com/div8k/status/2135876050848530511). These are comparisons and techniques. No project assets or third-party code were copied from these examples.

| Reference | Application in Brookline |
| --- | --- |
| [OpenCities](https://opencities.dev) and [True Scale Earth](https://truescale.earth) | Visible contribution controls, location-specific gaps and prioritized landmarks |
| [WorldKit](https://worldkit.build) and [harness](https://github.com/pcomans/worldkit-harness) | Reusable wall profiles in src/frontageSchedule.ts, separate evidence, geometry and inferred detail |
| [Virtua.City](https://virtua.city) and [Singapore](https://sg3d.chazrt.com) | Compare the same corner in different light, weather and modes with scripts/check_coolidge.mjs |
| [Noosa](https://noosa.tongesy.com) | One recognizable, navigable block as a quality target before adding more streets |
| [StreetShots](https://streetshots.io) | Photo-backed sign and pole review in a GeoJSON queue. No assumption of Brookline imagery rights |

For video reconstruction, first obtain an authorized overlapping sequence, remove personal details and test alignment against the LiDAR roof profiles. Recheck camera poses from the sidewalk. Use coarse geometry for distant blocks and low-detail modes. The sample does not claim video reconstruction, a new satellite survey or an import of municipal 3D meshes.
