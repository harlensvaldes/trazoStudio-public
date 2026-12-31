'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const Scene=require('../studio/static/scene-document.js'),Story=require('../studio/static/story-document.js'),C=require('../studio/herramientas/trazos-deterministas/src/canonical.js');
const SRC=path.join(__dirname,'../.work/public-cactus-generated.trazo');
const payload=()=>fs.readFileSync(SRC,'utf8');
const timed=(title='Scene')=>({...Scene.create({width:320,height:180,title}),timeline:{version:1,fps:30,durationFrames:60,clips:[]}});
const exact=(d,b)=>{assert.equal(b.usedBytes,Buffer.byteLength(JSON.stringify(d),'utf8'));assert.equal(b.metadataBytes+b.contributors.reduce((n,c)=>n+c.bytes,0),b.usedBytes);assert.equal(b.remainingBytes,Math.max(0,b.limitBytes-b.usedBytes));assert.equal(b.excessBytes,Math.max(0,b.usedBytes-b.limitBytes));assert.equal(b.fits,b.usedBytes<=b.limitBytes);assert.ok(b.contributors.every((r,i)=>!i||r.bytes<=b.contributors[i-1].bytes));assert.ok(!JSON.stringify(b).includes('"payload"'));};
const add=(s,a,id)=>Scene.apply(s,{op:'add',asset:a,id});
function originalClip(){
 const raw=Buffer.alloc((3*1600+700)*4),source={name:'Voix – 日本語.wav',digest:C.sha256(raw),format:'pcm-s16le',sampleRate:48000,channels:2,sampleCount:raw.length/4,payload:raw.toString('base64')};
 return {source,startFrame:0,trimStartFrame:1,durationFrames:3,gainPermille:600,muted:false};
}
test('exact canonical UTF-8/escaping breakdown and Illustration instance dedup',()=>{
 const a=Scene.resource(payload(),'Café 日本語 – illustration');let s=add(timed('Escaped " \\ 日本語'),a,'one');
 let budget=Scene.sizeBudget(s);exact(s,budget);assert.equal(budget.contributors.length,1);assert.equal(budget.contributors[0].bytes,Buffer.byteLength(JSON.stringify(a.payload))-2);
 const previous=Scene.fingerprint(s);assert.deepEqual(Scene.inspect(s).sizeBudget,budget);assert.equal(Scene.fingerprint(s),previous);
 const d=Scene.apply(s,{op:'addExisting',assetId:a.id,id:'two'}),next=Scene.sizeBudget(d);exact(d,next);assert.equal(next.contributors.length,1);assert.equal(next.contributors[0].bytes,budget.contributors[0].bytes);assert.ok(next.metadataBytes>budget.metadataBytes);
});
test('Voice/Music counted independently, trim and partial source range explicit',()=>{
 const clip=originalClip();let s=Scene.apply(timed(),{op:'setAudioTrack',role:'voice',track:clip});s=Scene.apply(s,{op:'setAudioTrack',role:'music',track:clip});
 const budget=Scene.sizeBudget(s);exact(s,budget);assert.equal(budget.contributors.length,2);assert.deepEqual(budget.contributors.map(c=>c.role),['voice','music']);assert.ok(budget.contributors.every(c=>c.bytes===clip.source.payload.length&&c.sourceSampleCount===5500&&c.sourceStartSample===1600&&c.usedSampleCount===3900&&c.sampleRate===48000&&c.digest===clip.source.digest));
 const serialized=Scene.serialize(s);assert.equal(Scene.fingerprint(Scene.open(serialized)),Scene.fingerprint(s));
});
test('Story nested occurrences count each copy, per scene sizes exact and identity unchanged',()=>{
 const a=Scene.resource(payload(),'Shared asset');let scene=add(timed('Scene 漢字'),a,'one');scene=Scene.apply(scene,{op:'setAudioTrack',role:'voice',track:originalClip()});
 let story=Story.create({width:320,height:180,title:'Mural " 雪'});story=Story.apply(story,{op:'addScene',id:'s1',scene});story=Story.apply(story,{op:'addScene',id:'s2',scene});const budget=Story.sizeBudget(story);exact(story,budget);
 assert.equal(budget.contributors.length,4);assert.deepEqual(new Set(budget.contributors.map(c=>c.sceneId)),new Set(['s1','s2']));assert.ok(budget.scenes.every(e=>e.bytes===Scene.serializedBytes(scene)));
 const f=Story.fingerprint(story);assert.deepEqual(Story.inspect(story).sizeBudget,budget);assert.equal(Story.inspect(story).serializedBytes,budget.usedBytes);assert.equal(Story.fingerprint(Story.open(Story.serialize(story))),f);
});
// Deliberately shallow structural synthetic payloads: never written/rendered as
// native Illustration files. Boundary tests exercise accounting, not asset digest.
const fake=(digit,body)=>({id:'a_'+digit.repeat(64),kind:'illustration',title:'Synthetic '+digit,digest:digit.repeat(64),width:1,height:1,strokes:1,payload:body});
test('Scene canonical 64 MiB exact boundary and one-byte over atomic rejection, even asset-only',()=>{
 let s=Scene.create({title:'X'});const a=fake('a',''),b=fake('b','');s.assets=[a,b];const max=Scene.LIMITS.sceneBytes,overhead=Scene.serializedBytes(s);
 a.payload='A'.repeat(Scene.LIMITS.assetBytes);b.payload='B'.repeat(max-overhead-a.payload.length-1);
 assert.equal(Scene.sizeBudget(s).usedBytes,max-1);Scene.validate(s,{deep:false});
 b.payload+='B';const boundary=Scene.sizeBudget(s);assert.equal(boundary.usedBytes,max);assert.equal(boundary.remainingBytes,0);assert.equal(boundary.fits,true);Scene.validate(s,{deep:false});
 const snapshot=Scene.fingerprint(s);assert.throws(()=>Scene.apply(s,{op:'rename',title:'XY'}),e=>e.code==='PROJECT_TOO_LARGE'&&e.sizeBudget.excessBytes===1&&!e.sizeBudget.fits&&e.sizeBudget.usedBytes===max+1&&e.message.includes('Largest contributor')&&e.message.includes('just over')&&e.sizeBudget.contributors[0].name==='Synthetic a');
 assert.equal(Scene.fingerprint(s),snapshot);assert.equal(s.title,'X');
 b.payload+='B';Scene.validate(s,{deep:false});assert.equal(Scene.inspect(s).sizeBudget.excessBytes,1);
 assert.throws(()=>Scene.assertWithinSize(s),e=>e.code==='PROJECT_TOO_LARGE'&&e.sizeBudget.excessBytes===1);
 assert.throws(()=>Scene.apply(s,{op:'rename',title:'XYZ'}),e=>e.code==='PROJECT_TOO_LARGE');
 assert.throws(()=>Scene.apply(s,{op:'rename',title:'X'}),e=>e.code==='PROJECT_TOO_LARGE');

});
test('Story aggregate 64 MiB exact boundary and one-byte rejected, each Scene still valid',()=>{
 const a=fake('a',''),b=fake('b',''),s1=timed('First'),s2=timed('Second');s1.assets=[a];s2.assets=[b];
 const story={...Story.create({title:'X',width:320,height:180}),scenes:[{id:'one',scene:s1},{id:'two',scene:s2}]};const max=Story.LIMITS.storyBytes,overhead=Story.serializedBytes(story);
 a.payload='A'.repeat(Scene.LIMITS.assetBytes);b.payload='B'.repeat(max-overhead-a.payload.length-1);
 assert.equal(Story.sizeBudget(story).usedBytes,max-1);Story.validate(story,{deep:false});b.payload+='B';assert.equal(Story.sizeBudget(story).usedBytes,max);
 Story.validate(story,{deep:false});const fingerprint=Story.fingerprint(story);assert.throws(()=>Story.apply(story,{op:'rename',title:'XY'}),e=>e.code==='PROJECT_TOO_LARGE'&&e.sizeBudget.excessBytes===1&&e.sizeBudget.contributors[0].sceneId==='one'&&e.sizeBudget.contributors[0].name==='Synthetic a');
 assert.equal(story.title,'X');assert.equal(Story.fingerprint(story),fingerprint);
});
test('Deep source validation remains mandatory even if budget fits',()=>{
 const s=Scene.create();s.assets=[fake('c','not a valid Illustration')];assert.equal(Scene.sizeBudget(s).fits,true);assert.throws(()=>Scene.validate(s),/Illustration file is not valid JSON/);
 const audio=originalClip();audio.source={...audio.source,digest:'f'.repeat(64)};const t=timed();t.audio={version:1,...audio};assert.equal(Scene.sizeBudget(t).fits,true);assert.throws(()=>Scene.validate(t),/digest does not match/);
});

