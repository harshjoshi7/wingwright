#!/usr/bin/env python3
"""Draws fly/scenery/trees.webp: two spruces and two broadleaf trees, each seen from eight heights (0 to 90 degrees).

The trees are grown here from branches and leaves, no photos and no foreign models. The simulator shows each tree of a
forest as one flat picture that always faces the pilot and picks the heights that fit (fly/js/scenery.js, forest()).
Left half: red = how light the leaf is, green and blue = which way it faces (right, up). Right half: how much of the pixel the tree covers.

    pip install numpy pillow scipy
    python3 tools/trees.py
"""
import os
import numpy as np
from PIL import Image
from scipy import ndimage

PX, OVER, VIEWS, SPAN = 192, 4, 8, 1.12                       # pixels of one picture, drawn that much finer, heights, side of the picture in tree heights
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "fly/scenery/trees.webp")
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def leaves(rng, at, facing, along, size, light, each=26):
    """Small oval leaves (or tufts of needles) as clouds of points: position, normal, lightness."""
    n = len(at); f = unit(facing + rng.normal(0, .45, (n, 3))); a = unit(along - f * (along * f).sum(-1, keepdims=True)); b = np.cross(f, a)
    r, t = np.sqrt(rng.random((n, each))), rng.random((n, each)) * 2 * np.pi; u, v = (r * np.cos(t) * size[:, :1])[..., None], (r * np.sin(t) * size[:, 1:])[..., None]
    return (at[:, None] + a[:, None] * u + b[:, None] * v).reshape(-1, 3), np.repeat(f, each, 0), np.repeat(light * rng.uniform(.78, 1.2, n), each)


def trunk(rng, top, thick):
    n = 60000; h = rng.random(n) * top; t = rng.random(n) * 2 * np.pi; r = thick * (1 - .8 * h / top); d = np.c_[np.cos(t), np.zeros(n), np.sin(t)]
    return d * r[:, None] + np.c_[np.zeros(n), h, np.zeros(n)], d, np.full(n, .3)


def spruce(seed):
    rng = np.random.default_rng(seed); P, F, A, S, L = [], [], [], [], []; h = .07; turn = 0
    while h < .985:
        full = (1 - h) ** .82 * .285 * min(1, .55 + h * 3.2) + .006; turn += 2.4
        for k in range(int(rng.integers(6, 9))):
            a = turn + k * 2 * np.pi / 7 + rng.normal(0, .16); R = full * rng.uniform(.72, 1.14); n = max(10, int(1250 * R)); s = rng.random(n) ** .7
            out = np.array([np.cos(a), 0, np.sin(a)]); side = np.array([-np.sin(a), 0, np.cos(a)]); w = rng.normal(0, 1, n) * .30 * R * (1.12 - s)
            sag = -.30 * R * s ** 1.4 + .10 * R * s ** 4 + (.12 * R * s if h > .8 else 0); hang = rng.random(n) ** 2 * .05 * (1.1 - h)
            P.append(out * (s * R)[:, None] + side * w[:, None] + np.c_[np.zeros(n), h + sag - hang - np.abs(w) * .25, np.zeros(n)])
            F.append(unit(out * .75 + side * (w / R)[:, None] * 1.3 + np.array([0, .85, 0]))); A.append(unit(out + side * np.sign(w)[:, None] * .8 + np.array([0, -.35, 0])))
            S.append(np.c_[np.full(n, .015), np.full(n, .0052)]); L.append((.10 + .95 * s ** 1.6) * (1 - 9 * hang) * rng.uniform(.88, 1.1))
        h += .026 + .034 * (1 - h)
    P, F, A, S, L = (np.concatenate(x) for x in (P, F, A, S, L)); return [np.concatenate(x) for x in zip(leaves(rng, P, F, A, S, L), trunk(rng, .95, .012))]


