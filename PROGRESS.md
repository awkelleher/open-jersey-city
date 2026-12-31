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
- [x] ~~60 fps on Intel UHD 770 integrated graphics.~~ Wrong: that run was too short. Street view really took about 37 ms a frame there (27 fps) with freezes. Fixed in stage 4.

## 2026-12-29: stage 4, waterfront, transit, trees, ground

- [x] Water, sea walls, piers and docks. 97 of 99 deck heights measured from lidar.
- [x] PATH and Light Rail stations, platforms, tracks, wires, entrances, buses and ferries, all in search. Two illustrative trams.
- [x] 1,475 trees: 1,288 from the city inventory, 187 from OpenStreetMap.
- [x] Mapped street furniture only. The lamps, people and parked bikes the original project invents are left out.
- [x] New Jersey 2025 aerial photo as the ground, with a smaller copy for phones.
- [x] Station canopies and shelters are open roofs instead of solid blocks.
- [x] The viewer times a street scene while loading and picks a quality the graphics chip can hold. Integrated Intel UHD 770 graphics now hold 60 fps over 25 seconds at 1440 × 900, at low quality and 70% resolution.
- [x] No freeze on first entering street view, on either graphics chip tested.
- [x] New checks for decks, transit, trees, furniture and imagery.
- [ ] Not tried on a real laptop or phone.

## 2026-12-29: restaurant menus

- [x] Menu and Website buttons on restaurants and on the buildings they are in: 58 menus, 71 websites.
- [x] 7 places marked as reported closed or moved, each with its source.
- [x] `npm run links` looks for dead links. 12 pages turn away automated visits and need opening by hand.
- [ ] 18 places have no working site of their own.

## 2026-12-29: menu icons and corner map

- [x] An icon appears within 18 m of a restaurant and opens its menu in a small window (a new tab on phones).
- [x] Corner map with street names, stations and restaurants, drawn from the model's own data. It replaces the plain phone map.
- [x] 3 more menus, on the restaurants' own Toast pages. 15 places still have no link.

## 2026-12-29: Zillow links

- [x] Each building's record links to Zillow: houses to their own page, all buildings to what is for sale around them.
- [ ] For-sale signs on the buildings. Needs a listings service with an account and key, and its terms read first.

## 2026-12-29: stage 5, skyline, clock, boats and ferries

- [x] Manhattan across the river: 3,771 mapped shapes in one draw call, a 0.5 MB file loaded last. Lit at night, hidden in fog.
- [x] The far shores and the river out to the horizon, so the model no longer ends in empty space.
- [x] The Colgate Clock, measured from lidar. Its hands follow the model's time.
- [x] 306 sailboats and motorboats at the mapped docks, and five under way.
- [x] Five ferries on mapped routes that dock, wait, back out and give way to each other.
- [x] Upper New York Bay is water. Its corner of the model was drawn as land.
- [x] 60 fps in every test view on an NVIDIA RTX A2000 at the high setting, and in five new views on Intel UHD 770 graphics at the low setting and 70% resolution, which the viewer picks there by itself.

## 2026-12-29: first flight

- [x] The first flight above 26 m froze for 2.5 s at the high setting, because the view then switched to a second version of every shader. It now uses one version at every height: 0.2 s. The low setting never had this freeze.

## 2026-12-29: riding the ferries and the Light Rail

- [x] Board at any Light Rail station or ferry landing the drawn routes serve, look around on the way, change place, skip ahead and get off. 18 rides, all tested from every stop, on a desktop and on three phone screen shapes.
- [x] The inside of a tram car, and railings on the ferries' upper deck.
- [x] Newport and Hoboken on the far shore, and water, shores and ferry routes on the corner map beyond the model.
- [x] The Liberty Landing ferry called twice in a row at Warren Street. It now calls once.
- [x] Ferries giving way now allow for how slowly boats speed up. In 24 simulated hours the closest two came was 32 m, and 25 m in 6 hours at the real frame rate.
- [ ] Hoboken Terminal is not drawn: OpenStreetMap has no height for it.

## 2026-12-29: history walk

- [x] Nine stops with stories, sources, doubts and five old pictures. Start at any of them, on a desktop or phone.
- [x] Dots on the ground, an arrow and a line on the corner map lead to the next stop. A test walks all 2,068 m.
- [x] The battle monument, measured by lidar.
- [x] Our Lady of Czestochowa is drawn as a stone church. It had taken the survey entry of the house next door.
- [ ] Not reviewed by a historian.

