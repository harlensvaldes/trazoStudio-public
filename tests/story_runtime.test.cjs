'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process'),readline=require('node:readline');
const D=require('../studio/static/scene-document.js'),Story=require('../studio/static/story-document.js'),Timeline=require('../studio/static/story-timeline.js');
const Native=require('../studio/headless/scene_timeline_runtime.cjs'),R=require('../studio/headless/story_runtime.cjs');
const {createCanvas,Image}=require('@napi-rs/canvas');
const asset=D.resource(fs.readFileSync(path.join(__dirname,'../.work/public-cactus-generated.trazo'),'utf8'));
const apply=(s,o)=>D.apply(s,o,{expected:D.fingerprint(s)}),applyStory=(s,o)=>Story.apply(s,o,{expected:Story.fingerprint(s)});
function scene(name,background,version=1){
 let s=D.create({title:name,width:320,height:240,background});s=apply(s,{op:'add',asset,id:'a'});s=apply(s,{op:'update',id:'a',changes:{x:165,y:100,scale:Math.min(130/asset.width,120/asset.height)}});
 s=apply(s,{op:'enableTimeline'});s=apply(s,{op:'setTimeline',timeline:{version:1,fps:30,durationFrames:90,clips:[{elementId:'a',startFrame:0,durationFrames:60}]}});
 if(version===2){s=apply(s,{op:'enableStrokeTimeline'});const c=s.timeline.clips[0];s=apply(s,{op:'splitTimelineClip',clipId:c.clipId,newClipId:'p2',strokeIds:[c.strokeIds[0]],label:'Part A',firstDurationFrames:30});}
 return s;
}
function fixture(){
 let a=scene('first','#ffffff'),b=scene('second','#eef5fa',2),c=scene('third','#f9efd8');
 b=apply(b,{op:'setSubtitles',subtitles:{version:1,cues:[{id:'one',startFrame:80,endFrame:90,text:'Second caption'}]}});
 c=apply(c,{op:'setSubtitles',subtitles:{version:1,cues:[{id:'two',startFrame:0,endFrame:12,text:'Third caption'}]}});
 c=apply(c,{op:'setEntrance',id:'a',entrance:'fade'});c=apply(c,{op:'setExit',id:'a',exit:{mode:'slide-left',holdFrames:10,durationFrames:10}});
 let story=Story.create({title:'Native boundary',width:320,height:240});for(const [id,s] of [['one',a],['two',b],['three',c]])story=applyStory(story,{op:'addScene',id,scene:s});
 return applyStory(story,{op:'setTransition',id:'three',transition:{mode:'fade-black',durationFrames:5}});
}
function pixels(value){const c=createCanvas(value.width,value.height),ctx=c.getContext('2d'),im=new Image();im.src=Buffer.from(value.data,'base64');ctx.drawImage(im,0,0);const data=ctx.getImageData(0,0,value.width,value.height).data;c.width=c.height=1;return data;}
test('native CUT and fade visual boundaries reuse exact Scene frames, preserve subtitles and reverse seeking',()=>{
 const s=fixture(),p=R.prepare(s,{profile:'full'}),timeline=Timeline.compile(s),hash=new Map();
 try{
  assert.equal(p.count,270);assert.deepEqual(p.audioPlans,[null,null,null]);
  for(const index of [0,89,90,120,169,170,174,175,176,178,179,180,181,183,184,185,240,269,179,90,175]){
   const mapping=timeline.evaluate(index),frame=p.frame(index),base=Native.frame(s.scenes[mapping.sceneIndex].scene,{frameIndex:mapping.localFrame,profile:'full'});
   const {scene,sceneFingerprint,durationFrames,...global}=frame.evaluation;assert.deepEqual(global,mapping);assert.equal(durationFrames,270);assert.deepEqual(scene,base.evaluation);assert.equal(sceneFingerprint,base.fingerprint);assert.equal(frame.fingerprint,Story.fingerprint(s));
   if(mapping.fadeAlpha===0)assert.equal(frame.sha256,base.sha256);
   else{
    const actual=pixels(frame),source=pixels(base);for(let i=0;i<actual.length;i+=4){assert.equal(actual[i+3],255);for(let b=0;b<3;b++)assert.ok(Math.abs(actual[i+b]-Math.round(source[i+b]*(1-mapping.fadeAlpha)))<=1);}
   }
   if(hash.has(index))assert.equal(frame.sha256,hash.get(index));else hash.set(index,frame.sha256);
  }
  assert.equal(hash.get(179),hash.get(180));assert.equal(timeline.evaluate(179).fadeAlpha,1);assert.equal(timeline.evaluate(180).fadeAlpha,1);assert.equal(timeline.evaluate(175).fadeAlpha,0);assert.equal(timeline.evaluate(184).fadeAlpha,0);
 }finally{p.dispose();}
 assert.throws(()=>p.frame(90),e=>e.code==='INVALID_INPUT');
});
test('only one native Scene preparation is alive during direct and reverse boundary seeks',()=>{
 const s=fixture(),original=Native.prepare;let alive=0,maxAlive=0,opens=0,closes=0,p;
 Native.prepare=(...args)=>{const entry=original(...args),dispose=entry.dispose;opens++;alive++;maxAlive=Math.max(maxAlive,alive);let closed=false;return {...entry,dispose(){if(!closed){closed=true;alive--;closes++;dispose();}}};};
 try{p=R.prepare(s);assert.equal(alive,0);for(const index of [0,1,110,111,200,40,41,200])p.frame(index);assert.equal(alive,1);assert.equal(opens,5);assert.equal(maxAlive,1);p.dispose();assert.equal(alive,0);assert.equal(closes,5);}finally{p?.dispose();Native.prepare=original;}
});
test('Story preflight delegates local checks and captions, reports globally offset results and never waives failed cue',()=>{
 const s=fixture(),options={profile:'full',targetWidth:320,targetHeight:240,sceneChecks:[{sceneId:'two',safeChecks:[{elementId:'a',frameIndices:[89],allFrames:false,marginPercent:0,safeRect:null,intent:'contain',strict:true}]}]},r=R.preflight(s,options);
 assert.equal(r.ready,true);assert.equal(r.frameCount,270);assert.equal(r.scenes[1].preflight.checks[0].samples[0].globalFrameIndex,179);assert.equal(r.scenes[1].preflight.subtitleChecks[0].globalStartFrame,170);assert.equal(r.scenes[2].preflight.subtitleChecks[0].globalEndFrame,192);
 assert.equal(R.preflight(s,{...options,targetWidth:640,targetHeight:480}).ready,false);
 assert.throws(()=>R.preflight(s,{...options,sceneChecks:[...options.sceneChecks,...options.sceneChecks]}),e=>e.code==='INVALID_INPUT');
 assert.throws(()=>R.preflight(s,{...options,sceneChecks:[{sceneId:'unknown',safeChecks:[]}]}),e=>e.code==='INVALID_INPUT');
 const bad=apply(s.scenes[2].scene,{op:'setSubtitles',subtitles:{version:1,cues:[{id:'bad',startFrame:0,endFrame:10,text:'W'.repeat(240)}]}}),modified=applyStory(s,{op:'replaceScene',id:'three',scene:bad});
 const failed=R.preflight(modified,options);assert.equal(failed.ready,false);assert.equal(failed.scenes[2].preflight.subtitleChecks[0].valid,false);assert.throws(()=>R.frame(modified,{frameIndex:180}),e=>e.code==='INVALID_INPUT');
});
test('worker preparation admission is shared across Story and Scene, free/release exact',async()=>{
 const s=fixture(),worker=spawn(process.execPath,[path.join(__dirname,'../studio/headless/worker.cjs')],{stdio:['pipe','pipe','pipe']});worker.stdin.on('error',()=>{});
 const reader=readline.createInterface({input:worker.stdout})[Symbol.asyncIterator]();
 async function call(payload){worker.stdin.write(JSON.stringify(payload)+'\n');const value=await reader.next();assert.equal(value.done,false);return JSON.parse(value.value);}
 try{
  const first=await call({action:'story_timeline_prepare',preparation_id:'story',story:s,profile:'preview'});assert.equal(first.ok,true);assert.equal(first.result.count,270);
  const scenePrepared=await call({action:'scene_timeline_prepare',preparation_id:'scene',scene:s.scenes[0].scene,profile:'preview'});assert.equal(scenePrepared.ok,true);
  const blocked=await call({action:'story_timeline_prepare',preparation_id:'more',story:s,profile:'preview'});assert.equal(blocked.error.code,'PREPARATION_LIMIT');
  assert.equal((await call({action:'worker_stats'})).result.preparations,2);
  const frame=await call({action:'story_timeline_prepared_frame',preparation_id:'story',frameIndex:180});assert.equal(frame.ok,true);assert.equal(frame.result.evaluation.localFrame,0);
  const release=await call({action:'story_timeline_release',preparation_id:'story'});assert.equal(release.result.released,true);
  const missing=await call({action:'story_timeline_prepared_frame',preparation_id:'story',frameIndex:180});assert.equal(missing.error.code,'PREPARATION_NOT_FOUND');
  assert.equal((await call({action:'story_timeline_release',preparation_id:'story'})).result.released,false);
  assert.equal((await call({action:'scene_timeline_release',preparation_id:'scene'})).result.released,true);
  assert.equal((await call({action:'worker_stats'})).result.preparations,0);
 }finally{worker.stdin.end();worker.kill();}
});

