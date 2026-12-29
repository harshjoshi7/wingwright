// Run from the local project with the simulator on localhost port 4778 and Playwright available.
// Uses a disposable browser context with external resources disabled.
const {chromium}=require("playwright"), assert=require("node:assert/strict");
let browser;
(async()=>{
 browser=await chromium.launch({channel:process.env.WWBROWSER||"chrome",headless:true,args:['--enable-unsafe-swiftshader']});
 const p=await browser.newPage({viewport:{width:1040,height:680}});
 const errors=[];p.setDefaultTimeout(24000);
 await p.route('https://**/*',r=>r.abort());
 p.on('pageerror',e=>{errors.push(e.message);console.log('EXCEPTION',e.stack.slice(0,550))});
 p.on('console',m=>{if(m.type()==='error'&&!m.text().includes('net::ERR_')){console.log('ERROR',m.text().slice(0,440));errors.push(m.text().slice(0,100))}});
 const click=async sel=>p.locator(sel).first().click(),
 tab=key=>click('#fd nav [data-tab="'+key+'"]'),act=k=>click('#fd-content [data-do="'+k+'"]'),
 read=async s=>p.locator(s).innerText(),sim=fn=>p.evaluate(fn),hit=k=>p.keyboard.press(k),
 wait=ms=>p.waitForTimeout(ms);
 const open=async (name='c172p')=>{
 await p.goto('http://127.0.0.1:4778/fly/?seed=42&test='+name+'#aircraft='+name,{waitUntil:"domcontentloaded"});
 await p.locator('#splash').waitFor({state:'hidden',timeout:55000});
 console.log("ready",await sim(()=>[__sim.place.icao,__sim.design?.name,__sim.systems?.engines]));
 };

 const state=()=>sim(()=>{const f=__sim;return {time:f.t,paused:f.paused,live:f.x.every(Number.isFinite),cam:f.cam,mode:document.body.dataset.fdMode,system:f.systems,power:f.running,ap:f.apOn,fd:f.fdOn,gear:f.gearUp,flaps:f.flapLever,route:f.ap.psi_sel}});
 const slider=async (selector,v)=>p.locator(selector).evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event("input",{bubbles:true}))},v);
 const el=k=>'#fd-content [data-do="'+k+'"]';
 await open('dhc6');await hit("o");await tab("systems");await act("flag-enabled");await slider('[data-slider=fuel]',72);
 await tab("world");await act("weather-clear");await act('flag-traffic');await tab('view');await act("start-air");await wait(550);
 let a=await state();assert(a.live&&a.system.enabled&&a.system.traffic&&a.system.fuel/a.system.capacity<.72);console.log("PASS fuel load and traffic");
 await hit("o");a=await state();assert(a.paused);
 await tab("radio");await act("call-info");await act("call-land");await act("call-read");assert.match(await read('.fd-transcript'),/correct/);await act("call-traffic");assert.match(await read(".fd-transcript"),/Commuter/);
 await act("nav-circuit");await act("hdg");assert((await state()).fd);await act("ctl-ap");assert((await state()).ap);
 await tab("systems");await act("flag-electric");a=await state();assert(!a.ap&&!a.fd);await act("flag-hydraulic");await act("fail-left");
 assert.equal((await state()).time,a.time);await hit("o");await wait(600);a=await state();assert(a.time>0&&a.system.motor===-1&&a.live);
 await hit("o");await tab("radio");assert(await p.locator(el("call-sos")).isDisabled());
 await tab("systems");await act("repair");await act("fail-right");await hit("Escape");await wait(350);assert.equal((await state()).system.motor,1);
 await hit("o");await act("repair");await act("fail-2");await hit("o");await wait(500);assert(!(await state()).power);
 await hit("o");await act("repair");await tab("view");await act("ctl-engine");assert((await state()).power);
 console.log("PASS tower, readback, bearing selection, electrical disconnect, left, right and complete engine loss and restart");
 await act("cam-arc");await act("mode-cinema");await hit("Escape");await wait(450);await hit("v");await wait(390);assert.equal((await state()).mode,'full');
 await hit("m");await p.locator("#map").waitFor({state:"visible"});await wait(540);await hit("Escape");await wait(280);
 await hit("o");await act("cam-nose");await hit("Escape");await wait(500);
 await hit("o");await act("cam-cockpit");await hit("Escape");await wait(490);
 await click("#fd-switches [data-do=flag-light]");await hit("o");await tab("replay");const saved=p.waitForEvent('download');await click("#rec-csv");const file=await saved;const stream=await file.createReadStream();let data='';for await (const c of stream) data+=c;
 assert(data.includes("fuel_kg")&&data.includes("grip")&&!data.includes("NaN"));await click('#rec-play');await wait(350);await click('#rec-play');a=await state();assert(a.paused);
 await slider("#rec-time",0);assert.equal((await state()).time,a.time);
 await tab("lab");await slider("[data-param=angle]",11);await slider("[data-param=speed]",145);await click("#tn-pin");await click("#tn-best");assert.match(await read("#tn-compare"),/145 kt/);
 console.log('PASS cinematic, nose and cockpit, replay isolation, pinned tunnel comparison');
 await open("a320");await hit("o");await tab("lab");assert.match(await read("#tn-compare"),/145 kt/);
 await tab("view");await act("start-cruise");await wait(320);await hit("o");await tab("systems");await act("flag-enabled");await act("flag-gear");await hit("o");
 a=await state();await hit("g");await wait(220);assert.equal(a.gear,(await state()).gear);
 await hit("o");await act("repair");await hit("o");await hit("g");await wait(360);assert.notEqual(a.gear,(await state()).gear);
 console.log("PASS stored comparison and gear jam");
 await open("ask21");await hit("o");await tab("jobs");assert(await p.locator(el("job-engine")).isDisabled());await tab("view");await act("start-runway");
 await wait(400);a=await state();assert(a.live&&!a.system.capacity);
 console.log("PASS glider restrictions");
 await open();await hit("o");await tab('jobs');await act("job-steady");await p.waitForFunction(()=>document.querySelector("#fd-guide").textContent.includes("XP"),null,{timeout:120000});
 await hit("o");await tab("jobs");assert.match(await read("#fd-content"),/75 XP/);
 await act("job-engine");await p.waitForFunction(()=>__sim.systems.motor===2,null,{timeout:120000});
 await hit("o");await tab("radio");await act("call-sos");assert.match(await read(".fd-transcript"),/Mayday/);
 await hit("Escape");await hit("y");await wait(300);a=await state();assert(!a.system.motor&&a.power&&a.live);
 await hit("o");await tab('jobs');assert.match(await read('#fd-content'),/75 XP/);
 console.log("PASS real stable flight XP, timed engine out, Mayday, restart");
assert.equal(errors.length,0);console.log('PASSED');
})().catch(e=>{console.log(e.stack);process.exitCode=1}).finally(async()=>{await browser?.close()});