test('legacy asset-only deep inspect remains recoverable but cannot increase or save overbudget',()=>{
 const original=JSON.parse(payload()),make=(tag)=>{const copy={...original,qaPadding:{tag,fill:'"'.repeat(9*1024*1024)}};return Scene.resource(JSON.stringify(copy),'Legacy '+tag);};
 const a=make('A'),b=make('B');let legacy=Scene.create({title:'Legacy',width:320,height:180});
 legacy.assets=[a,b];legacy.elements=[{id:'one',assetId:a.id,name:'A',x:160,y:90,scale:.1,rotation:0,visible:true},{id:'two',assetId:b.id,name:'B',x:160,y:90,scale:.1,rotation:0,visible:true}];
 // Verify actual canonical valid Illustrations, not structural dummy data.
 Scene.validate(legacy);const budget=Scene.inspect(legacy).sizeBudget;
 assert.ok(Buffer.byteLength(a.payload)+Buffer.byteLength(b.payload)<=Scene.LIMITS.sceneBytes);
 assert.ok(!budget.fits);assert.throws(()=>Scene.serialize(legacy),e=>e.code==='PROJECT_TOO_LARGE');
 const Native=require('../studio/headless/scene_runtime.cjs'),timedLegacy={...legacy,timeline:{version:1,fps:30,durationFrames:60,clips:[{elementId:'one',startFrame:0,durationFrames:30},{elementId:'two',startFrame:30,durationFrames:30}]}};
 const options={profile:'full',targetWidth:320,targetHeight:180,safeChecks:[]};
 assert.equal(Native.execute({action:'scene_inspect',scene:timedLegacy}).result.sizeBudget.fits,false);
 assert.throws(()=>Native.execute({action:'scene_preflight',scene:timedLegacy,options}),e=>e.code==='PROJECT_TOO_LARGE'&&e.sizeBudget.excessBytes>0);
 assert.throws(()=>Scene.apply(legacy,{op:'rename',title:'Legacy more'}),e=>e.code==='PROJECT_TOO_LARGE'&&e.sizeBudget.usedBytes>budget.usedBytes);
 const reduced=Scene.apply(legacy,{op:'rename',title:'L'});assert.ok(Scene.sizeBudget(reduced).usedBytes<budget.usedBytes&&!Scene.sizeBudget(reduced).fits);
 assert.throws(()=>Scene.apply(reduced,{op:'removeUnusedAsset',assetId:b.id}),/in use/);
 const detached=Scene.apply(reduced,{op:'remove',id:'two'});assert.equal(detached.assets.length,2);assert.ok(!Scene.sizeBudget(detached).fits);
 const fixed=Scene.apply(detached,{op:'removeUnusedAsset',assetId:b.id});assert.ok(Scene.sizeBudget(fixed).fits);
 assert.equal(fixed.assets.length,1);assert.deepEqual(fixed.elements,detached.elements);
 const timedFixed={...fixed,timeline:{version:1,fps:30,durationFrames:30,clips:[{elementId:'one',startFrame:0,durationFrames:30}]}},checked=Native.execute({action:'scene_preflight',scene:timedFixed,options}).result;
 assert.equal(checked.ready,true);assert.equal(checked.frameCount,30);
 assert.equal(Scene.fingerprint(Scene.open(Scene.serialize(fixed))),Scene.fingerprint(fixed));assert.equal(legacy.elements.length,2);assert.equal(legacy.assets.length,2);
 // Undo restores the immutable prior snapshot, including the exact removed payload.
 assert.equal(detached.assets[1].payload,b.payload);assert.notEqual(Scene.fingerprint(fixed),Scene.fingerprint(detached));
});

