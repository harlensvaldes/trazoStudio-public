/* Scene entrance: disposable per-frame instance pose, independent of the saved
   Illustration, camera, codec and stroke geometry. Shared by browser and Node. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SceneEntrance=api;})(globalThis,()=>{
  'use strict';
  const modes=Object.freeze(['slide-left','slide-right','slide-top','slide-bottom','fade','scale','instant']);
  const fail=message=>{throw Object.assign(Error(message),{code:'INVALID_INPUT'});};
  function validate(value){if(!modes.includes(value))fail('Unsupported Illustration entrance animation.');return value;}
  function mode(element){return Object.hasOwn(element,'entrance')?validate(element.entrance):'draw';}
  const ease=t=>t*t*(3-2*t);
  function edgeDelta(element,asset,canvas,type){
    const {x,y,scale,rotation}=element;
    const angle=rotation*Math.PI/180,cos=Math.abs(Math.cos(angle)),sin=Math.abs(Math.sin(angle)),
      hx=scale*(cos*asset.width+sin*asset.height)/2,hy=scale*(sin*asset.width+cos*asset.height)/2;
    let dx=0,dy=0;
    if(type==='slide-left')dx=Math.min(0,-1-(x+hx));
    else if(type==='slide-right')dx=Math.max(0,canvas.width+1-(x-hx));
    else if(type==='slide-top')dy=Math.min(0,-1-(y+hy));
    else if(type==='slide-bottom')dy=Math.max(0,canvas.height+1-(y-hy));
    return {dx,dy};
  }
  function evaluate(element,asset,canvas,item){
    const type=mode(element);
    if(type==='draw'||item.state!=='active')return null;
    const f=item.localFrame,n=item.clipDurationFrames;
    if(!Number.isSafeInteger(f)||!Number.isSafeInteger(n)||n<2||f<0||f>=n)fail('Invalid entrance frame.');
    const {x,y,scale}=element;
    if(type==='instant'||f===n-1)return {elementId:element.id,mode:type,progress:1,x,y,scale,opacity:1};
    const progress=ease(f/(n-1)),remaining=1-progress,{dx,dy}=edgeDelta(element,asset,canvas,type);
    let s=scale,opacity=f===0?0:1;
    if(type==='fade')opacity=progress;
    else if(type==='scale')s=scale*progress;
    return {elementId:element.id,mode:type,progress,x:x+dx*remaining,y:y+dy*remaining,scale:s,opacity};
  }
  return Object.freeze({modes,validate,mode,ease,edgeDelta,evaluate});
});
