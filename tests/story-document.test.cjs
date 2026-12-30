'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const Story=require('../studio/static/story-document.js'),Timeline=require('../studio/static/story-timeline.js'),Scene=require('../studio/static/scene-document.js');
const timed=(title='Scene',durationFrames=30,width=320,height=180)=>({...Scene.create({title,width,height}),timeline:{version:1,fps:30,durationFrames,clips:[]}});
const make=()=>Story.create({title:'Historia con acentos',width:320,height:180});
const add=(s,id,scene)=>Story.apply(s,{op:'addScene',id,scene},{expected:Story.fingerprint(s)});
const fade=(s,id,n)=>Story.apply(s,{op:'setTransition',id,transition:{mode:'fade-black',durationFrames:n}});
const err=(code,fn)=>assert.throws(fn,e=>e.code===code);
test('Story preserves nested editable Scenes, UTF-8 bytes, fingerprints and order',()=>{
 const a=timed('Árbol 🦕',30),b=timed('Luna',120),aBytes=Scene.serialize(a),bBytes=Scene.serialize(b);let s=add(add(make(),'a',a),'b',b);
 assert.equal(s.scenes[0].scene,a);assert.equal(s.scenes[1].scene,b);assert.equal(Story.serializedBytes(s),Buffer.byteLength(Story.serialize(s),'utf8'));
 const f=Story.fingerprint(s),opened=Story.open(Story.serialize(s));assert.equal(Story.fingerprint(opened),f);assert.equal(Scene.serialize(opened.scenes[0].scene),aBytes);assert.equal(Scene.serialize(opened.scenes[1].scene),bBytes);
 const moved=Story.apply(s,{op:'reorderScenes',ids:['b','a']},{expected:f});assert.notEqual(Story.fingerprint(moved),f);assert.equal(Scene.serialize(moved.scenes[1].scene),aBytes);assert.equal(s.scenes[0].id,'a');
 assert.equal(Story.inspect(moved).durationFrames,150);assert.equal(Story.inspect(moved).serializedBytes,Buffer.byteLength(Story.serialize(moved),'utf8'));
});
test('Story rejects stale, incompatible, invalid and oversized operations atomically',()=>{
 let s=add(make(),'a',timed()),f=Story.fingerprint(s);
 err('INVALID_INPUT',()=>add(s,'a',timed()));err('INVALID_INPUT',()=>add(s,'b',timed('Wide',30,640,180)));err('INVALID_INPUT',()=>add(s,'b',Scene.create({width:320,height:180})));
 err('FRAME_LIMIT',()=>add(s,'b',timed('Long',601)));err('STALE_REVISION',()=>Story.apply(s,{op:'rename',title:'New'},{expected:'0'.repeat(64)}));err('INVALID_INPUT',()=>Story.apply(s,{op:'setCanvas',canvas:{width:640,height:180}}));err('INVALID_INPUT',()=>Story.apply(s,{op:'reorderScenes',ids:['x']}));
 assert.equal(Story.fingerprint(s),f);assert.equal(Story.apply(s,{op:'setTransition',id:'a',transition:null}),s);assert.equal(Story.apply(make(),{op:'setCanvas',canvas:{width:180,height:320}}).canvas.width,180);
 let many=make();for(let i=0;i<15;i++)many=add(many,'id'+i,timed('Bound',600));assert.equal(Story.inspect(many).durationFrames,9000);err('FRAME_LIMIT',()=>add(many,'more',timed()));
 let max=make();for(let i=0;i<24;i++)max=add(max,'id'+i,timed());err('INVALID_PROJECT',()=>add(max,'more',timed()));
});
test('Nonoverlapping fade exact integer boundaries and reverse seek',()=>{
 const s=fade(fade(add(add(add(make(),'a',timed()),'b',timed()),'c',timed()),'b',5),'c',6),plan=Timeline.compile(s);
 assert.equal(plan.count,90);assert.equal(plan.fps,30);assert.deepEqual(plan.segments.map(x=>[x.startFrame,x.endFrame]),[[0,30],[30,60],[60,90]]);
 for(const [index,id,local,alpha,phase] of [[0,'a',0,0,null],[24,'a',24,0,null],[25,'a',25,0,'outgoing'],[27,'a',27,.5,'outgoing'],[29,'a',29,1,'outgoing'],[30,'b',0,1,'incoming'],[34,'b',4,0,'incoming'],[35,'b',5,0,null],[54,'b',24,0,'outgoing'],[59,'b',29,1,'outgoing'],[60,'c',0,1,'incoming'],[65,'c',5,0,'incoming'],[89,'c',29,0,null]]){const v=plan.evaluate(index);assert.deepEqual([v.sceneId,v.localFrame,v.fadeAlpha,v.transitionPhase],[id,local,alpha,phase]);}
 assert.deepEqual(plan.evaluate(30),Timeline.evaluate(s,30));plan.evaluate(89);assert.equal(plan.evaluate(27).fadeAlpha,.5);err('INVALID_INPUT',()=>plan.evaluate(-1));err('INVALID_INPUT',()=>plan.evaluate(90));err('INVALID_INPUT',()=>Timeline.compile(make()).evaluate(0));err('INVALID_INPUT',()=>fade(s,'a',5));err('INVALID_INPUT',()=>fade(s,'b',25));
 err('INVALID_INPUT',()=>Story.apply(s,{op:'removeScene',id:'a'}));err('INVALID_INPUT',()=>Story.apply(s,{op:'reorderScenes',ids:['b','a','c']}));const cut=Story.apply(s,{op:'setTransition',id:'b',transition:null});assert.equal(Timeline.evaluate(cut,30).fadeAlpha,0);assert.equal(Story.apply(cut,{op:'removeScene',id:'a'}).scenes[0].id,'b');
});
