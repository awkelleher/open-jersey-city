"""Measure building heights and terrain from USGS lidar.

Reads   data/raw/lidar/*.laz, data/raw/dem/*.tif, data/raw/osm_buildings.json,
        data/raw/parcels.geojson (lots of the buildings OpenStreetMap lacks)
Writes  data/derived/building_heights.json  (committed: heights, tiers, quality)
        data/derived/terrain.json           (committed: terrain grid)

Method, per OpenStreetMap footprint:
  ground  median of lidar ground returns (class 2) in a 1-12 m ring around it
  roof    building returns (class 6) inside the footprint, shrunk by 0.45 m
  height  99th percentile of roof returns minus ground when that is 30 m or
          more, otherwise the 95th percentile (chimneys and vents dominate the
          top 1% of a small roof)
  tiers   roof returns are gridded at 1 m (unclassified returns fill cells
          the survey's building class misses); areas of similar height become
          stacked steps, so a tower on a podium is not drawn as one block.
          Each separate roof is the 95th percentile of its own returns; the
          highest one carries the building height.
Lidar is in US survey feet; everything written out is metres.
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from common import AREA, DERIVED, FT, RAW, ROOT, project, unproject

CACHE = RAW / 'lidar' / 'points.npy'
TALL = 30            # m, where the height percentile changes
MIN_STEP = 3.0       # m, smallest height difference kept as a tier
MAX_TIERS = 6
MIN_TIER_AREA = 30   # m2


def to_lidar():
    from pyproj import Transformer
    return Transformer.from_crs(4326, AREA['sources']['lidar']['crs'], always_xy=True)


def read_tile(args):
    """Class, and local metres x, y, z, for one tile's points in the area."""
    import laspy
    from pyproj import Transformer
    path, box = args
    inv = Transformer.from_crs(AREA['sources']['lidar']['crs'], 4326, always_xy=True)
    out = []
    with laspy.open(path) as f:
        assert f.header.parse_crs() is None or 'foot' in str(f.header.parse_crs().axis_info[0].unit_name).lower()
        for c in f.chunk_iterator(4_000_000):
            x, y = np.asarray(c.x), np.asarray(c.y)
            k = np.asarray(c.classification)
            m = (x > box[0]) & (y > box[1]) & (x < box[2]) & (y < box[3]) & ((k == 1) | (k == 2) | (k == 6))
            if m.any():
                lon, lat = inv.transform(x[m], y[m])
                px, py = project(lon, lat)
                out.append(np.column_stack([px, py, np.asarray(c.z)[m] * FT, k[m]]).astype(np.float32))
    return np.concatenate(out) if out else np.zeros((0, 4), np.float32)


def load_points():
    if CACHE.exists():
        return np.load(CACHE)
    b = AREA['bbox']
    xs, ys = to_lidar().transform([b['west'], b['east'], b['west'], b['east']], [b['south'], b['south'], b['north'], b['north']])
    pad = 150 / FT  # whole buildings that cross the edge
    box = (min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad)
    tiles = [(str(RAW / 'lidar' / f'{t}.laz'), box) for t in AREA['sources']['lidar']['tiles']]
    with ProcessPoolExecutor(min(4, len(tiles))) as ex:
        pts = np.concatenate(list(ex.map(read_tile, tiles)))
    pts = pts[np.argsort(pts[:, 0])]
    np.save(CACHE, pts)
    return pts


def footprint(e):
    from shapely.geometry import Polygon
    from shapely.ops import polygonize, unary_union
    from shapely.geometry import LineString

    def line(g):
        return [project(p['lon'], p['lat']) for p in g]
    if e['type'] == 'way':
        g = line(e.get('geometry', []))
        return Polygon(g).buffer(0) if len(g) >= 4 else None

    def area(role):
        lines = [LineString(line(m['geometry'])) for m in e['members'] if m['type'] == 'way' and (m.get('role') or 'outer') == role and len(m.get('geometry', [])) > 1]
        return unary_union(list(polygonize(unary_union(lines)))) if lines else None
    outer, inner = area('outer'), area('inner')
    return outer.difference(inner) if outer and inner else outer