## 2026-12-30: waterfront fence and speed

- [x] A 4 ft iron fence around the Morris Canal Basin, 492 m, from local knowledge. It is solid on foot and by bike.
- [x] Shift is three times as fast on foot, by bike and with the jet pack, and the help line says so. On a phone, push the stick past its rim.

## 2026-12-30: street life

- [x] People walk the mapped sidewalks. Nine groups in ten in Paulus Hook have a dog, a stroller or a young child, from local knowledge.
- [x] The Lobster Garage has its garage door, a bar you can walk into and picnic tables out front.
- [x] The unused walker code from Open Brookline is gone, and with it a download of unused figures.
- [ ] The bar's real layout, the number of tables and the opening hours are not known.

## 2026-12-30: test block on Sussex Street

- [x] Between Washington and Greene: paving up to the houses, parked cars, stoop railings, walls with depth, livelier windows and trees in six shapes by species.
- [x] `?block=off` shows it as it was.
- [x] The ground no longer drops away under points that fall exactly on the seam between two pieces of paving.
- [x] Only the block uses the slower wall shader, and only at street level. Loading on a simulated slow phone takes about 15.3 s, against 13.6 s without the block.
- [x] The walls are rolled out to the rest of the area (see below). So are the paving, parked cars and tree shapes.

## 2026-12-30: delivery robots

- [x] Avride's sidewalk robots, from a resident's description and photograph. They share the walkers' sidewalks, wait at the curb and stop for you.
- [x] The Lobster Garage opens at 10, so it is open when the model starts.
- [ ] How many robots there really are, and when they run, is not known.

## 2026-12-30: assets

- [x] Every model, picture and texture made by others is listed with its source and license in `config/assets.json`, and checked.
- [x] The bench went from 5.6 MB to 0.4 MB and the street lamp from 2.9 MB to 0.3 MB, with no visible change.
- [ ] Six standing figures from Open Brookline (about 11 MB) are not used.
- [x] Photo textures tried on Sussex Street against the drawn walls. Brick, brownstone and stucco kept (129 KB). The sidewalk was dropped: too gravelly, and it did not match the strip along the curb.

## 2026-12-30: restaurants of Paulus Hook, first pass

- [x] A resident's corrections: Amelia's Bistro, Buddy's JC and Liberty Prime have closed, Viva Mexico Taqueria is My Mexico In Downtown, and Sky Thai is 62 Secret Kitchen. Bistro La Source, Speedy's and The Iron Monkey were already marked closed.
- [x] 87 Sussex added. It is not on OpenStreetMap.
- [x] Closed places no longer have a shop sign.
- [x] Mantra has gone and Shoo Loong Kan has its space. Yaso stays closed: it is not on the resident's own list either.
- [ ] Magnolia Bakery is due at 247 Washington Street in winter 2027.

## 2026-12-30: photo walls everywhere

- [x] Every wall has the photo brick, brownstone or stucco, wear, curtains and reflections at street level, not just Sussex Street.
- [x] Walls leave out relief and wear once they are too far away to show it, and railings are built only on stoops within about 60 m.
- [x] On a simulated slow phone, loading takes 14.9 and 15.3 s, against 17.1 and 16.4 s before. Drawing costs about 6% more on average at phone settings, and up to about half more at very large sizes on a computer.
- [ ] Not tried on a real phone.

## 2026-12-30: restaurants, second pass

