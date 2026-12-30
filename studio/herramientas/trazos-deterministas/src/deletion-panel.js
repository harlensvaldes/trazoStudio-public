/* Integrated deletion workflow. The independent inspector never loads or
   attaches this panel. Every mutation goes through the guarded public facade. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TrazosDeletionPanel=api;})(globalThis,()=>{
 'use strict';
 const requestId=()=>((typeof module==='object'&&module.exports)?require('../../../static/request-id.js'):globalThis.TrazoRequestId).create();
 const sameExpected=(a,b)=>a&&b&&a.documentId===b.documentId&&a.revision===b.revision&&a.fingerprint===b.fingerprint;
 const sameIds=(a,b)=>{if(a.length!==b.length)return false;const A=[...a].sort(),B=[...b].sort();return A.every((id,n)=>id===B[n]);};
 function rasterDifference(before,after,width,height){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>4000000||before.length!==width*height*4||after.length!==before.length)throw Error('Raster view dimensions differ or exceed the four-million-pixel limit.');
  const pixels=new Uint8ClampedArray(before.length);let changedPixels=0,maxChannelDifference=0;
  for(let i=0;i<before.length;i+=4){let changed=false;for(let channel=0;channel<4;channel++){const delta=Math.abs(before[i+channel]-after[i+channel]);if(delta)changed=true;maxChannelDifference=Math.max(maxChannelDifference,delta);}if(changed)changedPixels++;pixels[i]=255;pixels[i+1]=changed?0:255;pixels[i+2]=changed?180:255;pixels[i+3]=255;}
  return {pixels,changedPixels,totalPixels:width*height,width,height,maxChannelDifference};
 }
 async function rasterViews(renders){
  const A=renders.before,B=renders.after,width=A?.meta?.width,height=A?.meta?.drawingHeight;
  if(!A?.svg||!B?.svg||!Number.isInteger(width)||!Number.isInteger(height)||width!==B.meta?.width||height!==B.meta?.drawingHeight||JSON.stringify(A.meta.frame)!==JSON.stringify(B.meta.frame))throw Error('Before and after views do not share resolution and framing.');
  if(width*height>4000000)throw Error('Raster comparison exceeds the four-million-pixel limit.');
  const raster=async view=>{const url=URL.createObjectURL(new Blob([view.svg],{type:'image/svg+xml'}));try{const image=new Image();image.src=url;await image.decode();const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const context=canvas.getContext('2d',{willReadFrequently:true});if(!context)throw Error('Canvas 2D is unavailable.');
    // Crop the shared drawing region at the top. Footer/source/title/metadata
    // differ by construction and must never be treated as removed drawing ink.
    context.drawImage(image,0,0,width,height,0,0,width,height);return context.getImageData(0,0,width,height).data;}finally{URL.revokeObjectURL(url);}};
  const [before,after]=await Promise.all([raster(A),raster(B)]),difference=rasterDifference(before,after,width,height),canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;canvas.getContext('2d').putImageData(new ImageData(difference.pixels,width,height),0,0);return {...difference,png:canvas.toDataURL('image/png'),frame:A.meta.frame,method:'native-browser-canvas-rgba-exact-difference',userAgent:navigator.userAgent};
 }
 function createController(getApi,selection,options={}){
  let preview=null,pending=null,busy=false,phase='idle',serial=0,abort=null;
  const current=()=>{const api=getApi();if(!api)throw Error('The interface is not yet available.');const result=api.getDocument();if(result.status!=='ok')throw Error(result.errors?.map(e=>e.message).join(' ')||'No document available.');return result;};
  function valid(request){try{return Boolean(request)&&sameExpected(request.expected,current().expected)&&sameIds(request.ids,selection())&&(!options.isCurrent||options.isCurrent(request));}catch{return false;}}
  function canInspect(){return !busy&&Boolean(preview)&&valid(preview);}
  function canApply(){return canInspect()&&(!options.canApplyImpact||options.canApplyImpact(preview.impact));}
  function cancel(){if(phase==='applying')return false;serial++;abort?.abort();preview=null;pending=null;busy=false;phase='idle';return true;}
  async function simulate(config={}){
   if(phase==='applying')throw Error('An operation is running. Wait for its receipt before starting another operation.');
   cancel();const token=serial,source=current(),ids=[...selection()];if(options.validateIds)options.validateIds(ids);else if(!ids.length)throw Error('Select strokes to simulate deletion.');
   const request={expected:{...source.expected},ids,config:JSON.parse(JSON.stringify(options.normalizeConfig?options.normalizeConfig(config):config)),...JSON.parse(JSON.stringify(options.extraRequestFields?.()||{}))};pending=request;busy=true;phase='simulating';abort=new AbortController();
   try{const response=await getApi()[options.simulateMethod||'simulateDeleteStrokes'](request,{signal:abort.signal});if(token!==serial)return {status:'discarded'};
    if(response.status!=='simulated')throw Error(response.errors?.map(e=>e.message).join(' ')||'Simulation was rejected.');
    if(!valid(request)){preview=null;return {status:'discarded'};}
    preview={...request,impact:response.impact};return response;
   }finally{if(token===serial){busy=false;phase='idle';pending=null;}}
  }
  async function apply(requestId){
   if(!canApply())throw Error('A current simulation of the current selection is required.');const {impact,...prepared}=preview,request={...JSON.parse(JSON.stringify(prepared)),requestId};busy=true;phase='applying';
   try{return await getApi()[options.applyMethod||'deleteStrokes'](request);}finally{preview=null;pending=null;busy=false;phase='idle';}
  }
  function refresh(){if(phase==='applying')return false;if(preview&&!valid(preview)||pending&&!valid(pending)){cancel();return true;}return false;}
  return {simulate,apply,cancel,canApply,canInspect,refresh,get busy(){return busy;},get phase(){return phase;},get preview(){return preview;}};
 }
 function attach(container,o){
  const workflow={title:'Controlled deletion',name:'deletion',slug:'eliminacion',explanation:'A finding does not authorize deletion. Simulate the selection, examine the impact, and explicitly apply a reversible transaction.',...o.workflow};
  const element=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;},panel=element('details'),summary=element('summary',workflow.title);panel.className=workflow.className||'trazos-deletion-panel';panel.append(summary);container.append(panel);
  const explanation=element('p',workflow.explanation),selection=element('p'),simulate=element('button','Simulate '+workflow.name),apply=element('button','Apply '+workflow.name),cancel=element('button','Cancel simulation'),undo=element('button','Undo '+workflow.name+' / change'),redo=element('button','Redo change'),status=element('p','Select strokes in the inspector or editor.'),details=element('div'),views=element('div'),settings=element('details'),config=element('textarea');
  status.setAttribute('role','status');status.setAttribute('aria-live','polite');selection.setAttribute('aria-live','polite');
  for(const button of [simulate,apply,cancel,undo,redo])button.type='button';
  config.setAttribute('aria-label','Simulation settings for '+workflow.name+' JSON');config.value=JSON.stringify({inkCells:4096,maxSamples:128,...workflow.defaultConfig});config.style.cssText='width:100%;min-height:55px;box-sizing:border-box';settings.append(element('summary','Comparison and simulation limits'),config);
  panel.append(explanation,selection,simulate,apply,cancel,undo,redo,settings,status,details,views);
  const api=()=>o.api?.()||globalThis.StudioEditor?.organization,controller=createController(api,o.selection,workflow.controllerOptions||{});let currentImpact=null;
  const errorText=result=>result.errors?.map(e=>e.message).join(' ')||result.status;
  function clear(){currentImpact=null;details.replaceChildren();views.replaceChildren();}
  function showReceipt(receipt){const section=element('details'),pre=element('pre',JSON.stringify(receipt,null,2)),download=element('button','Download receipt for '+workflow.name);pre.style.cssText='max-height:300px;overflow:auto;white-space:pre-wrap';download.type='button';download.onclick=()=>{const link=element('a'),url=URL.createObjectURL(new Blob([JSON.stringify(receipt,null,2)],{type:'application/json'}));link.href=url;link.download='recibo-'+workflow.slug+'-trazos.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};section.append(element('summary','Transaction receipt and observed state'),download,pre);details.append(section);}
  function fresh(){const changed=controller.refresh();if(changed){clear();status.textContent='Document or selection changed. Simulate again before applying.';}return !changed;}
  function refresh(){fresh();let now=null;try{now=api()?.getDocument();}catch{}const ok=now?.status==='ok',ids=o.selection();selection.textContent=`${ids.length} selected strokes${ids.length?' · '+ids.slice(0,12).join(', '):''}${ids.length>12?' … (full list in simulation evidence)':''}`;selection.style.overflowWrap='anywhere';simulate.disabled=!ok||!ids.length||controller.busy;apply.disabled=!controller.canApply();cancel.disabled=controller.phase!=='simulating';config.disabled=controller.busy;undo.disabled=!ok||controller.busy||!now.history?.past;redo.disabled=!ok||controller.busy||!now.history?.future;workflow.onRefresh?.({busy:controller.busy,phase:controller.phase});}
  function show(impact){clear();currentImpact=impact;const coverage=impact.coverage||{},fmt=n=>typeof n==='number'?n.toFixed(3):'unavailable';
   if(workflow.describeImpact){for(const line of workflow.describeImpact(impact))details.append(element('p',line));}else details.append(element('p',`Removed length: ${fmt(impact.removedLength)} px. Estimated exclusive ink removed: ${fmt(coverage.lostInkArea)} px². Coverage preserved by the union of remaining strokes: ${fmt(coverage.retainedCoverageArea)} px².`));
   details.append(element('p',`Geometric comparison ${coverage.status==='complete'?'complete under active limits':'PARTIAL or unresolved'}; not equivalent to an exact raster comparison. The operation may alter timing and colorable regions even if no exclusive ink is detected.`));
   const warnings=element('ul');for(const warning of impact.warnings||[])warnings.append(element('li',warning));if(!warnings.children.length)warnings.append(element('li','Absence of warnings does not prove visual or temporal equivalence.'));details.append(warnings);
   const evidence=element('details'),json=element('pre',JSON.stringify({...impact,renders:undefined},null,2));json.style.cssText='max-height:300px;overflow:auto;white-space:pre-wrap';evidence.append(element('summary','References, connectivity, sequence and measurements'),json);details.append(evidence);
   const rasterButton=element('button','Compare view pixels'),rasterResult=element('div');rasterButton.type='button';details.append(rasterButton,rasterResult);
   rasterButton.onclick=async()=>{if(!fresh()||!controller.canInspect()||currentImpact!==impact)return;rasterButton.disabled=true;rasterResult.replaceChildren(element('p','Rasterizing drawing areas only, without captions or metadata…'));try{const compared=await rasterViews(impact.renders);if(!fresh()||!controller.canInspect()||currentImpact!==impact)return;const caption=element('p',`${compared.changedPixels} different RGBA pixels out of ${compared.totalPixels} · ${compared.width} × ${compared.height} px. Magenta = exact difference between these two browser-rasterized views.`),image=element('img');image.alt='Raster difference between before and simulated after views';image.src=compared.png;image.style.cssText='width:100%;height:auto';rasterResult.replaceChildren(caption,element('p','Does not compare the original source raster or certify opacity, additional styles, artistic or temporal equivalence. Antialiasing and the browser affect this measurement.'),element('p',`Method: ${compared.method}. Browser: ${compared.userAgent}. Framing: ${compared.frame.join(', ')}.`),image);const download=element('a','Download raster difference PNG');download.href=compared.png;download.download='diferencia-raster-simulacion.png';rasterResult.append(download);}catch(e){if(currentImpact===impact)rasterResult.replaceChildren(element('p','Could not compare rendering: '+e.message));}finally{rasterButton.disabled=false;}};
   for(const [key,title]of [...(workflow.extraViewEntries||[]),['before','Before'],['after','Simulated after'],['difference','Estimated geometric difference']]){const data=impact.renders?.[key];if(!data?.svg)continue;const view=element('details'),box=element('div'),enlarge=element('button','Enlarge '+title.toLowerCase());view.open=key==='difference'||key==='connector';view.append(element('summary',title));box.innerHTML=data.svg;const svg=box.querySelector('svg');if(!svg)continue;svg.style.cssText='width:100%;height:auto;stroke:none;stroke-width:0';
    enlarge.type='button';enlarge.onclick=()=>{const dialog=element('dialog'),close=element('button','Close comparison');close.type='button';dialog.style.cssText='width:min(95vw,1100px);max-height:95vh;overflow:auto;background:white;color:#222';dialog.append(close,box.cloneNode(true));close.onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();};view.append(enlarge,box);views.append(view);
   }
  }
  simulate.onclick=async()=>{try{clear();const c=JSON.parse(config.value),promise=controller.simulate(c);status.textContent='Simulating without modifying document or history…';refresh();const result=await promise;if(result.status==='discarded'){status.textContent='Simulation discarded; query the document or selection again.';return;}show(result.impact);status.textContent='Simulation ready. Review before/after, differences and warnings before applying.';}catch(e){clear();status.textContent=e.message;}finally{refresh();}};
  cancel.onclick=()=>{if(!controller.cancel()){status.textContent='The operation is running. Wait for the receipt and use history if appropriate.';return;}clear();status.textContent='Simulation cancelled. The document was not modified.';refresh();};
  apply.onclick=async()=>{try{if(!fresh())return;const promise=controller.apply(requestId());status.textContent='Applying '+workflow.name+' explicitly…';refresh();const result=await promise;clear();showReceipt(result);status.textContent=result.status==='applied'?workflow.name[0].toUpperCase()+workflow.name.slice(1)+' applied in one transaction. You can undo it using history.':result.status==='applied_visualization_failed'?'The document was modified, but visualization failed. Use history or reconcile the receipt before retrying.':result.status==='indeterminate'?'Indeterminate result. Check the document and receipt before retrying.':`Operation not applied: ${errorText(result)}`;}catch(e){status.textContent=e.message;}finally{refresh();}};
  for(const [button,method]of [[undo,'undo'],[redo,'redo']])button.onclick=async()=>{try{if(!controller.cancel())throw Error('An operation is running. Wait for its receipt before using history.');clear();const now=api().getDocument();if(now.status!=='ok')throw Error(errorText(now));const result=await api()[method]({expected:now.expected});status.textContent=result.status==='applied'?method==='undo'?'Change undone using existing history.':'Change redone using existing history.':errorText(result);}catch(e){status.textContent=e.message;}finally{refresh();}};
  config.addEventListener('input',()=>{if(!controller.cancel())return;clear();status.textContent='Settings changed. Simulate again.';refresh();});
  refresh();return {panel,settings,refresh,reset:()=>{if(!controller.cancel())return false;clear();refresh();return true;},get phase(){return controller.phase;},get busy(){return controller.busy;},get impact(){return currentImpact;}};
 }
 return {createController,rasterDifference,rasterViews,attach,attachWorkflow:attach};
});