def tiers(g, x, y, h, cls, top, parts=()):
    """Steps above the lowest roof: [{h, rings}], each stacked on the one below."""
    import shapely
    from rasterio.features import shapes
    from rasterio.transform import from_origin
    from scipy import ndimage as nd
    from shapely.geometry import shape
    x0, y0, x1, y1 = g.bounds
    x0, y1 = np.floor(x0) - 2, np.ceil(y1) + 2
    w, n = int(np.ceil(x1) + 2 - x0), int(y1 - np.floor(y0) + 2)
    j, i = (x - x0).astype(int), (y1 - y).astype(int)
    def highest(m):
        a = np.full((n, w), -1.0)
        np.maximum.at(a, (i[m], j[m]), h[m])
        return a
    # Some roofs have holes in the building class. Unclassified returns fill those cells only.
    grid = highest(cls == 6)
    grid = np.where(grid >= 0, grid, highest(cls != 6))
    ii, jj = np.mgrid[0:n, 0:w]
    inside = shapely.contains_xy(g, x0 + jj + .5, y1 - ii - .5)
    # Lidar drops out on some tower roofs and sees past them. Inside a tower mapped in
    # OpenStreetMap, returns below half its own measured roof are gaps, not terraces.
    for shape_, roof_h in parts:
        grid[shapely.contains_xy(shape_, x0 + jj + .5, y1 - ii - .5) & (grid < roof_h / 2)] = -1
    known = grid >= 0
    if (known & inside).sum() < 40:
        return []
    # fill cells without a return from the nearest one, then drop small rooftop clutter
    near = nd.distance_transform_edt(~known, return_distances=False, return_indices=True)
    grid = nd.median_filter(grid[tuple(near)], 5)
    cells = np.sort(grid[inside])
    # Group cell heights wherever the sorted list jumps, or a group grows too tall.
    span = max(MIN_STEP, top * .06)
    groups = [[cells[0]]]
    for v in cells[1:]:
        if v - groups[-1][0] > span:
            groups.append([v])
        else:
            groups[-1].append(v)
    # A group must cover a real area, or it joins its nearest neighbour.
    need = max(MIN_TIER_AREA, .02 * len(cells))
    while len(groups) > 1:
        k = min(range(len(groups)), key=lambda q: len(groups[q]))
        if len(groups[k]) >= need and len(groups) <= MAX_TIERS:
            break
        mid = np.median(groups[k])
        side = min((q for q in (k - 1, k + 1) if 0 <= q < len(groups)), key=lambda q: abs(np.median(groups[q]) - mid))
        a, b = sorted((k, side))
        groups[a:b + 1] = [groups[a] + groups[b]]
    levels = [float(np.percentile(v, 75)) for v in groups]
    base = levels[0] if levels[0] >= 2.5 else 0.0  # an outline can include open ground
    steps, kept = [], base  # (cut height, level) for each step worth drawing
    for q in range(1, len(groups)):
        if levels[q] - kept >= MIN_STEP:
            steps.append((groups[q - 1][-1] + groups[q][0]) / 2)
            kept = levels[q]
    regions = []
    for cut in steps:
        mask = nd.binary_opening(grid >= cut, iterations=1)
        parts = [shape(s) for s, v in shapes(mask.astype(np.uint8), mask=mask, transform=from_origin(x0, y1, 1, 1)) if v]
        region = shapely.unary_union(parts).simplify(1.3).buffer(0).intersection(g)
        regions.append([p.simplify(.4) for p in getattr(region, 'geoms', [region]) if p.geom_type == 'Polygon' and p.area >= MIN_TIER_AREA])
    out, tops = [], []

    def stack(q, p, z0):
        above = [r for r in (regions[q + 1] if q + 1 < len(regions) else []) if r.intersection(p).area > .5 * r.area]
        ledge = p.difference(shapely.unary_union(above).buffer(1)) if above else p
        # A sliver around the next step is facade noise, not a terrace.
        real = ledge.buffer(-1.5).area >= MIN_TIER_AREA
        on = shapely.contains_xy(ledge.buffer(-.5), x, y) if real else np.zeros(len(x), bool)
        if on.sum() >= 15:
            # a step with nothing above it is a roof in its own right, so neighbouring towers keep their own heights
            z = round(max(float(np.percentile(h[on], 75 if above else 95)), steps[q]), 1)
            holes = [r for r in p.interiors if shapely.Polygon(r).area > MIN_TIER_AREA]
            rings = [[round(float(c), 1) for pt in r.coords[:-1] for c in pt] for r in [p.exterior, *holes]]
            out.append({'z0': z0, 'h': z, 'rings': rings})
            if not above:
                tops.append(out[-1])
            z0 = z
        for r in above:
            stack(q + 1, r, z0)
    for p in regions[0] if regions else []:
        stack(0, p, round(base, 1))
    if not out or not tops:
        return []
    max(tops, key=lambda t: t['h'])['h'] = round(top, 1)
    for t in out:
        t['h'] = min(t['h'], round(top, 1))
    out = [t for t in out if t['h'] - t['z0'] >= .5]
    return [{'z0': 0, 'h': round(base, 1)}, *out]


