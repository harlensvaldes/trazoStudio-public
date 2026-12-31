/* Native Scene clip preparation shared by browser playback and Headless. */
(function(root,factory){const node=typeof module==='object'&&module.exports,api=factory(node?require('./editor-document.js'):root.EditorDocument,node?require('./animation-timeline.js'):root.AnimationTimeline);if(node)module.exports=api;else root.SceneVisualCore=api;})(globalThis,(Editor,AnimationTimeline)=>{
'use strict';
const FPS=30,ASSET_EDGE=1024,PREVIEW_EDGE=640,INK=Object.freeze({ink:true,color:false,shadows:false});
const fail=(message,code='INVALID_PROJECT')=>{throw Object.assign(new Error(message),{code});};
function dimensions(scene,profile){if(profile==='full')return {width:scene.canvas.width,height:scene.canvas.height};if(profile!=='preview')fail('Unsupported Scene profile.','INVALID_INPUT');const k=Math.min(1,PREVIEW_EDGE/Math.max(scene.canvas.width,scene.canvas.height));return {width:Math.max(2,2*Math.floor(scene.canvas.width*k/2)),height:Math.max(2,2*Math.floor(scene.canvas.height*k/2))};}
function resourceDimensions(asset){const k=Math.min(1,ASSET_EDGE/Math.max(asset.width,asset.height));return {width:Math.max(1,Math.round(asset.width*k)),height:Math.max(1,Math.round(asset.height*k))};}
// Same native resource resolution policy for browser/Headless camera playback.
// A fixed maximum projected footprint keeps seek/cache results deterministic;
// source geometry is rendered at useful resolution rather than cropping a
// low-resolution Scene image. Preserve old base resource for the legacy
// preview, but full output and adaptive local playback resolve the actual
// projected source footprint even at an identity camera. Static composition
// uses the same policy with no temporal camera.
function resourceDimensionsForScene(scene,asset,width,height,{adaptive=false,includeCamera=true}={}){
  const base=resourceDimensions(asset),baseEdge=Math.max(base.width,base.height),sourceEdge=Math.max(asset.width,asset.height),
    maxZoom=includeCamera&&scene.camera?Math.max(...scene.camera.keyframes.map(k=>k.zoom)):1;
  if(!adaptive&&maxZoom===1)return base;
  const scales=scene.elements.filter(e=>e.visible&&e.assetId===asset.id).map(e=>e.scale);
  if(!scales.length)return base;
  const outputScale=Math.min(width/scene.canvas.width,height/scene.canvas.height),displayEdge=Math.min(1920,sourceEdge,Math.ceil(sourceEdge*Math.max(...scales)*outputScale*maxZoom));
  if(displayEdge<=baseEdge)return base;
  const pixelEdge=sourceEdge*Math.min(1,Math.sqrt((1920*1080)/(asset.width*asset.height)));
  const resolved=AnimationTimeline.previewDimensions(asset.width,asset.height,Math.min(displayEdge,pixelEdge));
  // The internal asset raster can have one-pixel sides; there is no reason to
  // upscale a thin source just to satisfy the old preview-even quantization.
  return adaptive?{width:Math.min(asset.width,resolved.width),height:Math.min(asset.height,resolved.height)}:resolved;
}
function projectSubset(doc,ids){doc=Editor.validate(doc);const selected=new Set(ids);return Editor.validate({...doc,strokes:doc.strokes.filter(s=>selected.has(s.id)),groups:doc.groups.map(g=>({...g,members:g.members.filter(id=>selected.has(id))})),manualOrder:doc.manualOrder===null?null:doc.manualOrder.filter(id=>selected.has(id))});}
function compileNative(Visual,project,doc,size,frames,final,hand=null){const duration=frames/FPS,colorDuration=final?Math.min(Visual.settings(project,doc).video.colorDuration,Math.floor(duration*1000/2)):0;const c=Visual.compile(project,doc,{profile:'video',fps:FPS,...size,hand:false,background:'transparent',...(hand?{handMotion:hand.motion,handAsset:hand.assetId,handSize:hand.size}:{}),production:{fps:FPS,duration,introEnabled:false,finalHold:0,hand:false,colorDuration},...(final?{}:{layers:INK})});if(c.plan.count!==frames||c.plan.fps!==FPS)fail('The Illustration plan does not match the block frames.');return c;}
function nativeDiagnostic(Visual,prepared,item){const sample={},at=Visual.evaluate(prepared.compiled,{frameIndex:item.localFrame},sample);return {at,sample:sample.value,diagnostic:{elementId:item.elementId,localFrame:item.localFrame,clipDurationFrames:item.clipDurationFrames,nativeFrameIndex:at.frameIndex,phase:at.phase,drawingProgress:at.drawingProgress,colorProgress:at.colorProgress,strokeCount:prepared.compiled.art.paths.length,completedStrokeCount:at.completed.length,revealedMicrostrokeCount:at.revealedMicrostrokes.length,active:at.active}};}
function prepareBlock(Visual,project,size,clip,priorStrokeIds,final,hand=null){const original=project.editor.document,selected=projectSubset(original,clip.strokeIds),c=compileNative(Visual,project,selected,size,clip.durationFrames,final,hand),priorIds=new Set(priorStrokeIds),cumulative=final?original:projectSubset(original,[...priorIds,...clip.strokeIds]),full=cumulative.strokes.length===selected.strokes.length?c:compileNative(Visual,project,cumulative,size,clip.durationFrames,final),prepared=Visual.prepareFrames(full),index=new Map(c.art.paths.map((p,i)=>[p.id,i]));return {clipId:clip.clipId,prepared,c,index,final,priorIds};}
function evaluateBlock(Visual,p,item,clip){const sample={},at=Visual.evaluate(p.c,{frameIndex:item.localFrame},sample);const diagnostic={elementId:item.elementId,activeClipId:clip.clipId,localFrame:item.localFrame,clipDurationFrames:item.clipDurationFrames,nativeFrameIndex:at.frameIndex,phase:at.phase,drawingProgress:at.drawingProgress,colorProgress:p.final?at.colorProgress:0,strokeCount:p.c.art.paths.length,completedStrokeCount:at.completed.length,completedStrokeIds:at.completed,selectedStrokeIds:clip.strokeIds,revealedMicrostrokeCount:at.revealedMicrostrokes.length,active:at.active};const mapped={fractions:p.prepared.compiled.art.paths.map(path=>p.priorIds.has(path.id)?1:sample.value.fractions[p.index.get(path.id)]??0),active:null};const color=p.final?at.colorProgress:0,drawing=p.final&&at.drawingProgress===1?1:0;return {at,diagnostic,mapped,color,drawing,sample:sample.value};}
return Object.freeze({FPS,dimensions,resourceDimensions,resourceDimensionsForScene,projectSubset,compileNative,nativeDiagnostic,prepareBlock,evaluateBlock});
});