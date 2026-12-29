"""Shared paths, area config and projections for the elevation scripts."""
import json
import math
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / 'data' / 'raw'
DERIVED = ROOT / 'data' / 'derived'
AREA = json.loads((ROOT / 'config' / 'area.json').read_text(encoding='utf-8'))
FT = 1200 / 3937  # US survey foot in metres

# Same tangent plane as scripts/lib/geo.mjs
_R = 6378137
KX = math.pi / 180 * _R * math.cos(math.radians(AREA['origin']['lat']))
KY = math.pi / 180 * _R


def project(lon, lat):
    return (lon - AREA['origin']['lon']) * KX, (lat - AREA['origin']['lat']) * KY


def unproject(x, y):
    return x / KX + AREA['origin']['lon'], y / KY + AREA['origin']['lat']
