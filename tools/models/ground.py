#!/usr/bin/env python3
"""What is parked on the ground, modelled in Blender: cars, vans, lorries, a bus, and the smaller and larger aircraft of an
apron. Writes fly/scenery/ground.bin, read by fly/js/parked.js. Shapes and packing as in airport.py.

    python3 ground.py ../../fly/scenery/ground.bin
    python3 ground.py --look picture.png [names]        (a picture of them, to judge the shapes)

Own shapes from everyday dimensions, no brand and no foreign model. Each comes three times: near (all details), mid and far.
The fourth byte of a corner's direction says how much it shines: glass most, paint less, rubber not at all.
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, airport as A
from mathutils.bvhtree import BVHTree
from mathutils import Matrix, Vector

PAINT, PLASTIC, GLASS, TYRE, RIM, CHROME = (1, 1, 1), (.035, .036, .038), (.016, .021, .026), (.018, .018, .019), (.42, .43, .45), (.55, .56, .58)
LAMP, RED, AMBER, PLATE, SEAM, SEAT = (.72, .76, .80), (.42, .012, .012), (.75, .28, .02), (.78, .78, .72), (.012, .012, .013), (.05, .05, .052)
WHITE, GREY, BELLY = A.WHITE, A.GREY, A.BELLY
SHINE = {GLASS: 1, LAMP: .9, RED: .8, AMBER: .8, CHROME: .7, RIM: .45, PLASTIC: .12, TYRE: 0, SEAM: 0, PLATE: .1, WHITE: .5, BELLY: .35, GREY: .3}
lerp = lambda a, b, t: a + (b - a) * t
def along(points, z):
    """Straight between points (z, value)."""
    if z <= points[0][0]: return points[0][1]
    for (a, u), (b, v) in zip(points, points[1:]):
        if z <= b: return lerp(u, v, (z - a) / (b - a)) if b > a else v
    return points[-1][1]
def soft(points, z, r=.09): return sum(along(points, z + r * k) * w for k, w in ((-1, .15), (-.5, .2), (0, .3), (.5, .2), (1, .15)))

class Thing(A.Shape):
    """level 2: near, 1: mid, 0: far."""
    def __init__(s, name, level): super().__init__(name + ("_far", "_mid", "")[level]); s.level, s.gloss, s.sharp, s.bvh, s.normals = level, {}, 32, None, {}
    def own(s, idx, colour=PAINT, smooth=True): s.gloss[len(s.f)] = .55; s.face(idx, colour, smooth, 0.0)
    def skin(s):
        """Everything so far becomes the surface that decals are cut from."""
        todo = [i for i in range(len(s.f)) if i not in s.flat and len(s.f[i]) > 3 and s.smooth[i]]
        for i in todo:                                               # three corners each, so that the surface is the same here and on the screen
            f = s.f[i]; s.f[i] = f[:3]
            for k in range(2, len(f) - 1):
                if i in s.gloss: s.gloss[len(s.f)] = s.gloss[i]
                s.f.append((f[0], f[k], f[k + 1])); s.c.append(s.c[i]); s.smooth.append(True)
        s.under = [i for i in range(len(s.f)) if i not in s.flat]; P = [Vector(v) for v in s.v]; s.bvh = BVHTree.FromPolygons(P, [s.f[i] for i in s.under]); N = {}; at = {}
        for i in s.under:
            f = s.f[i]; n = Vector()
            for k in range(1, len(f) - 1): n += (P[f[k]] - P[f[0]]).cross(P[f[k + 1]] - P[f[0]])
            N[i] = n
            for v in f: at.setdefault(v, []).append(i)
        s.tris = []
        for i in s.under:
            f, n = s.f[i], N[i].normalized() if N[i].length > 1e-12 else None
            if n is None: continue
            soft_ = [sum((N[j] for j in at[v] if N[j].length > 1e-12 and N[j].normalized().dot(n) > .84), Vector()).normalized() for v in f]
            up = []
            for v in f:                                              # the lift at a corner, the same for all faces that meet there
                m = sum((N[j].normalized() for j in at[v] if N[j].length > 1e-12), Vector()); m = m.normalized() if m.length > .3 else n; up.append(m / max(.5, m.dot(n)))
            for k in range(1, len(f) - 1): s.tris.append(([P[f[q]] for q in (0, k, k + 1)], [(soft_[q], up[q]) for q in (0, k, k + 1)], n))
        return s
    def decal(s, side, pts, colour, k=None, lift=.004, both=False):
        """A patch cut out of the skin and lifted a little. side: from where it is seen (L, R, F, B, T); pts: a convex outline, (z, y), (x, y) or (x, z)."""
        if both:
            for q in "RL": s.decal(q, pts, colour, k, lift)
            return
        if s.level == 0 and colour != GLASS: return
        lift *= (5, 3, 1)[s.level]; out = Vector({"R": (1, 0, 0), "L": (-1, 0, 0), "F": (0, 0, -1), "B": (0, 0, 1), "T": (0, 1, 0)}[side]); ia, ib = {"R": (2, 1), "L": (2, 1), "F": (0, 1), "B": (0, 1), "T": (0, 2)}[side]
        if sum(pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1] for i in range(len(pts))) < 0: pts = pts[::-1]
        for P, N, n in s.tris:
            if n.dot(out) < .06: continue
            poly = list(zip(P, N))
            for i in range(len(pts)):
                a, b = pts[i - 1], pts[i]; d = lambda p: (b[0] - a[0]) * (p[ib] - a[1]) - (b[1] - a[1]) * (p[ia] - a[0]); new = []
                for j in range(len(poly)):
                    (p, m), (q, o) = poly[j - 1], poly[j]; u, v = d(p), d(q)
                    if (u < 0) != (v < 0): t = u / (u - v); new.append((p.lerp(q, t), (m[0].lerp(o[0], t), m[1].lerp(o[1], t))))
                    if v >= 0: new.append((q, o))
                poly = new
                if len(poly) < 3: break
            if len(poly) < 3: continue
            clean = [poly[i] for i in range(len(poly)) if (poly[i][0] - poly[i - 1][0]).length > 1e-5]
            if len(clean) < 3 or sum(((clean[i][0] - clean[0][0]).cross(clean[i + 1][0] - clean[0][0]) for i in range(1, len(clean) - 1)), Vector()).length < 2e-6: continue
            mid = sum((p for p, _ in clean), Vector()) / len(clean); hit, _, _, _ = s.bvh.ray_cast(mid + out * .004, out)
            if hit is not None: continue                             # something lies in front of it
            q = len(s.v); s.v += [tuple(p + m[1] * lift) for p, m in clean]; s.flat.add(len(s.f)); s.normals[len(s.f)] = [tuple(m[0].normalized()) for _, m in clean]; s.face(tuple(range(q, q + len(clean))), colour)
    def line(s, side, a, b, w=.012, colour=SEAM, both=True):
        if s.level < 2: return
        d = math.hypot(b[0] - a[0], b[1] - a[1]); n = (-(b[1] - a[1]) / d * w / 2, (b[0] - a[0]) / d * w / 2); pts = ((a[0] - n[0], a[1] - n[1]), (b[0] - n[0], b[1] - n[1]), (b[0] + n[0], b[1] + n[1]), (a[0] + n[0], a[1] + n[1]))
        s.decal(side, pts, colour, None, .003, both)
    def rings(s, rings, colour, caps=(True, True)):
        """Closed skin; colour(middle) gives a colour or PAINT, which the owner chooses."""
        n, at = len(rings[0]), len(s.v)
        for r in rings: s.v += [tuple(p) for p in r]
        def put(f, smooth):
            m = [sum(s.v[q][k] for q in f) / len(f) for k in range(3)]; c = colour(m) if callable(colour) else colour
            s.own(f, c, smooth) if c == PAINT else s.face(f, c, smooth)
        for j in range(len(rings) - 1):
            for i in range(n): put((at + j * n + i, at + j * n + (i + 1) % n, at + (j + 1) * n + (i + 1) % n, at + (j + 1) * n + i), True)
        for k in (0, 1):
            if caps[k]: r = [at + (len(rings) - 1) * n * k + i for i in range(n)]; put(r[::-1] if not k else r, False)
    def turn(s, first):
        """Faces from number first on look outwards from their common middle."""
        fs = s.f[first:]; pts = [s.v[i] for f in fs for i in f]; mid = Vector([sum(p[k] for p in pts) / len(pts) for k in range(3)]); vol = 0
        for f in fs:
            a = Vector(s.v[f[0]]) - mid
            for i in range(1, len(f) - 1): vol += a.dot((Vector(s.v[f[i]]) - mid).cross(Vector(s.v[f[i + 1]]) - mid))
        if vol < 0: s.f[first:] = [tuple(f[::-1]) for f in fs]
    def block(s, x0, x1, y0, y1, z0, z1, colour, r=.06, n=None):
        """A box with rounded upright and upper edges."""
        n = (3, 1, 0)[2 - s.level] if n is None else n; at = len(s.f); cx, hx, cz, hz = (x0 + x1) / 2, (x1 - x0) / 2, (z0 + z1) / 2, (z1 - z0) / 2
        def plan(y, d):
            out = []
            for sx, sz, t0 in ((1, 1, 0), (-1, 1, 1), (-1, -1, 2), (1, -1, 3)):
                for i in range(n + 1): t = (t0 + (i / n if n else .5)) * math.pi / 2; k = r if n else 0; out.append((cx + sx * (hx - r) + (k * math.cos(t) if n else sx * r) - sx * 0 - d * math.copysign(1, sx), y, cz + sz * (hz - r) + (k * math.sin(t) if n else sz * r) - d * sz))
            return out
        rs = [plan(y0, 0)] + ([plan(y1 - r + r * math.sin(t), r * (1 - math.cos(t)) * .98) for t in (math.pi / 2 * i / n for i in range(n + 1))] if n else [plan(y1, 0)])
        s.rings(rs, colour); s.turn(at)
    def tyre(s, x, z, r, w, twin=False):
        """x: outer face. Rubber, and a rim with five spokes."""
        sd = math.copysign(1, x); n = (20, 10, 6)[2 - s.level]; ring = lambda q, xx: [(xx, r + q * math.cos(t), z + q * math.sin(t)) for t in (2 * math.pi * i / n for i in range(n))]; inner = x - sd * w; at = len(s.f)
        if s.level < 2:
            if s.level: s.rings([ring(r, inner), ring(r, x)], TYRE, (False, True)); s.turn(at)
            else: q = len(s.v); s.v += ring(r, x + sd * .03); f = tuple(range(q, q + n)); s.flat.add(len(s.f)); s.face(f if sd < 0 else f[::-1], TYRE, False)
            if s.level: q = len(s.v); s.v += ring(r * .62, x + sd * .01); f = tuple(range(q, q + n)); s.flat.add(len(s.f)); s.face(f if sd < 0 else f[::-1], RIM, False)
            return
        s.rings([ring(r * .9, inner), ring(r, inner + sd * .03), ring(r, x - sd * .03), ring(r * .93, x), ring(r * .69, x - sd * .004), ring(r * .66, x - sd * .03), ring(r * .6, x - sd * .05)], TYRE); s.turn(at)
        q = len(s.v); m = 30; s.v += [(x - sd * .008, r + r * .685 * math.cos(t), z + r * .685 * math.sin(t)) for t in (2 * math.pi * i / m for i in range(m))] + [(x - sd * .008, r + r * .59 * math.cos(t), z + r * .59 * math.sin(t)) for t in (2 * math.pi * i / m for i in range(m))] + [(x - sd * .018, r + r * .2 * math.cos(t), z + r * .2 * math.sin(t)) for t in (2 * math.pi * i / m for i in range(m))] + [(x - sd * .018, r, z)]
        def f(a, c): s.flat.add(len(s.f)); s.face(a if sd < 0 else a[::-1], c, False)
        for i in range(m):
            j = (i + 1) % m; f((q + i, q + j, q + m + j, q + m + i), RIM); f((q + m + i, q + m + j, q + 2 * m + j, q + 2 * m + i), RIM if i % 6 < 2 or twin else SEAM); f((q + 2 * m + i, q + 2 * m + j, q + 3 * m), RIM)

def shell(s, L, W, sill, deck, belt, wheels, r, tuck=.10, round_=.42, dark=.1, ends=(.30, .32)):
    """The lower body: along its length, the height of its upper side, the line of its shoulders and the arches around the wheels."""
    h = L / 2; near = s.level == 2; zs = {-h, h}
    for e in (-1, 1): zs |= {e * (h - d) for d in ((.02, .06, .12, .2, .3, .42) if near else (.05, .3) if s.level else ())}
    for z in wheels: zs |= {z + (r + .055) * math.cos(t) for t in (math.pi * i / (10 if near else 4) for i in range((10 if near else 4) + 1))} | {z - r - .075, z + r + .075} if s.level else set()
    for z, _ in deck: zs |= {max(-h, min(h, z + d)) for d in ((-.09, 0, .09) if near else (0,))}
    zs = sorted(zs); out = [zs[0]]
    for z in zs[1:]:
        while near and z - out[-1] > .34: out.append(out[-1] + .3)
        if z - out[-1] > .012: out.append(z)
    out[-1] = h; ring = []
    for z in out:
        d = h - abs(z); k = max(0, 1 - d / round_); w = W / 2 - round_ * .62 * (1 - math.sqrt(max(0, 1 - k * k))) - .0 ; e = max(0, 1 - d / .16); top, sh = soft(deck, z, .07) - .07 * e * e, soft(belt, z, .07) - .09 * e * e
        low = lerp(sill, ends[0 if z < 0 else 1], min(1, k * 1.2)) if k else sill; R = r + .055
        if s.level:
            for q in wheels:
                if abs(z - q) < R: low = max(low, r + math.sqrt(R * R - (z - q) ** 2))
        flare = .018 * max([math.exp(-((z - q) / (r * 1.25)) ** 2) for q in wheels] or [0]) if near else 0; sh = max(sh, low + .06); top = max(top, sh + .01); mid = lerp(sill, sh, .62)
        side = [(w - tuck * .7, low), (w - tuck * .25 + flare, max(low + .01, lerp(sill, mid, .45))), (w + flare, max(low + .02, mid)), (w - .012, max(low + .03, lerp(mid, sh, .6))), (w - .05, sh - .0), (w - .13, sh + (top - sh) * .45), (w * .55, top - .012), (0, top)] if near else [(w - tuck * .5, low), (w, max(low + .02, mid)), (w - .04, sh), (w * .5, top)] if s.level else [(w - .04, low), (w - .02, sh), (w * .6, top)]
        ring.append([(x, y, z) for x, y in [(0, low)] + side] + [(-x, y, z) for x, y in side[::-1] if x > 0])
    at = len(s.f); s.rings(ring, lambda m: PLASTIC if m[1] < sill + dark and s.level or m[1] < sill + .03 or min([math.hypot(m[2] - q, m[1] - r) for q in wheels] or [9]) < r + .05 and abs(m[0]) < W / 2 - .09 else PAINT); s.turn(at)

def cabin(s, W, base, roof, front, back, inset=.05, top=.19, n=None):
    """Windows and roof as one shell. front, back: (z at the base, z at the roof)."""
    at = len(s.f); near = s.level == 2; n = (7, 2, 1)[2 - s.level]; rows = (0, .25, .5, .72, .86, .94, .985, 1) if near else (0, .85, 1) if s.level else (0, 1); rs = []
    for t in rows:
        y = lerp(base, roof, t); u = min(1, t / .94); bow = .018 * math.sin(math.pi * min(1, t)); w = lerp(W / 2 - inset, W / 2 - top, u) + bow; z0, z1 = lerp(front[0], front[1], u) - bow * 2, lerp(back[0], back[1], u) + bow * 2; fall = 0
        if t > .94: q = (t - .94) / .06; w -= .17 * q * q; z0 += .20 * q * q; z1 -= .20 * q * q
        if not near and t == 1: w -= .06; z0 += .05; z1 -= .05
        r = .2 if t <= .94 else .2; ring = []
        for sx, sz, k in ((1, 1, 0), (-1, 1, 1), (-1, -1, 2), (1, -1, 3)):
            for i in range(n + 1):
                a = (k + i / n) * math.pi / 2; c = (z1 if sz > 0 else z0) - sz * r * .8; x = sx * (w - r) + r * math.cos(a); ring.append((x, y - (.05 * abs(x / w) ** 2 if t == 1 else 0), c + r * .8 * math.sin(a) + sz * .05 * (1 - (x / w) ** 2)))
        rs.append(ring)
    s.rings(rs, PAINT); s.turn(at); cap = s.f.pop(); [g.pop() for g in (s.c, s.smooth)]; s.gloss.pop(len(s.f), 0)      # the roof, slightly domed
    mid = len(s.v); N = len(cap); p = [s.v[i] for i in cap]; s.v.append((0, max(q[1] for q in p) + .025, sum(q[2] for q in p) / N))
    for i in range(N): s.own((cap[i], cap[(i + 1) % N], mid))

def mirrors(s, x, y, z, c=PAINT, h=.13):
    if s.level == 0: return
    for sd in (1, -1):
        at = len(s.f); w = .17; s.rings([[(sd * (x + a), y + b, z + d) for a, b in ((0, .02), (w, 0), (w + .02, h * .6), (w - .03, h), (.02, h * .9))] for d in (-.05, .05)], c); s.turn(at)
        if s.level == 2: s.rod((sd * (x - .06), y + .03, z), (sd * (x + .05), y + .04, z), .02, PLASTIC, 6)

def car(kind, level):
    """hatch, saloon or suv."""
    s = Thing(kind, level); P = {
        "hatch": dict(L=4.12, W=1.76, r=.315, sill=.2, hood=.78, nose=.66, belt=.90, roof=1.46, f=(-.98, -.22), b=(1.93, 1.52), wheels=(-1.28, 1.30), tail=.93, trunk=1.80),
        "saloon": dict(L=4.72, W=1.84, r=.33, sill=.19, hood=.80, nose=.66, belt=.90, roof=1.44, f=(-.93, -.12), b=(1.66, 1.02), wheels=(-1.42, 1.42), tail=.98, trunk=1.55),
        "suv": dict(L=4.60, W=1.88, r=.365, sill=.27, hood=.98, nose=.82, belt=1.06, roof=1.68, f=(-.98, -.30), b=(2.16, 1.84), wheels=(-1.37, 1.37), tail=1.06, trunk=2.0)}[kind]
    L, W, h = P["L"], P["W"], P["L"] / 2; fb, ft = P["f"]; bb, bt = P["b"]; belt, roof = P["belt"], P["roof"]; r = P["r"]
    shell(s, L, W, P["sill"], [(-h, P["nose"]), (-h + .18, P["nose"] + .05), (fb - .05, P["hood"] + .07), (fb + .15, belt + .03), (P["trunk"], P["tail"] + .01), (h, P["tail"] - .02)], [(-h, P["nose"] - .07), (-h + .35, P["nose"] + .0), (fb, belt - .05), (1.2, belt + .01), (h, P["tail"] - .05)], P["wheels"], r, ends=(.24, .30))
    cabin(s, W, belt - .03, roof, (fb, ft), (bb, bt)); s.skin(); k = lambda a, b: (a, b); y0, y1 = belt + .035, roof - .10; q = lambda y: (y - belt + .03) / (roof - belt + .03)
    fz = lambda y: lerp(fb, ft, q(y)); bz = lambda y: lerp(bb, bt, q(y)); pill = lerp(ft, bt, .47) + .06
    s.decal("F", ((-W / 2 + .13, belt + .04), (W / 2 - .13, belt + .04), (W / 2 - .27, roof - .075), (-W / 2 + .27, roof - .075)), GLASS, (14, 8))
    s.decal("B", ((-W / 2 + .2, belt + (.06 if kind != "saloon" else .11)), (W / 2 - .2, belt + (.06 if kind != "saloon" else .11)), (W / 2 - .31, roof - .09), (-W / 2 + .31, roof - .09)), GLASS, (12, 7))
    rear = bz(y0) - (.16 if kind == "saloon" else .34); rear1 = bz(y1) - (.2 if kind == "saloon" else .30)
    s.decal("R", ((fz(y0) + .23, y0), (pill - .035, y0), (pill - .045, y1), (fz(y1) + .17, y1)), GLASS, (8, 5), both=True); s.decal("R", ((pill + .035, y0), (rear, y0), (rear1, y1), (pill + .025, y1)), GLASS, (8, 5), both=True)
    if level == 2 and kind != "saloon": s.decal("R", ((rear + .06, y0 + .04), (rear + .22, y0 + .07), (rear1 + .10, y1 - .05), (rear1 + .05, y1 - .02)), GLASS, (2, 3), both=True)
    n, hy = P["nose"], P["nose"]
    for sd in (1, -1):
        a = ((sd * (W / 2 - .07), hy - .13), (sd * (W / 2 - .50), hy - .10), (sd * (W / 2 - .46), hy + .005), (sd * (W / 2 - .09), hy - .005)); s.decal("F", a, LAMP, (8, 3))
        t = P["tail"]; b = ((sd * (W / 2 - .05), t - .25), (sd * (W / 2 - .40), t - .22), (sd * (W / 2 - .36), t - .10), (sd * (W / 2 - .06), t - .09)); s.decal("B", b, RED, (8, 3))
    s.decal("F", ((-.48, hy - .14), (.48, hy - .14), (.42, hy - .05), (-.42, hy - .05)), SEAM, (6, 2)); s.decal("F", ((-.62, .27), (.62, .27), (.55, .42), (-.55, .42)), SEAM, (6, 2))
    if level:
        s.decal("F", ((-.26, .44), (.26, .44), (.26, .55), (-.26, .55)), PLATE, (2, 1), .012); s.decal("B", ((-.26, P["tail"] - .32), (.26, P["tail"] - .32), (.26, P["tail"] - .21), (-.26, P["tail"] - .21)), PLATE, (2, 1), .012); s.decal("B", ((-W / 2 + .2, .31), (W / 2 - .2, .31), (W / 2 - .2, .46), (-W / 2 + .2, .46)), PLASTIC, (6, 2))
    w1, w2 = P["wheels"]; lo = P["sill"] + .13
    door0, door2 = max(fb + .22, w1 + r + .16), min(pill + .98, w2 - .06)
    for z in (door0, pill): s.line("R", (z, lo), (z, y0 - .03))
    s.line("R", (w2 - r - .09, lo), (w2 - r - .09, .62)); s.line("R", (w2 - r - .09, .62), (door2, y0 - .03)); s.line("R", (door0, lo), (w2 - r - .09, lo))
    for z in (pill - .20, door2 - .16): s.line("R", (z, belt - .11), (z + .16, belt - .11), .026, CHROME)
    for sd in (1, -1): s.line("T", (sd * (W / 2 - .30), -h + .26), (sd * (W / 2 - .17), fb + .12), .012, SEAM, False)
    s.line("F", (-W / 2 + .30, hy + .035), (W / 2 - .30, hy + .035), .010, SEAM, False)
    if kind == "saloon": s.line("T", (-W / 2 + .14, bb + .1), (-W / 2 + .12, h - .1), .012, SEAM, False); s.line("T", (W / 2 - .14, bb + .1), (W / 2 - .12, h - .1), .012, SEAM, False)
    else: s.line("B", (-W / 2 + .14, .52), (W / 2 - .14, .52), .014, SEAM, False)
    if kind == "suv" and level == 2:
        for sd in (1, -1): s.rod((sd * (W / 2 - .30), roof + .035, ft + .25), (sd * (W / 2 - .30), roof + .035, bt - .2), .018, CHROME, 6)
    mirrors(s, W / 2 - .07, belt + .0, fb + .32)
    for z in P["wheels"]:
        for sd in (1, -1): s.tyre(sd * (W / 2 - .012), z, r, .21)
    return s

def van(level):
    s = Thing("van", level); L, W, h, H, r = 5.45, 2.02, 2.725, 2.42, .345
    shell(s, L, W, .24, [(-h, .98), (-h + .12, 1.06), (-h + .78, 1.24), (-h + 1.62, 2.22), (-h + 2.0, 2.36), (0, H), (h - .1, H), (h, H - .05)], [(-h, .84), (-h + .7, 1.08), (-h + .82, 1.15), (-h + 1.62, 2.02), (-h + 2.0, 2.17), (0, H - .2), (h, H - .22)], (-1.72, 1.62), r, tuck=.07, round_=.30, ends=(.28, .36)); s.skin()
    s.decal("T", ((-W / 2 + .20, -h + .86), (W / 2 - .20, -h + .86), (W / 2 - .28, -h + 1.56), (-W / 2 + .28, -h + 1.56)), GLASS, (12, 9))
    s.decal("R", ((-h + 1.05, 1.16), (-h + 2.02, 1.16), (-h + 2.02, 1.86), (-h + 1.56, 1.86)), GLASS, (7, 6), both=True)
    for sd in (1, -1):
        s.decal("F", ((sd * (W / 2 - .05), .72), (sd * (W / 2 - .42), .72), (sd * (W / 2 - .38), .95), (sd * (W / 2 - .10), .97)), LAMP, (6, 4)); s.decal("B", ((sd * (W / 2 - .03), .84), (sd * (W / 2 - .15), .84), (sd * (W / 2 - .15), 1.30), (sd * (W / 2 - .03), 1.30)), RED, (3, 4)); s.decal("B", ((sd * .05, 1.34), (sd * (W / 2 - .2), 1.34), (sd * (W / 2 - .22), 1.92), (sd * .05, 1.92)), GLASS, (5, 4))
    s.decal("F", ((-.5, .70), (.5, .70), (.46, .90), (-.46, .90)), SEAM, (6, 2)); s.decal("F", ((-.9, .32), (.9, .32), (.9, .58), (-.9, .58)), PLASTIC, (8, 3)); s.decal("B", ((-.9, .38), (.9, .38), (.9, .58), (-.9, .58)), PLASTIC, (8, 2))
    if level: s.decal("F", ((-.26, .50), (.26, .50), (.26, .61), (-.26, .61)), PLATE, (2, 1), .014); s.decal("B", ((-.26, .66), (.26, .66), (.26, .77), (-.26, .77)), PLATE, (2, 1), .012)
    a, b, c = -h + 1.16, -h + 2.10, .74
    for z in (a, b, c + .40): s.line("R", (z, .42), (z, 2.0 if z > a else 1.13))
    s.line("R", (a, .42), (c + .4, .42)); s.line("R", (b, 1.30), (h - .2, 1.30), .03); s.line("R", (b, 2.0), (c + .4, 2.0)); s.line("B", (0, .6), (0, 2.1), .014, SEAM, False); s.line("R", (b - .24, 1.04), (b - .06, 1.04), .03, PLASTIC); s.line("R", (b + .08, 1.04), (b + .26, 1.04), .03, PLASTIC)
    mirrors(s, W / 2 - .05, 1.16, -h + 1.20, PLASTIC, .26)
    for z in (-1.72, 1.62):
        for sd in (1, -1): s.tyre(sd * (W / 2 - .015), z, r, .22)
    return s

def pickup(level):
    s = Thing("pickup", level); L, W, h, r = 5.75, 1.98, 2.875, .395; belt, roof = 1.18, 1.86; bed = .62
    shell(s, L, W, .34, [(-h, .98), (-h + .16, 1.06), (-1.42, 1.17), (-1.2, belt + .02), (h, belt + .02)], [(-h, .88), (-h + .3, .98), (-1.3, 1.10), (h, 1.10)], (-1.86, 1.72), r, tuck=.08, round_=.30, ends=(.40, .46))
    cabin(s, W, belt - .03, roof, (-1.36, -.66), (bed + .05, bed - .08)); s.skin()
    s.decal("F", ((-W / 2 + .14, belt + .05), (W / 2 - .14, belt + .05), (W / 2 - .28, roof - .08), (-W / 2 + .28, roof - .08)), GLASS, (12, 7)); s.decal("B", ((-W / 2 + .2, belt + .10), (W / 2 - .2, belt + .10), (W / 2 - .3, roof - .11), (-W / 2 + .3, roof - .11)), GLASS, (8, 5))
    y0, y1 = belt + .04, roof - .11; s.decal("R", ((-1.10, y0), (-.24, y0), (-.24, y1), (-.55, y1)), GLASS, (7, 5), both=True); s.decal("R", ((-.15, y0), (bed - .18, y0), (bed - .22, y1), (-.15, y1)), GLASS, (6, 5), both=True)
    s.decal("T", ((-W / 2 + .17, bed + .14), (W / 2 - .17, bed + .14), (W / 2 - .17, h - .13), (-W / 2 + .17, h - .13)), SEAM, (6, 8))
    for sd in (1, -1): s.decal("F", ((sd * (W / 2 - .05), .78), (sd * (W / 2 - .40), .78), (sd * (W / 2 - .40), .97), (sd * (W / 2 - .08), .97)), LAMP, (6, 3)); s.decal("B", ((sd * (W / 2 - .02), .78), (sd * (W / 2 - .17), .78), (sd * (W / 2 - .17), 1.08), (sd * (W / 2 - .03), 1.08)), RED, (3, 3))
    s.decal("F", ((-.56, .76), (.56, .76), (.56, .98), (-.56, .98)), SEAM, (6, 3)); s.decal("F", ((-.92, .44), (.92, .44), (.92, .64), (-.92, .64)), CHROME, (8, 2)); s.decal("B", ((-.92, .48), (.92, .48), (.92, .66), (-.92, .66)), CHROME, (8, 2))
    if level: s.decal("B", ((-.16, .52), (.16, .52), (.16, .63), (-.16, .63)), PLATE, (1, 1), .014)
    for z in (-1.18, -.20, bed + .0, bed + .10): s.line("R", (z, .5), (z, belt - .02))
    for z in (-.42, bed - .22): s.line("R", (z, 1.04), (z + .16, 1.04), .03, CHROME)
    mirrors(s, W / 2 - .06, belt + .02, -.98, PLASTIC, .18)
    for z in (-1.86, 1.72):
        for sd in (1, -1): s.tyre(sd * (W / 2 - .012), z, r, .26)
    return s

def lorry(level):
    s = Thing("lorry", level); W, r = 2.48, .48; z0, zc, z1 = -4.1, -2.35, 4.1
    s.block(-1.16, 1.16, .55, 2.72, z0, zc, PAINT, .14); s.skin(); cab = s.bvh
    s.decal("F", ((-1.02, 1.52), (1.02, 1.52), (.98, 2.42), (-.98, 2.42)), GLASS, (8, 4)); s.decal("R", ((z0 + .18, 1.5), (zc - .42, 1.5), (zc - .42, 2.38), (z0 + .24, 2.38)), GLASS, (5, 4), both=True); s.decal("F", ((-.78, .98), (.78, .98), (.78, 1.32), (-.78, 1.32)), SEAM, (6, 2)); s.decal("F", ((-1.1, .57), (1.1, .57), (1.1, .84), (-1.1, .84)), PLASTIC, (6, 2))
    for sd in (1, -1): s.decal("F", ((sd * 1.08, .86), (sd * .72, .86), (sd * .72, 1.04), (sd * 1.08, 1.04)), LAMP, (4, 2))
    for z in (z0 + .16, zc - .34): s.line("R", (z, .75), (z, 2.42))
    s.line("R", (z0 + .16, .75), (zc - .34, .75)); mirrors(s, 1.14, 1.75, z0 + .1, PLASTIC, .42)
    at = len(s.f); s.box((-.45, .62, zc - .3), (.45, .98, z1 - .15), PLASTIC); s.box((-W / 2, 1.0, zc + .12), (W / 2, 3.45, z1), (.80, .81, .82))
    if level:
        s.skin(); 
        for z in [zc + .12 + .03 + i * .985 for i in range(7)]: s.line("R", (z, 1.04), (z, 3.42), .05, CHROME)
        s.line("R", (zc + .15, 1.05), (z1 - .02, 1.05), .09, CHROME); s.line("R", (zc + .15, 3.41), (z1 - .02, 3.41), .07, CHROME); s.line("B", (0, 1.06), (0, 3.38), .03, SEAM, False)
        for x in (-.8, -.35, .35, .8): s.line("B", (x, 1.1), (x, 3.35), .04, CHROME, False)
        s.box((-1.15, .62, z1 - .25), (1.15, .80, z1 - .05), PLASTIC); s.skin()
        for sd in (1, -1): s.decal("B", ((sd * 1.12, .64), (sd * .78, .64), (sd * .78, .78), (sd * 1.12, .78)), RED, (1, 1)); s.box((sd * 1.19 - .03, .55, -.9), (sd * 1.19 + .03, .88, 1.55), (.45, .46, .47))
        s.box((-.95, .55, -1.5), (-.5, .95, -.95), CHROME)
    for z in (-3.3, 2.35):
        for sd in (1, -1): s.tyre(sd * 1.17, z, r, .30 if z < 0 else .58, True)
    return s

def bus(level):
    s = Thing("bus", level); W, h, r = 2.52, 5.95, .49
    shell(s, 2 * h, W, .32, [(-h, 3.02), (-h + .25, 3.1), (h - .2, 3.1), (h, 3.02)], [(-h, 2.86), (h, 2.86)], (-3.35, 2.85), r, tuck=.04, round_=.34, ends=(.34, .38)); s.skin()
    s.decal("F", ((-1.1, 1.15), (1.1, 1.15), (1.06, 2.62), (-1.06, 2.62)), GLASS, (12, 6)); s.decal("F", ((-.85, 2.68), (.85, 2.68), (.85, 2.86), (-.85, 2.86)), SEAM, (6, 1)); s.decal("B", ((-1.0, 1.65), (1.0, 1.65), (1.0, 2.6), (-1.0, 2.6)), GLASS, (8, 3))
    n = 7; a, b = -h + .55, h - .45
    for i in range(n): u, v = lerp(a, b, i / n) + .035, lerp(a, b, (i + 1) / n) - .035; s.decal("R", ((u, 1.32), (v, 1.32), (v, 2.58), (u, 2.58)), GLASS, (3, 4), both=True)
    for z in (-h + .62, .3): s.decal("R", ((z, .42), (z + 1.15, .42), (z + 1.15, 1.30), (z, 1.30)), GLASS, (3, 3)); s.line("R", (z + .575, .42), (z + .575, 2.5), .04, SEAM, False)
    for sd in (1, -1): s.decal("F", ((sd * 1.1, .62), (sd * .72, .62), (sd * .72, .82), (sd * 1.1, .82)), LAMP, (4, 2)); s.decal("B", ((sd * 1.14, .8), (sd * .98, .8), (sd * .98, 1.35), (sd * 1.14, 1.35)), RED, (2, 2))
    if level: s.decal("B", ((-.75, .6), (.75, .6), (.75, 1.45), (-.75, 1.45)), PLASTIC, (4, 2)); s.block(-.85, .85, 3.0, 3.34, -1.7, .9, (.72, .73, .74), .08); s.block(-.8, .8, 3.0, 3.28, 2.6, 4.6, (.72, .73, .74), .08)
    mirrors(s, 1.2, 2.1, -h - .05, PLASTIC, .42)
    for z in (-3.35, 2.85):
        for sd in (1, -1): s.tyre(sd * (W / 2 - .03), z, r, .3, True)
    return s

# ------------------------------------------------------------------ aircraft
def hull(s, stations, colour=WHITE, n=None):
    """Skin over stations (z, half width, bottom, top, squareness 2 round to 4 boxy)."""
    n = n or (24, 12, 8)[2 - s.level]; near = s.level == 2; zs = []
    for a, b in zip(stations, stations[1:]): m = max(1, int((b[0] - a[0]) / .28)) if near else 1; zs += [a[0] + (b[0] - a[0]) * i / m for i in range(m)]
    zs.append(stations[-1][0]); val = lambda k, z: max(.01, A.curve([(q[0], q[k] - (0 if k == 1 else -9), 0) for q in stations], z)[0]) - (0 if k == 1 else 9); rs = []
    for z in zs:
        w, lo, hi, p = val(1, z), val(2, z), val(3, z), along([(q[0], q[4]) for q in stations], z); ring = []
        for i in range(n): t = 2 * math.pi * (i + .5) / n; c, d = math.cos(t), math.sin(t); ring.append((w * math.copysign(abs(d) ** (2 / p), d), (lo + hi) / 2 + (hi - lo) / 2 * math.copysign(abs(c) ** (2 / p), c), z))
        rs.append(ring)
    at = len(s.f); s.rings(rs, colour); s.turn(at)
def wings(s, st, colour=WHITE, own=1.0, up=False):
    A.FINE[0] = (8, 4, 2)[2 - s.level]
    for sd in (1,) if up else (1, -1): A.wing(s, st, sd, colour, own, up)
def strut(s, a, b, r=.03, c=WHITE): 
    if s.level:
        for sd in (1, -1): s.rod((sd * a[0], *a[1:]), (sd * b[0], *b[1:]), r, c, 8 if s.level == 2 else 4)
def small_wheel(s, x, z, r, w, c=None):
    for sd in (1, -1) if x else (1,):
        n = (16, 8, 5)[2 - s.level]; at = len(s.f); s.rings([[(sd * x + d, r + q * math.cos(t), z + q * math.sin(t)) for t in (2 * math.pi * i / n for i in range(n))] for d, q in ((-w / 2, r * .8), (-w / 4, r), (w / 4, r), (w / 2, r * .8))], TYRE); s.turn(at)
        if c and s.level: at = len(s.f); s.block(sd * x - w * .8, sd * x + w * .8, r * .6, r * 2.5, z - r * 1.5, z + r * 2.1, c, .07, 2 if s.level == 2 else 1)
def prop(s, x, y, z, R, n=2, a0=.5, c=SEAM):
    for k in range(n):
        t = a0 + 2 * math.pi * k / n; d, e = (math.sin(t), math.cos(t)), (math.cos(t), -math.sin(t)); at = len(s.f); P = lambda q, w, h: (x + d[0] * q + e[0] * w, y + d[1] * q + e[1] * w, z + h)
        s.rings([[P(q, -w, .02 * f), P(q, 0, -.02), P(q, w, -.02 * f), P(q, 0, .02)] for q, w, f in ((.08, .05, 1), (R * .5, .09, .6), (R * .94, .055, .3), (R, .03, .2))], c); s.turn(at)
    if s.level: at = len(s.f); s.rings([[(x + r * math.sin(t), y + r * math.cos(t), z + h) for t in (2 * math.pi * i / 12 for i in range(12))] for r, h in ((.01, -.26), (.09, -.18), (.14, -.05), (.155, .08))], WHITE); s.turn(at)

def highwing(level):
    """A four-seater with struts, nose to -z."""
    s = Thing("highwing", level); hull(s, [(-2.55, .36, .78, 1.34, 2.6), (-2.35, .47, .68, 1.43, 2.8), (-1.5, .53, .56, 1.52, 3), (-1.12, .55, .54, 1.58, 3.2), (-.35, .56, .53, 2.13, 3.6), (.9, .55, .55, 2.16, 3.4), (1.6, .45, .66, 1.98, 3), (2.7, .26, .88, 1.66, 2.6), (4.6, .07, 1.2, 1.46, 2.2)]); s.skin()
    s.decal("T", ((-.47, -1.03), (.47, -1.03), (.48, -.42), (-.48, -.42)), GLASS); s.decal("R", ((-.92, 1.50), (-.03, 1.47), (-.03, 2.0), (-.40, 2.0)), GLASS, both=True); s.decal("R", ((.06, 1.47), (.86, 1.50), (.80, 2.0), (.06, 2.0)), GLASS, both=True); s.decal("R", ((.96, 1.52), (1.66, 1.56), (1.3, 1.95), (.92, 2.0)), GLASS, both=True)
    s.decal("R", ((-2.6, 1.0), (4.6, 1.27), (4.6, 1.33), (-2.6, 1.13)), (.06, .10, .24), both=True); s.decal("R", ((-2.6, .93), (4.6, 1.24), (4.6, 1.25), (-2.6, .965)), (.42, .03, .03), both=True)
    for z in (-.86, .05): s.line("R", (z, .78), (z, 1.46))
    s.line("R", (-.86, .78), (.05, .78))
    for sd in (1, -1): s.decal("F", ((sd * .12, 1.12), (sd * .33, 1.12), (sd * .30, 1.27), (sd * .12, 1.27)), SEAM)
    wings(s, [(0, 2.13, -.62, 1.63, .12), (2.6, 2.20, -.62, 1.63, .12), (5.3, 2.30, -.42, 1.15, .11), (5.5, 2.31, -.30, .9, .08)]); wings(s, [(0, 1.38, 3.25, 1.35, .09), (1.72, 1.38, 3.5, .8, .08)]); wings(s, [(0, 1.3, 2.9, 1.85, .03), (0, 1.62, 3.45, 1.35, .08), (0, 2.72, 4.15, .72, .08)], WHITE, 1, True)
    strut(s, (.5, .66, -.28), (2.55, 2.13, -.15), .035); strut(s, (.42, .62, .35), (1.18, .30, .42), .04); strut(s, (.0, .34, -1.9), (.0, .80, -1.85), .035); small_wheel(s, 1.24, .42, .22, .15, WHITE); small_wheel(s, 0, -1.92, .19, .13, WHITE); prop(s, 0, 1.06, -2.60, .94); return s

def lowwing(level):
    s = Thing("lowwing", level); hull(s, [(-2.75, .34, .72, 1.26, 2.6), (-2.5, .47, .62, 1.35, 2.8), (-1.3, .57, .56, 1.45, 3), (-.85, .59, .55, 1.50, 3), (-.15, .60, .55, 1.50, 3), (1.3, .56, .60, 1.50, 3), (2.4, .33, .80, 1.42, 2.6), (4.35, .08, 1.08, 1.34, 2.2)])
    at = len(s.f); hull(s, [(-1.25, .38, 1.2, 1.44, 2.6), (-.55, .52, 1.2, 1.90, 2.8), (.1, .54, 1.2, 2.02, 2.8), (.9, .50, 1.2, 1.93, 2.7), (2.25, .22, 1.2, 1.50, 2.4)]); s.skin()
    s.decal("F", ((-.42, 1.47), (.42, 1.47), (.33, 1.87), (-.33, 1.87)), GLASS); s.decal("R", ((-.70, 1.50), (.02, 1.50), (.02, 1.86), (-.40, 1.82)), GLASS, both=True); s.decal("R", ((.10, 1.50), (.86, 1.50), (.80, 1.83), (.10, 1.86)), GLASS, both=True); s.decal("R", ((.95, 1.50), (1.6, 1.50), (1.25, 1.72), (.92, 1.80)), GLASS, both=True)
    s.decal("R", ((-2.7, .98), (4.4, 1.20), (4.4, 1.28), (-2.7, 1.12)), (.45, .05, .03), both=True); s.decal("R", ((-2.7, .92), (4.4, 1.17), (4.4, 1.185), (-2.7, .95)), (.06, .07, .09), both=True)
    for sd in (1, -1): s.decal("F", ((sd * .13, 1.05), (sd * .36, 1.05), (sd * .33, 1.18), (sd * .13, 1.18)), SEAM)
    wings(s, [(0, .70, -.95, 1.9, .13), (.9, .74, -.75, 1.62, .13), (4.9, 1.12, -.42, 1.2, .12), (5.1, 1.16, -.28, .9, .08)]); wings(s, [(0, 1.24, 3.35, .95, .09), (1.95, 1.26, 3.45, .8, .08)]); wings(s, [(0, 1.2, 2.7, 1.8, .03), (0, 1.45, 3.1, 1.45, .08), (0, 2.42, 3.85, .7, .08)], WHITE, 1, True)
    strut(s, (1.55, .35, .30), (1.55, .78, .25), .045); strut(s, (0, .32, -2.05), (0, .7, -2.0), .04); small_wheel(s, 1.55, .30, .21, .15, WHITE); small_wheel(s, 0, -2.07, .19, .13, WHITE); prop(s, 0, 1.0, -2.80, .95, 2, 1.1); return s

def bizjet(level):
    s = Thing("bizjet", level); hull(s, [(-7.6, .03, 1.28, 1.36, 2), (-7.3, .33, 1.06, 1.60, 2), (-6.5, .66, .86, 1.90, 2), (-5.5, .87, .76, 2.22, 2.1), (-4.6, .92, .74, 2.56, 2.1), (-3.6, .93, .74, 2.62, 2.1), (2.6, .93, .76, 2.62, 2.1), (4.4, .74, 1.02, 2.6, 2), (6.2, .36, 1.60, 2.54, 2), (7.1, .10, 2.0, 2.42, 2)], lambda m: WHITE); s.skin()
    s.decal("F", ((-.50, 2.03), (-.03, 2.03), (-.03, 2.44), (-.40, 2.42)), GLASS); s.decal("F", ((.50, 2.03), (.03, 2.03), (.03, 2.44), (.40, 2.42)), GLASS); s.decal("R", ((-5.42, 1.96), (-4.62, 1.94), (-4.72, 2.22), (-5.10, 2.28)), GLASS, both=True)
    for i in range(6): z = -3.0 + i * .84; s.decal("R", ((z, 1.80), (z + .36, 1.80), (z + .36, 2.13), (z, 2.13)), GLASS, both=True)
    s.decal("R", ((-7.4, 1.33), (6.4, 1.62), (7.2, 2.10), (-7.4, 1.40)), (.05, .08, .17), both=True)
    for z in (-4.28, -3.58): s.line("L", (z, .98), (z, 2.3), .018, SEAM, False)
    s.line("L", (-4.28, 2.3), (-3.58, 2.3), .018, SEAM, False); s.block(-.8, .8, .68, 1.15, -1.4, 2.9, WHITE, .12)
    wings(s, [(0, .92, -1.5, 3.9, .12), (1.0, .96, -.95, 3.1, .12), (7.0, 1.36, 2.15, 1.1, .1), (7.25, 1.6, 2.5, .8, .08), (7.5, 2.35, 3.0, .42, .08)], GREY); wings(s, [(0, 2.3, 3.6, 3.2, .05), (0, 2.8, 4.7, 2.3, .1), (0, 4.5, 6.1, 1.6, .1)], WHITE, 0.0, True); wings(s, [(0, 4.48, 6.0, 1.55, .09), (2.7, 4.55, 7.0, .8, .08)])
    N = (20, 10, 6)[2 - level]
    for sd in (1, -1):
        x = sd * 1.52; r_ = lambda z, r: [(x + r * math.sin(t), 2.12 + r * math.cos(t), z) for t in (2 * math.pi * i / N for i in range(N))]; at = len(s.f); s.rings([r_(z, r) for z, r in ((2.35, .40), (2.28, .45), (2.45, .51), (3.3, .55), (4.3, .47), (4.75, .38))], lambda m: CHROME if m[2] < 2.44 else WHITE, (False, False)); s.turn(at)
        for z, r, c in ((2.55, .41, SEAM), (4.65, .37, SEAM)): q = len(s.v); s.v += r_(z, r); f = tuple(range(q, q + N)); s.face(f, c, False); s.face(f[::-1], c, False)
        if level: s.box((min(sd * .75, sd * 1.15), 2.02, 2.9), (max(sd * .75, sd * 1.15), 2.20, 4.2), WHITE)
    strut(s, (1.45, .25, 1.35), (1.45, 1.0, 1.25), .06, CHROME); strut(s, (0, .25, -5.3), (0, .95, -5.25), .05, CHROME); small_wheel(s, 1.35, 1.35, .30, .18); small_wheel(s, 1.58, 1.35, .30, .18); small_wheel(s, .11, -5.3, .22, .12); return s

def helicopter(level):
    s = Thing("helicopter", level); PAINT_ = PAINT; hull(s, [(-3.1, .05, 1.0, 1.15, 2), (-2.9, .38, .76, 1.50, 2.1), (-2.2, .70, .58, 1.98, 2.3), (-1.2, .80, .54, 2.28, 2.6), (.6, .80, .56, 2.32, 2.7), (1.6, .62, .82, 2.34, 2.4), (2.4, .34, 1.35, 2.25, 2.2), (3.4, .20, 1.62, 2.08, 2), (6.2, .12, 1.82, 2.10, 2)], PAINT); hull(s, [(-.9, .3, 2.1, 2.34, 3), (-.5, .46, 2.1, 2.62, 3), (1.3, .46, 2.1, 2.66, 3), (2.4, .26, 2.0, 2.40, 2.6)], PAINT); s.skin()
    s.decal("F", ((-.66, 1.30), (-.03, 1.25), (-.03, 2.05), (-.56, 2.02)), GLASS); s.decal("F", ((.66, 1.30), (.03, 1.25), (.03, 2.05), (.56, 2.02)), GLASS); s.decal("R", ((-2.05, 1.28), (-1.02, 1.28), (-1.02, 2.0), (-1.72, 1.94)), GLASS, both=True); s.decal("R", ((-.94, 1.30), (.38, 1.30), (.38, 2.0), (-.94, 2.0)), GLASS, both=True)
    s.decal("R", ((-3.1, .95), (6.2, 1.92), (6.2, 1.99), (-3.1, 1.10)), WHITE, both=True)
    for z in (-1.98, -.98, .42): s.line("R", (z, .78), (z, 1.3))
    wings(s, [(0, 1.95, 4.6, .55, .1), (1.25, 1.95, 4.65, .5, .1)], PAINT, 0.0); wings(s, [(0, 1.3, 6.1, .75, .10), (0, 1.95, 5.6, 1.3, .12), (0, 3.05, 6.45, .65, .12)], PAINT, 0.0, True)
    for sd in (1, -1): s.rod((sd * 1.05, .07, -2.1), (sd * 1.05, .07, 1.5), .045, PLASTIC, 6); [s.rod((sd * 1.05, .07, z), (sd * .5, .62, z), .035, PLASTIC, 6) for z in (-1.2, .7)]; s.rod((sd * 1.05, .07, -2.1), (sd * 1.05, .25, -2.5), .04, PLASTIC, 6)
    s.rod((0, 2.6, .1), (0, 3.12, .1), .07, CHROME, 8)
    for k in range(4):
        t = .5 + k * math.pi / 2; d, e = (math.sin(t), math.cos(t)), (math.cos(t), -math.sin(t)); at = len(s.f); s.rings([[(d[0] * q + e[0] * w * g, 3.08 + y - .013 * (q / 1.6) ** 2, .1 + d[1] * q + e[1] * w * g) for g, y in ((-1, 0), (0, .02), (1, 0), (0, -.02))] for q, w in ((.1, .07), (.9, .08), (1.3, .15), (3.2, .15), (5.05, .14))], PLASTIC); s.turn(at)
    for k in range(2): t = .9 + k * math.pi; s.rod((.22, 2.4, 6.75), (.22, 2.4 + .9 * math.cos(t), 6.75 + .9 * math.sin(t)), .045, PLASTIC, 5)
    s.rod((0, 2.4, 6.75), (.26, 2.4, 6.75), .05, CHROME, 6); return s

def airliner(level): b = A.airliner(level == 2); s = Thing("airliner", level); s.v, s.f, s.c, s.smooth, s.flat = b.v, b.f, b.c, b.smooth, b.flat; return s

def widebody(level):
    """The airliner of airport.py made larger; windows and cockpit keep their true size."""
    K, held, old = 1.72, [], (A.windows, A.patch, A.pane); A.windows = lambda s, st, *a: held.append(st); A.patch = lambda *a, **k: None; A.pane = lambda s, st, p, k=5: held.append(st)
    try: b = A.airliner(level == 2)
    finally: A.windows, A.patch, A.pane = old
    s = Thing("widebody", level); s.v, s.f, s.c, s.smooth, s.flat = [tuple(K * q for q in v) for v in b.v], b.f, b.c, b.smooth, b.flat; st = [tuple(K * q for q in p) for p in held[0]]
    for p in (((-17.62, .04), (-17.3, .60), (-16.95, .52), (-17.12, .04)), ((-17.26, .66), (-16.7, .88), (-16.5, .72), (-16.90, .57)), ((-16.64, .89), (-16.1, .97), (-16.1, .82), (-16.36, .72))): A.pane(s, st, [(z * K, a) for z, a in p], 5 if level == 2 else 1)
    if level == 2:
        A.windows(s, st, -22, 20, .56, 7.35, .27, .40, ((-13.2, -11.6), (-2.5, -.9), (8.4, 10)))
        for z in (-24.3, -12.4, -1.7, 9.2, 21):
            for a, b_, c, d in ((z - .56, z - .50, 1.10, 1.66), (z + .50, z + .56, 1.10, 1.66), (z - .56, z + .56, 1.085, 1.10), (z - .56, z + .56, 1.66, 1.675)): A.patch(s, st, a, b_, c, d, GREY, k=1 if d - c < .1 else 4)
    return s

SHAPES = {"hatch": lambda l: car("hatch", l), "saloon": lambda l: car("saloon", l), "suv": lambda l: car("suv", l), "van": van, "pickup": pickup, "lorry": lorry, "bus": bus, "highwing": highwing, "lowwing": lowwing, "bizjet": bizjet, "helicopter": helicopter, "airliner": airliner, "widebody": widebody}

def finish(s):
    ob = A.build(s, 0); me = ob.data; me.set_sharp_from_angle(angle=math.radians(s.sharp)); g = me.attributes.new("shine", "FLOAT", "FACE"); g.data.foreach_set("value", [s.gloss.get(i, SHINE.get(tuple(c[:3]), .2)) for i, c in enumerate(s.c)])
    n = [tuple(q.vector) for q in me.corner_normals]
    for p in me.polygons:
        if p.index in s.normals:
            own = {tuple(round(q, 5) for q in s.v[v]): m for v, m in zip(s.f[p.index], s.normals[p.index])}
            for l in p.loop_indices: n[l] = own[tuple(round(q, 5) for q in s.v[me.loops[l].vertex_index])]
    me.normals_split_custom_set(n); return ob

def look(obs, out):
    """A plain picture in daylight, in a row."""
    sc = bpy.context.scene; cols = [(.62, .02, .02), (.02, .09, .30), (.72, .73, .74), (.8, .8, .8), (.06, .065, .07), (.03, .16, .10), (.7, .42, .03)]; x = 0
    for i, ob in enumerate(obs):
        m = bpy.data.materials.new("p"); m.use_nodes = True; N, K = m.node_tree.nodes, m.node_tree.links; b = N["Principled BSDF"]; c = N.new("ShaderNodeVertexColor"); c.layer_name = "Color"; mix = N.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.inputs[6].default_value = (*cols[i % 7], 1); mix.inputs[7].default_value = (1, 1, 1, 1); K.new(c.outputs["Alpha"], mix.inputs[0]); mu = N.new("ShaderNodeMix"); mu.data_type = "RGBA"; mu.blend_type = "MULTIPLY"; mu.inputs[0].default_value = 1; K.new(mix.outputs[2], mu.inputs[6]); K.new(c.outputs["Color"], mu.inputs[7]); K.new(mu.outputs[2], b.inputs["Base Color"])
        a = N.new("ShaderNodeAttribute"); a.attribute_name = "shine"; r = N.new("ShaderNodeMath"); r.operation = "SUBTRACT"; r.inputs[0].default_value = .9; K.new(a.outputs["Fac"], r.inputs[1]); K.new(r.outputs[0], b.inputs["Roughness"]); ob.data.materials.append(m)
        w = ob.dimensions.x; ob.location.x = x + w / 2; x += w + (1.0 if w < 4 else 2)
    span = x; ob = obs[0]; big = max(o.dimensions.z for o in obs); hi = max(o.dimensions.y for o in obs)
    bpy.ops.mesh.primitive_plane_add(size=900, rotation=(math.pi / 2, 0, 0)); g = bpy.data.materials.new("g"); g.use_nodes = True; g.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.16, .16, .165, 1); bpy.context.object.data.materials.append(g)
    w = sc.world; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.45, .62, .9, 1); w.node_tree.nodes["Background"].inputs[1].default_value = .7
    sun = bpy.data.lights.new("s", "SUN"); sun.energy = 4; sun.angle = .01; so = bpy.data.objects.new("s", sun); sc.collection.objects.link(so); so.rotation_mode = "QUATERNION"; so.rotation_quaternion = Vector((.5, 1, -.6)).to_track_quat("Z", "Y")
    cam = bpy.data.cameras.new("c"); cam.lens = 50; co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co; sc.render.engine = "CYCLES"; sc.cycles.samples = 24; sc.cycles.use_denoising = False; sc.render.resolution_x, sc.render.resolution_y = 1500, 620; sc.view_settings.view_transform = "Standard"
    for k, (dz, up) in enumerate(((-1, .28), (1, .38))):
        d = max(span * .85, big * 1.6); mid = Vector((span / 2, hi * .4, 0)); co.location = mid + Vector((d * .45, d * up, dz * d)); z = (co.location - mid).normalized(); x = Vector((0, 1, 0)).cross(z).normalized(); y = z.cross(x); co.rotation_mode = "QUATERNION"; co.rotation_quaternion = Matrix((x, y, z)).transposed().to_quaternion(); sc.render.filepath = out.replace(".png", f"{k}.png"); bpy.ops.render.render(write_still=True)

if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True); w = bpy.data.worlds.new("w"); bpy.context.scene.world = w; w.light_settings.distance = 3
    if sys.argv[1] == "--look":
        names = sys.argv[3:] or list(SHAPES); obs = [finish(SHAPES[n.rstrip("012")](int(n[-1]) if n[-1] in "012" else 2)) for n in names]; look(obs, sys.argv[2]); sys.exit()
    A.pack([finish(f(l)) for f in SHAPES.values() for l in (2, 1, 0)], sys.argv[1])
