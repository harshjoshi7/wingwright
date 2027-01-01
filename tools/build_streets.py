#!/usr/bin/env python3
"""Places the street lamps of each airport's surroundings, fly/scenery/<airport>/streets.bin, along the real roads.

    python -m pip install numpy opencv-python-headless rasterio pyarrow shapely requests mgrs pillow
    python tools/build_streets.py LOWI [--cache DIR]

The roads are those of Overture Maps (OpenStreetMap). The data does not say which roads are lit, so a rule decides: streets inside
the built-up area of the land-cover map (trees.png) are, except motorways, service roads, paths and tunnels. Lamps stand
beside the road as they usually do: 32 m apart on one side of a small street, 30 m apart on alternating sides of a main road.
Further out than MANY allows, single lamps are left out, evenly and with the distance.

streets.bin is a gzip of: number of lamps, then for each (16 bit) metres east and north of the runway's middle times two,
then for each (8 bit) where its arm points (0 to 255 for a full turn, clockwise from north), then for each (8 bit) its
kind: 0 small street, 1 main road. All in order of distance from the runway's middle.
"""
import argparse, gzip, math, os, struct
import cv2, numpy as np, shapely
from PIL import Image
from build_scenery import MID, ROOT, Place, overture

MANY = 45000                                                   # lamps per airport at most
KM = 15.                                                       # half the width of the area
SMALL, MAIN = {"residential", "living_street", "unclassified", "pedestrian"}, {"trunk", "primary", "secondary", "tertiary"}
WIDTH = {"trunk": 14, "primary": 11, "secondary": 10, "tertiary": 8.5, "residential": 7, "unclassified": 7, "living_street": 6, "pedestrian": 5}


def along(line, step):
    """Points every `step` metres on a line, the first half a step in, and the direction there."""
    d = np.diff(line, axis=0); l = np.hypot(*d.T); ok = l > 0; d, l, a = d[ok], l[ok], line[:-1][ok]
    if not len(l): return np.zeros((0, 2)), np.zeros((0, 2))
    end = np.cumsum(l); n = max(1, round(end[-1] / step)) if end[-1] > step * .5 else 0; s = (np.arange(n) + .5) * end[-1] / max(n, 1); i = np.minimum(np.searchsorted(end, s), len(l) - 1); u = d[i] / l[i, None]
    return a[i] + u * (s - end[i] + l[i])[:, None], u


def bake(p, out):
    roads = p.keep("streets", lambda: overture(p, "ways", KM * math.sqrt(1.1))); town = np.asarray(Image.open(f"{out}/trees.png"))[..., 2]; n = town.shape[0]; P, A, K = [], [], []
    for g, sub, cls in zip(roads["geometry"], roads["subtype"], roads["class"]):
        if sub != "road" or cls not in WIDTH: continue
        g = shapely.from_wkb(g)
        for part in (g.geoms if hasattr(g, "geoms") else [g]):
            main = cls in MAIN; q, u = along(p.local(np.asarray(part.coords)[:, :2]), 30 if main else 32)
            if not len(q): continue
            side = np.where(np.arange(len(q)) % 2, 1., -1.) if main else np.full(len(q), 1. if int(abs(q[0, 0])) % 2 else -1.); right = np.c_[u[:, 1], -u[:, 0]]      # right of the way, east and north
            P.append(q + right * (side * (WIDTH[cls] / 2 + .8))[:, None]); A.append(np.arctan2(-right[:, 0] * side, -right[:, 1] * side)); K.append(np.full(len(q), int(main)))
    P, A, K = np.concatenate(P), np.concatenate(A), np.concatenate(K); raw = len(P)
    i = np.clip(((P[:, 0] + MID) / (2 * MID) * n).astype(int), 0, n - 1); j = np.clip(((MID - P[:, 1]) / (2 * MID) * n).astype(int), 0, n - 1); ok = (town[j, i] > 90) & (np.abs(P).max(1) < KM * 1000)
    # nothing on the airport's own ground: the runway with room on both sides, as in terrain.js
    c, s = math.cos(p.course), math.sin(p.course); a, b = P[:, 0] * s + P[:, 1] * c, P[:, 0] * c - P[:, 1] * s; ok &= ~((np.abs(a) < 2200) & (np.abs(b) < 75))
    P, A, K = P[ok], A[ok], K[ok]
    # main roads first: a lamp that would stand within 14 m of one already there is left out (crossings, two carriageways)
    order = np.lexsort((np.hypot(*P.T), -K)); grid, keep = {}, []
    for i in order:
        x, y = P[i]; cx, cy = int(x // 14), int(y // 14)
        if any((x - u) ** 2 + (y - v) ** 2 < 196 for dx in (-1, 0, 1) for dy in (-1, 0, 1) for u, v in grid.get((cx + dx, cy + dy), ())): continue
        grid.setdefault((cx, cy), []).append((x, y)); keep.append(i)
    keep = np.array(keep); P, A, K = P[keep], A[keep], K[keep]; r = np.hypot(*P.T); whole = len(P)
    if whole > MANY:
        lo, hi = 300., 30000.                                   # inside this distance all stay, outside fewer and fewer
        for _ in range(40):
            m = (lo + hi) / 2; lo, hi = (m, hi) if np.minimum(1, (m / np.maximum(r, 1)) ** 2).sum() < MANY else (lo, m)
        ok = np.random.default_rng(7).random(whole) < np.minimum(1, (lo / np.maximum(r, 1)) ** 2); P, A, K, r = P[ok], A[ok], K[ok], r[ok]; print(f"  all lamps within {lo:.0f} m")
    o = np.argsort(r); P, A, K = P[o], A[o], K[o]; q = np.round(P * 2).astype("<i2")
    with open(f"{out}/streets.bin", "wb") as f: f.write(gzip.compress(struct.pack("<I", len(P)) + q[:, 0].tobytes() + q[:, 1].tobytes() + (np.round(A / (2 * math.pi) * 256).astype("i4") & 255).astype("u1").tobytes() + K.astype("u1").tobytes(), 9, mtime=0))
    print(p.icao, len(P), "lamps of", whole, f"({raw} before the rule),", int(K.sum()), "on main roads,", os.path.getsize(f"{out}/streets.bin") // 1024, "KB")


if __name__ == "__main__":
    a = argparse.ArgumentParser(description=__doc__.split("\n")[0]); a.add_argument("airport"); a.add_argument("--cache", default=os.path.expanduser("~/.cache/wingwright-scenery")); a = a.parse_args()
    os.makedirs(a.cache, exist_ok=True); bake(Place(a.airport, a.cache), os.path.join(ROOT, "fly/scenery", a.airport))