test('removeUnusedAsset is explicit, stale and referenced guards, timing and other media unchanged',()=>{
 const a=Scene.resource(payload(),'Original'),b=Scene.resource(JSON.stringify({...JSON.parse(payload()),qaVariant:true}),'Other');
 let s=add(timed(),a,'one');s=Scene.apply(s,{op:'add',asset:b,id:'two'});
 assert.throws(()=>Scene.apply(s,{op:'removeUnusedAsset',assetId:a.id}),/in use/);
 assert.throws(()=>Scene.apply(s,{op:'removeUnusedAsset',assetId:'missing'}),/not found/);
 const beforeRemove=s;s=Scene.apply(s,{op:'remove',id:'two'});assert.equal(s.assets.length,2);
 const previous=Scene.fingerprint(s),budget=Scene.sizeBudget(s);
 assert.throws(()=>Scene.apply(s,{op:'removeUnusedAsset',assetId:b.id},{expected:Scene.fingerprint(beforeRemove)}),e=>e.code==='STALE_REVISION');
 const after=Scene.apply(s,{op:'removeUnusedAsset',assetId:b.id},{expected:previous});assert.equal(after.assets.length,1);
 assert.deepEqual(after.elements,s.elements);assert.deepEqual(after.timeline,s.timeline);
 assert.ok(Scene.sizeBudget(after).usedBytes<budget.usedBytes);assert.equal(Scene.fingerprint(s),previous);
 assert.equal(s.assets[1].payload,b.payload);assert.equal(Scene.fingerprint(Scene.open(Scene.serialize(after))),Scene.fingerprint(after));
});
