'use strict';
/* Scene B2: native per-block schedules, projected by immutable stroke ID into
   the original Illustration renderer. Neither geometry nor source payload is edited. */
const Scene=require('../static/scene-document.js');
const Timeline=require('../static/scene-timeline.js');
const Camera=require('../static/scene-camera.js');
const Audio=require('../static/scene-audio.js');
const Composition=require('../static/scene-composition.js');
const Entrance=require('../static/scene-entrance.js');
const Exit=require('../static/scene-exit.js');
const Subtitles=require('../static/scene-subtitles.js');
const Visual=require('./visual_runtime.cjs');
const HandAssets=require('../static/hand-assets.js');
const NativeScene=require('./scene_runtime.cjs');
const {createCanvas,Image,GlobalFonts,PngFilter}=require('@napi-rs/canvas');
const {createHash}=require('node:crypto');
const Core=require('../static/scene-visual-core.js');
const {validateEncoding,encodeFinal}=require('./video_frame_png.cjs');
const {FPS,projectSubset}=Core;
const fail=message=>{throw Object.assign(new Error(message),{code:'INVALID_PROJECT'});};
const compileNative=(project,doc,size,frames,final)=>Core.compileNative(Visual,project,doc,size,frames,final);
function decode(data){const image=new Image();image.src=data;if(!image.width||!image.height)fail('Native image is not available.');return image;}
// Static image references are bounded by decoded RGBA footprint. Cache keys are
// exact immutable PNG Buffers owned by this preparation; active frames never enter.
const STATIC_DECODE_LIMIT=16*1024*1024;
function createStaticDecodeCache(decodeImage,limit=STATIC_DECODE_LIMIT){
  const entries=new Map();let bytes=0,hits=0,misses=0,admitted=0,skipped=0,evicted=0,peakBytes=0;
  function retain(active){const needed=new Set(active);for(const [data,entry] of entries)if(!needed.has(data)){entries.delete(data);bytes-=entry.bytes;evicted++;}}
  function get(data){const entry=entries.get(data);if(entry){hits++;return entry.image;}misses++;const image=decodeImage(data),size=image.width*image.height*4;
    if(Number.isSafeInteger(size)&&size>0&&size<=limit-bytes){entries.set(data,{image,bytes:size});bytes+=size;admitted++;peakBytes=Math.max(peakBytes,bytes);}else skipped++;return image;}
  function clear(){evicted+=entries.size;entries.clear();bytes=0;}
  function stats(){return {limitBytes:limit,bytes,peakBytes,entries:entries.size,hits,misses,admitted,skipped,evicted};}
  return {retain,get,clear,stats};
}
function prepareRegions(scene,{profile,width,height,resourceDimensions}){
  const evaluator=Timeline.compile(scene),count=scene.timeline.durationFrames,fingerprint=Scene.fingerprint(scene),
    assets=new Map(scene.assets.map(a=>[a.id,a])),elements=new Map(scene.elements.map(e=>[e.id,e])),
    clips=new Map(scene.timeline.clips.map(c=>[c.clipId,c])),last=new Map(scene.timeline.clips.map(c=>[c.elementId,c.clipId]));
  if(scene.subtitles&&!GlobalFonts.has('Arial'))throw Object.assign(Error('Arial font is required for native subtitles.'),{code:'INVALID_INPUT'});
  const canvas=createCanvas(width,height),ctx=canvas.getContext('2d'),settled=new Map(),partial=new Map(),hands=new Map(),staticDecoded=createStaticDecodeCache(decode);
  for(const e of scene.elements)if(e.visible&&e.hand&&!hands.has(e.hand.assetId))hands.set(e.hand.assetId,Visual.handImage(HandAssets.get(e.hand.assetId)));
  let active=null,disposed=false,gapRaster=null;
  function release(){if(active){const p=active.prepared;active=null;p.dispose();}}
  function completionIds(cueIds){return cueIds.flatMap(id=>clips.get(id).strokeIds);}
  function nativePartial(e,cueIds){
    const key=JSON.stringify(cueIds),cached=partial.get(e.id);
    if(cached?.key===key)return cached.data;
    const asset=assets.get(e.assetId),{project}=Scene.parseIllustration(asset.payload),doc=projectSubset(project.editor.document,completionIds(cueIds));
    const c=compileNative(project,doc,resourceDimensions(asset),30,false),p=Visual.prepareFrames(c);
    try{const sample={},at=Visual.evaluate(c,{frameIndex:29},sample);p.renderer.draw(at.drawingProgress,0,at.phase,sample.value);
      const data=p.renderer.canvas.toBuffer('image/png');partial.set(e.id,{key,data});return data;
    }finally{p.dispose();}
  }
  function nativeSettled(e){
    if(!settled.has(e.assetId))settled.set(e.assetId,Buffer.from(NativeScene.preview(assets.get(e.assetId).payload,resourceDimensions(assets.get(e.assetId))).data,'base64'));
    return settled.get(e.assetId);
  }
  function ensureActive(e,clip,complete){
    if(active?.clipId===clip.clipId)return active;
    release();
    const asset=assets.get(e.assetId),{project}=Scene.parseIllustration(asset.payload),final=last.get(e.id)===clip.clipId;
    active=Core.prepareBlock(Visual,project,resourceDimensions(asset),clip,completionIds(complete),final,e.hand);return active;
  }
  function frame(frameIndex,frameEncoding){
    validateEncoding(frameEncoding);
    if(disposed)fail('The Scene preparation has been closed.');
    const started=performance.now(),timed=evaluator.evaluate(frameIndex),camera=scene.camera?Camera.evaluate(scene.camera,frameIndex):null,visibleClip=elements.get(timed.activeElementId)?.visible?timed.activeClipId:null;
    if(active&&active.clipId!==visibleClip)release();
    const exit=Exit.resolve(timed,elements,assets,scene.canvas,frameIndex),subtitle=scene.subtitles?Subtitles.evaluate(scene.subtitles,frameIndex):null;
    const resolved=timed.items.filter(i=>elements.get(i.elementId)?.visible&&i.state!=='pending'&&!exit.hiddenIds.has(i.elementId)).map(item=>{
      const e=elements.get(item.elementId),isActive=item.state==='active',atEnd=isActive&&item.localFrame===item.clipDurationFrames-1,
        final=isActive&&last.get(e.id)===item.activeClipId,done=item.state==='complete'||atEnd&&final,
        cueIds=atEnd&&!final?[...item.completedClipIds,item.activeClipId]:item.completedClipIds;
      return {e,item,isActive,atEnd,done,cueIds};
    });
    let native=null,entrance=null,raster=null,hand=null;
    const gapKey=visibleClip===null&&!exit.animating?JSON.stringify([...(camera?[camera]:[]),...(scene.subtitles?[{subtitle:subtitle?.id??null}]:[]),...resolved.map(r=>[r.e.id,r.done?'complete':r.cueIds])]):null;
    if(gapKey!==null&&gapRaster?.key===gapKey&&gapRaster.encoding===frameEncoding)raster=gapRaster;
    if(!raster){
      // Warm missing static states before preparing the active native renderer;
      // retain only one compressed cumulative raster per instance.
      const ready=new Map(),instanceTransforms=new Map(exit.transforms);
      for(const r of resolved){
        if(r.done||r.isActive&&Entrance.mode(r.e)!=='draw'){if(!settled.has(r.e.assetId))release();ready.set(r.e.id,nativeSettled(r.e));}
        else if((!r.isActive||r.atEnd)&&r.cueIds.length){
          if(partial.get(r.e.id)?.key!==JSON.stringify(r.cueIds))release();
          ready.set(r.e.id,nativePartial(r.e,r.cueIds));
        }
      }
      let activeImage=null;
      for(const r of resolved){
        if(!r.isActive)continue;
        const {e,item}=r;
        if(Entrance.mode(e)!=='draw'){release();entrance=Entrance.evaluate(e,assets.get(e.assetId),scene.canvas,item);instanceTransforms.set(e.id,entrance);continue;}
        const clip=clips.get(item.activeClipId),p=ensureActive(e,clip,item.completedClipIds),value=Core.evaluateBlock(Visual,p,item,clip),at=value.at;
        native=value.diagnostic;
        if(e.hand&&!r.atEnd)hand=Composition.handPose(scene,e,assets.get(e.assetId),at,value.sample,camera,width,height);
        if(r.atEnd){if(at.drawingProgress!==1||at.completed.length!==p.c.art.paths.length)fail('The block did not complete its strokes.');release();continue;}
        p.prepared.renderer.draw(value.drawing,value.color,at.phase,value.mapped);
        // Preserve the canonical PNG decode route for alpha edge pixels.
        // Only this transient PNG uses fast lossless compression.
        activeImage={id:e.id,data:p.prepared.renderer.canvas.toBuffer('image/png',{compressionLevel:1,filters:PngFilter.Sub})};
      }
      // Retain only stable, currently visible static PNGs within the decoded byte budget.
      staticDecoded.retain(ready.values());
      const instanceImages={get(id){if(activeImage?.id===id)return decode(activeImage.data);const data=ready.get(id);return data?staticDecoded.get(data):undefined;}};
      Composition.draw(ctx,scene,new Map(),{instanceImages,camera,...(instanceTransforms.size?{instanceTransforms}:{})});
      ctx.save();ctx.globalCompositeOperation='destination-over';ctx.fillStyle=scene.canvas.background;ctx.fillRect(0,0,width,height);ctx.restore();
      if(hand)Composition.drawHand(ctx,hand,hands.get(hand.assetId));
      if(subtitle)Subtitles.render(ctx,scene.subtitles,frameIndex);
      const png=encodeFinal(canvas,frameEncoding);raster={key:gapKey,encoding:frameEncoding,data:png.toString('base64'),sha256:createHash('sha256').update(png).digest('hex')};
      if(gapKey!==null)gapRaster=raster;
    }
    const memory=process.memoryUsage();return {data:raster.data,sha256:raster.sha256,width,height,fingerprint,profile,...(frameEncoding?{pngEncoding:frameEncoding}:{}),backend:'@napi-rs/canvas',
      evaluation:{...timed,native,...(scene.elements.some(e=>e.hand)?{hand}:{}),...(entrance?{entrance}:{}),...(exit.poses.length?{exits:exit.poses}:{}),...(camera?{camera}:{}),...(scene.subtitles?{subtitle}:{}),...(scene.audio?{audio:Audio.evaluate(scene.audio,frameIndex)}:{})},renderMs:performance.now()-started,memory:{rssBytes:memory.rss,heapUsedBytes:memory.heapUsed}};
  }
  function dispose(){if(disposed)return;disposed=true;release();staticDecoded.clear();settled.clear();partial.clear();hands.clear();gapRaster=null;canvas.width=canvas.height=1;}
  return {frame,dispose,width,height,count,fps:FPS,fingerprint,profile,staticDecodeStats:staticDecoded.stats};
}
module.exports={prepareRegions,createStaticDecodeCache};