def broadleaf(seed):
    rng = np.random.default_rng(seed); P, F, L = [], [], []; mid, axes = np.array([0, .54, 0]), np.array([.40, .44, .40])
    clumps = []
    while len(clumps) < 64:
        d = unit(rng.normal(0, 1, 3)); q = d * axes * rng.uniform(.52, .84)
        if d[1] > -.72: clumps.append((mid + q, rng.uniform(.085, .15) * (1.1 - .25 * abs(d[1]))))
    for c, r in clumps:
        n = int(26000 * r * r * 4.2); d = unit(rng.normal(0, 1, (n, 3))); rr = r * (1 - .35 * rng.random(n) ** 2) * (1 + .22 * np.sin(5 * d[:, 0] + 9 * c[0]) * np.sin(6 * d[:, 2] + 7 * c[1])); p = c + d * rr[:, None] * np.array([1, .8, 1])
        deep = np.linalg.norm((p - mid) / axes, axis=1); P.append(p); F.append(unit(d * .9 + unit((p - mid) / axes) * .7 + np.array([0, .25, 0]))); L.append(np.clip(.06 + 1.1 * (deep - .5) / .5, .08, 1.1) * (.64 + .42 * d[:, 1]) * rng.uniform(.9, 1.1))
    P, F, L = np.concatenate(P), np.concatenate(F), np.concatenate(L); P[:, 1] = np.where(P[:, 1] < .1, .1 + rng.random(len(P)) * .04, P[:, 1]); n = len(P)
    return [np.concatenate(x) for x in zip(leaves(rng, P, F, rng.normal(0, 1, (n, 3)), np.c_[np.full(n, .0085), np.full(n, .0055)], L, 18), trunk(rng, .4, .022))]


def picture(tree, up):
    """One tree seen from `up` radians above the horizon, straight lines of sight."""
    p, f, l = tree; view = np.array([0, np.sin(up), np.cos(up)]); high = np.array([0, np.cos(up), -np.sin(up)]); n = PX * OVER; q = p - np.array([0, .5, 0])
    x = ((q[:, 0] / SPAN + .5) * n).astype(int); y = ((.5 - q @ high / SPAN) * n).astype(int); ok = (x >= 0) & (y >= 0) & (x < n) & (y < n); i = (y * n + x)[ok]; z = (q @ view)[ok]
    o = np.argsort(z, kind="stable"); front = np.full(n * n, -1); front[i[o]] = np.flatnonzero(ok)[o]; seen = front >= 0; k = front[seen]           # the last one written is the nearest
    g = f[k]; g = np.where((g @ view)[:, None] < 0, g - 1.6 * (g @ view)[:, None] * view, g); g = unit(g); a = np.zeros((n * n, 4)); a[seen] = np.c_[l[k], g[:, 0], g @ high, np.ones(len(k))]
    a = a.reshape(PX, OVER, PX, OVER, 4).mean((1, 3)); c = a[..., 3]; full = c > .02; a[full, :3] /= c[full][:, None]
    j = ndimage.distance_transform_edt(~full, return_distances=False, return_indices=True); return a[j[0], j[1], :3], c             # colours continue beyond the edge, so that no dark rim shows


if __name__ == "__main__":
    trees = [spruce(3), spruce(8), broadleaf(5), broadleaf(12)]; rgb, cover = np.zeros((4 * PX, VIEWS * PX, 3)), np.zeros((4 * PX, VIEWS * PX))
    for r, t in enumerate(trees):
        for v in range(VIEWS): s = np.s_[r * PX:(r + 1) * PX, v * PX:(v + 1) * PX]; rgb[s], cover[s] = picture(t, np.pi / 2 * v / (VIEWS - 1))
    rgb[..., 1:] = rgb[..., 1:] * .5 + .5; both = np.concatenate([rgb, np.repeat(np.clip(cover * 1.25, 0, 1)[..., None], 3, 2)], 1)
    Image.fromarray((np.clip(both, 0, 1) * 255 + .5).astype("u1")).save(OUT, "WEBP", quality=88, method=6); print(OUT, both.shape, os.path.getsize(OUT))
