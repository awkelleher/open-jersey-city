"""Measure the Paulus Hook battle monument from lidar: where it stands, its height and its taper.

It is not in OpenStreetMap. config/history_tour.json gives the place recorded by the Historical Marker
Database, which is good to a few metres. This looks near there for the one tall, slim thing with nothing
around it. Reads data/raw/lidar/points.npy (made by measure_elevation.py), writes data/derived/monument.json.
"""
import json

import numpy as np

from common import DERIVED, RAW, ROOT, project

M = json.loads((ROOT / 'config' / 'history_tour.json').read_text(encoding='utf-8'))['monument']
x0, y0 = project(M['recorded'][1], M['recorded'][0])
pts = np.load(RAW / 'lidar' / 'points.npy', mmap_mode='r')  # sorted by x
a, b = np.searchsorted(pts[:, 0], [x0 - 14, x0 + 14])
p = np.array(pts[a:b])
p = p[abs(p[:, 1] - y0) < 14]
ground = float(np.median(p[p[:, 3] == 2][:, 2]))
up = p[(p[:, 3] == 1) & (p[:, 2] > ground + 1.2)]
best = None
for x in np.arange(x0 - 10, x0 + 10, .3):
    for y in np.arange(y0 - 10, y0 + 10, .3):
        d, z = np.hypot(up[:, 0] - x, up[:, 1] - y), up[:, 2] - ground
        core = z[d < .8]
        if len(core) < 12 or np.ptp(core) < 5:
            continue
        score = len(core) / (1 + ((d > 1.2) & (d < 2.2) & (z > 3) & (z < 8.5)).sum())
        if best is None or score > best[0]:
            best = (score, x, y)
if best is None or best[0] < 5:
    raise SystemExit('nothing slim and free-standing near the recorded place')
near = p[np.hypot(p[:, 0] - best[1], p[:, 1] - best[2]) < 3]
ground = float(np.median(near[near[:, 3] == 2][:, 2]))
q = near[(near[:, 3] == 1) & (near[:, 2] > ground + 1.2)]
q = q[np.hypot(q[:, 0] - best[1], q[:, 1] - best[2]) < 1.2]
z = q[:, 2] - ground
shaft = q[z > 3]
cx, cy = (float((np.percentile(shaft[:, i], 5) + np.percentile(shaft[:, i], 95)) / 2) for i in (0, 1))
r = np.hypot(q[:, 0] - cx, q[:, 1] - cy)
wide = lambda lo, hi: round(float(np.percentile(r[(z >= lo) & (z < hi)], 80)) * 2, 1)
out = {
    'source': 'USGS 3DEP lidar', 'returnsUsed': int(len(q)), 'x': round(cx, 1), 'y': round(cy, 1), 'ground': round(ground, 1),
    'height': round(float(z.max()), 1), 'widths': [[2, wide(1.2, 2.6)], [4, wide(3, 5)], [6.5, wide(5, 8)], [9, wide(8, 11)]],
    'fromRecordedPlaceM': round(float(np.hypot(cx - x0, cy - y0)), 1),
}
(DERIVED / 'monument.json').write_text(json.dumps(out, indent=1) + '\n', encoding='utf-8')
print(out)
