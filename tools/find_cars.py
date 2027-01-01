#!/usr/bin/env python3
"""The second, sharper look for cars. Ready-made finders miss about half of the cars in soft, pale photos such as those of San Francisco.
This small network learns from what tools/find_parked.py found in all three photos, sees every photo also blurred, pale and tinted,
then learns once more from its own sure finds, and looks at everything again.

    python tools/find_parked.py LOWI fetch|find        (also KSFO and LXGB)
    python tools/find_cars.py learn [--cache DIR] [--minutes 22]      twice as long on four slow processor cores as the first round needs
    python tools/find_cars.py look LOWI                writes <cache>/LOWI_cars.json, which "find_parked.py LOWI write" then uses
"""
import argparse, glob, json, math, os, sys, time
import cv2, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from find_parked import Map, Photo, LONG, S, W, Z
RES, B, EDGE, SURE, UNSURE = .3, 768, 32, .42, .25            # metres per pixel; pixels looked at in one go, and how many at its edge only give context; how sure it must be, and from where on a place counts as open

def c(a, b, s=1): return nn.Sequential(nn.Conv2d(a, b, 3, s, 1, bias=False), nn.BatchNorm2d(b), nn.ReLU(inplace=True))
class Net(nn.Module):
    """A small U-Net: photo in, at half its size out: how likely a vehicle's middle is here, cos and sin of twice its direction, length and width."""
    def __init__(s, w=24):
        super().__init__(); s.a = nn.Sequential(c(3, w), c(w, w)); s.b = nn.Sequential(c(w, 2 * w, 2), c(2 * w, 2 * w), c(2 * w, 2 * w)); s.c = nn.Sequential(c(2 * w, 3 * w, 2), c(3 * w, 3 * w), c(3 * w, 3 * w))
        s.d = nn.Sequential(c(3 * w, 4 * w, 2), c(4 * w, 4 * w), c(4 * w, 4 * w)); s.e = nn.Sequential(c(4 * w, 4 * w, 2), c(4 * w, 4 * w))
        s.u3 = c(8 * w, 3 * w); s.u2 = c(6 * w, 2 * w); s.u1 = c(4 * w, 2 * w); s.o = nn.Conv2d(2 * w, 5, 1); nn.init.constant_(s.o.bias, 0); s.o.bias.data[0] = -4.5
    def forward(s, x):
        up = lambda t, r: F.interpolate(t, size=r.shape[2:], mode="nearest"); b = s.b(s.a(x)); q = s.c(b); d = s.d(q)
        d = s.u3(torch.cat([up(s.e(d), d), d], 1)); q = s.u2(torch.cat([up(d, q), q], 1)); return s.o(s.u1(torch.cat([up(q, b), b], 1)))

def eyes(file):
    """The network, ready to look at one piece of B x B pixels; OpenVINO is five times as fast as PyTorch on a processor."""
    net = Net(); net.load_state_dict(torch.load(file)); net.eval()
    try: import openvino as ov; run = ov.Core().compile_model(ov.convert_model(torch.export.export(net, (torch.zeros(1, 3, B, B),)), input=[1, 3, B, B]), "CPU"); return lambda x: torch.from_numpy(run(x)[0].copy())
    except ImportError: return lambda x: net(torch.from_numpy(x)).detach()
def finds(net, im, least):
    """[x, y, direction of the long side, length, width, how sure] in pixels of a piece, without what is too near its edge."""
    o = net((im.astype("f4").transpose(2, 0, 1)[None] - 128) / 64); p = torch.sigmoid(o[:, :1]); top = (p == F.max_pool2d(p, 3, 1, 1)) & (p > least); out = []
    for j, i in top[0, 0].nonzero().tolist():
        x, y = 2 * i + 1, 2 * j + 1
        if EDGE <= x < B - EDGE and EDGE <= y < B - EDGE: co, si, l, b = (float(v) for v in o[0, 1:, j, i]); out.append((x, y, math.atan2(si, co) / 2, 15 * math.exp(l), 6 * math.exp(b), float(p[0, 0, j, i])))
    return out

