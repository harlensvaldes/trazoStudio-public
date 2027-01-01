/* Automatic artist camera: stable clip identity encoded in ordinary native key IDs.
 * No alternate renderer or persisted schema. Every camera is still SceneCamera. */
(function(root,factory){const n=typeof module==='object'&&module.exports,api=factory(n?require('./scene-camera.js'):root.SceneCamera,n?require('./scene-composition.js'):root.SceneComposition,n?require('../herramientas/trazos-deterministas/src/canonical.js'):root.TrazosDeterministas.canonical,n?require('./scene-exit.js'):root.SceneExit);if(n)module.exports=api;else root.SceneCameraShots=api;})(globalThis,(Camera,Composition,Canonical,Exit)=>{
'use strict';
const fail=message=>{throw new Error(message);};
const same=(a,b)=>a.centerX===b.centerX&&a.centerY===b.centerY&&a.zoom===b.zoom;
const sorted=scene=>[...(scene.timeline?.clips||[])].sort((a,b)=>a.startFrame-b.startFrame);
const token=c=>Canonical.sha256(JSON.stringify([c.elementId,c.clipId||null])).slice(0,32);
const keyId=(c,mode,edge)=>'auto_'+mode+'_'+edge+'_'+token(c);
const match=/^auto_(fit|custom|fixed|full|same)_(start|end)_([a-f0-9]{32})$/;
function fit(scene,elementId){
  const e=scene.elements.find(x=>x.id===elementId),a=scene.assets.find(x=>x.id===e?.assetId);
  if(!e||!a)fail('Select an illustration to frame.');
  const {width:w,height:h}=scene.canvas,points=Composition.corners(e,a);
  const x0=Math.min(...points.map(p=>p.x)),x1=Math.max(...points.map(p=>p.x)),y0=Math.min(...points.map(p=>p.y)),y1=Math.max(...points.map(p=>p.y));
  const extent=Math.max((x1-x0)/w,(y1-y0)/h)/.88;
  return Camera.clamp((x0+x1)/(2*w),(y0+y1)/(2*h),1/extent);
}
function records(scene){
 const result=new Map(),keys=scene.camera?.keyframes||[];
 for(const c of sorted(scene)){
  const end=c.startFrame+c.durationFrames-1,a=keys.find(k=>k.frameIndex===c.startFrame&&match.test(k.id)),b=keys.find(k=>k.frameIndex===end&&match.test(k.id));
  const m=a?.id.match(match),n=b?.id.match(match);
  if(!m||!n||m[2]!=='start'||n[2]!=='end'||m[1]!==n[1]||m[3]!==token(c)||n[3]!==token(c)||!same(a,b))continue;
  result.set(token(c),{clip:c,mode:m[1],pose:{centerX:a.centerX,centerY:a.centerY,zoom:a.zoom}});
 }
 return result;
}
const OVERVIEW_START='auto_overview_start',OVERVIEW_END='auto_overview_end',OVERVIEW_MOVE=24,OVERVIEW_MIN_HOLD=30;
function overviewPlan(scene){
 const clips=sorted(scene),t=scene.timeline;
 if(!clips.length||!t)return {ready:false,reason:'Add drawing clips first.'};
 const drawEnd=Math.max(...clips.map(c=>c.startFrame+c.durationFrames)),available=t.durationFrames-drawEnd;
 const points=[],excluded=[],outside=[];
 const {width:w,height:h}=scene.canvas,last=t.durationFrames-1;
 for(const e of scene.elements){
  const asset=scene.assets.find(a=>a.id===e.assetId),schedule=Exit.schedule(e,t);
  const exitPose=e.exit&&schedule?Exit.evaluate(e,asset,scene.canvas,schedule,last):null;
  if(!e.visible||!schedule||exitPose?.opacity===0){excluded.push(e.name||e.id);continue;}
  const geometry=Composition.corners(e,asset);points.push(...geometry);
  if(geometry.some(p=>p.x<0||p.y<0||p.x>w||p.y>h))outside.push(e.name||e.id);
 }
 if(!points.length)return {ready:false,reason:'No illustration remains visible on the final frame.',excluded,outside};
 if(available<OVERVIEW_MOVE+OVERVIEW_MIN_HOLD)return {ready:false,reason:'Final overview needs at least '+((OVERVIEW_MOVE+OVERVIEW_MIN_HOLD)/30)+' s after drawing. Extend Scene duration explicitly; drawing and audio will not be moved.',available,excluded,outside};
 if(clips.length*2+2>Camera.MAX_KEYFRAMES)return {ready:false,reason:'Final overview exceeds the native camera key limit.',excluded,outside};
 const x0=Math.min(...points.map(p=>p.x)),x1=Math.max(...points.map(p=>p.x)),y0=Math.min(...points.map(p=>p.y)),y1=Math.max(...points.map(p=>p.y));
 const extent=Math.max((x1-x0)/w,(y1-y0)/h)/.88;
 const pose=outside.length?{...Camera.identity}:Camera.clamp((x0+x1)/(2*w),(y0+y1)/(2*h),1/extent);
 return {ready:true,pose,drawEnd,arrival:drawEnd-1+OVERVIEW_MOVE,last,moveFrames:OVERVIEW_MOVE,holdFrames:available-OVERVIEW_MOVE,excluded,outside};
}
function hasOverview(scene){
 const keys=scene.camera?.keyframes||[],a=keys.find(k=>k.id===OVERVIEW_START),b=keys.find(k=>k.id===OVERVIEW_END);
 if(!a||!b)return false;
 const p=overviewPlan(scene);return p.ready&&a.frameIndex===p.arrival&&b.frameIndex===p.last&&same(a,b)&&same(a,p.pose)&&a.easing==='smooth'&&b.easing==='smooth';
}
function owned(scene){
 const keys=scene.camera?.keyframes||[],r=records(scene),clips=sorted(scene),overview=hasOverview(scene);
 if(!keys.length||r.size*2+(overview?2:0)!==keys.length||r.size!==clips.length)return false;
 // A stale Headless/manual edit must not be reinterpreted as an automatic shot.
 // Verify derived fit/full/same pose and native easing as well as ID and timing.
 let previous=null;
 for(const c of clips){
  const record=r.get(token(c)),start=keys.find(k=>k.id===keyId(c,record.mode,'start')),end=keys.find(k=>k.id===keyId(c,record.mode,'end'));
  const gap=previous?c.startFrame-previous.end-1:0;
  if(start.easing!==(previous&&gap===0?'cut':'smooth')||end.easing!=='smooth')return false;
  const expected=record.mode==='fit'?fit(scene,c.elementId):record.mode==='full'?Camera.identity:record.mode==='same'?previous?.pose:record.pose;
  if(!expected||!same(expected,record.pose))return false;
  previous={pose:record.pose,end:c.startFrame+c.durationFrames-1};
 }
 return true;
}

function customPose(oldScene,next,record,c){
 const before=oldScene.elements.find(e=>e.id===record.clip.elementId),after=next.elements.find(e=>e.id===c.elementId);
 if(!before||!after)return record.pose;
 const w0=oldScene.canvas.width,h0=oldScene.canvas.height,w=next.canvas.width,h=next.canvas.height;
 if(before.x===after.x&&before.y===after.y&&before.scale===after.scale&&w0===w&&h0===h)return record.pose;
 const ratio=after.scale/before.scale,zoom=record.pose.zoom/ratio*Math.min(w/w0,h/h0);
 return Camera.clamp((after.x+(record.pose.centerX*w0-before.x)*ratio)/w,(after.y+(record.pose.centerY*h0-before.y)*ratio)/h,zoom);
}
function build(previous,next,override=null,overviewEnabled=hasOverview(previous)){
 const clips=sorted(next);if(!clips.length)return null;
 if(clips.length*2>Camera.MAX_KEYFRAMES)fail('Automatic framing supports at most 128 drawing clips with the current native camera limit. Switch to manual camera before adding more.');
 const old=records(previous),keys=[];let prior=null;
 for(const c of clips){
  let record=old.get(token(c));
  // Upgrade/split inherits the existing instance framing, not a random new crop.
  if(!record)record=[...old.values()].find(x=>x.clip.elementId===c.elementId&&c.startFrame>=x.clip.startFrame&&c.startFrame<x.clip.startFrame+x.clip.durationFrames)||[...old.values()].find(x=>x.clip.elementId===c.elementId);
  const change=override&&token(c)===token(override.clip)?override:null;
  let mode=change?.mode||record?.mode||'fit',pose;
  if(mode==='same'&&!prior)mode='fit';
  if(mode==='fit')pose=fit(next,c.elementId);
  else if(mode==='full')pose={...Camera.identity};
  else if(mode==='same')pose=prior.pose;
  else if((mode==='custom'||mode==='fixed')&&change?.pose)pose=Camera.clamp(change.pose.centerX,change.pose.centerY,change.pose.zoom);
  // Set camera captures an absolute normalized paper viewport. Unlike the
  // historical Custom mode it must never move when the illustration moves.
  else if(mode==='fixed'&&record)pose=record.pose;
  else if(mode==='custom'&&record)pose=customPose(previous,next,record,c);
  else fail('Custom or fixed framing requires a finite saved camera pose.');
  const gap=prior?c.startFrame-prior.end-1:0,end=c.startFrame+c.durationFrames-1;
  keys.push({id:keyId(c,mode,'start'),frameIndex:c.startFrame,...pose,easing:prior&&gap===0?'cut':'smooth'},{id:keyId(c,mode,'end'),frameIndex:end,...pose,easing:'smooth'});
  prior={pose,end};
 }
 if(overviewEnabled){
  const p=overviewPlan(next);
  if(!p.ready)fail(p.reason);
  keys.push({id:OVERVIEW_START,frameIndex:p.arrival,...p.pose,easing:'smooth'},{id:OVERVIEW_END,frameIndex:p.last,...p.pose,easing:'smooth'});
 }
 const camera={keyframes:keys};Camera.validate(camera,next.timeline.durationFrames);return camera;
}
function modeFor(scene,c){return records(scene).get(token(c))?.mode||'fit';}
function manual(camera){return camera?{keyframes:camera.keyframes.map((k,i)=>({...k,id:'manual_'+i+'_'+k.frameIndex}))}:null;}
return Object.freeze({fit,build,owned,modeFor,manual,token,overviewPlan,hasOverview});
});
