// Node flight and desk regression checks. All flights use the project's
// deterministic test ground and wind field. This is a software check only.
import assert from "node:assert/strict";
import { setup, ready, AIRPORTS, DT, fly, pilots } from "./pilot.mjs";
import { systems, tickSystems, trafficAt, wakeAt } from "../../../fly/js/systems.js";
import { AC, aero, quatFromEuler } from "../../../fly/js/physics.js";
import { operations } from "../../../fly/js/operations.js";
import { sampleTunnel, polar } from "../../../fly/js/tunnel.js";

const data=new Map();
globalThis.localStorage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
function rig(name,airport=0,end=0){
  const a=setup(name,{airport,end}), {f,inp}=a;
  f.wind=[0,0,0]; f.place=AIRPORTS[airport]; f.systems=systems(f.design,AC.m);f.systems.enabled=true;
  f.startOnApproach(inp);
  return {...a,s:f.systems,ops:operations({S:f,rwyName:()=>end?f.place.he.id:f.place.le.id})};
}
const finite=x=>assert(x.every(Number.isFinite));
const step=(a,n)=>{for(let i=0;i<n;i++)a.f.step(a.inp);finite(a.f.x);assert(!a.f.crashed);};
let scenarios=0,points=0;
for(const name of ["navion",...ready]){
  for(let port=0;port<AIRPORTS.length;port++)for(let end=0;end<=1;end++)for(const type of ["basic","dry","wet","ice","fault"]){
    const a=rig(name,port,end),{f,s,ops,inp}=a;
    s.enabled=type!=="basic";s.traffic=true;
    if(type==="wet"||type==="ice")s.wet=.9;
    if(type==="ice")s.winter=true;
    if(type==="fault"){s.hydraulic=s.electric=true;s.motor=s.engines>1?-1:s.engines?2:0;}
    const clean=f.vStall(),init=s.fuel;
    assert(Math.abs(ops.target("final").d)<1e-7);
    assert(Math.abs(ops.target("runway").d-5276)<1e-6);
    assert.match(ops.radio("land"),s.electric?/unavailable/:/Cleared/);
    step(a,240);
    if(s.enabled&&s.engines&&s.motor!==2){assert(s.fuel<init && s.massRatio<1 && s.cg>0);assert(Math.abs(s.burn+s.fuel-init)<1e-7);}
    else assert.equal(s.fuel,init);
    if(type==="ice")assert(s.ice>0 && s.grip<.5 && f.vStall()>clean);
    if(type==="wet")assert(s.grip<1 && s.ice===0);
    if(type==="fault"&&s.engines===1)assert.equal(f.c.thrust,0);
    if(!s.enabled)assert.equal(f.env.systems,null);
    const lead=trafficAt(f.strip,f.t),co=Math.cos(lead.hdg),si=Math.sin(lead.hdg);
    assert(Math.abs(wakeAt([lead.N-100*co,lead.E-100*si,-lead.h+4.5],lead))>.1);
    assert.equal(wakeAt([lead.N+100*co,lead.E+100*si,-lead.h],lead),0);
    f.startOnRunway(inp);
    assert(!s.motor&&!s.ice&&!s.hydraulic&&!s.electric);assert.equal(s.burn,0);
    assert.match(ops.radio("takeoff"),/Cleared/);
    scenarios++;
  }
  for(const h of [0,2500,12000])for(const v of [25,90,300,640])for(const flap of AC.flaps?[0,.4,1]:[0]){
    const curve=polar(v,h,flap);assert(curve.best.ld>0);
    assert(curve.data.every(p=>p.ld<=curve.best.ld&&p.alpha<=curve.lim));
    for(const alpha of [-6,0,6,12,20]){
      const p=sampleTunnel(alpha,v,h,flap);
      finite(Object.values(p));assert(p.drag>0);
      assert(Math.abs(p.lift/p.drag-p.ld)<1e-7);points++;
    }
  }
  console.log("PASS",name,"approaches, resets and polar sweeps");
}
console.log("PASS",scenarios,"one-second approach configurations and",points,"tunnel points");
{
  const {s,f}=rig("a320");
  s.winter=true;s.wet=.8;
  for(const [agl,aboveRunway,delta] of [
    [20,300,0],[20.01,300,.0072],[800,1250,.0072],[800,1600,.0036],
    [800,1950,0],[2000,2000,0],[11000,11000,0],[10,1200,0],[2100,1000,.0072]
  ]){
    s.ice=0;tickSystems(f,s,1,agl,aboveRunway);
    assert(Math.abs(s.ice-delta)<1e-10, `ice at ${agl} m AGL, ${aboveRunway} m above field`);
    assert(Math.abs(s.grip-.424)<1e-10);
  }
  s.ice=.5;tickSystems(f,s,1,3000);assert(Math.abs(s.ice-.4983)<1e-10);
  s.heat=true;tickSystems(f,s,1,150);assert(Math.abs(s.ice-.4663)<1e-10);
  s.electric=true;tickSystems(f,s,1,150);assert(Math.abs(s.ice-.4735)<1e-10);
  console.log("PASS winter precipitation layer, runway grip, thaw and powered anti-ice");
}
{
  const a=rig("dhc6"),{s,f}=a;assert.equal(s.engines,2);
  step(a,1);
  const yaw=side=>{s.motor=side;return aero(f.x,f.c,0,f.env).M[2];};
  assert(yaw(-1)<yaw(0)&&yaw(1)>yaw(0));
  s.wet=1;s.winter=true;tickSystems(f,s,25,150);assert(s.ice>0);
  s.heat=true;tickSystems(f,s,10,150);assert.equal(s.ice,0);
  s.timed=1;step(a,241);assert.equal(s.motor,-1);
  s.fuel=1e-9;step(a,3);assert(!f.running&&s.fuel===0);f.setEngine(true);assert(!f.running);
}
{
  const a=rig("c172p"),{s,f,ops}=a;
  assert(ops.locked("night"));
  ops.start("steady");
  for(let i=0;i<610;i++){step(a,4);const m=f.measured();ops.step({phi:m.phi,vs:m.hdot,agl:200});}
  assert.equal(ops.state.xp,75,"10 s steady flight");
  ops.reset();f.startOnRunway(a.inp);ops.start("launch");
  fly(a,120,pilots.takeoff(f),o=>o.h>60);
  assert(!f.crashed && a.o.h>50.3);
  ops.step({phi:0,agl:a.o.h});assert.equal(ops.state.xp,135,"climb");
  f.startOnApproach(a.inp);ops.start("engine");step(a,12/DT+1);assert.equal(s.motor,2);
  assert.match(ops.radio("sos"),/Mayday/);
  // Exercise scoring boundaries using injected events, separate from the flight above.
  f.startOnRunway(a.inp);ops.start("pax");ops.land({sink:300},95);assert.equal(ops.state.xp,135);
  ops.start("cargo");assert.equal(s.payload,.06*s.mass);ops.land({sink:100},60);assert.equal(ops.state.xp,300);
  assert(!ops.locked("night"));
  ops.start("school");f.apOn=true;ops.step({phi:0});assert.equal(ops.state.xp,300);
  f.apOn=false;ops.start("search");f.t=151;ops.step({phi:0,agl:100});assert.equal(ops.state.xp,300);
  ops.start("night");ops.land({sink:220},72);assert.equal(ops.state.xp,495);
  assert.equal(rig("ask21").ops.state.xp,495);
}
console.log("PASS engine out, icing, recovery, wake, fuel exhaustion, flight school, mission boundaries and persistence");

