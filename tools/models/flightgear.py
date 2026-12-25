#!/usr/bin/env python3
"""Turns a FlightGear aircraft (AC3D models and their XML animations) into two GLB files for the simulator.

Animations that hang on something the simulator knows (surfaces, gear, instruments) stay alive: each becomes a node with its
rule in `extras`, read by fly/js/fgmodel.js. All others are worked out once, with the values the aircraft has in flight,
and disappear. What is left is merged by material, so the browser draws tens of meshes instead of thousands.
"""
import copy, json, math, os, re, struct, sys, pickle, hashlib, io, urllib.request
import xml.etree.ElementTree as ET
import numpy as np
import mapbox_earcut as earcut
from PIL import Image

# ------------------------------------------------------------------ property lists
class P:
    __slots__ = ("name", "i", "v", "kids", "up", "alias")
    def __init__(s, name="", i=0, up=None): s.name, s.i, s.v, s.kids, s.up, s.alias = name, i, None, [], up, None
    def child(s, name, i=0, make=False):
        s = s.real()
        for k in s.kids:
            if k.name == name and k.i == i: return k.real()
        if make: k = P(name, i, s); s.kids.append(k); return k
    def real(s):
        n = 0
        while s.alias is not None and n < 20:
            t = s.at(s.alias, True)
            if t is None or t is s: break
            s = t; n += 1
        return s
    def at(s, path, raw=False):
        n = s
        if path.startswith("/"):
            while n.up is not None: n = n.up
        for part in path.strip("/").split("/"):
            if part in ("", "."): continue
            if part == "..":
                n = n.up
                if n is None: return None
                continue
            m = re.match(r"^([^\[]+)(?:\[(\d+)\])?$", part)
            if not m: return None
            n = n.child(m[1], int(m[2] or 0))
            if n is None: return None
        return n
    def all(s, name): return [k.real() for k in sorted((k for k in s.real().kids if k.name == name), key=lambda k: k.i)]
    def get(s, path, d=None):
        n = s.at(path); return d if n is None or n.v is None or n.v == "" else n.v
    def num(s, path, d=0.0):
        v = s.get(path)
        return d if v is None else num(v, d)
    def copy_from(s, o):
        if o.v is not None: s.v = o.v; s.alias = None
        if o.alias: s.alias = o.alias
        for k in o.kids: s.raw(k.name, k.i).copy_from(k)
    def raw(s, name, i):
        for k in s.kids:
            if k.name == name and k.i == i: return k
        k = P(name, i, s); s.kids.append(k); return k

def num(v, d=0.0):
    if isinstance(v, (int, float)): return float(v)
    v = str(v).strip().lower()
    if v in ("true", "yes"): return 1.0
    if v in ("false", "no", ""): return 0.0
    try: return float(v)
    except ValueError:
        m = re.match(r"[-+]?\d*\.?\d+(e[-+]?\d+)?", v)
        return float(m[0]) if m else d

class Files:
    """Finds files of the aircraft, and fetches shared ones from FlightGear's own data set when needed."""
    def __init__(s, root, name, extra=None): s.root, s.name, s.missing, s.extra = root, name, set(), extra or ()
    def find(s, path, here, why=""):
        path = path.strip().replace("\\", "/")
        if not path: return None
        tries = [os.path.join(here, path)]
        m = re.match(r"/?Aircraft/([^/]+)/(.*)", path)
        if m: tries.append(os.path.join(s.root, m[2]))
        tries += [os.path.join(s.root, path.lstrip("/"))]
        for t in tries:
            if os.path.isfile(t): return os.path.normpath(t)
            t = nocase(t)
            if t: return t
        rel = path.lstrip("/") if re.match(r"/?(Aircraft|Models|Textures|Generic|Input|Fonts)/", path) else None
        if not rel and SHARE in os.path.abspath(here): rel = os.path.relpath(os.path.normpath(os.path.join(here, path)), SHARE)
        if rel:
            t = share(rel)
            if t: return t
        s.missing.add(path)

SOURCES = os.environ.get("FG_SOURCES") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "sources")
SHARE = os.path.join(SOURCES, "fgdata")
def share(rel):
    out = os.path.join(SHARE, rel); no = out + ".404"
    if os.path.isfile(out): return out
    if os.path.exists(no) or ".." in rel or "\n" in rel: return None
    os.makedirs(os.path.dirname(out), exist_ok=True)
    try:
        with urllib.request.urlopen("https://gitlab.com/flightgear/fgdata/-/raw/next/" + urllib.request.quote(rel), timeout=20) as r: data = r.read()
        open(out, "wb").write(data); return out
    except Exception as e:
        open(no, "w").write(str(e)); return None

_dirs = {}
def nocase(p):
    d, f = os.path.split(p); d = os.path.normpath(d)
    if d not in _dirs:
        try: _dirs[d] = {x.lower(): x for x in os.listdir(d)}
        except OSError: _dirs[d] = {}
    x = _dirs[d].get(f.lower())
    return os.path.join(d, x) if x and os.path.isfile(os.path.join(d, x)) else None

def read_xml(path, files):
    try: root = ET.parse(path).getroot()
    except ET.ParseError as e:
        txt = open(path, encoding="utf-8", errors="replace").read()
        txt = re.sub(r"<!--.*?-->", "", txt, flags=re.S)
        txt = re.sub(r"&(?!\w+;|#)", "&amp;", txt).strip()
        try: root = ET.fromstring(txt)
        except ET.ParseError as e2: print("  bad xml", path, e2); return P("PropertyList")
    here = os.path.dirname(path); out = P("PropertyList")
    def fill(el, node):
        inc = el.get("include")
        if inc:
            f = files.find(inc, here)
            if f: node.copy_from(read_xml(f, files))
        if el.get("alias"): node.alias = el.get("alias")
        kids = list(el)
        if not kids:
            t = (el.text or "").strip()
            if t or not inc: node.v = t
        count = {}
        for k in kids:
            if not isinstance(k.tag, str): continue
            n = k.get("n"); i = int(n) if n is not None else count.get(k.tag, 0)
            count[k.tag] = max(count.get(k.tag, 0), i + 1)
            fill(k, node.raw(k.tag, i))
    fill(root, out); return out

# ------------------------------------------------------------------ AC3D
class Obj:
    def __init__(s, name=""): s.name, s.kids, s.mesh, s.anim = name, [], None, None

