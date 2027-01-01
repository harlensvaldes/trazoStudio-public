/* Pure editor-only time scale. Scene/Story documents are not consulted or mutated. */
(function(root,factory){const n=typeof module==='object'&&module.exports,api=factory();if(n)module.exports=api;else root.TimelineViewScale=api;})(globalThis,()=>{
  'use strict';
  const FPS=30,MAX_PIXELS_PER_FRAME=20,ZOOM_STEP=1.5,LABEL_PX=72,OVERSCAN_PX=96;
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  const validFrames=n=>Number.isSafeInteger(n)&&n>0;
  const wholeWidth=w=>Number.isFinite(w)&&w>0?Math.max(1,Math.floor(w)):0;
  const finite=n=>Number.isFinite(n)?n:0;

  // requestedScale is null for Fit all; otherwise an absolute CSS px/frame.
  // This view-only state preserves a deliberate zoom across normal window resizing.
  function resolve(frameCount,viewportWidth,requestedScale=null){
    if(!validFrames(frameCount))throw new RangeError('Timeline requires a positive integer frame count.');
    const viewport=wholeWidth(viewportWidth);
    if(!viewport)return null; // collapsed/layout not measurable: wait for actual width.
    const fitScale=viewport/frameCount,maxScale=Math.max(fitScale,MAX_PIXELS_PER_FRAME);
    const scale=requestedScale===null||!Number.isFinite(requestedScale)?fitScale:clamp(requestedScale,fitScale,maxScale);
    // Exact integer CSS width is used when mapping visible pixels to frames.
    const width=Math.max(viewport,Math.min(Math.floor(maxScale*frameCount+1e-8),Math.ceil(scale*frameCount-1e-8)));
    const pxPerFrame=width/frameCount;
    return Object.freeze({frameCount,viewport,width,pxPerFrame,fitScale,maxScale,
      atFit:width===viewport,atMax:width>=Math.floor(maxScale*frameCount+1e-8),maxScroll:width-viewport});
  }
  function nextScale(view,direction){
    if(direction!==1&&direction!==-1)throw new RangeError('Zoom direction must be 1 or -1.');
    if(!view)return null;
    const target=clamp(view.pxPerFrame*(direction>0?ZOOM_STEP:1/ZOOM_STEP),view.fitScale,view.maxScale);
    return target<=view.fitScale+1e-9?null:target;
  }
  function clampScroll(view,scroll){
    return view?clamp(finite(scroll),0,view.maxScroll):0;
  }
  function frameAt(view,scroll,pixel){
    if(!view)return 0;
    // Convert horizontal viewport pixels to an integer valid frame.
    return clamp(Math.floor((clampScroll(view,scroll)+finite(pixel))/view.pxPerFrame+1e-8),0,view.frameCount-1);
  }
  function anchor(view,scroll,playhead,preferredPixel=null){
    if(!view)return null;
    const left=clampScroll(view,scroll),right=left+view.viewport;
    const cursor=clamp(finite(playhead),0,view.frameCount-1)*view.pxPerFrame;
    // Mouse-driven controls may specify a pixel; keyboard/buttons anchor at
    // displayed playhead, or at the existing viewport centre when off-screen.
    const pixel=preferredPixel!==null&&Number.isFinite(preferredPixel)
      ?clamp(preferredPixel,0,view.viewport)
      :cursor>=left&&cursor<=right?cursor-left:view.viewport/2;
    return Object.freeze({frame:clamp((left+pixel)/view.pxPerFrame,0,view.frameCount),pixel});
  }
  function scrollForAnchor(view,priorAnchor){
    if(!view||!priorAnchor)return 0;
    return clampScroll(view,priorAnchor.frame*view.pxPerFrame-clamp(priorAnchor.pixel,0,view.viewport));
  }
  // Increments are integer frame counts, not repeatedly added floating seconds.
  // At 30 fps these cover frame, fraction-second and conventional seconds.
  const STEPS=Object.freeze([1,2,5,10,15,30,60,150,300,450,900,1800,3600,9000,18000]);
  function tickSteps(view){
    if(!view)return Object.freeze({major:30,minor:30});
    const desired=LABEL_PX/view.pxPerFrame;
    let major=STEPS.find(step=>step>=desired);
    if(major===undefined)major=Math.ceil(desired/18000)*18000;
    let minor=major;
    // Smaller grid divisions are shown only when distinguishable and divide
    // the major labels exactly. Otherwise avoid dense grid noise.
    const divisor=STEPS.find(step=>step<major&&major%step===0&&step*view.pxPerFrame>=8);
    if(divisor!==undefined)minor=divisor;
    return Object.freeze({major,minor});
  }
  function label(frame){
    if(!Number.isSafeInteger(frame)||frame<0)throw new RangeError('Invalid timeline tick frame.');
    const sec=Math.floor(frame/FPS),part=frame%FPS;
    return sec+' s'+(part?' '+String(part).padStart(2,'0')+' f':'');
  }
  function ticks(view,scroll,overscan=OVERSCAN_PX){
    if(!view)return [];
    const {major}=tickSteps(view),left=clampScroll(view,scroll);
    const margin=clamp(finite(overscan),0,view.viewport);
    const start=Math.max(0,Math.floor((left-margin)/(view.pxPerFrame*major))*major);
    const end=Math.min(view.frameCount-1,Math.ceil((left+view.viewport+margin)/(view.pxPerFrame*major))*major);
    const result=[];
    // Bounded by pixels visible and major label spacing, irrespective of total duration.
    for(let i=start;i<=end;i+=major)result.push(Object.freeze({frame:i,label:label(i),fraction:i/view.frameCount}));
    return result;
  }

  return Object.freeze({FPS,MAX_PIXELS_PER_FRAME,ZOOM_STEP,LABEL_PX,OVERSCAN_PX,
    resolve,nextScale,clampScroll,frameAt,anchor,scrollForAnchor,tickSteps,label,ticks});
});