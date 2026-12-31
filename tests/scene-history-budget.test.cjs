'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const Scene=require('../studio/static/scene-document.js'),History=require('../studio/static/scene-history-budget.js'),C=require('../studio/herramientas/trazos-deterministas/src/canonical.js');
const original=JSON.parse(fs.readFileSync(path.join(__dirname,'../.work/public-cactus-generated.trazo'),'utf8'));
const resource=tag=>Scene.resource(JSON.stringify({...original,qaHistoryVariant:tag}),'QA '+tag);
const blank=()=>Scene.create({width:320,height:180});
const add=(s,a,id)=>Scene.apply(s,{op:'add',asset:a,id});
const entry=scene=>({scene,selection:scene.elements[0]?.id||null});
const payloadCost=(s,digest)=>Scene.sizeBudget(s).contributors.find(x=>x.digest===digest).bytes;
const preview=(width,height)=>({image:{naturalWidth:width,naturalHeight:height},url:'blob:qa'});
const source=a=>add(blank(),a,'a');
test('digest dedup and current decoded preview counted once across immutable snapshots',()=>{
 const a=resource('reuse'),s=source(a),copy=Scene.open(Scene.serialize(s)),changed=Scene.apply(s,{op:'rename',title:'Renamed'});
 const cache=new Map([[a.id,preview(400,200)]]),past=[entry(copy),entry(changed)],future=[entry(s)];
 const expected=payloadCost(s,a.digest)+400*200*4;
 const result=History.prune({current:s,past,future,cache,limitBytes:expected});
 assert.equal(result.estimatedBytes,expected);assert.equal(result.currentBytes,expected);assert.equal(result.trimmed,false);assert.deepEqual(result.past,past);assert.deepEqual(result.future,future);assert.equal(result.past[0],past[0]);assert.equal(cache.size,1);
});
test('audio digest duplicates across role/snapshot counted once, envelope still counts two',()=>{
 const s=Scene.apply(blank(),{op:'enableTimeline'}),raw=Buffer.alloc(6400),payload=raw.toString('base64');
 const source={name:'QA pulse',digest:C.sha256(raw),sampleRate:48000,channels:2,sampleCount:1600,format:'pcm-s16le',payload};
 const track={source,startFrame:0,trimStartFrame:0,durationFrames:1,gainPermille:600,muted:false};
 const one=Scene.apply(s,{op:'setAudioTrack',role:'voice',track}),two=Scene.apply(one,{op:'setAudioTrack',role:'music',track});
 assert.equal(Scene.sizeBudget(two).contributors.reduce((n,r)=>n+r.bytes,0),payload.length*2);
 const result=History.prune({current:two,past:[entry(one)],future:[],cache:new Map(),limitBytes:payload.length});
 assert.equal(result.estimatedBytes,payload.length);assert.equal(result.trimmed,false);
});
test('repeated real import/remove/cleanup cycles bound retained history and preserve current',()=>{
 const assets=Array.from({length:6},(_,i)=>resource('cycle '+i)),cache=new Map();
 let scene=blank(),past=[],future=[],trimmed=0,maxEstimate=0;
 const limitBytes=5*1024*1024;
 function mutate(operation){
  const previous=scene;past.push(entry(previous));future=[];scene=Scene.apply(scene,operation,{expected:Scene.fingerprint(scene)});
  const result=History.prune({current:scene,past,future,cache,limitBytes});
  assert.equal(result.effectiveLimitBytes,Math.max(limitBytes,result.currentBytes));assert.ok(result.estimatedBytes<=result.effectiveLimitBytes);
  assert.equal(previous.title,'Untitled scene');trimmed+=result.removedPast;maxEstimate=Math.max(maxEstimate,result.estimatedBytes);
  past=result.past;future=result.future;
  const keep=new Set([scene,...past.map(x=>x.scene),...future.map(x=>x.scene)].flatMap(x=>x.assets.map(a=>a.id)));
  for(const id of cache.keys())if(!keep.has(id))cache.delete(id);
 }
 for(const [i,a] of assets.entries()){
  cache.set(a.id,preview(512,512));mutate({op:'add',asset:a,id:'x'+i});
  assert.equal(scene.assets[0].digest,a.digest);assert.ok(cache.has(a.id));
  mutate({op:'remove',id:'x'+i});assert.equal(scene.assets.length,1);
  mutate({op:'removeUnusedAsset',assetId:a.id});assert.equal(scene.assets.length,0);
  // Latest undo restores the exact detached native asset, no silent data loss.
  assert.equal(past.at(-1).scene.assets[0].payload,a.payload);
 }
 assert.ok(trimmed>0);assert.ok(cache.size<assets.length);assert.ok(maxEstimate<=limitBytes);
});
test('oldest and metadata-only history behavior, current over cap preserved',()=>{
 const a=resource('current'),b=resource('old'),c=resource('redo');
 const current=source(a),old=source(b),redo=source(c),clone=Scene.apply(current,{op:'rename',title:'Same resources'});
 const cache=new Map([[a.id,preview(512,512)],[b.id,preview(512,512)],[c.id,preview(512,512)]]);
 const currentCost=payloadCost(current,a.digest)+512*512*4,past=[entry(old),entry(clone)],future=[entry(redo)];
 const r=History.prune({current,past,future,cache,limitBytes:1});
 assert.equal(r.effectiveLimitBytes,currentCost);assert.equal(r.estimatedBytes,currentCost);
 assert.equal(r.removedPast,1);assert.equal(r.removedFuture,1);assert.equal(r.past.length,1);assert.equal(r.past[0],past[1]);assert.equal(past.length,2);assert.equal(future.length,1);assert.equal(cache.size,3);
 assert.equal(current.assets[0].payload,a.payload);
 const metadata=Array.from({length:5},(_,i)=>entry(Scene.apply(current,{op:'rename',title:'Metadata '+i})));
 const r2=History.prune({current,past:metadata,future:[entry(redo)],cache,limitBytes:currentCost});
 assert.equal(r2.removedPast,0);assert.equal(r2.removedFuture,1);assert.deepEqual(r2.past,metadata);
});
test('unknown preview dimensions fall back to actual asset bounds, absent cache is unallocated',()=>{
 const a=resource('preview fallback'),s=source(a),raw=payloadCost(s,a.digest);
 const absent=History.prune({current:s,past:[],future:[],cache:new Map()});
 assert.equal(absent.currentBytes,raw);
 const unknown=History.prune({current:s,past:[],future:[],cache:new Map([[a.id,{image:{naturalWidth:0,naturalHeight:0}}]])});
 assert.equal(unknown.currentBytes,raw+a.width*a.height*4);
 const bitmap=History.prune({current:s,past:[],future:[],cache:new Map([[a.id,{image:{width:223,height:111}}]])});
 assert.equal(bitmap.currentBytes,raw+223*111*4);
 assert.throws(()=>History.prune({current:s,past:[],future:[],limitBytes:0}),/Invalid/);
});

test('oversized immediate undo is explicitly trimmed when current no longer owns its resource',()=>{
 const a=resource('large removed'),previous=source(a),current=blank(),cache=new Map([[a.id,preview(400,200)]]);
 const past=[entry(previous)];
 const result=History.prune({current,past,future:[],cache,limitBytes:512});
 assert.equal(result.currentBytes,0);assert.equal(result.estimatedBytes,0);assert.equal(result.trimmed,true);
 assert.equal(result.removedPast,1);assert.equal(result.past.length,0);assert.equal(past[0].scene.assets[0].payload,a.payload);
 assert.equal(cache.size,1); // pure helper; UI prunes cache after assigning returned histories
});
