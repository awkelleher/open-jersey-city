# Baseline and rules

How values are produced when they are not simply copied from a source.

## Building heights

1. **Ground** is the median of lidar ground returns 1 to 12 m outside the footprint.
2. **Height** is the 99th percentile of roof returns minus ground. Below 30 m the 95th percentile is used, because chimneys and vents dominate the top 1% of a small roof.
3. **Steps** come from areas of similar roof height of at least 30 m², at least 3 m apart. Each separate roof keeps its own height.
4. Without enough roof returns, the OpenStreetMap height tag is used, then storeys × 4.23 m, then one storey, or 2.6 m for a shelter. The last two steps are *estimated*. 4.23 m is the median measured height per tagged storey in this area. Only the defaults are in use now, on 15 buildings.
5. A step under a tower that OpenStreetMap maps as its own part ignores returns below half that tower's roof. Lidar sees past some glass roofs.

Buildings that cross the edge of the area are drawn whole. Outlines nested in another outline, tagged underground, or under 4 m² are omitted. `public/data/meta.json` lists them.

## Towers the lidar missed

The survey has almost no returns from the roofs of the two Vantage towers at 155 Marin Boulevard, so a plain measurement gave 20.6 m. The 2025 state aerial shows both.

- **Tower One**: outline and 134 m height from OpenStreetMap.
- **Tower Two**: published height of 134.1 m, outline traced by eye from the aerial. 37 stray returns at 138 to 139 m support it.

Both are *estimated* and flagged for review. They are entered in `lidarGaps` in `config/area.json`. Every footprint was then scanned for holes in the lidar and for returns well above the drawn roof, and heights were compared with storey counts in OpenStreetMap and tax records. No other missed tower was found.

## A glass roof the lidar saw only the rim of

70 Greene Street shares an outline with 77 Hudson Street. The lidar returned the edges of its glass roof but almost nothing from the middle: 192 of about 970 m². The plain rule therefore drew a tower of 135 m². A resident's photograph showed the mistake.

- The returns follow the tower outline mapped in OpenStreetMap, so that outline is used. The height is still the lidar's, 148.3 m.
- The steps of the podium along Greene and Grand streets are read from the same returns: the 90th percentile inside each step, from 27.5 to 38.1 m.
- It is entered in `lidarSteps` in `config/area.json`. Every other tower mapped as a part of a larger outline was compared with what is drawn, and no other named tower had this fault.

## Landmarks from photographs

The Katyn Memorial and the front of the Exchange Place PATH station are listed under `landmarks` in `config/local_features.json`. `src/landmarks.ts` draws them.

- *Measured* from the lidar: the memorial's place, its pedestal (5.4 m) and the highest return on the figure (9.0 m); the station's canopy, sloping glass, walls (11.7 m) and tower (19.8 m).
- *Traced* from the 2025 aerial photo: the memorial's curved name wall and seats, and the edges of the station's glass.
- *Estimated* from a resident's photographs: the height of the name wall, 1.5 m, and where the station's doors, windows and signs stand along its front, to about half a metre.
- *Illustrative*: the figure, a plain likeness of simple shapes after its outline in the photograph, and the eagle and panel on its pedestal. The three sides of the station that were not photographed are drawn to match.
- The station's real billboard shows advertising, which is not drawn. The model lists local events there instead. That use is *illustrative*, and so is the children's events board in the playground of Paulus Hook Park: the playground is mapped, the board is made up.
- The events are listed in `config/events.json`, each with its dates, place and source. A board shows the next four by the real date in New York, drops each one when it is over, and says so when it has none.

### A floor and a wall on a roof

138 Essex Street has a teak roof with a 4-foot wall around its edge and an office of white stucco along its east side, with two glass doors and no windows, from a resident's description and sketch (`roofDecks` in `config/local_features.json`). The roof is drawn flat and level with the one to its west, on the resident's word: the lidar shows lower parts at the front and back. An L-shaped couch, a fire pit, a large umbrella and potted plants stand in the open part; which corner the couch is in is from the resident, and the size, colour, number and exact place of everything else is illustrative. The office stands where the sketch puts it, straightened to run along the building; its height, 2.6 m, is estimated, and the lidar of March 2025 does not show it. The wall and the office are not counted in the height of the building. The brick and thickness of the wall, the frames of the doors and the size of the planks are illustrative.

## Live PATH times

The sign over the doors of the Exchange Place PATH station shows arrivals from the Port Authority's feed, read through `helper/`. It is drawn only when a helper is connected. A time is the feed's own countdown added to the moment the feed gives for it. A report older than five minutes is dropped, and the sign says "No live times" when none is left. It shows the real time of day, whatever the hour in the model. The place and look of the sign are illustrative. The trams in the model still run to no timetable.

## Roofs whose steps are read by hand

Three more buildings photographed by a resident are entered in `lidarSteps`, because the plain rule gave one flat block where the lidar shows several roofs. All heights are the lidar's.

