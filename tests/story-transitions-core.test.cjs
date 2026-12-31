'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Story=require('../studio/static/story-document.js'),Timeline=require('../studio/static/story-timeline.js'),Scene=require('../studio/static/scene-document.js');
const timed=(title='Scene',durationFrames=30)=>({...Scene.create({title,width:320,height:180}),timeline:{version:1,fps:30,durationFrames,clips:[]}});
const make=()=>Story.create({title:'Transitions',width:320,height:180});
const apply=(s,o)=>Story.apply(s,o,{expected:Story.fingerprint(s)});
const add=(s,id,n=30)=>apply(s,{op:'addScene',id,scene:timed(id,n)});
const set=(s,id,transition)=>apply(s,{op:'setTransition',id,transition});
const bridge=(mode,n=15)=>({mode,durationFrames:n,placement:'between'});
const invalid=(fn,code='INVALID_INPUT')=>assert.throws(fn,e=>e.code===code);
test('all seven explicit modes add exactly N source-preserving bridge frames with deterministic mapping',()=>{
 const s=add(add(make(),'a'),'b'),prior=Story.serialize(s),sceneBytes=s.scenes.map(x=>Scene.serialize(x.scene));
 assert.deepEqual(Story.BRIDGE_MODES,['fade-black','fade-white','crossfade','push-left','push-right','push-up','push-down']);
 for(const mode of Story.BRIDGE_MODES){const next=set(s,'b',bridge(mode)),p=Timeline.compile(next);assert.equal(p.count,75);assert.equal(Story.durationFrames(next),75);assert.equal(Story.inspect(next).durationFrames,75);
  assert.deepEqual(p.segments.map(x=>[x.sceneId,x.startFrame,x.endFrame,x.durationFrames]),[['a',0,30,30],['b',45,75,30]]);
  const b={mode,startFrame:30,endFrame:45,durationFrames:15,fromSceneId:'a',fromSceneIndex:0,fromLocalFrame:29,toSceneId:'b',toSceneIndex:1,toLocalFrame:0};assert.deepEqual(p.bridges,[b]);
  assert.deepEqual(p.intervals.map(x=>x.kind),['scene','transition','scene']);assert(Object.isFrozen(p.intervals)&&Object.isFrozen(p.bridges[0]));
  assert.deepEqual(p.evaluate(29),{frameIndex:29,fps:30,sceneId:'a',sceneIndex:0,sceneStartFrame:0,sceneDurationFrames:30,localFrame:29,fadeAlpha:0,transitionPhase:null});
  const {durationFrames,...fields}=b;for(let i=0;i<15;i++)assert.deepEqual(p.evaluate(30+i),{kind:'transition',frameIndex:30+i,fps:30,...fields,transitionDurationFrames:15,offset:i,progress:(i+1)/16});
  assert.deepEqual(p.evaluate(45),{frameIndex:45,fps:30,sceneId:'b',sceneIndex:1,sceneStartFrame:45,sceneDurationFrames:30,localFrame:0,fadeAlpha:0,transitionPhase:null});
  assert.deepEqual(p.evaluate(37),Timeline.evaluate(next,37));assert.equal(p.evaluate(37).progress,.5);assert.equal(Story.serialize(Story.open(Story.serialize(next))),Story.serialize(next));assert.deepEqual(next.scenes.map(x=>Scene.serialize(x.scene)),sceneBytes);assert.equal(Story.serialize(set(next,'b',null)),prior);
 }assert.equal(Story.serialize(s),prior);
});
test('mixed legacy fade and inserted bridge preserve legacy local alpha and total offsets',()=>{
 const base=add(add(add(make(),'a'),'b'),'c'),legacy=set(base,'b',{mode:'fade-black',durationFrames:5}),s=set(legacy,'c',bridge('crossfade',2)),p=Timeline.compile(s);
 assert.equal(Story.durationFrames(s),92);assert.equal(p.evaluate(29).fadeAlpha,1);assert.equal(p.evaluate(30).fadeAlpha,1);assert.equal(p.evaluate(34).fadeAlpha,0);assert.equal(p.evaluate(59).localFrame,29);assert.equal(p.evaluate(59).fadeAlpha,0);assert.equal(p.evaluate(60).progress,1/3);assert.equal(p.evaluate(61).progress,2/3);assert.equal(p.evaluate(62).localFrame,0);assert.equal(p.evaluate(91).localFrame,29);
 assert.deepEqual(p.evaluate(30),Timeline.compile(legacy).evaluate(30));assert.equal(Story.serialize(set(s,'c',null)),Story.serialize(legacy));
});
test('new placement is explicit and invalid first, reorder, duration and total cap reject atomically',()=>{
 const s=add(add(make(),'a'),'b'),fp=Story.fingerprint(s);for(const t of [{mode:'crossfade',durationFrames:15},{mode:'fade-black',durationFrames:15,placement:null},{mode:'bogus',durationFrames:15,placement:'between'},bridge('push-right',1),bridge('push-right',301),bridge('push-up',2.5),{...bridge('fade-white'),extra:true}])invalid(()=>set(s,'b',t));
 invalid(()=>set(s,'a',bridge('fade-white')));invalid(()=>Story.apply(s,{op:'setTransition',id:'b',transition:bridge('fade-white')},{expected:'0'.repeat(64)}),'STALE_REVISION');assert.equal(Story.fingerprint(s),fp);
 const t=set(s,'b',bridge('push-left',300));invalid(()=>apply(t,{op:'reorderScenes',ids:['b','a']}));invalid(()=>apply(t,{op:'removeScene',id:'a'}));assert.equal(Story.durationFrames(t),360);
 let max=make();for(let i=0;i<15;i++)max=add(max,'id'+i,600);assert.equal(Story.durationFrames(max),9000);invalid(()=>set(max,'id1',bridge('crossfade',2)),'FRAME_LIMIT');assert.equal(Story.durationFrames(max),9000);
 const near=apply(max,{op:'replaceScene',id:'id14',scene:timed('short',598)}),exact=set(near,'id1',bridge('crossfade',2));assert.equal(Story.durationFrames(exact),9000);
 invalid(()=>set(exact,'id1',bridge('crossfade',3)),'FRAME_LIMIT');
 invalid(()=>apply(exact,{op:'replaceScene',id:'id14',scene:timed('too much',599)}),'FRAME_LIMIT');
});