/* One-pass adaptive compaction on the active EditorDocument. The Python fitter is
 * mathematical only; Studio owns its document, exact mask, raster and history. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.StructuredCompaction=api;})(globalThis,()=>{
  'use strict';
  const VERSION=1,MAX_RASTER_PIXELS=16000000;
  const clone=value=>JSON.parse(JSON.stringify(value));
  const fail=(code,message)=>{throw Object.assign(new Error(message),{code});};
  const canonical=()=>globalThis.TrazosDeterministas?.canonical||
    (typeof require==='function'?require('../herramientas/trazos-deterministas/src/canonical.js'):null);
  const digest=value=>canonical().fingerprint(value).value;
  const hashString=value=>canonical().sha256(value);
  const errorResult=error=>({status:'rejected',errors:[{code:error.name==='AbortError'?'CANCELLED':error.code||'COMPACTION_FAILED',message:error.message||String(error)}]});
  const segments=(E,d)=>E.pathSegments(d).segments.length;
  const nodeCount=(E,d)=>1+E.pathSegments(d).segments.filter(s=>s.command!=='Z').length;
  const inkStroke=(ctx,stroke)=>{
    ctx.strokeStyle='#000';ctx.lineWidth=stroke.width;ctx.lineCap='round';ctx.lineJoin='round';
    ctx.stroke(new Path2D(stroke.d));
  };
  function svgData(doc,options={}){
    const esc=value=>String(value).replace(/[&"<>]/g,c=>({'&':'&amp;','"':'&quot;','<':'&lt;','>':'&gt;'}[c]));
    const paths=doc.strokes.map(s=>`<path id="${esc(s.id)}" d="${esc(s.d)}" fill="none" stroke="${esc(options.stroke||s.color)}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round"${options.opacity||s.visualOpacity?` opacity="${esc(options.opacity||s.visualOpacity)}"`:''}${s.visualDash?` stroke-dasharray="${esc(s.visualDash)}"`:''}/>`).join('');
    const background=options.background?`<image x="0" y="0" width="${doc.width}" height="${doc.height}" href="${esc(options.background)}"/>`:'';
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${doc.width}" height="${doc.height}" viewBox="0 0 ${doc.width} ${doc.height}">${background}${paths}</svg>`)}`;
  }
  function nodeSvgData(E,doc,proposed,ids,zoom=false,context=false){
    const esc=value=>String(value).replace(/[&"<>]/g,c=>({'&':'&amp;','"':'&quot;','<':'&lt;','>':'&gt;'}[c]));
    const selected=new Set(ids),before=doc.strokes.filter(s=>selected.has(s.id));
    const after=proposed.strokes.filter(s=>selected.has(s.id));
    const points=stroke=>{const path=E.pathSegments(stroke.d);return [path.start,...path.segments.filter(s=>s.command!=='Z').map(s=>s.end)];};
    let box=[0,0,doc.width,doc.height];
    if(zoom&&before.length===1){
      const coordinates=[...points(before[0]).flat(),...points(after[0]).flat(),
        ...E.pathSegments(before[0].d).segments.filter(s=>s.command==='C').flatMap(s=>s.values.slice(0,4)),
        ...E.pathSegments(after[0].d).segments.filter(s=>s.command==='C').flatMap(s=>s.values.slice(0,4))];
      let lowX=Infinity,lowY=Infinity,highX=-Infinity,highY=-Infinity;
      for(let i=0;i<coordinates.length;i+=2){lowX=Math.min(lowX,coordinates[i]);highX=Math.max(highX,coordinates[i]);lowY=Math.min(lowY,coordinates[i+1]);highY=Math.max(highY,coordinates[i+1]);}
      const pad=Math.max(16,before[0].width*4),minX=Math.max(0,lowX-pad),minY=Math.max(0,lowY-pad);
      box=[minX,minY,Math.max(1,Math.min(doc.width,highX+pad)-minX),Math.max(1,Math.min(doc.height,highY+pad)-minY)];
    }
    const radius=zoom?Math.max(4,Math.max(box[2],box[3])/55):Math.max(8,Math.min(doc.width,doc.height)/150);
    const draw=(strokes,color,shape)=>strokes.map(stroke=>{
      const markers=points(stroke).map(([x,y],i)=>shape==='circle'
        ?`<circle cx="${x}" cy="${y}" r="${radius}" fill="${color}" stroke="white" stroke-width="${radius*.4}"/>`
        :`<rect x="${x-radius}" y="${y-radius}" width="${radius*2}" height="${radius*2}" rx="${radius*.25}" fill="${color}" stroke="white" stroke-width="${radius*.4}"/>`).join('');
      return `<path d="${esc(stroke.d)}" fill="none" stroke="${color}" stroke-width="${Math.max(2,stroke.width*.55)}" stroke-linecap="round" stroke-linejoin="round" opacity=".8"/>${markers}`;
    }).join('');
    const surroundings=context?doc.strokes.filter(s=>!selected.has(s.id)).map(s=>`<path d="${esc(s.d)}" fill="none" stroke="#9ca3af" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round" opacity=".35"/>`).join(''):'';
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${zoom?720:doc.width}" height="${zoom?540:doc.height}" viewBox="${box.join(' ')}">${surroundings}${draw(before,'#1359d1','circle')}${draw(after,'#ed6319','rect')}</svg>`)}`;
  }
  function nodeLayerSvgData(E,doc,ids,color,shape){
    const selected=new Set(ids),radius=selected.size>300?Math.max(1,Math.min(1.3,Math.min(doc.width,doc.height)/700)):Math.max(2,Math.min(2.5,Math.min(doc.width,doc.height)/380));
    const markers=doc.strokes.filter(stroke=>selected.has(stroke.id)).map(stroke=>{
      const path=E.pathSegments(stroke.d),points=[path.start,...path.segments.filter(segment=>segment.command!=='Z').map(segment=>segment.end)];
      return points.map(([x,y])=>shape==='circle'
        ?`<circle cx="${x}" cy="${y}" r="${radius}" fill="${color}" fill-opacity=".8" stroke="#fff" stroke-width=".45"/>`
        :`<rect x="${x-radius}" y="${y-radius}" width="${radius*2}" height="${radius*2}" rx=".35" fill="${color}" fill-opacity=".8" stroke="#fff" stroke-width=".45"/>`).join('');
    }).join('');
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${doc.width}" height="${doc.height}" viewBox="0 0 ${doc.width} ${doc.height}">${markers}</svg>`)}`;
  }
  async function progress(options,stage){if(typeof options?.onProgress==='function'){try{options.onProgress(stage);}catch{}}await new Promise(resolve=>setTimeout(resolve,0));if(options?.signal?.aborted)fail('CANCELLED','Simulación cancelada.');}
  function canvas(width,height){if(globalThis.TrazoCanvas2D?.create)return globalThis.TrazoCanvas2D.create(width,height);
    const node=document.createElement('canvas');node.width=width;node.height=height;return node;}
  function vectorInk(doc){
    const node=canvas(doc.width,doc.height),ctx=node.getContext('2d',{willReadFrequently:true});
    for(const stroke of doc.strokes)inkStroke(ctx,stroke);
    const rgba=ctx.getImageData(0,0,doc.width,doc.height).data,ink=new Uint8Array(doc.width*doc.height);
    for(let i=0;i<ink.length;i++)ink[i]=rgba[4*i+3]>=128?1:0;
    return ink;
  }
  function loadMask(png,width,height){
    return new Promise((resolve,reject)=>{
      const image=new Image();image.onload=()=>{
        if(image.naturalWidth!==width||image.naturalHeight!==height){reject(Object.assign(new Error('Dimensiones de máscara distintas del documento.'),{code:'MASK_DIMENSIONS'}));return;}
        try{const ctx=canvas(width,height).getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0);const rgba=ctx.getImageData(0,0,width,height).data,ink=new Uint8Array(width*height);
          for(let i=0;i<ink.length;i++){const k=4*i,v=rgba[k];
            if((v!==0&&v!==255)||rgba[k+1]!==v||rgba[k+2]!==v||rgba[k+3]!==255)
              fail('MASK_INVALID','La máscara estructural debe ser PNG binario opaco de tinta negra y fondo blanco.');
            ink[i]=v===0?1:0;
          }resolve(ink);
        }catch(error){reject(error);}
      };image.onerror=()=>reject(Object.assign(new Error('PNG de máscara inválido.'),{code:'MASK_INVALID'}));image.src=`data:image/png;base64,${png}`;
    });
  }
  function bboxAdd(box,x,y){box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);}
  function comparison(mask,initial,current,candidate,width,height,visual=true){
    const counts={maskPixels:0,initialCovered:0,currentCovered:0,candidateCovered:0,initialMissing:0,currentMissing:0,candidateMissing:0,
      currentOutside:0,candidateOutside:0,newLoss:0,recovered:0,newOutside:0,removedOutside:0,intersection:0,union:0};
    const loss=[Infinity,Infinity,-Infinity,-Infinity],gain=[Infinity,Infinity,-Infinity,-Infinity],regions=new Map();
    const absolute=visual?new Uint8ClampedArray(width*height*4):null,delta=visual?new Uint8ClampedArray(width*height*4):null;
    for(let i=0;i<mask.length;i++){
      const m=!!mask[i],r=!!initial[i],n=!!current[i],c=!!candidate[i],x=i%width,y=(i-x)/width,k=i*4;
      if(m){counts.maskPixels++;if(r)counts.initialCovered++;else counts.initialMissing++;if(n)counts.currentCovered++;else counts.currentMissing++;if(c)counts.candidateCovered++;else counts.candidateMissing++;}
      if(n&&!m)counts.currentOutside++;if(c&&!m)counts.candidateOutside++;
      if(m&&c)counts.intersection++;if(m||c)counts.union++;
      if(m&&n&&!c){counts.newLoss++;bboxAdd(loss,x,y);const cell=`${Math.floor(x/64)},${Math.floor(y/64)}`;regions.set(cell,(regions.get(cell)||0)+1);}
      if(m&&!n&&c){counts.recovered++;bboxAdd(gain,x,y);}
      if(!m&&!n&&c)counts.newOutside++;if(!m&&n&&!c)counts.removedOutside++;
      // Gray=agreement, blue=missing mask ink, red=extra vector ink, green=recovered ink.
      if(visual){if(m&&c){absolute[k]=absolute[k+1]=absolute[k+2]=130;absolute[k+3]=185;}
        else if(m){absolute[k]=45;absolute[k+1]=115;absolute[k+2]=245;absolute[k+3]=210;}
        else if(c){absolute[k]=235;absolute[k+1]=55;absolute[k+2]=55;absolute[k+3]=200;}
        if(m&&n&&!c){delta[k]=45;delta[k+1]=115;delta[k+2]=245;delta[k+3]=225;}
        else if(m&&!n&&c){delta[k]=45;delta[k+1]=190;delta[k+2]=95;delta[k+3]=225;}
        else if(!m&&!n&&c){delta[k]=235;delta[k+1]=55;delta[k+2]=55;delta[k+3]=215;}}
    }
    const image=data=>{const node=canvas(width,height),ctx=node.getContext('2d');ctx.putImageData(new ImageData(data,width,height),0,0);return node.toDataURL('image/png');};
    const box=value=>value[0]===Infinity?null:value;
    return {metrics:{...counts,iou:counts.union?counts.intersection/counts.union:1,maskCoverage:counts.maskPixels?counts.candidateCovered/counts.maskPixels:1,
      precision:counts.candidateCovered+counts.candidateOutside?counts.candidateCovered/(counts.candidateCovered+counts.candidateOutside):1,
      lossBounds:box(loss),gainBounds:box(gain),lossRegions:[...regions].sort((a,b)=>b[1]-a[1]).slice(0,12).map(([cell,pixels])=>({cell,pixels})),
      method:'Studio Canvas 2D; native image pixels; alpha and grayscale threshold 128; round caps and joins; binary pixel counts'},
       absolute:visual?image(absolute):null,delta:visual?image(delta):null};
  }
  function localStrokeComparison(E,mask,current,candidate,width,height,documentCurrent,documentCandidate,visual=false){
    const G=globalThis.TrazosDeterministas?.geometry?.bind(E);
    if(!G)return {status:'indeterminate',reason:'geometry_bounds_unavailable'};
    const a=G.describe(current.d).bounds,b=G.describe(candidate.d).bounds,margin=Math.max(current.width,candidate.width)/2+3;
    const x0=Math.max(0,Math.floor(Math.min(a[0],b[0])-margin)),y0=Math.max(0,Math.floor(Math.min(a[1],b[1])-margin));
    const x1=Math.min(width,Math.ceil(Math.max(a[2],b[2])+margin)),y1=Math.min(height,Math.ceil(Math.max(a[3],b[3])+margin));
    const w=x1-x0,h=y1-y0;if(w<1||h<1)return {status:'indeterminate',reason:'empty_roi'};
    const render=stroke=>{const ctx=canvas(w,h).getContext('2d',{willReadFrequently:true});ctx.translate(-x0,-y0);inkStroke(ctx,stroke);
      const rgba=ctx.getImageData(0,0,w,h).data,ink=new Uint8Array(w*h);for(let i=0;i<ink.length;i++)ink[i]=rgba[4*i+3]>=128?1:0;return ink;};
    const before=render(current),after=render(candidate),counts={currentPixels:0,candidatePixels:0,loss:0,gain:0,lossOnMask:0,gainOnMask:0,lossOutsideMask:0,gainOutsideMask:0,hiddenLossByNeighbors:0};
    const pixels=visual?new Uint8ClampedArray(width*height*4):null;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,j=(y+y0)*width+x+x0,m=!!mask[j],old=!!before[i],next=!!after[i];
      if(old)counts.currentPixels++;if(next)counts.candidatePixels++;
      if(old&&!next){counts.loss++;if(m){counts.lossOnMask++;if(documentCurrent[j]&&documentCandidate[j])counts.hiddenLossByNeighbors++;}else counts.lossOutsideMask++;if(pixels){const k=4*j;pixels[k]=45;pixels[k+1]=115;pixels[k+2]=245;pixels[k+3]=225;}}
      if(!old&&next){counts.gain++;if(m)counts.gainOnMask++;else counts.gainOutsideMask++;if(pixels){const k=4*j;pixels[k]=235;pixels[k+1]=55;pixels[k+2]=55;pixels[k+3]=225;}}
    }
    const result={status:'measured',bounds:[x0,y0,x1,y1],...counts,attribution:'isolated stroke raster; overlaps assessed separately in document comparison'};
    if(pixels){const node=canvas(width,height);node.getContext('2d').putImageData(new ImageData(pixels,width,height),0,0);result.differences=node.toDataURL('image/png');}
    return result;
  }
  function integrity(before,after,ids){
    if(before.strokes.length!==after.strokes.length)return {ok:false,reason:'stroke_cardinality'};
    const allowed=new Set(ids),left=clone(before),right=clone(after);
    for(let i=0;i<left.strokes.length;i++){
      if(left.strokes[i].id!==right.strokes[i].id)return {ok:false,reason:'stroke_order'};
      if(allowed.has(left.strokes[i].id)){delete left.strokes[i].d;delete right.strokes[i].d;}
    }
    return {ok:digest(left)===digest(right),reason:digest(left)===digest(right)?null:'protected_fields_changed',protectedFingerprint:digest(left)};
  }
  function attach(E,adapter){
    const fitterFetch=(path,options)=>adapter.fitterFetch?adapter.fitterFetch(path,options):fetch(path,options);
    if(!E?.validate||!adapter?.read||!adapter?.commit||!canonical())fail('DEPENDENCY_MISMATCH','Falta EditorDocument, la fachada o la huella canónica.');
    let session=null,proposal=null,trajectory=null,calculation=null,serial=0;const scopes=new WeakMap(),receipts=new Map();
    const sessionId=globalThis.crypto?.randomUUID?.()||`compaction-${Date.now()}-${Math.random()}`;
    const stamp=()=>{const scope=adapter.scope();if(!scopes.has(scope))scopes.set(scope,`${sessionId}:${++serial}`);return {documentId:adapter.documentId?.()||scopes.get(scope),revision:adapter.revision(),fingerprint:digest(adapter.read())};};
    const active=()=>{if(!adapter.available())fail('NOT_AVAILABLE','No hay documento vectorial activo.');return adapter.read();};
    const maskInfo=()=>{const m=adapter.mask?.()||{},availability=m.availability||{},current=!!m.png&&availability.available===true&&availability.freshness==='current'&&availability.polarity==='ink=0 black; background=255 white'&&!m.stale;
      return {status:current?'verified':m.png?'stale':'missing',verified:current,sha256:m.png?hashString(m.png):null,configuration:m.configuration||null,availability:clone(availability),png:m.png||null};};
    const publicMask=m=>({status:m.status,verified:m.verified,sha256:m.sha256,availability:m.availability,configuration:m.configuration});
    const reference=doc=>{
      if(session)return session;
      const mask=maskInfo();session={version:VERSION,id:globalThis.crypto?.randomUUID?.()||`reference-${Date.now()}`,createdAt:new Date().toISOString(),
        width:doc.width,height:doc.height,initialFingerprint:digest(doc),strokes:Object.fromEntries(doc.strokes.map(s=>[s.id,{d:s.d,width:s.width}])),maskSha256:mask.sha256,
        appliedPasses:[],parameters:[],warnings:[]};return session;
    };
    const selectIds=(doc,request={})=>{
      let ids=request.strokeIds,scope=request.scope||'selected';
      if(Array.isArray(ids)&&ids.length){}else if(scope==='all')ids=doc.strokes.map(s=>s.id);
      else if(scope==='selected'||scope==='lasso')ids=adapter.selection();
      else if(scope==='zone')ids=doc.strokes.filter(s=>s.zone===request.zoneId).map(s=>s.id);
      else if(scope==='pass')ids=doc.strokes.filter(s=>s.pass===request.pass).map(s=>s.id);
      else if(scope==='group'){const group=doc.groups.find(g=>g.id===request.groupId);ids=group?.members||[];}
      else fail('INVALID_SCOPE','Alcance de compactación desconocido.');
      if(!Array.isArray(ids)||!ids.length)fail('EMPTY_SELECTION','Selecciona al menos un recorrido.');
      if(ids.length>50000||new Set(ids).size!==ids.length||ids.some(id=>!doc.strokes.some(s=>s.id===id)))fail('INVALID_SELECTION','Selección de recorridos inválida.');
      return ids;
    };
    const activePasses=(doc,ref=session)=>{if(!ref)return 0;const fp=digest(doc);if(fp===ref.initialFingerprint)return 0;
      for(let i=ref.appliedPasses.length-1;i>=0;i--)if(ref.appliedPasses[i].afterFingerprint===fp)return i+1;
      return ref.appliedPasses.length;};
    const stats=(doc,ref=session)=>{const initial=ref?Object.values(ref.strokes).reduce((sum,s)=>sum+segments(E,s.d),0):doc.strokes.reduce((sum,s)=>sum+segments(E,s.d),0),current=doc.strokes.reduce((sum,s)=>sum+segments(E,s.d),0);
      return {segmentsInitial:initial,segmentsCurrent:current,segmentsProposed:proposal?.statistics?.segmentsProposed??current,reductionAccumulated:initial-current,paths:doc.strokes.length,passesApplied:activePasses(doc,ref)};};
    const requestGuard=(request,kind)=>{
      if(typeof request.requestId!=='string'||!request.requestId.trim()||request.requestId.length>128)fail('INVALID_REQUEST_ID','Se requiere un identificador único de petición.');
      const requestHash=digest({kind,request}),existing=receipts.get(request.requestId);
      if(existing){if(existing.requestHash!==requestHash)fail('REQUEST_CONFLICT','El identificador de petición ya se utilizó.');return clone(existing.receipt);}
      if(!request.expected||!canonical().equal(request.expected,stamp()))fail('STALE_DOCUMENT','El documento, la revisión o la sesión han cambiado.');
      return null;
    };
    function status(){try{const doc=active(),expected=stamp(),mask=maskInfo();if(proposal&&(!canonical().equal(expected,proposal.expected)||mask.sha256!==proposal.maskSha256))proposal=null;
      if(trajectory&&(!canonical().equal(expected,trajectory.expected)||mask.sha256!==trajectory.maskSha256)){
        if(calculation?.status==='running'||calculation?.status==='cancelling')calculation.controller.abort();else calculation=null;
        trajectory=null;}
      return {status:'ok',expected,reference:session?{id:session.id,createdAt:session.createdAt,initialFingerprint:session.initialFingerprint,maskSha256:session.maskSha256,strokes:Object.keys(session.strokes).length}:null,
        archivedReferences:(adapter.archive?.()||[]).map(entry=>({id:entry.id,reason:entry.reason,sourceReferenceId:entry.reference.id,passes:entry.reference.appliedPasses.length})),
        mask:publicMask(mask),statistics:stats(doc),passNumber:activePasses(doc)+1,proposalId:proposal?.id||null,selection:adapter.selection(),history:adapter.historyInfo?.()||null,
        calculation:calculationSummary(),alternatives:trajectory?{status:trajectory.status,reason:trajectory.reason,states:trajectory.states.length,selectedIndex:trajectory.selectedIndex}:null};
    }catch(error){return errorResult(error);}}
    async function simulate(request={},options={},internal=null){
      try{
        if(!internal&&(calculation?.status==='running'||calculation?.status==='cancelling'))fail('CALCULATION_BUSY','Espera o cancela el cálculo de alternativas.');
        if(!internal){trajectory=null;calculation=null;}
        await progress(options,'Preparando recorridos y referencias');
        const started=performance.now();
        const doc=internal?.doc||active(),expected=internal?.expected||stamp(),ids=selectIds(doc,request),tolerance=Number(request.tolerance);
        if(!Number.isFinite(tolerance)||tolerance<0.1||tolerance>2)fail('INVALID_TOLERANCE','La tolerancia debe estar entre 0,1 y 2 píxeles.');
        const ref=internal?.reference||reference(doc),mask=maskInfo();if(ref.width!==doc.width||ref.height!==doc.height)fail('REFERENCE_CONFLICT','La referencia R0 corresponde a otro lienzo.');
        if(ref.maskSha256&&mask.sha256&&ref.maskSha256!==mask.sha256)fail('MASK_CHANGED','La máscara efectiva cambió respecto a R0.');
        if(options.signal?.aborted)fail('CANCELLED','Simulación cancelada.');
        const paths=doc.strokes.filter(s=>ids.includes(s.id)).map(s=>({id:s.id,d:s.d,reference_d:ref.strokes[s.id]?.d||s.d,stroke_width:s.width}));
        const selectedSet=new Set(ids),context_paths=doc.strokes.filter(s=>!selectedSet.has(s.id)).map(s=>({id:s.id,d:s.d,stroke_width:s.width}));
        await progress(options,`Ajustando ${paths.length} recorridos`);
        const response=await fitterFetch('/api/compaction/simulate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({paths,context_paths,context_complete:true,tolerance,canvas_size:[doc.width,doc.height]}),signal:options.signal});
        if(!response.ok)fail('FITTER_FAILED',`El ajustador respondió ${response.status}: ${(await response.text()).slice(0,300)}`);
        const fitted=await response.json();if(!canonical().equal(stamp(),expected))fail('STALE_DOCUMENT','El documento cambió durante la simulación.');
        const candidates=Array.isArray(fitted.paths)?fitted.paths:[];if(candidates.length!==paths.length)fail('FITTER_INVALID','El ajustador devolvió una cardinalidad distinta.');
        const map=new Map(candidates.map(p=>[p.id,p])),hypothetical=clone(doc),changed=[];
        for(const s of hypothetical.strokes){const p=map.get(s.id);if(!p)continue;
          if(!['COMPACTED','INDETERMINATE'].includes(p.status)||p.candidate_d===s.d)continue;
          if(typeof p.candidate_d!=='string'||segments(E,p.candidate_d)>=segments(E,s.d))continue;
          s.d=p.candidate_d;changed.push(s.id);
        }
        E.validate(hypothetical);const contract=integrity(doc,hypothetical,changed);if(!contract.ok)fail('INTEGRITY_FAILED',contract.reason);
        await progress(options,'Preparando la comparación visual');
        const measures={status:'unavailable',reason:mask.status==='stale'?'mask_stale':'mask_missing'},visuals={original:null,current:null,proposal:null,overlay:null,nodes:null,nodeLayers:null,mask:null,differences:null,newDifferences:null,color:null,colorBackground:null,strokes:{}};
        if(changed.length){visuals.nodes=nodeSvgData(E,doc,hypothetical,changed,false,true);for(const id of changed){const before=doc.strokes.find(s=>s.id===id),after=hypothetical.strokes.find(s=>s.id===id);visuals.strokes[id]={nodes:nodeSvgData(E,doc,hypothetical,[id]),nodesZoom:nodeSvgData(E,doc,hypothetical,[id],true),nodeCounts:[nodeCount(E,before.d),nodeCount(E,after.d)]};}}
        let raster=null;
        if(doc.width*doc.height<=MAX_RASTER_PIXELS){
          const original=clone(doc);for(const s of original.strokes)if(ref.strokes[s.id])s.d=ref.strokes[s.id].d;
          visuals.original=svgData(original);visuals.current=svgData(doc);visuals.proposal=svgData(hypothetical);
          visuals.nodeLayers={original:nodeLayerSvgData(E,original,changed,'#2867df','circle'),current:nodeLayerSvgData(E,doc,changed,'#2867df','circle'),proposal:nodeLayerSvgData(E,hypothetical,changed,'#e7651e','square')};
          visuals.overlay=svgData({...doc,strokes:[...hypothetical.strokes.map(s=>({...s,color:'#e7651e',visualOpacity:'.82'})),...doc.strokes.map(s=>({...s,color:'#2867df',visualOpacity:'.92',visualDash:'6 5'}))]});
          const color=adapter.color?.();if(color?.data&&color?.mime){const background=`data:${color.mime};base64,${color.data}`;visuals.color=svgData(hypothetical,{background});visuals.colorBackground=svgData({...doc,strokes:[]},{background});}
          if(mask.verified){
            await progress(options,'Midiendo cobertura de máscara y diferencias');
            try{const maskPixels=await loadMask(mask.png,doc.width,doc.height);if(options.signal?.aborted)fail('CANCELLED','Simulación cancelada.');
              const originalInk=vectorInk(original),currentInk=vectorInk(doc),candidateInk=vectorInk(hypothetical);
              raster=comparison(maskPixels,originalInk,currentInk,candidateInk,doc.width,doc.height);
              Object.assign(measures,{status:'verified',...raster.metrics});delete measures.reason;visuals.mask=`data:image/png;base64,${mask.png}`;visuals.differences=raster.absolute;visuals.newDifferences=raster.delta;
              let detailed=0;
              for(const id of changed){if(options.signal?.aborted)fail('CANCELLED','Simulación cancelada.');
                const old=doc.strokes.find(s=>s.id===id),next=hypothetical.strokes.find(s=>s.id===id);
                const local=localStrokeComparison(E,maskPixels,old,next,doc.width,doc.height,currentInk,candidateInk,detailed<8);
                const entry=map.get(id);entry.metrics={...entry.metrics,maskLocal:{...local,differences:undefined}};
                if(local.differences){Object.assign(visuals.strokes[id],{differences:local.differences,bounds:local.bounds});detailed++;}
              }
            }catch(error){if(error.code==='CANCELLED')throw error;measures.status='indeterminate';measures.reason=error.code||'raster_failed';}
          }
        }else{measures.status='indeterminate';measures.reason='raster_size_limit';}
        await progress(options,'Preparando los resultados');
        const strokes=candidates.map(p=>{
          let state=p.status,reason=[...(p.reasons||[])],warnings=[...(p.warnings||[])];
          if(changed.includes(p.id)){
            if(measures.status==='verified'){warnings=warnings.filter(w=>w!=='mask_raster_pending');reason=reason.filter(r=>r!=='awaiting_mask_evidence');}
            if(measures.status==='verified'&&!warnings.includes('neighbor_topology_not_certified')&&!warnings.includes('self_topology_not_certified'))state='COMPACTED';
            else{state='INDETERMINATE';if(measures.status!=='verified')warnings.push(`Sin validación raster verificable: ${measures.reason}.`);}
            const local=p.metrics?.maskLocal;
            if(local?.lossOnMask>0)warnings.push(`Pérdida de tinta local: ${local.lossOnMask} píxeles; ${local.hiddenLossByNeighbors} ocultos por vecinos.`);
            if(p.metrics?.cumulative?.hausdorff_upper_px>tolerance)warnings.push('Desviación acumulada superior a la tolerancia de ajuste.');
          }
          return {...p,status:state,reasons:reason,warnings,accepted:state==='COMPACTED'};
        });
        const initial=stats(doc,ref),proposed=hypothetical.strokes.reduce((sum,s)=>sum+segments(E,s.d),0),statistics={...initial,segmentsProposed:proposed,reductionPass:initial.segmentsCurrent-proposed,
          compacted:strokes.filter(s=>s.status==='COMPACTED').length,unchanged:strokes.filter(s=>s.status==='UNCHANGED').length,
          rejected:strokes.filter(s=>s.status==='REJECTED').length,indeterminate:strokes.filter(s=>s.status==='INDETERMINATE').length,
          geometricDeviation:Math.max(0,...strokes.map(s=>s.metrics?.step?.hausdorff_upper_px||0)),
          cumulativeDeviation:Math.max(0,...strokes.map(s=>s.metrics?.cumulative?.hausdorff_upper_px||0)),
          mask:measures,elapsedMs:Math.round((performance.now()-started)*1000)/1000,fitElapsedMs:fitted.stats?.elapsed_ms??null};
        const aggregateWarnings=[];
        if(measures.status==='verified'&&measures.newLoss>0)aggregateWarnings.push(`La propuesta conjunta pierde ${measures.newLoss} píxeles de tinta de la máscara.`);
        if(measures.status==='verified'&&measures.newOutside>0)aggregateWarnings.push(`La propuesta conjunta añade ${measures.newOutside} píxeles fuera de la máscara.`);
        const id=globalThis.crypto?.randomUUID?.()||`proposal-${Date.now()}`;
        if(!internal)proposal={id,expected,beforeFingerprint:expected.fingerprint,referenceId:ref.id,maskSha256:mask.sha256,tolerance,ids,strokes,statistics,visuals,
          candidates:Object.fromEntries(strokes.filter(s=>changed.includes(s.id)).map(s=>[s.id,s.candidate_d])),hypotheticalFingerprint:digest(hypothetical),createdAt:new Date().toISOString()};
        return {status:'simulated',proposalId:id,expected,reference:{id:ref.id,createdAt:ref.createdAt},mask:publicMask(mask),tolerance,hasApplicableCandidates:changed.length>0,statistics,strokes,
          warnings:[...new Set([...strokes.flatMap(s=>s.warnings||[]),...aggregateWarnings])],visuals,integrity:contract,candidateFingerprint:digest(hypothetical),passNumber:internal?.passNumber||activePasses(doc,ref)+1,historyEntries:0};
      }catch(error){if(!internal)proposal=null;return errorResult(error);}
    }
    async function verifySubset(before,after,ids,signal){
      const response=await fitterFetch('/api/compaction/verify-subset',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({current_paths:before.strokes.map(s=>({id:s.id,d:s.d,stroke_width:s.width})),candidate_paths:after.strokes.filter(s=>ids.includes(s.id)).map(s=>({id:s.id,d:s.d,stroke_width:s.width})),canvas_size:[before.width,before.height]}),signal});
      if(!response.ok)fail('SUBSET_VERIFY_FAILED',`El verificador respondió ${response.status}.`);
      return response.json();
    }
    const calculationSummary=()=>calculation?{status:calculation.status,stage:calculation.stage,passNumber:calculation.passNumber,statesReady:calculation.statesReady,segmentsCurrent:calculation.segmentsCurrent,reason:calculation.reason||null}:null;
    const stateSummary=state=>({index:state.index,passNumber:state.passNumber,segments:state.segments,reductionFromStart:state.reductionFromStart,reductionFromOriginal:state.reductionFromOriginal,
      reductionPass:state.reductionPass,warnings:clone(state.warnings),requiresExplicitAcceptance:state.requiresExplicitAcceptance,statistics:clone(state.statistics),verification:clone(state.verification||null),fingerprint:state.fingerprint});
    const requireTrajectory=()=>{
      if(!trajectory)fail('CALCULATION_MISSING','Calcula las optimizaciones para explorar alternativas.');
      if(!canonical().equal(stamp(),trajectory.expected)||maskInfo().sha256!==trajectory.maskSha256)fail('STALE_DOCUMENT','El documento o la máscara cambiaron desde el cálculo.');
      return trajectory;
    };
    function calculationStatus(){return calculationSummary()||{status:'idle',statesReady:trajectory?.states.length||0};}
    function cancelCalculation(){if(!calculation||calculation.status!=='running')return {status:'no_change'};calculation.controller.abort();calculation.status='cancelling';calculation.stage='Cancelando cálculo…';return calculationSummary();}
    function discardAlternatives(){if(calculation?.status==='running'||calculation?.status==='cancelling')return errorResult(Object.assign(new Error('Cancela primero el cálculo activo.'),{code:'CALCULATION_BUSY'}));
      const had=!!trajectory;trajectory=null;calculation=null;return {status:had?'discarded':'no_change'};}
    function listStates(){try{const run=requireTrajectory();return {status:run.status,reason:run.reason||null,selectedIndex:run.selectedIndex,tolerance:run.tolerance,scope:run.scope,
      reference:{id:run.reference.id,initialFingerprint:run.reference.initialFingerprint},expected:clone(run.expected),states:run.states.map(stateSummary)};
    }catch(error){return errorResult(error);}}
    function compareStates(fromIndex,toIndex){
      try{const run=requireTrajectory(),target=run.states[toIndex],source=fromIndex===-1?run.originalDoc:run.states[fromIndex]?.doc;
        if(!target||!source)fail('INVALID_STATE','Estado de comparación desconocido.');
        const key=`${fromIndex}:${toIndex}`;if(run.comparisons.has(key))return run.comparisons.get(key);
        const changed=target.doc.strokes.filter((s,i)=>s.d!==source.strokes[i].d).map(s=>s.id),visuals=target.result.visuals||{};
        const result={status:'ok',fromIndex,toIndex,visuals:{...visuals,original:svgData(run.originalDoc),actual:svgData(run.baseDoc),current:svgData(source),proposal:svgData(target.doc),
          overlay:svgData({...source,strokes:[...target.doc.strokes.map(s=>({...s,color:'#e7651e',visualOpacity:'.82'})),...source.strokes.map(s=>({...s,color:'#2867df',visualOpacity:'.92',visualDash:'6 5'}))]}),
          nodeLayers:{original:nodeLayerSvgData(E,run.originalDoc,changed,'#2867df','circle'),actual:nodeLayerSvgData(E,run.baseDoc,changed,'#2867df','circle'),current:nodeLayerSvgData(E,source,changed,'#2867df','circle'),proposal:nodeLayerSvgData(E,target.doc,changed,'#e7651e','square')}}};
        run.comparisons.set(key,result);return result;
      }catch(error){return errorResult(error);}
    }
    function renderCurtain(request={}){
      try{
        const run=requireTrajectory(),fromIndex=request.fromIndex??-1,toIndex=request.toIndex??run.selectedIndex;
        const target=run.states[toIndex],source=fromIndex===-1?run.originalDoc:run.states[fromIndex]?.doc;
        if(!target||!source)fail('INVALID_STATE','Estado de comparación desconocido.');
        const position=request.position??0.5;
        if(typeof position!=='number'||!Number.isFinite(position)||position<0||position>1)fail('INVALID_POSITION','La posición de la cortinilla debe estar entre 0 y 1.');
        const roi=request.region??{x:0,y:0,width:source.width,height:source.height};
        if(!roi||!['x','y','width','height'].every(key=>typeof roi[key]==='number'&&Number.isFinite(roi[key]))||
          roi.x<0||roi.y<0||roi.width<=0||roi.height<=0||roi.x+roi.width>source.width||roi.y+roi.height>source.height)
          fail('INVALID_REGION','La región debe estar dentro del lienzo.');
        const diagnostic=request.diagnostic??'none';
        if(!['none','mask','differences','newDifferences'].includes(diagnostic))fail('INVALID_DIAGNOSTIC','Diagnóstico visual desconocido.');
        const compared=compareStates(fromIndex,toIndex);if(compared.status!=='ok')return compared;
        const visuals=compared.visuals,escape=value=>String(value).replace(/[&"<>]/g,c=>({'&':'&amp;','"':'&quot;','<':'&lt;','>':'&gt;'}[c]));
        const svgBody=url=>{
          if(!url?.startsWith('data:image/svg+xml'))return '';
          const sourceSvg=decodeURIComponent(url.slice(url.indexOf(',')+1));
          return sourceSvg.replace(/^<svg\b[^>]*>/,'').replace(/<\/svg>$/,'');
        };
        const image=url=>url?`<image x="0" y="0" width="${source.width}" height="${source.height}" href="${escape(url)}"/>`:'';
        const color=request.showColor?svgBody(visuals.colorBackground):'';
        const nodes=request.showNodes;
        const diagnosticImage=diagnostic==='none'?'':image(visuals[diagnostic]);
        const left=`${color}${svgBody(visuals.current)}${nodes?svgBody(visuals.nodeLayers?.current):''}${diagnostic==='mask'?diagnosticImage:''}`;
        const right=`${color}${svgBody(visuals.proposal)}${nodes?svgBody(visuals.nodeLayers?.proposal):''}${diagnosticImage}`;
        const divider=roi.x+roi.width*position;
        const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${roi.width}" height="${roi.height}" viewBox="${roi.x} ${roi.y} ${roi.width} ${roi.height}"><title>Cortinilla geométrica: referencia a la izquierda y estado elegido a la derecha</title><defs><clipPath id="curtain-left"><rect x="0" y="0" width="${divider}" height="${source.height}"/></clipPath><clipPath id="curtain-right"><rect x="${divider}" y="0" width="${source.width-divider}" height="${source.height}"/></clipPath></defs><rect x="0" y="0" width="${source.width}" height="${source.height}" fill="#fff"/><g clip-path="url(#curtain-left)">${left}</g><g clip-path="url(#curtain-right)">${right}</g><line x1="${divider}" x2="${divider}" y1="${roi.y}" y2="${roi.y+roi.height}" stroke="#111827" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
        return {status:'ok',fromIndex,toIndex,position,region:{...roi},diagnostic,visuals:{curtain:`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`},
          warnings:clone(target.warnings),statistics:clone(target.statistics),fingerprints:{reference:digest(source),selected:target.fingerprint}};
      }catch(error){return errorResult(error);}
    }
    function getState(index,compareWith=-1){try{const run=requireTrajectory(),state=run.states[index];if(!state)fail('INVALID_STATE','Estado calculado desconocido.');
      const compared=compareStates(compareWith,index);if(compared.status==='rejected')return compared;
      return {status:'ok',...stateSummary(state),selected:index===run.selectedIndex,compareWith,tolerance:run.tolerance,
        strokes:clone(state.result.strokes||[]),mask:clone(state.result.mask||null),visuals:compared.visuals};
    }catch(error){return errorResult(error);}}
    function selectState(index){try{const run=requireTrajectory();if(!run.states[index])fail('INVALID_STATE','Estado calculado desconocido.');run.selectedIndex=index;return {status:'selected',...stateSummary(run.states[index])};
    }catch(error){return errorResult(error);}}
    async function calculate(request={},options={}){
      if(calculation?.status==='running'||calculation?.status==='cancelling')return errorResult(Object.assign(new Error('Ya hay un cálculo activo.'),{code:'CALCULATION_BUSY'}));
      let abortListener=null;
      try{
        const doc=active(),expected=stamp(),tolerance=Number(request.tolerance);
        if(!Number.isFinite(tolerance)||tolerance<0.1||tolerance>2)fail('INVALID_TOLERANCE','La tolerancia debe estar entre 0,1 y 2 píxeles.');
        const ids=selectIds(doc,request),referenceState=reference(doc),mask=maskInfo();
        if(referenceState.width!==doc.width||referenceState.height!==doc.height)fail('REFERENCE_CONFLICT','La referencia R0 corresponde a otro lienzo.');
        if(referenceState.maskSha256&&mask.sha256&&referenceState.maskSha256!==mask.sha256)fail('MASK_CHANGED','La máscara efectiva cambió respecto a R0.');
        const controller=new AbortController();if(options.signal){abortListener=()=>controller.abort();options.signal.addEventListener('abort',abortListener,{once:true});if(options.signal.aborted)controller.abort();}
        const update=(stage,passNumber,statesReady,segmentsCurrent)=>{Object.assign(calculation,{stage,passNumber,statesReady,segmentsCurrent});try{options.onProgress?.(calculationSummary());}catch{}};
        proposal=null;trajectory=null;
        calculation={status:'running',stage:'Preparando referencias',passNumber:1,statesReady:0,segmentsCurrent:stats(doc,referenceState).segmentsCurrent,controller,reason:null};
        const originalDoc=clone(doc);for(const s of originalDoc.strokes)if(referenceState.strokes[s.id])s.d=referenceState.strokes[s.id].d;
        const baseStats=stats(doc,referenceState),baseVisuals={original:svgData(originalDoc),current:svgData(originalDoc),proposal:svgData(doc),colorBackground:null,mask:null,differences:null,newDifferences:null,strokes:{}};
        const color=adapter.color?.();if(color?.data&&color?.mime)baseVisuals.colorBackground=svgData({...doc,strokes:[]},{background:`data:${color.mime};base64,${color.data}`});
        let baselineMask={status:'unavailable',reason:mask.status==='stale'?'mask_stale':'mask_missing'};
        if(mask.verified&&doc.width*doc.height<=MAX_RASTER_PIXELS){
          await progress({signal:controller.signal},'Midiendo el estado inicial');
          try{const pixels=await loadMask(mask.png,doc.width,doc.height),a=vectorInk(originalDoc),b=vectorInk(doc),r=comparison(pixels,a,b,b,doc.width,doc.height);
            baselineMask={status:'verified',...r.metrics};baseVisuals.mask=`data:image/png;base64,${mask.png}`;baseVisuals.differences=r.absolute;baseVisuals.newDifferences=r.delta;
          }catch(error){if(error.code==='CANCELLED')throw error;baselineMask={status:'indeterminate',reason:error.code||'raster_failed'};}
        }
        const baseline={index:0,passNumber:0,doc:clone(doc),fingerprint:digest(doc),segments:baseStats.segmentsCurrent,reductionFromStart:0,reductionFromOriginal:baseStats.reductionAccumulated,reductionPass:0,
          warnings:[],requiresExplicitAcceptance:false,verification:null,statistics:{...baseStats,segmentsProposed:baseStats.segmentsCurrent,reductionPass:0,mask:baselineMask},result:{visuals:baseVisuals,strokes:[],mask:publicMask(mask)}};
        trajectory={expected,maskSha256:mask.sha256,reference:referenceState,originalDoc,baseDoc:clone(doc),scope:request.scope||'selected',ids:[...ids],tolerance,
          states:[baseline],selectedIndex:0,status:'running',reason:null,comparisons:new Map()};
        update('Estado inicial preparado',1,1,baseline.segments);
        let current=clone(doc),reason='exhausted',errors=[];
        while(true){
          if(controller.signal.aborted){reason='cancelled';break;}
          if(!canonical().equal(stamp(),expected)||maskInfo().sha256!==mask.sha256){reason='stale_document';break;}
          const passNumber=trajectory.states.length;
          update(`Pasada ${passNumber}: preparando candidatos`,passNumber,trajectory.states.length,stats(current,referenceState).segmentsCurrent);
          const result=await simulate({scope:request.scope||'selected',strokeIds:ids,tolerance},{signal:controller.signal,onProgress:stage=>update(`Pasada ${passNumber}: ${stage}`,passNumber,trajectory.states.length,stats(current,referenceState).segmentsCurrent)},
            {doc:current,expected,reference:referenceState,passNumber});
          if(result.status==='rejected'){errors=result.errors||[];reason=errors[0]?.code==='CANCELLED'?'cancelled':errors[0]?.code||'calculation_failed';break;}
          if(!result.hasApplicableCandidates){reason='exhausted';break;}
          const next=clone(current),changed=[];const rows=new Map(result.strokes.map(s=>[s.id,s]));
          for(const s of next.strokes){const row=rows.get(s.id);if(!row||!['COMPACTED','INDETERMINATE'].includes(row.status)||typeof row.candidate_d!=='string'||row.candidate_d===s.d)continue;
            s.d=row.candidate_d;changed.push(s.id);}
          E.validate(next);const contract=integrity(current,next,changed);if(!contract.ok){reason='integrity_failed';break;}
          const nextSegments=stats(next,referenceState).segmentsCurrent,previousSegments=stats(current,referenceState).segmentsCurrent;
          if(!changed.length||nextSegments>=previousSegments||trajectory.states.some(s=>s.fingerprint===digest(next))){reason='non_convergence';break;}
          update(`Pasada ${passNumber}: verificando estructura`,passNumber,trajectory.states.length,previousSegments);
          const verified=await verifySubset(current,next,changed,controller.signal);
          if(verified.blocked||verified.status==='BLOCKED'){reason='structural_block';calculation.reason=(verified.reasons||[]).join(', ')||'Bloqueo estructural';break;}
          const cumulativeIds=next.strokes.filter((s,i)=>s.d!==doc.strokes[i].d).map(s=>s.id);
          const finalVerification=passNumber===1?verified:await verifySubset(doc,next,cumulativeIds,controller.signal);
          if(finalVerification.blocked||finalVerification.status==='BLOCKED'){reason='structural_block';calculation.reason=(finalVerification.reasons||[]).join(', ')||'Bloqueo estructural de consolidación';break;}
          const prior=trajectory.states.at(-1),warnings=[...new Set([...prior.warnings,...(result.warnings||[]),...(verified.warnings||[]),...(finalVerification.warnings||[]),
            ...(verified.indeterminate||verified.status==='INDETERMINATE'?['Verificación estructural indeterminada en esta pasada.']:[]),
            ...(finalVerification.indeterminate||finalVerification.status==='INDETERMINATE'?['Verificación estructural indeterminada al consolidar este estado.']:[])])];
          const state={index:trajectory.states.length,passNumber,doc:next,fingerprint:digest(next),segments:nextSegments,reductionFromStart:baseline.segments-nextSegments,
            reductionFromOriginal:baseStats.segmentsInitial-nextSegments,reductionPass:previousSegments-nextSegments,warnings,
            requiresExplicitAcceptance:warnings.length>0||result.strokes.some(s=>s.status==='INDETERMINATE'&&changed.includes(s.id)),verification:{step:verified,consolidation:finalVerification},
            statistics:{...result.statistics,segmentsCurrent:baseStats.segmentsCurrent,segmentsProposed:nextSegments,reductionPass:previousSegments-nextSegments,
              reductionAccumulated:baseStats.segmentsInitial-nextSegments},result};
          trajectory.states.push(state);current=next;update(`Pasada ${passNumber} calculada`,passNumber+1,trajectory.states.length,nextSegments);
        }
        if(!trajectory)fail('STALE_DOCUMENT','El documento o la máscara cambiaron durante el cálculo.');
        trajectory.status=reason==='exhausted'?'complete':reason==='cancelled'?'cancelled':reason==='structural_block'?'blocked':'stopped';trajectory.reason=reason;
        calculation.status=trajectory.status;calculation.reason=calculation.reason||reason;calculation.stage={exhausted:'No hay nuevas propuestas aprovechables.',cancelled:'Cálculo cancelado; el proyecto sigue intacto.',structural_block:'Bloqueo estructural efectivo.',non_convergence:'Cálculo detenido por falta de convergencia.'}[reason]||`Cálculo detenido: ${reason}.`;
        try{options.onProgress?.(calculationSummary());}catch{}
        return {status:trajectory.status,reason,statesReady:trajectory.states.length,selectedIndex:trajectory.selectedIndex,states:trajectory.states.map(stateSummary),expected:clone(expected),...(errors.length?{errors}:{})};
      }catch(error){const cancelled=calculation?.controller?.signal.aborted||error.name==='AbortError'||error.code==='CANCELLED';
        if(trajectory){trajectory.status=cancelled?'cancelled':'stopped';trajectory.reason=cancelled?'cancelled':error.code||'calculation_failed';}
        if(calculation){calculation.status=cancelled?'cancelled':'stopped';calculation.reason=cancelled?'cancelled':error.code||'calculation_failed';calculation.stage=cancelled?'Cálculo cancelado; el proyecto sigue intacto.':error.message||String(error);}
        if(cancelled)return {status:'cancelled',reason:'cancelled',statesReady:trajectory?.states.length||0,selectedIndex:trajectory?.selectedIndex||0,states:trajectory?.states.map(stateSummary)||[]};
        return errorResult(error);
      }finally{if(options.signal&&abortListener)options.signal.removeEventListener('abort',abortListener);}
    }
    async function applySelectedState(request={},options={}){
      try{if(calculation?.status==='running'||calculation?.status==='cancelling')fail('CALCULATION_BUSY','Espera o cancela el cálculo antes de aplicar.');
        const run=requireTrajectory(),state=run.states[run.selectedIndex];if(!state)fail('INVALID_STATE','Selecciona un estado calculado.');
        if(state.index===0)return {status:'no_change',historyEntries:0,statistics:stats(active())};
        if(state.requiresExplicitAcceptance&&!request.acceptWarnings)fail('EXPLICIT_ACCEPTANCE_REQUIRED','Acepta expresamente las advertencias acumuladas del estado elegido.');
        const before=active(),changed=state.doc.strokes.filter((s,i)=>s.d!==before.strokes[i].d).map(s=>s.id);
        if(!changed.length)return {status:'no_change',historyEntries:0,statistics:stats(before)};
        const id=globalThis.crypto?.randomUUID?.()||`proposal-${Date.now()}`,candidateMap=Object.fromEntries(state.doc.strokes.filter(s=>changed.includes(s.id)).map(s=>[s.id,s.d]));
        proposal={id,expected:run.expected,beforeFingerprint:run.expected.fingerprint,referenceId:run.reference.id,maskSha256:run.maskSha256,tolerance:run.tolerance,ids:changed,
          strokes:changed.map(strokeId=>({id:strokeId,status:state.requiresExplicitAcceptance?'INDETERMINATE':'COMPACTED',warnings:state.requiresExplicitAcceptance?['Advertencias acumuladas del estado elegido.']:[]})),
          statistics:state.statistics,visuals:state.result.visuals,candidates:candidateMap,hypotheticalFingerprint:state.fingerprint,createdAt:new Date().toISOString()};
        const result=await apply({requestId:request.requestId||`trajectory-${Date.now()}-${Math.random()}`,expected:run.expected,proposalId:id,acceptedStrokeIds:changed,acceptWarnings:!!request.acceptWarnings},options);
        if(result.status==='applied'||result.status==='applied_visualization_failed')trajectory=null;
        return result;
      }catch(error){return errorResult(error);}
    }
    async function apply(request={},options={}){
      try{
        if(calculation?.status==='running'||calculation?.status==='cancelling')fail('CALCULATION_BUSY','Espera o cancela el cálculo antes de aplicar.');
        await progress(options,'Comprobando selección y referencias');
        const replay=requestGuard(request,'apply');if(replay)return replay;
        const doc=active(),p=proposal;if(!p||request.proposalId!==p.id)fail('PROPOSAL_MISSING','Simula de nuevo la pasada.');
        if(digest(doc)!==p.beforeFingerprint||stamp().documentId!==p.expected.documentId||adapter.revision()!==p.expected.revision)fail('STALE_DOCUMENT','La propuesta quedó obsoleta.');
        const ids=request.acceptedStrokeIds||p.strokes.filter(s=>s.status==='COMPACTED').map(s=>s.id);
        if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>!Object.hasOwn(p.candidates,id)))fail('INVALID_SELECTION','Selección de candidatos inválida.');
        if(!ids.length)return {status:'no_change',proposalId:p.id,statistics:p.statistics,historyEntries:0};
        const warningsSelected=ids.filter(id=>{const s=p.strokes.find(row=>row.id===id);return s?.status==='INDETERMINATE'||s?.warnings?.length;});
        if(warningsSelected.length&&!request.acceptWarnings)fail('EXPLICIT_ACCEPTANCE_REQUIRED','Las advertencias o la evidencia insuficiente requieren aceptación explícita.');
        const mask=maskInfo();if(mask.sha256!==p.maskSha256||session.maskSha256&&mask.sha256!==session.maskSha256)fail('MASK_CHANGED','La máscara cambió desde la simulación.');
        const next=clone(doc);for(const s of next.strokes)if(ids.includes(s.id))s.d=p.candidates[s.id];
        E.validate(next);const contract=integrity(doc,next,ids);if(!contract.ok)fail('INTEGRITY_FAILED',contract.reason);
        // A selected subset is a new joint document: its structural and raster
        // interaction must be checked afresh before the single atomic commit.
        const subsetVerification=await verifySubset(doc,next,ids,options.signal);
        if(subsetVerification.blocked||subsetVerification.status==='BLOCKED')fail('STRUCTURAL_BLOCK',`El subconjunto presenta un defecto estructural: ${(subsetVerification.reasons||[]).join(', ')}`);
        if((subsetVerification.indeterminate||subsetVerification.status==='INDETERMINATE')&&!request.acceptWarnings)
          fail('EXPLICIT_ACCEPTANCE_REQUIRED','La topología del subconjunto es indeterminada; requiere aceptación explícita.');
        await progress(options,'Verificando cobertura del subconjunto');
        let subsetMask=null;if(mask.verified){const r0=clone(doc);for(const s of r0.strokes)if(session.strokes[s.id])s.d=session.strokes[s.id].d;
          subsetMask=comparison(await loadMask(mask.png,doc.width,doc.height),vectorInk(r0),vectorInk(doc),vectorInk(next),doc.width,doc.height,false).metrics;
        }
        const subsetWarnings=[];
        if(subsetMask?.newLoss>0)subsetWarnings.push(`Pérdida conjunta de tinta de la máscara: ${subsetMask.newLoss} píxeles; regiones ${JSON.stringify(subsetMask.lossRegions)}.`);
        if(subsetMask?.newOutside>0)subsetWarnings.push(`Tinta vectorial nueva fuera de la máscara: ${subsetMask.newOutside} píxeles.`);
        if(subsetWarnings.length&&!request.acceptWarnings)fail('EXPLICIT_ACCEPTANCE_REQUIRED',`El subconjunto presenta diferencias raster: ${subsetWarnings.join(' ')}`);
        if(!canonical().equal(stamp(),p.expected)||!adapter.available())fail('STALE_DOCUMENT','El documento cambió antes de aplicar.');
        await progress(options,'Aplicando cambios al documento');
        if(!canonical().equal(stamp(),p.expected)||!adapter.available())fail('STALE_DOCUMENT','El documento cambió antes de aplicar.');
        if(!adapter.commit(next,`Compactación adaptativa · pasada ${session.appliedPasses.length+1}`))return {status:'no_change',historyEntries:0};
        const pass={number:session.appliedPasses.length+1,tolerance:p.tolerance,ids:[...ids],afterD:Object.fromEntries(next.strokes.filter(s=>ids.includes(s.id)).map(s=>[s.id,s.d])),beforeFingerprint:p.beforeFingerprint,afterFingerprint:digest(next),
          segmentsBefore:stats(doc).segmentsCurrent,segmentsAfter:stats(next).segmentsCurrent,mask:subsetMask,limited:!mask.verified,createdAt:new Date().toISOString()};
        session.appliedPasses.push(pass);session.parameters.push({tolerance:p.tolerance,ids:[...ids]});proposal=null;trajectory=null;calculation=null;
        let result={status:'applied',requestId:request.requestId||null,affectedIds:[...ids],beforeFingerprint:p.beforeFingerprint,afterFingerprint:pass.afterFingerprint,
          integrity:contract,subsetVerification,statistics:stats(next),pass,historyEntries:1,warnings:[...(subsetVerification.warnings||[]),...subsetWarnings,...(pass.limited?['Aplicación geométrica limitada; máscara no verificada.']:[])]};
        try{adapter.afterCommit();}catch(error){result={...result,status:'applied_visualization_failed',errors:[{code:'RENDER_FAILED',message:error.message||String(error)}]};}
        await progress(options,'Actualizando el visor');
        receipts.set(request.requestId,{requestHash:digest({kind:'apply',request}),receipt:clone(result)});
        return result;
      }catch(error){return errorResult(error);}
    }
    function discard(request={}){if(!proposal||request.proposalId&&request.proposalId!==proposal.id)return {status:'no_change'};proposal=null;return {status:'discarded'};}
    function restore(request={}){try{if(calculation?.status==='running'||calculation?.status==='cancelling')fail('CALCULATION_BUSY','Espera o cancela el cálculo antes de restaurar.');
      const replay=requestGuard(request,'restore');if(replay)return replay;const doc=active();if(!session)fail('REFERENCE_MISSING','No hay referencia R0.');
      if(request.strokeIds!=null&&(!Array.isArray(request.strokeIds)||new Set(request.strokeIds).size!==request.strokeIds.length))fail('INVALID_SELECTION','Selección de restauración inválida.');
      const ids=request.strokeIds?.length?request.strokeIds:Object.keys(session.strokes);
      if(ids.some(id=>!session.strokes[id]||!doc.strokes.some(s=>s.id===id)))fail('REFERENCE_CONFLICT','La referencia no coincide con los recorridos actuales.');
      const next=clone(doc);for(const s of next.strokes)if(ids.includes(s.id)){
        if(s.width!==session.strokes[s.id].width)fail('REFERENCE_CONFLICT','El grosor de un recorrido cambió desde R0.');
        const known=new Set([session.strokes[s.id].d,...session.appliedPasses.map(pass=>pass.afterD?.[s.id]).filter(Boolean)]);
        if(!known.has(s.d))fail('REFERENCE_CONFLICT',`El recorrido ${s.id} contiene una modificación posterior ajena a la compactación.`);
        s.d=session.strokes[s.id].d;
      }
      const contract=integrity(doc,next,ids);if(!contract.ok)fail('INTEGRITY_FAILED',contract.reason);
      const before=digest(doc);if(!adapter.commit(next,'Restaurar referencia inicial de compactación'))return {status:'no_change',historyEntries:0};
      proposal=null;trajectory=null;calculation=null;session.appliedPasses.push({number:session.appliedPasses.length+1,restore:true,ids:[...ids],afterD:Object.fromEntries(next.strokes.filter(s=>ids.includes(s.id)).map(s=>[s.id,s.d])),beforeFingerprint:before,afterFingerprint:digest(next),createdAt:new Date().toISOString()});
      let result={status:'applied',requestId:request.requestId,affectedIds:ids,integrity:contract,statistics:stats(next),historyEntries:1};
      try{adapter.afterCommit();}catch(error){result={...result,status:'applied_visualization_failed',errors:[{code:'RENDER_FAILED',message:error.message||String(error)}]};}
      receipts.set(request.requestId,{requestHash:digest({kind:'restore',request}),receipt:clone(result)});return result;
    }catch(error){return errorResult(error);}}
    function transition(kind){try{if(calculation?.status==='running'||calculation?.status==='cancelling')fail('CALCULATION_BUSY','Espera o cancela el cálculo antes de cambiar el historial.');
      active();const ok=adapter[kind]();if(ok){proposal=null;trajectory=null;calculation=null;adapter.afterCommit();}return {status:ok?'applied':'no_change',historyEntries:0,statistics:stats(adapter.read())};}catch(error){return errorResult(error);}}
    function validate(data,doc){if(data==null)return true;if(!data||data.version!==VERSION||typeof data.id!=='string'||data.id.length>128||
      !/^[a-f0-9]{64}$/.test(data.initialFingerprint)||!(data.maskSha256===null||/^[a-f0-9]{64}$/.test(data.maskSha256))||
      data.width!==doc.width||data.height!==doc.height||!data.strokes||typeof data.strokes!=='object'||Array.isArray(data.strokes)||
      !Array.isArray(data.appliedPasses)||data.appliedPasses.length>10000||!Array.isArray(data.parameters)||data.parameters.length>10000||
      Object.keys(data.strokes).length!==doc.strokes.length)fail('INVALID_REFERENCE','Datos persistentes de compactación inválidos.');
      for(const [id,s] of Object.entries(data.strokes)){const current=doc.strokes.find(x=>x.id===id);if(!current||!s||typeof s.d!=='string'||!Number.isFinite(s.width)||s.width<=0)fail('INVALID_REFERENCE','Recorrido de referencia inválido.');E.pathSegments(s.d);}
      for(const pass of data.appliedPasses){if(!pass||!Array.isArray(pass.ids)||!pass.afterD||typeof pass.afterD!=='object'||Array.isArray(pass.afterD)||pass.ids.some(id=>!data.strokes[id]||typeof pass.afterD[id]!=='string'))fail('INVALID_REFERENCE','La referencia de una pasada es inválida.');for(const id of pass.ids)E.pathSegments(pass.afterD[id]);}
      return true;}
    function operationalState(){return {version:1,expected:stamp(),referenceId:session?.id||null,proposal:clone(proposal),
      trajectory:trajectory?{...trajectory,comparisons:undefined}:null,
      calculation:calculation?calculationSummary():null,receipts:[...receipts].map(([id,value])=>[id,clone(value)])};}
    function hydrateOperational(data){
      proposal=null;trajectory=null;calculation=null;receipts.clear();
      if(!data)return;
      if(data.version!==1||!canonical().equal(data.expected,stamp())||data.referenceId!==(session?.id||null))return;
      if(data.proposal)proposal=clone(data.proposal);
      if(data.trajectory){trajectory=clone(data.trajectory);trajectory.comparisons=new Map();
        if(!canonical().equal(trajectory.expected,stamp())||trajectory.reference?.id!==session?.id)trajectory=null;}
      if(data.calculation&&data.calculation.status!=='running'&&data.calculation.status!=='cancelling')calculation=clone(data.calculation);
      if(Array.isArray(data.receipts))for(const [id,value] of data.receipts)receipts.set(id,clone(value));
    }
    return Object.freeze({getCapabilities:()=>({name:'studio-adaptive-compaction',version:VERSION,entryPoint:'StudioEditor.compaction',ready:true,
      methods:['status','simulate','apply','discard','restore','undo','redo','calculate','calculationStatus','cancelCalculation','discardAlternatives','listStates','getState','compareStates','renderCurtain','selectState','applySelectedState','serialize','hydrate','validate','reset'],
      onePassPerSimulation:true,tolerance:{unit:'source image pixels',min:0.1,max:2,default:0.6},mask:'structural_effective; current and verified or limited mode',transaction:'EditorDocument.commit',reference:'persistent R0 geometry in editor.compaction',
      simulationVisuals:{geometry:['original','current','proposal','overlay'],nodeLayers:['original','current','proposal'],colorBackground:true,diagnostics:['mask','differences','newDifferences'],perStroke:['nodes','nodesZoom','differences']},
      alternatives:{mode:'progressive',baselineIndex:0,originalIndex:-1,calculationMutatesDocument:false,cancellable:true,
        comparison:'original or calculated state',comparisonModes:['curtain','side','overlay'],curtain:{default:true,position:'normalized 0..1 within region',region:'source-image pixels'},lifetime:'active Studio session',applyTransaction:'EditorDocument.commit'}}),
      status,simulate,apply,discard,restore,undo:()=>transition('undo'),redo:()=>transition('redo'),calculate,calculationStatus,cancelCalculation,discardAlternatives,listStates,getState,compareStates,renderCurtain,selectState,applySelectedState,
      operationalState,hydrateOperational,
      serialize:()=>session?clone(session):null,
      hydrate:data=>{validate(data,adapter.read());session=data?clone(data):null;proposal=null;trajectory=null;calculation=null;receipts.clear();},validate,
      reset:()=>{session=null;proposal=null;trajectory=null;calculation=null;receipts.clear();}});
  }
  return {attach,integrity,comparison};
});
