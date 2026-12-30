/*
 * Wingwright 3D view: the stage, camera and labels round the aircraft that craft3d.js builds from the current inputs.
 * Axes: x = spanwise (starboard +), y = up, z = aft distance from the nose (m).
 */
import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { COL, D2R, layout, buildAircraft, LIFT_RAMP } from './craft3d.js?v=20261230c';
import { paintJob } from './livery.js?v=20261230c';

export { LIFT_RAMP };

/** Dashed outline of the baseline aircraft (planform, tail, fin, fuselage plan and side). */
function buildGhost(a, res) {
  const geom = res.model.geom, Lo = layout(a, geom, res.model.wb.to.x);
  const mat = new THREE.LineDashedMaterial({ color: COL.base, dashSize: 0.18, gapSize: 0.1, transparent: true, opacity: 0.9, depthTest: false });
  const grp = new THREE.Group();
  const line = (pts, closed) => {
    const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(...p)));
    const l = closed ? new THREE.LineLoop(g, mat) : new THREE.Line(g, mat);
    l.computeLineDistances(); l.renderOrder = 5; grp.add(l);
  };
  const b2 = a.span / 2, dihed = (a.dihedralDeg != null ? a.dihedralDeg : (a.wingMount === 'low' ? 5 : 1.7)) * D2R;
  const wy = (s) => Lo.wingY + Math.abs(s) * Math.tan(dihed);
  line([[-b2, wy(b2), a.xWing - 0.25 * geom.ct], [0, wy(0), a.xWing - 0.25 * geom.cr], [b2, wy(b2), a.xWing - 0.25 * geom.ct],
    [b2, wy(b2), a.xWing + 0.75 * geom.ct], [0, wy(0), a.xWing + 0.75 * geom.cr], [-b2, wy(b2), a.xWing + 0.75 * geom.ct]], true);
  const h2 = a.hSpan / 2, cr = Lo.crh, ct = 0.6 * cr, zt = Lo.zTail;
  line([[-h2, Lo.tailY, zt - 0.25 * ct], [0, Lo.tailY, zt - 0.25 * cr], [h2, Lo.tailY, zt - 0.25 * ct],
    [h2, Lo.tailY, zt + 0.75 * ct], [0, Lo.tailY, zt + 0.75 * cr], [-h2, Lo.tailY, zt + 0.75 * ct]], true);
  const sw = Math.tan(35 * D2R);
  line([[0, Lo.finBase, Lo.finTE - Lo.cv], [0, Lo.finBase + a.vHeight, Lo.finTE - Lo.cv + a.vHeight * sw],
    [0, Lo.finBase + a.vHeight, Lo.finTE - Lo.cv + a.vHeight * sw + 0.55 * Lo.cv], [0, Lo.finBase, Lo.finTE]], true);
  const plan = [], side = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, z = t * Lo.shape.L;
    plan.push([Lo.shape.hw(t), Lo.shape.yc(t), z]);
    side.push([0, Lo.shape.top(t), z]);
  }
  for (let i = 40; i >= 0; i--) {
    const t = i / 40, z = t * Lo.shape.L;
    plan.push([-Lo.shape.hw(t), Lo.shape.yc(t), z]);
    side.push([0, Lo.shape.bottom(t), z]);
  }
  line(side, true);
  return grp;
}

function checkerSphere(r) {
  const g = new THREE.Group();
  const mats = [new THREE.MeshBasicMaterial({ color: 0x111111, depthTest: false }), new THREE.MeshBasicMaterial({ color: COL.cg, depthTest: false })];
  for (let q = 0; q < 4; q++) {
    for (let h = 0; h < 2; h++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 8, q * Math.PI / 2, Math.PI / 2, h * Math.PI / 2, Math.PI / 2), mats[(q + h) % 2]);
      m.renderOrder = 10; g.add(m);
    }
  }
  return g;
}

