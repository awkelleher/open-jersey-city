"""Download the USGS lidar tiles and 1 m terrain named in config/area.json.

Files go to data/raw/ (not committed). Existing complete files are kept.
Each file is fetched in parallel ranges because the USGS server limits
the speed of a single connection.
"""
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from common import AREA, RAW

PARTS = 8


def size_of(url):
    with urllib.request.urlopen(urllib.request.Request(url, method='HEAD'), timeout=60) as r:
        return int(r.headers['Content-Length'])


def fetch(url, path):
    total = size_of(url)
    if path.exists() and path.stat().st_size == total:
        print(f'cache  {path.name}')
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_suffix(path.suffix + '.part')
    with open(partial, 'wb') as f:
        f.truncate(total)
    step = total // PARTS + 1

    def part(i):
        pos, end = i * step, min(total, (i + 1) * step)
        for attempt in range(6):
            try:
                req = urllib.request.Request(url, headers={'Range': f'bytes={pos}-{end - 1}'})
                with urllib.request.urlopen(req, timeout=90) as r, open(partial, 'r+b') as f:
                    f.seek(pos)
                    while chunk := r.read(1 << 18):
                        f.write(chunk)
                        pos += len(chunk)
                if pos >= end:
                    return
            except OSError as e:
                if attempt == 5:
                    raise
                print(f'retry  {path.name} part {i}: {e}')

    with ThreadPoolExecutor(PARTS) as ex:
        list(ex.map(part, range(PARTS)))
    partial.replace(path)
    print(f'fetch  {path.name}: {total / 1e6:.0f} MB')


if __name__ == '__main__':
    lidar, dem = AREA['sources']['lidar'], AREA['sources']['dem']
    jobs = [(lidar['url'].format(tile=t), RAW / 'lidar' / f'{t}.laz') for t in lidar['tiles']]
    jobs.append((dem['url'], RAW / 'dem' / dem['url'].rsplit('/', 1)[1]))
    with ThreadPoolExecutor(3) as ex:
        list(ex.map(lambda j: fetch(*j), jobs))
