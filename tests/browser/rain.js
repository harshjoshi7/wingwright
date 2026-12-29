// Run the local preview first, then run node tests/browser/rain.js with Playwright on NODE_PATH.
const {chromium}=require("playwright");
const assert=require('node:assert/strict');
const base="http://127.0.0.1:4778/fly/";
const planes=['c172p','c101','f16','a320','p51d','spitfire','cub','dr400','dhc6','navion','ask21'];
(async()=>{
 const browser=await chromium.launch({channel:process.env.CHANNEL||"chrome",headless:true});
 try {
  const p=await browser.newPage({viewport:{width:900,height:600}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',e=>{if(e.type()==="error"&&!e.text().includes("net::ERR_"))errors.push(e.text().slice(0,280))});
  await p.route("https://**/*",r=>r.abort());
  p.setDefaultTimeout(30000);
  for(const [i,name] of planes.entries()){
   // Only use the rain shortcut on the first load. All later starts must retrieve the saved weather.
   await p.goto(base+(i?"":"?weather=rain")+"#aircraft="+name,{waitUntil:"domcontentloaded"});
   await p.locator("#splash").waitFor({state:"hidden",timeout:40000});
   await p.waitForFunction(()=>window.__sim&&__sim.land?.there);
   await p.locator('#mGo').click();
   await p.waitForFunction(()=>!window.__menu.on);
   await p.locator('[data-cam="cockpit"]').evaluate(e=>e.click());
   await p.waitForTimeout(800);
   const r=await p.evaluate(async()=>{
     const {AIR}=await import('./js/sky.js');
     return {id:location.hash,aircraft:document.title,wet:AIR.uWet.value,sky:AIR.uRain.value,night:AIR.uDay.value,cam:__sim.cam,valid:[...__sim.x,...__camera.position.toArray(),...__camera.quaternion.toArray()].every(Number.isFinite),
      drops:__plane.parent.getObjectByName("Wind-driven rain").visible,saved:document.getElementById('rain').value};
   });
   console.log(name,r.aircraft,r.cam,r.sky,r.saved,r.drops);
   assert.equal(r.id,'#aircraft='+name);assert(r.valid);assert.equal(r.cam,'cockpit');assert.equal(r.wet,.75);assert.equal(r.saved,'0.75');assert(r.sky>.01&&r.drops);
  }
  // Isolated Web Audio rendering. No output device, microphone or system mixer.
  const a=await p.evaluate(async()=>{
    const {Sound}=await import('./js/sound.js');
    const native=window.AudioContext;
    async function measure({rain=0,wet=0,wheels=0,kind="glider",distance=0,radial=0,off=false}={}){
      const ctx=new OfflineAudioContext(1,44100,44100);
      window.AudioContext=function(){return ctx};
      const s=new Sound(kind);s.wake();s.on=!off;
      s.update({rain, wet,wheels,inside:false,throttle:.7,V:0,turning:kind==="glider"?0:1,stall:false,silent:false,distance,radial});
      const values=(await ctx.startRendering()).getChannelData(0).slice(22050);
      return {rms:Math.sqrt(values.reduce((sum,x)=>sum+x*x,0)/values.length),hz:s.a.f.value};
    }
    try {
      const dry=await measure(),rain=await measure({rain:.75}),mute=await measure({rain:1,off:true});
      const pass=[];
      for(const radial of [-80,0,80])pass.push(await measure({kind:"prop",radial,distance:95}));
      const far=await measure({kind:"prop",distance:1400});
      return {dry,rain,mute,pass,far};
    } finally {window.AudioContext=native}
  });
  console.log('audio',JSON.stringify(a));assert(a.dry.rms===0&&a.rain.rms>.001&&a.mute.rms===0);
  assert(a.pass[0].hz>a.pass[1].hz&&a.pass[1].hz>a.pass[2].hz&&a.pass[1].rms>a.far.rms);
  // Rain must dwindle above the cloud layer without drying the runway.
  const layer=await p.evaluate(async()=>{
    const {SkySystem,AIR}=await import("./js/sky.js");
    const fake={sun:{},hemi:{},clearSun:3,clearHemi:1};
    return [0,1250,1600,1950,2500].map(y=>[SkySystem.prototype.rainAt.call(fake,.8,y),AIR.uWet.value]);
  });
  assert.deepEqual(layer,[[.8,.8],[.8,.8],[.4,.8],[0,.8],[0,.8]]);
  assert.deepEqual(errors,[]);console.log("PASS all 11 aircraft, saved rain, sound and layer checks");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})