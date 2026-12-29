import { AC, aero, stallAngle } from "./physics.js";
import { KT, clamp } from "./systems.js";

const rad = Math.PI/180, storeKey = "wingwright.tunnel.1";
export function sampleTunnel(alpha, speed, altitude, flap) {
  const a = alpha*rad, V = speed*KT;
  const x = [0,0,-altitude,V*Math.cos(a),0,V*Math.sin(a),0,0,0,1,0,0,0];
  const run = aero(x,{da:0,dr:0,de:0,thrust:0,flap},0,{induced:1});
  const {qbar,CL,CD} = run.diag, lift = qbar*AC.S*CL, drag = qbar*AC.S*CD;
  return { alpha, speed, altitude, flap, CL, CD, lift, drag, ld:CL/CD, n:lift/AC.W, moment:run.M[1] };
}
export function polar(speed, altitude, flap) {
  const lim = (stallAngle(flap) ?? 12*rad)/rad, data = [];
  let best;
  for (let a=-6;a<=lim;a+=.25) {
    const item = sampleTunnel(a,speed,altitude,flap);
    data.push(item);
    if (!best || item.ld > best.ld) best = item;
  }
  return { data, best, lim };
}
const number = (x,n=1) => Number.isFinite(x) ? x.toFixed(n) : "–";
const grid = (g,w,h,d) => {
  g.fillStyle="#152012";g.fillRect(0,0,w,h);
  g.strokeStyle="#2a3b26";g.lineWidth=1;g.beginPath();
  for (let x=0;x<w;x+=d) { g.moveTo(x,0);g.lineTo(x,h); }
  for (let y=0;y<h;y+=d) { g.moveTo(0,y);g.lineTo(w,y); }
  g.stroke();
};
function drawPolar(canvas, curve, test) {
  const g=canvas.getContext("2d"), w=canvas.width,h=canvas.height;
  grid(g,w,h,40);
  const points = [...curve.data,test], hi = Math.max(...points.map(p=>p.CL),.1), lo=Math.min(...points.map(p=>p.CL),0);
  const right = Math.max(...points.map(p=>p.CD),.01), x=p=>22+p.CD/right*(w-47),y=p=>h-20-(p.CL-lo)/(hi-lo)*(h-60);
  g.strokeStyle="#6acacc"; g.lineWidth=3; g.beginPath();curve.data.forEach(p=>g.lineTo(x(p),y(p)));g.stroke();
  g.fillStyle="#a4bbc4";g.font="18px monospace";g.fillText("CL ↑ "+number(hi,2),12,23);g.fillText("CD → "+number(right,3),w-136,h-12);
  for(const p of [curve.best,test]) {g.beginPath();g.fillStyle=p===test?"#c5cd4d":"#fff";g.arc(x(p),y(p),6,0,Math.PI*2);g.fill();}
}
function drawFlow(canvas, fl, lines, cp, alpha, time) {
  const g = canvas.getContext("2d"), w=canvas.width, h=canvas.height, u=w*.55;
  grid(g,w,h,40);
  g.save(); g.translate(w*.23,h*.48);g.scale(u,-u);g.lineWidth=1.4/u;
  for(const line of lines) {
    g.beginPath();
    for(let i=0;i<line.x.length;i++) g.lineTo(line.x[i],line.y[i]);
    g.strokeStyle="#4e909c";g.stroke();
    g.fillStyle="#a7ebed";
    for(let i=1;i<line.x.length;i++) {
      const b=line.t[i],a=line.t[i-1],t=Math.floor((b-time)/.32)*.32+time;
      if(t<a || b===a) continue;
      const k=(t-a)/(b-a);
      g.beginPath(); g.arc(line.x[i-1]*(1-k)+k*line.x[i],line.y[i-1]*(1-k)+k*line.y[i],2.3/u,0,Math.PI*2);g.fill();
    }
  }
  g.translate(.25,0);g.rotate(-alpha*rad);g.translate(-.25,0);
  g.beginPath(); for(const p of fl.panels) g.lineTo(p.x,p.y);
  g.fillStyle="#e5ecdf";g.fill();g.lineWidth=5/u;g.lineCap="round";
  fl.panels.forEach((p,i)=>{
    g.beginPath();g.moveTo(p.x,p.y);g.lineTo(p.x+p.tx*p.L,p.y+p.ty*p.L);
    g.strokeStyle="hsl("+clamp(110-105*cp[i],10,226)+",85%,60%)";g.stroke();
  });
  g.restore();
}
export function tunnel({design, S},root) {
  let fl, ref, test, curve, lines, cp, frameId, serial=0;
  const name=design?.name || "Navion", code=design?.shape?.naca || "2412";
  const vals={speed:clamp(Math.round((design?.cruise?.V || 55)/KT),20,650),height:1000,angle:4,flap:0};
  const q=id=>root.querySelector("#tn-"+id);
  try {
    const v=JSON.parse(localStorage.getItem(storeKey));
    if (v && typeof v.name==="string" && ["ld","alpha","speed","altitude","flap","n"].every(k=>Number.isFinite(v[k]))) ref=v;
  } catch {}
  const slider=(key,title,lo,hi,step,unit)=>`<label>${title} <output id="tn-${key}"></output><input data-param="${key}" data-unit="${unit}" type="range" min="${lo}" max="${hi}" step="${step}" value="${vals[key]}"></label>`;
  function compute() {
    root.querySelectorAll("[data-param]").forEach(el=>q(el.dataset.param).textContent=el.value+el.dataset.unit);
    const {speed,height,angle,flap}=vals;
    test=sampleTunnel(angle,speed,height,flap);
    curve=polar(speed,height,flap);
    const strength=design?.strength, margin=-100*AC.Cma/AC.CLa;
    q("numbers").innerHTML = [["Lift",number(test.lift/1000,2)+" kN"],["Drag",number(test.drag/1000,2)+" kN"],
      ["Lift / drag",number(test.ld,2)],["Lift / weight",number(test.n,2)],["CL",number(test.CL,3)],["CD",number(test.CD,4)],
      ["Pitch moment",number(test.moment/1000,2)+" kN·m"],["Static margin ≈",number(margin)+"% chord"],
      ["Tip bend ≈",strength ? number(test.n*strength.tip*1000,0)+" mm" : "No data"]].map(([k,v])=>`<div>${k}<strong>${v}</strong></div>`).join("");
    q("best").textContent="Best L/D "+number(curve.best.ld,2)+" at "+curve.best.alpha+"°";
    q("limits").textContent=(angle>curve.lim ? "Outside pre-stall sweep. " : "")+
      (strength && (test.n>strength.breaks[0] || test.n<strength.breaks[1])?"Beyond structural break load. ":"")+
      (stallAngle(flap)===undefined ? "Linear model. Sweep ends at 12°." : "Stall reference "+number(curve.lim)+"°.");
    drawPolar(q("polar"),curve,test);
    if(fl) {
      cp=fl.solve({alpha:angle}).cp;
      lines=Array.from({length:23},(_,i)=>fl.trace(angle,-.49,(i-11)*.034,1.51));
      q("cp").textContent="Surface Cp  /  "+number(Math.min(...cp),2)+" to "+number(Math.max(...cp),2);
      drawFlow(q("flow"),fl,lines,cp,angle,0);
    }
    q("compare").textContent=ref ? ref.name+" · "+ref.alpha+"° · "+ref.speed+" kt · "+ref.altitude+" m · flaps "+Math.round(100*ref.flap)+"% · L/D "+number(ref.ld,2)+" · Δ L/D "+number(test.ld-ref.ld,2)+" · Δ lift/weight "+number(test.n-ref.n,2) : "Pin this point, then change the settings or switch aircraft.";
  }
  function close(){serial++;cancelAnimationFrame(frameId);}
  async function show() {
    const id=++serial;
    root.innerHTML=`<div class="fd-split"><div><div class="fd-cap"><b id="tn-code">Section</b><span id="tn-cp">Computing flow…</span></div>
      <canvas class="fd-plot" width="856" height="310" id="tn-flow" aria-label="Airfoil surface pressure and streamlines"></canvas>
      <div class="fd-cap"><span>Lower pressure</span><i class="fd-spectrum"></i><span>Higher pressure</span></div>
      <div class="fd-stats" id="tn-numbers"></div>
      <p id="tn-limits"></p><p>Section flow uses an inviscid panel model with flaps up. Aircraft forces use the flight model with neutral controls, reference weight and no wind. Tip bend scales linearly with lift. Estimates only.</p></div>
      <div class="fd-box">${slider("speed","True airspeed",20,650,1," kt")}${slider("height","Altitude",0,12000,100," m")}${slider("angle","Angle of attack",-6,20,.25,"°")}${AC.flaps?slider("flap","Flap fraction",0,1,.1,""):""}
      <div class="fd-cap">Drag polar · white marks best L/D</div>
      <canvas id="tn-polar" class="fd-plot" width="460" height="155" aria-label="Lift coefficient against drag coefficient"></canvas>
      <button id="tn-best" class="fd-hi"></button></div></div>
      <div class="fd-row"><button id="tn-pin">Pin comparison</button><button id="tn-live">Use flight conditions</button><a id="tn-lab">Test lab ↗</a><a id="tn-bench">Engineering bench ↗</a></div><p id="tn-import" role="status"></p><p id="tn-compare"></p>`;
    for(const page of ["lab","bench"]) {
      const url=new URL(design?.editUrl || "../",location.href);url.searchParams.set("view",page);q(page).href=url.href;
    }
    const change=()=>{root.querySelectorAll("[data-param]").forEach(el=>{el.value=vals[el.dataset.param];vals[el.dataset.param]=+el.value;});compute();};
    const fields=[...root.querySelectorAll("[data-param]")], info=q("import");
    fields.forEach(el=>el.oninput=()=>{info.textContent="";vals[el.dataset.param]=+el.value;compute();});
    q("best").onclick=()=>{info.textContent="";vals.angle=curve.best.alpha;change();};
    q("live").onclick=()=>{
      const d=aero(S.x,S.c,0,S.env).diag;
      const live={speed:S.airspeed()/KT,height:-S.x[2],angle:d.alpha/rad,flap:AC.flaps ? S.flap : 0};
      // Validate the entire point before range inputs can clamp a single field.
      for(const el of fields){
        const key=el.dataset.param, v=live[key], unit=el.dataset.unit;
        if(!Number.isFinite(v) || v<+el.min-1e-8 || v>+el.max+1e-8){
          const name={speed:"Airspeed",height:"Altitude",angle:"Angle of attack",flap:"Flap fraction"}[key];
          info.textContent=name+" "+number(v,2)+unit+" is outside "+el.min+"–"+el.max+unit+". Tunnel settings unchanged.";
          info.scrollIntoView({block:"nearest"});
          return;
        }
      }
      Object.assign(vals,live);change();
      info.textContent="Flight imported to the nearest slider step. "+vals.speed+" kt · "+vals.height+" m · "+vals.angle+"°";
      info.scrollIntoView({block:"nearest"});
    };
    q("pin").onclick=()=>{ref={...test,name};compute();try{localStorage.setItem(storeKey,JSON.stringify(ref));}catch{q("compare").textContent+=" · Session only";}};
    compute();
    try {
      await Promise.all([import("../../js/airfoil.js"),import("../../js/flow2d.js")]);
      if(id!==serial)return;
      const coeff=design?.shape?.foil?.split("*")[1]?.split("_").map(Number);
      const custom=coeff?.length===18 && coeff.every(x=>Math.abs(x)<=2);
      q("code").textContent=custom?"Custom section":"NACA "+code+(design?.shape?.naca?"":" reference");
      fl ??= window.WWFlow2D.create(window.WWAirfoil,custom?coeff:window.WWAirfoil.naca(code),{n:38});
      compute();
      let prev=0;
      const draw=t=>{if(id!==serial)return;if(t-prev>35){drawFlow(q("flow"),fl,lines,cp,vals.angle,t*.0003*Math.sqrt(vals.speed/100));prev=t;}frameId=requestAnimationFrame(draw);};
      if(!matchMedia("(prefers-reduced-motion: reduce)").matches)frameId=requestAnimationFrame(draw);
    }catch(err){if(id===serial)q("cp").textContent="Section solver unavailable";console.warn(err);}
  }
  return {show,close};
}
