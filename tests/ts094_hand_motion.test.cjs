'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const R=require('../studio/static/animation-renderer.js');
const M=require('../studio/static/hand-motion.js');
const A=require('../studio/static/hand-assets.js');
const T=require('../studio/static/animation-timeline.js');
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8, x+' != '+y);
function line(id,x,y,dx,dy=0){
  const length=Math.hypot(dx,dy);
  return {id,length,d:'M'+x+' '+y+'l'+dx+' '+dy,pointAtLength:d=>({x:x+dx*d/(length||1),y:y+dy*d/(length||1)})};
}
const box={width:400,height:300};
const paths=[line('a',10,10,20),line('b',31,10,30),line('c',90,10,50),line('d',300,50,0,100)];
const opts={handMotion:'NATURAL-LITE',drawingDurationMs:5000,fps:30};
const make=(p=paths,o={})=>R.schedule(p,box,{...opts,...o});
test('legacy and explicit CLASSIC use the consolidated sampler',()=>{
  const legacy=R.prepare(paths);
  for(const options of [{},{handMotion:'CLASSIC'}]){
    const seq=R.schedule(paths,box,options);
    assert.equal(seq.plan,undefined);
    for(const f of [0,.001,.1,.97,1])assert.deepEqual(seq.sample(f),legacy.sample(f));
  }
});
test('undeclared modes, non-finite times and invalid budgets fail closed',()=>{
  assert.throws(()=>make(paths,{handMotion:'AUTO'}),RangeError);
  assert.throws(()=>M.evaluate(NaN,make().plan),RangeError);
  for(const fps of [0,NaN,-1,Infinity])assert.throws(()=>make(paths,{fps}),RangeError);
});
test('half-open state intervals and hidden phases',()=>{
  const s=make(),p=s.plan,g=p.gaps[2],at=t=>M.evaluate(t,p);
  for(const [t,state] of [[-1,'HIDDEN'],[0,'DRAWING'],[g.start-.01,'DRAWING'],[g.start,'PEN_UP'],
    [g.start+.5*g.duration,'TRAVEL'],[g.start+.98*g.duration,'PEN_DOWN'],[g.start+g.duration,'DRAWING'],[5000,'HIDDEN']]){
    const m=at(t);
    assert.equal(m.state,state);
    assert.equal(m.visible,state!=='HIDDEN');
    assert.equal(m.contact,state==='DRAWING');
  }
  for(const phase of ['intro','initialHold','color','finalHold','finished'])
    assert.equal(s.sample(phase==='initialHold'?0:1,phase).motion.state,'HIDDEN');
});
test('long transfer eases in and out, lifts, lands and freezes ink',()=>{
  const s=make(),g=s.plan.gaps[2],at=u=>s.sample((g.start+g.duration*u)/5000);
  const mid=at(.5).motion;
  near(mid.point.x,(g.a.x+g.b.x)/2);
  assert(mid.lift>0&&mid.lift<=.012);
  assert(at(.24).motion.point.x-g.a.x<at(.5).motion.point.x-at(.40).motion.point.x);
  near(at(.24).motion.point.x-g.a.x,g.b.x-at(.76).motion.point.x);
  for(const u of [.01,.22,.5,.75,.99]){
    const q=at(u);
    assert.equal(q.active,null);
    assert.deepEqual(q.fractions,[1,1,1,0]);
    assert.equal(q.motion.inkProgress,mid.inkProgress);
  }
  assert(at(.999).motion.lift<mid.lift*.01);
});
test('deterministic isolated, repeated and reverse evaluation with bounded anticipation',()=>{
  const s=make(),t=[.001,.25,.58,.74,.98,1],ref=t.map(x=>s.sample(x));
  for(const i of [3,0,2,5,4,0,1,2])assert.deepEqual(s.sample(t[i]),ref[i]);
  const g=s.plan.gaps[2];
  const a=M.evaluate(g.start-110,s.plan).angle,b=M.evaluate(g.start,s.plan).angle;
  assert.notEqual(a,b);
  for(let i=0;i<5000;i+=9)assert(Math.abs(M.evaluate(i,s.plan).angle)<.075);
});
test('adaptive normalized classes and stable identities across zoom',()=>{
  const p=make().plan;
  assert.deepEqual(p.gaps.map(g=>g.kind),['micro','medium','long']);
  assert.equal(p.gaps[0].duration,0);
  const zoom=paths.map(({id,length,pointAtLength})=>({id,length:2*length,pointAtLength:d=>{
    const pt=pointAtLength(d/2);return {x:pt.x*2,y:pt.y*2};
  }}));
  const q=R.schedule(zoom,{width:800,height:600},opts).plan;
  assert.deepEqual(q.budget,p.budget);
  assert.deepEqual(q.gaps.map(g=>g.ratio),p.gaps.map(g=>g.ratio));
  assert.deepEqual(p.gaps.map(g=>g.to),[1,2,3]);
});
test('zero length, high density, extreme timings and allowed frame rates',()=>{
  const dense=Array.from({length:400},(_,i)=>line(String(i),i%2?300:0,10,i%3?1:0));
  for(const fps of [10,24,25,30,60])for(const duration of [1,200,20000,3600000]){
    const p=make(dense,{fps,drawingDurationMs:duration}).plan,b=p.budget;
    near(b.transitionMs+b.drawMs,duration);
    assert(b.transitionMs<=duration*b.cap+1e-8);
    assert(p.strokes.every(x=>x.duration>0));
    for(const g of p.gaps)if(g.duration){
      const n=g.duration*fps/1000;near(n,Math.round(n));assert(Math.round(n)>=5);
    }
    const last=p.events.at(-1);near(last.start+last.duration,duration);
    assert(Number.isFinite(M.evaluate(.2002*duration,p).angle));
  }
});
test('reveal skips micro contacts and never changes fractions within a gap',()=>{
  const s=make(paths,{passesById:{b:'micro',c:'micro'},microstrokes:'reveal'});
  const [g]=s.plan.gaps;
  assert.deepEqual([g.from,g.to],[0,3]);
  for(const u of [.01,.5,.99])assert.deepEqual(s.sample((g.start+u*g.duration)/5000).fractions,[1,1,1,0]);
  assert.equal(s.plan.strokes[1].duration,0);
  assert.deepEqual(s.sample(1).fractions,[1,1,1,1]);
});
test('all micro reveals keep the original sequence with no gesture',()=>{
  const o={passesById:Object.fromEntries(paths.map(x=>[x.id,'micro'])),microstrokes:'reveal'};
  const s=make(paths,o);
  assert.equal(s.plan.budget.transitionMs,0);
  for(const f of [0,.2,.9,1]){
    assert.equal(s.sample(f).motion.state,'HIDDEN');
    assert.deepEqual(s.sample(f).fractions,R.prepare(paths,o).sample(f).fractions);
  }
});
test('pivot is invariant under rotation and scaling, lift in screen space',()=>{
  for(const ratio of [.1,.85,1,1.9,4])for(const angle of [-.04,0,.053])for(const lift of [0,.01]){
    const handWidth=A.width*ratio,handHeight=A.height*ratio;
    const t=A.transform({x:21,y:50},angle,lift,{handWidth,handHeight,left:12,top:2,scale:3});
    const p=A.anchor(handHeight),x=p.x*handWidth,y=p.y*handHeight;
    near(t.a*x+t.c*y+t.e,75);near(t.b*x+t.d*y+t.f,152-lift*handHeight);
  }
});
test('actual Canvas ink is identical throughout a transfer with hand masked',()=>{
  const {createCanvas,Path2D}=require('../studio/headless/node_modules/@napi-rs/canvas');
  const r=R.createCanvas({...opts,...box,artwork:{...box,paths:paths.map(p=>({...p,width:3}))},canvasFactory:createCanvas,pathFactory:d=>new Path2D(d)});
  const g=make().plan.gaps.at(-1);
  function ink(u){
    const progress=(g.start+g.duration*u)/5000;
    r.draw(progress,0,'drawing');
    assert(!r.inspect(progress,'drawing').hand.visible);
    return Buffer.from(r.canvas.data());
  }
  try{
    const first=ink(.01);
    assert.equal(first[(400*10+15)*4],0);
    assert.equal(first[(400*80+300)*4],255);
    for(const u of [.15,.5,.99])assert(first.equals(ink(u)));
  }finally{r.dispose();}
});
test('phase durations and speed contain the same budget',()=>{
  for(const rate of [1,2,3,5]){
    const d=T.durations({drawingDuration:20000,rate,colorDuration:500,hasColor:true,introEnabled:true,introDuration:500,finalHold:2000});
    const b=make(paths,{drawingDurationMs:d.drawingDuration}).plan.budget;
    near(b.drawMs+b.transitionMs+3000,d.totalDuration);
  }
});
