/* Node adapter for the shared native Illustration compiler and Canvas renderer. */
'use strict';
const Core=require('../static/illustration-visual-core.js');
const Assets=require('../static/hand-assets.js');
const {createCanvas,Path2D,Image}=require('@napi-rs/canvas');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
const {settings,readiness,planInfo,locate,evaluate,sequencePage,resolution}=Core;
function image(data,encoding='base64'){if(!data)return null;const item=new Image();item.src=Buffer.from(data,encoding);return item;}
function handBytes(asset){
  let resource;try{resource=readFileSync(resolve(__dirname,'../static',asset.file));}catch(error){fail('INVALID_PROJECT','Native hand resource unavailable.');}
  if(createHash('sha256').update(resource).digest('hex')!==asset.sha256)fail('INVALID_PROJECT','The hand asset has been modified.');
  return resource;
}
function handImage(asset){const item=new Image();item.src=handBytes(asset);if(!item.width||!item.height)fail('INVALID_PROJECT','Native hand resource unavailable.');return item;}
function compile(project,doc,request={}){
  return Core.compile(project,doc,request,()=>{
  const sources=Core.layerSources(project,{decodeText:v=>Buffer.from(v,'base64').toString('utf8'),encodeText:v=>Buffer.from(v,'utf8').toString('base64')});
  const layers={color:image(sources.color?.data),shadows:image(sources.shadows?.data),colorAbove:sources.colorAbove};
  return layers;});
}
function prepareFrames(compiled){
  const hand=compiled.config.hand?handImage(Assets.get(compiled.config.handAsset)):null;
  return Core.prepareFrames(compiled,{canvasFactory:createCanvas,pathFactory:d=>new Path2D(d),hand});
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
module.exports={settings,readiness,compile,planInfo,locate,evaluate,sequencePage,render,prepareFrames,renderPrepared,resolution,handImage,handBytes};
