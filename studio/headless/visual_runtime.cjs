/* Studio's temporal model and Canvas renderer, adapted to documentary paths. */
'use strict';
const E=require('../static/editor-document.js');
const Timeline=require('../static/animation-timeline.js');
const Motion=require('../static/hand-motion.js');
const Assets=require('../static/hand-assets.js');
const Renderer=require('../static/animation-renderer.js');
const Defaults=require('../static/audiovisual-defaults.js');
const Format=require('../static/project-format.js');
const ColorEditor=require('../static/color-editor-core.js');
const Geometry=require('../herramientas/trazos-deterministas/src/geometry.js').bind(E);
const {createCanvas,Path2D,Image}=require('@napi-rs/canvas');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

const MAX_SIDE=4096,MAX_PIXELS=16777216;
function image(data,encoding='base64'){if(!data)return null;const item=new Image();item.src=Buffer.from(data,encoding);return item;}
function handImage(asset){
  const resource=readFileSync(resolve(__dirname,'../static',asset.file));
  if(createHash('sha256').update(resource).digest('hex')!==asset.sha256)fail('INVALID_PROJECT','Recurso de mano alterado.');
  const item=new Image();item.src=resource;return item;
}
function resolution(doc,edge=1920){const factor=edge/Math.max(doc.width,doc.height);return {width:Math.max(2,2*Math.round(doc.width*factor/2)),height:Math.max(2,2*Math.round(doc.height*factor/2))};}
function settings(project,doc){
  const o=project.options||{},historical=Object.hasOwn(o,'animation-intro-enabled')?Defaults.newProject:Defaults.legacy;
  const handMotion=Object.hasOwn(o,'animation-hand-motion')?o['animation-hand-motion']:'CLASSIC';
  if(!Motion.modes.includes(handMotion))fail('INVALID_PROJECT','Movimiento de mano no válido.');
  const handAsset=Object.hasOwn(o,'animation-hand-asset')?o['animation-hand-asset']:'D';
  if(!Assets.options.values.includes(handAsset))fail('INVALID_PROJECT','Recurso de mano no válido.');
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
  if(!['draw','reveal'].includes(playback.microstrokes))fail('INVALID_PROJECT','Modalidad de microtrazos no válida.');
  if(typeof playback.introEnabled!=='boolean'||!Number.isInteger(playback.introDuration)||
    playback.introDuration<100||playback.introDuration>3000||!Number.isInteger(playback.colorDuration)||
    playback.colorDuration<0||playback.colorDuration>60000||!Number.isInteger(playback.finalHold)||
    playback.finalHold<0||playback.finalHold>3600000||!Number.isFinite(playback.handSize)||
    playback.handSize<=0||playback.handSize>400)fail('INVALID_PROJECT','Configuracion audiovisual no valida.');
  return {playback,video,persistedVideo:Boolean(saved)};
}
function readiness(project,doc){
  if(!project.result||!doc.strokes.length)fail('NO_STROKES','Genera recorridos antes de compilar la animación.');
  if(project.flatColor){const record=project.flatColor.records?.[project.flatColor.current];
    if(record?.sourceKey!==record?.generatedKey)fail('LAYER_STALE','La fuente cromática editada requiere generación explícita.');}
  const applied=project.editor?.appliedOptions;
  if(applied){let selected;try{selected=JSON.parse(applied);}catch{selected=null;}
    if(selected&&['color-format','color-fill-under-ink','color-smooth','shadows','strength','spacing'].some(key=>
      Object.hasOwn(selected,key)&&String(selected[key])!==String(project.options[key])))
      fail('LAYER_STALE','Los ajustes de capas cambiaron; genera las capas explícitamente.');}
  if(JSON.stringify(doc.maskEdits)!==JSON.stringify(project.editor?.maskApplied||[]))
    fail('LAYER_STALE','La máscara cambió; genera los recorridos explícitamente.');
}
function visualLayers(project){
  let encoded=project.result?.files?.['color.png']?.data||project.result?.files?.['color.svg']?.data||null;
  if(project.colorEditor){const edited=ColorEditor.apply(Buffer.from(project.colorEditor.svg,'base64').toString('utf8'),
      project.colorEditor.colors||{},project.colorEditor.regions||[]);
    if(edited.unresolved)fail('LAYER_STALE','Las regiones cromáticas deben revisarse.');
    encoded=Buffer.from(edited.svg,'utf8').toString('base64');}
  return {color:encoded?image(encoded):null,shadows:image(project.result?.files?.['sombras.png']?.data),
    colorAbove:Boolean(project.colorEditor?.above)};
}
function artwork(doc){
  const paths=doc.strokes.map(stroke=>{const description=Geometry.describe(stroke.d);let walker=null;
    return {id:stroke.id,d:stroke.d,color:stroke.color,width:stroke.width,cap:'round',join:'round',length:description.length,
      pointAtLength:distance=>{walker??=Geometry.walker(stroke.d,.5);const {point}=walker.at(description.length?distance/description.length:0);
        return {x:point[0],y:point[1]};}};});
  return {width:doc.width,height:doc.height,paths};
}
function compile(project,doc,request={}){
  readiness(project,doc);
  const selected=settings(project,doc),profile=request.profile||'video',rate=request.rate??1;
  if(request.production){
    const allowed=['width','height','fps','duration','crf','background','hand','handSize',
      'introEnabled','introDuration','colorDuration','finalHold'];
    if(typeof request.production!=='object'||Array.isArray(request.production)||
      Object.keys(request.production).some(key=>!allowed.includes(key)))
      fail('INVALID_INPUT','Opciones de producción no admitidas.');
    selected.video={...selected.video,...request.production};
    Format.validateVideoSettings(selected.video);
  }
  if(!['video','playback'].includes(profile)||![1,2,3,5].includes(rate)||profile==='video'&&rate!==1)
    fail('INVALID_INPUT','Perfil o velocidad no admitidos.');
  if(request.gifReview!==undefined&&(request.gifReview!==true||profile!=='video'||request.fps!==10||
    ![320,640].includes(request.gifLongEdge)))
    fail('INVALID_INPUT','Vista GIF fuera de contrato.');
  const layers=visualLayers(project),hasColor=Boolean(layers.color);
  if(request.layers){
    const choice=request.layers;
    if(typeof choice!=='object'||Array.isArray(choice)||
      !['ink','color','shadows'].every(key=>typeof choice[key]==='boolean')||
      Object.keys(choice).some(key=>!['ink','color','shadows'].includes(key))||
      !Object.values(choice).some(Boolean)||choice.color&&!layers.color||choice.shadows&&!layers.shadows)
      fail('INVALID_INPUT','Capas de composición no disponibles.');
  }
  const source=profile==='video'?selected.video:selected.playback;
  const durationMs=profile==='video'?selected.video.duration*1000:request.drawingDurationMs??20000;
  if(!Number.isFinite(durationMs)||durationMs<1000||durationMs>3600000)fail('INVALID_INPUT','Duración de trazado fuera de contrato.');
  const fade=hasColor?source.colorDuration:0;
  if(profile==='video'&&fade>=durationMs)fail('INVALID_INPUT','El fundido debe ser menor que la duración de animación.');
  const timing=profile==='video'?{drawingDuration:(durationMs-fade),colorDuration:fade,rate:1,
    introEnabled:source.introEnabled,introDuration:source.introDuration,finalHold:source.finalHold,hasColor}:
    {drawingDuration:durationMs,colorDuration:fade,rate,introEnabled:source.introEnabled,
      introDuration:source.introDuration,finalHold:source.finalHold,hasColor};
  const fps=request.fps??(profile==='video'?selected.video.fps:Defaults.fps),plan=Timeline.schedule(timing,fps),art=artwork(doc);
  const passesById=Object.fromEntries(doc.strokes.map(s=>[s.id,s.pass]));
  const microstrokes=request.microstrokes??selected.playback.microstrokes;
  if(!['draw','reveal'].includes(microstrokes))fail('INVALID_INPUT','Modalidad de microtrazos no válida.');
  const handMotion=request.handMotion??selected.playback.handMotion;
  if(!Motion.modes.includes(handMotion))fail('INVALID_INPUT','Movimiento de mano no válido.');
  const sequence=Renderer.schedule(art.paths,art,{microstrokes,passesById,handMotion,
    drawingDurationMs:timing.drawingDuration/timing.rate,fps});
  const dimensions=request.gifReview?Timeline.previewDimensions(doc.width,doc.height,request.gifLongEdge):
    {width:request.width??(profile==='video'?selected.video.width:doc.width),
      height:request.height??(profile==='video'?selected.video.height:doc.height)};
  if(!Number.isSafeInteger(dimensions.width)||!Number.isSafeInteger(dimensions.height)||dimensions.width<1||dimensions.height<1||
    dimensions.width>MAX_SIDE||dimensions.height>MAX_SIDE||dimensions.width*dimensions.height>MAX_PIXELS)
    fail('INVALID_INPUT','Resolución fuera del límite visual.');
  const handAsset=request.handAsset??selected.playback.handAsset;
  if(!Assets.options.values.includes(handAsset))fail('INVALID_INPUT','Recurso de mano no válido.');
  const config={...(handAsset==='D'?{}:{handAsset}),handMotion,profile,rate:profile==='video'?1:rate,drawingDurationMs:durationMs,fps,dimensions,
    background:request.background??(profile==='video'?selected.video.background:'#ffffff'),
    hand:request.hand??source.hand,handSize:request.handSize??source.handSize,microstrokes,timing,
    layers:request.layers??null,...(request.gifReview?{gifReview:true}:{})};
  if(config.background!=='transparent'&&!/^#[0-9a-f]{6}$/i.test(config.background)||
    typeof config.hand!=='boolean'||!Number.isFinite(config.handSize)||config.handSize<=0||config.handSize>400)
    fail('INVALID_INPUT','Fondo o configuración de mano no válidos.');
  return {config,id:hash(config),selected,plan,art,sequence,layers,passesById,doc};
}
function planInfo(compiled){const p=compiled.plan;return {...(compiled.sequence.plan?{motionBudget:compiled.sequence.plan.budget}:{}),fps:p.fps,count:p.count,requestedDurationMs:p.requestedDuration,
  encodedDurationMs:p.encodedDuration,quantizationErrorMs:p.quantizationError};}
