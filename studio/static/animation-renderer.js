/* One deterministic schedule shared by SVG playback and Canvas export. */
(function(root){
  'use strict';
  const ns='http://www.w3.org/2000/svg',clamp=x=>Math.max(0,Math.min(1,Number(x)||0));
  function prepare(items,{microstrokes='draw',passesById={}}={}){
    const spans=items.map(item=>Math.max(item.length,.001));
    const micro=items.map(item=>microstrokes==='reveal'&&passesById[item.id]==='micro');
    const allMicro=items.length>0&&micro.every(Boolean);
    const weights=spans.map((span,i)=>micro[i]&&!allMicro?0:span);
    const total=weights.reduce((a,b)=>a+b,0);let cursor=0;
    const starts=weights.map(span=>{const start=cursor;cursor+=span;return start;});
    return {describe:()=>({total,weights:[...weights],starts:[...starts],lengths:items.map(item=>item.length),micro:[...micro],allMicro}),sample(progress){
      const p=clamp(progress),distance=p*total;let active=null;
      const fractions=items.map((item,index)=>{
        const fraction=p>=1?1:micro[index]?(distance>=starts[index]?1:0):clamp((distance-starts[index])/weights[index]);
        if(fraction>0&&fraction<1)active={index,distance:item.length*fraction};
        return fraction;
      });
      return {fractions,active};
    }};
  }
  function schedule(paths,box,options){
    const sequence=prepare(paths,options);
    const mode=options.handMotion??'CLASSIC';
    const motion=mode==='CLASSIC'?null:(root.HandMotion??require('./hand-motion.js'));
    if(motion)motion.validate(mode);
    const plan=motion?.prepare(paths,sequence.describe(),{width:box.width,height:box.height,
      durationMs:options.drawingDurationMs??20000,fps:options.fps??30});
    return {describe:sequence.describe,plan,sample:(progress,phase)=>plan?
      motion.sample(plan,sequence,progress,phase):sequence.sample(progress)};
  }
  function create({drawing,color,hand,stage,handHeight,relativeHand=false}){
    let asset,items=[],plan=prepare([]),planKey='',viewBox=[0,0,1,1];
    function clear(){items=[];plan=prepare([]);planKey='';drawing.replaceChildren();color.style.opacity='0';hand.hidden=true;}
    function configure(options={}){
      const selected=root.HandAssets?.get(options.handAsset);
      if(selected&&asset!==selected&&'src' in hand){
        hand.src='/static/'+selected.file;
        if(relativeHand)root.updateAnimationHandSize?.();
      }
      asset=selected;
      const key=JSON.stringify([options.handMotion,options.drawingDurationMs,options.fps,options.microstrokes||'draw',items.map(item=>options.passesById?.[item.id])]);if(key!==planKey){plan=schedule(items,{width:viewBox[2],height:viewBox[3]},options);planKey=key;}}
    function load(source,options={}){
      clear();const parsed=new DOMParser().parseFromString(source,'image/svg+xml');
      const box=parsed.documentElement.getAttribute('viewBox');viewBox=(box||'').trim().split(/[\s,]+/).map(Number);
      if(viewBox.length!==4||!viewBox.every(Number.isFinite)||viewBox[2]<=0||viewBox[3]<=0)throw new Error('El dibujo no tiene dimensiones válidas.');
      drawing.setAttribute('viewBox',box);
      for(const path of parsed.querySelectorAll('path')){
        const copy=document.createElementNS(ns,'path');
        for(const name of ['id','d','fill','stroke','stroke-width','stroke-linecap','stroke-linejoin'])if(path.hasAttribute(name))copy.setAttribute(name,path.getAttribute(name));
        drawing.append(copy);const length=copy.getTotalLength();
        copy.style.visibility='hidden';copy.style.strokeDasharray=length?`${length} ${length}`:'none';copy.style.strokeDashoffset=length;
        items.push({id:path.getAttribute('id'),path:copy,length,pointAtLength:d=>copy.getPointAtLength(d)});
      }
      if(!items.length)throw new Error('No hay trazos para animar.');configure(options);
    }
    function render({drawingProgress,colorProgress=0,phase},{enabled=false,size=100}={}){
      const state=plan.sample(drawingProgress,phase);
      items.forEach((item,i)=>{const f=state.fractions[i];item.path.style.visibility=f>0?'visible':'hidden';item.path.style.strokeDashoffset=item.length*(1-f);});
      color.style.opacity=String(colorProgress);hand.hidden=!(state.motion?.visible||state.active)||!enabled;hand.classList?.toggle('hidden',hand.hidden);
      if(!hand.hidden){
        const active=state.active,point=state.motion?.point??items[active.index].path.getPointAtLength(active.distance);
        if(relativeHand){hand.style.left=`${(point.x-viewBox[0])/viewBox[2]*100}%`;hand.style.top=`${(point.y-viewBox[1])/viewBox[3]*100}%`;}
        else{const rect=stage.getBoundingClientRect(),scale=Math.min(rect.width/viewBox[2],rect.height/viewBox[3]),height=viewBox[3]*scale;
          hand.style.left=`${(rect.width-viewBox[2]*scale)/2+(point.x-viewBox[0])*scale}px`;hand.style.top=`${(rect.height-height)/2+(point.y-viewBox[1])*scale}px`;
          const reference=handHeight?handHeight(height,rect.height,1,size):height*1.1*size/100;
          hand.style.height=`${reference*((asset?.relativeHeight??1.1)/1.1)}px`;}
        if(state.motion||(asset&&asset.id!=='D')){
          const {x,y}=root.HandAssets.anchor(relativeHand?hand.offsetHeight:parseFloat(hand.style.height),asset.id);
          const lift=(state.motion?.lift??0)*(1.1/asset.relativeHeight);
          hand.style.transformOrigin=`${x*100}% ${y*100}%`;
          hand.style.transform=`translate(${-x*100}%,${-(y+lift)*100}%) rotate(${state.motion?.angle??0}rad)`;
        }else{
          hand.style.transform='';hand.style.transformOrigin='';
        }
      }
      return state;
    }
    return {load,configure,render,clear};
  }
  function createCanvas({svg,artwork,canvasFactory,pathFactory,width,height,includeHand=false,hand,handAsset='D',size=100,colorImage=null,shadowImage=null,background='#fff',layers={ink:true,color:true,shadows:true},colorAbove=false,animateShadows=false,microstrokes='draw',passesById={},handMotion='CLASSIC',drawingDurationMs,fps,preparedSequence}){
    const box=artwork?{x:0,y:0,width:artwork.width,height:artwork.height}:svg.viewBox.baseVal;
    const makeCanvas=canvasFactory||(()=>document.createElement('canvas'));
    const makePath=pathFactory||((d)=>new Path2D(d));
    const canvas=makeCanvas(width,height),completed=makeCanvas(width,height);
    canvas.width=completed.width=width;canvas.height=completed.height=height;
    const ctx=canvas.getContext('2d'),base=completed.getContext('2d'),scale=Math.min(width/box.width,height/box.height);
    if(!ctx||!base)throw new Error('El navegador no pudo crear los lienzos de exportación.');
    const x=(width-box.width*scale)/2,y=(height-box.height*scale)/2;
    const paths=artwork?artwork.paths.map(item=>({id:item.id,length:item.length,pointAtLength:item.pointAtLength,shape:makePath(item.d),
      color:item.color||'#000',width:item.width||1,cap:item.cap||'round',join:item.join||'round'})):
      [...svg.querySelectorAll('path')].map(element=>({id:element.getAttribute('id'),length:element.getTotalLength(),
        pointAtLength:distance=>element.getPointAtLength(distance),shape:makePath(element.getAttribute('d')),
        color:element.getAttribute('stroke')||'#000',width:Number(element.getAttribute('stroke-width'))||1,
        cap:element.getAttribute('stroke-linecap')||'butt',join:element.getAttribute('stroke-linejoin')||'miter'}));
    if(!paths.length)throw new Error('No hay trazos para exportar.');
    const handSourceWidth=hand?.naturalWidth||hand?.width,handSourceHeight=hand?.naturalHeight||hand?.height;
    if(includeHand&&(!hand||hand.complete===false||!handSourceWidth||!handSourceHeight))throw new Error('No se pudo cargar la imagen de la mano.');
    // Scale the hand with the fitted artwork, not with letterbox/pillarbox space.
    const plan=preparedSequence??schedule(paths,box,{microstrokes,passesById,handMotion,drawingDurationMs,fps});
    const assets=plan.plan||handAsset!=='D'?(root.HandAssets??require('./hand-assets.js')):null;
    const referenceHeight=box.height*scale*1.1*size/100;
    const handHeight=handAsset==='D'?referenceHeight:box.height*scale*assets.get(handAsset).relativeHeight*size/100;
    const handWidth=includeHand?handHeight*handSourceWidth/handSourceHeight:0;
    function transform(m){
      const geometry={scale,left:x-box.x*scale,top:y-box.y*scale,handWidth,handHeight};
      // Legacy adapters provide their own reference scale for the lift.
      if(handAsset!=='D')Object.assign(geometry,{handAsset,referenceHeight});
      return assets.transform(m.point,m.angle,m.lift,geometry);
    }
    function inspect(progress,phase,sampled){
      const state=sampled??plan.sample(progress,phase),active=state.active,m=state.motion;
      const point=m?.point??(active?paths[active.index].pointAtLength(active.distance):null);
      const matrix=m?.visible?transform(m):null;
      return {...(m?{motion:{...m,visible:m.visible&&includeHand},budget:plan.plan.budget}:{}),fractions:state.fractions,completed:paths.filter((p,i)=>state.fractions[i]>=1).map(p=>p.id),
        revealedMicrostrokes:paths.filter((p,i)=>microstrokes==='reveal'&&passesById[p.id]==='micro'&&state.fractions[i]>=1).map(p=>p.id),
        active:active?{id:paths[active.index].id,index:active.index,progress:state.fractions[active.index],distance:active.distance}:null,
        hand:point?{x:point.x,y:point.y,orientation:m?.angle??0,visible:includeHand,output:{tipX:matrix?.tipX??x+(point.x-box.x)*scale,tipY:matrix?.tipY??y+(point.y-box.y)*scale,width:handWidth,height:handHeight}}:null,
        transition:m?{kind:m.state,duration:m.contact?0:m.durationMs??0}:{kind:'instant',duration:0}};
    }
    return {canvas,inspect,draw(progress,colorOpacity=0,phase,sampled){
      const state=sampled??plan.sample(progress,phase);
      base.setTransform(1,0,0,1,0,0);base.clearRect(0,0,width,height);base.setTransform(scale,0,0,scale,x-box.x*scale,y-box.y*scale);
      paths.forEach((item,i)=>{const f=state.fractions[i];if(f<=0)return;base.strokeStyle=item.color;base.lineWidth=item.width;base.lineCap=item.cap;base.lineJoin=item.join;
        base.setLineDash(f<1&&item.length?[item.length,item.length]:[]);base.lineDashOffset=item.length*(1-f);base.stroke(item.shape);});
      base.setLineDash([]);base.lineDashOffset=0;
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);if(background!==null){ctx.fillStyle=background;ctx.fillRect(0,0,width,height);}
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
      const color=()=>{if(layers.color&&colorImage&&colorOpacity>0){ctx.save();ctx.globalAlpha=clamp(colorOpacity);ctx.drawImage(colorImage,x,y,box.width*scale,box.height*scale);ctx.restore();}};
      if(!colorAbove)color();
      if(layers.shadows&&shadowImage){ctx.save();if(animateShadows)ctx.globalAlpha=clamp(colorImage&&layers.color?colorOpacity:(state.motion?.inkProgress??progress));ctx.drawImage(shadowImage,x,y,box.width*scale,box.height*scale);ctx.restore();}
      if(layers.ink)ctx.drawImage(completed,0,0);
      if(colorAbove)color();
      if(includeHand&&state.motion?.visible){
        const tr=transform(state.motion);
        ctx.save();ctx.setTransform(tr.a,tr.b,tr.c,tr.d,tr.e,tr.f);
        ctx.drawImage(hand,0,0,handWidth,handHeight);ctx.restore();
      }else if(includeHand&&state.active){const point=paths[state.active.index].pointAtLength(state.active.distance);
        const pivot=handAsset==='D'?{x:.0906,y:.0466}:assets.anchor(handHeight,handAsset);
        ctx.drawImage(hand,x+(point.x-box.x)*scale-handWidth*pivot.x,y+(point.y-box.y)*scale-handHeight*pivot.y,handWidth,handHeight);}
      return state;
    },dispose(){canvas.width=canvas.height=completed.width=completed.height=1;}};
  }
  const api={prepare,schedule,create,createCanvas};if(typeof module==='object'&&module.exports)module.exports=api;else root.AnimationRenderer=api;
})(globalThis);
