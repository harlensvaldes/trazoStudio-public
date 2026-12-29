/* Headless adapter for Studio's actual FlatColorWorkspace model. No browser or DOM. */
'use strict';
const Workspace=require('../static/flat-color-workspace.js');
const State=require('../static/flat-color-state.js');
const {Image}=require('@napi-rs/canvas');
const {File}=require('node:buffer');
const {createHash}=require('node:crypto');
const file=(asset)=>new File([Buffer.from(asset.data||asset.base64,'base64')],asset.name,{type:asset.type});
const image=async source=>{const bitmap=new Image();bitmap.src=Buffer.from(await source.arrayBuffer());return bitmap;};
const digest=async source=>createHash('sha256').update(Buffer.from(await source.arrayBuffer())).digest('hex');
const encode=async source=>Buffer.from(await source.arrayBuffer()).toString('base64');
const fromData=(data,name,type)=>new File([Buffer.from(data,'base64')],name,{type});
function model(dimensions,payload={}){
  return Workspace.createWorkspaceModel({stateApi:State,dimensions:()=>dimensions,decodeImage:image,digest,encodeFile:encode,
    fileFromData:fromData,makeForm:()=>new FormData(),fetcher:async url=>({ok:true,json:async()=>url.endsWith('analyze')?payload.proposal:payload.render})});
}
async function restore(project,payload={}){
  const dimensions={width:project.editor.document.width,height:project.editor.document.height};
  const workspace=model(dimensions,payload),sketch=file(project.source);
  if(project.flatColor)await workspace.restore(project.flatColor,sketch);
  else await workspace.reset(sketch);
  return workspace;
}
function processingSource(project){
  const saved=project.flatColor,record=saved?.records?.[saved.current],asset=saved?.assets?.[record?.appliedId];
  return asset&&record.sourceKey===record.appliedId?{name:asset.name,type:asset.type,data:asset.base64,sha256:asset.sha256,edited:true}:null;
}
async function accept(project,simulation){
  const workspace=await restore(project,{proposal:simulation.proposal,render:simulation.render});
  await workspace.setReference(file(simulation.reference));
  workspace.changeOptions({palette_size:simulation.options.palette_size,reference_to_sketch:simulation.options.reference_to_sketch});
  if(simulation.options.barriers.length)workspace.barriers(simulation.options.barriers);
  if(!await workspace.analyzeOnly())throw Error('La propuesta de color no pudo incorporarse.');
  for(const decision of simulation.decisions)workspace.decision(decision);
  if(!await workspace.apply())throw Error('La transferencia de color no pudo aplicarse.');
  return {saved:await workspace.serialize(),snapshot:workspace.getSnapshot(),pending:workspace.isPending()};
}
async function generated(project){
  if(!project.flatColor)return null;
  const workspace=await restore(project);workspace.generated();
  return {saved:await workspace.serialize(),snapshot:workspace.getSnapshot()};
}
module.exports={processingSource,accept,generated,restore};
