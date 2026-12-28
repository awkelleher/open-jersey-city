"""Regenerate the Pierce visual roof estimates from the 2021 USGS EPT subset.
Run from project root with numpy, matplotlib, pyproj and laspy[lazrs].
"""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import json
from urllib.request import urlretrieve
import numpy as np
from matplotlib.path import Path as Ring
from pyproj import Transformer
import laspy

SOURCE = "https://usgs-lidar-public.s3.amazonaws.com/MA_CentralEastern_1_2021/"
CACHE = Path("data/raw/pierce")
CACHE.mkdir(exist_ok=True, parents=True)
# Intersecting EPT nodes from depths 5 through 11, selected in EPSG:3857.
KEYS = ['5-19-13-15', '10-637-417-508', '10-637-418-508', '10-638-417-508', '10-638-418-508', '11-1274-835-1017', '11-1274-837-1017', '11-1275-835-1017', '11-1275-836-1017', '11-1275-837-1017', '11-1276-835-1017', '11-1276-836-1017', '11-1276-837-1017', '6-39-26-31', '7-79-52-63', '8-159-104-127', '9-318-208-254', '9-318-209-254', '9-319-208-254', '9-319-209-254']
def read(key):
    target = CACHE / (key + ".laz")
    if not target.exists():
        urlretrieve(SOURCE + "ept-data/" + target.name, target)
    f = laspy.read(target)
    return np.column_stack((f.x, f.y, f.z, f.classification))

with ThreadPoolExecutor(4) as pool:
    points = np.vstack(list(pool.map(read, KEYS)))
lon, lat = Transformer.from_crs(3857,4326,always_xy=True).transform(*points[:,:2].T)
points[:,0] = np.radians(lon+71.1405)*6378137*np.cos(np.radians(42.3245))
points[:,1] = np.radians(lat-42.3245)*6378137
records = {}
ground = points[points[:,3]==2]
roofs = points[points[:,3]==6]
for b in json.load(open("public/data/buildings.json"))["features"]:
    key = b["id"][5:]
    if key not in {"369ba636","5d7fcd62","0fe66c7f","968a0e4b","c65ce7de","d5dbb452"}:
        continue
    p = roofs[Ring(np.reshape(b["rings"][0],(-1,2))).contains_points(roofs[:,:2])]
    nearby = ground[np.linalg.norm(ground[:,:2]-b["c"],axis=1)<30]
    assert len(p)>100 and len(nearby)>50
    datum = np.median(nearby[:,2])
    record = {"returns":len(p),"ridge":round(float(np.percentile(p[:,2],90)-datum),2)}
    if key=="369ba636":
        peak = p[np.argsort(p[:,2])[-8:]]
        record["apex"] = [round(float(x),2) for x in np.median(peak[:,:2],axis=0)]
        record["height"] = round(float(peak[-1,2]-datum),2)
    records[key]=record
Path("src/pierceRoofs.json").write_text(json.dumps(records,indent=2,sort_keys=True)+"\n")
