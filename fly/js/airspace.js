import * as THREE from "three";
import { AIR } from "./sky.js";
import { curvatureDrop } from "./geo.js";
import { trafficAt } from "./systems.js";

// Runway distance remaining in thousands of feet, facing each approach.
function markers(strip) {
  const group = new THREE.Group(), board = new THREE.PlaneGeometry(1.6, 1.6);
  for (let n = 1; n*304.8 < strip.L-25; n++) {
    const face = document.createElement("canvas"); face.width = face.height = 96;
    const ctx = face.getContext("2d");
    ctx.fillStyle = "#14171b"; ctx.fillRect(0,0,96,96);
    ctx.fillStyle = "#f5f3dd"; ctx.textAlign = "center"; ctx.font = "bold 78px sans-serif";
    ctx.fillText(String(n),48,76,90);
    const map = new THREE.CanvasTexture(face); map.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({map});
    for (const dir of [-1,1]) {
      const s = dir === 1 ? strip.L-n*304.8 : n*304.8, p = strip.point(s, -dir*(strip.W*.5+7));
      const sign = new THREE.Mesh(board,mat);
      sign.position.set(p.E,strip.elev(s)-curvatureDrop(p.N,p.E)+.94,-p.N);
      sign.rotation.y = -strip.hdg + (dir === 1 ? 0 : Math.PI);
      group.add(sign);
    }
  }
  return group;
}

function commuter() {
  const g = new THREE.Group(), hull = new THREE.MeshStandardMaterial({color:0xe5e7df});
  const stripe = new THREE.MeshStandardMaterial({color:0x234c68});
  const shape = (mat,x,y,z,w,h,l,ang=0) => {
    const part = new THREE.Mesh(new THREE.SphereGeometry(1,16,10), mat);
    part.scale.set(w,h,l); part.position.set(x,y,z); part.rotation.y = ang; g.add(part);
  };
  shape(hull,0,0,0,1.22,1.32,10); shape(stripe,0,.64,-7.1,.84,.56,1.82);
  shape(stripe,0,1.62,7.4,.16,2.45,1.65);
  for (const d of [-1,1]) {
    shape(hull,d*5.1,-.38,.4,6,.2,1.65,-d*.19);
    shape(hull,d*2,1,7.5,2.7,.13,1,-d*.2);
    shape(stripe,d*3.65,-1,-.62,.59,.64,1.81);
    shape(new THREE.MeshBasicMaterial({color:d === 1 ? 0x29ff80 : 0xff3015}),d*10.8,-.38,1.45,.19,.16,.18);
  }
  return g;
}

export function airspace({scene, camera, S, plane, AC, displayGround}) {
  const traffic = commuter(); scene.add(traffic); traffic.visible = false;
  let current, signs;
  const pt = new THREE.Vector3(), target = new THREE.Vector3(), beam = AIR.uBeam.value;
  function update(light) {
    const s = S.systems;
    if (current !== S.strip) {
      if (signs) {
        scene.remove(signs);
        const mats = new Set(signs.children.map(o => o.material));
        signs.children[0]?.geometry.dispose();
        mats.forEach(m => { m.map.dispose(); m.dispose(); });
      }
      current = S.strip; signs = markers(current); scene.add(signs);
    }
    traffic.visible = s.traffic;
    if (traffic.visible) {
      const lead = trafficAt(current,S.t);
      traffic.position.set(lead.E,lead.h-curvatureDrop(lead.N,lead.E),-lead.N);
      traffic.rotation.set(0,-lead.hdg,-.13-.23*Math.sin(lead.angle)**2,"YXZ");
    }
    if (light && !S.crashed && !(s.enabled && s.electric) && -S.x[2]-current.hA < 55) {
      pt.set(1,0,0).applyQuaternion(plane.quaternion);
      beam.set(plane.position.x,plane.position.z,pt.x,pt.z);
    } else beam.set(0,0,0,0);
  }
  function shot(mode) {
    if (!mode) return false;
    const span = AC.b, p = plane.position, q = plane.quaternion;
    const a = S.t*.113;
    target.copy(p);
    if (mode === "arc") pt.set(1.47*Math.cos(a),-.1+.33*Math.sin(a*.67)+.43,1.47*Math.sin(a)).multiplyScalar(span).add(p);
    else {
      if (mode === "nose") pt.set(1.16,.29,-.21);
      else {
        pt.set(-.17,-.62,-.12);
        target.add(new THREE.Vector3(.21,-.08,0).multiplyScalar(span).applyQuaternion(q));
      }
      pt.multiplyScalar(span).applyQuaternion(q).add(p);
    }
    pt.y = Math.max(pt.y,displayGround(-pt.z,pt.x)-curvatureDrop(-pt.z,pt.x)+1.1);
    camera.position.copy(pt); camera.lookAt(target); return true;
  }
  return { update, shot };
}