def mosaic(icao, cache):
    """The photo around the airport in pixels of RES, what was found in it as [x, y, direction, length, width, how sure], and places that stay open."""
    m = Map(icao); mpp = W / 2 ** Z / 256 * math.cos(math.radians(m.lat)); k = round(S * mpp / RES); r = k / S; raw = [f for g in glob.glob(f"{cache}/{icao}_found_*.json") for f in json.load(open(g))]; cars = [q for q in json.load(open(f"{cache}/{icao}_placed.json")) if q[3] in LONG]
    X, Y = m.pixel([q[0] for q in cars], [q[1] for q in cars]); x0, y0, x1, y1 = (int(v // S) for v in (X.min(), Y.min(), X.max(), Y.max())); im = np.zeros(((y1 - y0 + 1) * k, (x1 - x0 + 1) * k, 3), "u1")
    for i in range(x0, x1 + 1):
        for j in range(y0, y1 + 1):
            t = cv2.imread(f"{cache}/{icao}_{i}_{j}.jpg")
            if t is not None: im[(j - y0) * k:(j - y0 + 1) * k, (i - x0) * k:(i - x0 + 1) * k] = cv2.resize(t, (k, k), interpolation=cv2.INTER_AREA)
    size = [LONG[q[3]] * q[4] for q in cars]; lab = np.c_[(X - x0 * S) * r, (Y - y0 * S) * r, [q[2] - math.pi / 2 for q in cars], np.array(size) / RES, [(1.8 if v < 6 else 2.5) / RES for v in size], [q[6] for q in cars]].astype("f4"); open_ = np.zeros(im.shape[:2], "u1")
    for cx, cy, w, h, _, name, *_ in raw:
        if name not in ("plane", "helicopter"): cv2.circle(open_, (int((cx - x0 * S) * r), int((cy - y0 * S) * r)), int(max(4, min(w, h) * r * .8)), 1, -1)
    return im, lab, open_
def again(net, im, old):
    """The labels of the second round: the network's sure finds, and older ones that it does not see."""
    new, H, V = [], *im.shape[:2]
    for y in range(-EDGE, H, B - 2 * EDGE):
        for x in range(-EDGE, V, B - 2 * EDGE):
            t = np.zeros((B, B, 3), "u1"); q = im[max(0, y):y + B, max(0, x):x + B]; t[max(0, -y):max(0, -y) + q.shape[0], max(0, -x):max(0, -x) + q.shape[1]] = q
            if q.size and (q.max(2) > 0).mean() > .02: new += [(a + x, b + y, *rest) for a, b, *rest in finds(net, t, UNSURE)]
    new = np.array(new, "f4"); sure = new[:, 5] > SURE; good = torch.from_numpy(new[sure][:, :2]); alone = torch.cat([torch.cdist(q, good).min(1)[0] for q in torch.from_numpy(old[:, :2]).split(1000)]).numpy() > 6; open_ = np.zeros((H, V), "u1")
    for q in [*new[~sure], *old[alone & (old[:, 5] <= .25)]]: cv2.circle(open_, (int(q[0]), int(q[1])), int(max(5, .35 * q[3])), 1, -1)
    return im, np.vstack([new[sure], old[alone & (old[:, 5] > .25)]]), open_

def learn(cache, minutes):
    torch.manual_seed(0); rng = np.random.default_rng(0); H = 192; share = {"LOWI": .4, "LXGB": .3, "KSFO": .3}; D = {a: mosaic(a, cache) for a in share}; net = Net(); file = f"{cache}/cars.pt"
    def patch(a):
        im, lab, open_ = D[a]; q = lab[rng.integers(len(lab))]; cx, cy = (q[0] + rng.uniform(-60, 60), q[1] + rng.uniform(-60, 60)) if rng.random() < .8 else (rng.uniform(200, im.shape[1] - 200), rng.uniform(200, im.shape[0] - 200))
        th, z, mirror = rng.uniform(0, 2 * math.pi), rng.uniform(.9, 1.12), 1 if rng.random() < .5 else -1; co, si = math.cos(th) * z, math.sin(th) * z; R = np.array([[mirror * co, -si], [mirror * si, co]]); back = np.linalg.inv(R); M = np.c_[R, np.array([cx, cy]) - R @ [H / 2, H / 2]]
        x = cv2.warpAffine(im, M, (H, H), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP).astype("f4"); skip = cv2.warpAffine(open_, M, (H, H), flags=cv2.INTER_NEAREST | cv2.WARP_INVERSE_MAP)[::2, ::2]
        if a != "KSFO" and rng.random() < .55: x = cv2.GaussianBlur(x, (0, 0), rng.uniform(.5, 1.35)); x = (x - x.mean()) * rng.uniform(.3, .75) + rng.uniform(120, 175)      # as soft and pale as San Francisco's
        elif rng.random() < .3: x = cv2.GaussianBlur(x, (0, 0), rng.uniform(.3, .8))
        grey = x.mean(2, keepdims=True); x = grey + (x - grey) * rng.uniform(.4, 1.2); x = (x - x.mean()) * rng.uniform(.7, 1.3) + x.mean() + rng.uniform(-25, 25) + rng.uniform(-10, 10, 3); x = x + rng.normal(0, rng.uniform(0, 3), x.shape)
        n = H // 2; heat, what, here = np.zeros((n, n), "f4"), np.zeros((4, n, n), "f4"), np.zeros((n, n), "f4")
        for X, Y, h, L, V, _ in lab[(abs(lab[:, 0] - cx) < H) & (abs(lab[:, 1] - cy) < H)]:
            u, v = (back @ (np.array([X, Y]) - [cx, cy]) + H / 2) / 2; d = back @ [math.cos(h), math.sin(h)]; l = math.hypot(*d); d = d / l; i0, i1, j0, j1 = max(0, int(u) - 8), min(n, int(u) + 9), max(0, int(v) - 8), min(n, int(v) + 9)
            if i0 >= i1 or j0 >= j1: continue
            yy, xx = np.mgrid[j0:j1, i0:i1]; e = np.exp(-(((xx - u) * d[0] + (yy - v) * d[1]) / 1.5) ** 2 / 2 - ((-(xx - u) * d[1] + (yy - v) * d[0]) / .9) ** 2 / 2); heat[j0:j1, i0:i1] = np.maximum(heat[j0:j1, i0:i1], e / max(e.max(), .5)); core = e > .35; here[j0:j1, i0:i1][core] = 1
            for k, val in enumerate((d[0] ** 2 - d[1] ** 2, 2 * d[0] * d[1], math.log(L * l / 15), math.log(V * l / 6))): what[k, j0:j1, i0:i1][core] = val
        return (x.transpose(2, 0, 1) - 128) / 64, heat, what, here, np.where((skip > 0) & (heat < .1), 0, 1)
    for turn in range(2):
        if turn: D = {a: again(eyes(file), im, lab) for a, (im, lab, _) in D.items()}; print("second round:", {a: len(d[1]) for a, d in D.items()}, flush=True)
        opt = torch.optim.AdamW(net.parameters(), 1e-3, weight_decay=1e-4); t0, i, T = time.time(), 0, 60 * minutes
        while time.time() - t0 < T:
            for g in opt.param_groups: g["lr"] = (1e-3 if turn else 2e-3) * min(1, (i + 1) / 50) * (.5 + .5 * math.cos(math.pi * min(1, (time.time() - t0) / T))) + 1e-5
            x, h, g, w, ok = (torch.from_numpy(np.stack(v).astype("f4")) for v in zip(*[patch(a) for a in rng.choice(list(share), 12, p=list(share.values()))])); y = net(x); p = torch.sigmoid(y[:, 0]).clamp(1e-5, 1 - 1e-5); pos = (h > .95).float()
            loss = -(pos * (1 - p) ** 2 * torch.log(p) + (1 - pos) * (1 - h) ** 4 * p ** 2 * torch.log(1 - p) * ok).sum() / pos.sum().clamp(min=1) + (F.smooth_l1_loss(y[:, 1:], g, reduction="none").sum(1) * w).sum() / w.sum().clamp(min=1)
            loss.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(), 5); opt.step(); opt.zero_grad(); i += 1
            if i % 100 == 0: print("round", turn + 1, "step", i, round(loss.item(), 3), flush=True)
        torch.save(net.state_dict(), file)

def look(icao, cache):
    m = Map(icao); P = Photo(icao, cache); net = eyes(f"{cache}/cars.pt"); z = RES / (W / 2 ** Z / 256 * math.cos(math.radians(m.lat))); step = (B - 2 * EDGE) * z; here = set(m.squares(icao)); xs, ys = zip(*here); out = []
    for y in np.arange(min(ys) * S + step / 2, (max(ys) + 1) * S + step / 2, step):
        for x in np.arange(min(xs) * S + step / 2, (max(xs) + 1) * S + step / 2, step):
            if not any((int((x + a * step / 2) // S), int((y + b * step / 2) // S)) in here for a in (-.99, 0, .99) for b in (-.99, 0, .99)): continue
            im = P.cut(x, y, 0, B, B, z)
            out += [[x + (u - B / 2) * z, y + (v - B / 2) * z, l * z, b * z, t, "large vehicle" if l * RES > 6.3 else "small vehicle", p, 99] for u, v, t, l, b, p in finds(net, im, SURE)]
    json.dump(out, open(f"{cache}/{icao}_cars.json", "w")); print(icao, len(out), "vehicles")

if __name__ == "__main__":
    a = argparse.ArgumentParser(); a.add_argument("what"); a.add_argument("icao", nargs="?"); a.add_argument("--cache", default="photos"); a.add_argument("--minutes", type=float, default=22); a = a.parse_args()
    learn(a.cache, a.minutes) if a.what == "learn" else look(a.icao, a.cache)
