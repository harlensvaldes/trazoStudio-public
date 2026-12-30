'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const D=require('../studio/static/scene-document.js'),Subtitles=require('../studio/static/scene-subtitles.js'),R=require('../studio/headless/scene_timeline_runtime.cjs'),Static=require('../studio/headless/scene_runtime.cjs');
const {createCanvas,Image}=require('../studio/headless/node_modules/@napi-rs/canvas');
const fixturePath=process.env.TRAZO_PUBLIC_TEST_ILLUSTRATION || path.join(__dirname,'../.work/public-cactus-generated.trazo');
if (!fs.existsSync(fixturePath)) { test('Native test requires the generated public cactus fixture', {skip:'Run python tests/public_smoke.py first.'},()=>{}); } else {
const asset=D.resource(fs.readFileSync(fixturePath,'utf8'));
const apply=(scene,op)=>D.apply(scene,op,{expected:D.fingerprint(scene)});
const track={version:1,cues:[{id:'one',startFrame:70,endFrame:76,text:'First caption.'},{id:'two',startFrame:76,endFrame:82,text:'Second caption.'},{id:'exit',startFrame:90,endFrame:110,text:'Still here.'}]};
function fixture(version=1,width=640,height=360){
 let scene=D.create({width,height});scene=apply(scene,{op:'add',asset,id:'a'});scene=apply(scene,{op:'update',id:'a',changes:{x:width/2,y:height/3,scale:Math.min(width*.35/asset.width,height*.4/asset.height)}});
 scene=apply(scene,{op:'enableTimeline'});scene=apply(scene,{op:'setTimeline',timeline:{version:1,fps:30,durationFrames:120,clips:[{elementId:'a',startFrame:5,durationFrames:60}]}});
 if(version===2){scene=apply(scene,{op:'enableStrokeTimeline'});const c=scene.timeline.clips[0];scene=apply(scene,{op:'splitTimelineClip',clipId:c.clipId,newClipId:'p2',strokeIds:[c.strokeIds[0]],label:'Part A',firstDurationFrames:30});}
 return apply(scene,{op:'setExit',id:'a',exit:{mode:'fade',holdFrames:20,durationFrames:20}});
}
const opts={profile:'full',targetWidth:null,targetHeight:null,safeChecks:[]};
function pixels(output){const canvas=createCanvas(output.width,output.height),ctx=canvas.getContext('2d'),image=new Image();image.src=Buffer.from(output.data,'base64');ctx.drawImage(image,0,0);return {ctx,canvas,data:ctx.getImageData(0,0,output.width,output.height).data};}
for(const version of [1,2])test(`B${version} captions appear/disappear on exact frames through warmed gaps, exit, and reverse seeks`,()=>{
 const s=fixture(version),withTrack=apply(s,{op:'setSubtitles',subtitles:track}),old=R.prepare(s,{profile:'full'}),now=R.prepare(withTrack,{profile:'full'}),hashes=new Map();
 try{
  for(const i of [68,69,70,71,75,76,77,81,82,83,90,100,105,109,110,111,76,70,69,110,105]){
   const bare=old.frame(i),out=now.frame(i),cue=Subtitles.evaluate(track,i),{subtitle,...legacy}=out.evaluation;
   assert.deepEqual(subtitle,cue);assert.deepEqual(legacy,bare.evaluation);
   if(cue)assert.notEqual(out.sha256,bare.sha256);else assert.equal(out.sha256,bare.sha256);
   if(hashes.has(i))assert.equal(out.sha256,hashes.get(i));else hashes.set(i,out.sha256);
  }
  assert.notEqual(hashes.get(70),hashes.get(76));assert.equal(hashes.get(70),hashes.get(71));assert.equal(hashes.get(76),hashes.get(77));assert.equal(hashes.get(68),hashes.get(69));assert.equal(hashes.get(110),hashes.get(111));
 }finally{now.dispose();old.dispose();}
 assert.equal(Static.execute({action:'scene_render',scene:s}).result.sha256,Static.execute({action:'scene_render',scene:withTrack}).result.sha256);
 assert.equal(D.serialize(apply(withTrack,{op:'setSubtitles',subtitles:null})),D.serialize(s));
});
test('safe output caption pixels are independent of camera and exit pose; preflight uses actual profile dimensions',()=>{
 const s=fixture(2,1080,1920),withTrack=apply(s,{op:'setSubtitles',subtitles:track}),moved=apply(withTrack,{op:'setCamera',camera:{keyframes:[{id:'z',frameIndex:0,centerX:.5,centerY:.5,zoom:1.75,easing:'linear'}]}});
 const a=R.frame(withTrack,{frameIndex:100,profile:'full'}),b=R.frame(moved,{frameIndex:100,profile:'full'}),pa=pixels(a),pb=pixels(b);
 try{
  const layout=Subtitles.layout(pa.ctx,track.cues[2]);assert.equal(layout.valid,true);const q=layout.bounds,w=a.width,h=a.height;
  const left=Math.ceil(q.left*w)+2,right=Math.floor(q.right*w)-2,top=Math.ceil(q.top*h)+2,bottom=Math.floor(q.bottom*h)-2;
  assert.ok(right>left&&bottom>top);for(let y=top;y<bottom;y++){const start=4*(y*w+left),end=4*(y*w+right);assert.deepEqual(pa.data.subarray(start,end),pb.data.subarray(start,end));}
 }finally{pa.canvas.width=pb.canvas.width=1;pa.canvas.height=pb.canvas.height=1;}
 assert.notEqual(a.sha256,b.sha256);
 for(const profile of ['preview','full']){const result=Static.execute({action:'scene_preflight',scene:moved,options:{...opts,profile}}).result;assert.equal(result.ready,true);assert.equal(result.subtitleChecks.length,3);for(const q of result.subtitleChecks){assert.equal(q.valid,true);assert.ok(q.bounds.left>=q.safeRect.left-1e-8&&q.bounds.right<=q.safeRect.right+1e-8&&q.bounds.bottom<=q.safeRect.bottom+1e-8);}}
});
test('invalid actual subtitle layout is not silently clipped even when a previous gap is warm',()=>{
 const s=fixture(),bad={version:1,cues:[track.cues[0],{id:'overflow',startFrame:76,endFrame:82,text:'W'.repeat(240)}]},scene=apply(s,{op:'setSubtitles',subtitles:bad});
 const result=Static.execute({action:'scene_preflight',scene,options:opts}).result;assert.equal(result.ready,false);assert.equal(result.subtitleChecks[0].valid,true);assert.equal(result.subtitleChecks[1].valid,false);
 const p=R.prepare(scene,{profile:'full'});try{const good=p.frame(70);assert.throws(()=>p.frame(76),e=>e.code==='INVALID_INPUT');assert.equal(p.frame(70).sha256,good.sha256);assert.equal(p.frame(82).evaluation.subtitle,null);}finally{p.dispose();}
});

}
