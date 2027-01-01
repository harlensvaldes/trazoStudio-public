'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../studio/static/timeline-view-scale.js');

test('empty layout remains unmeasured, invalid duration rejected',()=>{
  assert.equal(S.resolve(1,0),null);assert.equal(S.resolve(30,NaN),null);
  for(const n of [0,-1,1.5,NaN,Infinity])assert.throws(()=>S.resolve(n,100));
});
test('fit width exactly viewport for near, normal, long and single-frame timelines',()=>{
  for(const frames of [1,30,54,300,600,9000,18000])for(const w of [120,491,840,1200,1830]){
    const v=S.resolve(frames,w);assert.equal(v.width,w);assert.equal(v.atFit,true);assert.equal(v.maxScroll,0);
    assert.equal(S.frameAt(v,0,0),0);assert.equal(S.frameAt(v,0,w),frames-1);
    assert.equal(S.resolve(frames,w,-100).width,w);
  }
});
test('increases/decreases monotonically with a hard upper bound; Fit resets',()=>{
  for(const frames of [30,600,18000])for(const width of [120,900,1920]){
    let v=S.resolve(frames,width);
    for(let i=0;i<80;i++){const prev=v;v=S.resolve(frames,width,S.nextScale(v,1));assert.ok(v.width>=prev.width);assert.ok(v.pxPerFrame<=v.maxScale+1e-8);}
    assert.equal(v.atMax,true);
    for(let i=0;i<80;i++){const prev=v;v=S.resolve(frames,width,S.nextScale(v,-1));assert.ok(v.width<=prev.width);}
    assert.equal(v.atFit,true);assert.equal(v.width,width);
  }
});
test('visible playhead anchoring retains exact displayed frame/pixel when unclamped',()=>{
  const v=S.resolve(1800,800,3),left=500,playhead=250,a=S.anchor(v,left,playhead);
  assert.deepEqual(a,{frame:playhead,pixel:250});
  const zoom=S.resolve(1800,800,5),next=S.scrollForAnchor(zoom,a);
  assert.equal(next,1000);assert.equal(S.frameAt(zoom,next,a.pixel+0.1),playhead);
});
test('offscreen playhead anchors visible centre, not hidden timeline time',()=>{
  const v=S.resolve(1800,800,3),a=S.anchor(v,500,40);
  assert.equal(a.pixel,400);assert.equal(a.frame,300);
  const zoom=S.resolve(1800,800,5);
  assert.equal(S.scrollForAnchor(zoom,a),1100);
});
test('cursor anchor, zoom-out fit and anchor clamps near ends',()=>{
  let v=S.resolve(900,600,3),a=S.anchor(v,500,150,100);
  assert.equal(a.pixel,100);assert.equal(a.frame,200);
  assert.equal(S.scrollForAnchor(S.resolve(900,600,5),a),900);
  a=S.anchor(v,v.maxScroll,899);
  assert.equal(S.scrollForAnchor(S.resolve(900,600),a),0);
  assert.ok(S.scrollForAnchor(S.resolve(900,600,3),{frame:-10,pixel:500})>=0);
  assert.equal(S.scrollForAnchor(v,{frame:1000,pixel:0}),v.maxScroll);
});
test('manual zoom stays absolute across viewport resize (unless fit dominates)',()=>{
  assert.equal(S.resolve(600,600,3).pxPerFrame,3);
  assert.equal(S.resolve(600,1200,3).pxPerFrame,3);
  assert.equal(S.resolve(600,2400,3).pxPerFrame,4);
  assert.equal(S.resolve(600,2400).width,2400);
});
test('exact frame mapping after horizontal scroll including boundary',()=>{
  for(const frames of [54,600,18000]){
    const v=S.resolve(frames,120,20);
    for(const n of [0,1,29,30,frames-1].filter(n=>n<frames)){
      const world=n*v.pxPerFrame,scroll=S.clampScroll(v,world-40);
      assert.equal(S.frameAt(v,scroll,world-scroll+.01),n);
    }
    assert.equal(S.frameAt(v,v.maxScroll,v.viewport),frames-1);
  }
});
test('ticks are integer, labelled, bounded in viewport, and align to same phase after scroll',()=>{
  const v=S.resolve(18000,900,20),step=S.tickSteps(v);
  assert.equal(step.major,5);assert.equal(step.minor,1);
  for(const s of [0,333,9000,140000,v.maxScroll]){
    const ticks=S.ticks(v,s);
    assert.ok(ticks.length<32);
    for(const t of ticks){assert.equal(t.frame%step.major,0); assert.ok(t.frame>=0&&t.frame<v.frameCount);assert.equal(t.fraction,t.frame/v.frameCount);}
  }
  assert.equal(S.label(0),'0 s');assert.equal(S.label(5),'0 s 05 f');assert.equal(S.label(30),'1 s');assert.equal(S.label(1801),'60 s 01 f');
});
test('adaptive ticks stay readable and no DOM thousands for long/narrow scene',()=>{
  for(const frames of [54,300,600,9000,18000])for(const w of [120,490,900,1920])for(const scale of [null,.1,1,5,20]){
    const v=S.resolve(frames,w,scale),steps=S.tickSteps(v);
    assert.ok(steps.major*v.pxPerFrame>=S.LABEL_PX-1e-8);assert.equal(steps.major%steps.minor,0);
    assert.ok(S.ticks(v,0).length<Math.ceil((w+192)/72)+4);
  }
});
test('same canonical ratio aligns every lane and playhead at all zoom levels',()=>{
  const frames=900,starts=[0,12,120,250,650,899];
  for(const scale of [null,1,3,7,20]){
    const v=S.resolve(frames,600,scale);
    for(const n of starts)assert.ok(Math.abs((n/frames)*v.width-n*v.pxPerFrame)<1e-8);
  }
});