def read_ac(path, files):
    st = os.stat(path); key = hashlib.md5(f"{path}{st.st_size}{st.st_mtime}v7".encode()).hexdigest(); cache = os.path.join(SOURCES, "cache"); os.makedirs(cache, exist_ok=True)
    c = os.path.join(cache, key)
    if os.path.exists(c): return pickle.load(open(c, "rb"))
    L = open(path, encoding="utf-8", errors="replace").read().split("\n"); i = 0; mats = []; n = len(L); here = os.path.dirname(path)
    def q(s): m = re.search(r'"([^"]*)"', s); return m[1] if m else s.split(None, 1)[1].strip() if " " in s.strip() else ""
    def obj():
        nonlocal i
        o = Obj(); rot = np.eye(3); loc = np.zeros(3); tex = None; rep = np.array([1., 1.]); off = np.zeros(2); crease = 61.0; V = None; F = []
        while i < n:
            s = L[i].strip(); i += 1
            if not s: continue
            w = s.split(None, 1)[0]
            if w == "name": o.name = q(s)
            elif w == "rot": rot = np.array([float(x) for x in s.split()[1:10]]).reshape(3, 3).T
            elif w == "loc": loc = np.array([float(x) for x in s.split()[1:4]])
            elif w == "texture": tex = q(s)
            elif w == "texrep": rep = np.array([float(x) for x in s.split()[1:3]])
            elif w == "texoff": off = np.array([float(x) for x in s.split()[1:3]])
            elif w == "crease": crease = float(s.split()[1])
            elif w == "data": ln = int(s.split()[1]); i += 1
            elif w == "numvert":
                k = int(s.split()[1]); V = np.array([L[i + j].split()[:3] for j in range(k)], dtype=float).reshape(-1, 3); i += k
            elif w == "numsurf":
                k = int(s.split()[1])
                for _ in range(k):
                    while not L[i].strip().startswith("SURF"): i += 1
                    fl = int(L[i].split()[1], 16); i += 1; mat = 0
                    while not L[i].strip().startswith("refs"):
                        if L[i].strip().startswith("mat"): mat = int(L[i].split()[1])
                        i += 1
                    r = int(L[i].split()[1]); i += 1
                    rows = [L[i + j].split() for j in range(r)]; i += r
                    F.append((fl, mat, [int(x[0]) for x in rows], [(float(x[1]), float(x[2])) if len(x) > 2 else (0., 0.) for x in rows]))
            elif w == "kids":
                k = int(s.split()[1]); o.kids = []
                for _ in range(k):
                    while i < n and not L[i].strip().startswith("OBJECT"): i += 1
                    if i >= n: break
                    i += 1; o.kids.append(obj())
                break
        if V is not None and len(V): o.mesh = {"V": V, "F": F, "tex": tex, "rep": rep, "off": off, "crease": crease}
        o.rot, o.loc = rot, loc
        return o
    root = None
    while i < n:
        s = L[i].strip(); i += 1
        if s.startswith("MATERIAL"):
            m = re.match(r'MATERIAL\s+("[^"]*"|\S+)\s+(.*)', s); t = m[2].split(); g = lambda k, c: [float(x) for x in t[t.index(k) + 1:t.index(k) + 1 + c]] if k in t else [0.] * c
            mats.append({"rgb": g("rgb", 3), "emis": g("emis", 3), "spec": g("spec", 3), "shi": g("shi", 1)[0], "trans": g("trans", 1)[0]})
        elif s.startswith("OBJECT"): root = obj(); break
    # everything into the file's own frame, as polygons ready for drawing
    def bake(o, R, T):
        R2 = R @ o.rot; T2 = R @ o.loc + T; line = None
        if o.mesh:
            m = o.mesh; V = m["V"] @ R2.T + T2; o.parts, line = polygons(V, m, mats)
            o.line = line
        else: o.parts, o.line = [], None
        o.mesh = None
        for k in o.kids: bake(k, R2, T2)
    if root is None: root = Obj()
    bake(root, np.eye(3), np.zeros(3)); pickle.dump(root, open(c, "wb")); return root

def polygons(V, m, mats):
    """Triangles with smooth normals, split by material: [(material, texture, two-sided, positions, normals, uvs)], and the first line of the object."""
    line = None; tri = []; tuv = []; tm = []; smooth = []
    for fl, mat, r, uv in m["F"]:
        if fl & 0xF in (1, 2):
            if line is None and len(r) >= 2: line = (V[r[0]].copy(), V[r[1]].copy())
            continue
        if len(r) < 3: continue
        if len(r) == 3: T = [(0, 1, 2)]
        else:
            p = V[r]; nn = sum(np.cross(p[j] - p[0], p[j + 1] - p[0]) for j in range(1, len(r) - 1)); ax = int(np.argmax(np.abs(nn)))
            if len(r) == 4:
                a = np.cross(p[1] - p[0], p[2] - p[0]) @ nn; b = np.cross(p[2] - p[0], p[3] - p[0]) @ nn
                T = [(0, 1, 2), (0, 2, 3)] if a > 0 and b > 0 else [(0, 1, 3), (1, 2, 3)]
            else:
                q2 = np.delete(p, ax, 1); ids = earcut.triangulate_float64(q2, np.array([len(r)], dtype=np.uint32)).reshape(-1, 3); T = []
                for t in ids:
                    t = [int(x) for x in t]
                    if np.cross(p[t[1]] - p[t[0]], p[t[2]] - p[t[0]]) @ nn < 0: t = [t[0], t[2], t[1]]
                    T.append(t)
        for t in T: tri.append([r[j] for j in t]); tuv.append([uv[j] for j in t]); tm.append((mat, bool(fl & 0x20))); smooth.append(bool(fl & 0x10))
    if not tri: return [], line
    tri = np.array(tri); tuv = np.array(tuv) * m["rep"] + m["off"]; P3 = V[tri]; fn = np.cross(P3[:, 1] - P3[:, 0], P3[:, 2] - P3[:, 0]); area = np.linalg.norm(fn, axis=1); keep = area > 1e-14
    tri, tuv, P3, fn, area = tri[keep], tuv[keep], P3[keep], fn[keep], area[keep]; tm = [x for x, k in zip(tm, keep) if k]; smooth = np.array(smooth)[keep]
    if not len(tri): return [], line
    un = fn / area[:, None]; N = np.repeat(un[:, None, :], 3, 1)
    if smooth.any():
        # corners at the same point share a normal where the surfaces meet at less than the crease angle
        key = np.round(V / 1e-5).astype(np.int64); _, wid = np.unique(key, axis=0, return_inverse=True); wid = wid.ravel(); cor = wid[tri].ravel(); order = np.argsort(cor, kind="stable"); cs = cor[order]; starts = np.flatnonzero(np.r_[True, cs[1:] != cs[:-1]]); ends = np.r_[starts[1:], len(cs)]
        cosc = math.cos(math.radians(min(m["crease"], 179)))
        e1 = P3[:, [1, 2, 0]] - P3; e2 = P3[:, [2, 0, 1]] - P3; ang = np.arccos(np.clip((e1 * e2).sum(2) / np.maximum(np.linalg.norm(e1, axis=2) * np.linalg.norm(e2, axis=2), 1e-20), -1, 1)).ravel()
        flat = N.reshape(-1, 3).copy()
        for a, b in zip(starts, ends):
            if b - a < 2: continue
            c = order[a:b]; f = c // 3; s = smooth[f]
            if not s.any(): continue
            nf = un[f]; near = (nf @ nf.T >= cosc) & s[None, :]; w = near * ang[c][None, :]; r = w @ nf; l = np.linalg.norm(r, axis=1); good = s & (l > 1e-9); flat[c[good]] = r[good] / l[good, None]
        N = flat.reshape(-1, 3, 3)
    out = []; groups = {}
    for j, x in enumerate(tm): groups.setdefault(x, []).append(j)
    for (mat, two), idx in groups.items(): out.append((mats[mat] if mat < len(mats) else mats[0], m["tex"], two, P3[idx].reshape(-1, 3), N[idx].reshape(-1, 3), tuv[idx].reshape(-1, 2)))
    return out, line

