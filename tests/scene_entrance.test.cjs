'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const Scene=require('../studio/static/scene-document.js'),Entrance=require('../studio/static/scene-entrance.js');
const Timeline=require('../studio/static/scene-timeline.js'),Composition=require('../studio/static/scene-composition.js');
const R=require('../studio/headless/scene_timeline_runtime.cjs'),Static=require('../studio/headless/scene_runtime.cjs');
const fixture=process.env.TRAZO_PUBLIC_TEST_ILLUSTRATION || path.join(__dirname,'../.work/public-cactus-generated.trazo');
// This native test is also run automatically after public_smoke.py generates its public fixture.
if (!fs.existsSync(fixture)) { test('Entrance native tests require the generated public cactus fixture', {skip:'Run python tests/public_smoke.py first.'},()=>{}); } else {
const asset=Scene.resource(fs.readFileSync(fixture,'utf8'));
const apply=(s,c)=>Scene.apply(s,c,{expected:Scene.fingerprint(s)});
const err=(fn,re)=>assert.throws(fn,e=>e.code==='INVALID_INPUT'&&(!re||re.test(e.message)));
function base(version=1){
 let s=apply(Scene.create({width:320,height:240}),{op:'add',asset,id:'a'});
 s=apply(s,{op:'update',id:'a',changes:{x:158,y:120,scale:Math.min(140/asset.width,160/asset.height),rotation:19}});
 s=apply(s,{op:'enableTimeline'});s=apply(s,{op:'setTimeline',timeline:{version:1,fps:30,durationFrames:100,clips:[{elementId:'a',startFrame:5,durationFrames:90}]}});
 if(version===2)s=apply(s,{op:'enableStrokeTimeline'});return s;
}
test('entrance persistence is optional, atomic and per-instance; Draw restores original bytes',()=>{
 const s=base(),old=Scene.serialize(s),fp=Scene.fingerprint(s);
 for(const mode of Entrance.modes){
  const next=apply(s,{op:'setEntrance',id:'a',entrance:mode});
  assert.equal(next.elements[0].entrance,mode);assert.equal(next.timeline,s.timeline);assert.equal(next.assets,s.assets);
  assert.notEqual(Scene.fingerprint(next),fp);assert.deepEqual(Scene.open(Scene.serialize(next)),next);
  assert.equal(Scene.serialize(apply(next,{op:'setEntrance',id:'a',entrance:null})),old);
  assert.equal(Scene.fingerprint(apply(next,{op:'setEntrance',id:'a',entrance:null})),fp);
  assert.equal(Scene.serialize(s),old);
 }
 assert.equal(Entrance.mode(s.elements[0]),'draw');
 err(()=>apply(s,{op:'setEntrance',id:'a',entrance:'draw'}),/Unsupported/);
 err(()=>apply(s,{op:'setEntrance',id:'a'}),/requires/);
 err(()=>Scene.open(JSON.stringify({...s,elements:[{...s.elements[0],entrance:null}]})),/Unsupported/);
 assert.throws(()=>Scene.apply(s,{op:'setEntrance',id:'a',entrance:'fade'},{expected:'0'.repeat(64)}),e=>e.code==='STALE_REVISION');
 let stat=Scene.create({width:320,height:240});stat=apply(stat,{op:'add',asset,id:'a'});stat=apply(stat,{op:'setEntrance',id:'a',entrance:'fade'});
 assert.equal(stat.timeline,undefined);stat=apply(stat,{op:'duplicate',id:'a',newId:'clone'});
 assert.equal(stat.elements[1].entrance,'fade');stat=apply(stat,{op:'enableStrokeTimeline'});
 assert.equal(stat.timeline.clips.length,2);
});
test('whole entrance does not accept a split, explicit Draw restore enables splitting',()=>{
 const s=base(2),c=s.timeline.clips[0],operation={op:'splitTimelineClip',clipId:c.clipId,newClipId:'part',strokeIds:[c.strokeIds[0]],label:'Part',firstDurationFrames:30};
 const split=apply(s,operation);
 err(()=>apply(split,{op:'setEntrance',id:'a',entrance:'fade'}),/one complete/);
 const mov=apply(s,{op:'setEntrance',id:'a',entrance:'slide-left'});
 err(()=>apply(mov,operation),/Switch to Draw/);
 err(()=>Timeline.planZoneSplit(mov.timeline,mov.elements,mov.assets,{clipId:c.clipId}),/Switch to Draw/);
 err(()=>Timeline.planZoneFit(mov.timeline,mov.elements,mov.assets,{clipId:c.clipId}),/Switch to Draw/);
 err(()=>apply(mov,{op:'setTimeline',timeline:split.timeline}),/one complete/);
 assert.deepEqual(apply(apply(mov,{op:'setEntrance',id:'a',entrance:null}),operation).timeline,split.timeline);
});
test('rotated slide starts outside the paper, ease and exact final pose; alpha/scale/instant boundaries',()=>{
 const s=base(),e=s.elements[0],item=f=>({state:'active',localFrame:f,clipDurationFrames:90});
 for(const type of Entrance.modes){
  const source={...e,entrance:type},first=Entrance.evaluate(source,asset,s.canvas,item(0)),middle=Entrance.evaluate(source,asset,s.canvas,item(44)),last=Entrance.evaluate(source,asset,s.canvas,item(89));
  assert.deepEqual([last.x,last.y,last.scale,last.opacity,last.progress],[e.x,e.y,e.scale,1,1]);
  assert.equal(Entrance.evaluate(source,asset,s.canvas,{state:'pending'}),null);
  if(type==='instant')assert.deepEqual(first,last);
  else{
   assert.equal(first.opacity,0);assert.equal(first.progress,0);assert.ok(middle.progress>0&&middle.progress<1);
   const p=Composition.corners({...e,x:first.x,y:first.y,scale:first.scale},asset);
   if(type==='slide-left')assert.ok(Math.max(...p.map(c=>c.x))<0);
   if(type==='slide-right')assert.ok(Math.min(...p.map(c=>c.x))>s.canvas.width);
   if(type==='slide-top')assert.ok(Math.max(...p.map(c=>c.y))<0);
   if(type==='slide-bottom')assert.ok(Math.min(...p.map(c=>c.y))>s.canvas.height);
   if(type==='fade')assert.equal(middle.opacity,middle.progress);
   if(type==='scale'){assert.equal(first.scale,0);assert.equal(middle.scale,e.scale*middle.progress);}
  }
 }
});
test('B1 and B2 real native entrance frames are deterministic, exact canonical final, no stroke diagnostic',()=>{
 for(const version of [1,2]){
  const original=base(version),legacy=R.prepare(original,{profile:'full'}),settled=legacy.frame(94),blank=legacy.frame(4);
  assert.equal(legacy.frame(15).evaluation.entrance,undefined);assert.ok(legacy.frame(15).evaluation.native);legacy.dispose();
  const staticPNG=Static.execute({action:'scene_render',scene:original}).result;assert.equal(staticPNG.sha256,settled.sha256);
  for(const mode of Entrance.modes){
   const s=apply(original,{op:'setEntrance',id:'a',entrance:mode}),p=R.prepare(s,{profile:'full'});
   try{
    const first=p.frame(5),mid=p.frame(49),last=p.frame(94),hold=p.frame(95),reverse=p.frame(49);
    assert.equal(first.evaluation.native,null);assert.equal(mid.evaluation.native,null);assert.equal(last.evaluation.native,null);
    assert.equal(first.evaluation.entrance.mode,mode);assert.equal(last.evaluation.entrance.progress,1);
    assert.equal(last.sha256,settled.sha256);assert.equal(hold.sha256,settled.sha256);assert.equal(hold.evaluation.entrance,undefined);
    assert.equal(mid.sha256,reverse.sha256);
    if(mode==='instant'){assert.equal(first.sha256,settled.sha256);assert.equal(mid.sha256,settled.sha256);}
    else{assert.equal(first.sha256,blank.sha256);assert.notEqual(mid.sha256,blank.sha256);assert.notEqual(mid.sha256,settled.sha256);}
   }finally{p.dispose();}
  }
 }
});
test('preflight reports actual active entrance pose and strict containment must not certify off-paper slide',()=>{
 const s=apply(base(),{op:'setEntrance',id:'a',entrance:'slide-left'}),opts={profile:'full',targetWidth:null,targetHeight:null,safeChecks:[{elementId:'a',frameIndices:[5,94],allFrames:false,marginPercent:0,safeRect:null,intent:'contain',strict:true}]};
 const result=Static.execute({action:'scene_preflight',scene:s,options:opts}).result;
 assert.equal(result.ready,false);assert.equal(result.checks[0].verdict,'FAIL');assert.equal(result.checks[0].samples[0].inside,false);
 assert.equal(result.checks[0].samples[0].entrance.mode,'slide-left');assert.equal(result.checks[0].samples[1].inside,true);
 opts.safeChecks[0].intent='intentionalCrop';opts.safeChecks[0].reason='Intentional entry from paper edge';
 const intended=Static.execute({action:'scene_preflight',scene:s,options:opts}).result;
 assert.equal(intended.ready,true);assert.equal(intended.checks[0].verdict,'NOT_APPLICABLE');
});

}
