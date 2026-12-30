# corrections/

Community corrections are applied on top of the public baseline at bake time (`npm run bake`). Every file here is a JSON document with a `corrections` array (schema: [`schema.json`](schema.json)). Files are applied in alphabetical order; within a file, in array order. Later corrections win.

## Required fields

| Field | Meaning |
|---|---|
| `id` | Unique id, `c-YYYYMMDD-short-slug` |
| `target` | Feature id from the viewer inspector, e.g. `bldg-w259686624`, `parcel-14502-12`, `osm-way-123` |
| `set` | The corrected fields (see below). Include only what you are changing. |
| `source` | How you know: site visit, photo, permit, assessor card, atlas, article… |
| `date` | `YYYY-MM-DD`: when you observed it or consulted the source |

## Optional fields

- `method`: one of `field-observation`, `photo`, `documentary`, `permit`, `measurement`, `local-knowledge`.
- `sourceUrl`: a link to the source.
- `photo`: `evidence/…` path or URL.
- `evidence`: an `evidence/…` record.
- `contributor`: your name or handle.
- `note`: anything else.

## Editable fields per layer

| Layer (id prefix) | Field in `set` | Type | Sets |
|---|---|---|---|
| Buildings (`bldg-`) | `name` | text | display name |
| | `height_m` | number | height in metres (provenance becomes *verified*) |
| | `stories` | number | storey count |
| | `address` | text | |
| | `use` | text | |
| | `year_built` | number | |
| | `facade_material` | text | main wall material: clapboard (or siding, wood), shingle, brick, stone, stucco, concrete, glass or metal. Free text is matched to one of these, e.g. "red brick" or "vinyl siding" |
| | `facade_colour` | text | main wall colour as `#rrggbb` |
| | `roof_shape` | text | flat, gabled, hipped, gambrel, mansard, pyramidal or skillion ("gable front" and "hip" also work) |
| | `roof_colour` | text | roof colour as `#rrggbb` |
| | `storefront_name` | text | |
| | `historic_note` | text | short note, cite the source |
| Parcels (`parcel-`) | `address`, `historic_note`, `note` | text | |
| Trees (`tree-`) | `common_name`, `scientific_name`, `condition` | text | |
| | `dbh_in`, `planted` | number | DBH in inches at 4.5 ft; planting year |
| | `note` | text | |
| Streets (`osm-way-`) | `name`, `bike`, `surface`, `note` | text | |
| | `width_m` | number | |
| Stops (`stop-`) | `name`, `note` | text | |
| | `wheelchair` | boolean | |
| Places (`osm-node-`, `local-`) | `name`, `address`, `website`, `note` | text | a new name also stays findable under the old one |
| | `closed` | text | what happened, e.g. "Closed". Takes down the sign and the menu link |

Street corrections are also worth contributing upstream to OpenStreetMap, which is where the street data comes from.

## What happens on bake

`scripts/lib/corrections.mjs` validates each correction and applies the fields. It then:

- keeps the original value under `baseline`;
- sets `verified: true`;
- attaches a `corrections[]` record with your source.

Everything applied is listed in `public/data/corrections_applied.json`. `npm run verify` fails if a correction is malformed, targets a feature that doesn't exist, or references a missing evidence file.

A restaurant's website and menu are in `config/food_links.json`, not here. A business that is not on the map at all goes under `places` in `config/local_features.json`.

### Facade and roof corrections

Facades are not drawn yet. A correction with `facade_material`, `facade_colour`, `roof_shape` or `roof_colour` replaces the rule for that building. The inspector then shows "Facade: verified" and quotes your value. A photo you took from the street is the best evidence for these fields.