# FlightGear's axes (x aft, y to starboard, z up) from AC3D's (x aft, y up, z to port); AC3D's are also the ones of the GLB file
to_gl = lambda v: np.array([v[0], v[2], -v[1]], dtype=float)
from_gl = lambda v: np.array([v[0], -v[2], v[1]], dtype=float)

def rot4(axis, deg, c=(0, 0, 0)):
    a = np.array(axis, float); l = np.linalg.norm(a)
    if l < 1e-12: return np.eye(4)
    x, y, z = a / l; t = math.radians(deg); s, k = math.sin(t), math.cos(t); C = 1 - k; M = np.eye(4)
    M[:3, :3] = [[k + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, k + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, k + z * z * C]]
    c = np.array(c, float); M[:3, 3] = c - M[:3, :3] @ c; return M
def move4(v): M = np.eye(4); M[:3, 3] = v; return M
def offsets(n):
    if n is None: return None
    M = move4(to_gl([n.num("x-m"), n.num("y-m"), n.num("z-m")])) @ rot4(to_gl((0, 0, 1)), n.num("heading-deg")) @ rot4(to_gl((1, 0, 0)), n.num("roll-deg")) @ rot4(to_gl((0, 1, 0)), n.num("pitch-deg"))
    return M

# ------------------------------------------------------------------ expressions: numbers, or rules the browser works out
def live(e): return isinstance(e, dict)
def interp(t, x):
    if not t: return 0.0
    if x <= t[0][0]: return t[0][1]
    for (a, b), (c, d) in zip(t, t[1:]):
        if x <= c: return d if c == a else b + (d - b) * (x - a) / (c - a)
    return t[-1][1]
def step(v, st, sc):
    if st <= 0: return v
    s = 0
    if sc > 0:
        r = st - math.fmod(abs(v), st)
        if r < sc: s = (sc - r) / sc * st
    return (math.floor(v / st) if v > 0 else math.ceil(v / st)) * st + s