// Direction matters both on final and when stopped at the runway threshold.
for (const end of [0,1]) {
  const {f,inp,ops}=rig("c172p",0,end);
  for (const call of ["land","takeoff"]) {
    if (call==="takeoff") f.startOnRunway(inp);
    for (const off of [0,90,-90,180]) {
      f.x.splice(9,4,...quatFromEuler(0,0,f.course()+off*Math.PI/180));
      f.x[3]=call==="land"?40:0;f.x[4]=f.x[5]=0;
      assert.equal(ops.radio(call).startsWith("Cleared"),off===0);
      assert.equal(Boolean(ops.state.pending),off===0);
    }
  }
}
{
  const a=rig("c172p"),{f,s}=a,locks=[];
  let hour=12;
  const ops=operations({S:f,solarHour:()=>hour,missionChanged:v=>locks.push(v)});
  ops.start("engine");
  f.apOn=true;ops.step({phi:0});
  assert.equal(s.timed,0);
  f.apOn=false;step(a,Math.round(12.5/DT));assert(f.running && !s.motor);
  f.startOnRunway(a.inp);
  const xp=ops.state.xp;
  assert(ops.start("night"));ops.land({auto:false,sink:220},72);
  assert.equal(ops.state.xp,xp,"Daylight landing must not earn the night award");
  hour=21;assert(ops.start("night"));ops.land({auto:false,sink:220},72);
  assert.equal(ops.state.xp,xp+195);
  assert.deepEqual(locks,[true,false,true,false,true,false]);
}
console.log("PASS both runway directions, mission release, cancelled timer and night reward guard");

// Use the existing delayed keyboard pilot and actual flight integrator all
// the way to a stop. The pilot may declare Mayday only after the timed fault.
for (const name of ["navion",...ready]) {
  const a=rig(name),{s,f,inp,ops}=a;
  if (!s.engines) continue;
  f.startOnApproach(inp,s.engines===1);
  const before=ops.state.xp;
  ops.start("engine");
  const initial=ops.target("final").d;
  if(s.engines===1) assert(initial>3000); else assert(initial<1e-6);
  let callTime;
  const down=()=>a.events.find(e=>e[0]==="touchdown")?.[1], look=pilots.land(f);
  fly(a,300,o=>{
    if(s.motor && !callTime){callTime=f.t;assert.match(ops.radio("sos"),/Mayday/);}
    ops.step({phi:o.m.phi,vs:o.m.hdot,agl:o.h});
    return look({...o,done:!!down()});
  },o=>down()&&Math.abs(o.vAlong)<.9);
  const event=down();
  assert(callTime>=12 && callTime<12.5,name+" call");
  assert(event?.onRunway&&!f.crashed&&f.onRunway()&&f.groundSpeed()<1,name+" runway stop");
  ops.land({sink:event.sink,auto:false},0);
  assert.equal(ops.state.xp,before+225,name+" XP");
  console.log("PASS emergency",name,event.sink,"ft/min,",f.groundSpeed().toFixed(2),"m/s at scoring");
}
