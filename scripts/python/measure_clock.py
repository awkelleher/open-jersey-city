"""Measure the Colgate Clock from lidar: where its face stands, its size and which way it looks.

Fits an upright plane through the returns above the sign board, then reads the
size of the octagon in that plane. Writes data/derived/clock.json.
"""
import json
import math

import laspy
import numpy as np
from pyproj import Transformer

from common import AREA, DERIVED, FT, KX, KY, RAW

C = AREA.get('clock')
if not C:
    raise SystemExit(0)


def returns():
    lon, lat = C['lon'], C['lat']
    for f in sorted((RAW / 'lidar').glob('*.laz')):
        with laspy.open(f) as h:
            crs = h.header.parse_crs()
            flat = crs.sub_crs_list[0] if crs.is_compound else crs
            x0, y0 = Transformer.from_crs(4326, flat, always_xy=True).transform(lon, lat)
            lo, hi = h.header.mins, h.header.maxs
            if not (lo[0] <= x0 <= hi[0] and lo[1] <= y0 <= hi[1]):
                continue
            out = []
            for c in h.chunk_iterator(4_000_000):
                x, y = np.asarray(c.x), np.asarray(c.y)
                m = (abs(x - x0) < 80) & (abs(y - y0) < 80)
                if m.any():
                    out.append(np.c_[x[m], y[m], np.asarray(c.z)[m], np.asarray(c.classification)[m]])
            p = np.vstack(out)
            lo, la = Transformer.from_crs(flat, 4326, always_xy=True).transform(p[:, 0], p[:, 1])
            o = AREA['origin']
            return (np.array(lo) - o['lon']) * KX, (np.array(la) - o['lat']) * KY, p[:, 2] * FT, p[:, 3], f.name
    raise SystemExit('no lidar tile covers the clock')


X, Y, Z, K, tile = returns()
cx, cy = (C['lon'] - AREA['origin']['lon']) * KX, (C['lat'] - AREA['origin']['lat']) * KY
near = (abs(X - cx) < 8) & (abs(Y - cy) < 14)
ground = float(np.median(Z[near & (K == 2)]))
high = near & (Z > ground + 11.6)
q, z = np.c_[X[high], Y[high]], Z[high]
for _ in range(4):  # fit, drop what is off the plane, fit again
    m = q.mean(0)
    w, v = np.linalg.eigh(np.cov((q - m).T))
    d = (q - m) @ v[:, 0]
    keep = abs(d - np.median(d)) < 1.2
    q, z = q[keep], z[keep]
along = v[:, 1]
t = (q - q.mean(0)) @ along
mid = (t.min() + t.max()) / 2
centre = q.mean(0) + along * mid
width = float(t.max() - t.min())
# The octagon narrows evenly above its upright sides: extrapolate the slope to where the flat top edge lies.
rows = [(a + .5, np.ptp(t[(z >= a) & (z < a + 1)])) for a in range(23, 28)]
k, c0 = np.polyfit([r[0] for r in rows], [r[1] for r in rows], 1)
top = float((width * math.tan(math.pi / 8) - c0) / k)
facing = math.degrees(math.atan2(along[1], along[0])) % 180 - 90  # towards the river
out = {
    'source': f'USGS 3DEP lidar, tile {tile}', 'returnsUsed': int(len(q)), 'planeSpreadM': round(float(math.sqrt(w[0])), 2),
    'x': round(float(centre[0]), 1), 'y': round(float(centre[1]), 1), 'ground': round(ground, 1),
    'width': round(width, 1), 'top': round(top, 1), 'facing': round(facing, 1),
}
(DERIVED / 'clock.json').write_text(json.dumps(out, indent=1) + '\n', encoding='utf-8')
print(out)
