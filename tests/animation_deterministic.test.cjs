const {test}=require('node:test');
const assert=require('node:assert/strict');
const T=require('../studio/static/animation-timeline.js');
const fs=require('node:fs'),vm=require('node:vm');
const audiovisual=vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../studio/static/audiovisual-defaults.js'),'utf8')+'\nStudioAudiovisualDefaults');
test('approved preferences add 15 intro and 60 final frames at 30 FPS',()=>{
 const defaults=audiovisual.newProject,config={drawingDuration:4000,colorDuration:defaults.colorDuration,hasColor:true,introEnabled:defaults.introEnabled,introDuration:defaults.introDuration,finalHold:defaults.finalHold};
 const plan=T.schedule(config,audiovisual.fps),phases=Array.from({length:plan.count},(_,i)=>T.evaluate(config,plan.frame(i).time).phase);
 assert.equal(plan.count,210);assert.equal(plan.requestedDuration,7000);assert.equal(plan.encodedDuration,7000);
 assert.equal(phases.filter(phase=>phase==='intro').length,15);
 assert.equal(phases.filter(phase=>phase==='finalHold').length,59);
 assert.equal(phases.at(-1),'finished');
 assert.ok(phases.slice(-60).every(phase=>phase==='finalHold'||phase==='finished'));
 assert.equal(T.evaluate(config,0).drawingProgress,1);assert.equal(T.evaluate(config,0).colorProgress,1);
 assert.equal(T.evaluate(config,500).drawingProgress,0);
 assert.equal(T.evaluate(config,5000).drawingProgress,1);assert.equal(T.evaluate(config,5000).colorProgress,1);
});
test('pure evaluation handles holds, drawing rate, color, boundaries and arbitrary order',()=>{
 const config={drawingDuration:2000,rate:2,colorDuration:500,initialHold:200,finalHold:300,hasColor:true};
 assert.equal(T.durations(config).totalDuration,2000);
 assert.equal(T.evaluate(config,0).phase,'initialHold');assert.equal(T.evaluate(config,200).drawingProgress,0);
 assert.equal(T.evaluate(config,700).drawingProgress,.5);assert.equal(T.evaluate(config,1200).colorProgress,0);
 assert.equal(T.evaluate(config,1450).colorProgress,.5);assert.equal(T.evaluate(config,1700).phase,'finalHold');
 assert.equal(T.evaluate(config,2000).phase,'finished');assert.equal(T.evaluate(config,2000).colorProgress,1);
 const first=T.evaluate(config,800);T.evaluate(config,1700);assert.deepEqual(T.evaluate(config,800),first);
 assert.equal(T.evaluate({...config,hasColor:false},1600).colorProgress,0);
 assert.equal(T.evaluate({...config,colorDuration:0},1200).colorProgress,1);
});
test('frame budgets are exact and expose endpoint and quantization policy',()=>{
 for(const fps of [24,25,30,60]){const s=T.schedule({drawingDuration:20000},fps);assert.equal(s.count,20*fps);assert.equal(s.frame(0).time,0);assert.equal(s.frame(s.count-1).time,20000);assert.equal(s.encodedDuration,20000);}
 const s=T.schedule({drawingDuration:1001},24);assert.equal(s.count,24);assert.equal(s.encodedDuration,1000);assert.equal(s.quantizationError,-1);assert.throws(()=>s.frame(24));assert.throws(()=>T.schedule({},29));
});
test('intro frame counts preserve the 20-second animation at every supported cadence',()=>{
 const config={drawingDuration:20000,introEnabled:true,introDuration:500};
 for(const [fps,count,effective] of [[24,492,20500],[25,513,20520],[30,615,20500],[60,1230,20500]]){
  const plan=T.schedule(config,fps);assert.equal(plan.count,count);assert.equal(plan.encodedDuration,effective);
  assert.equal(T.evaluate(config,plan.frame(0).time).phase,'intro');
  assert.equal(T.evaluate(config,500).drawingProgress,0);
 }
 assert.equal(T.schedule({...config,introEnabled:false},30).count,600);
});
test('explicit final hold adds frames after finished color without a drawing hand',()=>{
 const config={drawingDuration:4000,colorDuration:500,finalHold:2000,hasColor:true,introEnabled:true,introDuration:500};
 const d=T.durations(config);assert.equal(d.totalDuration,7000);
 assert.equal(T.evaluate(config,0).phase,'intro');
 assert.equal(T.evaluate(config,500).phase,'drawing');
 assert.equal(T.evaluate(config,4500).phase,'color');
 const hold=T.evaluate(config,5000);assert.equal(hold.phase,'finalHold');assert.equal(hold.drawingProgress,1);assert.equal(hold.colorProgress,1);
 assert.equal(T.evaluate(config,6999).phase,'finalHold');
 assert.equal(T.schedule(config,24).count,168);
 const clock=T.create();clock.configure(config);clock.seek(6000);assert.equal(clock.state().phase,'finalHold');clock.configure({finalHold:3000});assert.equal(clock.state().phase,'finalHold');assert.equal(clock.state().elapsed,6500);clock.dispose();
});
