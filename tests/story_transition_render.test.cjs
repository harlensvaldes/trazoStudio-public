'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createCanvas,Image}=require('@napi-rs/canvas');
const T=require('../studio/static/story-transition-render.js'),D=require('../studio/static/story-document.js'),S=require('../studio/static/scene-document.js'),R=require('../studio/headless/story_runtime.cjs'),N=require('../studio/headless/scene_timeline_runtime.cjs');
const apply=(s,o)=>S.apply(s,o,{expected:S.fingerprint(s)}),storyApply=(s,o)=>D.apply(s,o,{expected:D.fingerprint(s)});
const modes=['fade-black','fade-white','crossfade','push-left','push-right','push-up','push-down'];
function solid(w,h,color){const c=createCanvas(w,h),x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,w,h);return c;}
function pixel(c,x,y){return [...c.getContext('2d').getImageData(x,y,1,1).data];}
function bytes(c){return c.toBuffer('image/png');}
function decode(f){const image=new Image();image.src=Buffer.from(f.data,'base64');const c=createCanvas(f.width,f.height);c.getContext('2d').drawImage(image,0,0);return c;}
test('shared bridge compositor keeps endpoint pixels, full opaque cuts and correct push orientation with odd dimensions',()=>{
 const w=9,h=7,a=solid(w,h,'#ff0000'),b=solid(w,h,'#0000ff'),o=createCanvas(w,h),x=o.getContext('2d'),red=[255,0,0,255],blue=[0,0,255,255];
 for(const m of modes){
  T.drawBridge(x,w,h,a,b,m,0);assert.deepEqual(bytes(o),bytes(a));T.drawBridge(x,w,h,a,b,m,1);assert.deepEqual(bytes(o),bytes(b));
  T.drawBridge(x,w,h,a,b,m,.5);
  if(m==='crossfade'){const p=pixel(o,0,0);assert.ok(Math.abs(p[0]-127.5)<=2&&Math.abs(p[2]-127.5)<=2);assert.equal(p[1],0);}
  if(m==='fade-black')assert.deepEqual(pixel(o,0,0),[0,0,0,255]);
  if(m==='fade-white')assert.deepEqual(pixel(o,0,0),[255,255,255,255]);
  if(m==='push-left'){assert.deepEqual(pixel(o,0,3),red);assert.deepEqual(pixel(o,8,3),blue);}
  if(m==='push-right'){assert.deepEqual(pixel(o,0,3),blue);assert.deepEqual(pixel(o,8,3),red);}
  if(m==='push-up'){assert.deepEqual(pixel(o,4,0),red);assert.deepEqual(pixel(o,4,6),blue);}
  if(m==='push-down'){assert.deepEqual(pixel(o,4,0),blue);assert.deepEqual(pixel(o,4,6),red);}
  for(let i=3;i<x.getImageData(0,0,w,h).data.length;i+=4)assert.equal(x.getImageData(0,0,w,h).data[i],255,'no seam');
 }
 assert.throws(()=>T.drawBridge(x,w,h,a,b,'cut',.5));assert.throws(()=>T.drawBridge(x,w,h,a,b,'crossfade',NaN));
});
function fixture(w=64,h=64){
 const a=apply(S.create({width:w,height:h,background:'#ff0000'}),{op:'enableTimeline'}),b=apply(S.create({width:w,height:h,background:'#0000ff'}),{op:'enableTimeline'});
 let s=storyApply(D.create({width:w,height:h}),{op:'addScene',id:'a',scene:a});s=storyApply(s,{op:'addScene',id:'b',scene:b});return {a,b,s};
}
test('native bridge uses unchanged real endpoint rasters, exact seek and fast encoding parity; legacy cut hashes remain canonical',()=>{
 const {a,b,s}=fixture(),n=a.timeline.durationFrames,last=N.frame(a,{frameIndex:n-1,profile:'full'}),first=N.frame(b,{frameIndex:0,profile:'full'});
 const cut=R.prepare(s,{profile:'full'});try{assert.equal(cut.frame(n-1).sha256,last.sha256);assert.equal(cut.frame(n).sha256,first.sha256);}finally{cut.dispose();}
 for(const mode of modes){
  const story=storyApply(s,{op:'setTransition',id:'b',transition:{mode,durationFrames:5,placement:'between'}}),p=R.prepare(story,{profile:'full'});
  try{
   assert.equal(p.count,2*n+5);assert.equal(p.frame(n-1).sha256,last.sha256);assert.equal(p.frame(n+5).sha256,first.sha256);
   const v=p.frame(n+2),fast=p.frame(n+2,'video-fast-png-v1'),expected=createCanvas(64,64),x=expected.getContext('2d');
   T.drawBridge(x,64,64,decode(last),decode(first),mode,.5);
   assert.deepEqual(Buffer.from(v.data,'base64'),bytes(expected));
   assert.deepEqual(decode(v).getContext('2d').getImageData(0,0,64,64).data,decode(fast).getContext('2d').getImageData(0,0,64,64).data);
   assert.equal(fast.pngEncoding,'video-fast-png-v1');assert.equal(v.pngEncoding,undefined);
   assert.equal(v.evaluation.kind,'transition');assert.equal(v.evaluation.fromSceneFingerprint,last.fingerprint);assert.equal(v.evaluation.toSceneFingerprint,first.fingerprint);
   assert.deepEqual(v.evaluation.fromScene,last.evaluation);assert.deepEqual(v.evaluation.toScene,first.evaluation);
   p.frame(0);assert.equal(p.frame(n+2).sha256,v.sha256);
   const pre=R.preflight(story,{profile:'preview',targetWidth:null,targetHeight:null,sceneChecks:[],frameRange:{startFrame:n,endFrameExclusive:n+5}});
   assert.equal(pre.ready,true);assert.equal(pre.bridges.length,1);assert.equal(pre.bridges[0].selected,true);
   assert.deepEqual(pre.scenes.map(v=>v.preflight.frameRange),[{startFrame:n-1,endFrameExclusive:n},{startFrame:0,endFrameExclusive:1}]);
  }finally{p.dispose();}
  assert.throws(()=>p.frame(n));
 }
});
test('browser adapter drains obsolete async preparation and releases both endpoint players before compositing',async()=>{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
 const {s}=fixture(),n=s.scenes[0].scene.timeline.durationFrames,story=storyApply(s,{op:'setTransition',id:'b',transition:{mode:'push-left',durationFrames:5,placement:'between'}});
 let preparing=0,live=0,max=0,cancels=0,seenDuringDraw=[];
 const context={StoryDocument:D,StoryTimeline:require('../studio/static/story-timeline.js'),SceneDocument:S,AbortController,DOMException,
  document:{createElement:()=>createCanvas(1,1)},
  StoryTransitionRender:{drawBridge(...args){seenDuringDraw.push(live+preparing);return T.drawBridge(...args);}},
  SceneInteractive:{async prepare(scene,{signal}){
   preparing++;max=Math.max(max,preparing+live);
   try{await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,12);signal.addEventListener('abort',()=>{clearTimeout(timer);cancels++;reject(new DOMException('cancel','AbortError'));},{once:true});});
    const c=solid(64,64,scene.canvas.background);live++;let disposed=false;
    return {width:64,height:64,count:scene.timeline.durationFrames,fps:30,fingerprint:S.fingerprint(scene),frame:i=>({canvas:c,evaluation:{frameIndex:i}}),
      dispose(){if(!disposed){disposed=true;live--;c.width=c.height=1;}}};
   }finally{preparing--;}
  }}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../studio/static/story-interactive.js'),'utf8'),context);
 const p=await context.StoryInteractive.prepare(story);
 try{
  const stale=p.frame(n+2);const rejected=assert.rejects(stale,e=>e.name==='AbortError');
  await new Promise(resolve=>setTimeout(resolve,2));const latest=await p.frame(0);await rejected;
  assert.equal(latest.evaluation.localFrame,0);
  const a=await p.frame(n+2),digest=bytes(a.canvas);assert.equal(a.evaluation.kind,'transition');
  assert.equal(a.evaluation.fromScene.frameIndex,n-1);assert.equal(a.evaluation.toScene.frameIndex,0);
  await p.frame(n+5);const b=await p.frame(n+2);assert.deepEqual(bytes(b.canvas),digest);
  assert.ok(cancels>=1);assert.equal(max,1);assert.deepEqual(seenDuringDraw,[0,0]);assert.equal(live,0);
 }finally{p.dispose();}
 assert.equal(preparing,0);assert.equal(live,0);
});