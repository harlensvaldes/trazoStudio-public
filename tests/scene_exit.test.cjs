'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const Scene=require('../studio/static/scene-document.js'),Exit=require('../studio/static/scene-exit.js');
const Timeline=require('../studio/static/scene-timeline.js'),Composition=require('../studio/static/scene-composition.js');
const R=require('../studio/headless/scene_timeline_runtime.cjs'),Static=require('../studio/headless/scene_runtime.cjs');
const fixturePath=process.env.TRAZO_PUBLIC_TEST_ILLUSTRATION || path.join(__dirname,'../.work/public-cactus-generated.trazo');
if (!fs.existsSync(fixturePath)) { test('Native test requires the generated public cactus fixture', {skip:'Run python tests/public_smoke.py first.'},()=>{}); } else {
const asset=Scene.resource(fs.readFileSync(fixturePath,'utf8'));
const apply=(s,c)=>Scene.apply(s,c,{expected:Scene.fingerprint(s)});
const err=(fn,re)=>assert.throws(fn,e=>e.code==='INVALID_INPUT'&&(!re||re.test(e.message)));
const settings=(mode,holdFrames=10,durationFrames=mode==='instant'?1:20)=>({mode,holdFrames,durationFrames});
const set=(s,id,exit)=>apply(s,{op:'setExit',id,exit});
function add(s,id,x=158,y=120){s=apply(s,{op:'add',asset,id});return apply(s,{op:'update',id,changes:{x,y,scale:Math.min(140/asset.width,160/asset.height),rotation:19}});}
function base(version=1){
 let s=add(Scene.create({width:320,height:240}),'a');s=apply(s,{op:'enableTimeline'});s=apply(s,{op:'setTimeline',timeline:{version:1,fps:30,durationFrames:120,clips:[{elementId:'a',startFrame:5,durationFrames:60}]}});
 if(version===2)s=apply(s,{op:'enableStrokeTimeline'});return s;
}
test('optional Exit/Hold validates and reverts exact legacy document; overflow never changes the existing Scene',()=>{
 const s=base(),old=Scene.serialize(s),fp=Scene.fingerprint(s),e=s.elements[0],stay=Exit.schedule(e,s.timeline);
 assert.deepEqual(stay,{elementId:'a',mode:null,finalClipEnd:65,holdStart:65,holdEnd:120,exitStart:null,exitEnd:null,holdFrames:55,durationFrames:0});
 assert.equal(Exit.schedule(e,undefined),null);
 for(const mode of Exit.modes){
  const next=set(s,'a',settings(mode));assert.equal(next.timeline,s.timeline);assert.equal(next.assets,s.assets);
  assert.notEqual(Scene.fingerprint(next),fp);assert.deepEqual(Scene.open(Scene.serialize(next)),next);
  assert.equal(Scene.serialize(set(next,'a',null)),old);assert.equal(Scene.fingerprint(set(next,'a',null)),fp);
 }
 err(()=>set(s,'a',settings('fade',50,20)),/at least 135 frames/);assert.equal(Scene.serialize(s),old);
 err(()=>set(s,'a',settings('instant',0,2)),/Instant/);err(()=>set(s,'a',settings('fade',0,1)),/animated/);
 err(()=>set(s,'a',settings('fade',-1,2)),/Invalid/);err(()=>set(s,'a',{mode:'fade',holdFrames:0,durationFrames:2,x:0}),/Invalid/);
 err(()=>Scene.open(JSON.stringify({...s,elements:[{...e,exit:null}]})),/Invalid/);
 assert.throws(()=>Scene.apply(s,{op:'setExit',id:'a',exit:settings('fade')},{expected:'0'.repeat(64)}),e=>e.code==='STALE_REVISION');
 const enabled=set(s,'a',settings('fade'));err(()=>apply(enabled,{op:'setTimeline',timeline:{...s.timeline,durationFrames:94}}),/95 frames/);
 const moved={...s.timeline,clips:[{...s.timeline.clips[0],startFrame:41}]};err(()=>apply(enabled,{op:'setTimeline',timeline:moved}),/131 frames/);
 assert.equal(Scene.serialize(set(enabled,'a',null)),old);
});
test('pre-timeline configuration seed and duplicate extend only their own new clip/exit; existing clip untouched',()=>{
 let s=add(Scene.create({width:320,height:240}),'a');s=set(s,'a',settings('fade',100,30));
 assert.equal(s.timeline,undefined);s=apply(s,{op:'enableStrokeTimeline'});assert.equal(s.timeline.durationFrames,220);
 const first=s.timeline.clips[0];let duplicate=apply(s,{op:'duplicate',id:'a',newId:'clone'});
 assert.deepEqual(duplicate.timeline.clips[0],first);assert.equal(duplicate.timeline.clips[1].startFrame,105);
 assert.equal(duplicate.timeline.durationFrames,325);assert.equal(Exit.schedule(duplicate.elements[1],duplicate.timeline).exitEnd,325);
 assert.deepEqual(duplicate.elements[1].exit,s.elements[0].exit);
});
test('B2 split/reorder/merge retains final end and exit timing; an entrance still forbids splitting',()=>{
 const s=set(base(2),'a',settings('slide-left')),c=s.timeline.clips[0],before=Exit.schedule(s.elements[0],s.timeline);
 const split=apply(s,{op:'splitTimelineClip',clipId:c.clipId,newClipId:'later',strokeIds:[c.strokeIds[0]],label:'A',firstDurationFrames:30});
 const swapped=apply(split,{op:'reorderTimelineParts',clipIds:['later',c.clipId]});
 const merged=apply(swapped,{op:'mergeTimelineClips',clipId:'later',otherClipId:c.clipId,label:'Joined'});
 for(const d of [split,swapped,merged])assert.deepEqual(Exit.schedule(d.elements[0],d.timeline),before);
 const motion=apply(s,{op:'setEntrance',id:'a',entrance:'fade'});
 err(()=>apply(motion,{op:'splitTimelineClip',clipId:c.clipId,newClipId:'later',strokeIds:[c.strokeIds[0]],label:'A',firstDurationFrames:30}),/Switch to Draw/);
});
test('whole-instance exit frame endpoints, rotated edges, hold, and exact pure phases',()=>{
 const s=base();
 for(const mode of Exit.modes){
  const d=set(s,'a',settings(mode)),e=d.elements[0],q=Exit.schedule(e,d.timeline);
  assert.equal(Exit.phase(q,64),'pending');assert.equal(Exit.evaluate(e,asset,d.canvas,q,64),null);
  for(const i of [65,74]){const p=Exit.evaluate(e,asset,d.canvas,q,i);assert.equal(p.phase,'hold');assert.deepEqual([p.x,p.y,p.scale,p.opacity],[e.x,e.y,e.scale,1]);}
  const first=Exit.evaluate(e,asset,d.canvas,q,75),last=Exit.evaluate(e,asset,d.canvas,q,q.exitEnd-1),after=Exit.evaluate(e,asset,d.canvas,q,q.exitEnd);
  assert.equal(first.phase,'exiting');assert.equal(last.opacity,0);assert.equal(last.progress,1);assert.equal(after.phase,'hidden');assert.equal(after.opacity,0);
  if(mode==='instant'){assert.equal(first.opacity,0);}else{assert.deepEqual([first.x,first.y,first.scale,first.opacity,first.progress],[e.x,e.y,e.scale,1,0]);
   const p=Composition.corners({...e,x:last.x,y:last.y,scale:last.scale},asset);
   if(mode==='slide-left')assert.ok(Math.max(...p.map(c=>c.x))<0);
   if(mode==='slide-right')assert.ok(Math.min(...p.map(c=>c.x))>d.canvas.width);
   if(mode==='slide-top')assert.ok(Math.max(...p.map(c=>c.y))<0);
   if(mode==='slide-bottom')assert.ok(Math.min(...p.map(c=>c.y))>d.canvas.height);
   if(mode==='scale')assert.equal(last.scale,0);
  }
  assert.equal(Timeline.evaluate(d,65).exitItems[0].phase,'hold');
 }
});
test('real B1/B2 native exits show exact settled first frame then hidden; direct/reverse seeks and gap cache deterministic',()=>{
 for(const version of [1,2]){
  const original=base(version),legacy=R.prepare(original,{profile:'full'}),blank=legacy.frame(4),settled=legacy.frame(64);
  assert.equal(legacy.frame(70).evaluation.exitItems,undefined);legacy.dispose();
  for(const mode of Exit.modes){
   const s=set(original,'a',settings(mode)),q=Exit.schedule(s.elements[0],s.timeline),p=R.prepare(s,{profile:'full'});
   try{
    const before=p.frame(64),hold=p.frame(74),first=p.frame(75),last=p.frame(q.exitEnd-1),after=p.frame(q.exitEnd);
    assert.equal(before.sha256,settled.sha256);assert.equal(hold.sha256,settled.sha256);assert.equal(hold.evaluation.exits[0].phase,'hold');
    assert.equal(last.sha256,blank.sha256);assert.equal(after.sha256,blank.sha256);assert.equal(after.evaluation.exits[0].phase,'hidden');
    assert.equal(first.evaluation.native,null);assert.equal(last.evaluation.native,null);
    if(mode==='instant')assert.equal(first.sha256,blank.sha256);
    else{assert.equal(first.sha256,settled.sha256);const mid=p.frame(83);assert.notEqual(mid.sha256,settled.sha256);assert.notEqual(mid.sha256,blank.sha256);assert.equal(p.frame(83).sha256,mid.sha256);}
    assert.equal(p.frame(74).sha256,settled.sha256);assert.equal(p.frame(q.exitEnd).sha256,blank.sha256);
   }finally{p.dispose();}
  }
 }
});
test('overlapping exits coexist with one native drawing and retain independent Z/camera',()=>{
 let s=Scene.create({width:320,height:240});s=add(s,'a',120,110);s=add(s,'b',190,130);s=add(s,'c',155,120);
 s=apply(s,{op:'enableTimeline'});s=apply(s,{op:'setTimeline',timeline:{version:1,fps:30,durationFrames:100,clips:[{elementId:'a',startFrame:0,durationFrames:30},{elementId:'b',startFrame:30,durationFrames:30},{elementId:'c',startFrame:60,durationFrames:30}]}});
 s=set(s,'a',settings('slide-left',30,30));s=set(s,'b',settings('fade',0,30));
 s=apply(s,{op:'setCamera',camera:{keyframes:[{id:'one',frameIndex:0,centerX:.5,centerY:.5,zoom:1,easing:'linear'},{id:'two',frameIndex:70,centerX:.5,centerY:.5,zoom:1.2,easing:'smooth'},{id:'three',frameIndex:99,centerX:.5,centerY:.5,zoom:1,easing:'smooth'}]}});
 for(const v of [s,apply(s,{op:'enableStrokeTimeline'})]){
  const player=R.prepare(v,{profile:'full'});
  try{
   const first=player.frame(60),mid=player.frame(75),last=player.frame(89),after=player.frame(90);
   assert.equal(first.evaluation.activeElementId,'c');assert.deepEqual(mid.evaluation.exits.map(x=>x.elementId),['a','b']);
   assert.ok(mid.evaluation.native);assert.ok(mid.evaluation.camera.zoom>1);assert.equal(mid.evaluation.exits[0].phase,'exiting');
   assert.equal(last.evaluation.exits[0].opacity,0);assert.equal(after.evaluation.exits[1].phase,'hidden');
   assert.equal(player.frame(75).sha256,mid.sha256);
   const cOnly=apply(apply(v,{op:'update',id:'a',changes:{visible:false}}),{op:'update',id:'b',changes:{visible:false}});
   const oracle=R.frame(cOnly,{frameIndex:90,profile:'full'});assert.equal(after.sha256,oracle.sha256);
  }finally{player.dispose();}
 }
});
test('strict native preflight uses actual exit pose and rejects hidden, intentional departure is explicit',()=>{
 const s=set(base(),'a',settings('slide-left')),opts={profile:'full',targetWidth:null,targetHeight:null,safeChecks:[{elementId:'a',frameIndices:[64,74,75,94,95],allFrames:false,marginPercent:0,safeRect:null,intent:'contain',strict:true}]};
 const result=Static.execute({action:'scene_preflight',scene:s,options:opts}).result,check=result.checks[0];
 assert.equal(result.ready,false);assert.equal(check.samples[0].exit,undefined);assert.equal(check.samples[1].effectiveVisible,true);
 assert.equal(check.samples[2].inside,true);assert.equal(check.samples[3].inside,false);assert.equal(check.samples[4].effectiveVisible,false);
 assert.equal(check.firstFailure.frameIndex,94);
 opts.safeChecks[0].intent='intentionalCrop';opts.safeChecks[0].reason='Intentional departure';
 assert.equal(Static.execute({action:'scene_preflight',scene:s,options:opts}).result.ready,true);
 const fade=set(base(),'a',settings('fade'));
 opts.safeChecks[0].intent='contain';opts.safeChecks[0].frameIndices=[95];
 const hidden=Static.execute({action:'scene_preflight',scene:fade,options:opts}).result;
 assert.equal(hidden.checks[0].samples[0].inside,true);assert.equal(hidden.checks[0].samples[0].effectiveVisible,false);assert.equal(hidden.ready,false);
});

}
