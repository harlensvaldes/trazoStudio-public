/* Static mask evidence on the H2.3 Canvas backend. Detection stays in Studio's Python engine. */
'use strict';
const {createCanvas,Image}=require('@napi-rs/canvas');
const {createHash}=require('node:crypto');
function decoded(base64){const image=new Image();image.src=Buffer.from(base64,'base64');return image;}
function render(source,simulation,other,request){
  const width=simulation.masks.structural_effective.width,height=simulation.masks.structural_effective.height;
  const rx=request.x??0,ry=request.y??0;
  const region=[rx,ry,request.width??width-rx,request.height??height-ry],scale=request.scale??1;
  if(!Array.isArray(region)||region.length!==4||region.some(v=>!Number.isFinite(v))||region[0]<0||region[1]<0||
    region[2]<=0||region[3]<=0||region[0]+region[2]>width||region[1]+region[3]>height||
    !Number.isFinite(scale)||scale<0.25||scale>4)throw Object.assign(Error('Región o escala fuera del documento.'),{code:'INVALID_INPUT'});
  const [x,y,w,h]=region,view=request.view||'effective';
  const side=view==='side',outWidth=Math.ceil(w*scale*(side?2:1)),outHeight=Math.ceil(h*scale);
  if(outWidth*outHeight>16_000_000||outWidth>8192||outHeight>8192)throw Object.assign(Error('La imagen visual supera el límite de 16 megapíxeles.'),{code:'MASK_TOO_LARGE'});
  const master=decoded(source.data),detector=decoded(simulation.masks.detector_original.png),effective=decoded(simulation.masks.structural_effective.png);
  const otherEffective=other?decoded(other.masks.structural_effective.png):null;
  const canvas=createCanvas(outWidth,outHeight),ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;
  const draw=(img,dx=0,dw=w*scale)=>ctx.drawImage(img,x,y,w,h,dx,0,dw,h*scale);
  const inkOverlay=(mask,dx=0)=>{
    const scratch=createCanvas(width,height),s=scratch.getContext('2d');s.drawImage(mask,0,0);
    const pixels=s.getImageData(0,0,width,height);
    for(let i=0;i<pixels.data.length;i+=4){const alpha=255-pixels.data[i];pixels.data[i]=250;pixels.data[i+1]=125;pixels.data[i+2]=35;pixels.data[i+3]=Math.round(alpha*0.7);}
    s.putImageData(pixels,0,0);draw(scratch,dx);
  };
  if(view==='master')draw(master);
  else if(view==='detector')draw(detector);
  else if(view==='effective')draw(effective);
  else if(view==='overlay'){draw(master);inkOverlay(effective);}
  else if(view==='side'){draw(otherEffective||master);draw(effective,w*scale);}
  else if(view==='curtain'){
    const position=request.position??0.5;if(!Number.isFinite(position)||position<0||position>1)throw Object.assign(Error('Posición de cortinilla no válida.'),{code:'INVALID_INPUT'});
    draw(effective);ctx.save();ctx.beginPath();ctx.rect(w*scale*position,0,w*scale*(1-position),h*scale);ctx.clip();draw(otherEffective||master);ctx.restore();
    ctx.fillStyle='#f58a2b';ctx.fillRect(Math.round(w*scale*position)-1,0,2,h*scale);
  }else if(view==='differences'||view==='edits-added'||view==='edits-removed'){
    if(view==='differences'&&!otherEffective)throw Object.assign(Error('Indica la segunda simulación.'),{code:'INVALID_INPUT'});
    const a=ctx.getImageData(0,0,outWidth,outHeight),data=a.data;
    const left=createCanvas(width,height),l=left.getContext('2d');l.drawImage(view==='differences'?otherEffective:detector,0,0);const lp=l.getImageData(0,0,width,height).data;
    const right=createCanvas(width,height),r=right.getContext('2d');r.drawImage(effective,0,0);const rp=r.getImageData(0,0,width,height).data;
    for(let py=0;py<outHeight;py++)for(let px=0;px<outWidth;px++){
      const sx=Math.min(width-1,Math.floor(x+px/scale)),sy=Math.min(height-1,Math.floor(y+py/scale)),src=(sy*width+sx)*4,dst=(py*outWidth+px)*4;
      const was=lp[src]<128,is=rp[src]<128,added=!was&&is,removed=was&&!is;
      const visible=view==='edits-added'?added:view==='edits-removed'?removed:added||removed;
      const color=visible?(added?[241,112,37]:[39,148,174]):[255,255,255];
      data[dst]=color[0];data[dst+1]=color[1];data[dst+2]=color[2];data[dst+3]=255;
    }
    ctx.putImageData(a,0,0);
  }else throw Object.assign(Error('Vista de máscara desconocida.'),{code:'INVALID_INPUT'});
  const bytes=canvas.toBuffer('image/png');return {mime:'image/png',data:bytes.toString('base64'),sha256:createHash('sha256').update(bytes).digest('hex'),
    width:outWidth,height:outHeight,region,scale,view,compareWith:other?.id||null,backend:'@napi-rs/canvas',
    provenance:view.startsWith('edits-')?'detector versus effective; preprocessing may also contribute':'official detector/effective masks'};
}
module.exports={render};
