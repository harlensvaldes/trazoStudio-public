'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const D=require('../studio/static/scene-document.js'),R=require('../studio/headless/scene_timeline_runtime.cjs'),S=require('../studio/headless/scene_runtime.cjs'),H=require('../studio/static/hand-assets.js'),C=require('../studio/static/scene-camera.js');
const {Image,createCanvas}=require('@napi-rs/canvas');
const asset=D.resource(fs.readFileSync(path.join(__dirname,'../.work/public-cactus-generated.trazo'),'utf8'));
const apply=(s,o)=>D.apply(s,o,{expected:D.fingerprint(s)}),hand=(assetId='D',motion='NATURAL-LITE')=>({assetId,size:90,motion}),set=(s,h)=>apply(s,{op:'setHand',id:'a',hand:h});
function base(width=640,height=360){let s=apply(D.create({width,height}),{op:'add',asset,id:'a'});s=apply(s,{op:'update',id:'a',changes:{x:width/2,y:height/2,scale:Math.min(width,height)*.58/asset.width,rotation:17}});s=apply(s,{op:'enableTimeline'});return s;}
function coords(s,f){const h=f.evaluation.hand,e=s.elements[0],p=h.point,a=e.rotation*Math.PI/180,x=(p.x-asset.width/2)*e.scale,y=(p.y-asset.height/2)*e.scale,xx=e.x+x*Math.cos(a)-y*Math.sin(a),yy=e.y+x*Math.sin(a)+y*Math.cos(a);assert.ok(Math.abs(h.worldPoint.x-xx)<1e-8);assert.ok(Math.abs(h.worldPoint.y-yy)<1e-8);const v=C.rect(f.evaluation.camera??C.evaluate(null,0),s.canvas.width,s.canvas.height),k=Math.min(f.width/v.width,f.height/v.height);assert.ok(Math.abs(h.tipX-((f.width-v.width*k)/2+(xx-v.x)*k))<1e-8);if(h.contact)assert.ok(Math.abs(h.tipY-((f.height-v.height*k)/2+(yy-v.y)*k))<1e-8);const meta=H.get(h.assetId);assert.equal(h.assetSha256,meta.sha256);assert.ok(Math.abs(h.height-s.canvas.height*k*meta.relativeHeight*.9)<1e-8);}
test('hand settings optional, reversible, invalid/stale/non-Draw rejected without mutation',()=>{
 const s=base(),old=D.serialize(s),configured=set(s,hand());assert.notEqual(D.fingerprint(configured),D.fingerprint(s));assert.equal(configured.timeline,s.timeline);assert.deepEqual(D.open(D.serialize(configured)),configured);assert.equal(set(configured,hand()),configured);assert.equal(D.serialize(set(configured,null)),old);
 for(const h of [{...hand(),assetId:'X'},{...hand(),size:9},{...hand(),size:Infinity},{...hand(),motion:'OTHER'},{...hand(),extra:1}])assert.throws(()=>set(s,h));
 assert.throws(()=>apply(configured,{op:'setEntrance',id:'a',entrance:'fade'}));const entry=apply(s,{op:'setEntrance',id:'a',entrance:'fade'});assert.throws(()=>set(entry,hand()));assert.equal(D.serialize(s),old);
 assert.throws(()=>D.apply(s,{op:'setHand',id:'a',hand:hand()},{expected:'0'.repeat(64)}),e=>e.code==='STALE_REVISION');
});
test('native 16:9 / 9:16 original hand, anchor transforms, color/hold exact, off-camera hide, reverse seek',()=>{
 for(const [w,h,id,motion] of [[640,360,'D','NATURAL-LITE'],[360,640,'B','CLASSIC']]){
  const off=base(w,h),s=set(off,hand(id,motion)),p=R.prepare(s,{profile:'full'}),q=R.prepare(off,{profile:'full'});
  try{const frames=[10,20,45,75,89,90,20],seen=new Map();let visible=0;for(const i of frames){const f=p.frame(i);if(f.evaluation.hand){coords(s,f);visible++;}if(i>=75){assert.equal(f.evaluation.hand,null);assert.equal(f.sha256,q.frame(i).sha256);}if(seen.has(i))assert.equal(f.sha256,seen.get(i));seen.set(i,f.sha256);}assert.ok(visible>=2);assert.equal(S.execute({action:'scene_render',scene:s}).result.sha256,S.execute({action:'scene_render',scene:off}).result.sha256);}
  finally{p.dispose();q.dispose();}
 }
 let s=set(base(),hand());s=apply(s,{op:'setCamera',camera:{keyframes:[{id:'one',frameIndex:0,centerX:.5,centerY:.5,zoom:1,easing:'linear'},{id:'two',frameIndex:20,centerX:.5,centerY:.5,zoom:2,easing:'linear'},{id:'three',frameIndex:45,centerX:.875,centerY:.5,zoom:4,easing:'cut'}]}}); const p=R.prepare(s,{profile:'full'});try{const f=p.frame(10);if(f.evaluation.hand)coords(s,f);assert.equal(p.frame(45).evaluation.hand,null);assert.equal(p.frame(10).sha256,f.sha256);}finally{p.dispose();}
});
test('B2 hand follows selected native stroke after reorder, caption plate priority; hold clean',()=>{
 let s=set(base(),hand('D','CLASSIC'));s=apply(s,{op:'enableStrokeTimeline'});const c=s.timeline.clips[0];s=apply(s,{op:'splitTimelineClip',clipId:c.clipId,newClipId:'p2',strokeIds:c.strokeIds.slice(0,Math.floor(c.strokeIds.length/2)),label:'Part A',firstDurationFrames:30});s=apply(s,{op:'reorderTimelineParts',clipIds:['p2',c.clipId]});const p=R.prepare(s,{profile:'full'});try{for(const t of [5,15,45,65,75,89,90,15]){const f=p.frame(t);if(f.evaluation.hand){const clip=s.timeline.clips.find(x=>x.clipId===f.evaluation.activeClipId);assert.ok(clip.strokeIds.includes(f.evaluation.hand.strokeId));coords(s,f);}if(t>=89)assert.equal(f.evaluation.hand,null);}const a=p.frame(15),b=p.frame(15);assert.equal(a.sha256,b.sha256);assert.equal(a.evaluation.activeClipId,'p2');assert.ok(a.evaluation.hand);}
 finally{p.dispose();}
 // The real caption plate must be identical across the hand/no-hand render
 // in its fully opaque/text interior. Also verify the hand actually changes
 // pixels outside the plate, not just evaluation metadata.
 const caption=apply(s,{op:'setSubtitles',subtitles:{version:1,cues:[{id:'one',startFrame:0,endFrame:40,text:'Native drawing follows the actual original hand'}]}});
 const on=R.frame(caption,{frameIndex:15,profile:'full'}),off=R.frame(set(caption,null),{frameIndex:15,profile:'full'});
 assert.ok(on.evaluation.hand);assert.equal(on.evaluation.subtitle.text,'Native drawing follows the actual original hand');assert.notEqual(on.sha256,off.sha256);
 function pixels(f){const im=new Image();im.src=Buffer.from(f.data,'base64');const c=createCanvas(f.width,f.height),ctx=c.getContext('2d');ctx.drawImage(im,0,0);const data=ctx.getImageData(0,0,f.width,f.height).data;c.width=c.height=1;return data;}
 const bareOn=R.frame(s,{frameIndex:15,profile:'full'}),bareOff=R.frame(set(s,null),{frameIndex:15,profile:'full'}),a=pixels(on),b=pixels(off),u=pixels(bareOn),v=pixels(bareOff);
 const cc=createCanvas(on.width,on.height),rect=require('../studio/static/scene-subtitles.js').layout(cc.getContext('2d'),on.evaluation.subtitle).rect;cc.width=cc.height=1;
 let underlyingDifferences=0;
 for(let y=Math.ceil(rect.y+1);y<Math.floor(rect.y+rect.height-1);y++)for(let x=Math.ceil(rect.x+1);x<Math.floor(rect.x+rect.width-1);x++){
  const i=(y*on.width+x)*4;assert.deepEqual(a.slice(i,i+4),b.slice(i,i+4));if(u[i]!==v[i]||u[i+1]!==v[i+1]||u[i+2]!==v[i+2])underlyingDifferences++;
 }
 assert.ok(underlyingDifferences>0,'caption interior overlaps actual hand pixels');
 const pre=S.execute({action:'scene_preflight',scene:s,options:{profile:'full',targetWidth:null,targetHeight:null,safeChecks:[]}}).result;assert.deepEqual(pre.nativeHandAssets,[{id:'D',sha256:H.get('D').sha256}]);
});