def measure(pts, e, parts=()):
    import shapely
    g = footprint(e)
    if g is None or g.is_empty or g.area < 4:
        return None

    def near(shape):
        x0, y0, x1, y1 = shape.bounds
        a, b = np.searchsorted(pts[:, 0], [x0, x1])
        p = pts[a:b]
        p = p[(p[:, 1] >= y0) & (p[:, 1] <= y1)]
        return p[shapely.contains_xy(shape, p[:, 0], p[:, 1])]
    ring = near(g.buffer(12).difference(g.buffer(1)))
    gz = ring[ring[:, 3] == 2][:, 2]
    core = g.buffer(-.45)
    roof = near(core if core.area > 0 else g)
    inside = int((roof[:, 3] == 2).sum())
    shell = roof
    roof = roof[roof[:, 3] == 6]
    rec = {'area': round(g.area, 1), 'roofPoints': len(roof), 'groundPoints': len(gz), 'groundInside': inside}
    if len(gz) >= 10:
        rec['ground'] = round(float(np.median(gz)), 2)
    if len(roof) < 20 or len(gz) < 10:
        return rec
    h = roof[:, 2] - np.median(gz)
    p50, p95, p99 = np.percentile(h, [50, 95, 99])
    top = float(p99 if p99 >= TALL else p95)
    rec.update(p50=round(float(p50), 1), p95=round(float(p95), 1), p99=round(float(p99), 1), max=round(float(h.max()), 1),
               h=round(top, 1), percentile=99 if p99 >= TALL else 95)
    if top > 6 and g.area > 120:
        # Nothing above the highest roof return: that would be a crane, a bird or a mast.
        z = shell[:, 2] - np.median(gz)
        keep = (z > 0) & (z <= h.max())
        t = tiers(g, shell[keep, 0].astype(float), shell[keep, 1].astype(float), z[keep], shell[keep, 3], top, parts)
        if t:
            rec['tiers'] = t
    return rec


def measure_cached(job):
    return measure(np.load(CACHE, mmap_mode='r'), *job)


def lot_buildings():
    """Buildings missing from OpenStreetMap, listed in config/local_features.json, as outlines of their tax lots."""
    ids = [b['lot'].removeprefix('parcel-') for b in json.loads((ROOT / 'config' / 'local_features.json').read_text(encoding='utf-8'))['buildings']]
    out = []
    for f in json.loads((RAW / 'parcels.geojson').read_text(encoding='utf-8'))['features']:
        key, g = f"{f['properties']['PCLBLOCK']}-{f['properties']['PCLLOT']}", f['geometry']
        if key in ids and g['type'] == 'Polygon' and not any(e['id'] == key for e in out):
            out.append({'type': 'way', 'key': 'lot', 'id': key, 'tags': {'building': 'yes'}, 'geometry': [{'lon': p[0], 'lat': p[1]} for p in g['coordinates'][0]]})
    assert len(out) == len(ids), 'a lot in config/local_features.json has no simple outline'
    return out


