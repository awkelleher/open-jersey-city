# Baseline and rules

How values are produced when they are not simply copied from a source.

## Building heights

1. **Ground** is the median of lidar ground returns 1 to 12 m outside the footprint.
2. **Height** is the 99th percentile of roof returns minus ground. Below 30 m the 95th percentile is used, because chimneys and vents dominate the top 1% of a small roof.
3. **Steps** come from areas of similar roof height of at least 30 m², at least 3 m apart. Each separate roof keeps its own height.
4. Without enough roof returns, the OpenStreetMap height tag is used, then storeys × 4.23 m, then one storey. The last two are *estimated*. 4.23 m is the median measured height per tagged storey in this area. Only the one-storey default is in use now, on 15 buildings.
5. A step under a tower that OpenStreetMap maps as its own part ignores returns below half that tower's roof. Lidar sees past some glass roofs.

Buildings that cross the edge of the area are drawn whole. Outlines nested in another outline, tagged underground, or under 4 m² are omitted. `public/data/meta.json` lists them.

## Towers the lidar missed

The survey has almost no returns from the roofs of the two Vantage towers at 155 Marin Boulevard, so a plain measurement gave 20.6 m. The 2025 state aerial shows both.

- **Tower One**: outline and 134 m height from OpenStreetMap.
- **Tower Two**: published height of 134.1 m, outline traced by eye from the aerial. 37 stray returns at 138 to 139 m support it.

Both are *estimated* and flagged for review. They are entered in `lidarGaps` in `config/area.json`. Every footprint was then scanned for holes in the lidar and for returns well above the drawn roof, and heights were compared with storey counts in OpenStreetMap and tax records. No other missed tower was found.

## Address search

An OpenStreetMap address point opens the building outline it falls in, or else the tax lot it falls in. The point itself does not say which building it belongs to, so this link is by position. "St." and "Plz" at the end of an address are written out.

## Height check

All values in metres. An asterisk marks a height the published list itself estimates from floor count.

| Building | Model | Published | Error | Note |
|---|---:|---:|---:|---|
| 99 Hudson Street | 269.3 | 271.0 | −0.6% |  |
| 30 Hudson Street | 238.0 | 238.1 | 0.0% |  |
| Sable (Jersey City Urby) | 216.8 | 213.5 | +1.5% |  |
| 55 Hudson | 97.6 | 197.8 | −50.7% | Under construction when the lidar was flown. |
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

Width comes from the OpenStreetMap width tag, or an *estimate* from class and lanes. Where sidewalks are mapped on both sides, the drawn street is narrowed to the gap between them. It is never widened.

## Use and year built

Use comes from the OpenStreetMap building tag, then the tax class. Class 15F covers both institutions and tax-abated towers, so it gives no use. Year built comes from OpenStreetMap, then the tax lot.

## Illustrative

Weather and sunlight colours. The sun's position is calculated.
