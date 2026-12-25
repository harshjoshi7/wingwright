#!/usr/bin/env python3
"""Packs the airfoil network and the airfoil library for the browser, plus reference values for the tests.

    python -m pip install neuralfoil aerosandbox
    python tools/build_airfoils.py

Writes js/airfoil-net.bin   NeuralFoil "large" (MIT, Peter Sharpe), weights as 16-bit floats
       js/airfoils.js       known airfoils as Kulfan (CST) weights, fitted to the UIUC coordinates in AeroSandbox
       tests/airfoil_ref.json   what the Python package gives, for tests/airfoil.js
"""
import json, os, struct
import numpy as np, neuralfoil as nf, aerosandbox as asb
from neuralfoil.main import _load_model

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIBRARY = [  # file in the UIUC database, name shown, what it is known from
    ("naca0012", "NACA 0012", "Symmetric. Tails, aerobatic aircraft."),
    ("naca2412", "NACA 2412", "Cessna 172 and 152."),
    ("naca4412", "NACA 4412", "High lift at low speed. Bush and homebuilt aircraft."),
    ("naca23012", "NACA 23012", "Low pitching moment, abrupt stall. Outer wing of the Beechcraft Bonanza."),
    ("naca652415", "NACA 65(2)-415", "Laminar bucket. Piper PA-28 Cherokee."),
    ("n63215", "NACA 63-215", "Laminar bucket for faster aircraft."),
    ("clarky", "Clark Y", "Flat bottom, easy to build. Many 1920s and 1930s aircraft."),
    ("usa35b", "USA 35B", "Piper J-3 Cub."),
    ("goe398", "Göttingen 398", "Thick and strongly cambered, 1920s."),
    ("ls417", "GA(W)-1", "NASA low-speed section, 17 % thick. Piper Tomahawk."),
    ("ls413", "GA(W)-2", "NASA low-speed section, 13 % thick."),
    ("nlf416", "NLF(1)-0416", "NASA natural laminar flow section."),
    ("fx63137", "Wortmann FX 63-137", "Very high lift at low Reynolds number."),
    ("fx67k150", "Wortmann FX 67-K-150", "Flapped sailplane section."),
]


def pack():
    m = _load_model("large")
    head = {"layers": [list(w.shape) for w, _ in m.layers], "floor": m.theta_denominator_floor,
            "offset": float(m.distribution["confidence_distance_offset"])}
    f32 = [m.distribution["confidence_mean_inputs_scaled"], m.distribution["confidence_input_whitener_scaled"]] + [b for _, b in m.layers]
    head["n32"] = int(sum(a.size for a in f32))
    h = json.dumps(head, separators=(",", ":")).encode()
    h += b" " * (-len(h) % 4)
    with open(os.path.join(ROOT, "js", "airfoil-net.bin"), "wb") as f:
        f.write(struct.pack("<I", len(h)) + h)
        for a in f32:
            f.write(a.astype("<f4").tobytes())
        for w, _ in m.layers:
            f.write(w.astype("<f2").tobytes())


def fit(name):
    a = asb.Airfoil(name).normalize()
    k = a.to_kulfan_airfoil(n_weights_per_side=8, normalize_coordinates=False)
    back = k.to_airfoil(n_coordinates_per_side=200)
    x = np.linspace(0.01, 0.99, 99)
    err = np.max(np.abs(a.local_thickness(x) - back.local_thickness(x))) + np.max(np.abs(a.local_camber(x) - back.local_camber(x)))
    print(f"{name:12s} fit error {err * 100:.3f} % of chord, t/c {a.max_thickness() * 100:.1f} %")
    p = k.kulfan_parameters
    return [round(float(v), 5) for v in [*p["upper_weights"], *p["lower_weights"], p["leading_edge_weight"], p["TE_thickness"]]]


def main():
    pack()
    lib = [{"id": i, "name": n, "note": t, "k": fit(i)} for i, n, t in LIBRARY]
    body = ",\n".join("  " + json.dumps(a, ensure_ascii=False) for a in lib)
    with open(os.path.join(ROOT, "js", "airfoils.js"), "w", encoding="utf-8") as f:
        f.write("/*\n * Known airfoils as Kulfan (CST) weights: 8 upper, 8 lower, leading edge, trailing-edge thickness.\n"
                " * Fitted by tools/build_airfoils.py to coordinates from the UIUC Airfoil Coordinates Database.\n */\n"
                "(function (root) {\n  'use strict';\n  const LIB = [\n" + body.replace("\n  ", "\n    ").replace("  {", "    {", 1) +
                "\n  ];\n  if (typeof module !== 'undefined' && module.exports) module.exports = LIB;\n  else root.WWAirfoils = LIB;\n})(typeof self !== 'undefined' ? self : this);\n")
    ref, alpha = [], [-12, -6, -2, 0, 3, 7, 11, 14, 17, 22]
    for code in ["naca2412", "naca0012", "naca4415", "naca6409"]:
        p = asb.Airfoil(code).to_kulfan_airfoil(n_weights_per_side=8, normalize_coordinates=False).kulfan_parameters
        ref.append((code, [*p["upper_weights"], *p["lower_weights"], p["leading_edge_weight"], p["TE_thickness"]]))
    ref += [(a["id"], a["k"]) for a in lib if a["id"] in ("naca23012", "ls417", "nlf0416")]
    out = []
    for name, k in ref:
        for Re, mach, ncrit in [(4e5, 0.0, 9), (3e6, 0.0, 9), (3e6, 0.3, 9), (6e6, 0.15, 5)]:
            r = nf.get_aero_from_kulfan_parameters(dict(upper_weights=np.array(k[:8]), lower_weights=np.array(k[8:16]), leading_edge_weight=k[16], TE_thickness=k[17]),
                                                   np.array(alpha, float), Re, mach=mach, n_crit=ncrit, include_boundary_layer=True)
            b = r["boundary_layer"]["upper"]
            out.append({"name": name, "k": [float(v) for v in k], "Re": Re, "mach": mach, "ncrit": ncrit, "alpha": alpha,
                        "cl": r["CL"].round(6).tolist(), "cd": r["CD"].round(7).tolist(), "cm": r["CM"].round(6).tolist(),
                        "xtr": r["transition"]["upper"].round(5).tolist(), "conf": r["analysis_confidence"].round(5).tolist(),
                        "ue5": b["ue_over_vinf"][:, 5].round(5).tolist(), "theta25": b["theta"][:, 25].round(8).tolist(), "H25": b["H"][:, 25].round(5).tolist()})
    with open(os.path.join(ROOT, "tests", "airfoil_ref.json"), "w") as f:
        json.dump(out, f, separators=(",", ":"))


if __name__ == "__main__":
    main()
