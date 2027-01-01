#!/usr/bin/env python3
"""What stands beside the runway, modelled in Blender: the commuter of the local traffic, a runway edge
light, a PAPI unit and a windsock. Writes fly/scenery/airport.bin, read by fly/js/airport.js.

    pip install bpy                      (Blender 5 as a Python module; or run it with `blender --background --python`)
    python3 airport.py ../../fly/scenery/airport.bin        (a name that ends in .glb gives a file for Blender)

Own shapes from public dimensions, no foreign models. Axes as in the simulator: x to the right, y up, the nose towards -z,
metres. No textures: colours sit in the corners of the mesh, with the ambient occlusion that Blender's Cycles works out
already multiplied in. The colour's alpha says what the airline paints: 1 stays as it is, 0 takes the airline's colour.
"""
import bpy, gzip, json, math, struct, sys

WHITE, BELLY, GREY, METAL, DARK, GLASS, TYRE = (.93, .94, .95), (.62, .64, .66), (.50, .52, .54), (.52, .53, .55), (.05, .055, .06), (.018, .024, .03), (.02, .02, .021)
ORANGE, YELLOW, CLOTH = (.80, .16, .02), (.78, .50, .03), (.80, .79, .75)

class Shape:
    """Collects corners and faces, each face with its colour."""
    def __init__(s, name): s.name, s.v, s.f, s.c, s.smooth, s.flat = name, [], [], [], [], set()
    def face(s, idx, colour, smooth=True, own=1.0): s.f.append(tuple(idx)); s.c.append((*colour, own)); s.smooth.append(smooth)
    def loft(s, rings, colour, caps=(True, True), own=1.0, flip=False, closed=True):
        """Skin over rings with the same number of points. colour: one, or a function of the middle of the face."""
        n, at = len(rings[0]), len(s.v)
        for r in rings: s.v += [tuple(p) for p in r]
        for j in range(len(rings) - 1):
            for i in range(n if closed else n - 1):
                a, b, c, d = at + j * n + i, at + j * n + (i + 1) % n, at + (j + 1) * n + (i + 1) % n, at + (j + 1) * n + i
                m = [sum(s.v[q][k] for q in (a, b, c, d)) / 4 for k in range(3)]
                s.face((d, c, b, a) if flip else (a, b, c, d), colour(m) if callable(colour) else colour, own=own)
        for k, e in enumerate(caps):
            if e:
                r = [at + (len(rings) - 1) * n * k + i for i in range(n)]; m = [sum(s.v[q][x] for q in r) / n for x in range(3)]
                s.face(r[::-1] if (k == 0) != flip else r, colour(m) if callable(colour) else colour, False, own)
    def box(s, a, b, colour):
        x0, y0, z0 = a; x1, y1, z1 = b; at = len(s.v); s.v += [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
        for q in ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)): s.face([at + i for i in q], colour, False)
    def rod(s, a, b, r, colour, n=8, r2=None):
        d = [b[k] - a[k] for k in range(3)]; l = math.hypot(*d); d = [x / l for x in d]; up = (0, 1, 0) if abs(d[1]) < .9 else (1, 0, 0)
        u = (d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]); l = math.hypot(*u); u = [x / l for x in u]; w = (d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0])
        s.loft([[tuple(p[k] + q * (u[k] * math.cos(t) + w[k] * math.sin(t)) for k in range(3)) for t in (2 * math.pi * i / n for i in range(n))] for p, q in ((a, r), (b, r if r2 is None else r2))], colour)
    def wheel(s, x, y, z, r, w):
        ring = lambda q, xx: [(xx, y + q * math.cos(t), z + q * math.sin(t)) for t in (2 * math.pi * i / 16 for i in range(16))]
        s.loft([ring(r * .55, x - w * .5), ring(r * .9, x - w * .5), ring(r, x - w * .28), ring(r, x + w * .28), ring(r * .9, x + w * .5), ring(r * .55, x + w * .5)], TYRE, (False, False)); s.loft([ring(r * .55, x - w * .42), ring(r * .55, x + w * .42)], METAL)

