'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const D=require('../studio/static/scene-document.js'),R=require('../studio/headless/scene_timeline_runtime.cjs');
const {createStaticDecodeCache}=require('../studio/headless/scene_timeline_regions.cjs');
const {createCanvas,Image}=require('@napi-rs/canvas');
const {createHash}=require('node:crypto');
const {VIDEO_FAST_PNG}=require('../studio/headless/video_frame_png.cjs');
function pixels(f){const canvas=createCanvas(f.width,f.height),ctx=canvas.getContext('2d'),im=new Image();im.src=Buffer.from(f.data,'base64');ctx.drawImage(im,0,0);const rgba=Buffer.from(ctx.getImageData(0,0,f.width,f.height).data);canvas.width=canvas.height=1;return rgba;}

test('bounded admission, immutable Buffer identity, no live thrash, release',()=>{
 let decoded=0;const cache=createStaticDecodeCache(data=>({width:data[0],height:data[1],serial:++decoded}),20);
 const a=Buffer.from([2,2]),b=Buffer.from([1,1]),c=Buffer.from([1,2]),equalA=Buffer.from(a),large=Buffer.from([3,3]);
 cache.retain([a,b,c,equalA,large]);const ia=cache.get(a),ib=cache.get(b);assert.equal(cache.get(a),ia);assert.equal(cache.get(b),ib);
 assert.notEqual(cache.get(c),cache.get(c));assert.notEqual(cache.get(equalA),ia);assert.notEqual(cache.get(large),cache.get(large));
 assert.equal(cache.stats().bytes,20);assert.equal(cache.stats().admitted,2);assert.equal(cache.stats().skipped,5);
 cache.retain([a,c]);assert.equal(cache.stats().bytes,16);assert.equal(cache.stats().evicted,1);assert.equal(cache.get(a),ia);
 cache.retain([c]);const ic=cache.get(c);assert.equal(cache.get(c),ic);assert.equal(cache.stats().bytes,8);
 cache.clear();assert.equal(cache.stats().entries,0);assert.equal(cache.stats().bytes,0);assert.equal(cache.stats().peakBytes,20);
});

test('B2 native warm/reverse exact PNG and evaluation against cold canonical and private lossless transport; shared instance, partial, exit, camera, captions, hand',()=>{
 const asset=D.resource(fs.readFileSync(path.join(__dirname,'../.work/public-cactus-generated.trazo'),'utf8'));
 const apply=(s,o)=>D.apply(s,o,{expected:D.fingerprint(s)});
 let s=D.create({width:320,height:180});for(const [id,x,y] of [['a',70,74],['b',165,75],['c',248,75]]){s=apply(s,{op:'add',asset,id});s=apply(s,{op:'update',id,changes:{x,y,scale:0.065,rotation:id==='b'?7:0}});}
 s=apply(s,{op:'enableTimeline'});s=apply(s,{op:'setTimeline',timeline:{version:1,fps:30,durationFrames:165,clips:[{elementId:'a',startFrame:0,durationFrames:60},{elementId:'b',startFrame:63,durationFrames:30},{elementId:'c',startFrame:100,durationFrames:30}]}});
 s=apply(s,{op:'enableStrokeTimeline'});const c=s.timeline.clips[0];s=apply(s,{op:'splitTimelineClip',clipId:c.clipId,newClipId:'a2',strokeIds:c.strokeIds.slice(0,Math.floor(c.strokeIds.length/2)),label:'Part A',firstDurationFrames:30});
 const [a1,a2,b,last]=s.timeline.clips;s=apply(s,{op:'setTimeline',timeline:{...s.timeline,clips:[a1,{...b,startFrame:32},{...a2,startFrame:64},last]}});
 s=apply(s,{op:'setExit',id:'b',exit:{mode:'fade',holdFrames:12,durationFrames:10}});
 s=apply(s,{op:'setHand',id:'a',hand:{assetId:'D',size:80,motion:'CLASSIC'}});
 s=apply(s,{op:'setCamera',camera:{keyframes:[{id:'one',frameIndex:0,centerX:.5,centerY:.5,zoom:1,easing:'linear'},{id:'two',frameIndex:60,centerX:.5,centerY:.5,zoom:1.3,easing:'smooth'},{id:'three',frameIndex:164,centerX:.5,centerY:.5,zoom:1,easing:'smooth'}]}});
 s=apply(s,{op:'setSubtitles',subtitles:{version:1,cues:[{id:'one',startFrame:35,endFrame:60,text:'A native cue'}]}});
 const p=R.prepare(s,{profile:'full'}),fast=R.prepare(s,{profile:'full'});
 try{for(const t of [3,29,30,35,36,61,62,64,76,83,84,93,105,106,129,130,164,76,35,36,3]){
  const actual=p.frame(t),expected=R.frame(s,{frameIndex:t,profile:'full'}),transport=fast.frame(t,VIDEO_FAST_PNG);assert.equal(actual.sha256,expected.sha256,`PNG ${t}`);assert.equal(actual.data,expected.data,`bytes ${t}`);assert.deepEqual(actual.evaluation,expected.evaluation,`evaluation ${t}`);assert.equal(actual.pngEncoding,undefined);assert.equal(transport.pngEncoding,VIDEO_FAST_PNG);assert.deepEqual(actual.evaluation,transport.evaluation);assert.deepEqual(pixels(actual),pixels(transport));assert.equal(createHash("sha256").update(Buffer.from(transport.data,"base64")).digest("hex"),transport.sha256);
 }
 const stats=p.staticDecodeStats();assert.ok(stats.hits>0);assert.ok(stats.evicted>0);assert.ok(stats.peakBytes<=16*1024*1024);console.log('cache metrics',JSON.stringify(stats));
 }finally{p.dispose();fast.dispose();}
 assert.equal(p.staticDecodeStats().bytes,0);assert.equal(p.staticDecodeStats().entries,0);
});