function locate(compiled,request){
  const byIndex=request.frameIndex!==undefined&&request.frameIndex!==null,byTime=request.timeMs!==undefined&&request.timeMs!==null;
  if(byIndex===byTime)fail('INVALID_INPUT','Indica exactamente un índice de fotograma o tiempo en ms.');
  const p=compiled.plan;
  if(byIndex){if(!Number.isInteger(request.frameIndex)||request.frameIndex<0||request.frameIndex>=p.count)
      fail('INVALID_INPUT','Índice de fotograma fuera de intervalo.');
    return {requestedTimeMs:null,effectiveTimeMs:p.frame(request.frameIndex).time,
      frameIndex:request.frameIndex,ptsMs:p.frame(request.frameIndex).pts};}
  if(!Number.isFinite(request.timeMs)||request.timeMs<0||request.timeMs>p.requestedDuration)
    fail('INVALID_INPUT','Tiempo fuera del intervalo solicitado.');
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
    fail('INVALID_INPUT','Paginación fuera de contrato.');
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
function prepareFrames(compiled){
  const size=compiled.config.dimensions,hand=compiled.config.hand?handImage(Assets.get(compiled.config.handAsset)):null;
  const renderer=Renderer.createCanvas({artwork:compiled.art,width:size.width,height:size.height,
    canvasFactory:createCanvas,pathFactory:d=>new Path2D(d),includeHand:compiled.config.hand,hand,
    handAsset:compiled.config.handAsset,size:compiled.config.handSize,colorImage:compiled.layers.color,shadowImage:compiled.layers.shadows,
    background:compiled.config.background==='transparent'?null:compiled.config.background,
    layers:compiled.config.layers??{ink:true,color:Boolean(compiled.layers.color),shadows:Boolean(compiled.layers.shadows)},
    colorAbove:compiled.layers.colorAbove,animateShadows:true,microstrokes:compiled.config.microstrokes,
    passesById:compiled.passesById,preparedSequence:compiled.sequence});
  return {compiled,renderer,dispose(){renderer.dispose();}};
}
function renderPrepared(prepared,request){
  const started=performance.now(),{compiled,renderer}=prepared,sample={},at=evaluate(compiled,request,sample),size=compiled.config.dimensions;
  renderer.draw(at.drawingProgress,at.colorProgress,at.phase,sample.value);
  const region=request.region??[0,0,size.width,size.height];
  if(!Array.isArray(region)||region.length!==4||region.some(v=>!Number.isInteger(v))||region[0]<0||region[1]<0||
    region[2]<1||region[3]<1||region[0]+region[2]>size.width||region[1]+region[3]>size.height)
    fail('INVALID_INPUT','Región visual fuera de la composición.');
  const output=region[2]===size.width&&region[3]===size.height?renderer.canvas:createCanvas(region[2],region[3]);
  try{
    if(output!==renderer.canvas)output.getContext('2d').drawImage(renderer.canvas,...region,0,0,region[2],region[3]);
    const png=output.toBuffer('image/png');return {evaluation:at,data:png.toString('base64'),sha256:createHash('sha256').update(png).digest('hex'),
      width:region[2],height:region[3],region,backend:'@napi-rs/canvas',renderMs:performance.now()-started,
      memory:{rssBytes:process.memoryUsage().rss,heapUsedBytes:process.memoryUsage().heapUsed},resource:{handSha256:Assets.get(compiled.config.handAsset).sha256}};
  }finally{if(output!==renderer.canvas)output.width=output.height=1;}
}
function render(compiled,request){const prepared=prepareFrames(compiled);try{return renderPrepared(prepared,request);}
  finally{prepared.dispose();}}
module.exports={settings,readiness,compile,planInfo,locate,evaluate,sequencePage,render,prepareFrames,renderPrepared,resolution};