def ring(z, r, y, n=28, x=0, tall=1.0): return [(x - r * math.sin(t), y + r * tall * math.cos(t), z) for t in (2 * math.pi * (i + .5) / n for i in range(n))]
def curve(stations, z):
    """Smooth through stations (z, r, y)."""
    i = max(0, min(len(stations) - 2, next((k for k in range(len(stations) - 1) if z <= stations[k + 1][0]), len(stations) - 2))); P = [stations[max(0, min(len(stations) - 1, i + k))] for k in (-1, 0, 1, 2)]; a, b = P[1], P[2]; h = b[0] - a[0]; t = (z - a[0]) / h; out = []
    for k in (1, 2):
        m0 = 0 if P[0] is a else (b[k] - P[0][k]) / (b[0] - P[0][0]) * h; m1 = 0 if P[3] is b else (P[3][k] - a[k]) / (P[3][0] - a[0]) * h
        if P[0] is a: m0 = (b[k] - a[k]) * (2.2 if k == 1 else 1)
        if P[3] is b: m1 = b[k] - a[k]
        out.append((2 * t ** 3 - 3 * t * t + 1) * a[k] + (t ** 3 - 2 * t * t + t) * m0 + (3 * t * t - 2 * t ** 3) * b[k] + (t ** 3 - t * t) * m1)
    return out
FINE = [9]                                                       # points along half a wing section
def section(c, t, camber=.018):
    """Outline of a wing section, from the trailing edge over the top to the nose and back below: (along, up) in metres."""
    n = FINE[0]; xs = [.5 * (1 + math.cos(math.pi * i / n)) for i in range(n + 1)]; th = lambda x: 5 * t * (.2969 * math.sqrt(x) - .126 * x - .3516 * x * x + .2843 * x ** 3 - .1036 * x ** 4); m = lambda x: 4 * camber * x * (1 - x)
    return [(x * c, (m(x) + th(x)) * c) for x in xs] + [(x * c, (m(x) - th(x)) * c) for x in xs[-2:0:-1]]
def wing(s, stations, side, colour, own=1.0, up=False):
    """stations: (out, height, leading edge z, chord, thickness)."""
    rings = [[((side * o + (q if up else 0), h + (0 if up else q), z + x) if not up else (q * side, h, z + x)) for x, q in section(c, t, 0 if up else .018)] for o, h, z, c, t in stations]
    at = len(s.f); s.loft(rings, colour, (False, True), own); mid = [sum(p[k] for r in rings for p in r) / len(rings) / len(rings[0]) for k in range(3)]; volume = 0
    for f in s.f[at:]:                                                                  # inside out? then turn every face round
        a = [s.v[f[0]][k] - mid[k] for k in range(3)]
        for i in range(1, len(f) - 1): b, c = ([s.v[f[i + j]][k] - mid[k] for k in range(3)] for j in (0, 1)); volume += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])
    if volume < 0: s.f[at:] = [f[::-1] for f in s.f[at:]]
def tube(s, st, steps, colour, n=28, x=0):
    s.loft([ring(z, max(.02, curve(st, z)[0]), curve(st, z)[1], n, x) for z in steps], colour)
def steps(a, b, fine_a, fine_b, step): 
    out, z = [], a
    while z < b - 1e-6: out.append(z); near = min(1, (z - a) / fine_a, ) if z - a < fine_a else min(1, (b - z) / fine_b); z += max(step * max(near, .12), .05)
    return out + [b]
def on(st, z, ang, lift=.012):
    r, y = curve(st, z); return (( r + lift) * math.sin(ang), y + (r + lift) * math.cos(ang), z)
