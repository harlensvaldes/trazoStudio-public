/* Frame-accurate local Scene playback. No video or frame requests are made. */
(function(root){
'use strict';
const Core=root.SceneVisualCore,VisualCore=root.IllustrationVisualCore,Scene=root.SceneDocument,Timeline=root.SceneTimeline,Composition=root.SceneComposition,Camera=root.SceneCamera,Audio=root.SceneAudio,Entrance=root.SceneEntrance,Exit=root.SceneExit,Subtitles=root.SceneSubtitles;
const fail=message=>{throw Object.assign(Error(message),{code:'INVALID_PROJECT'});};
const canvasFactory=(width,height)=>{const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;return canvas;};
function checkSignal(signal){if(signal?.aborted)throw new DOMException('Scene playback was cancelled.','AbortError');}
function decodeText(data){return new TextDecoder().decode(Uint8Array.from(atob(data),c=>c.charCodeAt(0)));}
function encodeText(text){const bytes=new TextEncoder().encode(text);let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(binary);}
async function decodeLayer(source,signal){
  if(!source)return null;checkSignal(signal);
  const image=new Image(),abort=()=>{image.src='';};signal?.addEventListener('abort',abort,{once:true});
  try{image.src=`data:${source.type};base64,${source.data}`;await image.decode();checkSignal(signal);if(!image.naturalWidth||!image.naturalHeight)fail('Illustration layer is not available.');return image;}
  catch(error){checkSignal(signal);throw error;}finally{signal?.removeEventListener('abort',abort);}
}
// Interactive raster quality is independent of the MP4 export profile. Use
// the existing native even-dimension fit, but never upscale beyond source or
// allow more than a Full HD pixel budget for this live preview.
const DEFAULT_PREVIEW_EDGE=640,MAX_PREVIEW_EDGE=1920,MAX_PREVIEW_PIXELS=1920*1080;
function adaptiveDimensions(width,height,edge){
  const pixelEdge=Math.max(width,height)*Math.min(1,Math.sqrt(MAX_PREVIEW_PIXELS/(width*height)));
  return root.AnimationTimeline.previewDimensions(width,height,Math.min(edge,pixelEdge));
}
function interactiveDimensions(scene,profile,previewEdge){
  if(profile==='preview'){
    const edge=previewEdge===undefined?DEFAULT_PREVIEW_EDGE:previewEdge;
    if(!Number.isSafeInteger(edge)||edge<DEFAULT_PREVIEW_EDGE||edge>MAX_PREVIEW_EDGE)
      throw Object.assign(Error('Preview edge must be an integer from 640 to 1920 pixels.'),{code:'INVALID_INPUT'});
    return adaptiveDimensions(scene.canvas.width,scene.canvas.height,edge);
  }
  if(previewEdge!==undefined)throw Object.assign(Error('Preview edge requires the preview profile.'),{code:'INVALID_INPUT'});
  return Core.dimensions(scene,profile);
}
async function prepare(scene,{profile='preview',previewEdge,signal}={}){
  checkSignal(signal);Scene.validate(scene);const evaluator=Timeline.compile(scene),fingerprint=Scene.fingerprint(scene),{width,height}=interactiveDimensions(scene,profile,previewEdge),count=scene.timeline.durationFrames,fps=Core.FPS,version=scene.timeline.version;
  const assets=new Map(scene.assets.map(a=>[a.id,a])),elements=new Map(scene.elements.map(e=>[e.id,e])),
    clips=new Map(scene.timeline.clips.map(c=>[version===1?c.elementId:c.clipId,c])),last=new Map(scene.timeline.clips.map(c=>[c.elementId,c.clipId]));
  const loaded=new Map(),settled=new Map(),partial=new Map(),compiledPlans=new Map(),hands=new Map(),canvas=canvasFactory(width,height),ctx=canvas.getContext('2d');
  let active=null,disposed=false,gapKey=null,cachedStrokeCount=0;
  function release(){if(active){const p=active.prepared;active=null;p.dispose();}}
  function dispose(){if(disposed)return;disposed=true;release();for(const img of settled.values()){img.width=img.height=1;}for(const {image} of partial.values()){image.width=image.height=1;}settled.clear();partial.clear();loaded.clear();hands.clear();compiledPlans.clear();cachedStrokeCount=0;canvas.width=canvas.height=1;}
  try{
    // Decode source layer images once per visible unique asset; no clip raster
    // or MP4 is precomputed. Sequential loads bound transient decode pressure.
    const needed=new Set(scene.elements.filter(e=>e.visible).map(e=>e.assetId));
    for(const id of needed){const asset=assets.get(id),{project}=Scene.parseIllustration(asset.payload);VisualCore.readiness(project,project.editor.document);
      const sources=VisualCore.layerSources(project,{decodeText,encodeText});const layers={color:await decodeLayer(sources.color,signal),shadows:await decodeLayer(sources.shadows,signal),colorAbove:sources.colorAbove};
      // Shared native footprint policy raises asset resolution only when the
      // actual preview scale or maximum camera zoom warrants it.
      const size=Core.resourceDimensionsForScene(scene,asset,width,height,{adaptive:profile==='full'||profile==='preview'&&(previewEdge??DEFAULT_PREVIEW_EDGE)>DEFAULT_PREVIEW_EDGE});
      loaded.set(id,{id,project,layers,size});
    }
    // Fetch only explicitly selected local catalog images and verify source bytes.
    for(const e of scene.elements){if(!e.visible||!e.hand||hands.has(e.hand.assetId))continue;
      const asset=root.HandAssets.get(e.hand.assetId),response=await fetch('/static/'+asset.file,{signal,cache:'no-store'});
      if(!response.ok)fail('Native hand resource unavailable.');
      const bytes=await response.arrayBuffer(),digest=root.crypto?.subtle?Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join(''):root.TrazosDeterministas.canonical.sha256(new Uint8Array(bytes));
      checkSignal(signal);
      if(digest!==asset.sha256)fail('The hand asset has been modified.');
      const url=URL.createObjectURL(new Blob([bytes],{type:'image/png'})),image=new Image();
      try{image.src=url;await image.decode();checkSignal(signal);if(!image.width||!image.height)fail('Native hand resource unavailable.');hands.set(e.hand.assetId,image);}finally{URL.revokeObjectURL(url);}
    }
    checkSignal(signal);
  }catch(error){dispose();throw error;}
  const projectAssets=new Map([...loaded.values()].map(v=>[v.project,v]));
  // Keep only compiled geometry/schedules, never native Canvas renderers. The
  // asset digest, document-order IDs and full request identify a plan within
  // this immutable player snapshot. Bounded LRU limits retention on murals.
  const MAX_COMPILED_PLANS=8,MAX_COMPILED_STROKES=12000;
  function compile(project,doc,request){
    const resource=projectAssets.get(project),strokeCount=doc.strokes.length;
    if(strokeCount>MAX_COMPILED_STROKES)return VisualCore.compile(project,doc,request,resource.layers);
    const key=JSON.stringify([resource.id,doc.strokes.map(s=>s.id),request]);
    const cached=compiledPlans.get(key);
    if(cached){compiledPlans.delete(key);compiledPlans.set(key,cached);return cached.compiled;}
    const compiled=VisualCore.compile(project,doc,request,resource.layers);
    while(compiledPlans.size>=MAX_COMPILED_PLANS||cachedStrokeCount+strokeCount>MAX_COMPILED_STROKES){
      const oldest=compiledPlans.keys().next().value,item=compiledPlans.get(oldest);
      compiledPlans.delete(oldest);cachedStrokeCount-=item.strokeCount;
    }
    compiledPlans.set(key,{compiled,strokeCount});cachedStrokeCount+=strokeCount;return compiled;
  }
  const Visual={...VisualCore,compile,prepareFrames:compiled=>VisualCore.prepareFrames(compiled,{canvasFactory,pathFactory:d=>new Path2D(d)})};
  function completionIds(cueIds){return cueIds.flatMap(id=>clips.get(id).strokeIds);}
  function copyCanvas(source){const copy=canvasFactory(source.width,source.height);copy.getContext('2d').drawImage(source,0,0);return copy;}
  function nativeSettled(e){
    if(!settled.has(e.assetId)){const {project,size}=loaded.get(e.assetId),c=Visual.compile(project,project.editor.document,{profile:'playback',...size,background:'transparent',hand:false}),p=Visual.prepareFrames(c);
      try{const sample={},at=Visual.evaluate(c,{timeMs:c.plan.requestedDuration},sample);p.renderer.draw(at.drawingProgress,at.colorProgress,at.phase,sample.value);settled.set(e.assetId,copyCanvas(p.renderer.canvas));}finally{p.dispose();}}
    return settled.get(e.assetId);
  }
  function nativePartial(e,cueIds){const key=JSON.stringify(cueIds),cached=partial.get(e.id);if(cached?.key===key)return cached.image;
    const {project,size}=loaded.get(e.assetId),doc=Core.projectSubset(project.editor.document,completionIds(cueIds)),c=Core.compileNative(Visual,project,doc,size,30,false),p=Visual.prepareFrames(c);
    try{const sample={},at=Visual.evaluate(c,{frameIndex:29},sample);p.renderer.draw(at.drawingProgress,0,at.phase,sample.value);const image=copyCanvas(p.renderer.canvas);if(cached)cached.image.width=cached.image.height=1;partial.set(e.id,{key,image});return image;}finally{p.dispose();}}
  function ensureActive(e,clip,complete){const id=version===1?e.id:clip.clipId;if(active?.clipId===id)return active;release();
    const {project,size}=loaded.get(e.assetId);
    active=version===1?{clipId:id,prepared:Visual.prepareFrames(Core.compileNative(Visual,project,project.editor.document,size,clip.durationFrames,true,e.hand))}:Core.prepareBlock(Visual,project,size,clip,completionIds(complete),last.get(e.id)===id,e.hand);return active;
  }
  function frame(index){
    if(disposed)fail('The Scene preparation has been closed.');checkSignal(signal);
    const timed=evaluator.evaluate(index),camera=scene.camera?Camera.evaluate(scene.camera,index):null,visible=elements.get(timed.activeElementId)?.visible?(version===1?timed.activeElementId:timed.activeClipId):null;
    if(active&&active.clipId!==visible)release();let native=null,entrance=null,hand=null;
    const exit=Exit.resolve(timed,elements,assets,scene.canvas,index),subtitle=scene.subtitles?Subtitles.evaluate(scene.subtitles,index):null;
    const resolved=timed.items.filter(i=>elements.get(i.elementId)?.visible&&i.state!=='pending'&&!exit.hiddenIds.has(i.elementId)).map(item=>{
      const e=elements.get(item.elementId),isActive=item.state==='active',atEnd=isActive&&item.localFrame===item.clipDurationFrames-1,
        final=version===1||isActive&&last.get(e.id)===item.activeClipId,done=item.state==='complete'||atEnd&&final,
        cueIds=version===1?[]:atEnd&&!final?[...item.completedClipIds,item.activeClipId]:item.completedClipIds;
      return {e,item,isActive,atEnd,done,cueIds};
    });
    const key=visible===null&&!exit.animating?JSON.stringify([...(camera?[camera]:[]),...(scene.subtitles?[{subtitle:subtitle?.id??null}]:[]),...resolved.map(r=>[r.e.id,r.done?'complete':r.cueIds])]):null;
    if(key!==null&&key===gapKey)return {canvas,evaluation:{...timed,native,...(scene.elements.some(e=>e.hand)?{hand}:{}),...(exit.poses.length?{exits:exit.poses}:{}),...(camera?{camera}:{}),...(scene.subtitles?{subtitle}:{}),...(scene.audio?{audio:Audio.evaluate(scene.audio,index)}:{})}};
    // A failed caption layout can occur after painting the mutable canvas.
    // Invalidate its cached gap key before touching it so reverse seeks recover.
    if(scene.subtitles)gapKey=null;
    const images=new Map(),instanceTransforms=new Map(exit.transforms);
    // Cache missing settled states before activating the next renderer.
    for(const r of resolved){if(r.done||r.isActive&&Entrance.mode(r.e)!=='draw'){if(!settled.has(r.e.assetId))release();images.set(r.e.id,nativeSettled(r.e));}
      else if((!r.isActive||r.atEnd)&&r.cueIds.length){if(partial.get(r.e.id)?.key!==JSON.stringify(r.cueIds))release();images.set(r.e.id,nativePartial(r.e,r.cueIds));}}
    for(const r of resolved){if(!r.isActive)continue;const {e,item}=r;
      if(Entrance.mode(e)!=='draw'){release();entrance=Entrance.evaluate(e,assets.get(e.assetId),scene.canvas,item);instanceTransforms.set(e.id,entrance);continue;}
      const clip=clips.get(version===1?e.id:item.activeClipId),p=ensureActive(e,clip,item.completedClipIds||[]);
      const result=version===1?Core.nativeDiagnostic(Visual,p.prepared,item):Core.evaluateBlock(Visual,p,item,clip),at=result.at;native=result.diagnostic;
      if(e.hand&&!r.atEnd)hand=Composition.handPose(scene,e,assets.get(e.assetId),at,result.sample,camera,width,height);
      if(r.atEnd){const total=version===1?p.prepared.compiled.art.paths.length:p.c.art.paths.length;if(at.drawingProgress!==1||at.completed.length!==total)fail('The block did not complete its strokes.');release();continue;}
      if(version===1)p.prepared.renderer.draw(at.drawingProgress,at.colorProgress,at.phase,result.sample);else p.prepared.renderer.draw(result.drawing,result.color,at.phase,result.mapped);
      images.set(e.id,p.prepared.renderer.canvas);
    }
    Composition.draw(ctx,scene,new Map(),{instanceImages:images,camera,...(instanceTransforms.size?{instanceTransforms}:{})});ctx.save();ctx.globalCompositeOperation='destination-over';ctx.fillStyle=scene.canvas.background;ctx.fillRect(0,0,width,height);ctx.restore();if(hand)Composition.drawHand(ctx,hand,hands.get(hand.assetId));if(subtitle)Subtitles.render(ctx,scene.subtitles,index);gapKey=key;
    return {canvas,evaluation:{...timed,native,...(scene.elements.some(e=>e.hand)?{hand}:{}),...(entrance?{entrance}:{}),...(exit.poses.length?{exits:exit.poses}:{}),...(camera?{camera}:{}),...(scene.subtitles?{subtitle}:{}),...(scene.audio?{audio:Audio.evaluate(scene.audio,index)}:{})}};
  }
  // Avoid retaining decoded assets through the reverse index after disposal.
  const close=()=>{dispose();projectAssets.clear();};
  return {canvas,width,height,fps,count,fingerprint,profile,frame,dispose:close};
}
root.SceneInteractive=Object.freeze({prepare});
})(globalThis);