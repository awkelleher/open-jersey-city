# Realism: what we applied and what we skipped

Version 0.2 adds a realistic look to Open Brookline. The brief pointed to a set of posts on X about realistic three.js scenes. This note records which suggestions we applied, which we skipped, and why. The budget was a browser model of 13,703 buildings and 16,489 trees that still runs smoothly on an ordinary laptop. Anything costly is optional (behind the Quality setting) or skipped.

Honesty comes first. Everything below changes how the town *looks*. None of it adds data. Facade materials, colours, windows and porches are estimated illustrations drawn by documented rules (see `BASELINE.md` and `DATA_SOURCES.md`). The only appearance values taken from a public record are the roof colours and the ground texture, both from the MassGIS 2025 aerial imagery.

## Applied

| Suggestion (source) | What we did | Where |
|---|---|---|
| ACES filmic tone mapping (@aiuniqreate) | ACES filmic in the realistic look. Thematic views switch it off so legend colours stay exact. | `src/atmosphere.ts` |
| Image-based lighting from a sky (@aiuniqreate) | A procedural sky dome (zenith, horizon and sun glow, matched to weather and sun height) is rendered into a PMREM environment map that lights every PBR material. It is refreshed when weather or sun changes, not every frame. | `src/atmosphere.ts` |
| Soft shadows (@aiuniqreate) | PCF shadows with a blur radius. The shadow map size is set by the Quality setting (1024, 2048 or 4096) and the shadow box follows the view. | `src/atmosphere.ts`, `src/main.ts` |
| PBR materials and roughness variation (@aiuniqreate) | All realistic surfaces are `MeshStandardMaterial`. Roughness and metalness vary per surface: brick, clapboard, glass, roofs, asphalt and puddles. Puddles are glossy but not mirrors. | `src/buildings.ts`, `src/linear.ts`, `src/terrain.ts` |
| Emissive windows and signs (@aiuniqreate) | Windows light up after dusk. Which windows are lit is a hash per window (illustrative). Shopfronts glow more and have a coloured sign band. | `src/buildings.ts` |
| Atmospheric and exponential fog (@aiuniqreate, @buyitianzi, @LumioGames) | Exponential fog whose colour follows the sky horizon and whose density depends on weather, thinning with altitude so the jet pack can still see the town. | `src/atmosphere.ts` |
| Lighting and fog set the mood (@LumioGames) | Five weather presets (clear, cloudy, fog, rain, snow), each with its own sky, sun strength, ambient light, fog, surfaces and particles, plus golden hour and night. | `src/atmosphere.ts` |
| GPU particles (@aiuniqreate) | Rain streaks and snowflakes are single draw calls, animated in the vertex shader around the camera. Particle count is set by Quality (3,000, 8,000 or 14,000). | `src/atmosphere.ts` |
| Wet roads and rain spray (@alvinguagua) | In rain, roads darken and patches turn into glossy puddles (low roughness) that pick up the sky light, and building surfaces darken. We did not add spray. | `src/linear.ts`, `src/buildings.ts` |
| Bloom (@aiuniqreate, @vib3coded) | `UnrealBloomPass` + `OutputPass` in an `EffectComposer`, on the High quality setting only, tuned so only lit windows, headlights and the sun glow bloom. | `src/atmosphere.ts` |
| Interior mapping (@c0deConstructor, @prettierweb on Open Cambridge) | Each window shows a ray-traced box room behind the glass, computed in the facade shader with no textures. Shop windows layer a locally painted display behind the glass. Off on Low quality. The rooms are illustrative. | `src/buildings.ts` |
| Roof clutter and lit windows (@Realjacksnow) | Chimneys on pitched houses and rooftop units on flat roofs (instanced, illustrative), stacked porches on triple-deckers, lit windows at night. These did more for the look than wall texture, as the post said. | `src/buildings.ts` |
| Layered procedural detail (@buyitianzi) | Clapboard, shingle, brick, stone, stucco, half-timber, concrete and glass patterns, plus window frames, sills, cornices, foundations and sign bands, all in one shader. Fine detail fades with distance (by screen-space derivative) to avoid shimmering. | `src/buildings.ts` |
| Real proportions (@aiuniqreate) | Window rows follow the recorded storey count. Pitched roofs keep the measured height as the ridge, so the eaves sit lower. Party walls between attached buildings get no windows. | `src/buildings.ts` |
| Custom sky menu (@prettierweb on Open Cambridge) | A weather selector, plus month, weekday and a 24-hour time slider driving the real sun position. | `index.html`, `src/main.ts` |

## Skipped or partly applied

