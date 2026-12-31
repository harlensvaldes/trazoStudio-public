'use strict';
/* Scene B1: temporal orchestration only. The existing native Illustration
   compiler/renderer supplies each progressive clip and canonical settled image. */
const Scene=require('../static/scene-document.js');
const Timeline=require('../static/scene-timeline.js');
const Camera=require('../static/scene-camera.js');
const Audio=require('../static/scene-audio.js');
const Composition=require('../static/scene-composition.js');
const Entrance=require('../static/scene-entrance.js');
const Exit=require('../static/scene-exit.js');
const Subtitles=require('../static/scene-subtitles.js');
const NativeScene=require('./scene_runtime.cjs');
const Visual=require('./visual_runtime.cjs');
const HandAssets=require('../static/hand-assets.js');
const {createCanvas,Image,GlobalFonts}=require('@napi-rs/canvas');
const {createHash}=require('node:crypto');

const Core=require('../static/scene-visual-core.js');
const {validateEncoding,encodeFinal}=require('./video_frame_png.cjs');
const {FPS,dimensions}=Core;
const fail=(message,code='INVALID_INPUT')=>{throw Object.assign(new Error(message),{code});};
function nativePreparation(asset,clip,size,hand){const {project}=Scene.parseIllustration(asset.payload);return Visual.prepareFrames(Core.compileNative(Visual,project,project.editor.document,size,clip.durationFrames,true,hand));}
const nativeDiagnostic=(prepared,item)=>Core.nativeDiagnostic(Visual,prepared,item);
function prepare(scene,{profile='preview'}={}){
  Scene.validate(scene);
  if(!scene.timeline)fail('Create a timeline before playing the scene.');
  const output=dimensions(scene,profile),resourceDimensions=asset=>Core.resourceDimensionsForScene(scene,asset,output.width,output.height,{adaptive:profile==='full'});
  if(scene.timeline.version===2)return require('./scene_timeline_regions.cjs').prepareRegions(scene,{profile,...output,resourceDimensions});
  const evaluator=Timeline.compile(scene);
  const {width,height}=output,count=scene.timeline.durationFrames,
    fingerprint=Scene.fingerprint(scene),assets=new Map(scene.assets.map(a=>[a.id,a])),
    elements=new Map(scene.elements.map(e=>[e.id,e])),clips=new Map(scene.timeline.clips.map(c=>[c.elementId,c]));
  if(scene.subtitles&&!GlobalFonts.has('Arial'))fail('Arial font is required for native subtitles.');
  const canvas=createCanvas(width,height),ctx=canvas.getContext('2d'),
    settled=new Map(),hands=new Map();
  for(const e of scene.elements)if(e.visible&&e.hand&&!hands.has(e.hand.assetId))hands.set(e.hand.assetId,Visual.handImage(HandAssets.get(e.hand.assetId)));
  let active=null,disposed=false,gapRaster=null;
  function releaseActive(){
    if(active){const p=active.prepared;active=null;p.dispose();}
  }
  function ensureActive(element,clip){
    if(active?.id!==element.id){
      releaseActive();
      active={id:element.id,prepared:nativePreparation(assets.get(element.assetId),clip,resourceDimensions(assets.get(element.assetId)),element.hand)};
    }
    return active.prepared;
  }
  function settledImage(assetId){
    if(!settled.has(assetId)){
      const p=NativeScene.preview(assets.get(assetId).payload,resourceDimensions(assets.get(assetId))),image=new Image();
      image.src=Buffer.from(p.data,'base64');
      if(!image.width||!image.height)fail('Native resource preview is not available.','INVALID_PROJECT');
      settled.set(assetId,image);
    }
    return settled.get(assetId);
  }
  function frame(index,frameEncoding){
    validateEncoding(frameEncoding);
    if(disposed)fail('The prepared Scene is no longer available.','INVALID_INPUT');
    const started=performance.now(),timed=evaluator.evaluate(index),camera=scene.camera?Camera.evaluate(scene.camera,index):null;
    const exit=Exit.resolve(timed,elements,assets,scene.canvas,index),subtitle=scene.subtitles?Subtitles.evaluate(scene.subtitles,index):null;
    const activeElement=elements.get(timed.activeElementId),visibleActive=activeElement?.visible?activeElement.id:null;
    if(active&&active.id!==visibleActive)releaseActive();
    let native=null,entrance=null,raster=null,hand=null;
    // Identical artwork in a pause or hold can reuse the previous compressed
    // scene PNG. The evaluation remains frame-specific and is never reused.
    const gapKey=visibleActive===null&&!exit.animating?
      JSON.stringify([...(camera?[camera]:[]),...(scene.subtitles?[{subtitle:subtitle?.id??null}]:[]),...timed.items.filter(item=>item.state==='complete'&&elements.get(item.elementId)?.visible&&!exit.hiddenIds.has(item.elementId)).map(item=>item.elementId)]):null;
    if(gapKey!==null&&gapRaster?.key===gapKey&&gapRaster.encoding===frameEncoding)raster=gapRaster;
    if(!raster){
      // A seek can expose completed resources that have not yet been cached.
      // Materialize these before preparing the active clip, so that a large
      // native settled render never runs alongside a second active renderer.
      const required=new Set(timed.items.filter(item=>{
        const e=elements.get(item.elementId);
        return e?.visible&&!exit.hiddenIds.has(e.id)&&(item.state==='complete'||(item.state==='active'&&(Entrance.mode(e)!=='draw'||item.localFrame===item.clipDurationFrames-1)));
      }).map(item=>elements.get(item.elementId).assetId));
      const missing=[...required].filter(id=>!settled.has(id));
      if(missing.length){releaseActive();for(const id of missing)settledImage(id);}
      const instanceImages=new Map(),instanceTransforms=new Map(exit.transforms);
      for(const item of timed.items){
        const e=elements.get(item.elementId);
        if(!e?.visible||item.state==='pending'||exit.hiddenIds.has(e.id))continue;
        if(item.state==='complete'){
          instanceImages.set(e.id,settledImage(e.assetId));
          continue;
        }
        if(item.state!=='active')fail('Unsupported Scene timeline state.','INVALID_PROJECT');
        if(Entrance.mode(e)!=='draw'){
          releaseActive();entrance=Entrance.evaluate(e,assets.get(e.assetId),scene.canvas,item);
          instanceImages.set(e.id,settledImage(e.assetId));instanceTransforms.set(e.id,entrance);continue;
        }
        const p=ensureActive(e,clips.get(e.id)),value=nativeDiagnostic(p,item);
        native=value.diagnostic;
        if(e.hand&&item.localFrame!==item.clipDurationFrames-1)hand=Composition.handPose(scene,e,assets.get(e.assetId),value.at,value.sample,camera,width,height);
        // The native last sample maps to the exact total and has all ink and
        // color settled. Use the same canonical native resource image as the
        // following hold and Gate A (no alpha encode/decode discontinuity).
        if(item.localFrame===item.clipDurationFrames-1){
          if(value.at.drawingProgress!==1||value.at.completed.length!==p.compiled.art.paths.length)
            fail('The final clip frame did not complete the Illustration.','INVALID_PROJECT');
          instanceImages.set(e.id,settledImage(e.assetId));
          releaseActive();
        }else{
          p.renderer.draw(value.at.drawingProgress,value.at.colorProgress,value.at.phase,value.sample);
          instanceImages.set(e.id,p.renderer.canvas);
        }
      }
      // Shared spatial compositor keeps the saved visual (Z) order. Never
      // substitute an asset's settled image for another pending instance.
      Composition.draw(ctx,scene,new Map(),{instanceImages,camera,...(instanceTransforms.size?{instanceTransforms}:{})});
      // Preview dimensions are even-quantized; cover any subpixel letterbox
      // outside the fitted sheet with the scene's own background.
      ctx.save();ctx.globalCompositeOperation='destination-over';ctx.fillStyle=scene.canvas.background;
      ctx.fillRect(0,0,width,height);ctx.restore();
      if(hand)Composition.drawHand(ctx,hand,hands.get(hand.assetId));
      if(subtitle)Subtitles.render(ctx,scene.subtitles,index);
      const png=encodeFinal(canvas,frameEncoding);
      raster={key:gapKey,encoding:frameEncoding,data:png.toString('base64'),sha256:createHash('sha256').update(png).digest('hex')};
      if(gapKey!==null)gapRaster=raster;
    }
    const memory=process.memoryUsage();
    return {data:raster.data,sha256:raster.sha256,width,height,fingerprint,profile,...(frameEncoding?{pngEncoding:frameEncoding}:{}),
      backend:'@napi-rs/canvas',evaluation:{...timed,native,...(scene.elements.some(e=>e.hand)?{hand}:{}),...(entrance?{entrance}:{}),...(exit.poses.length?{exits:exit.poses}:{}),...(camera?{camera}:{}),...(scene.subtitles?{subtitle}:{}),...(scene.audio?{audio:Audio.evaluate(scene.audio,index)}:{})},renderMs:performance.now()-started,
      memory:{rssBytes:memory.rss,heapUsedBytes:memory.heapUsed}};
  }
  function dispose(){
    if(disposed)return;disposed=true;
    releaseActive();settled.clear();hands.clear();gapRaster=null;canvas.width=canvas.height=1;
  }
  return {frame,dispose,width,height,count,fps:FPS,fingerprint,profile};
}
function frame(scene,{frameIndex,profile='preview'}={}){
  const prepared=prepare(scene,{profile});
  try{return prepared.frame(frameIndex);}finally{prepared.dispose();}
}
module.exports={prepare,frame,dimensions};
