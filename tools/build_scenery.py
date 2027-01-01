#!/usr/bin/env python3
"""Builds the simulator's scenery, fly/scenery/<airport>/, from open data.

    python -m pip install numpy opencv-python-headless rasterio pyarrow shapely requests mgrs pillow
    python tools/build_scenery.py LOWI [--cache DIR]

Downloads (kept in the cache folder) and what they become:
  Copernicus Sentinel-2 true colour, 10 m      field / near / mid / far .avif: 4 km at 1 m, 12 km at 3 m,
                                               41 km at 10 m, 123 km at 60 m
  Overture Maps (buildings, roads, airport)    drawn into field and near.avif; buildings.bin
  ESA WorldCover 2021, 10 m                    cover.png (water), trees.png (forest, town)
  Terrain Tiles on AWS                         height.bin
Every picture is centred on the runway midpoint in the local frame of fly/js/geo.js, north up.
"""
import argparse, concurrent.futures as cf, gzip, io, json, math, os, pickle, re, struct, sys
import cv2, numpy as np, requests
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = 6371008.8
FIELD, NEAR, MID, FAR = 2048., 6144., 20480., 61440.       # half widths [m]
SENTINEL = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/"
COVER = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{}_Map.tif"
OVERTURE, RELEASE = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/", "release/2026-12-16.0/"
HEIGHT = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{}/{}/{}.png"
THEMES = {"building": ("theme=buildings/type=building", ["geometry", "height", "num_floors", "class", "subtype"]),
          "infra": ("theme=base/type=infrastructure", ["geometry", "class", "subtype"]),
          "water": ("theme=base/type=water", ["geometry", "class", "subtype"]),
          "land": ("theme=base/type=land_use", ["geometry", "class", "subtype"]),
          "ways": ("theme=transportation/type=segment", ["geometry", "class", "subtype"])}
ROOFS = {"LOWI": ((109, 74, 60), (123, 81, 64), (84, 73, 74), (138, 90, 68)), "KSFO": ((141, 135, 128), (164, 156, 144), (111, 106, 102), (150, 128, 112)), "LXGB": ((168, 100, 74), (178, 116, 84), (192, 182, 166), (150, 87, 63)),
         "NZQN": ((75, 78, 82), (91, 95, 99), (63, 66, 69), (106, 91, 80)), "EGLC": ((107, 74, 62), (90, 79, 76), (122, 85, 70), (77, 74, 75))}      # as in fly/js/scenery.js
RUNWAY_WIDTH = {"KSFO": 61, "EGLC": 30}                    # other runways of the airport; 45 m elsewhere
os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
if os.environ.get("SSL_CERT_FILE"): os.environ.setdefault("CURL_CA_BUNDLE", os.environ["SSL_CERT_FILE"])
web = requests.Session(); web.mount("https://", requests.adapters.HTTPAdapter(pool_maxsize=24))


def midpoint(icao):
    js = open(os.path.join(ROOT, "fly/js/airports.js")).read(); js = js[js.index(f'icao: "{icao}"'):]
    la, lo = (([float(v) for v in re.findall(rf"{k}: (-?[\d.]+)", js)[:2]]) for k in ("lat", "lon"))
    return sum(la) / 2, sum(lo) / 2, math.atan2((lo[1] - lo[0]) * math.cos(math.radians(la[0])), la[1] - la[0])


class Place:
    def __init__(self, icao, cache): self.icao, self.cache, (self.lat, self.lon, self.course) = icao, cache, midpoint(icao)
    def latlon(self, E, N):
        la = self.lat + np.degrees(N / R); return la, self.lon + np.degrees(E / (R * np.cos(np.radians(la))))
    def local(self, xy):
        xy = np.asarray(xy); return np.c_[R * np.cos(np.radians(xy[:, 1])) * np.radians(xy[:, 0] - self.lon), R * np.radians(xy[:, 1] - self.lat)]
    def grid(self, half, n):                                # pixel centres, row 0 in the north
        p = (np.arange(n) + .5) / n * 2 * half - half; E, N = np.meshgrid(p, -p); return self.latlon(E, N)
    def keep(self, name, make):
        f = os.path.join(self.cache, f"{self.icao}_{name}")
        if not os.path.exists(f):
            print("  fetching", name, flush=True); v = make(); pickle.dump(v, open(f, "wb"), 4)
        return pickle.load(open(f, "rb"))