def buildings():
    pts = load_points()
    doc = json.loads((RAW / 'osm_buildings.json').read_text(encoding='utf-8'))
    whole = [e for e in doc['elements'] if 'building' in e['tags']] + lot_buildings()
    pieces = [e for e in doc['elements'] if 'building' not in e['tags']]
    out, parts = {}, {}
    with ProcessPoolExecutor(6) as ex:
        towers = []
        for e, rec in zip(pieces, ex.map(measure_cached, [(e,) for e in pieces], chunksize=4)):
            if not rec or 'h' not in rec:
                continue
            towers.append((footprint(e), rec['h']))
            if 'name' in e['tags'] or 'addr:housenumber' in e['tags']:
                # named towers that OpenStreetMap maps as parts of a larger outline
                parts[f"{e['type']}/{e['id']}"] = {k: rec[k] for k in ('h', 'percentile', 'ground', 'area', 'max')}
        jobs = []
        for e in whole:
            g = footprint(e)
            jobs.append((e, [t for t in towers if g is not None and t[0].intersects(g)]))
        for e, rec in zip(whole, ex.map(measure_cached, jobs, chunksize=12)):
            if rec:
                out[f"{e.get('key', e['type'])}/{e['id']}"] = rec
    src = AREA['sources']['lidar']
    DERIVED.mkdir(parents=True, exist_ok=True)
    (DERIVED / 'building_heights.json').write_text(json.dumps({
        'source': f"USGS 3DEP lidar {src['project']}", 'flown': src['flown'], 'url': src['url'], 'tiles': src['tiles'],
        'osmSnapshot': doc['_source']['fetched'][:10], 'units': 'metres above local ground', 'verticalDatum': 'NAVD88 (Geoid18)',
        'points': len(pts), 'buildings': out, 'parts': parts}, separators=(',', ':')) + '\n', encoding='utf-8')
    ok = [b for b in out.values() if 'h' in b]
    print(f"buildings: {len(out)}, measured {len(ok)}, tiered {sum('tiers' in b for b in ok)}, from {len(pts):,} returns")


def terrain():
    import rasterio
    from pyproj import Transformer
    from rasterio.windows import from_bounds
    from scipy import ndimage as nd
    b, m, cell = AREA['bbox'], AREA['contextMargin'], AREA['terrainCell']
    x0, y0 = project(b['west'], b['south'])
    x1, y1 = project(b['east'], b['north'])
    gx, gy = np.floor((x0 - m) / cell) * cell, np.floor((y0 - m) / cell) * cell
    w, h = int(np.ceil((x1 + m - gx) / cell)) + 1, int(np.ceil((y1 + m - gy) / cell)) + 1
    xs, ys = np.meshgrid(gx + np.arange(w) * cell, gy + np.arange(h) * cell)
    e, n = Transformer.from_crs(4326, AREA['sources']['dem']['crs'], always_xy=True).transform(*unproject(xs, ys))
    path = RAW / 'dem' / AREA['sources']['dem']['url'].rsplit('/', 1)[1]
    with rasterio.open(path) as d:
        win = from_bounds(e.min() - 9, n.min() - 9, e.max() + 9, n.max() + 9, d.transform).round_offsets().round_lengths()
        a = d.read(1, window=win, boundless=True, fill_value=d.nodata).astype(float)
        t = d.window_transform(win)
        a[(a == d.nodata) | (a < -100)] = np.nan
    missing = np.isnan(a).mean()
    if missing:
        a = a[tuple(nd.distance_transform_edt(np.isnan(a), return_distances=False, return_indices=True))]
    # average over one grid cell so kerbs and single points do not alias
    a = nd.uniform_filter(a, cell)
    z = nd.map_coordinates(a, [(n - t.f) / t.e - .5, (e - t.c) / t.a - .5], order=1, mode='nearest')
    (DERIVED / 'terrain.json').write_text(json.dumps({
        'source': 'USGS 3DEP 1 m digital elevation model, NJ_NE6County_B23', 'url': AREA['sources']['dem']['url'],
        'cell': cell, 'x0': float(gx), 'y0': float(gy), 'w': w, 'h': h, 'filledShare': round(float(missing), 4),
        'decimetres': np.round(z * 10).astype(int).ravel().tolist()}, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'terrain: {w} x {h} at {cell} m, {z.min():.1f} to {z.max():.1f} m, {missing:.1%} filled from nearest cell')


if __name__ == '__main__':
    want = sys.argv[1:] or ['terrain', 'buildings']
    if 'terrain' in want:
        terrain()
    if 'buildings' in want:
        buildings()
