import { KT } from "./systems.js";
import { degrees } from "./operations.js";

// A five-minute window. Only read the flight, never write a sample back into it.
export function recorder({S},root) {
  let samples=[],next=0,raf,observer;
  const q=id=>root.querySelector("#rec-"+id);
  function capture(v) {
    if(S.t<next || S.crashed || S.paused) return;
    next=S.t+.12;
    const {s,c}=S.strip.local(S.x[0],S.x[1]);
    samples.push({t:S.t,s,c,h:v.hMSL,spd:v.Veas/KT,psi:v.psi,bank:v.phi,pitch:v.theta,vs:v.vs*60/.3048,n:v.nz,thr:v.throttle});
    while(samples.length && S.t-samples[0].t>300)samples.shift();
  }
  function stop(){cancelAnimationFrame(raf);observer?.disconnect();}
  function reset(){stop();samples=[];next=0;}
  function show(ops){
    stop();
    const {lastLanding:l, result}=ops.state;
    if(samples.length<2){root.innerHTML="<h3>Flight recorder</h3><p>Fly for a few seconds to see your track, speed, altitude and controls here.</p>";return;}
    const end=samples.length-1;
    root.innerHTML=`<div class="fd-cap"><b>Flight recorder</b><span>Most recent 5 min · simulation time</span></div>
      <div id="rec-ends" role="group" aria-label="Runway directions">
        <span aria-current="${S.end!==1}">RWY ${S.place.le.id} →</span>
        <span aria-current="${S.end===1}">← RWY ${S.place.he.id}</span>
      </div>
      <canvas class="fd-plot" width="1200" height="396" id="rec-chart" aria-label="Flight replay, runway track, altitude, speed and artificial horizon"></canvas>
      <div class="fd-row"><button id="rec-play" class="fd-hi">Play</button><input id="rec-time" aria-label="Replay position" type="range" min="0" max="${end}" value="${end}"><output id="rec-clock"></output>
      <button id="rec-csv">Save flight CSV</button></div><div id="rec-stats" class="fd-stats"></div>
      <h3 id="rec-result"></h3><p id="rec-land"></p>`;
    const canvas=q("chart"),g=canvas.getContext("2d"),scrub=q("time");
    const data=k=>samples.map(p=>p[k]), s0=Math.min(0,...data("s")),s1=Math.max(S.strip.L,...data("s"));
    const h0=Math.min(...data("h")),h1=Math.max(h0+2,...data("h")),speed=Math.max(20,...data("spd"));
    const x=p=>44+774*(p.s-s0)/(s1-s0),scale=Math.min(774/(s1-s0),63/Math.max(1,...data("c").map(Math.abs)));
    const y=p=>100+p.c*scale,tx=i=>44+774*i/end;
    let font;
    const label=(a,x,y,color="#b6cbd2",align="left")=>{g.fillStyle=color;g.textAlign=align;g.font=font+"px monospace";g.fillText(a,x,y);};
    const line=(X,Y,col)=>{g.lineWidth=3;g.strokeStyle=col;g.beginPath();samples.forEach((p,i)=>g.lineTo(X(p,i),Y(p,i)));g.stroke();};
    function draw() {
      font=Math.min(43,Math.max(18,Math.round(13200/(canvas.clientWidth||1200))));
      const index=+scrub.value,p=samples[index];
      g.fillStyle="#152012";g.fillRect(0,0,1200,396);
      g.strokeStyle="#2a3b26";g.lineWidth=1;g.beginPath();
      for(let a=0;a<1200;a+=40){g.moveTo(a,0);g.lineTo(a,396);}
      for(let a=0;a<400;a+=40){g.moveTo(0,a);g.lineTo(1200,a);}g.stroke();
      label("GROUND TRACK",33,font+5);
      g.fillStyle="#546573";g.fillRect(x({s:0}),92,x({s:S.strip.L})-x({s:0}),16);
      line(x,y,"#84dada");
      g.save();g.translate(x(p),y(p));g.rotate(p.psi-S.strip.hdg);g.fillStyle="#c5cd4d";
      g.beginPath();g.moveTo(15,0);g.lineTo(-10,-9);g.lineTo(-6,0);g.lineTo(-10,9);g.fill();g.restore();
      label("ALTITUDE",33,204,"#87dbda");label("AIRSPEED",33+6.6*font,204,"#dae86d");
      line((_,i)=>tx(i),d=>364-136*(d.h-h0)/(h1-h0),"#87dbda");
      line((_,i)=>tx(i),d=>364-136*d.spd/speed,"#dae86d");
      g.fillStyle="#fff9";g.fillRect(tx(index),217,2,154);
      g.save();g.translate(1020,185);g.beginPath();g.arc(0,0,123,0,Math.PI*2);g.clip();
      g.rotate(-p.bank);g.translate(0,p.pitch*185);
      g.fillStyle="#315c78";g.fillRect(-400,-600,800,600);g.fillStyle="#75583c";g.fillRect(-400,0,800,600);
      g.fillStyle="#fff";g.fillRect(-180,-1,360,2);
      for(let i=-4;i<=4;i++)g.fillRect(-20,i*32,40,2);
      g.restore();g.fillStyle="#c5cd4d";g.fillRect(953,183,55,5);g.fillRect(1032,183,55,5);
      label("HDG "+degrees(p.psi)+"°",1020,360,"#b6cbd2","center");
      q("clock").textContent=p.t.toFixed(1)+" s";
      q("stats").innerHTML=[["Airspeed",Math.round(p.spd)+" kt"],["Altitude",Math.round(p.h/.3048)+" ft"],["Climb",Math.round(p.vs)+" ft/min"],["Bank",Math.round(p.bank*180/Math.PI)+"°"],["Load",p.n.toFixed(2)+" g"],["Throttle",Math.round(p.thr*100)+"%"]].map(([k,v])=>`<div>${k}<strong>${v}</strong></div>`).join("");
    }
    q("result").textContent=result || (S.crashed?S.why:"Flight summary");
    q("land").textContent=(l?"Landing "+l.score+"/100 · "+l.sink+" ft/min · "+l.wide.toFixed(1)+" m max offset · ":"")+
      "Peak bank "+Math.round(Math.max(...data("bank").map(Math.abs))*180/Math.PI)+"° · Peak load "+Math.max(...data("n")).toFixed(2)+" g · Fuel used "+S.systems.burn.toFixed(2)+" kg";
    const play=q("play");
    const halt=()=>{cancelAnimationFrame(raf);play.textContent="Play";};
    play.onclick=()=>{
      if(play.textContent==="Pause")return halt();
      if(+scrub.value===end)scrub.value=0;
      const base=samples[+scrub.value].t,start=performance.now();
      play.textContent="Pause";
      function tick(t){
        let i=+scrub.value;while(i<end && samples[i+1].t<=base+(t-start)/1000)i++;
        scrub.value=i;draw();if(i===end)return halt();raf=requestAnimationFrame(tick);
      }
      raf=requestAnimationFrame(tick);
    };
    scrub.oninput=()=>{halt();draw();}; q("csv").onclick=()=>document.getElementById("btnCsv").click();
    observer=new ResizeObserver(draw);observer.observe(canvas);
    draw();
  }
  return {capture,reset,show,stop};
}
