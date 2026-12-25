/* Checks the panel flow behind the smoke lines (js/flow2d.js). Run: node tests/flow2d.js */
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
const AF = require(path.join(root, 'js/airfoil.js')), F = require(path.join(root, 'js/flow2d.js'));
const bin = fs.readFileSync(path.join(root, 'js/airfoil-net.bin')), net = AF.unpack(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));
let bad = 0; const check = (name, ok, info) => { if (!ok) bad++; console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };

// inviscid lift of NACA 0012 and 2412 from thin-airfoil theory times 1 + 0.77 t (thickness correction)
const f12 = F.create(AF, AF.naca('0012'), { grid: false, n: 80 }), cl = f12.solve({ alpha: 5 }).cl, theory = 2 * Math.PI * (1 + 0.77 * 0.12) * Math.sin(5 * Math.PI / 180);
check('NACA 0012 at 5 deg: lift of ideal flow', Math.abs(cl / theory - 1) < 0.02, `${cl.toFixed(3)}, theory ${theory.toFixed(3)}`);
check('no lift at 0 deg', Math.abs(f12.solve({ alpha: 0 }).cl) < 1e-6);
{ // lift from the pressures against lift from the circulation
  const r = f12.solve({ alpha: 5 }), a = 5 * Math.PI / 180; let fx = 0, fy = 0; f12.panels.forEach((p, i) => { fx -= r.cp[i] * p.nx * p.L; fy -= r.cp[i] * p.ny * p.L; });
  const L = fy * Math.cos(a) - fx * Math.sin(a), D = fx * Math.cos(a) + fy * Math.sin(a); check('pressures give the same lift, and no drag', Math.abs(L / r.cl - 1) < 0.02 && Math.abs(D) < 0.01, `lift ${L.toFixed(3)}, drag ${D.toFixed(4)}`);
}
const k = AF.naca('2412'); let t = performance.now(); const f = F.create(AF, k); const built = performance.now() - t;
for (const alpha of [4, 12, 19]) {
  const e = AF.evaluate(net, k, alpha, 3e6, { bl: true }); t = performance.now(); const own = f.solve({ alpha, bl: e }).cl, r = f.solve({ alpha, bl: e, cl: e.cl }), ms = performance.now() - t;
  check(`NACA 2412 at ${alpha} deg: lift set to the analysis`, Math.abs(r.cl - e.cl) < 1e-9, `${r.cl.toFixed(2)}; panels with boundary layer alone ${own.toFixed(2)}; ${(ms / 2).toFixed(1)} ms`);
  let inside = 0, count = 0, order = true, last = -9; t = performance.now();
  for (let i = -14; i <= 14; i++) { const y0 = i * 0.05 - 0.1, s = f.trace(alpha, -1, y0, 2.2), a = alpha * Math.PI / 180; s.x.forEach((x, j) => { const q = x - 0.25, bx = 0.25 + q * Math.cos(a) - s.y[j] * Math.sin(a), by = q * Math.sin(a) + s.y[j] * Math.cos(a); count++; if (bx > 0.01 && bx < 0.99 && by < AF.surface(k, bx, 1) - 1e-6 && by > AF.surface(k, bx, -1) + 1e-6) inside++; }); const end = s.y[s.y.length - 1]; if (end < last - 0.004) order = false; last = end; if (s.x[s.x.length - 1] < 2.2) order = false; }
  check('  smoke lines go round the airfoil and do not cross', inside === 0 && order, `${count} points, ${(performance.now() - t).toFixed(1)} ms`);
}
{ // air over the top arrives first
  const e = AF.evaluate(net, k, 6, 3e6, { bl: true }); f.solve({ alpha: 6, bl: e, cl: e.cl }); const time = (y) => { const s = f.trace(6, -1, y, 1.3); return s.t[s.t.length - 1]; };
  check('air above the wing is ahead of air below it', time(0.1) < time(-0.35) - 0.05, `${time(0.1).toFixed(2)} against ${time(-0.35).toFixed(2)}`);
}
console.log(`grid ${f.size.join(' x ')}, prepared in ${built.toFixed(0)} ms`);
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
