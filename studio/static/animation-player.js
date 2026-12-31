/* Isolated modal playback: the editor canvas and its document never change. */
(function(root){
  'use strict';
  function attach(options){
    const frameFormats=Object.freeze([
      {id:'original',label:'Original',width:null,height:null},
      {id:'16:9',label:'Horizontal · 16:9',width:16,height:9},
      {id:'9:16',label:'Vertical · 9:16',width:9,height:16},
      {id:'1:1',label:'Square · 1:1',width:1,height:1},
      {id:'4:3',label:'Horizontal · 4:3',width:4,height:3},
      {id:'3:4',label:'Vertical · 3:4',width:3,height:4},
      {id:'4:5',label:'Vertical · 4:5',width:4,height:5},
      {id:'3:2',label:'Horizontal · 3:2',width:3,height:2},
      {id:'2:3',label:'Vertical · 2:3',width:2,height:3},
      {id:'21:9',label:'Ultrawide · 21:9',width:21,height:9},
      {id:'custom',label:'Custom',width:null,height:null}
    ]);
    const formatButton=format=>`<button type="button" class="player-frame-format" data-player-format="${format.id}" aria-label="${format.id==='custom'?'Custom dimensions':format.label}" title="${format.label}" aria-pressed="${format.id==='original'}"><svg class="player-format-icon" viewBox="0 0 36 30" aria-hidden="true"><rect x="6" y="4" width="24" height="22" rx="1.5"/></svg><span class="player-format-name">${format.id==='original'?'Original':format.id==='custom'?'Custom':format.id}</span></button>`;
    const dialog=document.createElement('dialog');
    dialog.id='editor-animation-player';dialog.className='editor-animation-player';
    dialog.setAttribute('aria-labelledby','animation-player-title');
    dialog.innerHTML=`
      <header class="player-header"><div><h2 id="animation-player-title">Drawing playback</h2><span class="player-stroke-count" aria-live="polite"></span><p>Opening preview, strokes and color.</p></div><span class="player-status" role="status" aria-live="polite"></span><button type="button" class="player-close" aria-label="Close playback" title="Close (Esc)" autofocus>×</button></header>
      <div class="player-viewport"><div class="player-stage"><div class="player-scene"><img class="player-color" alt="" aria-hidden="true"><img class="player-shadows" alt="" aria-hidden="true"><svg role="img" aria-label="Animated drawing"></svg><img class="player-hand drawing-hand" src="/static/drawing-hand.png" alt="" aria-hidden="true" hidden></div></div></div>
      <footer class="player-console">
        <div class="player-view-toolbar"><div class="player-format-control"><span id="player-format-label">Preview format</span><div class="player-frame-formats" role="group" aria-labelledby="player-format-label">${frameFormats.map(formatButton).join('')}</div></div><div class="player-custom-size" hidden><label>Width <input class="player-custom-width" type="number" min="2" max="4096" step="1" aria-label="Custom width"></label><span aria-hidden="true">×</span><label>Height <input class="player-custom-height" type="number" min="2" max="4096" step="1" aria-label="Custom height"></label><span>px</span></div><output class="player-format-description" aria-live="polite"></output><div class="player-zoom-row"><span class="player-view-label">Zoom</span><div class="player-zoom-controls" role="group" aria-label="Playback zoom"><button type="button" class="player-zoom-out" aria-label="Zoom out" title="Zoom out">−</button><output class="player-zoom-level" aria-label="Zoom level">100%</output><button type="button" class="player-zoom-in" aria-label="Zoom in" title="Zoom in">+</button><button type="button" class="player-zoom-reset" title="Fit playback to the viewport">Fit</button></div></div><p class="player-format-note">This preview does not change the MP4 format. Set it in Deliver.</p></div>
        <div class="player-transport"><button type="button" class="player-play" data-playing="true">Pause</button><button type="button" class="player-restart" aria-label="Restart playback" title="Restart"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/></svg></button><input class="player-seek" aria-label="Playback progress" type="range" min="0" max="1000" value="0"><output class="player-clock" aria-label="Elapsed and total time">0 / 21 s</output></div>
        <div class="player-settings"><label class="player-microstroke-control"><span>Microstroke animation</span><select id="animation-microstrokes"><option value="draw">Draw with hand</option><option value="reveal">Reveal without hand movement</option></select></label><label class="player-microstroke-control"><span>Hand motion</span><select id="animation-hand-motion"><option value="CLASSIC">Classic</option><option value="NATURAL-LITE">Natural Lite</option></select></label><label class="player-microstroke-control"><span>Hand asset</span><select id="animation-hand-asset"></select></label><div class="player-speed-control"><span id="player-speed-label">Speed</span><div class="player-speeds" role="group" aria-labelledby="player-speed-label">${[1,2,3,5].map(value=>`<button type="button" data-player-speed="${value}" aria-pressed="${value===1}">${value}×</button>`).join('')}</div></div><label class="player-intro-toggle"><input id="animation-intro-enabled" type="checkbox"> Show the final drawing at the start</label><label class="player-intro-control"><span>Opening preview</span><span class="player-number"><input id="animation-intro-duration" type="number" min="0.1" max="3" step="0.1" value="0.5" aria-label="Opening preview duration in seconds"><span>s</span></span></label><label class="player-duration-control"><span>Drawing at 1×</span><span class="player-number"><input class="player-duration" aria-label="Drawing duration at 1× in seconds" type="number" min="1" max="3600" step="1" value="20"><span>s</span></span></label><label class="player-color-control"><span>Color fade</span><span class="player-number"><input class="player-color-duration" aria-label="Color fade duration in seconds" type="number" min="0" max="60" step="0.1" value="0.5"><span>s</span></span></label><label class="player-final-control"><span>Final hold</span><span class="player-number"><input class="player-final-hold" aria-label="Final hold duration in seconds" type="number" min="0" max="3600" step="0.1"><span>s</span></span></label><div class="player-hand-controls"><label class="player-hand-toggle"><input class="player-show-hand" type="checkbox"><span>Show hand</span></label><label class="player-hand-scale">Size <input class="player-hand-size" type="range" min="60" max="140" step="5" value="100" aria-label="Hand size"><output class="player-hand-value">100%</output></label></div><div class="player-duration-summary"><output class="player-total" aria-live="polite"></output><span class="player-frame-count"></span></div></div>
      </footer>`;
    document.body.append(dialog);
    let inline=false;
    function dock(consoleHost,viewportHost){
      close();
      inline=true;
      dialog.classList.add('player-inline');
      consoleHost.append(dialog);
      viewportHost.append(dialog.querySelector('.player-viewport'));
    }
    // Playback controls are temporary; do not mark the editor document as changed.
    for(const type of ['input','change'])dialog.addEventListener(type,event=>event.stopPropagation());
    const $=s=>dialog.querySelector(s),drawing=$('svg'),color=$('.player-color'),shadows=$('.player-shadows'),play=$('.player-play'),restart=$('.player-restart'),seek=$('.player-seek'),status=$('.player-status');
    const speeds=[1,2,3,5].map(value=>$(`[data-player-speed="${value}"]`)),seconds=$('.player-duration'),totalLabel=$('.player-total'),hand=$('.player-hand'),stage=$('.player-stage');
    const clock=$('.player-clock'),colorSeconds=$('.player-color-duration'),finalSeconds=$('.player-final-hold'),scene=$('.player-scene'),viewport=$('.player-viewport'),strokeCount=$('.player-stroke-count'),zoomLevel=$('.player-zoom-level'),zoomIn=$('.player-zoom-in'),zoomOut=$('.player-zoom-out');
    const formatButtons=new Map(frameFormats.map(({id})=>[id,$(`[data-player-format="${id}"]`)])),formatDescription=$('.player-format-description'),customSize=$('.player-custom-size'),customWidthInput=$('.player-custom-width'),customHeightInput=$('.player-custom-height');
    const showHand=$('.player-show-hand'),handSize=$('.player-hand-size'),handValue=$('.player-hand-value');
    const handAsset=$('#animation-hand-asset');
    for(const asset of root.HandAssets?.options.catalog??[]){
      const option=document.createElement('option');
      option.value=asset.id;option.textContent=asset.id+' · '+asset.label;
      handAsset.append(option);
    }
    handAsset.addEventListener('change',()=>options.setPlaybackSettings?.({handAsset:handAsset.value}));
    const handMotion=$('#animation-hand-motion');
    handMotion.addEventListener('change',()=>options.setPlaybackSettings?.({handMotion:handMotion.value}));
    const microstrokes=$('#animation-microstrokes'),introEnabled=$('#animation-intro-enabled'),introDuration=$('#animation-intro-duration'),frameCount=$('.player-frame-count');
    function refreshSettings(){const settings=options.playback?.()||StudioAudiovisualDefaults.newProject;handAsset.value=settings.handAsset??'D';handMotion.value=settings.handMotion??'CLASSIC';microstrokes.value=settings.microstrokes||'draw';introEnabled.checked=Boolean(settings.introEnabled);introDuration.value=String((settings.introDuration??StudioAudiovisualDefaults.newProject.introDuration)/1000);colorSeconds.value=String((settings.colorDuration??StudioAudiovisualDefaults.newProject.colorDuration)/1000);finalSeconds.value=String((settings.finalHold??StudioAudiovisualDefaults.newProject.finalHold)/1000);introDuration.disabled=!introEnabled.checked;if(ready){timing();paint(timeline.state());}}
    microstrokes.addEventListener('change',()=>{options.setPlaybackSettings?.({microstrokes:microstrokes.value});refreshSettings();});
    let handEdited=false;
    let playbackRate=1;
    let ticket=0,snapshot=null,ready=false,baseDuration=20000,durationEdited=false,lastDelivery=null,activeDeliveryKey=null;
    const minZoom=.2,maxZoom=3;
    let zoom=1,offsetX=0,offsetY=0,panning=null;
    let sourceWidth=1,sourceHeight=1,frameFormat='original',customWidth=1,customHeight=1;
    function paintFormatIcon(id,width,height){
      const ratio=width/height,rectangle=formatButtons.get(id).querySelector('rect');
      const w=Math.min(30,24*ratio),h=Math.min(24,30/ratio);
      rectangle.setAttribute('x',String((36-w)/2));rectangle.setAttribute('y',String((30-h)/2));
      rectangle.setAttribute('width',String(w));rectangle.setAttribute('height',String(h));
    }
    for(const format of frameFormats)paintFormatIcon(format.id,format.width||1,format.height||1);
    function frameSize(){
      const preset=frameFormats.find(format=>format.id===frameFormat);
      return frameFormat==='original'?{width:sourceWidth,height:sourceHeight}:frameFormat==='custom'?{width:customWidth,height:customHeight}:{width:preset.width,height:preset.height};
    }
    function aspectLabel(width,height){
      let a=Math.round(width),b=Math.round(height),x=a,y=b;
      while(y){const rest=x%y;x=y;y=rest;}
      return `${a/x}:${b/x}`;
    }
    function resizeStage(){
      const rect=viewport.getBoundingClientRect(),style=typeof getComputedStyle==='function'?getComputedStyle(viewport):null;
      const horizontal=(parseFloat(style?.paddingLeft)||0)+(parseFloat(style?.paddingRight)||0);
      const vertical=(parseFloat(style?.paddingTop)||0)+(parseFloat(style?.paddingBottom)||0);
      const availableWidth=Math.max(1,(viewport.clientWidth||rect.width)-horizontal),availableHeight=Math.max(1,(viewport.clientHeight||rect.height)-vertical);
      const {width,height}=frameSize(),ratio=width/height;
      const stageWidth=Math.min(availableWidth,availableHeight*ratio),stageHeight=stageWidth/ratio;
      stage.style.width=`${stageWidth}px`;stage.style.height=`${stageHeight}px`;
      updateZoom();if(ready)paint(timeline.state());
    }
    function getPreviewFormat(){const {width,height}=frameSize();return {format:frameFormat,aspectRatio:{width,height},sourceDimensions:{width:sourceWidth,height:sourceHeight},customDimensions:frameFormat==='custom'?{width:customWidth,height:customHeight}:null,previewOnly:true};}
    function setPreviewFormat(format,dimensions={}){
      if(!frameFormats.some(item=>item.id===format))throw new RangeError('Unknown preview format.');
      if(format==='custom'){
        const width=dimensions.width??customWidth,height=dimensions.height??customHeight;
        if(!Number.isInteger(width)||!Number.isInteger(height)||width<2||height<2||width>4096||height>4096)throw new RangeError('Custom dimensions must be between 2 and 4096 px per side.');
        customWidth=width;customHeight=height;
      }
      frameFormat=format;for(const [id,button] of formatButtons)button.setAttribute('aria-pressed',String(id===format));customSize.hidden=format!=='custom';
      customWidthInput.value=String(customWidth);customHeightInput.value=String(customHeight);
      paintFormatIcon('original',sourceWidth,sourceHeight);paintFormatIcon('custom',customWidth,customHeight);
      const {width,height}=frameSize();
      formatDescription.textContent=format==='original'?`${sourceWidth} × ${sourceHeight} px · ${aspectLabel(sourceWidth,sourceHeight)} · original drawing`:format==='custom'?`${width} × ${height} px · ${aspectLabel(width,height)}`:`${format} · entire drawing fitted to format`;
      resetZoom();resizeStage();return getPreviewFormat();
    }
    for(const [id,button] of formatButtons)button.addEventListener('click',()=>setPreviewFormat(id));
    for(const input of [customWidthInput,customHeightInput])input.addEventListener('change',()=>{
      try{setPreviewFormat('custom',{width:Number(customWidthInput.value),height:Number(customHeightInput.value)});}
      catch(error){customWidthInput.value=String(customWidth);customHeightInput.value=String(customHeight);formatDescription.textContent=error.message;}
    });
    function updateZoom(){
      const {width,height}=stage.getBoundingClientRect();
      if(zoom<=1){offsetX=(1-zoom)*width/2;offsetY=(1-zoom)*height/2;}
      else{offsetX=Math.max(width*(1-zoom),Math.min(0,offsetX));offsetY=Math.max(height*(1-zoom),Math.min(0,offsetY));}
      scene.style.transform=`translate(${offsetX}px, ${offsetY}px) scale(${zoom})`;
      zoomLevel.value=`${Math.round(zoom*100)}%`;
      zoomIn.disabled=zoom>=maxZoom;zoomOut.disabled=zoom<=minZoom;
      stage.classList?.toggle('player-can-pan',zoom>1);
    }
    function resetZoom(){zoom=1;offsetX=offsetY=0;updateZoom();}
    function zoomAt(next,x,y){
      next=Math.max(minZoom,Math.min(maxZoom,next));if(next===zoom)return;
      const ratio=next/zoom;offsetX=x-(x-offsetX)*ratio;offsetY=y-(y-offsetY)*ratio;zoom=next;updateZoom();
    }
    stage.addEventListener('wheel',event=>{
      event.preventDefault();event.stopPropagation();
      if(!event.deltaY)return;
      const rect=stage.getBoundingClientRect();
      zoomAt(zoom*(event.deltaY<0?1.15:1/1.15),event.clientX-rect.left,event.clientY-rect.top);
    },{passive:false});
    if(typeof ResizeObserver==='function'){
      new ResizeObserver(updateZoom).observe(stage);
      new ResizeObserver(resizeStage).observe(viewport);
    }
    function zoomFromToolbar(factor){const rect=stage.getBoundingClientRect();zoomAt(zoom*factor,rect.width/2,rect.height/2);}
    zoomIn.addEventListener('click',()=>zoomFromToolbar(1.15));
    zoomOut.addEventListener('click',()=>zoomFromToolbar(1/1.15));
    stage.addEventListener('pointerdown',event=>{
      if(zoom<=1||event.button!==0)return;
      panning={id:event.pointerId,x:event.clientX,y:event.clientY};stage.setPointerCapture(event.pointerId);
      stage.classList.add('player-panning');
    });
    stage.addEventListener('pointermove',event=>{
      if(!panning||panning.id!==event.pointerId)return;
      offsetX+=event.clientX-panning.x;offsetY+=event.clientY-panning.y;
      panning.x=event.clientX;panning.y=event.clientY;updateZoom();
    });
    function endPan(event){if(panning?.id!==event.pointerId)return;panning=null;stage.classList.remove('player-panning');}
    for(const type of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(type,endPan);
    $('.player-zoom-reset').addEventListener('click',resetZoom);
    const renderer=AnimationRenderer.create({drawing,color,hand,stage,handHeight:options.handHeight});
    const timeline=AnimationTimeline.create({onUpdate:paint});
    function release(){snapshot?.release();snapshot=null;color.removeAttribute('src');shadows.removeAttribute('src');}
    function deliverySettings(){
      if(!ready)return null;
      const s=timeline.state(),format=getPreviewFormat(),settings=options.playback?.()||StudioAudiovisualDefaults.newProject;
      return {format:format.format,aspectRatio:{...format.aspectRatio},drawingDuration:s.drawingDuration,colorDuration:s.colorDuration,finalHold:s.finalHold,introEnabled:s.introEnabled,introDuration:settings.introDuration??StudioAudiovisualDefaults.newProject.introDuration,totalDuration:s.totalDuration};
    }
    function getDeliverySettings(){const key=options.projectKey?.();if(lastDelivery&&lastDelivery.key!==key)lastDelivery=null;const current=activeDeliveryKey===key?deliverySettings():null;return current??lastDelivery?.value??null;}
    function cleanup(){if(ready)lastDelivery={key:activeDeliveryKey,value:deliverySettings()};ticket++;timeline.dispose();ready=false;hand.hidden=true;release();}
    function close(){cleanup();if(dialog.open)dialog.close();}
    function paint(state){
      if(!ready)return;
      const frame=renderer.render(state,{enabled:showHand.checked,size:Number(handSize.value)});
      shadows.style.opacity=String(snapshot?.url?state.colorProgress:(frame.motion?.inkProgress??state.drawingProgress));
      seek.value=String(Math.round(state.progress*1000));options.onProgress?.(state.phase==='intro'?0:state.drawingProgress);
      clock.textContent=`${(state.elapsed/1000).toFixed(1)} / ${(state.totalDuration/1000).toFixed(1)} s`;
      seek.style.setProperty('--player-progress',`${Number(seek.value)/10}%`);
      const message=state.phase==='finished'?'Playback finished':!state.running?'Paused':state.phase==='intro'?'Showing final drawing…':state.phase==='finalHold'?'Holding final drawing…':state.phase==='color'?'Revealing color…':'Drawing…';
      if(status.textContent!==message)status.textContent=message;
      play.textContent=state.running?'Pause':'Play';play.setAttribute('data-playing',String(state.running));
      const drawingSeconds=state.drawingDuration/1000;
      totalLabel.textContent=`Drawing: ${Number.isInteger(drawingSeconds)?'':'≈ '}${Math.ceil(drawingSeconds)} s · total ${(state.totalDuration/1000).toFixed(1)} s`;
      frameCount.textContent=`At ${StudioAudiovisualDefaults.fps} FPS: ${AnimationTimeline.schedule({drawingDuration:state.drawingDuration,colorDuration:state.colorDuration,finalHold:state.finalHold,hasColor:Boolean(snapshot?.url),introEnabled:state.introEnabled,introDuration:state.introDuration||StudioAudiovisualDefaults.newProject.introDuration},StudioAudiovisualDefaults.fps).count} frames`;
    }
    function toggle(){if(ready){if(timeline.state().running)timeline.pause();else timeline.play();}}
    function timing(){const settings=options.playback?.()||StudioAudiovisualDefaults.newProject;renderer.configure({...settings,drawingDurationMs:baseDuration/playbackRate});timeline.configure({drawingDuration:baseDuration,rate:playbackRate,colorDuration:settings.colorDuration??StudioAudiovisualDefaults.newProject.colorDuration,finalHold:settings.finalHold??StudioAudiovisualDefaults.newProject.finalHold,hasColor:Boolean(snapshot?.url),introEnabled:Boolean(settings.introEnabled),introDuration:settings.introDuration??StudioAudiovisualDefaults.newProject.introDuration});}
    async function show({progress=null,autoplay=true}={}){
      if(!options.available())return;
      close();activeDeliveryKey=options.projectKey?.();resetZoom();strokeCount.textContent='';const request=++ticket;
      renderer.clear();seek.value='0';
      play.disabled=restart.disabled=seek.disabled=seconds.disabled=colorSeconds.disabled=finalSeconds.disabled=introEnabled.disabled=introDuration.disabled=true;for(const button of speeds)button.disabled=true;
      status.textContent='Preparing playback…';if(inline)dialog.show();else dialog.showModal();
      try{
        renderer.load(options.source(),options.playback?.());strokeCount.textContent=`${drawing.children.length} strokes`;refreshSettings();
        const viewBox=drawing.getAttribute('viewBox').trim().split(/[\s,]+/).map(Number);
        sourceWidth=viewBox[2];sourceHeight=viewBox[3];
        if(customWidth===1&&customHeight===1){customWidth=sourceWidth;customHeight=sourceHeight;}
        setPreviewFormat(frameFormat);
        drawing.style.visibility=options.layers?.().ink===false?'hidden':'visible';
        if(!durationEdited)baseDuration=Math.max(1,Math.min(3600,Math.round((Number(options.duration())||20000)/1000)))*1000;
        if(!handEdited){const settings=options.hand?.();showHand.checked=Boolean(settings?.enabled);handSize.value=String(settings?.size||100);}
        handSize.disabled=!showHand.checked;handValue.textContent=`${handSize.value}%`;
        seconds.value=String(baseDuration/1000);
        snapshot=options.color();
        if(snapshot?.url){color.src=snapshot.url;await color.decode();}
        const shadowUrl=options.shadows?.();if(shadowUrl){shadows.src=shadowUrl;await shadows.decode();}
        stage.classList?.toggle('color-above',Boolean(options.colorAbove?.()));
        if(request!==ticket||!dialog.open)return;
        timing();ready=true;play.disabled=restart.disabled=seek.disabled=seconds.disabled=finalSeconds.disabled=introEnabled.disabled=false;introDuration.disabled=!introEnabled.checked;colorSeconds.disabled=!snapshot?.url;
        for(const button of speeds)button.disabled=false;
        timeline.restart(false);
        if(progress!==null)timeline.seek(timeline.state().introDuration+Math.max(0,Math.min(1,progress))*timeline.state().drawingDuration);
        if(autoplay)timeline.play();
      }catch(error){if(request===ticket){close();options.onError(error.message||'Could not prepare playback.');}}
    }
    play.addEventListener('click',toggle);restart.addEventListener('click',()=>{if(ready)timeline.restart();});
    for(const [index,button] of speeds.entries())button.addEventListener('click',()=>{
      playbackRate=[1,2,3,5][index];for(const choice of speeds)choice.setAttribute('aria-pressed',String(choice===button));timing();
    });
    seconds.addEventListener('change',()=>{
      const value=Number(seconds.value);
      if(!Number.isInteger(value)||value<1||value>3600){seconds.value=String(baseDuration/1000);return;}
      baseDuration=value*1000;durationEdited=true;timing();
    });
    colorSeconds.addEventListener('change',()=>{
      const value=Number(colorSeconds.value);
      if(!colorSeconds.value.trim()||!Number.isFinite(value)||value<0||value>60){colorSeconds.value=String((options.playback?.().colorDuration??StudioAudiovisualDefaults.newProject.colorDuration)/1000);return;}
      options.setPlaybackSettings?.({colorDuration:Math.round(value*1000)});refreshSettings();
    });
    finalSeconds.addEventListener('change',()=>{const value=Number(finalSeconds.value);if(!finalSeconds.value.trim()||!Number.isFinite(value)||value<0||value>3600){finalSeconds.value=String((options.playback?.().finalHold??StudioAudiovisualDefaults.newProject.finalHold)/1000);return;}options.setPlaybackSettings?.({finalHold:Math.round(value*1000)});refreshSettings();});
    introEnabled.addEventListener('change',()=>{options.setPlaybackSettings?.({introEnabled:introEnabled.checked});refreshSettings();});
    introDuration.addEventListener('change',()=>{const value=Number(introDuration.value);if(!introDuration.value.trim()||!Number.isFinite(value)||value<0.1||value>3){introDuration.value=String((options.playback?.().introDuration??StudioAudiovisualDefaults.newProject.introDuration)/1000);return;}options.setPlaybackSettings?.({introDuration:Math.round(value*1000)});refreshSettings();});
    showHand.addEventListener('change',()=>{handEdited=true;handSize.disabled=!showHand.checked;paint(timeline.state());});
    handSize.addEventListener('input',()=>{handEdited=true;handValue.textContent=`${handSize.value}%`;paint(timeline.state());});
    seek.addEventListener('input',()=>{if(ready)timeline.seek(Number(seek.value)/1000*timeline.state().totalDuration);});
    $('.player-close').addEventListener('click',close);
    dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
    dialog.addEventListener('close',()=>{if(!dialog.open)cleanup();});
    return {show,close,dock,refreshSettings,getDeliverySettings,isOpen:()=>dialog.open,previewFrame:Object.freeze({getCapabilities:()=>({name:'playback-preview-frame',version:1,formats:frameFormats.map(({id,label,width,height})=>({id,label,aspectRatio:width&&height?{width,height}:null})),previewOnly:true,methods:['get','set']}),get:getPreviewFormat,set:setPreviewFormat})};
  }
  root.AnimationPlayer={attach};
})(globalThis);
