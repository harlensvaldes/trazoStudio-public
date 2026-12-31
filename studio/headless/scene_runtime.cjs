'use strict';
/* Scene A: official settled Illustration renders, composed through the shared Canvas contract. */
const Scene=require('../static/scene-document.js');
const Composition=require('../static/scene-composition.js');
const Entrance=require('../static/scene-entrance.js');
const Exit=require('../static/scene-exit.js');
const Subtitles=require('../static/scene-subtitles.js');
const Visual=require('./visual_runtime.cjs');
const Core=require('../static/scene-visual-core.js');
const {createCanvas,Image,GlobalFonts}=require('@napi-rs/canvas');
const {createHash}=require('node:crypto');
function preview(payload,size=null){
  const {project,width,height}=Scene.parseIllustration(payload),k=Math.min(1,1024/Math.max(width,height)),
    w=size?.width??Math.max(1,Math.round(width*k)),h=size?.height??Math.max(1,Math.round(height*k));
  const compiled=Visual.compile(project,project.editor.document,{profile:'playback',width:w,height:h,background:'transparent',hand:false});
  const result=Visual.render(compiled,{timeMs:compiled.plan.requestedDuration});
  return {data:result.data,width:w,height:h,sha256:result.sha256};
}
function execute(request){
  const {action,scene}=request;
  if(action==='scene_create'){
    const s=Scene.create(request.configuration);return {result:{scene:s,inspection:Scene.inspect(s)}};
  }
  if(action==='scene_asset_preview'){
    const a=Scene.resource(request.payload,request.name),{payload,...resource}=a;
    return {result:{resource,...preview(payload)}};
  }
  if(action==='scene_audio_waveform'){const Audio=require('../static/scene-audio.js');Audio.validateSource(request.source);return {result:Audio.waveform(request.source,request.options)};}
  Scene.validate(scene);
  if(action==='scene_inspect')return {result:Scene.inspect(scene)};
  if(action==='scene_preflight'){
    // Legacy asset-only dictionaries may remain inspectable/recoverable, but
    // a production MP4 must correspond to an admissible editable snapshot.
    Scene.assertWithinSize(scene);
    const Camera=require('../static/scene-camera.js'),Timeline=require('../static/scene-timeline.js'),Core=require('../static/scene-visual-core.js');
    const {profile,safeChecks,targetWidth,targetHeight,frameRange}=request.options,output=Core.dimensions(scene,profile),{width,height}=scene.canvas;
    const fail=message=>{throw Object.assign(Error(message),{code:'INVALID_INPUT'});};
    if(frameRange&&(!scene.timeline||!Number.isInteger(frameRange.startFrame)||!Number.isInteger(frameRange.endFrameExclusive)||frameRange.startFrame<0||frameRange.startFrame>=frameRange.endFrameExclusive||frameRange.endFrameExclusive>scene.timeline.durationFrames||frameRange.endFrameExclusive-frameRange.startFrame>450))fail('Invalid selected GIF source range.');
    const first=frameRange?.startFrame??0,last=frameRange?.endFrameExclusive??scene.timeline.durationFrames;
    const used=new Set(scene.elements.filter(e=>e.visible).map(e=>e.assetId));
    for(const asset of scene.assets){if(!used.has(asset.id))continue;const {project}=Scene.parseIllustration(asset.payload);Visual.readiness(project,project.editor.document);}
    const handAssets=require('../static/hand-assets.js'),handIds=[...new Set(scene.elements.filter(e=>e.visible&&e.hand).map(e=>e.hand.assetId))];
    for(const id of handIds)Visual.handBytes(handAssets.get(id));
    const assets=new Map(scene.assets.map(a=>[a.id,a])),elements=new Map(scene.elements.map(e=>[e.id,e])),checks=[],frameStates=new Map();
    const compiled=safeChecks.length?Timeline.compile(scene):null;
    function frameState(frameIndex){
      if(!frameStates.has(frameIndex)){
        const pose=Camera.evaluate(scene.camera,frameIndex),viewport=Camera.rect(pose,width,height),timed=compiled.evaluate(frameIndex),states=new Map(timed.items.map(item=>[item.elementId,item])),exits=new Map((timed.exitItems??[]).map(item=>[item.elementId,item]));
        frameStates.set(frameIndex,{pose,viewport,states,exits});
      }
      return frameStates.get(frameIndex);
    }
    for(const check of safeChecks){
      const element=elements.get(check.elementId);if(!element)fail('Unknown safe-frame element.');
      if(check.frameIndices.some(i=>i<first||i>=last))fail(frameRange?'Safe-frame index is outside the selected Scene timeline range.':'Safe-frame index is outside the Scene timeline.');
      const points=Composition.corners(element,assets.get(element.assetId)),samples=[],sampleSet=new Set(check.frameIndices);
      const margin=check.marginPercent/100,safeRect=check.safeRect??{left:margin,top:margin,right:1-margin,bottom:1-margin};
      const indices=check.allFrames?Array.from({length:last-first},(_,i)=>first+i):check.frameIndices;
      let failedFrameCount=0,firstFailure=null;
      for(const frameIndex of indices){
        const {pose,viewport,states,exits}=frameState(frameIndex),item=states.get(element.id),
          entrance=item?Entrance.evaluate(element,assets.get(element.assetId),scene.canvas,item):null,
          exit=Exit.evaluate(element,assets.get(element.assetId),scene.canvas,exits.get(element.id),frameIndex),motion=entrance??exit,
          currentPoints=motion?Composition.corners({...element,x:motion.x,y:motion.y,scale:motion.scale},assets.get(element.assetId)):points,
          projected=currentPoints.map(p=>({x:(p.x-viewport.x)/viewport.width,y:(p.y-viewport.y)/viewport.height}));
        const bounds={left:Math.min(...projected.map(p=>p.x)),right:Math.max(...projected.map(p=>p.x)),top:Math.min(...projected.map(p=>p.y)),bottom:Math.max(...projected.map(p=>p.y))};
        const inside=bounds.left>=safeRect.left-1e-10&&bounds.top>=safeRect.top-1e-10&&bounds.right<=safeRect.right+1e-10&&bounds.bottom<=safeRect.bottom+1e-10;
        const sample={frameIndex,camera:pose,viewport,bounds,inside,visible:element.visible,drawingState:item?.state??'pending',...(entrance?{entrance}:{}),...(exit?{exit,effectiveVisible:element.visible&&exit.opacity>0}:{})};
        if(!inside||!element.visible||exit&&exit.opacity===0){failedFrameCount++;if(firstFailure===null)firstFailure=sample;}
        if(sampleSet.has(frameIndex))samples.push(sample);
      }
      const verdict=check.intent==='intentionalCrop'?'NOT_APPLICABLE':failedFrameCount===0?'PASS':check.strict?'FAIL':'REVIEW';
      checks.push({elementId:element.id,marginPercent:check.safeRect?null:check.marginPercent,safeRect,allFrames:check.allFrames,intent:check.intent,strict:check.strict,reason:check.reason??null,verdict,
        checkedFrameCount:indices.length,failedFrameCount,firstFailure,samples});
    }
    let subtitlePreflight=null;
    if(scene.subtitles){
      if(!GlobalFonts.has('Arial'))fail('Arial font is required for native subtitles.');
      const subtitleCanvas=createCanvas(output.width,output.height);
      try{subtitlePreflight=Subtitles.preflight(subtitleCanvas.getContext('2d'),frameRange?{...scene.subtitles,cues:scene.subtitles.cues.filter(c=>c.startFrame<last&&c.endFrame>first)}:scene.subtitles);}
      finally{subtitleCanvas.width=subtitleCanvas.height=1;}
    }
    const formatMatch=targetWidth==null||(targetWidth===output.width&&targetHeight===output.height);
    return {result:{fingerprint:Scene.fingerprint(scene),profile,output,frameCount:scene.timeline.durationFrames,fps:scene.timeline.fps,
      ...(frameRange?{frameRange}:{}),camera:scene.camera?'validated':'identity',nativeAssets:'ready',validatedVisibleAssets:used.size,...(handIds.length?{nativeHandAssets:handIds.map(id=>({id,sha256:handAssets.get(id).sha256}))}:{}),formatMatch,checks,...(subtitlePreflight?{subtitleChecks:subtitlePreflight.checks}:{}),ready:formatMatch&&!checks.some(c=>c.verdict==='FAIL')&&(!subtitlePreflight||subtitlePreflight.ready),
      scope:'Exact structural and requested-frame conservative asset-rectangle geometry only (all frames when explicitly selected). Not a pixel-content, occlusion, text-legibility or artistic certification.'+(subtitlePreflight?' Subtitle checks use actual Canvas layout at the selected output dimensions; no pixel-content or occlusion certification.':''),
      visualEvidence:frameRange?'Selected-range native structural, geometry and subtitle check; inspect and decode actual GIF at sampled frames.':'Request official scene_timeline_frame at specified frames and inspect the PNG, SHA and evaluation; decode the resulting MP4 for final acceptance.'}};
  }
  if(action==='scene_timeline_inventory')return {result:require('../static/scene-timeline.js').inventory(scene,request.elementId)};
  if(action==='scene_timeline_zone_plan')return {result:require('../static/scene-timeline.js').planZoneSplit(scene.timeline,scene.elements,scene.assets,{clipId:request.clipId})};
  if(action==='scene_timeline_merge_plan')return {result:require('../static/scene-timeline.js').planMerge(scene.timeline,scene.elements,scene.assets,{clipId:request.clipId,otherClipId:request.otherClipId,label:request.label})};
  if(action==='scene_timeline_zone_fit_plan')return {result:require('../static/scene-timeline.js').planZoneFit(scene.timeline,scene.elements,scene.assets,{clipId:request.clipId})};
  if(action==='scene_timeline_reorder_plan')return {result:require('../static/scene-timeline.js').planReorderParts(scene.timeline,scene.elements,scene.assets,{clipIds:request.clipIds})};
  if(action==='scene_apply'){
    if(request.operation?.op==='add'){
      const imported=Scene.parseIllustration(request.operation.asset?.payload);
      Visual.readiness(imported.project,imported.project.editor.document);
    }
    const next=Scene.apply(scene,request.operation,{expected:request.expected});
    // Serialization is the same public persistence gate in both entry points.
    Scene.serialize(next);
    return {result:{scene:next,inspection:Scene.inspect(next)}};
  }
  if(action==='scene_render'){
    const {width,height}=scene.canvas,canvas=createCanvas(width,height),images=new Map(),assets=new Map(scene.assets.map(a=>[a.id,a]));
    try{
      for(const e of scene.elements){
        if(!e.visible||images.has(e.assetId))continue;
        const asset=assets.get(e.assetId),size=Core.resourceDimensionsForScene(scene,asset,width,height,{adaptive:true,includeCamera:false});
        const p=preview(asset.payload,size),image=new Image();image.src=Buffer.from(p.data,'base64');images.set(e.assetId,image);
      }
      Composition.draw(canvas.getContext('2d'),scene,images);
      const png=canvas.toBuffer('image/png');return {result:{data:png.toString('base64'),width,height,sha256:createHash('sha256').update(png).digest('hex'),
        fingerprint:Scene.fingerprint(scene),backend:'@napi-rs/canvas',profile:'scene-composition-preview'}};
    }finally{images.clear();canvas.width=canvas.height=1;}
  }
  throw Object.assign(Error('Unsupported Scene operation.'),{code:'INVALID_INPUT'});
}
module.exports={execute,preview};
