"""Makes the test block's photo textures small enough for the viewer.

    .venv/Scripts/python.exe -I scripts/python/photo_textures.py <folder of originals>

The originals are Poly Haven's 1k JPEGs, listed in config/assets.json: <name>_diff_1k.jpg and
<name>_nor_gl_1k.jpg. Each becomes 512 px. Broad blotches are evened out, because they would show as a pattern
where the picture repeats, and a normal map that leans is straightened. Prints the average colour of each
picture, which src/photos.ts divides by.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

NAMES = {'brick': 'red_brick', 'stone': 'sandstone_blocks_08', 'stucco': 'painted_plaster_wall'}
SIZE, EVEN = 512, .75
OUT = Path(__file__).resolve().parents[2] / 'public' / 'textures'


def linear(x):
    return np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4)


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)


def blur(a, sigma):
    """Gaussian blur that wraps round, as the picture does."""
    n = a.shape[0]
    f = np.fft.fftfreq(n)
    g = np.exp(-2 * (np.pi * sigma) ** 2 * (f[:, None] ** 2 + f[None, :] ** 2))
    return np.stack([np.fft.ifft2(np.fft.fft2(a[..., c]) * g).real for c in range(a.shape[2])], -1)


def half(a):
    n = a.shape[0] // SIZE
    return a.reshape(SIZE, n, SIZE, n, 3).mean((1, 3))


src, total = Path(sys.argv[1]), 0
for key, name in NAMES.items():
    a = linear(np.asarray(Image.open(src / f'{name}_diff_1k.jpg').convert('RGB')) / 255.)
    light = a.mean(2, keepdims=True)
    a = half(a * (light.mean() / blur(light, 90)) ** EVEN)
    n = half(np.asarray(Image.open(src / f'{name}_nor_gl_1k.jpg').convert('RGB')) / 127.5 - 1)
    n[..., :2] -= n[..., :2].mean((0, 1))
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    colour, bump = OUT / f'{key}.webp', OUT / f'{key}_bump.jpg'
    Image.fromarray((srgb(a) * 255).round().astype('uint8')).save(colour, quality=80, method=6)
    Image.fromarray(((n + 1) * 127.5).round().astype('uint8')).save(bump, quality=76, subsampling=0, optimize=True)
    total += colour.stat().st_size + bump.stat().st_size
    print(f'{key}: mean {a.mean((0, 1)).round(4).tolist()}, {colour.stat().st_size // 1024} + {bump.stat().st_size // 1024} KB')
print(f'{total // 1024} KB in all')