- **The Sugar House**, 174 Washington Street: brick to 17.5 m, a penthouse at 20.8 m set 9 m back from Essex Street, a cornice at 21.5 m, machine rooms at about 22.6 m and a curved top that reaches 23.5 m. It was one block of 22.1 m on the brick.
- **87 Sussex**: 6.8 m, with a raised part of about 8 m. The plain rule took 8.4 m from the edge of the taller house next door, which overhangs this outline.
- **81 Sussex Street**: a front wall of 6.5 m with a point of 7.3 m, a low roof at 5.3 m behind it and a back building at 8.4 m.

## Sloping roofs

**Windsor at Liberty House**, 115 Morris Street, was one flat block of 18.8 m, the height of its ridges. The lidar shows eaves at about 15.5 m and ridges at 18.8 to 19 m.

- Its roof is 42 simple pieces: a ridge with a slope on either side, and sometimes a sloping end. Each ridge's place and height and its slopes are fitted to the lidar. Half of the roof is within 5 cm of the returns and nine tenths within 20 cm.
- Ends that the photograph shows as gables are drawn upright. The overhang of the eaves, 35 cm, is *estimated*.
- The walls stop at 15 m. What is above them, up to the slopes, is drawn as boards.

**100 Dudley Street** was a flat block of the same height. Its twin's fitted roof, turned round and moved as one piece (0.4 m along, 0.2 m across, half a degree), lies on this building's lidar within 6 cm for half of the roof and 23 cm for nine tenths. The largest misses are along the eaves in the courtyards. So it has that roof and those walls, because OpenStreetMap's outline here is up to 0.7 m off the roof.

The plain rule draws flat blocks. The Grand View, 61 Grand Street, has slate slopes and a tower with a pointed roof, so its steps are also entered in `lidarSteps`.

- From the lidar: the flat roof at 12.4 m, the slope's top at 13.3 m, the raised part at 15.8 m and the tower's point at 21.0 m. The building's height is now that highest point; the plain rule's 95th percentile gave 15.8 m.
- From a resident's photograph, by perspective: the eaves, 11.6 m on the wings and 16.7 m on the tower. These are *estimated*.
- The vents and chimneys are seen in the photograph. Their spacing along the sides it does not show is *illustrative*.

## A tower the lidar caught half built

