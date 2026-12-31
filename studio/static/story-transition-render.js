/* Shared Canvas compositor for inserted Story transition frames. No Scene timing or geometry changes. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.StoryTransitionRender=api;})(globalThis,()=>{
  'use strict';
  function drawBridge(ctx,width,height,from,to,mode,progress){
    if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||
      !from||!to||from.width!==width||from.height!==height||to.width!==width||to.height!==height||
      !Number.isFinite(progress)||progress<0||progress>1||
      !['fade-black','fade-white','crossfade','push-left','push-right','push-up','push-down'].includes(mode))
      throw Object.assign(Error('Invalid Story transition raster or progress.'),{code:'INVALID_INPUT'});
    ctx.save();try{
      ctx.setTransform(1,0,0,1,0,0);ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
      ctx.clearRect(0,0,width,height);
      if(progress===0){ctx.drawImage(from,0,0);return;}
      if(progress===1){ctx.drawImage(to,0,0);return;}
      if(mode==='crossfade'){
        ctx.drawImage(from,0,0);ctx.globalAlpha=progress;ctx.drawImage(to,0,0);
      }else if(mode==='fade-black'||mode==='fade-white'){
        const first=progress<.5;ctx.drawImage(first?from:to,0,0);ctx.globalAlpha=first?progress*2:(1-progress)*2;
        ctx.fillStyle=mode==='fade-black'?'#000000':'#ffffff';ctx.fillRect(0,0,width,height);
      }else{
        // Integer translation of complete, opaque Scene rasters avoids a 1px seam
        // or resampling the drawings. Push direction describes outgoing motion.
        const horizontal=mode==='push-left'||mode==='push-right',size=horizontal?width:height,shift=Math.round(size*progress),
          sign=mode==='push-left'||mode==='push-up'?-1:1,offset=sign*shift,incoming=offset-sign*size;
        ctx.drawImage(from,horizontal?offset:0,horizontal?0:offset);
        ctx.drawImage(to,horizontal?incoming:0,horizontal?0:incoming);
      }
    }finally{ctx.restore();}
  }
  return Object.freeze({drawBridge});
});