| Suggestion (source) | Decision | Why |
|---|---|---|
| Planar reflections for wet roads (@aiuniqreate, @alvinguagua) | Skipped | A planar reflection renders the whole scene a second time from a mirrored camera. With about 5 million triangles that would halve the frame rate, and streets are not one flat plane on Brookline's hills. Glossy puddles lit by the environment map give most of the effect at almost no cost. |
| GTAO / SSAO (@vib3coded) | Skipped | Screen-space ambient occlusion adds several full-screen passes at 2x pixel ratio, on top of bloom, and tends to leave halos around thin shapes such as tree trunks. We did not try it in this release. Soft shadows plus hemisphere and sky light already separate the blocks. It could return later as a High-only option. |
| Volumetrics and god rays (@jgrebski) | Skipped | Too costly for a town-wide scene and visually misleading: they would suggest atmospheric detail we do not model. Fog and the sky glow carry the mood. |
| Bevels and better silhouettes (@aiuniqreate) | Partly | Footprints are the Town's polygons and are drawn as they are. We added roof forms, parapets, cornices and porches to break up the boxes, but no bevelled edges: they would multiply the vertex count across 13,703 buildings for little gain at street distance. |
| Rain spray behind cars (@alvinguagua) | Skipped | Nice to have; the rain particles and wet surfaces already read as rain. |
| Lidar hills (@prettierweb on Open Cambridge) | Skipped | The 2021 lidar point cloud is very large. The terrain stays the 10 m USGS grid from v0.1. |
| Canvas facade textures (Open Cambridge) | Partial | Wall materials are procedural. Six generic signs and displays share a locally generated canvas atlas. |

## v0.3 fixes after review

| Finding | What changed | Where |
|---|---|---|
| Brick and clapboard detail vanished 10–20 m away | Pattern fades now depend on the pattern period per axis (Nyquist), not one global distance, so courses stay visible until they would actually alias. Mortar joints are antialiased, and a faint large-scale weathering term keeps walls from going flat far away. | `src/buildings.ts` |
| Daytime windows read as flat grey | Glass now has a Fresnel sky reflection (stronger at grazing angles, tinted by the sky colour) over a slightly brighter interior. | `src/buildings.ts` |
| Porch slabs and roofs had no undersides; chimneys outside footprints | Porch boxes emit bottom faces, with railings, a foundation skirt and steps. Chimneys must sit inside their own footprint or are skipped. | `src/buildings.ts` |
| Roof clutter claimed to be distance-culled but was not | Chimneys and rooftop units are now built per 600 m chunk and hidden beyond about 700 m (more when the camera is high) or above 1,200 m. The screenshot suite checks this. | `src/buildings.ts` |
| Cars were boxes | Traffic and the player car share one model: rounded sections swept along the wheelbase, a curved glass cabin, bumpers and wheel arches. Traffic instances share paint, trim, front and rear lamps, and a contact shadow across five draws. | `src/ride.ts`, `src/traffic.ts` |
| Blocky cyclist | Capsule torso and limbs, helmet, a turning crank and legs solved with two-bone IK to the pedals. | `src/ride.ts` |
| Tree crowns blocked the chase and street cameras | Crown clearance, masked curved leaf clusters and a street-level clearance check keep the travel lanes open. | `src/trees.ts`, `src/main.ts` |
| Daytime bloom blew out crosswalks | The bloom threshold is now 1.2 (above any lit daytime surface), with strength rising only at night; the sun glow was narrowed. | `src/atmosphere.ts` |
| Parks & water toggle did nothing in the realistic look | The aerial ground now samples an overlay with park and water tint, outlines and the town line, repainted by the toggle. | `src/terrain.ts` |

## Street-level follow-up

The current tree renderer replaces the v0.3 dither with camera clearance and alpha-tested leaf sprays. Walking and ground rides draw trees within 650 m and add forks within 155 m. The atlas retains inventory instance indices for picking. Facade trim is instanced within 95 m. Glazing uses procedural reflections and warm displays. Pavement relief comes from a shared procedural wear texture and shader derivatives.

Cars now have tapered cabins and two profiles. Stopped transit models are illustrative. See `BASELINE.md` for placement rules. Porch railings and pedestrians remain simplified.

## Quality setting

| | Low | Medium | High (default) |
|---|---|---|---|
| Pixel ratio cap | 1 | 1.5 | 2 |
| Shadow map | 1024 | 2048 | 4096 |
| Rain and snow particles | 3,000 | 8,000 | 14,000 |
| Interior rooms behind windows | off | on | on |
| Bloom | off | off | on |
| Traffic cap | 180 | 450 | 800 |

Porches and roof clutter are shown only near the camera in every quality level (per 600 m chunk; checked by `npm run screenshots`). Bloom threshold 1.2, strength 0.06 by day rising to about 0.6 at night. Thematic views and x-ray switch all of this off and use the v0.1 flat look, so the data colours stay readable.
