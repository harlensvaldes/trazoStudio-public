/* Native Illustration compiler shared by browser playback and Headless rendering. */
(function(root,factory){
  const node=typeof module==='object'&&module.exports,
    get=(path,name)=>node?require(path):root[name],
    E=get('./editor-document.js','EditorDocument'),
    Timeline=get('./animation-timeline.js','AnimationTimeline'),
    Motion=get('./hand-motion.js','HandMotion'),Assets=get('./hand-assets.js','HandAssets'),
    Renderer=get('./animation-renderer.js','AnimationRenderer'),Defaults=get('./audiovisual-defaults.js','StudioAudiovisualDefaults'),
    Format=get('./project-format.js','TrazoProjectFormat'),ColorEditor=get('./color-editor-core.js','ColorEditorCore'),
    tools=node?{geometry:require('../herramientas/trazos-deterministas/src/geometry.js'),canonical:require('../herramientas/trazos-deterministas/src/canonical.js')}:root.TrazosDeterministas;
  const api=factory(E,Timeline,Motion,Assets,Renderer,Defaults,Format,ColorEditor,tools.geometry.bind(E),tools.canonical);
  if(node)module.exports=api;else root.IllustrationVisualCore=api;
})(globalThis,(E,Timeline,Motion,Assets,Renderer,Defaults,Format,ColorEditor,Geometry,Canonical)=>{
'use strict';
const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
const hash=value=>Canonical.sha256(JSON.stringify(value));
const MAX_SIDE=4096,MAX_PIXELS=16777216;
function layerSources(project,{decodeText,encodeText}){
  const png=project.result?.files?.['color.png']?.data,svg=project.result?.files?.['color.svg']?.data;
  let color=png?{data:png,type:'image/png'}:svg?{data:svg,type:'image/svg+xml'}:null;
  if(project.colorEditor){const edited=ColorEditor.apply(decodeText(project.colorEditor.svg),project.colorEditor.colors||{},project.colorEditor.regions||[]);
    if(edited.unresolved)fail('LAYER_STALE','The color regions must be reviewed.');
    color={data:encodeText(edited.svg),type:'image/svg+xml'};}
  const shadow=project.result?.files?.['sombras.png']?.data;
  return {color,shadows:shadow?{data:shadow,type:'image/png'}:null,colorAbove:Boolean(project.colorEditor?.above)};
}
function resolution(doc,edge=1920){const factor=edge/Math.max(doc.width,doc.height);return {width:Math.max(2,2*Math.round(doc.width*factor/2)),height:Math.max(2,2*Math.round(doc.height*factor/2))};}
function settings(project,doc){
  const o=project.options||{},historical=Object.hasOwn(o,'animation-intro-enabled')?Defaults.newProject:Defaults.legacy;
  const handMotion=Object.hasOwn(o,'animation-hand-motion')?o['animation-hand-motion']:'CLASSIC';
  if(!Motion.modes.includes(handMotion))fail('INVALID_PROJECT','Invalid hand motion.');
  const handAsset=Object.hasOwn(o,'animation-hand-asset')?o['animation-hand-asset']:'D';
  if(!Assets.options.values.includes(handAsset))fail('INVALID_PROJECT','Invalid hand asset.');
  const playback={handMotion,handAsset,microstrokes:o['animation-microstrokes']||'draw',introEnabled:o['animation-intro-enabled']??historical.introEnabled,
    introDuration:Math.round(Number(o['animation-intro-duration']??historical.introDuration/1000)*1000),
    colorDuration:Math.round(Number(o['animation-color-duration']??historical.colorDuration/1000)*1000),
    finalHold:Math.round(Number(o['animation-final-hold']??historical.finalHold/1000)*1000),
    hand:Boolean(o['show-hand']??true),handSize:Number(o['hand-size']??100)};
  const saved=project.videoExport||null,defaultSize=resolution(doc);
  const video={width:saved?.width??defaultSize.width,height:saved?.height??defaultSize.height,fps:saved?.fps??Defaults.fps,
    duration:saved?.duration??20,crf:saved?.crf??18,background:saved?.background??'#ffffff',
    hand:saved?.hand??Boolean(o['show-hand']??true),handSize:saved?.handSize??Number(o['hand-size']??100),
    introEnabled:saved?.introEnabled??playback.introEnabled,introDuration:saved?.introDuration??playback.introDuration,
    colorDuration:saved?.colorDuration??playback.colorDuration,finalHold:saved?.finalHold??playback.finalHold};
  Format.validateVideoSettings(video);
  if(!['draw','reveal'].includes(playback.microstrokes))fail('INVALID_PROJECT','Invalid microstroke mode.');
  if(typeof playback.introEnabled!=='boolean'||!Number.isInteger(playback.introDuration)||
    playback.introDuration<100||playback.introDuration>3000||!Number.isInteger(playback.colorDuration)||
    playback.colorDuration<0||playback.colorDuration>60000||!Number.isInteger(playback.finalHold)||
    playback.finalHold<0||playback.finalHold>3600000||!Number.isFinite(playback.handSize)||
    playback.handSize<=0||playback.handSize>400)fail('INVALID_PROJECT','Invalid audiovisual configuration.');
  return {playback,video,persistedVideo:Boolean(saved)};
}
function readiness(project,doc){
  if(!project.result||!doc.strokes.length)fail('NO_STROKES','Generate stroke paths before compiling the animation.');
  if(project.flatColor){const record=project.flatColor.records?.[project.flatColor.current];
    if(record?.sourceKey!==record?.generatedKey)fail('LAYER_STALE','The edited color source must be generated explicitly.');}
  const applied=project.editor?.appliedOptions;
  if(applied){let selected;try{selected=JSON.parse(applied);}catch{selected=null;}
    if(selected&&['color-format','color-fill-under-ink','color-smooth','shadows','strength','spacing'].some(key=>
      Object.hasOwn(selected,key)&&String(selected[key])!==String(project.options[key])))
      fail('LAYER_STALE','Layer settings have changed; generate the layers explicitly.');}
  if(JSON.stringify(doc.maskEdits)!==JSON.stringify(project.editor?.maskApplied||[]))
    fail('LAYER_STALE','The mask has changed; generate the stroke paths explicitly.');
}
function artwork(doc){
  const paths=doc.strokes.map(stroke=>{const description=Geometry.describe(stroke.d);let walker=null;
    return {id:stroke.id,d:stroke.d,color:stroke.color,width:stroke.width,cap:'round',join:'round',length:description.length,
      pointAtLength:distance=>{walker??=Geometry.walker(stroke.d,.5);const {point}=walker.at(description.length?distance/description.length:0);
        return {x:point[0],y:point[1]};}};});
  return {width:doc.width,height:doc.height,paths};
}
function compile(project,doc,request={},layerInput){
  readiness(project,doc);
  const selected=settings(project,doc),profile=request.profile||'video',rate=request.rate??1;
  if(request.production){
    const allowed=['width','height','fps','duration','crf','background','hand','handSize',
      'introEnabled','introDuration','colorDuration','finalHold'];
    if(typeof request.production!=='object'||Array.isArray(request.production)||
      Object.keys(request.production).some(key=>!allowed.includes(key)))
      fail('INVALID_INPUT','Unsupported production options.');
    selected.video={...selected.video,...request.production};
    Format.validateVideoSettings(selected.video);
  }
  if(!['video','playback'].includes(profile)||![1,2,3,5].includes(rate)||profile==='video'&&rate!==1)
    fail('INVALID_INPUT','Unsupported profile or playback speed.');
  if(request.gifReview!==undefined&&(request.gifReview!==true||profile!=='video'||request.fps!==10||
    ![320,640].includes(request.gifLongEdge)))
    fail('INVALID_INPUT','Invalid GIF preview request.');
  const layers=typeof layerInput==='function'?layerInput():layerInput,hasColor=Boolean(layers.color);
  if(request.layers){
    const choice=request.layers;
    if(typeof choice!=='object'||Array.isArray(choice)||
      !['ink','color','shadows'].every(key=>typeof choice[key]==='boolean')||
      Object.keys(choice).some(key=>!['ink','color','shadows'].includes(key))||
      !Object.values(choice).some(Boolean)||choice.color&&!layers.color||choice.shadows&&!layers.shadows)
      fail('INVALID_INPUT','Composition layers are not available.');
  }
  const source=profile==='video'?selected.video:selected.playback;
  const durationMs=profile==='video'?selected.video.duration*1000:request.drawingDurationMs??20000;
  if(!Number.isFinite(durationMs)||durationMs<1000||durationMs>3600000)fail('INVALID_INPUT','Drawing duration is out of range.');
  const fade=hasColor?source.colorDuration:0;
  if(profile==='video'&&fade>=durationMs)fail('INVALID_INPUT','The color fade must be shorter than the animation duration.');
  const timing=profile==='video'?{drawingDuration:(durationMs-fade),colorDuration:fade,rate:1,
    introEnabled:source.introEnabled,introDuration:source.introDuration,finalHold:source.finalHold,hasColor}:
    {drawingDuration:durationMs,colorDuration:fade,rate,introEnabled:source.introEnabled,
      introDuration:source.introDuration,finalHold:source.finalHold,hasColor};
  const fps=request.fps??(profile==='video'?selected.video.fps:Defaults.fps),plan=Timeline.schedule(timing,fps),art=artwork(doc);
  const passesById=Object.fromEntries(doc.strokes.map(s=>[s.id,s.pass]));
  const microstrokes=request.microstrokes??selected.playback.microstrokes;
  if(!['draw','reveal'].includes(microstrokes))fail('INVALID_INPUT','Invalid microstroke mode.');
  const handMotion=request.handMotion??selected.playback.handMotion;
  if(!Motion.modes.includes(handMotion))fail('INVALID_INPUT','Invalid hand motion.');
  const sequence=Renderer.schedule(art.paths,art,{microstrokes,passesById,handMotion,
    drawingDurationMs:timing.drawingDuration/timing.rate,fps});
  const dimensions=request.gifReview?Timeline.previewDimensions(doc.width,doc.height,request.gifLongEdge):
    {width:request.width??(profile==='video'?selected.video.width:doc.width),
      height:request.height??(profile==='video'?selected.video.height:doc.height)};
  if(!Number.isSafeInteger(dimensions.width)||!Number.isSafeInteger(dimensions.height)||dimensions.width<1||dimensions.height<1||
    dimensions.width>MAX_SIDE||dimensions.height>MAX_SIDE||dimensions.width*dimensions.height>MAX_PIXELS)
    fail('INVALID_INPUT','Resolution is outside the visual limit.');
  const handAsset=request.handAsset??selected.playback.handAsset;
  if(!Assets.options.values.includes(handAsset))fail('INVALID_INPUT','Invalid hand asset.');
  const config={...(handAsset==='D'?{}:{handAsset}),handMotion,profile,rate:profile==='video'?1:rate,drawingDurationMs:durationMs,fps,dimensions,
    background:request.background??(profile==='video'?selected.video.background:'#ffffff'),
    hand:request.hand??source.hand,handSize:request.handSize??source.handSize,microstrokes,timing,
    layers:request.layers??null,...(request.gifReview?{gifReview:true}:{})};
  if(config.background!=='transparent'&&!/^#[0-9a-f]{6}$/i.test(config.background)||
    typeof config.hand!=='boolean'||!Number.isFinite(config.handSize)||config.handSize<=0||config.handSize>400)
    fail('INVALID_INPUT','Invalid background or hand settings.');
  return {config,id:hash(config),selected,plan,art,sequence,layers,passesById,doc};
}
function planInfo(compiled){const p=compiled.plan;return {...(compiled.sequence.plan?{motionBudget:compiled.sequence.plan.budget}:{}),fps:p.fps,count:p.count,requestedDurationMs:p.requestedDuration,
  encodedDurationMs:p.encodedDuration,quantizationErrorMs:p.quantizationError};}
function locate(compiled,request){
  const byIndex=request.frameIndex!==undefined&&request.frameIndex!==null,byTime=request.timeMs!==undefined&&request.timeMs!==null;
  if(byIndex===byTime)fail('INVALID_INPUT','Specify exactly one frame index or time in milliseconds.');
  const p=compiled.plan;
  if(byIndex){if(!Number.isInteger(request.frameIndex)||request.frameIndex<0||request.frameIndex>=p.count)
      fail('INVALID_INPUT','Frame index is out of range.');
    return {requestedTimeMs:null,effectiveTimeMs:p.frame(request.frameIndex).time,
      frameIndex:request.frameIndex,ptsMs:p.frame(request.frameIndex).pts};}
  if(!Number.isFinite(request.timeMs)||request.timeMs<0||request.timeMs>p.requestedDuration)
    fail('INVALID_INPUT','Time is outside the requested range.');
  return {requestedTimeMs:request.timeMs,effectiveTimeMs:request.timeMs,
    frameIndex:Math.min(p.count-1,Math.floor(request.timeMs*p.fps/1000)),ptsMs:null};
}
function evaluate(compiled,request,renderSample){
  const location=locate(compiled,request),temporal=Timeline.evaluate(compiled.config.timing,location.effectiveTimeMs);
  if(compiled.config.gifReview){const frame=Timeline.gifFrame(location.frameIndex,compiled.plan.count,compiled.config.timing.hasColor);
    temporal.drawingProgress=frame.drawing;temporal.colorProgress=frame.color;temporal.phase=frame.phase;}
  const sample=compiled.sequence.sample(temporal.drawingProgress,temporal.phase);
  if(renderSample)renderSample.value=sample;
  const m=sample.motion,active=sample.active,
    item=active?compiled.art.paths[active.index]:null,point=m?.point??(item?item.pointAtLength(active.distance):null),
    scale=Math.min(compiled.config.dimensions.width/compiled.doc.width,compiled.config.dimensions.height/compiled.doc.height),
    left=(compiled.config.dimensions.width-compiled.doc.width*scale)/2,
    top=(compiled.config.dimensions.height-compiled.doc.height*scale)/2,
    asset=Assets.get(compiled.config.handAsset),
    referenceHeight=compiled.doc.height*scale*1.1*compiled.config.handSize/100,
    handHeight=compiled.doc.height*scale*asset.relativeHeight*compiled.config.handSize/100,
    handWidth=handHeight*asset.width/asset.height;
  return {configurationId:compiled.id,handMotion:compiled.config.handMotion,handAsset:asset.id,
    ...(m?{motion:{...m,visible:m.visible&&compiled.config.hand},inkProgress:m.inkProgress}:{}),...location,phase:temporal.phase,elapsedMs:temporal.elapsed,
    totalDurationMs:temporal.totalDuration,progress:temporal.progress,drawingProgress:temporal.drawingProgress,
    colorProgress:temporal.colorProgress,completed:compiled.art.paths.filter((_,i)=>sample.fractions[i]>=1).map(p=>p.id),
    revealedMicrostrokes:compiled.art.paths.filter((p,i)=>compiled.config.microstrokes==='reveal'&&
      compiled.passesById[p.id]==='micro'&&sample.fractions[i]>=1).map(p=>p.id),
    active:item?{id:item.id,index:active.index,fraction:sample.fractions[active.index],distancePx:active.distance}:null,
    hand:point?{x:point.x,y:point.y,orientation:m?.angle??0,scale:compiled.config.handSize/100,
      visible:compiled.config.hand,tip:{x:point.x,y:point.y,outputX:left+point.x*scale,outputY:top+point.y*scale-(m?.lift??0)*referenceHeight},
      output:{width:handWidth,height:handHeight}}:null,
    transition:m?{kind:m.state,durationMs:m.contact?0:m.durationMs??0}:{kind:'instant',durationMs:0},
    ...(request.includeFractions?{fractions:Object.fromEntries(compiled.art.paths.map((p,i)=>[p.id,sample.fractions[i]]))}:{})};
}
function sequencePage(compiled,offset=0,limit=100){
  if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>500)
    fail('INVALID_INPUT','Invalid pagination request.');
  const description=compiled.sequence.describe(),d=Timeline.durations(compiled.config.timing),
    drawStart=d.introDuration+d.initialHold;
  const strokes=compiled.doc.strokes.slice(offset,offset+limit).map((stroke,j)=>{
    const i=offset+j,start=description.total?description.starts[i]/description.total:0,
      end=description.total?(description.starts[i]+description.weights[i])/description.total:1,
      motion=compiled.sequence.plan,event=motion?.strokes[i],gap=motion?.incoming[i],
      current=compiled.art.paths[i],prior=compiled.art.paths[gap?.from??(i-1)],from=prior?.pointAtLength(prior.length)||null,
      to=current.pointAtLength(0),travel=from?Math.hypot(to.x-from.x,to.y-from.y):null;
    return {index:i,id:stroke.id,zone:stroke.zone,group:stroke.group??null,pass:stroke.pass,
      lengthPx:description.lengths[i],weightPx:description.weights[i],microReveal:description.micro[i],
      startMs:drawStart+(event?event.start:start*d.drawingDuration),
      endMs:drawStart+(event?event.start+event.duration:end*d.drawingDuration),
      drawingProgressStart:start,drawingProgressEnd:end,
      transition:motion?{kind:gap?.duration?'travel':event.duration?'instant':'reveal',durationMs:gap?.duration??0,
        from:gap?.a??null,to:gap?.b??null,distancePx:gap?.distance??null,classification:gap?.kind??null,
        fromIndex:gap?.from??null,normalizedDistance:gap?.ratio??null}:
        {kind:'instant',durationMs:0,from,to,distancePx:travel}};});
  return {configurationId:compiled.id,plan:planInfo(compiled),timing:d,orderPolicy:compiled.doc.orderPolicy,
    events:[{kind:'intro',startMs:0,endMs:d.introDuration},
      {kind:'drawing',startMs:drawStart,endMs:drawStart+d.drawingDuration},
      {kind:'color',startMs:drawStart+d.drawingDuration,endMs:drawStart+d.drawingDuration+d.colorDuration,
        available:d.hasColor},
      {kind:'finalHold',startMs:drawStart+d.drawingDuration+d.colorDuration,endMs:d.totalDuration}],
    pagination:{offset,limit,total:compiled.doc.strokes.length},strokes};
}
function prepareFrames(compiled,{canvasFactory,pathFactory,hand=null}){
  const size=compiled.config.dimensions;
  const renderer=Renderer.createCanvas({artwork:compiled.art,width:size.width,height:size.height,
    canvasFactory,pathFactory,includeHand:compiled.config.hand,hand,
    handAsset:compiled.config.handAsset,size:compiled.config.handSize,colorImage:compiled.layers.color,shadowImage:compiled.layers.shadows,
    background:compiled.config.background==='transparent'?null:compiled.config.background,
    layers:compiled.config.layers??{ink:true,color:Boolean(compiled.layers.color),shadows:Boolean(compiled.layers.shadows)},
    colorAbove:compiled.layers.colorAbove,animateShadows:true,microstrokes:compiled.config.microstrokes,
    passesById:compiled.passesById,preparedSequence:compiled.sequence});
  return {compiled,renderer,dispose(){renderer.dispose();}};
}
return Object.freeze({settings,readiness,layerSources,compile,planInfo,locate,evaluate,sequencePage,prepareFrames,resolution});
});