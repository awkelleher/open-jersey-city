"""Read the New Jersey 2025 aerial imagery that covers the terrain grid.

Writes data/raw/ortho/<tile>.npz (not committed): 8-bit RGB averaged to
1 US survey foot. Only the blocks that are needed are read, straight from
the state's cloud-optimised files.
"""
import json
import os
from concurrent.futures import ThreadPoolExecutor

os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY='5', GDAL_HTTP_RETRY_DELAY='2',
                  GDAL_HTTP_MERGE_CONSECUTIVE_RANGES='YES', GDAL_HTTP_MULTIPLEX='YES')

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.windows import Window

from common import AREA, DERIVED, RAW, unproject

SRC = AREA['sources']['imagery']


def extent():
    t = json.loads((DERIVED / 'terrain.json').read_text(encoding='utf-8'))
    x = [t['x0'], t['x0'] + (t['w'] - 1) * t['cell']]
    y = [t['y0'], t['y0'] + (t['h'] - 1) * t['cell']]
    tr = Transformer.from_crs(4326, SRC['crs'], always_xy=True)
    e, n = zip(*(tr.transform(*unproject(a, b)) for a in x for b in y))
    return min(e) - 10, min(n) - 10, max(e) + 10, max(n) + 10


def read(tile):
    out = RAW / 'ortho' / f'{tile}.npz'
    if out.exists():
        return print(f'cache  {tile}')
    w, s, e, n = extent()
    try:
        src = rasterio.open('/vsicurl/' + SRC['url'].format(tile=tile))
    except rasterio.errors.RasterioIOError:
        return print(f'none   {tile}: no imagery published')
    with src as d:
        px = d.transform.a
        c0, c1 = (int(np.clip(round((v - d.bounds.left) / px / 2) * 2, 0, d.width)) for v in (w, e))
        r0, r1 = (int(np.clip(round((d.bounds.top - v) / px / 2) * 2, 0, d.height)) for v in (n, s))
        if c1 <= c0 or r1 <= r0:
            return print(f'skip   {tile}: outside the terrain')
        a = np.empty(((r1 - r0) // 2, (c1 - c0) // 2, 3), np.uint8)
        for r in range(r0, r1, 512):
            b = d.read((1, 2, 3), window=Window(c0, r, c1 - c0, min(512, r1 - r))).astype(np.float32)
            b = b.reshape(3, b.shape[1] // 2, 2, b.shape[2] // 2, 2).mean((2, 4)) * (255 / SRC['scale'])
            a[(r - r0) // 2:(r - r0) // 2 + b.shape[1]] = np.clip(b, 0, 255).round().astype(np.uint8).transpose(1, 2, 0)
        np.savez(out, rgb=a, left=d.bounds.left + c0 * px, top=d.bounds.top - r0 * px)
    print(f'fetch  {tile}: {a.shape[1]} x {a.shape[0]} ft')


if __name__ == '__main__':
    (RAW / 'ortho').mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(6) as ex:
        list(ex.map(read, SRC['tiles']))
