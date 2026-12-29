"""Resample the aerial imagery to the terrain grid.

Reads   data/raw/ortho/*.npz (made by fetch_imagery.py), data/derived/terrain.json
Tones are softened (see grade), so the result is a derivative of the state's imagery.
Writes  public/data/ground_ortho.jpg     4096 px square, about 0.5 m per pixel
        public/data/ground_ortho_2k.jpg  the same at 2048 px, for phones
        data/derived/imagery.json        size and share of the terrain it covers
"""
import json

import numpy as np
from PIL import Image
from pyproj import Transformer
from scipy import ndimage as nd

from common import AREA, DERIVED, RAW, ROOT, unproject

SRC = AREA['sources']['imagery']
SIZE = 4096


def grade(a):
    """Soften the photograph's own shadows and glare; the viewer lights the scene itself.

    Open shade is dark and blue. Those pixels are brightened and pulled to neutral,
    then one curve is applied to everything. This changes tones only, never shapes.
    """
    v = a.astype(np.float32) / 255
    light = nd.gaussian_filter(v.mean(2), 1.5)
    blue = nd.gaussian_filter(v[..., 2] - v[..., 0], 1.5) / np.maximum(light, .02)
    shade = np.clip((.36 - light) / .1, 0, 1) * np.clip((blue - .12) / .15, 0, 1)
    shade = nd.gaussian_filter(shade, 1)[..., None]
    # the sensor recorded almost no red in shade, so its colour is rebuilt from brightness alone
    grey = (v @ np.array([.2, .5, .3], np.float32))[..., None]
    lit = (.1 + 2.9 * grey) * np.array([1.0, .98, .93], np.float32)
    v = v + shade * .92 * (lit - v)
    v = np.clip(v, 0, 1.2) * np.array([1.03, 1.0, .95], np.float32)
    # what is still bluer than it is red is open shade or glass, and would read as puddles close up
    cool = np.clip((v[..., 2] - v[..., 0]) / .06 + .35, 0, 1)[..., None] * .85
    v += cool * ((v @ np.array([.3, .5, .2], np.float32))[..., None] * np.array([1.03, 1.0, .94], np.float32) - v)
    return (np.clip(v ** .85 * .84, 0, 1) * 255).round().astype(np.uint8)


def main():
    t = json.loads((DERIVED / 'terrain.json').read_text(encoding='utf-8'))
    w, h = (t['w'] - 1) * t['cell'], (t['h'] - 1) * t['cell']
    # projection is smooth: work it out every 64 pixels and interpolate
    k = SIZE // 64 + 1
    x, y = np.meshgrid(t['x0'] + np.linspace(0, w, k), t['y0'] + h - np.linspace(0, h, k))
    e, n = Transformer.from_crs(4326, SRC['crs'], always_xy=True).transform(*unproject(x, y))
    at = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32) + .5
    at /= 64
    e, n = (nd.map_coordinates(v, at, order=1, mode='nearest') for v in (e, n))
    out, seen = np.zeros((SIZE, SIZE, 3), np.uint8), np.zeros((SIZE, SIZE), bool)
    for tile in SRC['tiles']:
        path = RAW / 'ortho' / f'{tile}.npz'
        if not path.exists():
            continue
        with np.load(path) as z:
            rgb, left, top = z['rgb'], float(z['left']), float(z['top'])
        c, r = e - left - .5, top - n - .5
        m = (c > -.5) & (r > -.5) & (c < rgb.shape[1] - .5) & (r < rgb.shape[0] - .5)
        for b in range(3):
            out[..., b][m] = nd.map_coordinates(rgb[..., b], [r[m], c[m]], order=1, mode='nearest')
        seen |= m
    # Where nothing was published the nearest pixel is repeated; it is open water, which is drawn over.
    if not seen.all():
        out = out[tuple(nd.distance_transform_edt(~seen, return_distances=False, return_indices=True))]
    img = Image.fromarray(grade(out))
    data = ROOT / 'public' / 'data'
    img.save(data / 'ground_ortho.jpg', quality=80, optimize=True, progressive=True)
    img.resize((SIZE // 2, SIZE // 2), Image.LANCZOS).save(data / 'ground_ortho_2k.jpg', quality=78, optimize=True, progressive=True)
    (DERIVED / 'imagery.json').write_text(json.dumps({
        'source': f"New Jersey {SRC['year']} orthoimagery, NJ Office of Information Technology, Office of GIS",
        'year': SRC['year'], 'size': SIZE, 'metresPerPixel': round(w / SIZE, 2), 'covered': round(float(seen.mean()), 4)}, indent=1) + '\n', encoding='utf-8')
    print(f'imagery: {seen.mean():.1%} covered, ' + ', '.join(f"{p.name} {p.stat().st_size / 1e6:.1f} MB" for p in data.glob('ground_ortho*.jpg')))


if __name__ == '__main__':
    main()