class Model:
    def __init__(s, files, props, livemap, over, skip=()):
        s.f, s.props, s.map, s.over, s.skip, s.unknown, s.used = files, props, livemap, over, [re.compile(x) for x in skip], {}, {}
    def name(s, n):
        """The plain name of a property: no leading slash, no [0], aliases followed."""
        n = re.sub(r"\[0\]", "", n.strip().lstrip("/"))
        for _ in range(6):
            if s.props is None or n in s.map or n in s.over: break
            up, _, last = n.rpartition("/"); u = s.props.at(up) if up else s.props; m = re.match(r"^([^\[]+)(?:\[(\d+)\])?$", last)
            k = next((k for k in u.real().kids if k.name == m[1] and k.i == int(m[2] or 0)), None) if u is not None and m else None
            if k is None or not k.alias: break
            n = re.sub(r"\[0\]", "", k.alias.lstrip("/")) if k.alias.startswith("/") else n
            if not k.alias.startswith("/"): break
        return n
    # value of a FlightGear property: a number, or {"v": name, "f": factor, "o": offset} for one the simulator drives
    def prop(s, name):
        name = s.name(name)
        if name in s.map:
            m = s.map[name]
            if isinstance(m, (int, float)): return float(m)
            if isinstance(m, dict): s.used[name] = "rule"; return m
            m = (m,) if isinstance(m, str) else m; s.used[name] = m[0]; e = {"v": m[0]}
            if len(m) > 1 and m[1] != 1: e["f"] = m[1]
            if len(m) > 2 and m[2]: e["o"] = m[2]
            return e
        if name in s.over: return num(s.over[name])
        v = s.props.get(name) if s.props else None
        if v is None: s.unknown[name] = s.unknown.get(name, 0) + 1; return 0.0
        return num(v)
    def text(s, name):
        name = s.name(name)
        return s.over[name] if name in s.over else s.props.get(name)
    def lin(s, e, f=1.0, o=0.0):
        if not live(e): return e * f + o
        e = dict(e)
        if "tab" in e or "min" in e or "max" in e or "op" in e or "step" in e: return e if f == 1 and o == 0 else {"op": "lin", "a": [e], "f": f, "o": o}
        e["f"] = e.get("f", 1) * f; e["o"] = e.get("o", 0) * f + o
        return e
    def clip(s, e, lo, hi):
        if not live(e): return max(lo if lo is not None else -1e30, min(hi if hi is not None else 1e30, e))
        return e if lo is None and hi is None else {"op": "clip", "a": [e], "lo": lo, "hi": hi}
    def expr(s, n):
        t = n.name; n = n.real(); K = [k for k in n.kids if k.name not in ("entry", "ind")]
        if t == "value": return num(n.v)
        if t == "property": return s.prop(n.v or "")
        if t in ("clipMin", "clipMax"): return num(n.v)
        if t == "clip":
            e = [s.expr(k) for k in K if k.name not in ("clipMin", "clipMax")]; e = e[0] if e else 0.0; return s.clip(e, n.num("clipMin") if n.get("clipMin") else None, n.num("clipMax") if n.get("clipMax") else None)
        a = [s.expr(k) for k in K]
        if t == "table" or t == "interpolate":
            tab = [[k.num("ind"), k.num("dep")] for k in n.all("entry")]; x = a[0] if a else 0.0
            return {"op": "tab", "a": [x], "tab": tab} if live(x) else interp(tab, x)
        if any(live(x) for x in a): return {"op": t, "a": a}
        try:
            return {"sum": lambda: sum(a), "product": lambda: math.prod(a), "difference": lambda: a[0] - sum(a[1:]), "dif": lambda: a[0] - sum(a[1:]), "div": lambda: a[0] / a[1] if a[1] else 0, "mod": lambda: math.fmod(a[0], a[1]) if a[1] else 0, "abs": lambda: abs(a[0]), "min": lambda: min(a), "max": lambda: max(a),
                    "clip": lambda: a[0], "deg2rad": lambda: math.radians(a[0]), "rad2deg": lambda: math.degrees(a[0]), "sin": lambda: math.sin(a[0]), "cos": lambda: math.cos(a[0]), "sqr": lambda: a[0] ** 2, "sqrt": lambda: math.sqrt(max(a[0], 0)), "floor": lambda: math.floor(a[0]), "atan2": lambda: math.atan2(a[0], a[1])}[t]()
        except KeyError:
            if len(K) == 1: return a[0]                                   # a named wrapper from a parameter list
            print("  expression?", t); return 0.0
    def value(s, n, unit):
        e = n.at("expression")
        if e is not None and e.kids: return s.expr(first(e))
        p = n.get("property")
        if not p: v = n.num("starting-position" + unit)
        else: v = s.prop(p)
        t = s.table(n)
        if t: return {"op": "tab", "a": [v], "tab": t} if live(v) else interp(t, v)
        v = s.lin(v if not isinstance(v, str) else 0.0, n.num("factor", 1), n.num("offset" + unit))
        return s.clip(v, n.num("min" + unit) if n.get("min" + unit) is not None else None, n.num("max" + unit) if n.get("max" + unit) is not None else None)
    def table(s, n):
        t = n.at("interpolation")
        if t is None: return None
        if t.get("file"): return None
        return sorted([k.num("ind"), k.num("dep")] for k in t.all("entry"))
    def cond(s, n):
        """True, False, or a rule."""
        out = []
        for k in n.kids:
            r = s.test(k)
            if r is False: return False
            if r is not True: out.append(r)
        return True if not out else out[0] if len(out) == 1 else {"op": "and", "a": out}
    def test(s, k):
        t = k.name; k = k.real()
        if t == "property":
            v = s.prop(k.v or "")
            if isinstance(v, str): return v not in ("", "false", "0")
            return {"op": "ne0", "a": [v]} if live(v) else v != 0
        if t == "not":
            r = s.cond(k); return (not r) if isinstance(r, bool) else {"op": "not", "a": [r]}
        if t == "and": return s.cond(k)
        if t == "or":
            rs = [s.test(x) for x in k.kids]
            if True in rs: return True
            rs = [r for r in rs if r is not False]; return False if not rs else rs[0] if len(rs) == 1 else {"op": "or", "a": rs}
        base = {"equals": "eq", "less-than": "lt", "greater-than": "gt", "less-than-equals": "le", "greater-than-equals": "ge", "not-equals": "ne"}.get(t)
        if base:
            vs = []
            for nm, x in [(x.name, x.real()) for x in k.kids if x.name in ("property", "value", "expression")]:
                if nm == "property":
                    tx = s.text(x.v or ""); e = s.prop(x.v or "")
                    vs.append((e, tx if isinstance(tx, str) else None))
                elif nm == "expression": vs.append((s.expr(first(x)), None))
                else: vs.append((num(x.v, float("nan")), x.v))
            if len(vs) < 2: return False
            (a, ta), (b, tb) = vs[:2]
            if live(a) or live(b): return {"op": base, "a": [a, b]}
            if base in ("eq", "ne") and isinstance(tb, str) and not re.match(r"^\s*[-+\d.]", tb or "") and tb.strip().lower() not in ("true", "false", ""): r = (ta or "").strip() == tb.strip(); return r if base == "eq" else not r
            a, b = (0.0 if isinstance(a, str) else a), (0.0 if isinstance(b, str) or b != b else b)
            return {"eq": a == b, "ne": a != b, "lt": a < b, "gt": a > b, "le": a <= b, "ge": a >= b}[base]
        if t in ("false",): return False
        return True
    # -------------------------------------------------------------- the model with its parts and animations, as FlightGear nests them
    def load(s, path, overlay=None, depth=0):
        root = Obj("ROOT:" + os.path.basename(path)); root.src = path
        if path.endswith(".ac"): root.kids = [mark(dup(read_ac(path, s.f)), path)]; return root
        x = read_xml(path, s.f); here = os.path.dirname(path)
        if overlay is not None: x.copy_from(overlay)
        group = Obj(); group.src = path
        p = x.get("path")
        if p:
            f = s.f.find(p, here)
            if f and f.endswith(".ac"): group.kids.append(mark(dup(read_ac(f, s.f)), path, f))
            elif f and f.endswith(".xml"): group.kids.append(s.load(f, None, depth + 1))
            elif f: print("  format?", f)
        for m in x.all("model"):
            mp = m.get("path")
            if not mp: continue
            if any(r.search(mp) or r.search(m.get("name") or "~") for r in s.skip): continue
            c = m.at("condition"); c = s.cond(c) if c is not None else True
            if c is False: continue
            f = s.f.find(mp, here)
            if not f or depth > 12: continue
            sub = s.load(f, m.at("overlay"), depth + 1); M = offsets(m.at("offsets")); top = Obj(m.get("name") or sub.name); top.src = f
            if M is not None: top.anim = ("fix", M)
            if c is not True: inner = Obj(); inner.src = f; inner.anim = ("vis", c); inner.kids = [sub]; top.kids = [inner]
            else: top.kids = [sub]
            group.kids.append(top)
        for t in x.all("text"):
            top = Obj(t.get("name") or "text"); top.src = path; top.text = t; M = offsets(t.at("offsets")); top.anim = ("fix", M) if M is not None else None; k = Obj(); k.src = path; k.text = t; top.kids = [k]; group.kids.append(top); del top.text
        for a in x.all("animation"): s.animate(group, a, path)
        M = offsets(x.at("offsets"))
        if M is not None: group.anim = ("fix", M)
        root.kids = [group]; return root
    def animate(s, group, a, path):
        t = (a.get("type") or "").strip(); names = [k.v for k in a.all("object-name") if k.v]; done = set()
        if t in ("knob", "slider") and a.at("axis") is None: return
        made = s.build(a, t, group)
        if made is None: return
        hidden, spec = made
        if hidden:
            def drop(o):
                o.kids = [k for k in o.kids if k.name != hidden]
                for k in o.kids: drop(k)
            drop(group)
        # every group with a named child gets an animation of its own, the deepest first
        def install(g, wanted, deep):
            if deep:
                for k in list(g.kids): install(k, wanted, True)
            h = None
            for name in wanted:
                for k in g.kids[::-1]:
                    if id(k) in done or k is h or not (name is None or k.name == name): continue
                    if h is None: h = Obj(a.get("name") or ""); h.anim = spec; h.src = path; done.add(id(h)); hs.append(h)
                    h.kids.append(k); g.kids.remove(k); done.add(id(k))
            if h is not None: g.kids.append(h)
        hs = []; install(group, names or [None], bool(names))
    def axis(s, a, group):
        """(centre, axis, name of the object that marked it), in the model's axes."""
        ax = a.at("axis"); hidden = None; c = None
        if ax is not None and ax.get("object-name"):
            # the line that marks an axis disappears with its first use, and counts from its end to its start
            hidden = ax.get("object-name"); seen = group.__dict__.setdefault("lines", {}); ln = seen.get(hidden)
            if ln is None: ln = find_line(group, hidden)
            if ln is not None: seen[hidden] = ln
            if ln is None: v = np.array([0., 0, 1]); c = np.zeros(3)
            else: v = ln[0] - ln[1]; c = (ln[0] + ln[1]) / 2
        elif ax is not None and (ax.at("x1-m") is not None or ax.at("x2-m") is not None or ax.at("y1-m") is not None or ax.at("z1-m") is not None):
            p1, p2 = [to_gl([ax.num(f"{k}{j}-m") for k in "xyz"]) for j in (1, 2)]; v = p2 - p1; c = (p1 + p2) / 2
        elif ax is not None: v = to_gl([ax.num("x"), ax.num("y"), ax.num("z")])
        else: v = to_gl((0, 0, 1))
        ce = a.at("center")
        if ce is not None and (ce.at("x-m") is not None or ce.at("y-m") is not None or ce.at("z-m") is not None): c = to_gl([ce.num("x-m"), ce.num("y-m"), ce.num("z-m")])
        elif ce is not None and ce.get("object-name"):
            ln = find_line(group, ce.get("object-name")); c = (ln[0] + ln[1]) / 2 if ln else c
        return (np.zeros(3) if c is None else c), v, hidden
    def build(s, a, t, group):
        cn = a.at("condition"); ok = s.cond(cn) if cn is not None else True
        if t == "" and a.get("name"): return None, None
        if t == "select" or (t == "" and cn is not None): return None, ("vis", ok, cn)
        if t == "pick" and a.get("visible") is not None and num(a.get("visible")) == 0: return None, ("vis", False)
        if t in ("rotate", "knob", "spin"):
            c, v, hid = s.axis(a, group)
            if t == "spin":
                e = s.prop(a.get("property") or ""); e = s.lin(e, a.num("factor", 1)); return hid, ("spin", e, c, v) if live(e) else None
            e = s.value(a, "-deg")
            if ok is False: e = a.num("starting-position-deg", 0.0)
            return hid, ("rot", e, c, v)
        if t in ("translate", "slider"):
            c, v, hid = s.axis(a, group); l = np.linalg.norm(v); e = s.value(a, "-m")
            if ok is False: e = 0.0
            return hid, ("mov", e, v / l if l > 0 else v)
        if t == "scale":
            c = a.at("center"); c = to_gl([c.num("x-m"), c.num("y-m"), c.num("z-m")]) if c is not None else np.zeros(3); f = []
            for k in "xyz":
                e = s.prop(a.get("property") or "") if a.get("property") else 0.0; tb = s.table(a)
                if tb: e = {"op": "tab", "a": [e], "tab": tb} if live(e) else interp(tb, e)
                else:
                    e = s.lin(e if not isinstance(e, str) else 0.0, a.num(k + "-factor", a.num("factor", 0)), a.num(k + "-offset", a.num("offset", 1)))
                    e = s.clip(e, a.num(k + "-min") if a.get(k + "-min") else None, a.num(k + "-max") if a.get(k + "-max") else None)
                f.append(e)
            if any(live(x) for x in f): return None, ("size", f, c)
            return None, ("fix", move4(c) @ np.diag([f[0], f[2], f[1], 1.0]) @ move4(-c))
        if t in ("textranslate", "texrotate", "textrapezoid", "texmultiple"):
            parts = [(x.get("subtype"), x) for x in a.all("transform")] if t == "texmultiple" else [(t, a)]; out = []
            for st, x in parts:
                ax = x.at("axis"); axv = np.array([ax.num("x"), ax.num("y")]) if ax is not None else np.zeros(2); l = np.linalg.norm(axv); axv = axv / l if l > 0 else axv
                e = s.prop(x.get("property") or "") if x.get("property") else x.num("starting-position"); e = 0.0 if isinstance(e, str) else e; tb = s.table(x); b, stp, sc = x.num("bias"), x.num("step"), x.num("scroll")
                def stepped(e): return e if stp <= 0 else {"op": "step", "a": [e], "s": stp, "c": sc} if live(e) else step(e, stp, sc)
                if st == "textranslate":
                    if tb: e = {"op": "tab", "a": [e], "tab": tb} if live(e) else interp(tb, e); e = stepped(s.lin(e, 1, b))
                    else: e = s.lin(stepped(s.lin(e, 1, b)), x.num("factor", 1), x.num("offset") * x.num("factor", 1)); e = s.clip(e, x.num("min") if x.get("min") else None, x.num("max") if x.get("max") else None)
                    out.append(("uv", e, axv))
                elif st == "texrotate":
                    ce = x.at("center"); ce = [ce.num("x"), ce.num("y")] if ce is not None else [0, 0]; e = s.value(x, "-deg"); out.append(("uvr", e, np.array(ce), ax.num("z", 1) if ax is not None else 1))
            return None, ("tex", out) if out else None
        if t == "material":
            m = {}; base = (a.get("property-base") or "").strip("/")
            tx = a.get("texture"); tp = a.get("texture-prop")
            if tp:
                v = s.text((base + "/" if base else "") + tp); tx = v or tx
            if tx: m["tex"] = tx
            tr = a.at("transparency")
            if tr is not None:
                al = tr.num("alpha", 1); ap = tr.get("alpha-prop")
                if ap: v = s.prop((base + "/" if base else "") + ap); al = v if not live(v) else 1
                fa = tr.get("factor"); fp = tr.get("factor-prop"); f = num(fa) if fa else 1
                if fp: v = s.prop((base + "/" if base else "") + fp); f = v if not live(v) else 1
                m["alpha"] = min(tr.num("max", 1), max(tr.num("min", 0), al * f))
            for k in ("diffuse",):
                d = a.at(k)
                if d is not None and d.get("red") is not None and not d.get("factor-prop"): m[k] = [d.num("red"), d.num("green"), d.num("blue")]
            em = a.at("emission")
            if em is not None:
                fp = em.get("factor-prop"); f = s.prop((base + "/" if base else "") + fp) if fp else em.num("factor", 1)
                rgb = [em.num(k) if em.get(k) is not None else 0 for k in ("red", "green", "blue")]
                for j, k in enumerate(("red", "green", "blue")):
                    if em.get(k + "-prop"): v = s.prop((base + "/" if base else "") + em.get(k + "-prop")); rgb[j] = v if not live(v) and not isinstance(v, str) else 0
                if live(f): m["emit"] = (f, rgb)
                else: m["emis"] = [f * v for v in rgb]
            return (None, ("mat", m)) if m and ok is True else None
        if t in ("range",):
            lo = a.num("min-m"); return (None, ("vis", False)) if lo > (0 if str(s.prop("sim/current-view/internal")) == "1" else 10) and not a.get("min-property") else None
        if t == "light": return None, ("vis", False)
        return None