test('private lossless MP4 PNG has actual digest and exact pixels; canonical public PNG and mixed-mode gap cache stay byte-identical',()=>{
 const s=fixture(),p=R.prepare(s,{profile:'full'}),mode=require('../studio/headless/video_frame_png.cjs').VIDEO_FAST_PNG,sha=require('node:crypto').createHash;
 try{
  assert.throws(()=>p.frame(0,'wrong'),e=>e.code==='INVALID_INPUT');
  for(const index of [10,85,86,115,169,170,179,180,185,240,269,86]){
   const before=p.frame(index),fast=p.frame(index,mode),again=p.frame(index);
   assert.equal(before.pngEncoding,undefined);assert.equal(again.pngEncoding,undefined);assert.equal(fast.pngEncoding,mode);
   assert.equal(before.sha256,again.sha256);assert.equal(before.data,again.data);
   assert.equal(fast.sha256,sha('sha256').update(Buffer.from(fast.data,'base64')).digest('hex'));
   assert.notEqual(fast.sha256,before.sha256);
   assert.deepEqual(pixels(fast),pixels(before));assert.deepEqual(fast.evaluation,before.evaluation);
  }
  // Cross-encoding and same-encoding gap reuse across distinct frame indexes.
  const base=p.frame(85),f1=p.frame(85,mode),f2=p.frame(86,mode),plain=p.frame(86);
  assert.equal(f1.sha256,f2.sha256);assert.equal(base.sha256,plain.sha256);assert.notEqual(f1.sha256,plain.sha256);
  assert.equal(f1.evaluation.frameIndex,85);assert.equal(f2.evaluation.frameIndex,86);
 }finally{p.dispose();}
});
