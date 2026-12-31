import { cabinPower, rime } from "./finish.js";
import { AIR } from "./sky.js";
import { KT, systems } from "./systems.js";
import { airspace } from "./airspace.js";
import { operations, jobs, routes, degrees } from "./operations.js";
import { recorder } from "./recorder.js";
import { tunnel } from "./tunnel.js";

const $ = id => document.getElementById(id);
const pages = { view:"Flight", world:"Weather", systems:"Systems", radio:"Radio & nav", jobs:"Career", replay:"Replay", lab:"Tunnel" };
const views = {chase:"Chase", cockpit:"Cockpit", wing:"Wingtip", nose:"Nose", arc:"Cinematic arc", tower:"Tower", orbit:"Free orbit"};
const toggles = {enabled:"Advanced systems", traffic:"Local traffic", winter:"Winter landscape", heat:"Anti-ice", gear:"Gear jam", hydraulic:"Hydraulic loss", electric:"Electrical loss", light:"Landing light", volume:"Volumetric clouds"};
const climates={
  clear:["Clear morning","0.1,3,0,0,0",8,false],
  cloud:["Broken cloud","0.7,6,0.3333,15,0",13.5,false],
  rain:["Rain showers","0.9,9,0.3333,25,0.75",16.5,false],
  cold:["Icing conditions","1,8,0.3333,20,0.8",10,true],
  dusk:["Evening haze","0.45,4,0,0,0",18.4,false],
  storm:["Gusty crosswind","1,17,0.6666,65,1",15,false]
};
const disabled=b=>b?" disabled":"";
const button=(act,label,on=false,lock=false)=>`<button data-do="${act}" aria-pressed="${on}"${disabled(lock)}>${label}</button>`;
const row=items=>'<div class="fd-row">'+items.join("")+'</div>';
const stats=items=>'<div class="fd-stats">'+items.map(([a,b])=>`<div>${a}<strong>${b}</strong></div>`).join("")+'</div>';
const heading=n=>String(n).padStart(3,"0")+"°";
const pct=n=>Math.round(n*100)+"%";
const range=(id,title,val,min,max,step,unit)=>`<label>${title}<output>${val}${unit}</output><input type="range" data-slider="${id}" data-unit="${unit}" min="${min}" max="${max}" step="${step}" value="${val}"></label>`;
export function installDesk(ctx) {
  const {S,AC,design,input,menu,fly,setCam,layout,rwyName,clock,weather,freeFlight,settings,pause,map,apButtons}=ctx;
  const s=S.systems=systems(design,AC.m), sky=airspace(ctx);
  const lockNote=document.createElement("p");
  lockNote.className="note";lockNote.hidden=true;
  lockNote.textContent="Time and weather are fixed for this mission. End it in Flight desk → Career to change them.";
  $("time").before(lockNote);
  const ops=operations({...ctx,solarHour:()=>+$("time").value,missionChanged(locked){
    for(const el of document.querySelectorAll("#time,#clock,#clouds,#rain,#wdir,#wspd,#turb,[data-air]")) el.disabled=locked;
    lockNote.hidden=!locked;
  }});
  let overlayTop=0;
  let page="view", mode="full", shot="", selected="chase", light=null, panel=true, dimmer=1, paused=false, last=0;
  const body=document.body, desk=document.createElement("dialog");
  desk.id="fd";desk.setAttribute("aria-labelledby","fd-title");
  desk.innerHTML=`<header><div><h2 id="fd-title">Flight desk</h2><div id="fd-sub"></div></div><button id="fd-close" aria-label="Close flight desk">Close <kbd>Esc</kbd></button></header>
    <nav aria-label="Flight desk">${Object.entries(pages).map(([k,v])=>`<button data-tab="${k}">${v}</button>`).join("")}</nav>
    <section id="fd-content"></section><footer><span id="fd-note" role="status"></span><button class="fd-hi" id="fd-go"></button></footer>`;
  body.append(desk);
  body.insertAdjacentHTML("beforeend",`<button id="fd-open" aria-keyshortcuts="O">Flight desk <kbd>O</kbd></button>
    <div id="fd-guide" hidden></div><div id="fd-brief" hidden></div><div id="fd-switches" hidden></div>`);
  const entry=document.createElement("a");entry.href="#fd";entry.id="fd-link";entry.textContent="Flight desk";
  document.querySelector("#mFly .pick").prepend(entry);
  const root=$("fd-content"), note=$("fd-note"), guide=$("fd-guide"), readings=$("fd-brief"), switches=$("fd-switches");
  const rec=recorder(ctx,root), lab=tunnel(ctx,root);
  const blocked=()=>s.enabled&&s.electric;
  const busy=()=>!!ops.state.mission;
  const lit=()=>light??(AIR.uDay.value<.5&&design?.kind!=="glider");          // comes on by itself after dark, until the pilot decides
  const toggle=(key,lock=false)=>button("flag-"+key,toggles[key],key==="volume"?!!AIR.uVolume.value:key==="light"?lit():s[key],lock);
  const message=t=>note.textContent=t;
  const warn=()=>s.enabled ? [s.motor===2?"Engine out":s.motor===-1?"Left engine out":s.motor?"Right engine out":"",s.gear?"Gear jam":"",s.hydraulic?"Hydraulics":"",s.electric?"Electrical":"",s.ice>.06?"Ice "+pct(s.ice):"",s.engines&&s.fuel<s.capacity*.15?"Low fuel":"",Math.abs(s.wake)>.05?"Wake":""] .filter(Boolean).join(" · ") : "";
  function changeMode(m) {
    mode=m;body.dataset.fdMode=m;S.showHud=true;body.classList.remove("clean");layout();
  }
  function camera(m){
    const custom=["arc","nose","wing"].includes(m);
    setCam(custom?"chase":m);selected=m;shot=custom?m:"";
  }
  function reset(){S.waypoint=null;overlayTop=0;ops.reset();rec.reset();last=0;light=null;guide.hidden=readings.hidden=switches.hidden=true;}
  function close(){
    rec.stop();lab.close();desk.close();S.paused=paused;last=0;
    if(!pause.open)document.activeElement?.blur();
  }
  function open(ev){
    ev?.preventDefault();
    if(!S.strip || desk.open || !S.x || !body.classList.contains("ready-to-fly"))return;
    // Leave the pause menu beneath the modal so closing it restores the same pause.
    if(map.open)map.close();
    $("help").classList.remove("open");settings(false);
    paused=S.paused;S.paused=true;input.keys.clear();input.keyOf.clear();input.events.length=0;
    desk.showModal();render(page);
  }
  entry.onclick=$("pauseDesk").onclick=$("fd-open").onclick=open;
  $("fd-close").onclick=close;
  desk.oncancel=e=>{e.preventDefault();close();};
  addEventListener("keydown",e=>{
    const key=e.key.toLowerCase();
    if(desk.open) {
      e.stopImmediatePropagation();
      if((key==="escape"||key==="o")&&!e.repeat){e.preventDefault();close();}
    }else if(key==="o"&&!e.repeat&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.target.closest("input,select,textarea")){
      e.stopImmediatePropagation();open(e);
    }
  },true);
  function start(where,job) {
    if(job)selected="chase";
    close();
    if(job) {
      const night=job==="night";s.enabled=true;s.initial=1;s.winter=false;AIR.uWinter.value=0;
      weather("0.25,0,0,0,0");clock(night?21:11);menu.own=true;changeMode("full");
    }
    fly(job==="engine" && s.engines===1 ? "short" : where);
    if(job) {ops.start(job);S.message=null;light=job==="night"||null;}
  }
  $("fd-go").onclick=()=>menu.on?start("air"):close();
  const select=(dict,k,value)=>row(Object.entries(dict).map(([id,label])=>button(k+"-"+id,label,value===id)));
  function controls(){
    return row([
      ...(s.engines?[button("ctl-engine",S.running?"Engine on":"Engine off",S.running,s.enabled&&(s.motor===2||!s.fuel))]:[]),
      ...(AC.flaps?[button("ctl-up","Flaps −",false,S.flapLever===0||s.enabled&&s.hydraulic),button("ctl-down","Flaps +",false,S.flapLever===2||s.enabled&&s.hydraulic)]:[]),
      ...(!S.fixedGear?[button("ctl-gear",S.gearUp?"Gear up":"Gear down",!S.gearUp,s.enabled&&s.gear)]:[]),
      ...(design?.airbrake?[button("ctl-brake","Speed brake",S.airbrakeOut)]:[]),
      toggle("light",blocked()),button("ctl-ap","AP",S.apOn,blocked()||busy()),toggle("heat",blocked()||!s.enabled)
    ]);
  }
  function flight(){
    return `<div class="fd-split"><div><h3>Instruments</h3>${select({full:"Full HUD",compact:"Minimal",cinema:"Cinematic"},"mode",mode)}
      <p>${body.classList.contains("touch")?"Tap Flight desk during a flight to change the view or return to Full HUD.":"Use V to return to the full display. Press O to open the desk at any time."}</p>
      <h3>Camera</h3>${select(views,"cam",menu.on?selected:shot||S.cam)}
      <h3>Cockpit</h3>${row([button("panel","Switch panel",panel),button("assist","Flight assist",S.assisted,menu.on)])}
      ${range("dimmer","Panel lighting",Math.round(dimmer*100),0,100,5,"%")}
      <p>Choose Cockpit for live switches. With assist on, the aircraft trims itself. Use direct control for manual trim.</p></div>
      <div class="fd-box"><h3>${menu.on?"Start position":"Flight controls"}</h3>
      ${menu.on?`<p>Choose a start to fly with the selected view.</p>${row([button("start-runway",s.engines?"Runway":"Glider release"),button("start-air","3 mile final"),...(design?.cruise&&s.engines?[button("start-cruise","Cruise")]:[])])}
      <h3>Flight school</h3><p>Practise takeoff, steady flight and landing. Earn XP on this device.</p><button data-tab="jobs">Browse missions →</button>`:
      `${controls()}${s.engines?range("throttle","Throttle",Math.round(input.throttle*100),0,100,1,"%"):""}${range("trim","Elevator trim",+(input.trim*180/Math.PI).toFixed(1),-10,10,.1,"°")}
      <p>Flaps ${["up","takeoff","landing"][S.flapLever]} · ${S.fixedGear?"Fixed gear":S.gearUp?"Gear up":"Gear down"}</p>`}
      </div></div>`;
  }
  function activePreset(){
    const current = ["clouds","wspd","turb"].map(id=>+$(id).value);
    current.push(S.off,+$("rain").value);
    return Object.keys(climates).find(id=>{
      const [,met,hour,winter]=climates[id];
      return hour===+$("time").value && winter===s.winter && met.split(",").every((v,i)=>+v===current[i]);
    }) || "";
  }
  function world(){
    return `<div class="fd-split"><div><h3>Weather presets</h3>${select(Object.fromEntries(Object.entries(climates).map(([id,c])=>[id,c[0]])),"weather",activePreset())}
      <h3>Environment</h3>${row([toggle("winter"),toggle("volume"),toggle("traffic")])}
      <p>Volumetric clouds add depth inside the cloud layer and use more graphics power. Local traffic flies a circuit with a wake when advanced systems are on.</p>
      <p>With advanced systems on, ice builds up in winter precipitation above 20 m of ground clearance. The layer fades out between 1,250 and 1,950 m above the runway. Anti-ice needs electrical power.</p></div>
      <div class="fd-box"><h3>Local conditions</h3>
      ${range("time","Solar time",+$("time").value,4,21,.05," h")}${range("clouds","Cloud cover",Math.round(100*$("clouds").value),0,100,5,"%")}
      ${range("rain","Precipitation",Math.round(100*$("rain").value),0,100,5,"%")}
      ${range("wspd","Wind speed",+$("wspd").value,0,30,1," kt")}${range("wdir","Wind from",+$("wdir").value,0,355,5,"°")}</div></div>`;
  }
  function systemsPage(){
    const lock=busy(),off=!s.enabled||menu.on||lock;
    return `<div class="fd-split"><div><h3>Flight model</h3>${row([toggle("enabled",lock),toggle("heat",!s.enabled||menu.on||blocked())])}
      <p>Enable fuel burn, changing weight and balance, surface grip, airframe ice and wake effects. These are gameplay estimates.</p>
      ${s.capacity?`<div class="fd-box">${range("fuel","Fuel at next start",Math.round(s.initial*100),5,100,5,"%")}<p>Tank capacity ≈ ${Math.round(s.capacity)} kg</p></div>`:""}
      <h3>Current aircraft</h3>
      ${stats([["Fuel",s.fuel.toFixed(1)+" kg"],["Flow",s.flow.toFixed(1)+" kg/h"],["Mass",Math.round(AC.m*s.massRatio)+" kg"],["CG aft", (100*s.cg).toFixed(2)+"%"],["Tyre grip",pct(s.grip)],["Airframe ice",pct(s.ice)]])}</div>
      <div class="fd-box"><h3>Failure training</h3><p>${off?lock?"Failures are set by the active mission.":menu.on?"Start a flight to inject a failure.":"Turn on advanced systems to inject a failure.":"Failures take effect on resume. Restarting clears them."}</p>
      ${row([...(s.engines?[button("fail-2","All engines out",s.motor===2,off)]:[]),
        ...(s.engines>1?[button("fail-left","Left engine",s.motor===-1,off),button("fail-right","Right engine",s.motor===1,off)]:[]),
        ...(!S.fixedGear?[toggle("gear",off)]:[]),toggle("hydraulic",off),toggle("electric",off),button("repair","Repair failures",false,off)])}
      <p>Electrical loss disconnects guidance, lights, radio and anti-ice. Hydraulic loss freezes the flaps and reduces control and braking authority. Restart the engine after repairs.</p></div></div>`;
  }
  function radioPage(){
    const {route,reply,pending}=ops.state,lock=menu.on||blocked();
    const fix=route?ops.target():null;
    return `<div class="fd-split"><div><h3>${S.place.icao} tower · runway ${rwyName()}</h3>
      <div class="fd-transcript" role="status">${blocked()?"Radio offline":menu.on?"Start a flight to call the tower.":reply||"Frequency open. Request field information or clearance."}</div>
      ${row(Object.entries({info:"Field info",traffic:"Traffic",takeoff:"Depart",land:"Land",go:"Go around",sos:"Mayday",read:"Read back"}).map(([key,label])=>button("call-"+key,label,key==="read"&&!!pending,lock||key==="read"&&!pending)))}
      <p>Simulated local text radio. Clearances use runway position and nearby traffic. Read back the last clearance to confirm it.</p></div>
      <div class="fd-box"><h3>Direct to</h3>${row(Object.entries({...routes,off:"Clear"}).map(([key,label])=>button("nav-"+key,label,key===route,menu.on)))}
      <h3>${fix?fix.label+" · "+heading(fix.hdg)+" · "+(fix.d/1852).toFixed(1)+" nm":"No route selected"}</h3>
      ${row([button("hdg","Set heading bug",false,!fix||lock||S.airborneFor<1),button("ctl-ap","Autopilot",S.apOn,lock||busy()),button("ctl-ils","ILS approach",false,lock||busy())])}
      <p>The heading bug sets the current bearing once. Engage autopilot to follow it. The approach button arms automatic landing when established on final.</p></div></div>`;
  }
  function career(){
    const {rank,xp,log,mission,result,saved}=ops.state;
    const cards=Object.entries(jobs).map(([id,[name,desc,points]])=>`<button class="fd-card" data-do="job-${id}"${disabled(ops.locked(id)||!!mission)}><small>${ops.locked(id)||"+"+points+" XP"}</small><strong>${name}</strong><span>${desc}</span></button>`);
    return `<div class="fd-cap"><b>${rank} · ${xp} XP</b><span>${saved?"This device":"Storage unavailable · session only"}</span></div>
      <p>${mission?"In progress · "+jobs[mission][0]:result||"Start a new flight with calm weather and full fuel. Fly by hand. Assist is allowed."}</p>
      ${mission?button("end","End mission"):""}
      <h3>Flight school</h3><div class="fd-cards">${cards.slice(0,3).join("")}</div>
      <h3>Contracts</h3><div class="fd-cards">${cards.slice(3).join("")}</div>
      <h3>Local bests</h3><p>${[...log].sort((a,b)=>b.score-a.score||b.points-a.points).slice(0,5).map(r=>r.field+" · "+jobs[r.id][0]+" · "+r.time+" s · "+(r.score?r.score+"/100 · ":"")+"+"+r.points+" XP").join("<br>")||"Complete a lesson or contract to log a flight."}</p>`;
  }
  function render(tab=page,notice=""){
    const scroll=page===tab?root.scrollTop:0;
    lab.close();rec.stop();page=tab;
    $("fd-sub").textContent=(design?.name || "Navion")+"   /   "+S.place.icao+"   /   RWY "+rwyName();
    $("fd-go").textContent=menu.on?"Fly 3 mile final":paused?"Return to pause":"Return to flight";
    message(notice||warn()||(menu.on?"Preflight · settings apply to this session":body.classList.contains("touch")?"Flight paused":"Flight paused · O to return"));
    desk.querySelectorAll("nav button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.tab===tab)));
    if(tab==="lab")lab.show();
    else if(tab==="replay")rec.show(ops);
    else root.innerHTML=({view:flight,world,systems:systemsPage,radio:radioPage,jobs:career})[tab]();
    root.scrollTop=scroll;
  }
  function action(e){
    const b=e.target.closest("button");if(!b||b.disabled)return;
    if(b.dataset.tab)return render(b.dataset.tab);
    if(!b.dataset.do)return;
    const [op,id]=b.dataset.do.split("-");let tip="";
    if(op==="start")return start(id);
    if(op==="job")return start(jobs[id][3],id);
    if(op==="end")ops.end(false,"Mission cancelled");
    if(op==="mode")changeMode(id);
    if(op==="panel")panel=!panel;
    if(op==="assist")ctx.setAssist(!S.assisted);
    if(op==="cam") {selected=id;if(!menu.on)camera(id);}
    if(op==="weather"){
      if(busy())return message("End the mission before changing weather.");
      const [,met,hr,cold]=climates[id];freeFlight();weather(met);clock(hr);s.winter=cold;AIR.uWinter.value=+cold;menu.own=true;ctx.autoNote();
    }
    if(op==="flag"){
      if(id==="volume")AIR.uVolume.value=1-AIR.uVolume.value;
      else if(id==="light")light=!lit();
      else {
        if(id==="winter"&&busy())return message("End the mission before changing season.");
        s[id]=!s[id];
        if(id==="enabled")S.env.systems=s.enabled?s:null;
        if(id==="winter")AIR.uWinter.value=+s.winter;
        ctx.autoNote();
        if(id==="electric"&&s.electric){
          if(S.apOn)ctx.apDisengage(false);S.fdOn=false;S.ap.on=false;apButtons();
        }
      }
    }
    if(op==="repair"){s.gear=s.electric=s.hydraulic=false;s.motor=0;}
    if(op==="fail"){const fail=id==="left"?-1:id==="right"?1:2;s.motor=s.motor===fail?0:fail;}
    if(op==="nav"){ops.direct(id);tip=id==="off"?"Route cleared":"Cyan course on map · M to open";}
    if(op==="call")ops.radio(id);
    if(op==="hdg"){
      const bearing=ops.target().hdg;
      ctx.apGuidance();S.ap.setHdg(bearing*Math.PI/180);ctx.apSelFields(true);apButtons();tip="Heading selected · "+heading(bearing);
    }
    if(op==="ctl"){
      const prev=S.message;
      ({ap:()=>$("apAP").click(),ils:()=>$("apAPR").click(),up:()=>ctx.flaps(-1),down:()=>ctx.flaps(1),gear:ctx.gear,engine:ctx.switchEngine,brake:ctx.airbrake})[id]();
      if(S.message&&prev!==S.message)tip=S.message.msg;
    }
    if(desk.open)render(page,tip);
    else {b.blur();last=0;}
  }
  desk.addEventListener("click",action);switches.addEventListener("click",action);
  root.addEventListener("input",e=>{
    const el=e.target,key=el.dataset.slider;
    if(!key)return;
    const value=+el.value;
    el.previousElementSibling.textContent=value+el.dataset.unit;
    if(key==="dimmer"){dimmer=value/100;return;}
    if(key==="fuel"){s.initial=value/100;return;}
    if(key==="trim"){input.trim=value*Math.PI/180;return;}
    if(key==="throttle"){input.throttle=value/100;return;}
    if(busy()) {render(page,"End the mission before changing weather.");return;}
    freeFlight();
    if(key==="time"){menu.own=true;clock(value);}
    else {
      if(key==="wdir")S.off=null;
      document.querySelectorAll("[data-air]").forEach(b=>b.setAttribute("aria-pressed",false));
      $(key).value=["clouds","rain"].includes(key)?value/100:value;
      $(key).dispatchEvent(new Event("input"));if(key==="rain")$(key).dispatchEvent(new Event("change"));
    }
    const chosen=activePreset();
    root.querySelectorAll('[data-do^="weather-"]').forEach(b=>b.setAttribute("aria-pressed",b.dataset.do==="weather-"+chosen));
  });
  function update(v){
    v.overlayTop=overlayTop;
    if(menu.on||!S.x)return;
    if(!S.paused){ops.step(v);rec.capture(v);}
    const now=performance.now();if(now-last<100)return;last=now;
    const route=ops.state.route,fix=route?ops.target():null;
    S.waypoint=fix;
    const status=[ops.guidance(v),fix&&!(route==="runway"&&mode==="full"&&S.showHud)?fix.label+"  "+heading(fix.hdg)+"  "+(fix.d/1852).toFixed(1)+" nm":"",warn()];
    if(mode==="compact"&&(v.warning||v.message))status.push(v.warning||v.message);
    guide.textContent=status.filter(Boolean).join("   /   ");
    guide.hidden=!guide.textContent||mode==="cinema"||pause.open||map.open;
    v.overlayTop=overlayTop=guide.hidden ? 0 : guide.offsetTop+guide.offsetHeight+6;
    readings.hidden=mode!=="compact"||map.open||pause.open;
    if(!readings.hidden)readings.textContent=[Math.round(v.Veas/KT)+" kt",heading(degrees(v.psi)),Math.round(v.hMSL/.3048)+" ft",Math.round(v.vs*60/.3048)+" ft/min",s.enabled&&s.capacity?"FUEL "+pct(s.fuel/s.capacity):""].filter(Boolean).join("   ·   ");
    // On a phone the full HUD uses the switch row's space for transient instructions.
    const phoneNotice=body.classList.contains("phone")&&mode==="full"&&(v.message||v.warning);
    switches.hidden=!panel||!!phoneNotice||S.cam!=="cockpit"||mode==="cinema"||S.crashed||pause.open||map.open||!S.showHud;
    if(!switches.hidden){const html=controls();if(switches.dataset.last!==html){switches.innerHTML=html;switches.dataset.last=html;}}
  }
  return { reset, update, applyCamera:()=>camera(selected),
    leaveFlight(){if(busy())ops.end(false,"Mission cancelled");},
    scene(){
      cabinPower.value=blocked()?0:dimmer;
      rime.value=s.enabled?s.ice:0;
      sky.update(lit());
    },
    get viewName(){return shot ? views[shot] : "";},
    shot:()=>sky.shot(shot),
    clearCamera(m){shot="";if(!menu.on)selected=m;},
    land:(l,total)=>ops.land(l,total), crash:()=>ops.end(false,"Aircraft lost"),
    restore(){if(mode==="full")return false;changeMode("full");return true;},
    get open(){return desk.open;},
    get lights(){return lit();}
  };
}