def first(e):
    k = e.kids[0]
    return k if k.name != "expression" else first(k.real())
def mark(o, src, ac=None):
    o.src = src; o.ac = ac or src
    for k in o.kids: mark(k, src, ac)
    return o
def dup(o):
    c = Obj(o.name); c.parts, c.line = o.parts, o.line; c.kids = [dup(k) for k in o.kids]; return c
def find_line(g, name):
    for k in g.kids:
        if k.name == name:
            q = [k]
            while q:
                x = q.pop()
                if getattr(x, "line", None) is not None: return x.line
                q += x.kids
        r = find_line(k, name)
        if r is not None: return r

HIDDEN = []
# ------------------------------------------------------------------ flat list of what is drawn
def flatten(root, keep=lambda o: True):
    """Leaves as (live animations, material changes, parts, source): every fixed transform already applied to points, axes and centres."""
    out = []
    def go(o, M, chain, mat, tex, tag):
        a = o.anim
        if getattr(o, "tag", None): tag = o.tag
        if a:
            k = a[0]
            if k == "fix": M = M @ a[1]
            elif k == "vis":
                if a[1] is False: HIDDEN.append((o, a)); return
                if a[1] is not True: chain = chain + (("vis", a[1]),)
            elif k == "rot":
                if live(a[1]): chain = chain + (("rot", a[1], tr(M, a[2]), dr(M, a[3])),)
                else: M = M @ rot4(a[3], a[1], a[2])
            elif k == "spin": chain = chain + (("spin", a[1], tr(M, a[2]), dr(M, a[3])),)
            elif k == "mov":
                if live(a[1]): chain = chain + (("mov", a[1], tuple(np.round(M[:3, :3] @ a[2], 6))),)
                else: M = M @ move4(a[2] * a[1])
            elif k == "size": chain = chain + (("size", a[1], tr(M, a[2])),)
            elif k == "tex": tex = tex + tuple(a[1])
            elif k == "mat": mat = {**mat, **a[1]}
        for p in getattr(o, "parts", []) or []: out.append((chain, mat, tex, M, p, o))
        if getattr(o, "text", None) is not None: out.append((chain, mat, tex, M, None, o))
        for x in o.kids: go(x, M, chain, mat, tex, tag)
    tr = lambda M, p: tuple(np.round(M[:3, :3] @ p + M[:3, 3], 5))
    def dr(M, v): v = M[:3, :3] @ v; l = np.linalg.norm(v); return tuple(np.round(v / l if l > 0 else v, 6))
    go(root, np.eye(4), (), {}, (), None); return out

