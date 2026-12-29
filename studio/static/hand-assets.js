/* Public original drawing pointers. Source-pixel anchors and clockwise pen axes. */
(function(root){
  'use strict';
  const catalog=Object.freeze([
    {"id": "A", "version": "public.1", "width": 1254, "height": 1254, "anchor": [12.5, 127.5], "axisDegrees": 25.79, "relativeHeight": 0.3, "axialCompensation": [0, 0], "alphaThreshold": 128, "sha256": "f0abe3c06e8ecfcafac82b0e7fbf3169f5be8159fe07142a3d6d01bf0bf3046b", "rights": "ORIGINAL_PUBLIC_ASSET", "use": "PUBLIC_SOURCE", "label": "Pluma compacta", "file": "hand-A.png", "provenance": "scripts/generate_public_assets.py"},
    {"id": "B", "version": "public.1", "width": 1254, "height": 1254, "anchor": [86.5, 226.5], "axisDegrees": 22.3, "relativeHeight": 0.3, "axialCompensation": [0, 0], "alphaThreshold": 128, "sha256": "89697716e43519645de6ce475eebfcb5b8232824e09af3d5cddfa66096f478ca", "rights": "ORIGINAL_PUBLIC_ASSET", "use": "PUBLIC_SOURCE", "label": "Mano ilustrada", "file": "hand-B.png", "provenance": "scripts/generate_public_assets.py"},
    {"id": "C", "version": "public.1", "width": 1672, "height": 941, "anchor": [26.5, 42.5], "axisDegrees": 27.99, "relativeHeight": 0.125, "axialCompensation": [0, 0], "alphaThreshold": 128, "sha256": "172e466e694cfc80e72113247b456bad1b4ac92b9e1732d6cd9edc3b9a0cc046", "rights": "ORIGINAL_PUBLIC_ASSET", "use": "PUBLIC_SOURCE", "label": "Rotulador", "file": "hand-C.png", "provenance": "scripts/generate_public_assets.py"},
    {"id": "D", "version": "public.1", "width": 916, "height": 1717, "anchor": [84.5, 82.5], "axisDegrees": 37.0, "relativeHeight": 1.1, "axialCompensation": null, "alphaThreshold": 128, "sha256": "46d481dc059c6eec362d185e675319e71cbaeac34f0693d73786dbafaa700516", "rights": "ORIGINAL_PUBLIC_ASSET", "use": "PUBLIC_SOURCE", "label": "Mano clasica", "file": "drawing-hand.png", "provenance": "scripts/generate_public_assets.py"}
  ].map(item=>{
    Object.freeze(item.anchor);
    if(item.axialCompensation)Object.freeze(item.axialCompensation);
    return Object.freeze(item);
  }));
  function get(id='D'){
    const item=catalog.find(asset=>asset.id===id);
    if(!item)throw new Error('Recurso de mano no válido.');
    return item;
  }
  const {width,height}=get();
  const options=Object.freeze({values:Object.freeze(catalog.map(a=>a.id)),default:'D',catalog});
  const classic=Object.freeze({x:.0906,y:.0466});
  // First solid antialiased edge along the marker axis, measured at alpha >= 128.
  const natural=Object.freeze({x:84.5/width,y:82.5/height});
  // Above native size the visible edge moves out from the pixel centre.
  // Offset by half the excess sample width on each axis, in output pixels.
  function anchor(handHeight,id='D'){
    if(id!=='D'){
      const asset=get(id),[x,y]=asset.anchor,[offset,depth]=asset.axialCompensation;
      const axis=asset.axisDegrees*Math.PI/180,u=offset/(handHeight/asset.height)-depth;
      return {x:(x+Math.cos(axis)*u)/asset.width,y:(y+Math.sin(axis)*u)/asset.height};
    }
    if(!(handHeight>height))return natural;
    const inset=.5*(1-height/handHeight);
    return {x:(84.5-inset)/width,y:(82.5-inset)/height};
  }
  function transform(point,angle,lift,{scale,left,top,handWidth,handHeight,handAsset,referenceHeight=handHeight}){
    const c=Math.cos(angle),s=Math.sin(angle);
    const pivot=anchor(handHeight,handAsset),ax=pivot.x*handWidth,ay=pivot.y*handHeight;
    const tipX=left+scale*point.x,tipY=top+scale*point.y-lift*referenceHeight;
    return {tipX,tipY,a:c,b:s,c:-s,d:c,e:tipX-c*ax+s*ay,f:tipY-s*ax-c*ay};
  }
  const api=Object.freeze({width,height,classic,natural,anchor,transform,get,options});
  if(typeof module==='object'&&module.exports)module.exports=api;else root.HandAssets=api;
})(globalThis);
