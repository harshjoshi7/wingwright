"""Close-up patterns for the ground in the simulator, drawn from random numbers (no photographs, no outside source).

fly/scenery/detail.webp, 1024 x 1024 pixels, repeats without a seam. Red: grass, green: bare soil and stones, blue: asphalt.
128 means "leave the aerial photo as it is"; brighter and darker values lighten and darken it.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

N = 1024
rng = np.random.default_rng(7)
blur = lambda a, s: gaussian_filter(a, s, mode="wrap")
unit = lambda a: (a - a.mean()) / a.std()


def noise(s):
    return unit(blur(rng.standard_normal((N, N)), s))


def grass():
    """Blades drawn over one another, dark at the root and light at the tip."""
    big = Image.new("L", (N, N), 60)
    d = ImageDraw.Draw(big)
    for layer in range(3):
        for _ in range(15000):
            x, y = rng.uniform(0, N, 2)
            a, bend, n = rng.uniform(0, 2 * np.pi), rng.normal(0, 0.5), rng.uniform(14, 34)
            tone = 62 + 34 * layer + rng.normal(0, 17)
            pts = [(x + n * t * np.cos(a + bend * t), y + n * t * np.sin(a + bend * t)) for t in (0, 0.35, 0.7, 1)]
            for i in range(3):
                for ox in (-N, 0, N) if min(p[0] for p in pts) < 0 or max(p[0] for p in pts) > N else (0,):
                    for oy in (-N, 0, N) if min(p[1] for p in pts) < 0 or max(p[1] for p in pts) > N else (0,):
                        d.line([(pts[i][0] + ox, pts[i][1] + oy), (pts[i + 1][0] + ox, pts[i + 1][1] + oy)], fill=int(np.clip(tone + 17 * i, 0, 255)), width=2 if i < 2 else 1)
    a = blur(np.asarray(big, float), 0.6)
    return unit(a) + 0.45 * noise(38) + 0.3 * noise(12)


def stones(count, soft):
    """Pebbles of different sizes: round tops, dark gaps."""
    p = rng.uniform(0, N, (count, 2))
    tree = cKDTree(p, boxsize=N)
    y, x = np.mgrid[0:N, 0:N]
    d, i = tree.query(np.c_[x.ravel(), y.ravel()], k=2)
    edge = np.clip((d[:, 1] - d[:, 0]) / soft, 0, 1).reshape(N, N)
    return edge, rng.standard_normal(count)[i[:, 0]].reshape(N, N)


def soil():
    e1, t1 = stones(1500, 7)
    e2, t2 = stones(14000, 3)
    some = noise(26) > 0.2
    a = np.where(some & (t1 > 0.4), e1 * 1.0 + 0.4 * t1, e2 * 0.8 + 0.4 * t2)
    return unit(blur(a, 0.7)) + 0.5 * noise(30) + 0.35 * noise(5)


def asphalt():
    e, t = stones(42000, 2.2)
    return unit(blur(e * 0.7 + 0.75 * t, 0.6)) + 0.35 * noise(20) + 0.3 * noise(60)


out = np.stack([unit(k()) for k in (grass, soil, asphalt)], -1)
img = Image.fromarray(np.clip(128 + 42 * out, 0, 255).astype(np.uint8))
to = Path(__file__).resolve().parent.parent / "fly" / "scenery" / "detail.webp"
img.save(to, quality=72, method=6)
print(to, to.stat().st_size // 1000, "kB")
if len(sys.argv) > 1:
    Image.fromarray(np.concatenate([np.asarray(img)[:512, :512, k] for k in range(3)], 1)).save(sys.argv[1])