// ---------------------------------------------------------------- scene
export function createScene(container, labelLayer) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 500);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.minDistance = 4; controls.maxDistance = 80;

  scene.add(new THREE.HemisphereLight(0xdfe8f0, 0x2b2620, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 2.0);
  sun.position.set(-8, 14, -6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 50 });
  scene.add(sun); scene.add(sun.target);
  const rim = new THREE.DirectionalLight(0x9fd3d3, 0.6);
  rim.position.set(10, 4, 12); scene.add(rim);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.38 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const grid = new THREE.GridHelper(80, 80, 0x3a414b, 0x252a31);
  scene.add(grid);

  // hooks for the hangar (hangar.js): stage = false hides the bench floor, flight moves the aircraft through a world
  const frameHooks = [], afterHooks = [];
  let stage = true, flight = null, propRate = 0.35, paused = false;
  let craft = null, ghost = null, markers = null, current = null, rig = null, pose = null, cgPt = new THREE.Vector3();
  const opts = { liftMode: 'cruise', ghost: true, markers: true };
  const labels = {};
  function label(key, cls) {
    if (!labels[key]) {
      const d = document.createElement('div');
      d.className = 'tag ' + cls; labelLayer.appendChild(d);
      labels[key] = { el: d, pos: new THREE.Vector3() };
    }
    return labels[key];
  }

  function dispose(obj) {
    if (!obj) return;
    scene.remove(obj);
    obj.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
  }

  let fitted = false, lastKey = '';
  function update(a, res, b, rb, presetKey) {
    current = { a, res, b, rb };
    dispose(rig); dispose(ghost); dispose(markers);
    craft = buildAircraft(a, res, opts);
    // the aircraft hangs in a rig centred on the take-off CG, so mode animation rotates about the CG
    rig = new THREE.Group(); rig.rotation.order = 'YXZ';
    cgPt.set(0, craft.Lo.cgY, res.model.wb.to.x);
    rig.position.copy(cgPt); craft.grp.position.copy(cgPt).negate(); rig.add(craft.grp);
    scene.add(rig);
    const gy = craft.Lo.groundY;
    ground.position.y = gy; grid.position.y = gy + 0.002;
    ghost = buildGhost(b, rb); ghost.visible = opts.ghost; scene.add(ghost);

    markers = new THREE.Group();
    const cgY = craft.Lo.cgY;
    const cg = checkerSphere(0.13); cg.position.set(0, cgY, res.model.wb.to.x); markers.add(cg);
    const np = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.26, 20), new THREE.MeshBasicMaterial({ color: COL.np, depthTest: false }));
    np.rotation.x = Math.PI; np.position.set(0, cgY + 0.05, res.model.stab.xNp); np.renderOrder = 10; markers.add(np);
    const dropMat = new THREE.LineDashedMaterial({ color: 0x9aa3ad, dashSize: 0.08, gapSize: 0.06, depthTest: false, transparent: true, opacity: 0.8 });
    [res.model.wb.to.x, res.model.stab.xNp].forEach((z) => {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, cgY, z), new THREE.Vector3(0, gy, z)]), dropMat);
      l.computeLineDistances(); l.renderOrder = 9; markers.add(l);
    });
    markers.visible = opts.markers;
    scene.add(markers);

    label('cg', 'tag-cg').pos.set(0, gy, res.model.wb.to.x);
    label('cg', 'tag-cg').el.textContent = `CG ${res.model.wb.to.x.toFixed(2)} m`;
    label('np', 'tag-np').pos.set(0, gy, res.model.stab.xNp);
    label('np', 'tag-np').el.textContent = `NP ${res.model.stab.xNp.toFixed(2)} m`;
    label('span', 'tag-dim').pos.set(a.span / 2, craft.Lo.wingY + 0.25, a.xWing);
    label('span', 'tag-dim').el.textContent = `b ${a.span.toFixed(2)} m`;

    applyPose();
    const key = presetKey;
    if (stage && (!fitted || key !== lastKey)) { fit(); fitted = true; lastKey = key; }
  }

  const VIEWS = {
    iso: new THREE.Vector3(-1.0, 0.62, -1.05),
    top: new THREE.Vector3(0, 1, 0.0001),
    side: new THREE.Vector3(-1, 0.06, 0),
    front: new THREE.Vector3(0, 0.12, -1),
  };
  let anim = null;
  function frameFor(dir) {
    const a = current.a;
    const size = Math.max(a.span, a.fusLength, a.xWing + a.hArm + 1);
    const target = new THREE.Vector3(0, 0.1, (a.xWing + a.hArm) * 0.5);
    const dist = size * 1.5 * Math.max(1, 0.95 / camera.aspect);
    return { target, pos: target.clone().add(dir.clone().normalize().multiplyScalar(dist)) };
  }
  function fit() { const f = frameFor(VIEWS.iso); camera.position.copy(f.pos); controls.target.copy(f.target); controls.update(); }
  function setView(name) {
    if (!current) return;
    const f = frameFor(VIEWS[name] || VIEWS.iso);
    anim = { t0: performance.now(), p0: camera.position.clone(), q0: controls.target.clone(), p1: f.pos, q1: f.target };
  }
  function setOption(k, v) {
    opts[k] = v;
    if (k === 'ghost' && ghost) ghost.visible = v;
    if (k === 'markers') applyPose();
    if (k === 'liftMode' && current) update(current.a, current.res, current.b, current.rb, lastKey);
  }

  /*
   * Mode animation pose: angles in rad (theta nose-up, phi right-wing-down, psi nose-right) and
   * displacements in m (fwd, right, up), already scaled by the caller. Scene axes: nose toward -z,
   * right wing toward +x, up +y. null returns the aircraft to its trim attitude on the ground.
   */
  function setPose(p) { pose = p; applyPose(); }
  /** The whole motion a pose belongs to, for a world that flows past and a camera that keeps all of it in the picture (hangar.js). */
  function setMotion() {}
  function applyPose() {
    if (!rig || !craft) return;
    ground.visible = stage; grid.visible = stage;
    if (!craft.fixed) { const down = !pose && !(flight && (flight.up > 3 || flight.clean)); craft.legs.forEach((l) => l.forEach((m) => { m.visible = down; })); }     // gear that folds away
    if (!stage) {
      const f = flight || pose || {};
      rig.rotation.set(f.theta || 0, -(f.psi || 0), -(f.phi || 0));
      rig.position.set(cgPt.x + (f.right || 0), cgPt.y + (f.up || 0), cgPt.z - (f.fwd || 0));
      if (markers) markers.visible = opts.markers && !flight && !pose;
      if (ghost) ghost.visible = opts.ghost && !flight && !pose;
      labelsOn(!pose);
      return;
    }
    if (ghost) ghost.visible = opts.ghost;
    const p = pose, gy = craft.Lo.groundY, lift = p ? 0.32 * current.a.span : 0;
    rig.rotation.set(p ? p.theta : 0, p ? -p.psi : 0, p ? -p.phi : 0);
    rig.position.set(cgPt.x + (p ? p.right : 0), cgPt.y + (p ? p.up : 0), cgPt.z - (p ? p.fwd : 0));
    ground.position.y = gy - lift; grid.position.y = gy - lift + 0.002;
    if (markers) markers.visible = opts.markers && !p;
    labelsOn(!p);
  }
  function labelsOn(on) { ['cg', 'np'].forEach((n) => labels[n] && (labels[n].el.style.display = opts.markers && on ? '' : 'none')); if (labels.span) labels.span.el.style.display = on ? '' : 'none'; }

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const v = new THREE.Vector3();
  function tick(now) {
    if (anim) {
      const t = Math.min(1, (now - anim.t0) / 600), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      camera.position.lerpVectors(anim.p0, anim.p1, e);
      controls.target.lerpVectors(anim.q0, anim.q1, e);
      if (t >= 1) anim = null;
    }
    if (controls.enabled) controls.update();
    if (craft && !reduce) craft.prop.rotation.z += propRate;
    if (craft) craft.prop.children[craft.prop.children.length - 1].visible = propRate > 0;   // the disc only when it turns
    frameHooks.forEach((f) => f(now));
    if (!paused) renderer.render(scene, camera);
    const w = container.clientWidth, h = container.clientHeight;
    const bar = document.querySelector('.vtools')?.getBoundingClientRect(), box = bar?.width ? container.getBoundingClientRect() : null;
    for (const k in labels) {
      const L = labels[k];
      v.copy(L.pos).project(camera);
      const vis = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      // not half behind the switches over the picture
      const at = box && [box.left + (v.x + 1) / 2 * w, box.top + (1 - v.y) / 2 * h], under = at && at[1] - 30 < bar.bottom && at[1] > bar.top && at[0] + 80 > bar.left && at[0] - 92 < bar.right;
      L.el.style.visibility = vis && !under ? 'visible' : 'hidden';
      L.el.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(1)}px, ${((1 - v.y) / 2 * h).toFixed(1)}px)`;
    }
    afterHooks.forEach((f) => f());
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  return {
    update, setView, setOption, setPose, setMotion, renderer, scene, camera, controls, sun, fit,
    onFrame(f) { frameHooks.push(f); },
    /** After the picture of a frame is drawn. */
    onDrawn(f) { afterHooks.push(f); },
    /** Bench floor on (true) or off, when another world is drawn around the aircraft. */
    setStage(on) { stage = on; if (on) flight = null; applyPose(); if (on && current) fit(); },
    /** Place the aircraft in a world: metres fwd, up, right; radians theta, phi, psi. null = parked. */
    setFlight(f) { flight = f; applyPose(); },
    setPropRate(r) { propRate = r; },
    /** Stop drawing while something covers the whole view. */
    setPaused(on) { paused = on; },
    /** The paint job, for the simulator. */
    get paint() { return paintJob(opts.paint); },
    get craft() { return craft; }, get rig() { return rig; }, get cg() { return cgPt; },
  };
}
