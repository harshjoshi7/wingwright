#!/usr/bin/env python3
"""Finds parked cars and aircraft in open aerial photos and writes fly/scenery/<airport>/parked.bin.

    python -m pip install ultralytics opencv-python-headless requests numpy
    python tools/find_parked.py LOWI fetch|find|write [--cache DIR] [--part 0/4]

fetch   the photos, in squares of 1024 pixels of level 19 of the web map (20 to 24 cm)
find    YOLO11 (Ultralytics, AGPL 3, used here as a tool only), trained on DOTA, looks for vehicles, planes and helicopters.
        Without a graphics card take --model yolo11m-obb_openvino_model, made by "yolo export model=yolo11m-obb.pt
        format=openvino imgsz=1024": 100 times as fast
        This is the first look, out to --reach 3000 m. tools/find_cars.py learns from it and finds many more cars; out to the full
        9,500 m "find --passes 1" is then enough, as it only has to see the aircraft
write   sorts them by kind and size, takes each one's colour from the photo, leaves out what stands on a runway, in a
        building or in the way of another, and packs the rest (read by readParked in fly/js/obstacles.js)
Photos: Innsbruck basemap.at (CC BY 4.0), San Francisco USDA NAIP 2022 from CDFW (CC BY), Gibraltar PNOA 2019, scne.es (CC BY 4.0).
"""
import argparse, concurrent.futures as cf, glob, gzip, json, math, os, sys
import cv2, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
Z, S, W = 19, 1024, 40075016.6856
SURE = {"LOWI": .42, "KSFO": .5, "LXGB": .42}              # from which share on the finds of tools/find_cars.py count
REACH = 9500                                               # [m] how far from the runway's middle, east, west, north and south. The file holds 9,830 m
TILES = {"LOWI": "https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg"}
BOXES = {"KSFO": "https://gis.wildlife.ca.gov/images/rest/services/Base_Remote_Sensing/NAIP_2022/ImageServer/exportImage?bbox={box}&bboxSR=3857&imageSR=3857&size=1024,1024&format=jpg&f=image",
         "LXGB": "https://www.ign.es/wms/pnoa-historico?service=WMS&version=1.1.1&request=GetMap&layers=PNOA2019&styles=&srs=EPSG:3857&bbox={box}&width=1024&height=1024&format=image/jpeg"}
R = 6371008.8

def midpoint(icao):
    import re
    js = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "fly/js/airports.js")).read(); js = js[js.index(f'icao: "{icao}"'):]
    la, lo = ([float(v) for v in re.findall(rf"{k}: (-?[\d.]+)", js)[:2]] for k in ("lat", "lon")); ft = [float(re.search(rf"{k}: ([\d.]+)", js)[1]) * .3048 for k in ("length_ft", "width_ft")]
    return sum(la) / 2, sum(lo) / 2, math.atan2((lo[1] - lo[0]) * math.cos(math.radians(la[0])), la[1] - la[0]), *ft