def patch(s, st, z0, z1, a0, a1, colour, own=1.0, k=1):
    for sd in (1, -1):
        for i in range(k):
            u, v = a0 + (a1 - a0) * i / k, a0 + (a1 - a0) * (i + 1) / k; at = len(s.v); s.v += [on(st, z0, sd * u), on(st, z1, sd * u), on(st, z1, sd * v), on(st, z0, sd * v)]; s.flat.add(len(s.f)); s.face([at + q for q in ((3, 2, 1, 0) if sd < 0 else (0, 1, 2, 3))], colour, own=own)
def pane(s, st, p, k=5):
    """A window with four corners (z, angle from the top), bent along the skin, on both sides."""
    for sd in (1, -1):
        at = len(s.v)
        for j in range(k + 1):
            for i in range(k + 1):
                u, v = i / k, j / k; z, a = [(1 - v) * ((1 - u) * p[0][q] + u * p[1][q]) + v * ((1 - u) * p[3][q] + u * p[2][q]) for q in (0, 1)]; s.v.append(on(st, z, sd * a, .016))
        for j in range(k):
            for i in range(k): q = at + j * (k + 1) + i; f = (q, q + 1, q + k + 2, q + k + 1); s.flat.add(len(s.f)); s.face(f if sd < 0 else f[::-1], GLASS)
def windows(s, st, z0, z1, pitch, y, w, h, skip=()):
    z = z0
    while z < z1:
        if not any(a < z < b for a, b in skip):
            r, yc = curve(st, z); a = math.acos(max(-1, min(1, (y - yc) / r))); d = h / 2 / r; patch(s, st, z - w / 2, z + w / 2, a - d, a + d, GLASS)
        z += pitch

def paint(st, low): return lambda m: WHITE if m[1] > curve(st, m[2])[1] + low * curve(st, m[2])[0] else BELLY      # white above, grey belly

