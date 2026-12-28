# Construction signs for Open Brookline

Use [construction_sites.json](construction_sites.json) as a **December 26, 2026 snapshot**. It has 133 site records. The default view would show **12 prominent signs**. A separate permit layer makes the other 117 eligible markers available nearby. Four research records stay hidden. If the viewer promises physical construction only, show just the two confirmed projects.

## What gets a sign

| Display | Evidence and wording | Sites |
|---|---|---|
| Primary · under construction | “Under construction” with the dated public source | John R. Pierce School and The Bartlett at 45 Bartlett Crescent |
| Primary · active permit | “Building permit issued” with the permit number. Use “Plans call for…” or “Permitted work” in the detail card. | Fire Station 1 at 140 Washington, the clubhouse at 191 Clyde, former school at 2 Clark, Allandale Farm at 282 Newton, homes at 320 Woodland, 33 Meadowbrook, 43 Fairgreen, 47 University and 71 Green, and the transfer station at 815 Newton |
| Secondary · active permit | Smaller clickable markers on the optional permit layer. Include routine repairs and interior work. | 117 sites, including window, roof and bathroom work. Avoid giant construction signs over homes for minor repairs. |
| Off | No construction sign. A separate planning layer could explain a proposal. | Waldo–Durgin, 26 Pleasant, 1299 Beacon and Eleven80 |

The permit rows represent 135 building records at 127 street addresses. “Active permit” means the portal showed Issued and the review found no conflicting closure for that work. It does not guarantee legal validity or construction in progress. Show the checked date on every card. The 71 Green permit is older and has a fire-approval caveat. Keep that note visible. Recheck older permits before enabling them in a live map.

## Record contract

| Fields | Meaning |
|---|---|
| `id`, `name`, `address`, `parcel_id` | Stable site slug within this layer, readable label, filing or project address and Town land parcel containing the anchor. Use the slug as the marker key. |
| `lon`, `lat`, `x`, `y` | WGS84 decimal degrees and local metres east and north. No height in this dataset. |
| `status` | One of `under construction`, `active permit`, `approved not started`, `proposed`, `unknown`. These describe evidence at the snapshot. |
| `description`, `notes` | Plain-language scope and caveats. Use “Details not found in public data” for future records lacking scope. Do not infer storeys or unit counts from neighboring geometry. |
| `source_name`, `source_url`, `source_date`, `snapshot_date` | Primary evidence, source or snapshot date, and last check, in YYYY-MM-DD format. A permit source date is the observation date. |
| `record_id`, `record_type`, `record_status`, `record_created`, `expiration_date` | Present for a permit or certificate source. Null expiry means unavailable. Created is not an issue date. |
| `additional_sources[]` | Supporting evidence with the same source fields and any applicable record fields. Keep additional permits on the same card. |
| `confidence`, `located_by`, `display` | High for direct project or exclusion evidence, medium for permit-based activity inference. Confidence describes the classification, not survey precision. Display is primary, secondary or off. |

## Placement and interaction

1. Filter by status **and** display. Hide expired permits. If a source check is stale, refresh or show an explicitly dated archive. Never promote a parcel or footprint code by itself.
2. Use the viewer’s existing projection from `scripts/lib/geo.mjs`. Its origin is 42.3245° N, 71.1405° W. East maps to X, north to negative Z. The JSON field `y` is northing. Sample ground height at the site, then place the sign above the higher of the local roof and ground. Roof elevation must use the same vertical datum as the scene. Cleared Waldo parcels illustrate why old meshes cannot establish activity.
3. Keep one anchor per site. At 33 Saint Paul and 563 Washington, the coordinates follow the work entrance named in the permit. Multiple addresses can share land, as at 50 and 60 Longwood. For the farm, transfer station, park shed and sublots, use an address-level pin and leader line until detailed site geometry is available. A pin does not establish an excavation location.
4. Use a billboard sprite or accessible CSS2D button with a short label, distinct icon and status text. Keep approximately 6 m clearance over the roof or 10 m above bare ground, then cap projected size. Cluster nearby markers in screen space, especially 1083 and 1085 Beacon. Prioritize confirmed construction when labels overlap. Support tap, keyboard activation, Escape and returning focus.
5. Show description, status, caveat, checked date, linked source and copyable record number on click. An Accela deep link may prompt a browser check. Offer the [Building search](https://aca-prod.accela.com/BROOKLINE/Cap/CapHome.aspx?module=Building&TabName=Building) as fallback. Use plain text for record content. Do not display applicants, unit numbers or contractor contacts.

Illustrative placement using viewer-provided ground and roof functions, with an explicit snapshot date for reproducibility.

```js
function markerFor(site, showAllPermits, asOf, terrainY, roofTopY) {
  if (!['under construction', 'active permit'].includes(site.status)) return null
  if (site.display !== 'primary' && !(showAllPermits && site.display === 'secondary')) return null
  if (site.expiration_date && site.expiration_date < asOf) return null
  const x = site.x, z = -site.y
  const ground = terrainY(x, z)
  if (!Number.isFinite(ground)) return null
  const top = roofTopY(x, z)
  const y = Math.max(ground + 10, Number.isFinite(top) ? top + 6 : ground + 10)
  return { id: site.id, position: [x, y, z],
    label: site.status === 'under construction' ? 'Under construction' : 'Building permit issued' }
}
```

Check updates against [SOURCES.md](SOURCES.md). A later sign-off should retire the matching scope, leaving unrelated active work on the same parcel intact. No viewer files were changed or tested in this research run.