class Map:
    """Pixels of level 19 to metres east and north of the runway's middle and back, as in fly/js/geo.js."""
    def __init__(s, icao): s.lat, s.lon, s.course, s.length, s.width = midpoint(icao); s.n = 256 * 2 ** Z
    def pixel(s, E, N):
        la = s.lat + np.degrees(np.asarray(N, float) / R); lo = s.lon + np.degrees(np.asarray(E, float) / (R * np.cos(np.radians(la)))); return (lo + 180) / 360 * s.n, (1 - np.log(np.tan(np.pi / 4 + np.radians(la) / 2)) / np.pi) / 2 * s.n
    def local(s, x, y):
        la = np.degrees(2 * np.arctan(np.exp(np.pi * (1 - 2 * np.asarray(y, float) / s.n))) - np.pi / 2); return R * np.cos(np.radians(la)) * np.radians(np.asarray(x, float) / s.n * 360 - 180 - s.lon), R * np.radians(la - s.lat)
    def squares(s, icao, more=(0,)):
        """Where cars can stand: every square with a building or a street lamp in it. more=(-1, 0, 1): those around it as well."""
        d = f"{ROOT}/fly/scenery/{icao}"; b = gzip.open(f"{d}/buildings.bin").read(); k = int.from_bytes(b[:4], "little"); E, N = np.frombuffer(b, "<i2", 7 * k, 12).reshape(-1, 7)[:, :2].T / 2
        b = gzip.open(f"{d}/streets.bin").read(); k = int.from_bytes(b[:4], "little"); e, n = np.frombuffer(b, "<i2", 2 * k, 4).reshape(2, -1) / 2; E, N = np.append(E, e), np.append(N, n)
        near = np.maximum(abs(E), abs(N)) < REACH; x, y = (v // S for v in s.pixel(E[near], N[near])); return sorted({(int(i) + a, int(j) + c) for i, j in set(zip(x, y)) for a in more for c in more})

def fetch(icao, cache):
    import requests
    web = requests.Session()
    def get(url):
        for k in range(4):
            try:
                r = web.get(url, timeout=60); im = cv2.imdecode(np.frombuffer(r.content, "u1"), 1)
                if r.ok and im is not None: return im
                if r.status_code == 404: return np.full((256, 256, 3), 255, "u1")
            except requests.RequestException: pass
        raise OSError(url)
    def one(q):
        x, y = q; f = f"{cache}/{icao}_{x}_{y}.jpg"
        if os.path.exists(f): return
        if icao in TILES: im = np.vstack([np.hstack([get(TILES[icao].format(z=Z, x=4 * x + i, y=4 * y + j)) for i in range(4)]) for j in range(4)])
        else: m = W / 2 ** Z * 4; o = W / 2; im = get(BOXES[icao].format(box=f"{x * m - o},{o - (y + 1) * m},{(x + 1) * m - o},{o - y * m}"))
        cv2.imwrite(f, im, [1, 95])
    with cf.ThreadPoolExecutor(8) as ex: list(ex.map(one, Map(icao).squares(icao, (-1, 0, 1))))

# One look at a photo finds only some of it: aircraft and lorries come out best with full contrast, cars with little and at a
# size that differs from photo to photo. Each pass: pixels per photo pixel, contrast (0 = stretched to
# the full range, above 1 = that many greys either side, lights and darks bent in), middle grey.
AIR, CARS = {"plane": .35, "helicopter": .35, "large vehicle": .3, "small vehicle": .3}, {"large vehicle": .2, "small vehicle": .07}; WEAK, BENT = CARS | {"small vehicle": .03}, CARS | {"small vehicle": .1}      # how sure it must be
PASSES = {"LOWI": [(1, 0, 0, AIR), (1.25, .6, 110, CARS), (1.5, .6, 110, CARS)], "KSFO": [(1, 0, 0, AIR), (.6, .4, 110, WEAK), (1, .4, 110, WEAK), (.75, .4, 110, WEAK)],
          "LXGB": [(1, 0, 0, AIR), (.75, .3, 160, WEAK), (.6, .4, 195, WEAK), (1, .3, 160, WEAK), (.6, 40, 135, BENT), (.75, 40, 135, BENT), (1.25, 40, 135, BENT)]}
def find(icao, cache, part, of, model, passes):
    from ultralytics import YOLO
    net = YOLO(model, task="obb"); P = Photo(icao, cache); here = set(Map(icao).squares(icao)); X, Y = zip(*here); X, Y = range(min(X), max(X) + 1), range(min(Y), max(Y) + 1)
    for k, (zoom, gain, middle, sure) in enumerate(PASSES[icao][:passes]):
        file = f"{cache}/{icao}_found_{k}_{part}.json"; side = S / zoom; out = []
        if os.path.exists(file): continue
        at = lambda r: np.arange(r[0] * S + side / 2, (r[-1] + 1) * S, side * .88); spots = [(x, y) for y in at(Y) for x in at(X) if (int(x // S), int(y // S)) in here][part::of]
        for x, y in spots:
            im = P.cut(x, y, 0, S, S, 1 / zoom).astype("f4")
            if im.std() < 6: continue
            if gain > 1: im = np.tanh((im - np.median(im)) / 35) * gain + middle
            elif gain: im = (im - im.mean()) * gain + middle
            else: lo, hi = np.percentile(im[::4, ::4], (1, 99)); im = (im - lo) * 245 / max(hi - lo, 90)
            r = net.predict(np.clip(im, 0, 255).astype("u1"), imgsz=1024, conf=min(sure.values()), iou=.3, max_det=2000, verbose=False)[0].obb
            for (cx, cy, w, h, t), c, p in zip(r.xywhr.cpu().numpy().tolist(), r.cls.cpu().numpy(), r.conf.cpu().numpy()):
                name = net.names[int(c)]
                if p >= sure.get(name, 9): out.append([x + (cx - S / 2) / zoom, y + (cy - S / 2) / zoom, w / zoom, h / zoom, t, name, float(p), min(cx, cy, S - cx, S - cy)])
        json.dump(out, open(file, "w")); print(icao, "pass", k, "part", part, len(spots), "looks", len(out), "found", flush=True)

# ------------------------------------------------------------------ what stands where
KINDS = ["hatch", "saloon", "suv", "van", "pickup", "lorry", "bus", "highwing", "lowwing", "bizjet", "helicopter", "airliner", "widebody"]      # as in fly/js/obstacles.js
LONG = {"hatch": 4.12, "saloon": 4.72, "suv": 4.6, "van": 5.45, "pickup": 5.75, "lorry": 8.2, "bus": 11.9}
SIZES = {"highwing": (.85, 1.2), "lowwing": (.85, 1.25), "bizjet": (.75, 1.75), "helicopter": (.9, 1.5), "airliner": (.7, 1.25), "widebody": (.75, 1.15)}
PX = .25                                                   # metres per pixel of the silhouettes

def silhouettes():
    """Every aircraft of ground.bin seen from above, nose up: {kind: (mask, length, span)}."""
    b = gzip.open(f"{ROOT}/fly/scenery/ground.bin").read(); n = int.from_bytes(b[:4], "little"); head = json.loads(b[4:4 + n]); out = {}
    for k in SIZES:
        at, c, m, step = head[k + "_far"]; q = np.frombuffer(b, "<i2", c * 8, 4 + n + at).reshape(-1, 8)[:, :3] * step; f = np.frombuffer(b, "<u2", m, 4 + n + at + c * 16).reshape(-1, 3); half = float(np.abs(q).max()) + 2; w = int(2 * half / PX); im = np.zeros((w, w), "u1")
        for t in f: cv2.fillConvexPoly(im, np.round((q[t][:, [0, 2]] + half) / PX * 16).astype("i4"), 255, cv2.LINE_8, 4)
        out[k] = (im.astype("f4") / 255, float(np.ptp(q[:, 2])), float(np.ptp(q[:, 0])), float(q[:, 2].max() + q[:, 2].min()) / 2)
    return out

class Photo:
    def __init__(s, icao, cache): s.icao, s.cache, s.kept = icao, cache, {}
    def square(s, i, j):
        if (i, j) not in s.kept:
            if len(s.kept) > 90: s.kept.pop(next(iter(s.kept)))
            f = f"{s.cache}/{s.icao}_{i}_{j}.jpg"; s.kept[i, j] = cv2.imread(f) if os.path.exists(f) else None
        return s.kept[i, j]
    def cut(s, cx, cy, heading, w, h, scale):
        """A piece w x h pixels, turned so that heading points up. scale: photo pixels per pixel of the piece."""
        c, n = math.cos(heading) * scale, math.sin(heading) * scale; u, v = np.meshgrid(np.arange(w) - (w - 1) / 2, np.arange(h) - (h - 1) / 2); X = cx + u * c - v * n; Y = cy + u * n + v * c; x0, y0 = int(X.min()) - 1, int(Y.min()) - 1; W, H = int(X.max()) + 3 - x0, int(Y.max()) + 3 - y0; im = np.zeros((H, W, 3), "u1")
        for i in range(x0 // S, (x0 + W) // S + 1):
            for j in range(y0 // S, (y0 + H) // S + 1):
                t = s.square(i, j)
                if t is None: continue
                a, b = i * S - x0, j * S - y0; im[max(0, b):b + S, max(0, a):a + S] = t[max(0, -b):max(0, H - b), max(0, -a):max(0, W - a)]
        return cv2.remap(im, (X - x0).astype("f4"), (Y - y0).astype("f4"), cv2.INTER_LINEAR)

LOOKS = {"LOWI": ((1.36, 1), (1.8, 4, 0), (1.4, 15, 0)), "KSFO": ((1.7, 1.25), (1.8, -12, 7), (1.2, 32, -2)), "LXGB": ((1.1, 1), (2.2, 8, 0), (1.3, 28, 0))}      # curve, red and blue of PHOTOS in fly/js/terrain.js
def as_shown(bgr, icao):
    """The colour that fly/js/photos.js makes of the photo's, as red, green and blue from 0 to 1."""
    b, g, r = (float(v) for v in bgr); (power, factor), (r1, r0, r2), (b1, b0, b2) = LOOKS[icao]; t = r + g + b; shift = 1 - t / 765; red, blue = r1 * (g - r - r2) + r0 * shift, b1 * (g - b - b2) + b0 * shift; G = 255 * factor * (t / 765) ** power + (red + blue) / 3
    return [min(1, max(0, v / 255)) for v in (G - red, G, G - blue)]

def solid(icao):
    """Where buildings and water are, 0.6 m per pixel, 9.8 km each way."""
    b = gzip.open(f"{ROOT}/fly/scenery/{icao}/buildings.bin").read(); nb, np_, _ = np.frombuffer(b[:12], "<i4"); v = np.frombuffer(b[12:], "<i2").astype("f8"); m = np.zeros((32768, 32768), "u1"); px = lambda p: np.round((np.asarray(p) * (1, -1) + 9830.4) / .6 * 16).astype("i4")
    for E, N, w, d, t, *_ in v[:7 * nb].reshape(-1, 7):
        c, s, a, e = math.cos(t / 1e4), math.sin(t / 1e4), w / 20, d / 20; cv2.fillPoly(m, [px([(E / 2 + c * i * a - s * j * e, N / 2 + s * i * a + c * j * e) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))])], 255, cv2.LINE_8, 4)
    o, end = 7 * nb, 7 * nb + np_
    while o < end: n = int(v[o]); cv2.fillPoly(m, [px(v[o + 3:o + 3 + 2 * n].reshape(-1, 2) / 2)], 255, cv2.LINE_8, 4); o += 3 + 2 * n
    sea = cv2.imread(f"{ROOT}/fly/scenery/{icao}/cover.png")[..., 1::-1]; return m, sea

# Aircraft the matching gets wrong (white on pale concrete, hidden by a shadow or a jet bridge), read off the photos by eye:
# east, north, heading, kind, size and, where the matching would only lead astray, 1. None: there is none, or none of these shapes is like it (gliders).
BY_EYE = {
    "LXGB": [(351, -81, None)],                                # a fighter on show
    "LOWI": [(309, -243, 170, "airliner", .78), (-1434, -483, None), (71, -404, 259, "lowwing", .95), (490, -214, 175, "airliner", .85), (627, -205, 172, "bizjet", .92), (649, -198, 168, "bizjet", .8),
             (70, 215, 181, "highwing", 1.15), (86, -354, None), (309, 232, 184, "highwing", .95), (704, -163, 260, "bizjet", .95), (749, -199, 262, "highwing", .9), (773, -156, 258, "highwing", .95),
             (777, -182, 259, "highwing", .9), (768, -131, 258, "lowwing", 1), (775, -170, 261, "lowwing", 1)],
    "KSFO": [(-1328, -826, 91, "airliner", .96), (-1084, -42, 167, "airliner", .87), (-980, 108, 295, "airliner", .85), (-942, 168, 291, "airliner", 1), (-688, -662, 294, "airliner", 1.15), (-680, 67, 254, "airliner", .9),
             (-567, -248, 333, "airliner", .88, 1), (-541, -507, 312, "airliner", .85), (-441, -292, 340, "airliner", .97), (-419, -251, 294, "airliner", .87), (42, -721, 59, "airliner", .93, 1), (-1874, 2046, None),
             (-960, 215, 174, "airliner", .72), (-942, 42, 215, "airliner", .78), (-865, -633, 46, "airliner", .93), (-770, 950, 298, "bizjet", 1.15), (-623, 967, 295, "bizjet", .95), (-592, 1018, 295, "bizjet", 1.25),
             (-583, 1040, 294, "bizjet", 1), (-563, 1152, 305, "bizjet", 1.75, 1), (-536, 838, None), (-538, 794, 295, "bizjet", 1.75), (-502, 877, 293, "bizjet", 1.75), (-734, 1010, 296, "highwing", 1.15), (-1358, 1259, None),
             (-1609, -82, 91, "widebody", .95), (-1604, -1, 156, "widebody", 1), (-1257, 1698, 66, "widebody", .9), (-1107, 2018, 62, "airliner", 1.15)]}

def pack(v):
    """parked.bin: all of one number together, each as the difference to the one before, low bytes, then high bytes."""
    a = np.array(v, "<i2").reshape(-1, 5); a[1:] -= a[:-1].copy(); return gzip.compress(b"".join(c.tobytes()[k::2] for c in a.T.copy() for k in (0, 1)), 9, mtime=0)

def write(icao, cache):
    M, P, sil, (house, sea) = Map(icao), Photo(icao, cache), silhouettes(), solid(icao); mpp = W / 2 ** Z / 256 * math.cos(math.radians(M.lat)); raw = [f for g in glob.glob(f"{cache}/{icao}_found_*.json") for f in json.load(open(g))]; cars = f"{cache}/{icao}_cars.json"; second = os.path.exists(cars)
    if second: raw = [f for f in raw if f[5] in ("plane", "helicopter", "large vehicle") and f[6] > .3] + [f for f in json.load(open(cars)) if f[6] > SURE[icao]]
    run = (math.sin(M.course), math.cos(M.course)); rng = np.random.default_rng(7); planes, cars, why = [], [], {}
    def wet(E, N): far = int(max(abs(E), abs(N)) > 6140); half = (6144, 20480)[far]; return sea[int((half - N) / 2 / half * sea.shape[0]), int((E + half) / 2 / half * sea.shape[0]), far] > 127      # the near map, or the middle one
    no = lambda k: why.__setitem__(k, why.get(k, 0) + 1)
    def once(list_, reach):                                    # the squares overlap: keep the surest of those at the same place
        out, grid = [], {}
        for f in sorted(list_, key=lambda f: -(f[6] + (.1 if f[7] > 40 else 0))):
            k = (int(f[0] // 200), int(f[1] // 200)); near = [q for i in (-1, 0, 1) for j in (-1, 0, 1) for q in grid.get((k[0] + i, k[1] + j), ())]
            if not any(math.hypot(f[0] - q[0], f[1] - q[1]) < reach(f, q) for q in near): out.append(f); grid.setdefault(k, []).append(f)
        return out
    def place(f):
        E, N = (float(v) for v in M.local(f[0], f[1])); s, c = E * run[0] + N * run[1], E * run[1] - N * run[0]; return E, N, abs(s) < M.length / 2 + 320 and abs(c) < M.width / 2 + 28
    for f in once([f for f in raw if f[5] in ("plane", "helicopter")], lambda f, q: .35 * max(f[2], f[3], q[2], q[3])):
        cx, cy, w, h, t, name, sure, _ = f; L, B = max(w, h) * mpp, min(w, h) * mpp; E, N, on = place(f)
        if on: no("on the runway"); continue
        # The box does not say where the nose is. A shadow is darker than the ground, so everything darker counts as ground.
        best = None; big = max(w, h) * mpp; n = int(big * 2 / PX); axis = math.atan2(math.cos(t), -math.sin(t))
        eye = next((e for e in BY_EYE.get(icao, []) if math.hypot(e[0] - E, e[1] - N) < max(6, .3 * big)), None)
        if eye and eye[2] is None: no("plane: not by eye"); continue
        if eye: cx, cy = (float(v) for v in M.pixel(*eye[:2])); E, N = eye[:2]; tries = [(math.radians(eye[2] + d), eye[3], eye[4] * z) for d in (-3, 0, 3) for z in (.95, 1, 1.05)] if len(eye) < 6 else [(math.radians(eye[2]), *eye[3:5])]
        else: tries = [(axis + turn * math.pi / 2 + lean, k, float(z)) for turn in range(4) for lean in (-.12, 0, .12) for k in sil if (k == "helicopter") == (name == "helicopter") for z in np.arange(SIZES[k][0], SIZES[k][1] + .01, .05) if .7 < max(sil[k][1:3]) * z / big < 1.45]
        seen = {}
        for head, k, size in tries:
            if head not in seen: im = P.cut(cx, cy, head, n, n, PX / mpp).astype("f4").mean(2); im = cv2.GaussianBlur(im, (0, 0), 1.2); im = np.maximum(im, np.median(im)); seen[head] = np.minimum(im, np.percentile(im, 99))
            im = seen[head]; m = cv2.resize(sil[k][0], None, fx=size, fy=size, interpolation=cv2.INTER_AREA); m = cv2.GaussianBlur(m, (0, 0), 1.2); q = m.shape[0]
            if q > n: a = (q - n) // 2; m = m[a:a + n, a:a + n]; q = m.shape[0]
            r = int(min(24, .2 * big / PX)) if not eye else 8 if len(eye) < 6 else 0       # so far it may slide
            full = np.zeros((n, n), "f4"); a = (n - q) // 2; full[a:a + q, a:a + q] = m; _, g, _, (x, y) = cv2.minMaxLoc(cv2.matchTemplate(im, full[r:n - r, r:n - r], cv2.TM_CCOEFF_NORMED))
            if best is None or g > best[0]: best = (g, k, size, head, (x - r) * PX, (y - r) * PX)
        if eye: best = (max(best[0], .9), *best[1:])
        if best is None or best[0] < .33: no("plane: no shape fits"); continue
        g, k, size, head, dx, dy = best; E += math.cos(head) * dx + math.sin(head) * -dy; N += -math.sin(head) * dx + math.cos(head) * -dy
        if wet(E, N): no("in the water"); continue
        planes.append([E, N, head, k, size, None, f, g])
    here = []
    for a in sorted(planes, key=lambda a: -a[7]):              # none through another
        r = lambda a: .42 * max(sil[a[3]][1], sil[a[3]][2]) * a[4]
        if any(math.hypot(a[0] - b[0], a[1] - b[1]) < .82 * (r(a) + r(b)) * (1 if a[4] * sil[a[3]][1] > 20 or b[4] * sil[b[3]][1] > 20 else .62) for b in here): no("plane too close to another"); continue
        here.append(a)
    planes = here; tails = [(.12, .24, .47), (.70, .14, .17), (.06, .43, .41), (.88, .64, .11), (.23, .25, .27), (.36, .18, .51), (.84, .84, .85)]
    for a in planes: a[5] = tails[int(rng.integers(7))]
    for f in sorted(once([f for f in raw if f[5] in ("small vehicle", "large vehicle")], lambda f, q: .55 * min(max(f[2], f[3]), max(q[2], q[3]), 20) + 2), key=lambda f: (f[0] // S, f[1] // S)):      # square by square, so that each photo is opened once
        cx, cy, w, h, t, name, sure, _ = f
        if h > w: w, h, t = h, w, t + math.pi / 2
        L, B = w * mpp, h * mpp; E, N, on = place(f)
        if max(abs(E), abs(N)) > 9800: no("too far"); continue
        if on: no("on the runway"); continue
        if not 1.2 < B < 4.2 or not 2.9 < L < 15.5 or L / B < 1.35: no("no vehicle's size"); continue
        i, j = int((9830.4 - N) / .6), int((E + 9830.4) / .6)
        if (house[i - 1:i + 2, j - 1:j + 2] > 0).any(): no("on or under a roof"); continue
        if wet(E, N): no("in the water"); continue
        head = math.atan2(math.cos(t), -math.sin(t)) + math.pi * int(rng.integers(2))
        if sure < (.7 if second else .3):                                          # the unsure ones: not among trees and not in deep shade
            around = P.cut(cx, cy, head, int(h * 2.2), int(w * 1.5), 1).astype("f4"); a, b = int(h * .55), int(w * .22); around[b:-b, a:-a] = np.nan; b, g, r = np.nanmedian(around.reshape(-1, 3), 0)
            if r + g + b < 165 or g > r + 4 and g > b + 8 and r + g + b < 330: no("among trees or in the dark"); continue
        im = P.cut(cx, cy, head, max(3, int(h * .5)), max(5, int(w * .72)), 1).reshape(-1, 3).astype("f4"); y = im.mean(1); col = im[(y >= np.percentile(y, 50)) & (y <= np.percentile(y, 90))].mean(0); rgb = as_shown(col, icao); pale = min(rgb) > .55; u = rng.random()
        if L < 5.35 or name == "small vehicle" and L < 6.3: k = "van" if L > 5.1 and pale and icao != "KSFO" else "pickup" if L > 5.15 and (icao == "KSFO" or u < .3) else "hatch" if L < 4.25 else "suv" if u < (.55 if icao == "KSFO" else .4) else "saloon"
        elif L < 7: k = "van"
        elif L < 10.3: k = "lorry"
        elif L < 13.6: k = "bus" if B < 3.4 and u < .5 or L > 11 and u < .8 else "lorry"
        else: no("longer than any shape"); continue
        size = min(1.12, max(.93, L / LONG[k])) if k != "lorry" else min(1.2, max(.85, L / 8.2)); cars.append([E, N, head, k, size, rgb, f, sure])
    cast = np.median([a[5] for a in cars], 0); cast = cast / cast.mean()                 # most cars are white, grey or black: what tint they share is the light's, and dark ones mirror the sky
    for a in cars:
        c = np.clip(np.array(a[5]) / cast, .02, 1); strong = (c.max() - c.min()) / c.max() - (.22 if c[0] < c[1] else 0); k = min(1, max(0, (strong - .12) / .2)); a[5] = [float(v) for v in np.clip(c.mean() + (c - c.mean()) * (.25 + 1.05 * k), .02, 1)]
    here, grid = [], {}
    def box(a, l, b): s, c = math.sin(a[2]), math.cos(a[2]); return [(a[0] + s * i * l / 2 + c * j * b / 2, a[1] + c * i * l / 2 - s * j * b / 2) for i, j in ((1, 1), (1, -1), (-1, -1), (-1, 1))]
    for a in sorted(cars, key=lambda a: -a[7]):
        q = np.float32(box(a, LONG[a[3]] * a[4] * .94, 1.75 if LONG[a[3]] < 6 else 2.5)); i, j = int(a[0] // 20), int(a[1] // 20)
        if any(cv2.intersectConvexConvex(q, o)[0] > .5 for x in (-1, 0, 1) for y in (-1, 0, 1) for o in grid.get((i + x, j + y), ())): no("vehicle too close to another"); continue
        under = [p for p in planes if math.hypot(a[0] - p[0], a[1] - p[1]) < .55 * max(sil[p[3]][1:3]) * p[4]]
        if any(abs((a[0] - p[0]) * math.cos(p[2]) - (a[1] - p[1]) * math.sin(p[2])) < 3.4 * p[4] and a[3] != "x" or p[3] in ("highwing", "lowwing", "bizjet", "helicopter") for p in under): no("under an aircraft"); continue
        grid.setdefault((i, j), []).append(q); here.append(a)
    cars = here; out = []
    for E, N, head, k, size, c, *_ in sorted(cars + planes, key=lambda a: (a[0] // 128, a[1] // 128, a[0])):      # neighbours together: then the file is half as large
        rgb = [int(round(v * m)) for v, m in zip(c, (31, 63, 31))]; out += [round(E / .3), round(N / .3), round(math.remainder(head, 2 * math.pi) * 50) * 200, KINDS.index(k) + 16 * round(size * 100), np.int16(np.uint16(rgb[0] << 11 | rgb[1] << 5 | rgb[2]))]
    open(f"{ROOT}/fly/scenery/{icao}/parked.bin", "wb").write(pack(out))
    json.dump([[float(a[0]), float(a[1]), float(a[2]), a[3], float(a[4]), [float(v) for v in a[5]], float(a[7])] for a in cars + planes], open(f"{cache}/{icao}_placed.json", "w")); count = {k: sum(a[3] == k for a in cars + planes) for k in KINDS}; print(icao, len(out) // 5, count, "left out:", why)

if __name__ == "__main__":
    a = argparse.ArgumentParser(); a.add_argument("icao"); a.add_argument("what"); a.add_argument("--cache", default="photos"); a.add_argument("--part", default="0/1"); a.add_argument("--model", default="yolo11m-obb.pt"); a.add_argument("--passes", type=int, default=9); a.add_argument("--reach", type=int, default=REACH); a = a.parse_args(); REACH = a.reach; os.makedirs(a.cache, exist_ok=True)
    if a.what == "fetch": fetch(a.icao, a.cache)
    if a.what == "find": find(a.icao, a.cache, *map(int, a.part.split("/")), a.model, a.passes)
    if a.what == "write": write(a.icao, a.cache)
