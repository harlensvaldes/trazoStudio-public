/* Documentary adapter for Studio's edited SVG and color exports. */
'use strict';
const Actions=require('../static/document-actions.js');
const ColorEditor=require('../static/color-editor-core.js');
const Visual=require('./visual_runtime.cjs');
const {createCanvas,Image}=require('@napi-rs/canvas');
const fail=(message)=>{throw Object.assign(Error(message),{code:'LAYER_STALE'});};
function assets(project,document){
  Visual.readiness(project,document);
  const strokes=Buffer.from(Actions.toSvg(document),'utf8');
  let colorSvg=null;
  if(project.colorEditor){
    const source=Buffer.from(project.colorEditor.svg,'base64').toString('utf8');
    const edited=ColorEditor.apply(source,project.colorEditor.colors||{},project.colorEditor.regions||[]);
    if(edited.unresolved)fail('Las regiones cromáticas deben revisarse.');
    colorSvg=Buffer.from(edited.svg,'utf8');
  }else if(project.result.files?.['color.svg'])colorSvg=Buffer.from(project.result.files['color.svg'].data,'base64');
  let colorPng=null;
  if(colorSvg){
    const image=new Image();image.src=colorSvg;
    const canvas=createCanvas(document.width,document.height);
    canvas.getContext('2d').drawImage(image,0,0,document.width,document.height);
    colorPng=canvas.toBuffer('image/png');canvas.width=canvas.height=1;
  }
  return {strokes:strokes.toString('base64'),color_svg:colorSvg?.toString('base64')||null,
    color_png:colorPng?.toString('base64')||null};
}
function composition(project,document,spec){
  Visual.readiness(project,document);
  const background=spec.background==='white'?'#ffffff':spec.background;
  const compiled=Visual.compile(project,document,{profile:'playback',width:spec.width,height:spec.height,
    background,hand:false,layers:spec.layers});
  const prepared=Visual.prepareFrames(compiled);
  try{
    const output=Visual.renderPrepared(prepared,{timeMs:compiled.plan.requestedDuration});
    const scale=Math.min(spec.width/document.width,spec.height/document.height);
    return {data:output.data,sha256:output.sha256,width:spec.width,height:spec.height,
      placement:{x:(spec.width-document.width*scale)/2,y:(spec.height-document.height*scale)/2,
        width:document.width*scale,height:document.height*scale},backend:output.backend};
  }finally{prepared.dispose();}
}
module.exports={assets,composition};