55 Hudson Street measured 97.6 m on 2025-03-24. [News reports](https://jerseydigs.com/trader-joes-jersey-city-opening/) say it had reached its full height by March 2026, so its top step is raised to OpenStreetMap's 194.15 m. The height is *estimated* and flagged for review. The outline of the upper floors is still the unfinished structure's. It is entered in `lidarUnfinished` in `config/area.json`; remove it once a newer survey is used.

## Buildings missing from OpenStreetMap

31 Montgomery Street has a building that OpenStreetMap does not show. It is listed under `buildings` in `config/local_features.json` and drawn from the outline of its tax lot. The outline is *estimated*: the lidar shows one roof over almost the whole lot, but not the southern 3 m or so. The height is *measured* the usual way, 16.1 m from 1,834 roof returns, which fits the four storeys in the tax record. The bake stops if the lidar shows no roof on such a lot, or if OpenStreetMap has since mapped a building there.

## Address search

An OpenStreetMap address point opens the building outline it falls in, or else the tax lot it falls in. The point itself does not say which building it belongs to, so this link is by position. "St." and "Plz" at the end of an address are written out.

## Height check

All values in metres. An asterisk marks a height the published list itself estimates from floor count.

| Building | Model | Published | Error | Note |
|---|---:|---:|---:|---|
| 99 Hudson Street | 269.3 | 271.0 | −0.6% |  |
| 30 Hudson Street | 238.0 | 238.1 | 0.0% |  |
| Sable (Jersey City Urby) | 216.8 | 213.5 | +1.5% |  |
| 55 Hudson | 194.2 | 197.8 | −1.8% | Height from OpenStreetMap, not lidar. |
| Haus25 | 191.1 | 190.8 | +0.2% |  |
| 101 Hudson Street | 168.1 | 167.0 | +0.7% |  |
| 235 Grand Street | 143.9 | 163.7 | −12.1% | Unexplained. The highest lidar return is 146.7 m. |
| Trump Plaza | 174.2 | 162.2 | +7.4% |  |
| 70 Columbus | 161.3 | 161.4 | −0.1% |  |
| 90 Columbus | 161.7 | 161.4 | +0.2% |  |
| Exchange Place Centre | 132.5 | 157.1 | −15.7% | The narrow crown reaches 150.7 m in the lidar but is too small to be drawn as a step. |
| 77 Hudson Street | 153.3 | 155.1 | −1.2% |  |
| 70 Greene Street | 148.3 | 152.8 | −2.9% |  |
| Trump Bay Street | 162.0 | 147.5 | +9.8% |  |
| Harborside Plaza 5 | 145.0 | 146.3 | −0.9% |  |
| 50 Columbus | 125.1 | 125.9 | −0.6% |  |
| The Morgan at Provost Square | 121.6 | 116.7 | +4.2% |  |
| 151 Bay Street * | 112.0 | 117.0 | −4.3% |  |
| Liberty View Towers East | 110.4 | 115.8 | −4.7% |  |
| Liberty View Towers West | 110.0 | 115.8 | −5.0% |  |
| 10 Provost * | 94.0 | 94.0 | 0.0% |  |
| Grove Point Apartments * | 92.0 | 93.0 | −1.1% |  |
| International Financial Tower | 93.4 | 92.4 | +1.1% |  |

`npm run verify` repeats this check. Differences over 10% fail unless `config/area.json` gives a reason.

## Streets

Width comes from the OpenStreetMap width tag, or an *estimate* from class and lanes. Where sidewalks are mapped on both sides, the drawn street is narrowed to the gap between them. It is never widened. A street tagged `motor_vehicle=no` is drawn as paving for people, and no cars are put on it. That is the case for the plaza end of Exchange Place.

## Use and year built

Use comes from the OpenStreetMap building tag, then the tax class. Class 15F covers both institutions and tax-abated towers, so it gives no use. Year built comes from OpenStreetMap, then the tax lot.

## Building fronts

`scripts/lib/facades.mjs` decides what each front looks like and stores a source for every fact. 411 of 584 walls and 470 of 584 storey counts come from a record, and three of each from residents' photographs. The rest are estimated.

**Wall material**, first match wins:

1. A correction.
2. OpenStreetMap `building:material`.
3. A facing named in a National Register survey (`config/historic_inventory.json`).
4. The material code in the tax record, using the codes on page 18 of the [New Jersey MOD-IV User Manual](https://www.nj.gov/treasury/taxation/pdf/lpt/modIVmanual.pdf): B brick, F frame, CB concrete block, RC reinforced concrete, S stucco, SS steel, ST stone, M metal, W wood, AL aluminum siding. "BT" is not in the manual and is read as basement. For buildings of 35 m or more only brick is accepted, because the other codes describe the structure and not the cladding.
5. Estimated: glass for glass towers, stone for office blocks, concrete for garages and small structures, brick for everything else.

A survey entry for a house is not used for a building OpenStreetMap calls a church. The church entry one number along the same side is used instead, if there is one. This applies to Our Lady of Czestochowa: 120 Sussex Street on the map, 114-118 in the survey.

**Storeys**: the tax code, then OpenStreetMap levels, then the survey. A count is used only if it gives 2.6 to 6.3 m per storey against the measured height. Otherwise height is divided by a typical storey for that kind of building.

**Kind of building**: the surveys name 186 of them as Greek Revival or Italianate rowhouses, Italianate tenements, or civic and commercial buildings. The rest are estimated from use, year, height, storeys and footprint. Main cut-offs: before 1945 counts as prewar; homes of 35 m or more are postwar brick before 1985, masonry mid-rise to 2003 and glass from 2004; offices of 35 m or more are glass from 1995.

**Surveys**: made between 1977 and 1984, so a front may have changed since. A survey is ignored when the tax record gives a later year built. The 1977 survey describes the Grand Street and York Street rows between Marin Boulevard and Grove Street as mostly red brick with brownstone sills and stoops, so that is how they are drawn. Only 80-82 Grand Street is recorded as faced in brownstone.

**Shopfronts**: 127 businesses mapped in OpenStreetMap are placed on the nearest street wall of their building, with their mapped name on the sign. Two, JD Grocery and Subway, are not drawn because their wall touches another building or a roof step. 43 more shopfronts have no name: they are estimated on low commercial lots with no mapped business.

**Street walls**: a wall faces a street if a line straight out from it meets a mapped street within 24 m before another building.

### Fronts described from a photograph

A resident's own photograph can say more than the rules above. Such fronts are listed under `fronts` in `config/local_features.json`, each with its source and date. The photograph itself is not in the project.

- A zone is an outline on the map and a range of heights. Walls inside it get the material, colour and window pattern seen in the photograph. This is *community-verified*.
- Where the brick ends, and the heights of balconies and boxes, are worked out from the photograph's perspective, using heights the lidar measured. They are *estimated*, to about a metre or two. Window sizes stay *illustrative*.
- Sides that are not in the photograph follow the usual rules, and the record says which they are.
- 70 Greene Street: brick base, green glass above it, blue glass tower.
- The Grand View, 61 Grand Street: brick with a corner tower, arched ground-floor windows, red doors and slate roofs. The courtyard and back are not in the photograph and are drawn to match.
- 15 Exchange Place: buff brick on a stone base, with patterned panels, arches, a deep cornice and a porch with columns. The photograph is nearly straight on, so it was flattened and scaled to the mapped width (22.3 m) and the lidar roof height (42.1 m). Window sizes, floors and cornices are read from it and are *estimated*, to about 0.2 m. Carving is simplified. The other sides are drawn to match and their window counts are guesses. The lidar traces the upper outline roughly, so it is pulled onto the straight line of the wall below, by less than 1 m. The signs are placed as in the photograph. PNC Bank is still on the map here, but no sign for it is visible on this front, so none is drawn.
- 55 Hudson Street, with Trader Joe's: gray brick, tall windows in dark metal frames, louvres and a blue glass tower. Where the camera stood was solved from the podium's corner, edges and height. That gives windows 3.9 m apart, and thirteen of them fit the Greene Street wall. Sussex Street past the sixth louvre and the Hudson and Morris Street sides are drawn to match.
- 87 Sussex: a brown timber front, scaled to its mapped width. The height the photograph then gives is the lidar's too. A tree hides part of the left side.
- 81 Sussex Street, next door: dark green boards and the old lettering of Alexander Thomson & Sons, pattern makers. The left end is outside the photograph, so "Alex" and "Pa" and the windows there are filled in. No record of the firm was found.
- The Sugar House: brick piers, wide small-paned windows, metal panels, arches on Washington Street and a penthouse with a deep cornice. Twelve bays on Washington Street and four on Essex Street are counted in the photograph; their sizes are *estimated*, to about 0.3 m. The penthouse's open porch is drawn flat, the entrance steps are left out, and the other sides are drawn to match.
- Windsor at Liberty House, 115 Morris Street, from two photographs taken across Essex Street. Where each was taken was solved from the mapped outline and the lidar roof. Floors come out 3.36 m apart. The photographs show the east wing, its courtyard and the near corner of the middle wing. The rest of the Essex Street side, the insides of the courtyards and the Morris and Warren Street sides are drawn to match. The Washington Street side follows a third photograph.
- Its courtyards stand 2.45 m above the ground around them, from the lidar, which also shows the steps, the landing and the planters. The pool, the hot tub and the raised beds are traced from the 2025 aerial photo, to about 0.3 m. The depth of the pool, the paving, the plants and the loungers are *illustrative*. So is the water in winter: the aerial photo seems to show a cover. The gates are shut, as they are for anyone who does not live there.
- Every way into a Windsor courtyard is drawn like the photographed one by the pool: two flights of steps, a gate between brick posts and the oval sign. A resident says they are all alike. The aerial photo and the lidar show the same curved steps and pair of posts at the other three, and give their places. How high the sidewalk is at the foot of each comes from the lidar.
- Windsor at Liberty House, 100 Dudley Street, is the mirror image of 115 Morris Street, across Essex Street. A resident says the two look the same. No photograph of it has been used, so its bricks, windows, balconies and doors are *estimated* from its twin. Its courtyards have no pool; the raised beds are traced from the 2025 aerial photo, to about 0.3 m, and the evergreens stand where the lidar has trees.
- The main entrances of both Windsor buildings, on Dudley and Morris Streets. A resident says 100 Dudley Street's main entrance is here. The lidar shows a porch roof about 5 m up, a floor 1.3 m above the sidewalk, steps down from it and a ramp that doubles back, on both buildings; their places and heights are read from it, to about 0.2 m. The number of steps is worked out from the height. The posts, the door, the board with the house number, the railings and the brick sides are *estimated*, in the building's own colours. The Street View picture the resident sent was used only to know where to look: nothing in it was copied.
- On those two streets OpenStreetMap's line is about 0.6 m outside the wall in the lidar, so the walls are moved in. The windows there are evenly spaced, with the stone lintels of the Essex Street side: *estimated*.

- 199 to 209 Washington Street, with the Light Horse Tavern, and 63 to 75 Sussex Street: one to three photographs each, taken from across the street. Each camera was solved from the mapped outlines and lidar roofs. Doors, windows, steps, bays and cornices are read from the pictures and are *estimated*, to about 0.2 m. Backs are drawn to match. Six of these houses have roof steps from the lidar.
- 15 Exchange Place, the water side: OpenStreetMap's outline takes in a covered way. The lidar shows the wall 4.7 m behind it and a wing that comes forward, so the walls stand there and the walkway is open.
- 70 and 90 Hudson Street: big flat arches at street level, plain windows and a row of tall arches at the top. Roof heights are *measured*. Window and arch sizes on the Hudson Street side of 90 are *estimated* from a photograph, with the camera placed from the wall's mapped length and the lidar's roof. The windows and arches by the memorial are counted in photographs; the sides nobody has photographed are drawn to match (*estimated*).

## Boardwalk, memorial and pier at Exchange Place

`promenade` in `config/local_features.json` holds these, each with its source and reason.

- **Read from the lidar**: 14 of the 15 concrete posts in the railing, the walkways' roofs, 15 umbrellas, 16 lamps with two heads, both pavilion roofs, and the playground's tower and the top of its slide.
- **Read from the 2025 aerial photo**: the memorial's stone and beams, the edge of its terrace and the playground's floor.
- **The boardwalk's paving** (`paving`, drawn by `src/boardwalk.ts`): the brick panels, stone bands and stone edges are read from the 2025 aerial photo, to about 0.2 m. The herringbone and the colours follow a photograph of the middle stretch; by day the tint of sun and shade is toned down on this paving, so it stays as grey as in the photograph. Brick and slab sizes (15 by 30 cm, 30 by 95 cm) are *estimated* from it. That the southern stretch has the same pattern, and how the light paving behind the beds is laid, are *estimated*. Single stones and their wear are *illustrative*.
- **The raised beds**: walls, heights (0.42 and 0.88 m, and 1 m in the south) and ends are read from the lidar; how far back they reach comes from the lidar and the aerial photo. Granite is *estimated* where no photograph shows it, and the planting is *illustrative*.
- **Worked out from photographs**, to about 0.5 m: the memorial's stone, flagpoles and steps, and the bronze hand.
- ***Illustrative***: the lamps on two posts, tables and benches on the pier, the slide's lower half, and the playground's fence, pots and netting.
- **Left out on purpose**: the names on the memorial's stone, writing on banners, and things that are there only for a season.
- Seven trees OpenStreetMap shows inside the playground are dropped: the aerial photo has none there.
- Paths are not drawn over the pier's boards or the playground. People still follow them.

## Waterfront

The 1 m elevation model leaves out decks on piles and blurs sea walls, so `scripts/python/measure_waterfront.py` reads them from the lidar.

- **Pier decks** are the median return inside each mapped outline, or along each mapped line. 97 of 99 are *measured*. The other two use the median of similar docks and are *estimated*.
- **The shore** is repaired at 3,820 terrain points: decks OpenStreetMap maps as land, points on land that held the water level, and points beside the edge.
- **Water** is drawn at −0.7 m NAVD88, the level in the elevation model.
- **Dock widths** are *estimated*: 2.4 m for lines longer than 45 m, 1.2 m for the rest.
- A dock counts as floating if it is tagged so or its deck is below 1 m.

- **Upper New York Bay** has no outline in OpenStreetMap, only a coastline. Its water fills the space between the river's southern edge, that coastline and the edge of the ground.

## Skyline

- Outlines, heights and roof shapes are OpenStreetMap's: 20 m and taller in Lower Manhattan, 70 m and taller in Midtown, 10 m and taller on the Newport and Hoboken waterfront.
- *Estimated*: there, and on Liberty and Ellis Islands, a building with a floor count but no height gets the count × the metres per storey measured in the model, as buildings in the model do. That is 186 shapes, marked `est`. A building with neither is left out. Where a building is mapped in parts, the parts are drawn and the whole outline fills in only the lowest 20 m, pulled in 1.5 m so the two walls do not flicker.
- Shapes that cannot be seen over the buildings in front of them from any of twelve viewpoints in `config/area.json`, five of them on the ferry routes, are left out: 4,230 of 6,912 are kept.
- On Liberty and Ellis Islands, 3 m and taller, with floor counts used in the same way. The museum on Ellis Island is one of those estimates.
- **Statue of Liberty** (`src/liberty.ts`). Her place, the way she faces (150°), the fort and the pedestal are OpenStreetMap's. Her height to the head (33.86 m) and torch (46.05 m), and her face, arm, waist, crown rays and tablet, are the National Park Service's published sizes, in `config/area.json`. Pedestal and figure together come to 92.95 m; the published height is 92.99 m. The robe, the exact pose, colours and lights are *illustrative*, and she fades into the haze more slowly than the towers so that she can be found.
- Her name shows on foot where no building in the model is in the way. Trees and buildings beyond the model are not checked.
- Far land is drawn flat at 1.6 m, so buildings on high ground stand too low.
- The largest height tag, One World Trade Center's, is checked against 541 m by `npm run verify`. City records give 472 m for Central Park Tower and 426 m for 432 Park Avenue, and OpenStreetMap agrees with both. OpenStreetMap heights often include a mast or crown that the city's roof heights leave out, such as the Empire State Building's.

## Colgate Clock

`scripts/python/measure_clock.py` fits an upright plane through the lidar returns above the sign board. *Measured*: the octagon is 17.0 m wide, its top is at 27.4 m NAVD88, and it faces 6.6° south of east, towards Lower Manhattan. The dial (15.24 m) and the hands (7.87 m and 6.10 m) are published sizes. The hands show the time set in the model.

## Transit

- **Bus stops** list the routes mapped within 14 m. This is an *estimate* by position.
- **Track** follows OpenStreetMap, with corners rounded by at most 0.3 m, because rails bend and the mapped line is made of straight pieces.
- **Paved track** is listed under `trackBeds` in `config/local_features.json`. A resident says, with a photograph, that the rails run through cobblestones and that cars share the track on Essex Street. OpenStreetMap agrees: it tags Essex Street `surface=paving_stones` and `embedded_rails=light_rail`. The paved stretch was measured on the 2025 state aerial, where ties show at both ends of it. At Marin Boulevard and Harborside the aerial shows paving but not what kind, so concrete is *estimated*. Everywhere else has ties in gravel.
- Where an asphalt street crosses the cobbles its surface is drawn through, an *estimate*. The size and colour of the stones and the rails' profile are *illustrative*.
- A street mapped as `paving_stones` is drawn as cobbles only if it shares the track or carries on from a street that does.
- **Platforms** are drawn 0.33 m above the rail, a typical low-floor height. *Estimated*. A resident confirms about a foot at Exchange Place. The slope at each end is *illustrative*: how people get on and off is not mapped.
- **Open roofs**: a mapped building that lies on a Light Rail platform, or is tagged as a shelter, is drawn as a roof on posts. Shelters with no measured height are 2.6 m, *estimated*.
- A ferry landing lists the routes that begin or end within 40 m of it.

## Trees

Position, species, trunk width and condition are as surveyed. Stumps are left out. An OpenStreetMap tree is added only if no city tree is within 4 m. A tree mapped up to 3 m outside the shoreline is drawn 1 m inside it, and its record says so (*estimated*). In street view, trees that stand in a drawn roadway or inside a building outline are hidden.

## Ground imagery

`scripts/python/bake_imagery.py` resamples the state photo to about 0.5 m, brightens shaded areas, turns bluish tones neutral and balances the colours. It changes tones, not shapes. The viewer tints parks green, because the photo was taken before leaf-out.

## Restaurant links

- A link goes to the business's own site, or to a menu that site links to. Review sites, directories and delivery apps are not used.
- Where no working site was found, the menu can be the restaurant's own page on Toast, an ordering service. These are marked *toast*, and the record says so.
- *Opened* means the site was opened and names the restaurant. *Search* means the site turns away automated visits, so the link comes from a search of its own domain.
- These links replace the website in OpenStreetMap, because some of those are dead or have been taken over.
- A place that has not opened is shown only with a page that says it is coming. Its sign gives the year expected unless a photograph shows the real one, its record says it is not open yet, and it has no menu link. `opens` in `config/local_features.json` holds the year. The first was Trader Joe's at 55 Hudson Street. Its sign hangs where a resident's photograph shows it, in plain letters, not its logo.
- A place is shown as closed or moved only with a page that says so, or a resident's word recorded in `corrections/`. It loses its sign and menu link, and stays on the map until OpenStreetMap removes it.
- A place that is not on the map can be added in `config/local_features.json`. Its record says it comes from local knowledge. It goes on the building with its address, or, where that is unclear, on an *estimated* one, and the record says which. Its place along the front is *estimated*: on its own street, clear of the other shops. `side` names the street its front is on when that is not the one in its address. City Diner's building is one that OpenStreetMap lacks (see below).
- A business that is announced but not open yet is a note on the old record, not a place of its own.

## History walk

- Each stop needs at least two sources. Where they disagree, the stop says so under *Not certain*.
- Pictures are used only when the Library of Congress lists no known restrictions, or they are in the public domain. They are cropped and made smaller, not retouched.
- The 1837 house is the earliest year in the tax records for this area. `npm run verify` checks that it still is.
- The battle monument is not in OpenStreetMap. `scripts/python/measure_monument.py` finds it in the lidar within a few metres of its recorded place, and reads its height and width at four levels.
- The way between stops is the shortest walk over mapped sidewalks, crossings, paths and streets, with sidewalks preferred. Gaps under 20 m are crossed in a straight line when no building or water is in the way.

## Waterfront fences

No public dataset records them. `config/local_features.json` lists those described by someone who knows the place, with a date. Each follows the mapped shoreline, 0.3 m inside its edge, between two named features. It opens where a mapped dock or path meets the shore. The height is as described (*estimated*).

A resident says the same railing stands wherever the land meets the water. So `fence-hudson-waterfront` follows every mapped shore on the Jersey City side, from the end of the basin's fence to the north edge of the area, and the edges of the fixed piers. It leaves out seams between two water outlines and places where a building stands at the edge. The boatyards west of the basin and Liberty State Park have none, because nobody has described them. On the rocky banks of Morris Canal Peninsula Park the real railing may stand farther back than the mapped waterline.

For both fences, pickets, posts and colour are illustrative.

## Street life

No public dataset records it. `config/local_features.json` holds what a resident described, with a date.

- **Light Rail riders.** *Illustrative.* Up to six people wait for each tram, fewer at night. They come from the sidewalks, let others off, get on, and get off at a later stop. They walk alone, on top of the nine-in-ten rule below. The straight line between a platform and the nearest mapped sidewalk or crossing is an assumption. Trams stop at the middle of the mapped platform.
- **Who is out.** About 90% of the people walking around Paulus Hook have a dog, a stroller or a young child (*local knowledge*). The model applies this to walking groups: 18 of every 20, at any hour. Paulus Hook is taken as south of Montgomery Street and east of Marin Boulevard (*estimated*). Elsewhere it is 35% (*illustrative*).
- **How many.** *Illustrative*: one group for every 27 m of sidewalk and path in Paulus Hook and every 55 m elsewhere by day, fewer at night, in rain and in snow. They keep to mapped sidewalks, crossings and paths, except where one passes under a building.
- **The two pigs.** That two potbellied pigs live in the neighborhood and are walked on leashes, one by a man and one by a woman, separately, is *local knowledge*. *Illustrative*: their looks and harnesses, which pig is whose, their hours (7:00 to 21:00), speed and routes, and what their owners look like. They take the places of two dogs, so the nine-in-ten share holds.
- **Delivery robots.** That Avride's robots roam the sidewalks is *local knowledge*, with a resident's photograph. Their look follows the photograph by eye, without a logo; the photograph itself is not stored here. *Illustrative*: 16 of them, out from 8:00 to 23:00, their size, speed (about 1.5 m/s) and routes, and that they wait at the curb, hang back behind people and stop for you.
- **Open fronts.** That the Lobster Garage has a real garage door, a bar inside and picnic tables along the sidewalk is *local knowledge*. The room fits inside the measured outline and height. The pavement in front is drawn from the wall to the mapped sidewalk. Door and room sizes, layout, fittings, tables, hours and customers are *illustrative*.

## Photo walls

Every wall in the area, at street level. They change how a wall is drawn, not what the data says it is made of.

- **Walls.** Material is as recorded or estimated above. Brick, brownstone, stone and stucco use stock pictures (*illustrative*). So are brick size (213 × 68 mm with the joint), tone, weathering, painted lintels and the small differences between neighbours.
- **Windows.** Curtains, blinds and what the glass reflects are *illustrative*. The reflection is a made-up row of houses under the sky, not the real ones opposite.

## Paving, parked cars and tree shapes

They cover the whole area and change how things are drawn, not the data. `?block=off` in the address leaves them out.

- **Paving** (`src/paving.ts`). Runs from the outer edge of the sidewalk to house outlines up to 6.5 m away, falling to 0.17 m above the measured ground at the walls. It crosses openings between houses of up to 14 m and turns block corners up to 5 m. Mapped parks, grass and piers, and open lots, keep the aerial photo. That it is concrete, and its slabs and wear, are *illustrative*.
- **Parked cars** (`src/parking.ts`). *Illustrative*: nobody has recorded which cars stand here. They are solid, and can be switched off under Layers.
  - OpenStreetMap has parking tags for only a few streets. Where a side is tagged as no parking it has no cars. Where it is tagged as parking it has them.
  - Untagged residential to secondary streets get cars where they fit: 2.1 m for each row beside 3 m for each lane of traffic, measured between the mapped sidewalks. If only one row fits it goes on the right, or on the left of a one-way street. Whether you may really park there is not known.
  - One car about every 5.8 m with some gaps, facing the way traffic goes. They keep clear of side streets (8.5 m), driveways (3.3 m), crossings (3.8 m), bus stops (15 m), mapped hydrants (5.4 m), light rail tracks, bike lanes, open garage fronts and the stops of the history walk (6 m).
- **Moving cars and traffic lights** (`src/driving.ts`). *Illustrative*: there is no traffic count or signal timing in the data, so how many cars there are, where they go and when the lights change is made up. What they follow is mapped:
  - They keep to streets and one-way directions from OpenStreetMap, on those that form a loop. Speeds are 4 to 10 m/s by class of street.
  - On Essex Street they drive on the rails that run the same way, because OpenStreetMap and a resident say the street is shared.
  - Signals stand where OpenStreetMap maps them. Each has 13 s of green and 3 s of amber each way, a made-up timing. A signal no car ever meets stays red.
  - They stop for trams, people on crossings, each other and you. People look before they step out. They are solid, and are switched off with the parked cars under Layers.
  - Up to 14, 26 or 36 are about at low, medium and high quality, fewer at night.
  - The baked street lines are simplified and can lose the point where two streets cross. `src/roadnet.ts` puts it back where two street lines cross, or one ends within 0.5 m of another.
- **Trees.** Species, place, trunk width and condition are the city's. Genus picks one of six growth habits (`src/species.ts`): plane, round (maple, linden), pin oak, upright (pear, hornbeam), vase (zelkova) and small (plum, redbud, lilac). The 187 trees from OpenStreetMap have no species and are drawn round. The habit scales the usual height and spread. Limbs, leaves and crown size are *illustrative*.
- **Lawns.** The aerial photo was flown in March, before the grass greened up. Inside mapped parks and lawns, the ground shader takes olive to straw colours in the photo as grass (*estimated*) and leaves paths, brick and asphalt alone. It lays the season's colour over it: straw from mid-December to early March, green from April, a little dry in August. Colours and dates are *illustrative*. Mapped sports pitches keep the photo all year, because some are courts or artificial turf. Grass that nobody has mapped keeps the photo too.
- **Seasons.** Trees follow the date shown (`src/season.ts`). The kind of tree is the city's record. The dates are *illustrative*: usually leaves open from mid-April to early May, turn from mid-October and are gone by early December, moved by up to two weeks for each genus and a few days for each tree. Pears, plums, redbuds, crabapples and magnolias flower first. Conifers would stay green, but none is on record here. The equinox button means 22 September, when trees are in leaf; the sun is where it is on 20 March.
- **Street lamps.** They look like one a resident photographed on Essex Street, with sizes *estimated*; that every street has the same kind, and where they stand, is *illustrative* (`src/lamps.ts`). OpenStreetMap has four for the whole area and no city list was found. By rule they stand in turn on either side of a named street, 17 m apart along it, just behind the curb, and every 26 m along paths and squares. They keep clear of buildings, trees, corners, crossings, driveways, tracks, bus stops and the middle of every footpath. Like the trees, they do not stop you. They come on at dusk. The light on streets, walls, people and cars comes from one picture of where it falls.

## Zillow links

- A house links to its own address when the record has a plain street number and the lot is residential with four families or fewer.
- Every building links to a map of homes for sale. It frames a building of 25 m or more on its own, and at least 180 m around a smaller one. For a tower, Zillow's address search opens one unit at random.
- House links use the ZIP code in `config/area.json`. Without one, Zillow can pick another town.
- Nothing is read from Zillow. Its prices and estimates are its own.

## Illustrative

- Colours of walls, trim, doors and roofs.
- Window size, spacing and glazing bars, and the rooms and lights behind them.
- Doors, stoops, railings, cornices, sills and lintels.
- Shopfront width, sign design and shop interiors.
- Sea wall and deck finishes, piles, ripples and the colour of the water.
- Station posts, shelters, benches, signs, wires, poles and PATH entrance designs.
- The trams, inside and out, including when and how fast they run. They go no farther than the last stop in the model with a passenger aboard.
- Everyone on foot, their dogs, strollers and clothes, and the customers at tables. Nobody shown is real.
- All boats, moored or moving. Berths are worked out from the mapped docks and finger piers, clear of land, other boats and ferry routes.
- The ferries' design, speed and times. They follow the mapped routes and stop at the mapped landings, one at a time. Landings across the river are named after the mapped route.
- The skyline's windows, lights and haze, and its colours where OpenStreetMap records none. After dark: which floors, windows, crowns and masts are lit, the lamps along the far shores, the red roof lights and the reflections in the river. No tower's own lighting is recorded.
- Night clouds and the glow of the city. The moon's place and phase are calculated from the date and time (`moonPositionOn` in `src/sun.ts`, good to about half a degree); its disc is drawn a little larger than life.
- The battle monument's base and rough stone.
- The history walk's dots and markers.
- The Colgate Clock's frame, slats, markers, lettering and lights.
- Tree crowns, and the design of street furniture.
- The photo textures on the walls (stock pictures of brick, stone and plaster, not these houses), wall wear, curtains and reflections.
- Parked and moving cars, traffic light timing, the paving between sidewalk and houses, tree limbs, leaves and the dates they turn, and where street lamps stand.
- Weather and sunlight colours, how trees sway, lightning, and umbrellas. The sun's position is calculated.
- Pigeons, gulls and squirrels (`src/wildlife.ts`): how many, where, and what they do. Nobody has counted them.

## Right now

"Right now" sets the model to the real date and time in New York, and to the latest reading of a National Weather Service station: the Wall Street heliport, then Central Park, then Newark Airport. A reading more than three hours old is not used. The temperature, wind and words shown are *measured*, with the station and time.

The model has five kinds of weather, and which one it shows is *estimated* by this rule, in order:

1. Snow, sleet or ice pellets: snow.
2. Rain, drizzle, showers, thunder or hail: rain.
3. Fog, mist, haze or smoke with less than 3 km of visibility: fog.
4. A broken or overcast layer of cloud: cloudy.
5. Anything else: clear.

How hard it falls is the strongest word in the reading: light, moderate (also when it gives none) or heavy. Wind speed and direction lean the rain and move the trees, and thunder in the reading brings lightning.

Snow on the ground is *measured* once a day in Central Park and read from the Weather Service's daily climate report. A report more than 36 hours old is not used. How white that makes this neighborhood is *estimated*: a trace is a dusting, 1 inch covers a little over half, and 3 inches or more covers everything. Falling snow whitens the ground by at least 15%, 50% or 85% by strength. Plowed streets and shoveled walks are not known, so none are drawn.

How each kind looks is illustrative, and trees follow the date. People, cars, boats and trams stay simulated.

## Parking

"Parking" colours each curb of a named street. It never says that parking is legal.

- **Blue, permit zone.** *Measured*: the street, zone, time limit and hours are the city's own list, last updated in March 2020, and its words are on the card. A curb takes a zone when the zone's line has the same street name and lies within 16 m. Where records disagree, the card says so.
- **Red, no parking.** State law N.J.S.A. 39:4-138 bars parking within 10 feet of a hydrant and 25 feet of a crosswalk or the side line of a street, and in front of a driveway. How far that reaches is *estimated*: distances are measured on the map, from the edge of the drawn crosswalk or street. The law shortens 25 feet to 10 where a curb is built out at the crosswalk, and lets a town set its own distance. Neither is on record here, so 25 is used.
- **Gray, not known.** No rule was found, or a bus stop (within 15 m), Light Rail track or bike lane runs along the curb.
- Not shown at all, because no list was found: street cleaning, meters, loading zones, disabled spaces, stop signs (50 feet) and temporary signs. Few driveways and hydrants are mapped.
- **Hydrants a resident records** go in `hydrants` in `config/local_features.json`. One given by address is placed at the curb outside it, and one given by a corner 4 m past the cross street: both *estimated*.
- "Right now" on a card uses the real date and time in New York. On a federal holiday it says the limit may not apply.
- Parked cars are made up, so they are hidden while the curbs are coloured.