- [x] A resident's list of 362 restaurants compared with the model: 60 are in the area. Names only were used, because the list was made from Google Places.
- [x] New tenants: Perquín (was Speedy's), Shoo Loong Kan (was Mantra), The Indian Tapas (was Pizza Pie La Cantina).
- [x] Added: Nigiri, South Lions, Muteki Ramen, &pizza, City Diner, Bistro La Source at 299 Marin, Ibby's Falafel, El Sazon De Las Americas and Grand Sichuan.
- [x] 31 Montgomery Street, which OpenStreetMap lacks, is drawn from its tax lot with a lidar height of 16.1 m, and carries City Diner's sign.
- [ ] Left out: food trucks, and Vu at the Hyatt, which the hotel's own site now seems to call The Exchange.

## 2026-12-30: ready to go public

- [x] No keys, personal details or local paths found in the files or this fork's history.
- [x] Jersey City's open data terms read: they allow reuse of the tree inventory with credit. Not confirmed with the city.
- [x] three.js, which is part of the build, added to the notices.
- [x] README rewritten for visitors. Corrections and notes open an issue on GitHub. Shared links have a preview picture.
- [x] `.github/workflows/publish.yml` publishes to GitHub Pages, only when started by hand. `npm run test:publish` rehearses it.
- [ ] Not published. The repository is public; the first publish is waiting at GitHub.
- [ ] Not tried on a real phone.
- [ ] Old versions of the screenshots make a full clone about 0.9 GB. `--depth 1` avoids it.

## 2026-12-30: the Sussex Street look everywhere

- [x] Paving up to the houses on every street, about 1,660 illustrative parked cars and trees shaped by species, in place of the one test block.
- [x] Parking tags from OpenStreetMap are read for the few streets that have them.
- [x] Distant cars use a plain shape. Loading on a simulated slow phone takes about 0.4 s longer than in the build before the photo walls (14.2 s against 13.8 s).

## 2026-12-30: Statue of Liberty

- [x] She stands in the harbor on her mapped pedestal, at her published size, with Liberty and Ellis Islands' buildings.
- [x] Her name shows on foot where there is a clear view. Tap it to look closer.

## 2026-12-30: 55 Hudson Street and Trader Joe's

- [x] The tower is drawn at its mapped 194 m instead of the 98 m it had reached when the lidar was flown.
- [x] Trader Joe's has a "Coming 2027" sign at street level, and its record says it is not open yet.
- [ ] Which part of the building the store is in is not known.
- [ ] When it opens, remove `opens` and `opensWhy` from its entry in `config/local_features.json`.

## 2026-12-30: light rail in cobblestones

- [x] The rails run flush through cobblestones from the bend west of Essex Street to just past Exchange Place, and Essex Street's roadway shares them.
- [x] Rails bend smoothly, carry on through the crosswalks, and are no longer hidden by the street. A made-up sidewalk between the two tracks is gone.
- [x] A few cars drive about, some of them on the Essex Street tracks. They stop for lights, trams, people and you; the lights now change. Both are illustrative.
- [x] Nine crossings where the simplified street lines had lost their shared point are joined again.
- [ ] What the track is paved with at the Marin Boulevard and Harborside stations is not known.

## 2026-12-30: 70 Greene Street from a resident's photograph

- [x] The tower is drawn at its full width: it had been a 135 m² sliver, because the lidar saw only the rim of its glass roof.
- [x] Brick base with cornices, green glass corner, metal boxes, blue glass tower and three-cornered balconies, as in the photograph.
- [x] 77 Hudson Street's tower has windows. It had been taken for a rooftop plant room.
- [ ] The Sussex Street and Hudson Street sides are not in the photograph.

## 2026-12-30: The Grand View, 61 Grand Street, from a resident's photograph

- [x] Corner tower with a pointed slate roof at its measured 21.0 m, slate slopes with vents and chimneys, arched windows and red doors.
- [x] It had been one flat block of 15.8 m with five storeys; the photograph shows four in the tower.
- [ ] The back and the courtyard are not in the photograph.

## 2026-12-30: Exchange Place plaza from a resident's photographs

- [x] The Katyn Memorial stands in its plaza, with its curved name wall and seats.
- [x] The PATH station has its metal panels, sloping glass, canopy, revolving doors and signs. It had been a brick block.
- [x] The plaza end of Exchange Place is closed to cars, as the map says. Parked cars had been drawn around the memorial.
- [ ] The tall light poles, flagpoles, flower beds and umbrellas on the plaza are not drawn.
- [ ] The other three sides of the station, and the elevator across the plaza, have not been photographed.

## 2026-12-30: roof of 138 Essex Street

- [x] One flat roof, level with the roof on its west side, from a resident's correction.
- [x] Teak over the whole roof and a 4-foot wall around the edge. You cannot walk through the wall.
- [x] An office of white stucco along the east side, from a resident's sketch: no windows, a glass door in the far short wall and another from the stairs near the street.
- [x] An L-shaped couch in the back corner across from the office door, a fire pit that glows after dark, an umbrella and ten potted plants. They are not solid: you can walk through them.
- [ ] The lidar shows lower parts at the front and back. They are not drawn.

## 2026-12-30: live PATH sign

- [x] A sign over the station doors with the next real trains, and the helper that feeds it. One reading of the feed serves everybody.
- [x] Put the helper online and set `departures` in `src/config.ts` (2026-12-31).
- [ ] Light Rail: NJ Transit's feed needs an account and a key, and whether it covers Light Rail is not confirmed.

## 2026-12-30: Light Rail riders

- [x] People walk to the platforms, wait, get on and off, and sit in the car with you. Tram doors open at stops.
- [x] Platforms slope down at both ends.

## 2026-12-30: local shops

- [x] ASM Smoke Shop, Alterations To Go and Hook Pharmacy on Washington Street, named by a resident. Sign colours and windows are illustrative.

## 2026-12-30: event boards

- [x] A big board of local events on the station billboard, and one for children at the playground in Paulus Hook Park. Tap either for the whole list, with links.
- [x] The first 17 events, each checked on its organizer's page on 2026-12-30.
- [ ] The list runs out on 2027-01-23 and is refreshed by hand.

## 2026-12-30: right now

- [x] A button that sets the model to the real date, time and weather, with a card for the day: the reading, sunrise and sunset, and events. Adding `#now=1` to the address opens it that way.
- [x] Trees follow the date and street lamps light the streets (see below).

## 2026-12-30: more businesses

- [x] 28 shops and offices a resident confirmed from an Overture Maps list, each with a sign, and the new name of the MORA museum.
- [ ] The rest of the Overture list, north of Montgomery Street and around Grove Street, has not been checked.

## 2026-12-30: parking

- [x] A button that colours the curbs: no parking by state law, permit zones from the city's list, and not known. Tap a curb for its rule.
- [ ] Only 5 hydrants are mapped. A resident is recording more.
- [ ] Street cleaning, meters, loading zones and stop signs are not known.

## 2026-12-30: seasons and street lamps

- [x] Trees are bare in winter, flower and come into leaf in spring, and turn in autumn, each kind in its own time.
- [x] Street lamps along the streets and paths, lit from dusk to dawn.
- [ ] Where the real lamps stand, and what they look like, is not known. A photo would settle the look.
- [ ] Lawns stay green in winter.

## 2026-12-30: weather, birds and squirrels

- [x] Light, steady and heavy rain and snow, wind that leans them and sways the trees, lightning, and snow on the ground under any sky. All can be set by hand and are kept in the address.
- [x] "Right now" follows the reading's strength, wind and thunder, and Central Park's daily snow depth.
- [x] People put up umbrellas in the rain.
- [x] Pigeons, gulls and squirrels, all illustrative.
- [ ] Streets are not shown plowed, and there is no sound.

## 2026-12-30: 15 Exchange Place from a resident's photograph

- [x] The plaza front: brick and stone, 10 floors, panels, arches, cornice, porch, and the Starbucks and Salad House signs in place.
- [x] Salad House added, with its menu.
- [ ] The other sides are drawn to match. Whether PNC Bank is still there is not known.

## 2026-12-31: phone layout

- [x] The speed and altitude on a phone stand below Parking and Right now instead of under them, and open cards no longer mix with the controls.

## 2026-12-31: Manhattan at night

- [x] The skyline after dark follows a resident's photograph: dark towers with lit office floors, scattered home windows, a few lit crowns, One World Trade Center's mast, lamps along the shore and their reflections in the river (all illustrative).
- [x] The moon, placed and shaped by the real date and time, and clouds at night.

## 2026-12-31: the pigs

- [x] The neighborhood's two potbellied pigs, out on leashes by day, each with its own person. Search for "pigs" to meet them. Their looks are made up until someone sends a photograph.

## 2026-12-31: lawns through the year

- [x] Lawns fade to straw in winter and green up in spring. Only grass is coloured now: paths, courts and the turf field are left as they are, and snow covers the grass fully.

## 2026-12-31: a quieter phone screen

- [x] The speed, street and height card is gone on phones. Its notices still show, such as how to take off from a roof. Computers keep the card.
- [x] Inspect and Leave a note are a slim column on the right edge. Held sideways, a phone keeps them in a row at the left.

## 2026-12-31: the railing along the whole waterfront

- [x] The iron railing by the basin now carries on round Morris Canal Peninsula Park, past the Colgate Clock and Exchange Place to the north edge of the area, and round the piers: 3.7 km more. It opens at gangways and paths, and every pier and ferry landing can still be reached on foot.

## 2026-12-31: Trader Joe's, 87 Sussex and the Sugar House from a resident's photographs

- [x] 55 Hudson Street: gray brick with tall framed windows, louvres, a blue glass tower with small vents, and Trader Joe's red sign at Greene and Sussex, where it really is. The "Coming 2027" sign on Hudson Street is gone; the record still says it is not open.
- [x] 87 Sussex: a brown timber front, double doors under the number and planters. It had been drawn in brick and 1.6 m too tall.
- [x] 81 Sussex Street next door: green boards, red doors, a small gable and the old pattern makers' lettering.
- [x] The Sugar House: brick piers, small-paned windows, metal panels, arches, and a penthouse with a cornice and a curved top.
- [x] New ways to describe a front: shopfronts, plain panes, rows of sashes, vents, brick relief, gables and curved tops, and old lettering that names no business.
- [ ] The sides that are not in the photographs.

## 2026-12-31: Windsor at Liberty House, its courtyard and pool

- [x] 115 Morris Street from a resident's photographs: brick wings, white balconies, pale siding and gables, and a sloping roof fitted to the lidar.
- [x] The courtyard above Essex Street: the pool and hot tub, raised beds, two flights of steps, the gate, railings and the oval sign. The gate is shut, but a jet pack can land by the pool or in it.
- [x] Jet packs land on sloping roofs, not on a flat one hidden below.
- [x] Street lamps look like the ones on Essex Street: a glass urn in curled iron ribs on a bell-shaped foot.
- [ ] The sides that are not in the photographs, and Windsor's other building at 100 Dudley Street.

## 2026-12-31: The Exchange Place waterfront, Washington Street and Sussex Street

From ten photographs by a resident.

- [x] The Light Horse Tavern and 201 to 209 Washington Street, 63 to 75 Sussex Street, and Windsor's Washington Street side: bays, stoops, fire escapes, cornices and shopfronts.
- [x] 15 Exchange Place: the water side, the clipped corner with NAYA, and both covered walkways, which you can walk through.
- [x] 70 and 90 Hudson Street in stone, with tall arches. 90 Hudson had been drawn as blue glass.
- [x] The boardwalk: concrete posts in the railing, lamps on some, seat walls, wave benches and the bronze hand.
- [x] The 9/11 memorial: the beams, the stone, three flagpoles and the steps. The stone shows the date and no names.
- [x] The pier: grey boards, umbrellas, lamps with two heads, both pavilions, and the playground with its tower and tube slide.
- [x] Two fire hydrants on Washington Street.
- [x] The boardwalk's paving: grey brick in a herringbone between bands of stone, from the 2025 aerial photo and a photograph. The bands stand at the posts.
- [x] All four beds of trees by the boardwalk, and the long one south of Morris Street, are raised behind granite walls, with heights from the lidar. The first two walls moved 0.3 m to where the lidar shows them.
- [ ] The artwork at the end of the pier.

## 2026-12-31: Windsor's second building

A resident says 100 Dudley Street looks the same as 115 Morris Street, and that every courtyard has the same way in.

- [x] 100 Dudley Street: the mirror image of 115 Morris Street, set on its own lidar roof, with gardens in both courtyards.
- [x] The same steps, gate and oval sign at all four courtyards.
- [x] The main entrances on Dudley and Morris Streets: a porch, steps and a ramp, measured from the lidar.
- [x] People on foot now allow for the whole time a crossing takes before stepping in front of a tram. At Harborside one was sometimes caught halfway.
- [ ] A photograph of 100 Dudley Street, to check it against.

## 2026-12-31: A Zillow icon on the home in front of you

- [x] Walk, ride or hover up to a home and look at it: an icon opens it on Zillow. A house opens its own page; an apartment building opens the map of what is for sale there. The Z key does the same.
- [x] One home at a time, after any menu icons, and none while you look along the street.
- [x] Named apartment buildings such as The Sugar House now open that map from their record too. Zillow would have picked one unit at random.

## 2026-12-31: 90 Hudson Street, from the street

- [x] The side with Sweetgreen is measured from a resident's photograph: 14 windows across, six rows under a row of tall arches, louvres, and big flat arches at street level with a doorway under the fourth. It had been drawn with twelve floors; there are nine.
- [x] Its twin, 70 Hudson, is corrected to match. The sides by the memorial have 16 windows and six arches, counted in an earlier photograph.
- [x] Walls can now have flatter arches (`low`, `basket`), heavy steel window frames (`steel`) and open porches (`porch`).
- [ ] Not seen yet: the corner to the right of Sweetgreen, left plain, and the street side of 70 Hudson.