# ------------------------------------------------------------------ GLB
SRGB = lambda c: [((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in (max(0.0, min(1.0, v)) for v in c)]
class Textures:
    def __init__(s, model, limit, special=None): s.m, s.limit, s.special, s.img, s.seen, s.paint = model, limit, special or {}, {}, {}, {}
    def path(s, name, o, over):
        name = name.replace("\\", "/"); key = (name, os.path.dirname(o.ac if hasattr(o, "ac") else o.src), over)
        if key in s.seen: return s.seen[key]
        c = [os.path.dirname(getattr(o, "ac", o.src)), os.path.dirname(o.src), os.path.join(s.m.f.root, "Models"), *(os.path.join(s.m.f.root, d) for d in s.m.f.extra)]; f = None
        for d in c[::-1] if over else c:
            f = s.m.f.find(name, d)
            if f: break
        if not f:                                                         # the file lies next to the model under its plain name
            for d in c:
                f = s.m.f.find(os.path.basename(name), d)
                if f: break
        s.seen[key] = f; return f
    def image(s, f):
        if f not in s.img:
            try: im = Image.open(f); im.load(); im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P", "PA") else "RGB")
            except Exception as e:
                try: im = sgi_grey(f).convert("RGB")
                except Exception: print("  picture?", f, str(e)[:80]); im = None
            if im is not None and im.mode == "RGBA" and im.getextrema()[3][0] > 250: im = im.convert("RGB")
            if im is not None and f.lower().endswith(".dds"): im = im.transpose(Image.FLIP_TOP_BOTTOM) if s.special.get("flipdds") else im
            if im is not None and os.path.basename(f) in s.paint: im = s.paint[os.path.basename(f)](im)
            s.img[f] = im
        return s.img[f]

def sgi_grey(f):
    """One channel of an SGI picture (run-length coded), for the files that Pillow turns down."""
    b = open(f, "rb").read(); _, rle, bpc, dim, w, h, z = struct.unpack(">hbbHHHH", b[:12]); rows = []
    if not rle: return Image.fromarray(np.frombuffer(b[512:512 + w * h], np.uint8).reshape(h, w)[::-1])
    for y in range(h):
        i = struct.unpack(">I", b[512 + 4 * y:516 + 4 * y])[0]; r = bytearray()
        while True:
            c = b[i]; i += 1; n = c & 127
            if not n: break
            if c & 128: r += b[i:i + n]; i += n
            else: r += b[i:i + 1] * n; i += 1
        rows.append(bytes(r[:w]).ljust(w, b"\0"))
    return Image.fromarray(np.frombuffer(b"".join(rows), np.uint8).reshape(h, w)[::-1])
def alpha_mode(im, uv):
    """opaque, mask or blend, from the part of the picture that these triangles show."""
    if im is None or im.mode != "RGBA": return "OPAQUE"
    a = np.asarray(im.getchannel("A")); T = uv.reshape(-1, 3, 2); r = np.random.default_rng(1); w = r.dirichlet((1, 1, 1), 24); k = np.linspace(0, len(T) - 1, min(len(T), 1500)).astype(int)
    p = np.einsum("wk,tkc->twc", w, T[k]).reshape(-1, 2); x = (np.floor((p[:, 0] % 1) * a.shape[1])).astype(int) % a.shape[1]; y = (np.floor(((1 - p[:, 1]) % 1) * a.shape[0])).astype(int) % a.shape[0]; v = a[y, x]
    if (v > 245).mean() > 0.997: return "OPAQUE"
    mid = ((v > 12) & (v < 243)).mean(); return "MASK" if mid < 0.12 else "BLEND"

def write_glb(out, leaves, tex, name="aircraft", texlimit=1024, quality=84, sizes=None, inner=None, screens=None, dim=()):
    """leaves from flatten(); nodes for live rules carry them in extras. `inner(o)` names a group for the inside of the cabin."""
    J = {"asset": {"version": "2.0", "generator": "flightgear.py"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"name": name, "children": []}], "meshes": [], "materials": [], "textures": [], "images": [], "samplers": [{"wrapS": 10497, "wrapT": 10497, "magFilter": 9729, "minFilter": 9987}], "accessors": [], "bufferViews": [], "buffers": [{}], "extensionsUsed": ["EXT_texture_webp"], "extensionsRequired": ["EXT_texture_webp"]}
    B = bytearray(); nodes = {(): 0}; mats = {}; texid = {}; groups = {}
    def view(b, target=None):
        while len(B) % 4: B.append(0)
        v = {"buffer": 0, "byteOffset": len(B), "byteLength": len(b)}; B.extend(b)
        if target: v["target"] = target
        J["bufferViews"].append(v); return len(J["bufferViews"]) - 1
    def rule(a):
        r = {"t": a[0]}
        if a[0] == "vis": r["c"] = a[1]
        elif a[0] in ("rot", "spin"): r.update(p=a[1], c=a[2], a=a[3])
        elif a[0] == "mov": r.update(p=a[1], a=a[2])
        elif a[0] == "size": r.update(p=a[1], c=a[2])
        elif a[0] == "in": r["g"] = a[1]
        return r
    def node(ch):
        k = json.dumps([rule(a) for a in ch], sort_keys=True)
        if not ch: return 0
        if k in nodes: return nodes[k]
        up = node(ch[:-1]); J["nodes"].append({"name": ch[-1][0] + str(len(J["nodes"])), "extras": {"r": rule(ch[-1])}}); i = len(J["nodes"]) - 1; J["nodes"][up].setdefault("children", []).append(i); nodes[k] = i; return i
    def texture(f, alpha):
        k = (f, alpha)
        if k in texid: return texid[k]
        im = tex.image(f); lim = (sizes or {}).get(os.path.basename(f), texlimit)
        if not alpha and im.mode == "RGBA": im = im.convert("RGB")
        if max(im.size) > lim: q = lim / max(im.size); im = im.resize((max(1, round(im.width * q)), max(1, round(im.height * q))), Image.LANCZOS)
        b = io.BytesIO(); im.save(b, "WEBP", quality=quality, alpha_quality=90, method=4)
        J["images"].append({"bufferView": view(b.getvalue()), "mimeType": "image/webp", "name": os.path.basename(f)}); J["textures"].append({"sampler": 0, "extensions": {"EXT_texture_webp": {"source": len(J["images"]) - 1}}}); texid[k] = len(J["textures"]) - 1; return texid[k]
    for chain, mat, tx, M, part, o in leaves:
        if part is None: continue
        m, tname, two, V, N, UV = part; f = None
        if mat.get("tex") is not None: f = tex.path(mat["tex"], o, True)
        if f is None and tname: f = tex.path(tname, o, False)
        if f is not None and tex.image(f) is None: f = None
        a = (1 - m["trans"]) * mat.get("alpha", 1.0)
        if a < 0.012: continue
        rgb = mat.get("diffuse", m["rgb"]); em = mat.get("emis", m["emis"])
        fixed = []; moving = []
        for u in tx: (moving if live(u[1]) else fixed).append(u)
        U = UV.copy()
        for u in fixed:
            if u[0] == "uv": U = U + u[2] * u[1]
            else: t = math.radians(u[1] * u[3]); c, s2 = math.cos(t), math.sin(t); d = U - u[2]; U = np.stack([d[:, 0] * c - d[:, 1] * s2, d[:, 0] * s2 + d[:, 1] * c], 1) + u[2]
        mode = alpha_mode(tex.image(f), U) if f else "OPAQUE"
        if moving and f and tex.image(f).mode == "RGBA" and mode == "OPAQUE": mode = "MASK"
        if a < 0.995: mode = "BLEND"
        uvr = json.dumps([{"k": u[0], "p": u[1], "a": [float(u[2][0]), -float(u[2][1])] if u[0] == "uv" else [float(u[2][0]), 1 - float(u[2][1]), u[3]]} for u in moving]) if moving else ""
        emit = json.dumps(mat["emit"]) if "emit" in mat else ""
        if f and os.path.basename(f) in dim: em, emit = (0, 0, 0), ""
        W = V @ M[:3, :3].T + M[:3, 3]; sc = next((n for q, n in (screens or {}).items() if re.fullmatch(q, o.name or "") or re.fullmatch(q, f"{o.name}@{os.path.basename(f or '')}")), None)
        if sc:                                                             # a display: the page draws it, on a picture that fills the screen as the pilot sees it
            sc = sc[0 if W[:, 2].mean() > 0 else 1] if isinstance(sc, list) else sc; lo, hi = W.min(0), W.max(0); f, mode, rgb, em, emit, uvr, a = None, "OPAQUE", (0, 0, 0), (0, 0, 0), "", "", 1
            U = np.stack([(hi[2] - W[:, 2]) / (hi[2] - lo[2]), (W[:, 1] - lo[1]) / (hi[1] - lo[1])], 1); up = W[:, 1] > (lo[1] + hi[1]) / 2; box = [float(lo[1]), float(W[~up][:, 0].mean()), float(hi[1]), float(W[up][:, 0].mean()), float(hi[2] - lo[2])]
        mk = (f, mode, tuple(np.round(rgb, 3)), tuple(np.round(em, 3)), round(a, 3), two, round(max(m["spec"]) if m["spec"] else 0, 2), round(m["shi"]), uvr, emit, sc)
        if mk not in mats:
            base = SRGB(rgb) if f is None or max(rgb) - min(rgb) > 0.02 or max(rgb) < 0.55 else [1, 1, 1]      # painted parts carry their colour in the picture
            sh = m["shi"] * min(1, 0.35 + max(m["spec"] or [0])); g = {"name": f"m{len(mats)}", "pbrMetallicRoughness": {"baseColorFactor": [round(x, 4) for x in base] + [round(a, 3)], "metallicFactor": 0, "roughnessFactor": round(max(0.16, min(0.95, 0.95 - 0.62 * (min(sh, 128) / 128) ** 0.5)), 3)}, "alphaMode": mode, "doubleSided": bool(two or mode != "OPAQUE")}
            if mode == "MASK": g["alphaCutoff"] = 0.45
            if mode == "OPAQUE": del g["alphaMode"]
            if f: g["pbrMetallicRoughness"]["baseColorTexture"] = {"index": texture(f, mode != "OPAQUE")}
            if max(em) > 0.02: g["emissiveFactor"] = [round(x, 4) for x in SRGB(em)]
            x = {}
            if uvr: x["uv"] = json.loads(uvr)
            if emit: x["emit"] = json.loads(emit)
            if sc: x["screen"] = sc; x["box"] = box
            if x: g["extras"] = x
            J["materials"].append(g); mats[mk] = len(J["materials"]) - 1
        P4 = V @ M[:3, :3].T + M[:3, 3]; R = M[:3, :3]; d = np.linalg.det(R); N2 = N @ (np.linalg.inv(R) if abs(d) > 1e-12 else np.eye(3)); N2 = N2 / np.maximum(np.linalg.norm(N2, axis=1, keepdims=True), 1e-12)
        if d < 0: P4, N2, U = [x.reshape(-1, 3, x.shape[1])[:, ::-1].reshape(-1, x.shape[1]) for x in (P4, N2, U)]
        g = inner(o) if inner else None
        ch = ((("in", g),) + chain) if g else chain
        groups.setdefault((node(ch), mats[mk]), []).append((P4, N2, U))
    per = {}; tris = 0
    for (nd, mt), L in groups.items():
        V, N, U = [np.concatenate([x[j] for x in L]).astype(np.float32) for j in range(3)]; U = np.stack([U[:, 0], 1 - U[:, 1]], 1).astype(np.float32)
        r = np.hstack([np.round(V, 5), np.round(N, 3), np.round(U, 5)]).astype(np.float32) + 0.0; _, first_i, inv = np.unique(r.view([("", r.dtype)] * 8).ravel(), return_index=True, return_inverse=True); I = inv.ravel().astype(np.uint32); V, N, U = V[first_i], N[first_i], U[first_i]; tris += len(I) // 3; acc = []
        for arr, ty in ((V, "VEC3"), (N, "VEC3"), (U, "VEC2")):
            q = {"bufferView": view(arr.astype(np.float32).tobytes(), 34962), "componentType": 5126, "count": len(arr), "type": ty}
            if ty == "VEC3" and not acc: q["min"], q["max"] = arr.min(0).tolist(), arr.max(0).tolist()
            J["accessors"].append(q); acc.append(len(J["accessors"]) - 1)
        J["accessors"].append({"bufferView": view(I.tobytes(), 34963), "componentType": 5125, "count": len(I), "type": "SCALAR"})
        per.setdefault(nd, []).append({"attributes": {"POSITION": acc[0], "NORMAL": acc[1], "TEXCOORD_0": acc[2]}, "indices": len(J["accessors"]) - 1, "material": mt})
    for nd, prims in per.items():                                          # shapes hang on a plain node of their own: packing moves and scales it
        J["meshes"].append({"primitives": prims}); J["nodes"].append({"mesh": len(J["meshes"]) - 1}); J["nodes"][nd].setdefault("children", []).append(len(J["nodes"]) - 1)
    for k in ("textures", "images", "materials", "meshes"):
        if not J[k]: del J[k]
    while len(B) % 4: B.append(0)
    J["buffers"][0]["byteLength"] = len(B); js = json.dumps(J, separators=(",", ":"), default=float).encode(); js += b" " * (-len(js) % 4)
    with open(out, "wb") as fh: fh.write(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(B)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(B), 0x004E4942) + bytes(B))
    print(f"  {os.path.basename(out)}: {tris} triangles, {len(groups)} draws, {len(J['nodes'])} nodes, {len(texid)} pictures, {os.path.getsize(out) / 1e6:.1f} MB")

def words(n):
    """The properties that a condition asks about."""
    out = []
    for k in (n.kids if n is not None else []):
        k2 = k.real()
        if k.name == "property" and k2.v: out.append(k2.v.strip().lstrip("/"))
        out += words(k2)
    return out
def names(o, d=0):
    out = [o.name] if o.name and not o.name.startswith("ROOT") else []
    for k in o.kids: out += names(k, d + 1)
    return out