def airliner(near=True):
    """For ground.py. near=False: the same aircraft with few corners, for a distance and for the shadows."""
    s = Shape("airliner" if near else "airliner_far"); FINE[0] = 9 if near else 4; N = (lambda n: n) if near else (lambda n: max(6, n * 10 // 32)); st = [(-18.9, .02, 3.08), (-18.72, .46, 3.1), (-18.2, .87, 3.16), (-17.2, 1.32, 3.34), (-15.8, 1.72, 3.54), (-14.2, 1.93, 3.68), (-12.8, 1.98, 3.72), (8.2, 1.98, 3.72), (12, 1.72, 3.96), (15.4, 1.12, 4.42), (17.6, .60, 4.78), (18.7, .26, 5.0)]
    tube(s, st, steps(-18.9, 18.7, 4, 6, 1.05) if near else [-18.9, -18.4, -17.2, -15, -12.8, 8.2, 13, 16.5, 18.7], paint(st, -.5), N(32))
    if near: windows(s, st, -12.6, 10.6, .533, 4.28, .25, .36, ((-2.4, -1.9), (-.9, -.4)))
    for p in (((-17.62, .04), (-17.3, .74), (-16.72, .60), (-16.92, .04)), ((-17.24, .80), (-16.5, 1.04), (-16.16, .80), (-16.66, .65)), ((-16.42, 1.05), (-15.72, 1.13), (-15.78, .92), (-16.08, .82))): pane(s, st, p, 5 if near else 1)      # cockpit
    for z in (-14.6, 12.0) if near else ():                                                                                                                                 # doors: only their edges
        for a, b, c, d in ((z - .42, z - .38, .98, 1.72), (z + .38, z + .42, .98, 1.72), (z - .42, z + .42, .96, .985), (z - .42, z + .42, 1.715, 1.74)): patch(s, st, a, b, c, d, GREY, k=1 if d - c < .1 else 4)
    s.loft([[(x * w, 2.2 - h + (.55 * (1 - abs(x) ** 3)) * 0, z) for x in (-1, -.6, 0, .6, 1)] + [(x * w, 2.75, z) for x in (1, 0, -1)] for z, w, h in ((-7.4, .9, .1), (-6.2, 1.75, .62), (-3, 1.95, .74), (1.5, 1.95, .74), (3.4, 1.6, .55), (4.8, .8, .1))], BELLY)      # wing fairing
    for sd in (1, -1):
        wing(s, [(1.0, 2.35, -6.3, 7.1, .15), (3.4, 2.58, -5.05, 5.75, .14), (6.3, 2.88, -3.5, 4.2, .125), (11.6, 3.45, -.7, 2.95, .115), (16.6, 3.98, 1.95, 1.75, .11), (17.05, 4.25, 2.35, 1.4, .1), (17.35, 5.0, 3.0, 1.05, .09), (17.6, 6.2, 3.85, .55, .09)], sd, lambda m: GREY if m[1] < 4.1 else WHITE)
        wing(s, [(.3, 5.0, 12.9, 3.9, .1), (6.2, 5.55, 16.35, 1.35, .09)], sd, GREY)
        x = sd * 5.75; prof = [(-6.75, .98), (-6.95, 1.07), (-6.75, 1.17), (-6.1, 1.27), (-5, 1.3), (-3.8, 1.17), (-3.0, .99)]                                       # nacelle: lip, cowl, intake, fan, exhaust
        s.loft([ring(z, r, 1.78, N(24), x) for z, r in prof], lambda m: METAL if m[2] < -6.6 else WHITE, (False, False)); s.loft([ring(z, r, 1.78, N(24), x) for z, r in ((-6.75, .98), (-6.2, .95), (-5.7, .95))], METAL, (False, False), flip=True)
        s.loft([ring(-5.72, .95, 1.78, N(24), x), ring(-5.7, .28, 1.78, N(24), x)], DARK, (False, False), flip=True); s.loft([ring(z, r, 1.78, N(12), x) for z, r in ((-6.25, .03), (-6.05, .16), (-5.72, .28))], GREY, (True, False))
        s.loft([ring(z, r, 1.78, N(20), x) for z, r in ((-3.4, .8), (-2.3, .62), (-2.0, .56))], METAL, (True, False)); s.loft([ring(z, r, 1.78, N(12), x) for z, r in ((-2.6, .42), (-1.9, .3), (-1.3, .04))], DARK); s.loft([ring(-3.02, .98, 1.78, N(24), x), ring(-3.1, .7, 1.78, N(24), x)], DARK, (False, False))
        s.loft([[(x - w, y0, z), (x + w, y0, z), (x + w * .8, y1, z), (x - w * .8, y1, z)] for z, w, y0, y1 in ((-5.4, .06, 2.9, 3.08), (-4, .17, 2.75, 3.2), (-2.2, .17, 2.3, 3.0), (-.2, .05, 2.6, 2.85))], WHITE)
        s.rod((sd * 3.8, .6, 1.25), (sd * 3.7, 2.6, 1.0), .13, METAL); s.rod((sd * 3.8, .9, 1.2), (sd * 2.3, 2.5, 1.0), .07, METAL); s.rod((sd * 3.45, .58, 1.25), (sd * 4.15, .58, 1.25), .09, METAL)
        if not near: s.box((sd * 3.8 - .6, 0, .7), (sd * 3.8 + .6, 1.15, 1.8), TYRE); continue
        for o in (-.46, .46): s.wheel(sd * 3.8 + o, .58, 1.25, .58, .42)
        for o in (-.25, .25): s.wheel(sd * .0 + o, .38, -12.4, .38, .22) if sd > 0 else None
        if near:
          for o, h, z, l in ((4.9, 2.62, -.1, 1.9), (8.4, 3.0, .55, 1.6), (11.7, 3.36, 1.3, 1.3)): s.loft([ring(z + l * t, r, h - .1, 8, sd * o, 1.5) for t, r in ((0, .03), (.3, .13), (.65, .12), (1, .02))], GREY)                                                                                  # flap tracks
    s.rod((0, .4, -12.4), (0, 2.2, -12.2), .1, METAL); s.rod((0, .9, -12.35), (0, 2.1, -11.2), .05, METAL)
    wing(s, [(0, 5.35, 10.6, 7.3, .06), (0, 5.95, 12.1, 5.9, .1), (0, 11.75, 16.7, 2.2, .1)], 1, WHITE, 0.0, True)
    return s

def commuter():
    FINE[0] = 9; s = Shape("commuter"); st = [(-10.2, .02, -.42), (-10.05, .34, -.4), (-9.6, .64, -.34), (-8.8, .95, -.2), (-7.8, 1.22, -.06), (-6.6, 1.4, 0), (-5.4, 1.43, 0), (5.6, 1.43, 0), (8.6, 1.02, .36), (11.0, .48, .82), (12.3, .12, 1.02)]
    tube(s, st, steps(-10.2, 12.3, 3, 4, .95), paint(st, -.42), 28); windows(s, st, -5.8, 5.4, .78, .34, .3, .42)
    for p in (((-9.12, .04), (-8.85, .78), (-8.36, .60), (-8.52, .04)), ((-8.8, .84), (-7.95, 1.12), (-7.75, .84), (-8.3, .65))): pane(s, st, p)
    s.loft([[(-w, 1.2, z), (w, 1.2, z), (w * .9, h, z), (-w * .9, h, z)] for z, w, h in ((-2.2, .3, 1.3), (-1.4, .85, 1.78), (1.4, .85, 1.72), (2.6, .3, 1.3))], WHITE)
    for sd in (1, -1):
        wing(s, [(.2, 1.62, -1.35, 2.6, .17), (4.2, 1.66, -1.3, 2.55, .17), (12.1, 1.92, -.75, 1.42, .13), (12.35, 1.95, -.45, .9, .1)], sd, GREY); wing(s, [(0, 5.5, 9.7, 1.75, .11), (3.65, 5.56, 10.2, 1.05, .1)], sd, GREY)
        x = sd * 4.05; tube(s, [(-4.0, .22, 1.05), (-3.6, .42, 1.05), (-2.6, .58, 1.02), (0, .6, 1.05), (2.2, .34, 1.3), (3.2, .05, 1.4)], [-4, -3.8, -3.4, -2.8, -2, -1, 0, 1, 2, 2.7, 3.2], WHITE, 18, x); s.loft([ring(z, r, 1.05, 12, x) for z, r in ((-4.6, .02), (-4.4, .15), (-4.0, .23))], METAL)
        s.loft([ring(-3.55, .2, .62, 10, x), ring(-3.4, .24, .6, 10, x)], DARK); tube(s, [(-3.2, .1, -1.25 + .1), (-1.6, .5, -1.2 + .1), (1.4, .5, -1.2 + .1), (3, .08, -1.1 + .1)], [-3.2, -2.7, -2, -1, 0, 1, 2, 3], BELLY, 14, sd * 1.05)      # gear pods
    wing(s, [(0, 1.0, 6.3, 5.4, .05), (0, 1.7, 7.9, 3.8, .11), (0, 5.6, 9.5, 2.5, .12)], 1, WHITE, 0.0, True)
    return s

def discs():
    s = Shape("commuter_discs")
    for sd in (1, -1): s.loft([[(sd * 4.05 + r * math.sin(t), 1.05 + r * math.cos(t), -4.2) for t in (2 * math.pi * i / 40 for i in range(40))] for r in (.25, 1.0, 1.85, 1.96)], lambda m: YELLOW if math.hypot(m[0] - sd * 4.05, m[1] - 1.05) > 1.88 else DARK, (False, False))
    return s

def lamp():
    s = Shape("lamp"); up = lambda y, r: [(r * math.sin(t), y, r * math.cos(t)) for t in (2 * math.pi * i / 12 for i in range(12))]
    s.loft([up(-.05, .17), up(.03, .17), up(.05, .12)], GREY); s.loft([up(.05, .03), up(.24, .03)], YELLOW); s.loft([up(.23, .05), up(.27, .1), up(.36, .11), up(.38, .085)], YELLOW); s.loft([up(.38, .075), up(.44, .078), up(.5, .055), up(.525, .02)], (.75, .78, .78))
    return s

def papi():
    s = Shape("papi"); s.box((-.62, .34, -.55), (.62, .72, .75), WHITE); s.box((-.66, .70, -.62), (.66, .75, .80), ORANGE); s.box((-.60, .36, -.57), (.60, .69, -.5), DARK)      # shines towards -z
    for x in (-.38, 0, .38): s.loft([ring(-.66, .125, .53, 18, x), ring(-.64, .15, .53, 18, x), ring(-.56, .15, .53, 18, x)], (.55, .60, .62))
    for x in (-.5, .5):
        for z in (-.4, .6): s.rod((x, -.05, z), (x, .35, z), .03, YELLOW); s.rod((x, -.05, z), (x, .02, z), .1, GREY)
    return s

def mast():
    s = Shape("mast"); up = lambda y, r: [(r * math.sin(t), y, r * math.cos(t)) for t in (2 * math.pi * i / 12 for i in range(12))]
    s.box((-.55, -.3, -.55), (.55, .06, .55), (.4, .4, .38)); hs = [0, 1.1, 2.2, 3.3, 4.4, 5.5, 6.6, 7.7]
    for a, b in zip(hs, hs[1:]): s.loft([up(a, .11 - .006 * a), up(b, .11 - .006 * b)], ORANGE if hs.index(a) % 2 == 0 else CLOTH, (False, b == 7.7))
    s.loft([up(7.62, .05), up(7.95, .05)], METAL); return s

def sock():
    """Hangs from the hinge at the origin and points along +z."""
    s = Shape("sock"); n, L, k = 24, 5.2, 26
    def at(t):
        r = .62 - .36 * t; wave = .035 * t * math.sin(9 * t + 1); return [(-(r * (1 + .05 * t * math.sin(3 * a + 7 * t))) * math.sin(a), r * (1 + .06 * t * math.sin(2 * a + 5 * t)) * math.cos(a) - .10 * t * t + wave, .25 + L * t) for a in (2 * math.pi * i / n for i in range(n))]
    rings = [at(j / k) for j in range(k + 1)]; col = lambda m: ORANGE if int(max(0, min(.999, (m[2] - .25) / L)) * 5) % 2 == 0 else CLOTH
    s.loft(rings, col, (False, False)); s.loft([[(x * .97, y * .97, z) for x, y, z in r] for r in rings], lambda m: tuple(c * .55 for c in col(m)), (False, False), flip=True)
    for a in range(4): t = a * math.pi / 2 + .4; s.rod((0, 0, 0), (.63 * math.sin(t), .63 * math.cos(t), .26), .014, METAL, 6)
    for i in range(16): t, u = 2 * math.pi * i / 16, 2 * math.pi * (i + 1) / 16; s.rod((.63 * math.sin(t), .63 * math.cos(t), .26), (.63 * math.sin(u), .63 * math.cos(u), .26), .02, METAL, 6)
    return s

def pack(obs, out):
    """Every shape as whole numbers: places in 1/scale metres, directions in 1/127, colours as square roots in 1/255. gzip around it."""
    head, body = {}, []
    for ob in obs:
        me = ob.data; co = me.color_attributes["Color"].data; shine = me.attributes.get("shine"); shine = [round(127 * q.value) for q in shine.data] if shine else [0] * len(me.polygons); far = max(abs(q) for v in me.vertices for q in v.co); k = 32000 / far; seen, idx = {}, []; me.calc_loop_triangles()
        for t in me.loop_triangles:
            for l in t.loops:
                key = (*(round(q * k) for q in me.vertices[me.loops[l].vertex_index].co), 0, *(round(q * 127) for q in me.corner_normals[l].vector), shine[t.polygon_index], *(round(255 * math.sqrt(max(0, min(1, q)))) if i < 3 else round(255 * q) for i, q in enumerate(co[l].color)))
                idx.append(seen.setdefault(key, len(seen)))
        at = sum(len(b) for b in body); body.append(b"".join(struct.pack("<4h4b4B", *v) for v in seen) + struct.pack(f"<{len(idx)}H", *idx) + b"\0" * (-2 * len(idx) % 4)); head[ob.name] = [at, len(seen), len(idx), round(1 / k, 9)]
    h = json.dumps(head).encode(); h += b" " * (-len(h) % 4)
    with open(out, "wb") as f: f.write(gzip.compress(struct.pack("<I", len(h)) + h + b"".join(body), 9, mtime=0))

def build(s, ground):
    def mesh(faces):
        me = bpy.data.meshes.new(s.name); me.from_pydata(s.v, [], [s.f[i] for i in faces]); me.polygons.foreach_set("use_smooth", [s.smooth[i] for i in faces]); me.update(); ob = bpy.data.objects.new(s.name, me); bpy.context.scene.collection.objects.link(ob); return ob
    # daylight that reaches each corner; windows and door lines lie on the skin and must not darken it
    solid = [i for i in range(len(s.f)) if i not in s.flat]; tmp = mesh(solid); me = tmp.data; me.color_attributes.active_color = me.color_attributes.new("AO", "FLOAT_COLOR", "CORNER"); me.materials.append(bpy.data.materials.new("m")); floor = None
    if ground is not None: bpy.ops.mesh.primitive_plane_add(size=200, rotation=(math.pi / 2, 0, 0), location=(0, ground, 0)); floor = bpy.context.object
    bpy.ops.object.select_all(action="DESELECT"); tmp.select_set(True); bpy.context.view_layer.objects.active = tmp
    bpy.context.scene.render.engine = "CYCLES"; bpy.context.scene.cycles.samples = 256; bpy.context.scene.render.bake.target = "VERTEX_COLORS"; bpy.ops.object.bake(type="AO")
    raw = [0.0] * (4 * len(me.loops)); me.color_attributes["AO"].data.foreach_get("color", raw); shade = {i: [raw[4 * l] for l in p.loop_indices] for i, p in zip(solid, me.polygons)}
    for o in (tmp, floor):
        if o: bpy.data.objects.remove(o)
    ob = mesh(range(len(s.f))); me = ob.data; out = []
    for i, p in enumerate(me.polygons):
        for q in range(len(p.vertices)): k = .42 + .58 * min(1, shade[i][q] if i in shade else 1) ** .8; c = s.c[i]; out += [c[0] * k, c[1] * k, c[2] * k, c[3]]
    co = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER"); co.data.foreach_set("color", out); me.color_attributes.active_color = co; me.color_attributes.render_color_index = 0
    print(s.name, sum(len(p.vertices) - 2 for p in me.polygons), "triangles", len(me.vertices), "corners"); return ob

if __name__ == "__main__":
    out = sys.argv[-1]; bpy.ops.wm.read_factory_settings(use_empty=True); w = bpy.data.worlds.new("w"); bpy.context.scene.world = w; w.light_settings.distance = 6
    obs = [build(f, g) for f, g in ((commuter(), None), (discs(), None), (lamp(), 0), (papi(), 0), (mast(), 0), (sock(), None))]
    if not out.endswith(".glb"): pack(obs, out); sys.exit()
    bpy.ops.object.select_all(action="SELECT"); bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_yup=False, export_materials="NONE", export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_normals=True, export_texcoords=False, export_animations=False)
