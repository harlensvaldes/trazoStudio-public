'use strict';
/* Story orchestrates native Scene preparations in temporal order. A CUT returns
   the original native Scene PNG byte-for-byte; fade changes only the completed
   composite, using the same Canvas overlay helper as Studio. */
const Story=require('../static/story-document.js');
const Timeline=require('../static/story-timeline.js');
const Transition=require('../static/story-transition-render.js');
const Scene=require('../static/scene-document.js');
const Audio=require('../static/scene-audio.js');
const Core=require('../static/scene-visual-core.js');
const NativeScene=require('./scene_runtime.cjs');
const NativeFrames=require('./scene_timeline_runtime.cjs');
const {validateEncoding,encodeFinal}=require('./video_frame_png.cjs');
const {createCanvas,Image}=require('@napi-rs/canvas');
const {createHash}=require('node:crypto');
const fail=(message,code='INVALID_INPUT')=>{throw Object.assign(Error(message),{code});};
function dimensions(story,profile){if(!story.scenes.length)fail('Add at least one Scene before playing the Story.');return Core.dimensions(story.scenes[0].scene,profile);}
function prepare(story,{profile='preview'}={}){
  Story.validate(story);const {width,height}=dimensions(story,profile),timeline=Timeline.compile(story),count=timeline.count,fps=timeline.fps,fingerprint=Story.fingerprint(story);
  const segments=timeline.segments.map((seg,i)=>({...seg,sceneFingerprint:Scene.fingerprint(story.scenes[i].scene)}));
  const audioPlans=story.scenes.map(({scene})=>!scene.audio?null:scene.audio.version===1?Audio.sampleRange(scene.audio,scene.timeline.durationFrames):Audio.mixPlan(scene.audio,scene.timeline.durationFrames));
  let active=null,overlay=null,bridgeCache=null,disposed=false;
  function releaseActive(){if(active){const p=active.prepared;active=null;p.dispose();}}
  function ensureScene(index){
    if(active?.index!==index){
      // Never retain two live native Scene/Illustration raster preparations.
      releaseActive();const prepared=NativeFrames.prepare(story.scenes[index].scene,{profile});
      if(prepared.width!==width||prepared.height!==height||prepared.fps!==fps||prepared.count!==segments[index].durationFrames||prepared.fingerprint!==segments[index].sceneFingerprint){prepared.dispose();fail('The native Scene preparation does not match the Story plan.','INVALID_RESULT');}
      active={index,prepared};
    }
    return active.prepared;
  }
  function nativeFrame(sceneIndex,localFrame,frameEncoding){
    const p=ensureScene(sceneIndex),native=p.frame(localFrame,frameEncoding);
    if(native.fingerprint!==segments[sceneIndex].sceneFingerprint||native.width!==width||native.height!==height||native.evaluation.frameIndex!==localFrame||native.evaluation.fps!==fps)fail('The native Scene frame does not match the Story plan.','INVALID_RESULT');
    return native;
  }
  function imageFor(native){
    const image=new Image();image.src=Buffer.from(native.data,'base64');
    if(image.width!==width||image.height!==height)fail('The Scene image does not match the Story dimensions.','INVALID_RESULT');
    return image;
  }
  function clearBridge(){if(bridgeCache&&overlay){overlay.width=overlay.height=1;overlay=null;}bridgeCache=null;}
  function getBridge(mapping){
    if(bridgeCache?.startFrame===mapping.startFrame)return bridgeCache;
    clearBridge();
    if(overlay){overlay.width=overlay.height=1;overlay=null;}
    // Captures are opaque native frame rasters, not two prepared Scene renderers.
    // Always release the active Scene before composing the inserted transition.
    let from,to;
    try{
      const a=nativeFrame(mapping.fromSceneIndex,mapping.fromLocalFrame);
      from={image:imageFor(a),evaluation:a.evaluation,fingerprint:a.fingerprint};
      releaseActive();
      const b=nativeFrame(mapping.toSceneIndex,mapping.toLocalFrame);
      to={image:imageFor(b),evaluation:b.evaluation,fingerprint:b.fingerprint};
    }finally{releaseActive();}
    bridgeCache={startFrame:mapping.startFrame,from,to};
    return bridgeCache;
  }
  function frame(index,frameEncoding){
    validateEncoding(frameEncoding);
    if(disposed)fail('The prepared Story is no longer available.');
    const started=performance.now(),mapping=timeline.evaluate(index);
    if(mapping.kind==='transition'){
      const {from,to}=getBridge(mapping);
      if(!overlay)overlay=createCanvas(width,height);
      Transition.drawBridge(overlay.getContext('2d'),width,height,from.image,to.image,mapping.mode,mapping.progress);
      const png=encodeFinal(overlay,frameEncoding),memory=process.memoryUsage();
      return {data:png.toString('base64'),sha256:createHash('sha256').update(png).digest('hex'),width,height,fingerprint,profile,
        ...(frameEncoding?{pngEncoding:frameEncoding}:{}),backend:'@napi-rs/canvas',
        evaluation:{...mapping,durationFrames:count,fromSceneFingerprint:from.fingerprint,toSceneFingerprint:to.fingerprint,fromScene:from.evaluation,toScene:to.evaluation},
        renderMs:performance.now()-started,memory:{rssBytes:memory.rss,heapUsedBytes:memory.heapUsed}};
    }
    clearBridge();
    const native=nativeFrame(mapping.sceneIndex,mapping.localFrame,frameEncoding);
    let {data,sha256}=native;
    if(mapping.fadeAlpha>0){
      if(!overlay)overlay=createCanvas(width,height);
      const image=imageFor(native),ctx=overlay.getContext('2d');ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);ctx.drawImage(image,0,0);
      Timeline.applyFade(ctx,width,height,mapping.fadeAlpha);
      const png=encodeFinal(overlay,frameEncoding);data=png.toString('base64');sha256=createHash('sha256').update(png).digest('hex');
    }
    return {...native,data,sha256,fingerprint,evaluation:{...mapping,durationFrames:count,sceneFingerprint:native.fingerprint,scene:native.evaluation},renderMs:performance.now()-started};
  }
  function dispose(){if(disposed)return;disposed=true;try{releaseActive();clearBridge();}finally{if(overlay){overlay.width=overlay.height=1;overlay=null;}}}
  return {frame,dispose,width,height,count,fps,fingerprint,profile,segments,audioPlans,...(timeline.bridges?.length?{bridges:timeline.bridges}:{})};
}
function frame(story,{frameIndex,profile='preview'}={}){const p=prepare(story,{profile});try{return p.frame(frameIndex);}finally{p.dispose();}}
function preflight(story,options){
  Story.validate(story);const {profile,targetWidth,targetHeight,sceneChecks=[],frameRange}=options,output=dimensions(story,profile),timeline=Timeline.compile(story),groups=new Map(),ids=new Set(story.scenes.map(s=>s.id));
  for(const item of sceneChecks){if(!ids.has(item.sceneId)||groups.has(item.sceneId))fail('Unknown or repeated Story safe-check scene ID.');if(!Array.isArray(item.safeChecks)||item.safeChecks.length>12)fail('A Story Scene permits up to 12 safe checks.');groups.set(item.sceneId,item.safeChecks);}
  if(frameRange&&(!Number.isInteger(frameRange.startFrame)||!Number.isInteger(frameRange.endFrameExclusive)||frameRange.startFrame<0||frameRange.startFrame>=frameRange.endFrameExclusive||frameRange.endFrameExclusive>timeline.count||frameRange.endFrameExclusive-frameRange.startFrame>450))fail('Invalid selected GIF source range.');
  const formatMatch=targetWidth==null?targetHeight==null:targetWidth===output.width&&targetHeight===output.height;
  const bridges=(timeline.bridges??[]).map(b=>({...b,...(frameRange?{selected:b.startFrame<frameRange.endFrameExclusive&&b.endFrame>frameRange.startFrame}:{})}));
  const scenes=story.scenes.map(({id,scene},i)=>{
    const {startFrame,endFrame,durationFrames}=timeline.segments[i];
    let localRange=frameRange?{startFrame:Math.max(startFrame,frameRange.startFrame)-startFrame,endFrameExclusive:Math.min(endFrame,frameRange.endFrameExclusive)-startFrame}:null;
    if(localRange){
      // A GIF entirely inside an inserted transition still depends on both
      // endpoint frames (including native subtitle layout and safe checks).
      for(const b of bridges)if(b.selected&&(b.fromSceneIndex===i||b.toSceneIndex===i)){
        const frame=b.fromSceneIndex===i?b.fromLocalFrame:b.toLocalFrame;
        localRange=localRange.startFrame<localRange.endFrameExclusive
          ?{startFrame:Math.min(localRange.startFrame,frame),endFrameExclusive:Math.max(localRange.endFrameExclusive,frame+1)}
          :{startFrame:frame,endFrameExclusive:frame+1};
      }
    }
    if(localRange&&localRange.startFrame>=localRange.endFrameExclusive){if(groups.has(id))fail('Safe checks refer to a Scene outside the selected GIF range.');return {sceneId:id,sceneIndex:i,startFrame,endFrame,durationFrames,sceneFingerprint:Scene.fingerprint(scene),selected:false};}
    const value=NativeScene.execute({action:'scene_preflight',scene,options:{profile,targetWidth,targetHeight,safeChecks:groups.get(id)??[],...(localRange?{frameRange:localRange}:{})}}).result;
    if(value.frameCount!==durationFrames||value.fps!==timeline.fps||value.output.width!==output.width||value.output.height!==output.height)fail('Native Scene preflight does not match Story timing or dimensions.','INVALID_RESULT');
    const globalSample=sample=>sample?{...sample,globalFrameIndex:startFrame+sample.frameIndex}:null;
    const checks=value.checks.map(check=>({...check,firstFailure:globalSample(check.firstFailure),samples:check.samples.map(globalSample)}));
    const preflight={...value,checks,...(value.subtitleChecks?{subtitleChecks:value.subtitleChecks.map(c=>({...c,globalStartFrame:startFrame+c.startFrame,globalEndFrame:startFrame+c.endFrame}))}:{})};
    return {sceneId:id,sceneIndex:i,startFrame,endFrame,durationFrames,preflight,...(frameRange?{sceneFingerprint:value.fingerprint,selected:true}:{})};
  });
  return {fingerprint:Story.fingerprint(story),profile,output,frameCount:timeline.count,fps:timeline.fps,formatMatch,scenes,...(bridges.length?{bridges}:{}),...(frameRange?{frameRange}:{}),ready:formatMatch&&scenes.every(s=>s.selected===false||s.preflight.ready),
    scope:'Native per-Scene structural, requested geometry and subtitle layout checks at the actual target dimensions. Story fade is visual-only and does not change geometry, timing or audio. Not an artistic, pixel-content, occlusion or text-legibility certification.'+(bridges.length?' Inserted transitions use checked Scene endpoints, with explicit additional duration and silent audio; push intentionally translates/clips the full endpoint raster at its canvas edge. No in-transition safe geometry certificate.':''),
    visualEvidence:frameRange?'Selected-range native per-Scene checks; inspect and decode actual GIF at sampled global frames.':'Request story_timeline_frame at specified global frames; inspect PNG SHA, local Scene fingerprint and frame evaluation. Decode the native MP4 for final acceptance.'};
}
function execute(request){
  const {action,story}=request;
  if(action==='story_create'){const next=Story.create(request.configuration);return {result:{story:next,inspection:Story.inspect(next)}};}
  if(action==='story_inspect'){Story.validate(story);return {result:Story.inspect(story)};}
  if(action==='story_apply'){Story.validate(story);const next=Story.apply(story,request.operation,{expected:request.expected});Story.serialize(next);return {result:{story:next,inspection:Story.inspect(next)}};}
  if(action==='story_timeline_frame')return {result:frame(story,{frameIndex:request.frameIndex,profile:request.profile})};
  if(action==='story_preflight')return {result:preflight(story,request.options)};
  fail('Unsupported Story operation.');
}
module.exports={prepare,frame,preflight,execute,dimensions};
