# Roadmap

Open Brookline's first release is a faithful baseline: the public records, placed correctly in 3D, each with its source. These next milestones are roughly in order of impact for residents.

## Near term: make the baseline more accurate

- **Close the estimated-height gap.** 3,314 buildings have estimated heights: 1,512 from storey counts, 682 from assessor storeys and 1,116 from type defaults. Run a community push using the *Colour by → Source* view and the correction form, block by block, starting with commercial districts.
- **Street tree verification walks.** Verify DBH and condition, starting with the 11 records flagged as unusually large. Add private and park trees the inventory doesn't cover. Coordinate with the Town's Forestry division.
- **Town open-data server.** Integrate the `gisweb.brooklinema.gov` OpenDataPortal layers (official parks & open space, Riverway & Olmsted Park, precincts) once the server is reachable, and compare them with OSM parks.
- **Sidewalk and curb inventory.** OSM sidewalk coverage varies by neighbourhood. Map missing sidewalks and curb ramps, and push the edits upstream to OSM.
- **Official neighbourhood or planning areas.** Replace OSM label points with real polygons where the Town publishes them (e.g. commercial areas, local historic districts).

## Medium term: richer 3D

- **MassGIS LiDAR roof detail.** Derive roof shapes, ridge heights and stepped massing from the 2021 statewide LiDAR (USGS 3DEP point clouds), and from the MassGIS Building Structures 3D work where available. Store it as a separate, clearly labelled *measured (LiDAR)* layer next to the Town heights.
- **Higher-resolution terrain.** Use the 1 m 3DEP DEM for Brookline's hills (Corey, Fisher, Aspinwall, Pill Hill, Larz Anderson) and for retaining walls and the Reservoir embankment.
- **Facade materials and storefronts.** v0.2 draws every facade from documented rules, so all 13,703 materials and colours are estimated. Replace them with community corrections (`facade_material`, `facade_colour`), starting with historic commercial blocks in Coolidge Corner, Brookline Village and Washington Square, backed by photo evidence.
- **Roof shapes from lidar.** v0.2 guesses gabled, hipped or flat from style and footprint (129 come from OSM tags). Fitting planes to the statewide lidar would make roof form measured.
- **Better traffic inputs.** Use MassDOT hourly counts and the official seasonal factor tables (they returned HTTP 403 this time) in place of the estimated hour and month profiles, and add signal timing at the main intersections.
- **Street furniture.** Streetlight positions (the night pools are illustrative), parking lanes and signal heads, where the Town or OSM map them.
- **Level-of-detail streaming.** Stream chunked binary tiles (e.g. 3D Tiles or glTF per chunk) instead of single JSON files, so detail can grow without slowing first load.

## Civic tools

- **Parcel-by-parcel zoning and shadow studies.** Add the zoning district layer, let users extrude a hypothetical building on a parcel, and compare shadows across the solstices and equinox (for example, for Planning Board proposals).
- **MBTA bus and signal inventory.** Add accurate bus-route geometry from MBTA GTFS, stop amenities (shelters, benches, real-time signs), and traffic-signal and crossing inventory along Beacon, Harvard, Washington and Boylston Streets.
- **Green Line detail.** Add platform edges, accessibility features, catenary poles, and the C Branch reservation planting along Beacon Street.
- **Historic comparison.** Overlay georeferenced Sanborn fire-insurance maps and 19th-century Brookline atlases (e.g. 1874, 1893, 1900, 1927). Let users compare footprints by year, and link MACRIS inventory forms per building.
- **Public-health and climate layers.** Add tree canopy coverage by block, heat-island exposure, impervious surface, and Muddy River flood extents.

## Community and process

- Publish the repository, enable the correction issue template, and set `CONFIG.repoUrl`, so *Suggest a correction* opens a pre-filled GitHub issue.
- Run CI on every PR: `npm run verify`, `npm run build`, and headless screenshots.
- Hold quarterly re-snapshots of all public sources, with a changelog of record-count differences.
- Publish a reviewer guide for accepting corrections: evidence standards, privacy, and conflict resolution between sources.
