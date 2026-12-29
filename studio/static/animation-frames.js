/* Read-only deterministic frame evaluation; no encoder or real-time clock. */
(() => {
  'use strict';
  const maxSide=4096,maxPixels=16777216;
  function getCapabilities(){return {name:'animation-frames',version:3,entryPoint:'StudioEditor.animationFrames',fps:[24,25,30,60],maxSide,maxPixels,intro:{enabled:'introEnabled',durationMs:'introDuration',rangeMs:[100,3000],defaultMs:StudioAudiovisualDefaults.newProject.introDuration},colorDuration:{key:'colorDuration',unit:'ms'},finalHold:{key:'finalHold',unit:'ms'},methods:['capture','durations','evaluate','schedule','render','dispose'],travel:'instantaneous',handOrientation:'fixed',handAsset:HandAssets.options,handMotion:{values:HandMotion.modes,default:'CLASSIC',naturalTravel:'adaptive',naturalOrientation:'variable'},codec:null};}
  async function copyImage(url){
    if(!url)return null;
    const response=await fetch(url);if(!response.ok)throw new Error('No se pudo copiar una capa.');
    const temporary=URL.createObjectURL(await response.blob()),img=new Image();
    try{await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new Error('No se pudo cargar una capa.'));img.src=temporary;});return img;}
    finally{URL.revokeObjectURL(temporary);}
  }
  function toPng(canvas){return new Promise((resolve,reject)=>{try{canvas.toBlob(value=>value?resolve(value):reject(new Error('No se pudo crear el fotograma.')),'image/png');}catch(e){reject(e);}});}
  async function capture(settings={}){
    if(!state.result||!StudioEditor.hasStrokes())throw new Error('Abre un proyecto con trazos.');
    if(!animationColorIsReady())throw new Error(animationColorUnavailableMessage());
    const token={sequence:state.sequence,revision:state.revision,outer:outerRevision},source=StudioEditor.svg(),passesById={...StudioEditor.playbackPasses()},microstrokes=settings.microstrokes??getPlaybackSettings().microstrokes;
    if(!['draw','reveal'].includes(microstrokes))throw new Error('Modalidad de microtrazos no válida.');
    const playback=getPlaybackSettings(),enabled=Boolean(settings.hand?.enabled),size=settings.hand?.size??100;if(!Number.isFinite(size)||size<=0||size>400)throw new Error('Tamaño de mano no válido.');
    const asset=HandAssets.get(settings.handAsset??playback.handAsset);
    const handMotion=HandMotion.validate(settings.handMotion??playback.handMotion??'CLASSIC');
    const fps=settings.fps??StudioAudiovisualDefaults.fps;
    if(![24,25,30,60].includes(fps))throw new RangeError('FPS no admitidos.');
    const colorSnapshot=snapshotAnimationColor();
    const layers=settings.layers??{ink:state.enabled?.strokes!==false,color:Boolean(colorSnapshot.url)&&state.enabled?.color!==false,shadows:Boolean(state.urls.shadows)&&state.enabled?.shadows!==false};
    if(!['ink','color','shadows'].every(key=>typeof layers[key]==='boolean')){colorSnapshot.release();throw new Error('Capas de animación no válidas.');}
    const hasColor=Boolean(colorSnapshot.url&&layers.color),timing={drawingDuration:settings.drawingDuration??20000,colorDuration:settings.colorDuration??playback.colorDuration??StudioAudiovisualDefaults.newProject.colorDuration,rate:settings.rate??1,initialHold:settings.initialHold??0,finalHold:settings.finalHold??playback.finalHold??StudioAudiovisualDefaults.newProject.finalHold,introEnabled:settings.introEnabled??playback.introEnabled??StudioAudiovisualDefaults.newProject.introEnabled,introDuration:settings.introDuration??playback.introDuration??StudioAudiovisualDefaults.newProject.introDuration,hasColor};
    try{
      AnimationTimeline.durations(timing);
      const [colorImage,shadowImage,hand]=await Promise.all([copyImage(hasColor?colorSnapshot.url:null),copyImage(layers.shadows?state.urls.shadows:null),copyImage(enabled?'/static/'+asset.file:null)]);
      if(token.sequence!==state.sequence||token.revision!==state.revision||token.outer!==outerRevision||!animationColorIsReady())throw new Error('El proyecto cambió durante la captura.');
      const svg=new DOMParser().parseFromString(source,'image/svg+xml').documentElement;
      const colorAbove=Boolean(typeof colorGroups!=='undefined'&&colorGroups&&document.querySelector('#color-groups-above')?.checked);
      let opts={svg,handAsset:asset.id,handMotion,fps,drawingDurationMs:AnimationTimeline.durations(timing).drawingDuration,colorImage,shadowImage,includeHand:enabled,hand,size,microstrokes,passesById},disposed=false;
      const ensure=()=>{if(disposed)throw new Error('La instantánea ya está liberada.');};
      function renderer(width,height,graphics={}){return AnimationRenderer.createCanvas({...opts,width,height,background:graphics.background==='transparent'?null:graphics.background??'#ffffff',layers,colorAbove,animateShadows:true});}
      function evaluate(time){ensure();const temporal=AnimationTimeline.evaluate(timing,time),r=renderer(1,1);try{return {...temporal,strokes:r.inspect(temporal.drawingProgress,temporal.phase)};}finally{r.dispose();}}
      function schedule(fps,index){ensure();const s=AnimationTimeline.schedule(timing,fps),result={fps:s.fps,count:s.count,requestedDuration:s.requestedDuration,encodedDuration:s.encodedDuration,quantizationError:s.quantizationError};return index===undefined?result:{...result,frame:s.frame(index)};}
      async function render({time,width,height,background='#ffffff'}){
        ensure();if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>maxSide||height>maxSide||width*height>maxPixels)throw new RangeError('Dimensiones no válidas.');
        if(background!=='transparent'&&!/^#[0-9a-f]{6}$/i.test(background))throw new Error('Fondo no válido.');
        const temporal=AnimationTimeline.evaluate(timing,time),r=renderer(width,height,{background});
        try{const sample=r.draw(temporal.drawingProgress,temporal.colorProgress,temporal.phase);const strokes=r.inspect(temporal.drawingProgress,temporal.phase,sample),blob=await toPng(r.canvas);return {blob,width,height,temporal,strokes};}finally{r.dispose();}
      }
      function openRenderer({width,height,background='#ffffff'}){
        ensure();if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>maxSide||height>maxSide||width*height>maxPixels)throw new RangeError('Dimensiones no válidas.');
        if(background!=='transparent'&&!/^#[0-9a-f]{6}$/i.test(background))throw new Error('Fondo no válido.');
        const r=renderer(width,height,{background});let busy=false,closed=false;
        return Object.freeze({async render(time){ensure();if(closed||busy)throw new Error('Renderizador ocupado o cerrado.');busy=true;try{const temporal=AnimationTimeline.evaluate(timing,time);r.draw(temporal.drawingProgress,temporal.colorProgress,temporal.phase);return {blob:await toPng(r.canvas),temporal};}finally{busy=false;}},dispose(){if(busy)throw new Error('Renderizador ocupado.');if(!closed){closed=true;r.dispose();}}});
      }
      return Object.freeze({durations:()=>{ensure();return AnimationTimeline.durations(timing);},evaluate,schedule,render,openRenderer,dispose:()=>{disposed=true;opts=null;}});
    }finally{colorSnapshot.release();}
  }
  StudioEditor.animationFrames=Object.freeze({getCapabilities,capture});
})();
