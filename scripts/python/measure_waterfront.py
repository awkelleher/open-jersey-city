"""Measure pier decks from USGS lidar, and tidy the terrain grid along the shore.

Reads   data/raw/lidar/points.npy (made by measure_elevation.py), data/raw/osm_green_water.json
Writes  data/derived/waterfront.json (committed)

A deck is the commonest height among the returns on it, in 10 cm bins, then
the median of the returns within 15 cm of that. Boats, sheds and railings sit
above the deck and are left out this way. Returns the survey classes as
buildings are not used. Heights are NAVD88 metres on the day of the flight,
so floating docks stand at that day's tide.

The elevation model is bare earth: decks on piles are missing from it, and its
5 m average blurs a sea wall into a slope. Three kinds of grid point change:
  deck    on land or a fixed pier, but at water level in the model: the
          commonest lidar height within 4 m
  shore   on land within 4 m of water: the median lidar ground within 4 m
  edge    in the water within 8 m of land: the height of the land beside it,
          so the ground reaches the wall. The viewer cuts it off at the shore.
"""
import json

import numpy as np
import shapely
from shapely.geometry import LineString, Polygon, box

from common import AREA, DERIVED, RAW, project
from measure_elevation import footprint

LINE_HALF = .6      # m either side of a dock mapped as a line
MIN_POINTS = 25


def commonest(z):
    bins, count = np.unique(np.round(z, 1), return_counts=True)
    return float(np.median(z[np.abs(z - bins[count.argmax()]) <= .15]))


def shore(pts, doc, terrain, water, piers):
    """Grid points to change: {kind: [[index, decimetres], ...]}"""
    from scipy.spatial import cKDTree
    cell, w, h, x0, y0 = (terrain[k] for k in ('cell', 'w', 'h', 'x0', 'y0'))
    dem = np.array(terrain['decimetres']) / 10
    wet = shapely.unary_union([g for e in doc['elements'] if e.get('tags', {}).get('natural') == 'water' for g in [footprint(e)] if g is not None])
    fixed = [Polygon(g) for g, deck in piers if deck > 1]
    wet = wet.intersection(box(x0 - 50, y0 - 50, x0 + w * cell + 50, y0 + h * cell + 50)).difference(shapely.unary_union(fixed))
    X, Y = (a.ravel() for a in np.meshgrid(x0 + np.arange(w) * cell, y0 + np.arange(h) * cell))
    P = shapely.points(X, Y)
    shapely.prepare(wet)
    inside = shapely.contains(wet, P)
    dist = shapely.distance(wet.boundary, P)
    near = np.zeros(len(X), bool)
    for f in fixed:
        near |= shapely.distance(f, P) < 1
    box_ = (X > pts[0, 0]) & (X < pts[-1, 0]) & (Y > pts[:, 1].min()) & (Y < pts[:, 1].max())
    low = ~inside & box_ & (dem < water + .5)
    todo = np.flatnonzero(low | (~inside & box_ & ((dist < 4) | near)))
    # lidar returns near those points, on the land side only
    k = np.zeros(len(pts), bool)
    grid = {(int(X[i] // 10), int(Y[i] // 10)) for i in todo}
    grid = {(a + p, b + q) for a, b in grid for p in (-1, 0, 1) for q in (-1, 0, 1)}
    key = (pts[:, 0] // 10).astype(np.int64) * 100003 + (pts[:, 1] // 10).astype(np.int64)
    k = np.isin(key, [a * 100003 + b for a, b in grid]) & (pts[:, 3] != 6) & (pts[:, 2] > water + .5) & (pts[:, 2] < 8)
    p = np.asarray(pts[k])
    p = p[~shapely.contains_xy(wet, p[:, 0], p[:, 1])]
    tree, soil = cKDTree(p[:, :2]), p[:, 3] == 2
    z, out = dem.copy(), {'deck': [], 'shore': [], 'edge': []}
    for i, at in zip(todo, tree.query_ball_point(np.column_stack([X[todo], Y[todo]]), 4)):
        at = np.array(at, int)
        bare = at[soil[at]] if len(at) else at
        if len(bare) >= 12 and not low[i]:
            z[i], kind = float(np.median(p[bare, 2])), 'shore'
        elif len(at) >= MIN_POINTS:
            z[i], kind = commonest(p[at, 2]), 'deck'
        else:
            continue
        out[kind].append([int(i), int(round(z[i] * 10))])
    land = np.flatnonzero(~inside & (z > water + .3) & (dist < 20))
    lt = cKDTree(np.column_stack([X[land], Y[land]]))
    edge = np.flatnonzero(inside & (dist < 8))
    d, j = lt.query(np.column_stack([X[edge], Y[edge]]), k=4, distance_upper_bound=14)
    for i, dd, jj in zip(edge, d, j):
        ok = np.isfinite(dd)
        if ok.any():
            v = np.average(z[land[jj[ok]]], weights=1 / dd[ok] ** 2)
            out['edge'].append([int(i), int(round(v * 10))])
    return out


def main():
    pts = np.load(RAW / 'lidar' / 'points.npy', mmap_mode='r')
    doc = json.loads((RAW / 'osm_green_water.json').read_text(encoding='utf-8'))
    terrain = json.loads((DERIVED / 'terrain.json').read_text(encoding='utf-8'))
    level, n = np.unique(terrain['decimetres'], return_counts=True)
    water = float(level[n.argmax()]) / 10  # the river is one flat level in the elevation model
    out, closed_piers = {}, []
    for e in doc['elements']:
        if e.get('tags', {}).get('man_made') != 'pier' or e['type'] != 'way':
            continue
        g = [project(p['lon'], p['lat']) for p in e['geometry']]
        closed = len(g) > 3 and g[0] == g[-1]
        s = Polygon(g).buffer(-.5) if closed else LineString(g).buffer(LINE_HALF, cap_style='flat')
        if s.is_empty:
            continue
        x0, y0, x1, y1 = s.bounds
        a, b = np.searchsorted(pts[:, 0], [x0, x1])
        p = np.asarray(pts[a:b])
        p = p[(p[:, 1] >= y0) & (p[:, 1] <= y1) & (p[:, 3] != 6) & (p[:, 2] > water + .2) & (p[:, 2] < 8)]
        z = p[shapely.contains_xy(s, p[:, 0], p[:, 1])][:, 2]
        rec = {'points': len(z)}
        if len(z) >= MIN_POINTS:
            rec['deck'] = round(commonest(z), 2)
            if closed:
                closed_piers.append((g, rec['deck']))
        out[f"way/{e['id']}"] = rec
    grid = shore(pts, doc, terrain, water, closed_piers)
    src = AREA['sources']['lidar']
    (DERIVED / 'waterfront.json').write_text(json.dumps({
        'source': f"USGS 3DEP lidar {src['project']}", 'flown': src['flown'], 'verticalDatum': 'NAVD88 (Geoid18)',
        'waterLevel': water, 'piers': out, 'grid': grid}, separators=(',', ':')) + '\n', encoding='utf-8')
    decks = [r['deck'] for r in out.values() if 'deck' in r]
    print(f'piers: {len(out)}, measured {len(decks)}, decks {min(decks)} to {max(decks)} m, water {water} m; grid points: ' + ', '.join(f'{len(v)} {k}' for k, v in grid.items()))


if __name__ == '__main__':
    main()
