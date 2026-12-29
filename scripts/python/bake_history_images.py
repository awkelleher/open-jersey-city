"""Crop and shrink the old pictures for the history walk.

Reads   config/history_tour.json, data/raw/history/ (npm run fetch -- history)
Writes  public/data/history_*.jpg, data/derived/history_images.json (their sizes)
Only the scanned edges are cut off and the size reduced. Nothing in a picture is retouched.
"""
import json

from PIL import Image

from common import DERIVED, RAW, ROOT

WIDE = 960
sizes = {}
for p in json.loads((ROOT / 'config' / 'history_tour.json').read_text(encoding='utf-8'))['pictures'].values():
    im = Image.open(RAW / 'history' / p['raw']).convert('RGB')
    w, h = im.size
    left, top, right, bottom = p['crop']  # shares of the scan
    im = im.crop((round(w * left), round(h * top), round(w * right), round(h * bottom)))
    im.thumbnail((WIDE, WIDE))
    out = ROOT / 'public' / 'data' / p['file']
    im.save(out, quality=80, optimize=True, progressive=True)
    sizes[p['file']] = im.size
    print(p['file'], im.size, out.stat().st_size)
(DERIVED / 'history_images.json').write_text(json.dumps(sizes, indent=1) + '\n', encoding='utf-8')
