/* Static color evidence on the shared @napi-rs/canvas backend. */
'use strict';
const {createCanvas,Image}=require('@napi-rs/canvas');
const {createHash}=require('node:crypto');
const Core=require('../static/color-editor-core.js');
const fail=(message)=>{throw Object.assign(Error(message),{code:'INVALID_INPUT'});};
const decoded=(data,encoding='base64')=>{const image=new Image();image.src=Buffer.from(data,encoding);return image;};
function render(project,simulation,other,request){
  const width=project.editor.document.width,height=project.editor.document.height;
  const x=request.x??0,y=request.y??0,w=request.width??width-x,h=request.height??height-y,scale=request.scale??1,view=request.view||'composite';
  if([x,y,w,h,scale].some(value=>!Number.isFinite(value))||x<0||y<0||w<=0||h<=0||x+w>width||y+h>height||scale<.25||scale>4)fail('La región o escala queda fuera del documento.');
  const side=view==='side',ow=Math.ceil(w*scale*(side?2:1)),oh=Math.ceil(h*scale);
  if(ow*oh>16_000_000||ow>8192||oh>8192)fail('La evidencia visual supera 16 megapíxeles.');
  function full(sim,which){
    const canvas=createCanvas(width,height),ctx=canvas.getContext('2d');
    const draw=(data,encoding='base64')=>{if(data)ctx.drawImage(decoded(data,encoding),0,0,width,height);};
    const master=project.source.data,ink=project.result?.files?.['trazos.svg']?.data;
    if(which==='master'){draw(master);return canvas;}
    if(which==='ink'){draw(ink);return canvas;}
    if(sim.kind==='layers'){
      const generated=project.result?.files?.['color.png']?.data||project.result?.files?.['color.svg']?.data;
      if(which==='original'||which==='color'||which==='edited')draw(generated);
      else if(which==='composite'){draw(generated);draw(ink);}
      else fail('La vista solicitada requiere una simulación cromática.');
    }else if(sim.kind==='groups'){
      const actual=sim.computed.actual,simplified=sim.computed.simplified;
      const edited=Core.apply(Buffer.from(simplified,'base64').toString('utf8'),sim.configuration.colors,sim.configuration.regions).svg;
      if(which==='original')draw(actual);
      else if(which==='simplified')draw(simplified);
      else if(which==='edited'||which==='color')draw(edited,'utf8');
      else if(which==='composite'){draw(edited,'utf8');draw(ink);}
      else fail('La vista solicitada no pertenece a esta simulación.');
    }else{
      if(which==='reference')draw(sim.reference.data);
      else if(which==='region_map'){if(!sim.computed.proposal?.region_map_png)fail('El mapa regional no está disponible.');draw(sim.computed.proposal.region_map_png);}
      else if(which==='fills'||which==='color'){if(!sim.computed.render.fills_png)fail('La capa de relleno requiere regeneración explícita.');draw(sim.computed.render.fills_png);}
      else if(which==='composite'||which==='edited')draw(sim.computed.render.composite_png);
      else fail('La vista solicitada no pertenece a esta simulación.');
    }
    return canvas;
  }
  const preferred=simulation.kind==='groups'?'edited':'composite';
  const primary=full(simulation,['side','curtain','overlay','differences'].includes(view)?preferred:view);
  const secondary=other?full(other,other.kind==='groups'?'edited':'composite'):full(simulation,simulation.kind==='groups'?'original':'master');
  const canvas=createCanvas(ow,oh),ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;
  if(request.checker){ctx.fillStyle='#fff';ctx.fillRect(0,0,ow,oh);ctx.fillStyle='#e7e7e7';for(let py=0;py<oh;py+=16)for(let px=0;px<ow;px+=16)if((px/16+py/16)%2===0)ctx.fillRect(px,py,16,16);}
  const draw=(source,dx=0)=>ctx.drawImage(source,x,y,w,h,dx,0,w*scale,h*scale);
  if(view==='side'){draw(secondary);draw(primary,w*scale);}
  else if(view==='curtain'){
    const pos=request.position??.5;if(!Number.isFinite(pos)||pos<0||pos>1)fail('Posición de cortinilla no válida.');
    draw(primary);ctx.save();ctx.beginPath();ctx.rect(w*scale*pos,0,w*scale*(1-pos),h*scale);ctx.clip();draw(secondary);ctx.restore();
    ctx.fillStyle='#f58a2b';ctx.fillRect(Math.round(w*scale*pos)-1,0,2,oh);
  }else if(view==='overlay'){draw(primary);ctx.globalAlpha=.5;draw(secondary);ctx.globalAlpha=1;}
  else if(view==='differences'){
    const a=primary.getContext('2d').getImageData(0,0,width,height).data,b=secondary.getContext('2d').getImageData(0,0,width,height).data;
    const out=ctx.createImageData(ow,oh);
    for(let py=0;py<oh;py++)for(let px=0;px<ow;px++){
      const sx=Math.min(width-1,Math.floor(x+px/scale)),sy=Math.min(height-1,Math.floor(y+py/scale)),src=(sy*width+sx)*4,dst=(py*ow+px)*4;
      const delta=Math.max(...[0,1,2,3].map(channel=>Math.abs(a[src+channel]-b[src+channel])));
      out.data[dst]=delta;out.data[dst+1]=0;out.data[dst+2]=255-delta;out.data[dst+3]=255;
    }
    ctx.putImageData(out,0,0);
  }else draw(primary);
  const bytes=canvas.toBuffer('image/png');return {data:bytes.toString('base64'),sha256:createHash('sha256').update(bytes).digest('hex'),
    width:ow,height:oh,region:[x,y,w,h],scale,view,compareWith:other?.id||null,backend:'@napi-rs/canvas'};
}
module.exports={render};
