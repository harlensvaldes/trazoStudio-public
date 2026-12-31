/* Common Scene spatial compositor. Works with Canvas2D in Node and the browser. */
(function(root,factory){const node=typeof module==='object'&&module.exports,api=factory(node?require('./scene-camera.js'):root.SceneCamera,node?require('./hand-assets.js'):root.HandAssets);if(node)module.exports=api;else root.SceneComposition=api;})(globalThis,(Camera,HandAssets)=>{
  'use strict';
  const radians=d=>d*Math.PI/180;
  const CORNERS=[['nw',-1,-1],['ne',1,-1],['se',1,1],['sw',-1,1]];
  const HANDLE_PX=10;
  // SceneDocument accepts exactly these transform bounds. Constrain resize as a
  // single scalar along the diagonal, never by independently clamping its center.
  const MIN_SCALE=.001,MAX_SCALE=100,CENTER_LIMIT=65536;
  function assetMap(scene){return new Map(scene.assets.map(a=>[a.id,a]));}
  function screenScale(value=1){
    const x=typeof value==='number'?value:value?.x,y=typeof value==='number'?value:value?.y;
    return {x:Number.isFinite(x)&&x>0?x:1,y:Number.isFinite(y)&&y>0?y:1};
  }
  function corners(element,asset){
    const angle=radians(element.rotation),cos=Math.cos(angle),sin=Math.sin(angle);
    return CORNERS.map(([id,sx,sy])=>{
      const lx=sx*asset.width/2*element.scale,ly=sy*asset.height/2*element.scale;
      return {id,x:element.x+lx*cos-ly*sin,y:element.y+lx*sin+ly*cos};
    });
  }
  function hitHandle(scene,selection,x,y,sceneToScreen,handlePx=HANDLE_PX){
    const e=scene.elements.find(item=>item.id===selection);
    if(!e?.visible)return null;
    const asset=assetMap(scene).get(e.assetId),scale=screenScale(sceneToScreen);
    if(!asset)return null;
    const half=handlePx/2+3; // pointer hit slop in CSS pixels
    let nearest=null,distance=Infinity;
    for(const c of corners(e,asset)){
      const dx=(x-c.x)*scale.x,dy=(y-c.y)*scale.y,d2=dx*dx+dy*dy;
      if(Math.abs(dx)<=half&&Math.abs(dy)<=half&&d2<distance){nearest=c.id;distance=d2;}
    }
    return nearest;
  }
  function resizeCorner(element,asset,corner,pointer){
    const index=CORNERS.findIndex(c=>c[0]===corner);
    if(index<0||!Number.isFinite(pointer?.x)||!Number.isFinite(pointer?.y))throw new Error('Invalid resize corner or pointer.');
    const [,sx,sy]=CORNERS[index],anchor=corners(element,asset)[(index+2)%4];
    const angle=radians(element.rotation),cos=Math.cos(angle),sin=Math.sin(angle),
      lx=sx*asset.width,ly=sy*asset.height,vx=lx*cos-ly*sin,vy=lx*sin+ly*cos,den=vx*vx+vy*vy;
    const projected=((pointer.x-anchor.x)*vx+(pointer.y-anchor.y)*vy)/den;
    let lo=MIN_SCALE,hi=MAX_SCALE;
    for(const [a,d] of [[anchor.x,vx/2],[anchor.y,vy/2]]){
      if(d!==0){const s1=(-CENTER_LIMIT-a)/d,s2=(CENTER_LIMIT-a)/d;lo=Math.max(lo,Math.min(s1,s2));hi=Math.min(hi,Math.max(s1,s2));}
    }
    // A valid starting transform belongs to this interval (allow a roundoff
    // tolerance at the boundary, e.g. a center exactly at CENTER_LIMIT).
    if(lo>hi)return {x:element.x,y:element.y,scale:element.scale};
    const scale=Math.max(lo,Math.min(hi,projected));
    if(Math.abs(scale-element.scale)<=1e-12*Math.max(1,element.scale))return {x:element.x,y:element.y,scale:element.scale};
    const center=v=>Math.max(-CENTER_LIMIT,Math.min(CENTER_LIMIT,v));
    return {x:center(anchor.x+vx*scale/2),y:center(anchor.y+vy*scale/2),scale};
  }
  function selectionOverlay(ctx,element,asset,layout,editorScale){
    if(!element?.visible||!asset)return;
    const {x:sx,y:sy}=screenScale(editorScale);
    const points=corners(element,asset).map(c=>({x:layout.dx+c.x*layout.k,y:layout.dy+c.y*layout.k}));
    const hw=HANDLE_PX/2/sx,hh=HANDLE_PX/2/sy;
    ctx.save();ctx.setTransform(1,0,0,1,0,0);
    ctx.strokeStyle='#ed8a38';ctx.lineWidth=1.5/Math.min(sx,sy);
    ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);
    for(const p of points.slice(1))ctx.lineTo(p.x,p.y);
    ctx.closePath();ctx.stroke();
    ctx.fillStyle='#ffffff';ctx.lineWidth=1.5/Math.min(sx,sy);
    for(const p of points){ctx.fillRect(p.x-hw,p.y-hh,hw*2,hh*2);ctx.strokeRect(p.x-hw,p.y-hh,hw*2,hh*2);}
    ctx.restore();
  }
  function draw(ctx,scene,images,{selection=null,override=null,editorScale=1,instanceImages=null,camera=null,instanceTransforms=null}={}){
    const w=ctx.canvas.width,h=ctx.canvas.height,hasCamera=camera!==null&&camera.zoom!==1,
      view=hasCamera?Camera.rect(camera,scene.canvas.width,scene.canvas.height):{x:0,y:0,width:scene.canvas.width,height:scene.canvas.height},
      k=Math.min(w/view.width,h/view.height),offsetX=(w-view.width*k)/2,offsetY=(h-view.height*k)/2,
      dx=offsetX-view.x*k,dy=offsetY-view.y*k,assets=assetMap(scene),layout={k,dx,dy};
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
    ctx.save();
    // Clip the camera viewport in output coordinates before mapping native
    // paper coordinates. This is not a crop of a previously rasterized Scene.
    if(hasCamera){ctx.beginPath();ctx.rect(offsetX,offsetY,view.width*k,view.height*k);ctx.clip();}
    ctx.translate(dx,dy);ctx.scale(k,k);ctx.beginPath();ctx.rect(0,0,scene.canvas.width,scene.canvas.height);ctx.clip();
    ctx.fillStyle=scene.canvas.background;ctx.fillRect(0,0,scene.canvas.width,scene.canvas.height);
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    let selected=null;
    for(const item of scene.elements){
      const base=override?.id===item.id?{...item,...override}:item,pose=instanceTransforms?.get(item.id),e=pose?{...base,x:pose.x,y:pose.y,scale:pose.scale}:base;
      if(!e.visible||pose?.opacity===0)continue;const a=assets.get(e.assetId),image=instanceImages===null?images.get(e.assetId):instanceImages.get(e.id);
      ctx.save();if(pose&&pose.opacity!==1)ctx.globalAlpha*=pose.opacity;ctx.translate(e.x,e.y);ctx.rotate(radians(e.rotation));ctx.scale(e.scale,e.scale);
      if(image)ctx.drawImage(image,-a.width/2,-a.height/2,a.width,a.height);
      ctx.restore();
      if(selection===e.id)selected=e;
    }
    ctx.restore();
    // Editor-only affordance, drawn after ALL artwork. The production renderer
    // never passes a selection, so this path is absent from exported PNGs.
    if(selected)selectionOverlay(ctx,selected,assets.get(selected.assetId),layout,editorScale);
    return layout;
  }
  function hit(scene,x,y){
    const refs=assetMap(scene);
    for(let i=scene.elements.length-1;i>=0;i--){
      const e=scene.elements[i];if(!e.visible)continue;const a=refs.get(e.assetId),angle=-radians(e.rotation),dx=x-e.x,dy=y-e.y,
        lx=(dx*Math.cos(angle)-dy*Math.sin(angle))/e.scale,ly=(dx*Math.sin(angle)+dy*Math.cos(angle))/e.scale;
      if(Math.abs(lx)<=a.width/2&&Math.abs(ly)<=a.height/2)return e.id;
    }
    return null;
  }
  // A single sheet-space hand, driven by the native local stroke sample.
  function handPose(scene,element,asset,at,sample,camera,width,height){
    if(!element.hand||at.phase!=='drawing'||!at.hand||!(sample.motion?.visible||sample.active))return null;
    const hand=element.hand,resource=HandAssets.get(hand.assetId),angle=radians(element.rotation),
      lx=(at.hand.x-asset.width/2)*element.scale,ly=(at.hand.y-asset.height/2)*element.scale,
      point={x:element.x+lx*Math.cos(angle)-ly*Math.sin(angle),y:element.y+lx*Math.sin(angle)+ly*Math.cos(angle)},
      view=camera&&camera.zoom!==1?Camera.rect(camera,scene.canvas.width,scene.canvas.height):{x:0,y:0,width:scene.canvas.width,height:scene.canvas.height};
    if(point.x<view.x||point.y<view.y||point.x>view.x+view.width||point.y>view.y+view.height)return null;
    const k=Math.min(width/view.width,height/view.height),offsetX=(width-view.width*k)/2,offsetY=(height-view.height*k)/2,
      left=offsetX-view.x*k,top=offsetY-view.y*k,
      handHeight=scene.canvas.height*k*resource.relativeHeight*hand.size/100,
      handWidth=handHeight*resource.width/resource.height,referenceHeight=scene.canvas.height*k*1.1*hand.size/100,
      motion=sample.motion,angleHand=motion?.angle??0,lift=motion?.lift??0;
    const geometry={scale:k,left,top,handWidth,handHeight,handAsset:hand.assetId,referenceHeight};
    const matrix=hand.motion==='CLASSIC'&&hand.assetId==='D'?{tipX:left+point.x*k,tipY:top+point.y*k,a:1,b:0,c:0,d:1,e:left+point.x*k-handWidth*HandAssets.classic.x,f:top+point.y*k-handHeight*HandAssets.classic.y}:HandAssets.transform(point,angleHand,lift,geometry);
    return {elementId:element.id,assetId:hand.assetId,assetSha256:resource.sha256,size:hand.size,motion:hand.motion,strokeId:at.active?.id??null,contact:motion?motion.contact:true,point:{x:at.hand.x,y:at.hand.y},worldPoint:point,tipX:matrix.tipX,tipY:matrix.tipY,width:handWidth,height:handHeight,matrix,viewport:{x:offsetX,y:offsetY,width:view.width*k,height:view.height*k}};
  }
  function drawHand(ctx,pose,image){
    if(!pose)return;
    if(!image||!image.width||!image.height)throw Object.assign(Error('Native hand resource unavailable.'),{code:'INVALID_PROJECT'});
    const m=pose.matrix,v=pose.viewport;ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.beginPath();ctx.rect(v.x,v.y,v.width,v.height);ctx.clip();
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.setTransform(m.a,m.b,m.c,m.d,m.e,m.f);ctx.drawImage(image,0,0,pose.width,pose.height);ctx.restore();
  }
  return Object.freeze({draw,hit,corners,hitHandle,resizeCorner,HANDLE_PX,handPose,drawHand});
});