# ------------------------------------------------------------------ satellite pictures
def scenes(tile, months):
    z, b, g = int(tile[:-3]), tile[-3], tile[-2:]
    def ls(p): return re.findall(r"<Prefix>(sentinel-s2-l2a-cogs/.*?)</Prefix>", web.get(SENTINEL, params={"list-type": "2", "prefix": p, "delimiter": "/"}).text)
    def meta(p):
        n = p.rstrip("/").split("/")[-1]
        try: q = web.get(SENTINEL + p + n + ".json", timeout=30).json()["properties"]
        except Exception: return 999, p, n
        return q.get("eo:cloud_cover", 99) + .02 * (q.get("s2:nodata_pixel_percentage") or 0), p + "TCI.tif", n
    ps = [x for y in (2026, 2025) for m in months for x in ls(f"sentinel-s2-l2a-cogs/{z}/{b}/{g}/{y}/{m}/") if x.count("/") == 7]
    with cf.ThreadPoolExecutor(12) as ex: return sorted(ex.map(meta, ps))[:12]


def sample(url, la, lo, res):
    import rasterio; from rasterio.warp import transform; from rasterio.windows import Window
    with rasterio.open("/vsicurl/" + url) as d:
        n = la.shape[0]; qi = np.round(np.linspace(0, n - 1, n // 32 + 1)).astype(int); g = np.ix_(qi, qi)   # exact on a coarse grid, linear between
        x, y = transform("EPSG:4326", d.crs, lo[g].ravel(), la[g].ravel()); T = ~d.transform
        u = (np.arange(n) / (n - 1) * (len(qi) - 1)).astype("f4"); U, V = np.meshgrid(u, u)
        c, r = (cv2.remap(z.reshape(len(qi), -1).astype("f4"), U, V, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE) for z in (T.a * np.asarray(x) + T.c, T.e * np.asarray(y) + T.f))
        ok = (c > 0) & (r > 0) & (c < d.width) & (r < d.height)
        if not ok.any(): return None
        c0, c1 = max(0, int(c[ok].min()) - 8), min(d.width, int(c[ok].max()) + 8); r0, r1 = max(0, int(r[ok].min()) - 8), min(d.height, int(r[ok].max()) + 8)
        k = max(1, int(res / 10)); w, h = max(1, (c1 - c0) // k), max(1, (r1 - r0) // k)
        a = d.read(window=Window(c0, r0, c1 - c0, r1 - r0), out_shape=(3, h, w), resampling=rasterio.enums.Resampling.average if k > 1 else rasterio.enums.Resampling.nearest)
        return cv2.remap(np.moveaxis(a, 0, -1), ((c - c0) / (c1 - c0) * w - .5).astype("f4"), ((r - r0) / (r1 - r0) * h - .5).astype("f4"), cv2.INTER_CUBIC if k == 1 else cv2.INTER_LINEAR, borderValue=(0, 0, 0))


def mosaic(p, half, n):
    import mgrs
    m = mgrs.MGRS(); la, lo = p.grid(half, n); q = np.linspace(0, n - 1, 41).astype(int)     # close together: some squares are narrow strips
    ts = [m.toMGRS(la[i, j], lo[i, j], MGRSPrecision=0) for i in q for j in q]; home = m.toMGRS(p.lat, p.lon, MGRSPrecision=0)
    months = (1, 2, 3, 11, 12) if p.lat < 0 else (5, 6, 7, 8, 9)
    out = np.zeros((n, n, 3), "u1"); have = np.zeros((n, n), bool); day = None
    for t in [home] + [t for t in sorted(set(ts), key=lambda t: -ts.count(t)) if t != home]:
        ss = p.keep(f"scenes_{t}", lambda: scenes(t, months)); ss = [s for s in ss if s[0] < 8] or ss[:3]
        if day: ss = sorted(ss, key=lambda s: (s[2].split("_")[2][:8] != day, s[0]))          # the same day first: one light
        for s in ss[:5]:
            if have.all(): break
            o = sample(SENTINEL + s[1], la, lo, 2 * half / n)
            if o is None: break
            v = cv2.erode((o.max(-1) > 0).astype('u1'), np.ones((5, 5))) > 0; new, lap = v & ~have, v & have            # without its rim, which fades to black
            if new.sum() < 50: continue
            if lap.sum() > 4000: o = np.clip(o * np.clip(out[lap].astype("f4").mean(0) / np.maximum(o[lap].astype("f4").mean(0), 1), .7, 1.4), 0, 255).astype("u1")   # match colours
            out[new] = o[new]; have |= v; day = day or s[2].split("_")[2][:8]
    if not have.all():                                       # the little that no picture shows: smeared from the edge
        f, w = out.astype("f4"), have.astype("f4"); f, w = (cv2.GaussianBlur(cv2.resize(x, (256, 256), interpolation=cv2.INTER_AREA), (0, 0), 14) for x in (f * w[..., None], w))
        out[~have] = cv2.resize(np.clip(f / np.maximum(w, 1e-3)[..., None], 0, 255), (n, n))[~have].astype("u1")
    return out


# ------------------------------------------------------------------ land cover, heights, map
def cover(p, half, n):
    import rasterio
    la, lo = p.grid(half, n); out = np.zeros((n, n), "u1"); full = half < 30000; k = 12000 if full else 1500
    for y in range(math.floor(la.min() / 3) * 3, math.floor(la.max() / 3) * 3 + 1, 3):
        for x in range(math.floor(lo.min() / 3) * 3, math.floor(lo.max() / 3) * 3 + 1, 3):
            try: d = rasterio.open("/vsicurl/" + COVER.format(f"{'N' if y >= 0 else 'S'}{abs(y):02d}{'E' if x >= 0 else 'W'}{abs(x):03d}"))
            except rasterio.errors.RasterioIOError: continue             # no file: open sea
            c, r = (lo - x) * k, (y + 3 - la) * k; ok = (c >= 0) & (r >= 0) & (c < 3 * k) & (r < 3 * k)
            if not ok.any(): continue
            c0, c1, r0, r1 = int(c[ok].min()), int(c[ok].max()) + 1, int(r[ok].min()), int(r[ok].max()) + 1
            m = d.read(1, window=rasterio.windows.Window(c0, r0, c1 - c0, r1 - r0)) if full else d.read(1, out_shape=(3 * k, 3 * k))[r0:r1, c0:c1]
            out[ok] = m[(r[ok] - r0).astype(int).clip(0, r1 - r0 - 1), (c[ok] - c0).astype(int).clip(0, c1 - c0 - 1)]
    return out


def heights(p, half, n, z):                                  # n x n nodes from edge to edge, row 0 in the north, sea at 0
    from PIL import Image
    g = np.linspace(-half, half, n); la, lo = p.latlon(*np.meshgrid(g, -g))
    X = (lo + 180) / 360 * 2 ** z * 256 - .5; Y = (1 - np.log(np.tan(np.pi / 4 + np.radians(la) / 2)) / np.pi) / 2 * 2 ** z * 256 - .5
    x0, x1, y0, y1 = int(X.min() // 256), int((X.max() + 1) // 256), int(Y.min() // 256), int((Y.max() + 1) // 256)
    m = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), "f4")
    def put(t):
        r = web.get(HEIGHT.format(z, *t), timeout=30); r.raise_for_status(); d = np.asarray(Image.open(io.BytesIO(r.content)).convert("RGB")).astype("f4")
        m[(t[1] - y0) * 256:(t[1] - y0 + 1) * 256, (t[0] - x0) * 256:(t[0] - x0 + 1) * 256] = d[..., 0] * 256 + d[..., 1] + d[..., 2] / 256 - 32768
    with cf.ThreadPoolExecutor(24) as ex: list(ex.map(put, [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]))
    step = (2 * half / (n - 1)) / (156543.03 * math.cos(math.radians(p.lat)) / 2 ** z)
    if step > 1.3: m = cv2.GaussianBlur(m, (0, 0), step * .45)
    return np.maximum(cv2.remap(m, (X - x0 * 256).astype("f4"), (Y - y0 * 256).astype("f4"), cv2.INTER_LINEAR), 0)


class Remote(io.RawIOBase):                                  # a file read by HTTP ranges
    def __init__(self, key, size): self.key, self.size, self.at = key, size, 0
    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.at
    def seek(self, o, w=0): self.at = o if w == 0 else self.at + o if w == 1 else self.size + o; return self.at
    def read(self, n=-1):
        n = self.size - self.at if n < 0 else min(n, self.size - self.at)
        if not n: return b""
        for _ in range(4):
            r = web.get(OVERTURE + self.key, headers={"Range": f"bytes={self.at}-{self.at + n - 1}"}, timeout=60)
            if len(r.content) == n: self.at += n; return r.content
        raise OSError(self.key)


def overture(p, theme, km=9.):
    import pyarrow.parquet as pq
    folder, cols = THEMES[theme]; dy = km / 111.2; dx = dy / math.cos(math.radians(p.lat)); files, tok = [], None
    while True:
        t = web.get(OVERTURE, params={"list-type": "2", "prefix": RELEASE + folder + "/", **({"continuation-token": tok} if tok else {})}).text
        files += [(k, int(s)) for k, s in re.findall(r"<Key>(.*?)</Key>.*?<Size>(\d+)</Size>", t)]; m = re.search("<NextContinuationToken>(.*?)<", t)
        if not m: break
        tok = m[1]
    def foot(f):                                             # which row groups touch the area
        k, s = f; a = web.get(OVERTURE + k, headers={"Range": f"bytes={s - 65536}-{s - 1}"}, timeout=60).content; n = struct.unpack("<I", a[-8:-4])[0]
        if n + 8 > len(a): a = web.get(OVERTURE + k, headers={"Range": f"bytes={s - n - 8}-{s - 1}"}, timeout=60).content
        m = pq.read_metadata(io.BytesIO(b"PAR1" + a[-(n + 8):])); g0 = m.row_group(0); at = {g0.column(i).path_in_schema: i for i in range(g0.num_columns)}; hit = []
        for j in range(m.num_row_groups):
            st = lambda c: m.row_group(j).column(at["bbox." + c]).statistics
            if st("xmin").min < p.lon + dx and st("xmax").max > p.lon - dx and st("ymin").min < p.lat + dy and st("ymax").max > p.lat - dy: hit.append((k, s, j))
        return hit
    def rows(h):
        t = pq.ParquetFile(Remote(h[0], h[1]), pre_buffer=True).read_row_group(h[2], columns=cols + ["bbox"]); b = t.column("bbox").combine_chunks(); g = lambda c: b.field(c).to_numpy(zero_copy_only=False)
        t = t.filter((g("xmin") < p.lon + dx) & (g("xmax") > p.lon - dx) & (g("ymin") < p.lat + dy) & (g("ymax") > p.lat - dy)); return [t.column(c).to_pylist() for c in cols]
    with cf.ThreadPoolExecutor(12) as ex:
        out = [[] for _ in cols]
        for part in ex.map(rows, [h for hs in ex.map(foot, files) for h in hs]):
            for o, v in zip(out, part): o += v
    return dict(zip(cols, out))


# ------------------------------------------------------------------ baking
def draw(p, maps, parts, feats, found, mid, wc, half):
    """The ground seen from above: the satellite's colours, sharpened with everything the map knows. One 4096 px square."""
    n = 4096; px = 2 * half / n; rng = np.random.default_rng(5)
    def pix(en): return np.round(np.c_[(en[:, 0] + half) / px, (half - en[:, 1]) / px] * 16 - 8).astype(np.int32)       # OpenCV fixed point, 4 fraction bits
    def inside(en): return en[:, 0].max() > -half and en[:, 0].min() < half and en[:, 1].max() > -half and en[:, 1].min() < half
    def poly(img, g, col):
        for q in parts(g):
            if q.geom_type != "Polygon": continue
            e = p.local(q.exterior.coords)
            if inside(e): cv2.fillPoly(img, [pix(e)] + [pix(p.local(i.coords)) for i in q.interiors], col, cv2.LINE_AA, 4)
    def line(img, g, w, col):
        for q in parts(g):
            if q.geom_type != "LineString": continue
            e = p.local(q.coords)
            if inside(e): cv2.polylines(img, [pix(e)], False, col, max(1, int(round(w / px))), cv2.LINE_AA, 4)
    def crop(a, how):                                         # this square out of the 41 km picture
        c = (((np.arange(n) + .5) * px - half + MID) / (2 * MID / a.shape[0]) - .5).astype("f4"); return cv2.remap(a, *np.meshgrid(c, c), how)
    noise = lambda s: cv2.resize(rng.standard_normal((n // s + 2,) * 2).astype("f4"), (n, n), interpolation=cv2.INTER_CUBIC)

    base = crop(mid, cv2.INTER_CUBIC).astype("f4"); base += .7 * (base - cv2.GaussianBlur(base, (0, 0), 9 / px)); cls = crop(wc, cv2.INTER_NEAREST); wat = (cls == 80) | (cls == 0)
    fine, some, big = noise(1), noise(3), noise(12)
    amp = cv2.GaussianBlur(np.where(cls == 10, .16, .055).astype("f4"), (0, 0), 6); base *= (1 + amp * (.35 * fine + .8 * some + .35 * big))[..., None]
    mask = lambda: np.zeros((n, n), "u1")
    typical = lambda m, d: np.median(base[m], axis=0) if m.sum() > 300 else np.array(d, "f4")
    field, pave, conc, road, rail, path, roof, shade, wet = (mask() for _ in range(9)); img = base
    for g, s, c in feats("infra"):
        if s == "airport":
            if c in ("airport", "international_airport", "military_airport", "heliport"): poly(field, g, 255)
            elif c == "apron": poly(conc, g, 255)
            elif c in ("taxiway", "taxilane"): poly(pave, g, 255); line(pave, g, 26 if p.icao == "KSFO" else 20, 255)
            elif c in ("runway", "stopway"): poly(pave, g, 255); line(pave, g, RUNWAY_WIDTH.get(p.icao, 45), 255)
            elif c == "helipad": poly(pave, g, 255)
        elif c == "parking": poly(conc, g, 150)
        elif s == "pier": poly(conc, g, 220); line(conc, g, 4, 220)
    def put(m, col, s=.05):
        nonlocal img
        w = (m.astype("f4") / 255)[..., None]; img = img * (1 - w) + np.asarray(col, "f4") * (1 + s * fine + s * some)[..., None] * w
    grass, water = typical((field > 0) & ((cls == 30) | (cls == 60)), (86, 92, 58)), typical(wat, (22, 44, 52))
    grass = grass * .45 + np.array((106, 114, 74)) * .55                                      # mown grass: paler than the meadows around
    put((cv2.GaussianBlur(field, (0, 0), 3) * .75 * ~wat).astype("u1"), grass, .065)
    img = np.clip(img, 0, 255).astype("u1")
    turf = {"pitch": (74, 104, 54), "fairway": (92, 122, 62), "green": (112, 146, 78), "tee": (100, 130, 66), "bunker": (196, 184, 150), "playground": (150, 130, 104)}
    for g, s, c in feats("land"):
        if c in turf: poly(img, g, turf[c])
    for g, s, c in feats("water"):
        if c not in ("bay", "cape", "spring", "waterfall", "swimming_pool", "strait", "ocean", "sea"):
            poly(wet, g, 255); line(wet, g, {"river": 10, "canal": 8}.get(c, 2.5), 255)
    put(wet, water, .02); put(conc, (128, 127, 122))
    width = {"motorway": 20, "trunk": 14, "primary": 11, "secondary": 10, "tertiary": 8.5, "residential": 7, "unclassified": 7, "living_street": 6, "service": 4.5, "track": 3, "unknown": 5, "pedestrian": 5, "cycleway": 2.6, "footway": 1.8, "path": 1.6}
    marked = []
    for g, s, c in feats("ways"):
        if s == "road" and c in width:
            line(path if c in ("track", "path", "footway") else road, g, width[c], 255)
            if c in ("motorway", "trunk", "primary", "secondary"): marked.append(g)
        elif s == "rail" and c not in ("subway", "monorail"): line(rail, g, 5, 255)
    put(cv2.GaussianBlur(path, (3, 3), 0) // 2, (150, 140, 118)); put(rail, (92, 84, 78)); put(road, (98, 98, 99)); img = np.clip(img, 0, 255).astype("u1")
    for g in marked: line(img, g, 1.5, (168, 167, 160))
    put(pave, (74, 75, 77)); img = np.clip(img, 0, 255).astype("u1")
    for g, s, c in feats("infra"):
        if s == "airport" and c == "taxiway": line(img, g, 1, (178, 150, 44))

    sun = np.array([-.8, .55 if p.lat > 0 else -.55])          # shadows as in the pictures, taken in the morning
    tops = np.zeros((n, n, 3), "u1")
    for _, area, t, kind, e, dist in found:
        if inside(e): cv2.fillPoly(tops, [pix(e)], ROOFS.get(p.icao, ROOFS["LOWI"])[int(e[0, 0] * 7 + e[0, 1] * 3) % 4] if kind < 2 else ((150, 149, 145), (122, 122, 120), (168, 167, 162))[int(e[0, 0]) % 3], cv2.LINE_8, 4); cv2.fillPoly(roof, [pix(e)], 255, cv2.LINE_AA, 4); cv2.fillPoly(shade, [pix(e + sun * min(t, 40) * .6)], 255, cv2.LINE_AA, 4)
    img = (img * (1 - (cv2.GaussianBlur(shade, (0, 0), 1.2) / 255. * .38)[..., None])).astype("f4"); img = img * (1 - roof[..., None] / 255. * .85) + tops * (roof[..., None] / 255. * .85)
    return np.clip(img, 0, 255), conc, roof, cv2.max(cv2.max(cv2.max(pave, conc), road), cv2.max(roof, rail)), wet, wat, cls, field


def houses(p, B, parts):
    """Every building near the airport once, none inside another: [rank, area, height, kind, outline, distance]."""
    import shapely
    run = np.array([math.sin(p.course), math.cos(p.course)]); side = np.array([run[1], -run[0]]); found = []
    for g, H, f, c, s in zip(*(B[k] for k in ("geometry", "height", "num_floors", "class", "subtype"))):
        for q in parts(g):
            if q.geom_type != "Polygon": continue
            e = p.local(q.exterior.coords); ctr = (e.min(0) + e.max(0)) / 2; dist = math.hypot(*ctr); x, y = e.T; area = abs(np.dot(x[:-1], y[1:]) - np.dot(x[1:], y[:-1])) / 2
            if dist > 9000 or area < 18 or p.icao == "EGLC" and area < 150 and math.hypot(ctr[0] + 107, ctr[1] + 111) < 9: continue      # London: a hut in the middle of the stands
            # with a height from the map, its number of floors, or its kind and size
            t = (H or (f * 3.1 + 1 if f else 14 if c in ("apartments", "hotel", "office", "hospital") else 16 if c in ("church", "cathedral") else 3.2 if c in ("shed", "garage", "garages", "roof", "allotment_house", "hut", "carport", "service")
                 else 10 if s in ("industrial", "commercial", "transportation") or area > 1800 else 5.5 if area < 70 else 7.5 if area < 260 else 10.5))
            kind = 3 if t > 28 else 2 if s in ("industrial", "commercial", "transportation") or area > 1500 else 1 if c in ("apartments", "office", "hotel") or t > 11 else 0
            found.append((math.hypot(ctr @ side, max(0, abs(ctr @ run) - 1500) * .55) / 1000 - math.log2(max(area, 20) / 60) * 1.1 - (t > 25) * 3, area, t, kind, e, dist))
    # the map also holds buildings drawn twice and parts of buildings: a smaller one that lies mostly inside a larger one stays only if it is a tower that rises out of it
    shapes = np.array([shapely.make_valid(shapely.Polygon(f[4])) for f in found], object); tree = shapely.STRtree(shapes); size = shapely.area(shapes); out = set()
    a, b = tree.query(shapes, predicate="intersects"); k = (size[a] < size[b]) | ((size[a] == size[b]) & (a < b)); a, b = a[k], b[k]
    share = shapely.area(shapely.intersection(shapes[a], shapes[b])) / np.maximum(size[a], 1)
    for i, j, s in zip(a, b, share):
        if s > .3 and not (s > .95 and found[i][2] > found[j][2] + 4): out.add(i)
    return [f for i, f in enumerate(found) if i not in out]


def wings(e):
    """The outline as one to four upright boxes [middle, size, turn], or None if boxes do not fit it: found on a grid laid along its walls."""
    (cx, cy), (w, d), ang = cv2.minAreaRect(e.astype("f4")); a = math.radians(ang); c, s = math.cos(a), math.sin(a); M = np.array([[c, s], [-s, c]])
    q = (e - (cx, cy)) @ M.T; step = max(.25, max(w, d) / 160); n, m = int(d / step) + 1, int(w / step) + 1; full = np.zeros((n, m), "u1")
    cv2.fillPoly(full, [np.round((q + (w / 2, d / 2)) / step * 16).astype("i4")], 1, cv2.LINE_8, 4); left, area, out = full.copy(), full.sum(), []
    if area / full.size > .93: return [(cx, cy, w, d, a)]
    while len(out) < 4 and left.sum() > .05 * area:
        best, h = (0,), np.zeros(m, int)                       # the largest box that still fits into what is left
        for r in range(n):
            h = np.where(left[r], h + 1, 0); stack = []
            for k in range(m + 1):
                v, at = h[k] if k < m else 0, k
                while stack and stack[-1][1] >= v:
                    at, u = stack.pop()
                    if u * (k - at) > best[0]: best = (u * (k - at), r - u + 1, r + 1, at, k)
                stack.append((at, v))
        if best[0] * step * step < max(8, .09 * area * step * step) or min(best[2] - best[1], best[4] - best[3]) * step < 2.2: break
        _, r0, r1, k0, k1 = best; left[r0:r1, k0:k1] = 0; x, y = ((k0 + k1) * step - w) / 2, ((r0 + r1) * step - d) / 2; out.append((cx + c * x - s * y, cy + s * x + c * y, (k1 - k0) * step, (r1 - r0) * step, a))
    return out if out and left.sum() < .16 * area else None


def shapes(p, found):
    """buildings.bin: boxes for what is made of right angles, true outlines for the rest. A box never reaches into the neighbour."""
    import shapely
    found = sorted(found, key=lambda t: t[0])[:34000]; plan = np.array([shapely.make_valid(shapely.Polygon(f[4])) for f in found], object); tree = shapely.STRtree(plan); boxes, polys = [], []
    for i, (_, area, t, kind, e, dist) in enumerate(found):
        if len(boxes) >= 7 * 40000: break
        fit = wings(e) if area < 1500 or len(e) < 6 else None
        near = plan[i].buffer(.6) if kind == 0 else None; row = 8 * (kind == 0 and any(q != i and found[q][2] > t - 3 and near.intersection(plan[q]).area > 1.8 for q in tree.query(near)))    # 8: stands wall to wall with a neighbour
        for k in ((1, .95, .9, .84) if area < 450 else (1,)):      # a house may be drawn a little smaller to keep clear of its neighbour
            if not fit: break
            u = shapely.union_all([shapely.Polygon([(x + math.cos(a) * j * w * k / 2 - math.sin(a) * i2 * d * k / 2, y + math.sin(a) * j * w * k / 2 + math.cos(a) * i2 * d * k / 2) for j, i2 in ((-1, -1), (1, -1), (1, 1), (-1, 1))]) for x, y, w, d, a in fit])
            over = u.difference(plan[i])
            if not any(q != i and over.intersection(plan[q]).area > max(1.5, .02 * min(area, plan[q].area)) for q in tree.query(u)):
                x0, y0, w0, d0, a0 = fit[0]; pitched = min(w0, d0) < 16 and max(w0, d0) < 45 and kind == 0
                for n, (x, y, w, d, a) in enumerate(fit):
                    if n and pitched:                              # a wing's roof runs on into the main one
                        c, s = math.cos(a), math.sin(a); dx, dy = x0 - x, y0 - y; u0, v0 = c * dx + s * dy, c * dy - s * dx
                        if w >= d and abs(abs(u0) - (w + w0) / 2) < .6: r = w0 / 2 if w0 < d0 else 0; x += math.copysign(r / 2, u0) * c; y += math.copysign(r / 2, u0) * s; w += r
                        elif d > w and abs(abs(v0) - (d + d0) / 2) < .6: r = d0 / 2 if d0 < w0 else 0; x -= math.copysign(r / 2, v0) * s; y += math.copysign(r / 2, v0) * c; d += r
                    boxes += [round(x * 2), round(y * 2), round(w * k * 10), round(d * k * 10), round(math.remainder(a, math.pi) * 1e4), round(t * 10), kind + row + 4 * (n > 0)]    # 4: belongs to the box before it
                break
        else: fit = None
        if fit: continue
        for tight in (.6, .3, 0):
            z = cv2.approxPolyDP(e[:-1].astype("f4")[:, None], tight, True)[:, 0] if tight else e[:-1]
            z = np.round(z * 2).astype(int); z = z[np.any(z != np.roll(z, 1, 0), 1)]
            if len(z) >= 3 and shapely.Polygon(z).is_valid: break
        else: continue
        polys += [len(z), int(t * 10), kind + row] + z.ravel().tolist()
    return boxes, polys


def bake(p, out):
    import shapely
    maps = {t: p.keep(t, lambda: overture(p, t)) for t in THEMES}
    far, mid = p.keep("far", lambda: mosaic(p, FAR, 2048)), p.keep("mid", lambda: mosaic(p, MID, 4096))
    wc, wcf = p.keep("cover", lambda: cover(p, MID, 2048)), p.keep("coverfar", lambda: cover(p, FAR, 2048))
    h, hf = p.keep("height", lambda: heights(p, MID, 1537, 12)), p.keep("heightfar", lambda: heights(p, FAR, 1025, 10))
    os.makedirs(out, exist_ok=True)
    def parts(g): g = shapely.from_wkb(g); return list(g.geoms) if hasattr(g, "geoms") else [g]
    def feats(t): d = maps[t]; return zip(d["geometry"], d["subtype"], d["class"])
    found = houses(p, maps["building"], parts); big_ones = [e for _, area, _, _, e, dist in found if area > 700 and dist < 3500]
    (field_img, conc, roof, *_), (near_img, _, near_roof, hard, wet_near, wat, cls, grounds) = (draw(p, maps, parts, feats, found, mid, wc, half) for half in (FIELD, NEAR))
    boxes, polys = shapes(p, found)                           # first what stands near the approaches or is large; the rest stays in the picture only
    stands = []                                               # an airliner at each gate: nose to the building, clear of the others
    for g in [p.local(np.array(shapely.from_wkb(g).coords))[0] for g, s, c in feats("infra") if c == "airport_gate"]:
        best = None
        for e in big_ones:
            a, b = e[:-1], e[1:]; ab = b - a; k = np.clip(((g - a) * ab).sum(1) / np.maximum((ab ** 2).sum(1), 1e-6), 0, 1); q = a + ab * k[:, None]; d = np.hypot(*(q - g).T); i = int(d.argmin())
            if best is None or d[i] < best[0]: best = (d[i], q[i], ab[i] / max(np.hypot(*ab[i]), 1e-6), e)
        if best is None or best[0] > 60: continue
        _, q, along, e = best; out_n = np.array([along[1], -along[0]])
        if cv2.pointPolygonTest(e.astype("f4")[:, None], tuple(map(float, q + out_n * 2)), False) > 0: out_n = -out_n
        c = q + out_n * 25; tail = q + out_n * 44; r, k = int(FIELD - c[1]), int(c[0] + FIELD); r2, k2 = int(FIELD - tail[1]), int(tail[0] + FIELD)
        if max(map(abs, (*c, *tail))) > FIELD - 5 or conc[r, k] < 200 or conc[r2, k2] < 200 or roof[r, k] or roof[r2, k2] or any(math.hypot(*(c - s[:2])) < 38 for s in stands): continue
        stands.append([*c, math.atan2(-out_n[0], -out_n[1])])
    if p.icao == "EGLC": stands[0][:2] = -256, -136; stands += [(-640, -96, -3.0932), (-558, -96, -3.0932), (-478, -96, -3.0932)]      # gates along the narrow west pier, where the apron ends right behind the tail; the first moves from between two stands onto one
    i2 = lambda v: np.clip(np.array(v, "i8"), -32767, 32767).astype("<i2").tobytes()
    open(f"{out}/buildings.bin", "wb").write(gzip.compress(np.array([len(boxes) // 7, len(polys), 0], "<i4").tobytes() + i2(boxes) + i2(polys), 9))
    if p.icao in ("NZQN", "EGLC"):                            # no open aerial photo: an airliner at each gate, and nothing else. For the others tools/find_parked.py writes parked.bin
        tails = (0x19EF, 0xB125, 0x0B6D, 0xE503); wrap = lambda v: v - 65536 if v > 32767 else v
        open(f"{out}/parked.bin", "wb").write(gzip.compress(np.array([v for i, s in enumerate(stands) for v in (round(s[0] * 5), round(s[1] * 5), round(s[2] * 1e4), 11 + 16 * (85 if p.icao == "EGLC" else 100), wrap(tails[i % 4]))], "<i2").tobytes(), 9))

    # one grade for all pictures: open the shadows, a little more colour
    def grade(x): f = np.clip(x.astype("f4") / 255 * 1.04, 0, 1) ** .86; g = f.mean(-1, keepdims=True); return (np.clip(g + (f - g) * 1.18, 0, 1) * 255 + .5).astype("u1")
    for name, x, q in (("field", field_img, 55), ("near", near_img, 52), ("mid", mid, 50), ("far", far, 55)):
        im = Image.fromarray(grade(x)); im.save(f"{out}/{name}.avif", "AVIF", quality=q, speed=5)
        if name != "far": im.resize((768, 768), Image.LANCZOS).save(f"{out}/{name}-quick.avif", "AVIF", quality=48, speed=5)      # shown first
    # cover.png: water far / near / mid; trees.png: forest and town near (12 m) / mid (40 m) in steps of 80, town lights
    no = cv2.dilate(hard, np.ones((3, 3))) > 90
    wat_near = np.where((wat | (wet_near > 90)) & (hard < 90), 255, 0).astype("u1")
    ch = [((wcf == 80) | (wcf == 0)) * 255, cv2.resize(wat_near, (2048, 2048), interpolation=cv2.INTER_AREA), ((wc == 80) | (wc == 0)) * 255]
    cv2.imwrite(f"{out}/cover.png", np.dstack(ch).astype("u1")[..., ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 9])
    dry = ~no & (wat_near == 0) & (grounds < 128); t = np.where((cls == 10) & dry, 2, np.where(((cls == 50) | (cls == 30)) & dry & (cv2.dilate(near_roof, np.ones((13, 13))) > 0), 1, 0)).astype("u1")[1::4, 1::4]
    m = np.where(wc == 10, 2, np.where(wc == 50, 1, 0)).astype("u1")[::2, ::2]; town = cv2.resize(cv2.GaussianBlur((wc == 50).astype("f4") * 255, (0, 0), 1.5), (1024, 1024), interpolation=cv2.INTER_AREA)
    cv2.imwrite(f"{out}/trees.png", np.dstack([t * 80, m * 80, town.astype("u1")])[..., ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 9])
    # height.bin: steps of 0.25 m and 1 m, plane predictor, low bytes then high bytes
    def pack(v, q):
        v = np.round(v / q).astype("i4"); g = np.zeros_like(v); g[1:, 1:] = v[:-1, 1:] + v[1:, :-1] - v[:-1, :-1]; g[0, 1:] = v[0, :-1]; g[1:, 0] = v[:-1, 0]
        d = v - g; z = ((d << 1) ^ (d >> 31)).astype("<u2").ravel().view("u1"); return z[::2].tobytes() + z[1::2].tobytes()
    open(f"{out}/height.bin", "wb").write(gzip.compress(pack(h, .25) + pack(hf, 1.), 9))
    print(p.icao, len(boxes) // 7, "boxes,", len(found), "buildings in the area,", len(stands), "stands,", {f: os.path.getsize(f"{out}/{f}") // 1024 for f in sorted(os.listdir(out))}, "KB")


if __name__ == "__main__":
    a = argparse.ArgumentParser(description=__doc__.split("\n")[0]); a.add_argument("airport"); a.add_argument("--cache", default=os.path.expanduser("~/.cache/wingwright-scenery")); a = a.parse_args()
    os.makedirs(a.cache, exist_ok=True); bake(Place(a.airport, a.cache), os.path.join(ROOT, "fly/scenery", a.airport))
