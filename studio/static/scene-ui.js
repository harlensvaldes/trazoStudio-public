/* Scene Gate A — presentation and I/O around SceneDocument and SceneComposition. */
(function(){
  'use strict';
  const D=globalThis.SceneDocument,C=globalThis.SceneComposition,Canonical=globalThis.TrazosDeterministas.canonical,Delivery=globalThis.ProjectDelivery,SizeUI=globalThis.ProjectSizeUI,HistoryBudget=globalThis.SceneHistoryBudget;
  const $=id=>document.getElementById(id),canvas=$('scene-canvas'),ctx=canvas.getContext('2d'),stage=$('scene-stage'),paper=$('scene-paper'),scrollSpace=$('scene-scroll-space');
  const API='/api/headless/scenes/',MAX_HISTORY=64,MIN_ZOOM=.1,MAX_ZOOM=3,ZOOM_STEP=1.25;
  let scene=D.create(),autoCamera=true,selection=null,past=[],future=[],cache=new Map(),saved=D.fingerprint(scene),busy=null,drag=null,savePending=false,layout={k:1,dx:0,dy:0};
  // Viewport state is editor-only: never passed to SceneDocument or persisted.
  let timelineUI=null,wheelScale=null;
  const WHEEL_SCALE_IDLE_MS=180;
  let viewZoom=1,viewFit=true,viewportFormat='',pan=null,spacePan=false,stageHovered=false,layerDrag=null,viewSession=0;
  const fingerprint=()=>D.fingerprint(scene);
  let titleRendered=null;
  const titleField=$('scene-title');
  const titleDraft=()=>titleRendered!==null&&titleField.value.trim()!==scene.title;
  const dirty=()=>titleDraft()||fingerprint()!==saved;
  function updateTitleDirty(){const value=dirty();$('scene-save-state').dataset.dirty=String(value);$('scene-save-state').textContent=value?'Unsaved':'No changes';}
  function renderTitle(){if(titleRendered!==scene.title){titleField.value=scene.title;titleRendered=scene.title;}}
  function cancelTitleDraft(){titleField.value=scene.title;titleRendered=scene.title;updateTitleDirty();}
  function commitTitleDraft(){
    const title=titleField.value.trim();
    if(!title||title===scene.title){cancelTitleDraft();return true;}
    // Rename remains a single canonical/undo transaction, never per keystroke.
    if(!apply({op:'rename',title})){updateTitleDirty();return false;}
    cancelTitleDraft();return true;
  }
  const current=()=>scene.elements.find(e=>e.id===selection)||null;
  const entranceLabel=mode=>Array.from($('scene-element-entrance').options).find(option=>option.value===mode)?.textContent||'Draw strokes';
  const exitLabel=mode=>Array.from($('scene-element-exit').options).find(option=>option.value===mode)?.textContent||'Stay visible';
  const entranceBlocked=e=>Boolean(e&&scene.timeline?.version===2&&scene.timeline.clips.filter(c=>c.elementId===e.id).length>1);
  const resourceFor=e=>scene.assets.find(a=>a.id===e.assetId);
  // Use the installed catalog; no duplicate hand artwork or names in Scene.
  for(const asset of globalThis.HandAssets.options.catalog){
    const option=document.createElement('option');option.value=asset.id;option.textContent=asset.label;
    $('scene-element-hand').append(option);
  }
  const makeId=()=> 'e_'+globalThis.TrazoRequestId.create();
  const el=(tag,cls,text)=>{const a=document.createElement(tag);if(cls)a.className=cls;if(text!==undefined)a.textContent=text;return a;};
  const icon=id=>{const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS('http://www.w3.org/2000/svg','use');u.setAttribute('href','#'+id);svg.append(u);svg.setAttribute('aria-hidden','true');return svg;};
  const trunc=(v,n=120)=>String(v).slice(0,n);
  const safeName=name=>String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').trim().replace(/[. ]+$/g,'').slice(0,110)||'scene';
  const displayNumber=(v,d=4)=>String(Number(v.toFixed(d)));
  // Short display values do not round the persisted transform on an unrelated edit.
  function setNumeric(id,value,factor=1){const input=$(id);input.value=displayNumber(value*factor);input.dataset.display=input.value;}
  function readNumeric(id,original,factor=1){const input=$(id);return input.value===input.dataset.display?original:input.valueAsNumber/factor;}
  function notice(message,kind='info',{dismiss=true,cancel=false}={}){
    const banner=$('scene-banner');banner.hidden=false;banner.dataset.kind=kind;$('scene-banner-text').textContent=message;
    $('scene-cancel').hidden=!cancel;$('scene-dismiss').hidden=!dismiss;
  }
  function clearNotice(){if(!busy)$('scene-banner').hidden=true;}
  function errorMessage(error){return error?.message||String(error);}
  function report(error){notice(errorMessage(error),'error');}
  $('scene-dismiss').onclick=clearNotice;
  $('scene-cancel').onclick=()=>{if(busy){busy.controller.abort();notice('Cancelling…','info',{dismiss:false});}};
  function assertActive(job){if(busy!==job||job.controller.signal.aborted)throw new DOMException('Cancelled','AbortError');}
  async function perform(message,work,{loading=false}={}){
    if(busy||drag||pan||layerDrag||wheelScale||timelineUI?.dragging())return;const job={controller:new AbortController()};busy=job;notice(message,'info',{dismiss:false,cancel:true});syncDisabled();
    if(loading){$('scene-loading-spinner').hidden=false;$('scene-layout').setAttribute('aria-busy','true');}
    try{if(loading){await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));assertActive(job);}await work(job);}
    catch(error){if(error.name==='AbortError'||job.controller.signal.aborted)notice('Operation cancelled; the scene was not replaced.');else report(error);}
    finally{if(busy===job){busy=null;if(loading){$('scene-loading-spinner').hidden=true;$('scene-layout').setAttribute('aria-busy','false');}}syncDisabled();requestAnimationFrame(fit);}
  }
  async function post(name,value,job){
    assertActive(job);
    const response=await globalThis.TrazoHeadless.fetch(API+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value),signal:job.controller.signal});
    let data;try{data=await response.json();}catch{throw new Error('Headless returned an invalid response ('+response.status+').');}
    assertActive(job);
    if(!response.ok){const detail=data?.detail;throw new Error((typeof detail==='string'?detail:detail?.message)||'Headless Scene operation failed ('+response.status+').');}
    return data;
  }
  function verifiedPng(data){
    if(typeof data?.data!=='string'||typeof data.sha256!=='string'||!Number.isInteger(data.width)||data.width<1||!Number.isInteger(data.height)||data.height<1)throw new Error('Incomplete Headless PNG preview.');
    let raw;try{raw=atob(data.data);}catch{throw new Error('Invalid Headless PNG preview.');}
    const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
    if(bytes.length<8||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)||Canonical.sha256(bytes)!==data.sha256)throw new Error('The PNG preview does not match its SHA-256.');
    return new Blob([bytes],{type:'image/png'});
  }
  async function assetPreview(a,job){
    const result=await post('asset-preview',{payload:a.payload,name:a.title},job),r=result.resource;
    if(!r||r.id!==a.id||r.digest!==a.digest||r.width!==a.width||r.height!==a.height||r.strokes!==a.strokes)throw new Error('Headless did not return the identity of the selected Illustration.');
    const blob=verifiedPng(result),url=URL.createObjectURL(blob),image=new Image();
    try{
      image.src=url;
      if(typeof image.decode==='function')await image.decode();
      else if(!image.complete)await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;});
      assertActive(job);
      if(image.naturalWidth!==result.width||image.naturalHeight!==result.height)throw new Error('PNG dimensions differ from the declared preview.');
      return {image,url};
    }catch(error){URL.revokeObjectURL(url);throw error;}
  }
  const disposeEntry=entry=>URL.revokeObjectURL(entry.url);
  function pruneCache(){
    const keep=new Set([scene,...past.map(v=>v.scene),...future.map(v=>v.scene)].flatMap(s=>s.assets.map(a=>a.id)));
    for(const [id,entry] of cache)if(!keep.has(id)){disposeEntry(entry);cache.delete(id);}
  }
  function pruneHistory(){
    const result=HistoryBudget.prune({current:scene,past,future,cache});past=result.past;future=result.future;
    if(result.trimmed){const status=$('scene-history-status');status.hidden=false;status.textContent='Older history trimmed: '+result.removedPast+' undo and '+result.removedFuture+' redo entries removed to bound retained resources.';}
  }
  function removeUnusedAsset(asset){
    if(busy||drag||pan||layerDrag||wheelScale||timelineUI?.dragging())return;
    try{
      const next=D.apply(scene,{op:'removeUnusedAsset',assetId:asset.id},{expected:fingerprint()});
      const projected=HistoryBudget.prune({current:next,past:[...past,{scene,selection}].slice(-MAX_HISTORY),future:[],cache});
      const undoable=projected.past.at(-1)?.scene===scene;
      if(!undoable&&!window.confirm('This large Illustration cannot be retained in Undo. Remove the unused asset from this Scene?'))return;
      if(setScene(next,selection))notice('Unused Illustration removed: '+asset.title+'. '+(undoable?'Undo restores it.':'This removal cannot be undone.'),'success');
    }catch(error){report(error);}
  }
  const Auto=globalThis.SceneCameraShots;
  function autoApply(operation){
    if(!autoCamera||operation.op==='setCamera')return D.apply(scene,operation,{expected:fingerprint()});
    const base=scene.camera?D.apply(scene,{op:'setCamera',camera:null}):scene;
    let next=D.apply(base,operation,{expected:D.fingerprint(base)});
    if(!next.timeline&&next.elements.length)next=D.apply(next,{op:'enableTimeline'});
    const camera=Auto.build(scene,next);return camera?D.apply(next,{op:'setCamera',camera}):next;
  }
  function changeAutoCamera(enabled){
    if(busy||drag||pan||layerDrag||wheelScale||timelineUI?.dragging()||enabled===autoCamera)return false;
    try{
      if(enabled&&scene.camera&&!Auto.owned(scene)&&!window.confirm('Replace existing manual camera framing with automatic shots? Undo restores the original camera.'))return false;
      let next=scene;
      if(enabled){if(!next.timeline&&next.elements.length)next=D.apply(next,{op:'enableTimeline'});const camera=Auto.build({elements:[],canvas:next.canvas},next);if(camera)next=D.apply(next,{op:'setCamera',camera});}
      else if(scene.camera)next=D.apply(scene,{op:'setCamera',camera:Auto.manual(scene.camera)});
      return setScene(next,selection,{nextMode:enabled});
    }catch(error){report(error);return false;}
  }
  function setScene(next,nextSelection,{record=true,nextMode=autoCamera}={}){
    const changed=D.fingerprint(next)!==fingerprint();
    if(changed&&record){past.push({scene,selection,autoCamera});if(past.length>MAX_HISTORY)past.shift();future=[];}
    scene=next;autoCamera=nextMode;selection=scene.elements.some(e=>e.id===nextSelection)?nextSelection:null;
    pruneHistory();pruneCache();render();
    return changed;
  }
  function apply(operation,nextSelection=selection){
    if(busy||drag||pan||layerDrag||wheelScale||timelineUI?.dragging())return false;
    try{const next=autoApply(operation);return setScene(next,nextSelection);}
    catch(error){report(error);render();return false;}
  }
  function restoreHistory(direction){
    if(busy||drag||pan||layerDrag||wheelScale||timelineUI?.dragging())return;
    const source=direction==='undo'?past:future,target=direction==='undo'?future:past;
    const entry=source.pop();if(!entry)return;
    target.push({scene,selection,autoCamera});scene=entry.scene;autoCamera=entry.autoCamera??Auto.owned(scene);selection=entry.selection;pruneHistory();pruneCache();render();
  }
  function select(id){if(layerDrag||wheelScale)return;selection=scene.elements.some(e=>e.id===id)?id:null;render();}
  function replaceScene(next,previewCache,fresh=false){
    for(const [id,entry] of cache)if(previewCache.get(id)!==entry)disposeEntry(entry);
    scene=next;autoCamera=fresh||(!next.elements.length&&!next.camera)||Auto.owned(next);selection=null;past=[];future=[];cache=previewCache;saved=fingerprint();viewSession++;viewFit=true;viewportFormat='';$('scene-history-status').hidden=true;$('scene-history-status').textContent='';titleRendered=null;render();
  }
  function download(blob,name){
    const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name;a.hidden=true;document.body.append(a);
    try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}
  }
  const tryReplace=()=>!dirty()||window.confirm('There are unsaved changes. Discard them and continue?');
  async function utf8(file,limit){
    if(file.size>limit)throw new Error('The file exceeds the supported size limit.'+SizeUI.fileLimit(file.size,limit));
    try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());}
    catch{throw new Error('The project is not valid UTF-8 text.');}
  }
  async function importFile(file){
    await perform('Validating Illustration and generating its Headless preview…',async job=>{
      const payload=await utf8(file,D.LIMITS.assetBytes);assertActive(job);
      const asset=D.resource(payload,file.name.replace(/\.trazo$/i,'')),id=makeId(),existing=scene.assets.find(a=>a.id===asset.id);
      // Ask the shared document to validate the proposed mutation before allocating a preview.
      const next=autoApply(existing?{op:'addExisting',assetId:existing.id,id}:{op:'add',asset,id});
      let entry=cache.get(asset.id),created=false;
      try{
        if(!entry){entry=await assetPreview(asset,job);created=true;}
        assertActive(job);cache.set(asset.id,entry);setScene(next,id);
        notice('Illustration added · '+asset.strokes+' strokes preserved.','success');
      }catch(error){if(created&&cache.get(asset.id)!==entry)disposeEntry(entry);throw error;}
    },{loading:true});
  }
  async function openFile(file){
    if(!tryReplace())return;
    await perform('Validating the scene and preparing its assets…',async job=>{
      const text=await utf8(file,D.LIMITS.sceneBytes);assertActive(job);
      const next=D.open(text),prepared=new Map(),created=[];
      try{
        for(let i=0;i<next.assets.length;i++){
          const a=next.assets[i];assertActive(job);
          notice('Preparing Illustration '+(i+1)+' of '+next.assets.length+'…','info',{dismiss:false,cancel:true});
          let entry=cache.get(a.id);
          if(!entry){entry=await assetPreview(a,job);created.push(entry);}
          prepared.set(a.id,entry);
        }
        assertActive(job);replaceScene(next,prepared);notice('Scene opened · '+next.elements.length+' elements.'+(/\.trazo$/i.test(file.name)?' Legacy pilot format; saving will create a .scene file.':''),'success');
      }catch(error){for(const entry of created)if(![...cache.values()].includes(entry))disposeEntry(entry);throw error;}
    },{loading:true});
  }
  $('scene-import').onclick=$('scene-empty-import').onclick=()=>{if(!busy)$('scene-import-file').click();};
  $('scene-open').onclick=()=>{if(!busy)$('scene-open-file').click();};
  $('scene-import-file').onchange=event=>{const file=event.target.files?.[0];event.target.value='';if(file)void importFile(file);};
  $('scene-open-file').onchange=event=>{const file=event.target.files?.[0];event.target.value='';if(file)void openFile(file);};
  $('scene-new').onclick=()=>{
    if(busy||!tryReplace())return;replaceScene(D.create(),new Map(),true);notice('New scene. Choose the format and add your illustrations.');
  };
  $('scene-save').onclick=async()=>{
    if(busy||drag||wheelScale||savePending||!commitTitleDraft())return;
    const snapshot=scene,revision=fingerprint();savePending=true;syncDisabled();
    try{
      const result=await globalThis.ProjectSave.save({name:safeName(snapshot.title)+'.scene',extension:'.scene',isCurrent:()=>fingerprint()===revision&&!titleDraft(),
        prepare:()=>new Blob([D.serialize(snapshot)],{type:'application/json;charset=utf-8'}),download});
      if(result.status==='confirmed'){
        if(fingerprint()===revision){
          saved=revision; // canonical bytes are confirmed even if a new draft is pending
          if(!titleDraft())notice('Scene saved: '+result.name,'success');
          else notice('Earlier Scene revision saved. Current title draft is not saved.');
        }else notice('Earlier Scene revision saved. Current workspace was not marked as saved.');
      }else if(result.status==='cancelled')notice('Save cancelled. Your changes are still here.');
      else notice('Download requested, not confirmed. Check the file, then reopen that .scene to confirm. Unsaved changes remain protected.');
    }catch(error){report(error);}
    finally{savePending=false;syncDisabled();}
  };
  $('scene-preview').onclick=()=>{
    const snapshot=scene,expected=fingerprint();
    void perform('Generating a static scene PNG with Headless…',async job=>{
      const response=await globalThis.TrazoHeadless.fetch(API+'render',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scene:snapshot}),signal:job.controller.signal});
      let result;try{result=await response.json();}catch{throw new Error('Headless returned an invalid PNG response.');}
      assertActive(job);if(!response.ok)throw new Error(typeof result.detail==='string'?result.detail:result.detail?.message||'Composition PNG failed.');
      const evidence=globalThis.TrazoHeadless.contractEvidence(response),meta={kind:'scene',mode:'composition',fingerprint:expected,width:snapshot.canvas.width,height:snapshot.canvas.height};
      const verified=Delivery.verifyPng(result,meta,evidence);assertActive(job);if(fingerprint()!==expected)throw new Error('The Scene changed during export.');
      download(new Blob([verified.bytes],{type:'image/png'}),Delivery.outputName({...meta,title:snapshot.title}));notice('Composition PNG generated (static full paper). '+Delivery.provenanceLabel(evidence)+' Download requested.','success');
    });
  };
  $('scene-undo').onclick=()=>restoreHistory('undo');
  $('scene-redo').onclick=()=>restoreHistory('redo');
  titleField.oninput=updateTitleDirty;
  titleField.onchange=titleField.onblur=commitTitleDraft;
  titleField.onkeydown=event=>{
    if(event.key==='Enter'||event.key==='Escape'){
      event.preventDefault();event.stopPropagation();
      if(event.key==='Escape')cancelTitleDraft();
      titleField.blur();
    }
  };
  // Preset tiles use the canonical Scene format catalog, not the
  // Illustration playback ratio catalog. Custom dimensions still use the same
  // explicit application form and its native validation.
  const sceneFormatTiles=new Map();
  function markSceneFormat(id){
    for(const [key,button] of sceneFormatTiles)button.setAttribute('aria-pressed',String(key===id));
  }
  function chooseSceneFormat(format){
    if(format.id==='custom'){
      markSceneFormat('custom');$('scene-format-width').focus();return;
    }
    const widthField=$('scene-format-width'),heightField=$('scene-format-height'),colorField=$('scene-background');
    const backgroundDraft=colorField.value,committedBackground=scene.canvas.background;
    widthField.value=format.width;heightField.value=format.height;identifyFormat();
    // A repeat/draft reset is not a document operation. A preset changes only
    // dimensions: never accidentally apply the separately edited color draft.
    if(scene.canvas.width===format.width&&scene.canvas.height===format.height)return;
    const changed=apply({op:'setCanvas',canvas:{width:format.width,height:format.height,background:committedBackground}});
    if(backgroundDraft.toLowerCase()!==committedBackground.toLowerCase()){
      colorField.value=backgroundDraft;$('scene-background-value').textContent=backgroundDraft.toUpperCase();
    }
    if(changed){const outside=!$('scene-format-outside-note').hidden;notice('Canvas format: '+format.width+' × '+format.height+' px. '+(outside?'Illustration bounds outside the paper; review composition.':'Artwork position and scale are unchanged.'),outside?'info':'success');}
  }
  for(const format of [...D.FORMATS,{id:'custom',label:'Custom dimensions',width:1,height:1}]){
    const button=el('button','scene-format-tile');button.type='button';button.dataset.sceneFormat=format.id;
    const label=format.id==='custom'?'Custom':ratioText(format.width,format.height);
    button.title=format.id==='custom'?'Enter custom canvas dimensions':format.label+' · '+format.width+' × '+format.height+' px';
    button.setAttribute('aria-label',format.id==='custom'?'Custom dimensions':button.title);
    button.setAttribute('aria-pressed','false');
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),rect=document.createElementNS(svg.namespaceURI,'rect');
    // Same frame silhouette geometry as Illustration's preview format picker.
    const ratio=format.width/format.height,w=Math.min(30,24*ratio),h=Math.min(24,30/ratio);
    svg.setAttribute('viewBox','0 0 36 30');svg.setAttribute('aria-hidden','true');
    for(const [key,value] of Object.entries({x:(36-w)/2,y:(30-h)/2,width:w,height:h,rx:1.5}))rect.setAttribute(key,String(value));
    svg.append(rect);button.append(svg,el('span','scene-format-name',label));
    button.onclick=()=>chooseSceneFormat(format);
    sceneFormatTiles.set(format.id,button);$('scene-format-choices').append(button);
  }
  function formatOutsideNote(w,h){
    const note=$('scene-format-outside-note');
    const valid=Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>=64&&h>=64&&w<=D.LIMITS.side&&h<=D.LIMITS.side&&w*h<=D.LIMITS.pixels;
    const count=valid?scene.elements.filter(e=>e.visible&&C.corners(e,resourceFor(e)).some(p=>p.x< -1e-7||p.y< -1e-7||p.x>w+1e-7||p.y>h+1e-7)).length:0;
    note.hidden=count===0;
    const prefix=w!==scene.canvas.width||h!==scene.canvas.height?'If applied, ':'';
    note.textContent=count?prefix+count+' visible '+(count===1?'illustration has bounds':'illustrations have bounds')+' outside the paper. Review composition; nothing is moved or resized automatically.':'';
  }
  function identifyFormat(){
    const w=$('scene-format-width').valueAsNumber,h=$('scene-format-height').valueAsNumber;
    markSceneFormat(D.FORMATS.find(f=>f.width===w&&f.height===h)?.id||'custom');
    formatDeliveryNote();formatOutsideNote(w,h);
  }
  function formatDeliveryNote(){
    const output=$('scene-format-delivery-limit'),status=Delivery.videoStatus({kind:'scene',canvas:{width:$('scene-format-width').valueAsNumber,height:$('scene-format-height').valueAsNumber},frames:1});
    output.hidden=status.ready;output.textContent=status.ready?'':status.reasons.join(' ')+' PNG output remains separate.';
  }
  $('scene-format-width').oninput=$('scene-format-height').oninput=identifyFormat;
  $('scene-background').oninput=()=>{$('scene-background-value').textContent=$('scene-background').value.toUpperCase();};
  $('scene-format-form').onsubmit=event=>{
    event.preventDefault();
    apply({op:'setCanvas',canvas:{width:$('scene-format-width').valueAsNumber,height:$('scene-format-height').valueAsNumber,background:$('scene-background').value}});
  };
  $('scene-element-form').onsubmit=event=>{
    event.preventDefault();const e=current();if(!e)return;
    apply({op:'update',id:e.id,changes:{name:$('scene-element-name').value.trim(),x:readNumeric('scene-element-x',e.x),y:readNumeric('scene-element-y',e.y),
      scale:readNumeric('scene-element-scale',e.scale,100),rotation:readNumeric('scene-element-rotation',e.rotation),visible:$('scene-element-visible').checked}});
  };
  $('scene-element-entrance').onchange=()=>{
    const e=current();if(!e)return;const mode=$('scene-element-entrance').value;
    if(entranceBlocked(e)){notice('Merge the drawing parts into a single clip before changing the entrance.','info');renderInspector();return;}
    if(e.hand&&mode!=='draw'){notice('Choose None for Drawing hand before changing to a non-Draw entrance.','info');renderInspector();return;}
    if(apply({op:'setEntrance',id:e.id,entrance:mode==='draw'?null:mode})){
      notice('Entrance animation: '+entranceLabel(mode)+'. Illustration geometry is unchanged.','success');
    }else renderInspector();
  };
  const canEditHand=e=>Boolean(e&&globalThis.SceneEntrance.mode(e)==='draw');
  function changeHand(next){
    const e=current();if(!canEditHand(e))return;
    if(apply({op:'setHand',id:e.id,hand:next}))notice(next?'Drawing hand applied. The timeline is unchanged.':'Drawing hand removed.','success');
    else renderInspector();
  }
  $('scene-element-hand').onchange=()=>{
    const e=current();if(!canEditHand(e))return;const assetId=$('scene-element-hand').value;
    changeHand(assetId==='none'?null:{assetId,size:e.hand?.size??90,motion:e.hand?.motion??'NATURAL-LITE'});
  };
  $('scene-hand-size').onchange=()=>{
    const e=current();if(!e?.hand||!canEditHand(e))return;const size=readNumeric('scene-hand-size',e.hand.size);
    if(!Number.isFinite(size)||size<10||size>400){notice('Enter a drawing hand size from 10 to 400%.','info');renderInspector();return;}
    changeHand({...e.hand,size});
  };
  $('scene-hand-size').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();event.currentTarget.blur();}};
  $('scene-hand-motion').onchange=()=>{
    const e=current();if(e?.hand&&canEditHand(e))changeHand({...e.hand,motion:$('scene-hand-motion').value});
  };
  // Exit fields are a draft until Apply: selecting a mode and changing both
  // timing values is one reversible document operation, not three edits.
  const exitSeconds=n=>displayNumber(n/globalThis.SceneTimeline.FPS);
  function readExitDraft(){
    const mode=$('scene-element-exit').value;if(mode==='stay')return null;
    const hold=$('scene-exit-hold').valueAsNumber,duration=$('scene-exit-duration').valueAsNumber,FPS=globalThis.SceneTimeline.FPS;
    if(!Number.isFinite(hold)||hold<0||hold>600||!Number.isFinite(duration)||duration<0||duration>600)throw new Error('Enter non-negative hold and exit times, up to 600 s.');
    const holdFrames=Math.round(hold*FPS),durationFrames=mode==='instant'?1:Math.round(duration*FPS);
    if(mode!=='instant'&&durationFrames<2)throw new Error('Animated exits need at least 2 frames (0.067 s).');
    return {mode,holdFrames,durationFrames};
  }
  function updateExitDraft(){
    const e=current(),mode=$('scene-element-exit').value,enabled=mode!=='stay',locked=Boolean(busy||drag||pan||wheelScale||timelineUI?.dragging());
    const note=$('scene-exit-note');$('scene-exit-timing').hidden=!enabled;
    $('scene-exit-hold').disabled=locked||!e||!enabled;$('scene-exit-duration').disabled=locked||!e||!enabled||mode==='instant';
    $('scene-exit-hold').required=enabled;$('scene-exit-duration').required=enabled&&mode!=='instant';
    let valid=!!e,changed=false;
    if(!e){note.textContent='';$('scene-exit-apply').disabled=true;return;}
    try{
      const draft=readExitDraft(),old=e.exit||null;
      changed=Boolean(draft)!==Boolean(old)||Boolean(draft&&old&&(draft.mode!==old.mode||draft.holdFrames!==old.holdFrames||draft.durationFrames!==old.durationFrames));
      if(!draft)note.textContent=old?'Apply to remove this exit and keep the Illustration visible to the end of the scene.':'Stays visible to the end of the scene after its final drawing or entrance.';
      else{
        const schedule=globalThis.SceneExit.schedule({...e,exit:draft},scene.timeline);
        if(!schedule)note.textContent='Hold starts after the final drawing or entrance. Create the timeline to schedule visibility; its initial duration will include the exit.';
        else if(schedule.exitEnd>scene.timeline.durationFrames){
          valid=false;note.textContent='Requires '+exitSeconds(schedule.exitEnd)+' s of scene time. Increase Scene (s) in the timeline before applying. No timing has changed.';
        }else note.textContent='Hold '+exitSeconds(schedule.holdStart)+'–'+exitSeconds(schedule.holdEnd)+' s; '+exitLabel(draft.mode)+' '+exitSeconds(schedule.exitStart)+'–'+exitSeconds(schedule.exitEnd)+' s. '+(mode==='instant'?'Instant hide takes one frame. ':'')+'Other clips, camera and audio keep their timing.';
      }
    }catch(error){valid=false;note.textContent=errorMessage(error);}
    note.dataset.blocked=String(!valid);$('scene-exit-apply').disabled=locked||!valid||!changed;
  }
  $('scene-element-exit').onchange=()=>{
    const mode=$('scene-element-exit').value,duration=$('scene-exit-duration');
    if(mode==='instant')duration.value=exitSeconds(1);
    else if(mode!=='stay'&&Math.round(duration.valueAsNumber*globalThis.SceneTimeline.FPS)<2)duration.value='1';
    updateExitDraft();
  };
  $('scene-exit-hold').oninput=$('scene-exit-duration').oninput=updateExitDraft;
  $('scene-exit-form').onsubmit=event=>{
    event.preventDefault();const e=current();if(!e||$('scene-exit-apply').disabled)return;
    try{const exit=readExitDraft();if(apply({op:'setExit',id:e.id,exit}))notice(exit?'Visibility applied: '+exitLabel(exit.mode)+'. Other timing is unchanged.':'Exit removed. Illustration stays visible to the end of the scene.','success');}catch(error){report(error);}
  };
  for(const [button,direction] of [['scene-forward','forward'],['scene-backward','backward']])$(button).onclick=()=>{const e=current();if(e)apply({op:'layer',id:e.id,direction});};
  $('scene-duplicate').onclick=()=>{const e=current(),id=makeId(),before=scene.timeline?.durationFrames;if(e&&apply({op:'duplicate',id:e.id,newId:id},id)&&e.exit&&before!==undefined&&scene.timeline.durationFrames>before)notice('Illustration duplicated; scene duration is now '+exitSeconds(scene.timeline.durationFrames)+' s to include its drawing and exit. Existing clips stay in place.','success');};
  $('scene-remove').onclick=()=>{const e=current();if(e)apply({op:'remove',id:e.id},null);};
  $('scene-download-illustration').onclick=()=>{
    const e=current();if(!e||busy)return;const a=resourceFor(e);download(new Blob([a.payload],{type:'application/json;charset=utf-8'}),safeName(a.title)+'.trazo');
    notice('Original Illustration download requested. Its strokes were not modified.','success');
  };
  function syncDisabled(){
    const e=current(),index=e?scene.elements.findIndex(x=>x.id===e.id):-1,locked=Boolean(busy||drag||pan||wheelScale||timelineUI?.dragging());
    const fixed=['scene-title','scene-new','scene-open','scene-save','scene-preview','scene-import','scene-empty-import','scene-format-width','scene-format-height','scene-background'];
    for(const id of fixed)$(id).disabled=locked;$('scene-save').disabled=locked||savePending;
    $('scene-undo').disabled=locked||!past.length;$('scene-redo').disabled=locked||!future.length;
    for(const control of document.querySelectorAll('#scene-format-form button'))control.disabled=locked;
    for(const control of document.querySelectorAll('#scene-element-controls input,#scene-element-controls button,#scene-element-controls select'))control.disabled=locked||!e;
    $('scene-element-entrance').disabled=locked||!e||entranceBlocked(e);
    $('scene-element-hand').disabled=locked||!canEditHand(e);
    $('scene-hand-size').disabled=$('scene-hand-motion').disabled=locked||!canEditHand(e)||!e?.hand;
    updateExitDraft();
    $('scene-forward').disabled=locked||index<0||index>=scene.elements.length-1;
    $('scene-backward').disabled=locked||index<=0;
    for(const button of document.querySelectorAll('#scene-assets button,#scene-layers button'))button.disabled=locked;
    $('scene-import').disabled=locked||scene.elements.length>=D.LIMITS.elements;
    $('scene-empty-import').disabled=$('scene-import').disabled;
    updateTitleDirty();
    $('scene-cancel').hidden=!busy||busy.controller.signal.aborted;syncZoomControls();timelineUI?.lock();
  }
  function thumbnail(a,small=false){
    const image=el('img','scene-thumb');image.alt='';image.draggable=false;
    const entry=cache.get(a.id);if(entry)image.src=entry.url;
    image.width=image.height=small?34:44;return image;
  }
  // List presentation is front-to-back, while SceneDocument persists the
  // opposite (bottom-to-top). Only the final complete permutation is applied.
  const layerList=$('scene-layers');
  function clearLayerDrop(){
    for(const row of layerList.querySelectorAll('[data-drop-side]'))delete row.dataset.dropSide;
  }
  function clearLayerDrag(){
    clearLayerDrop();for(const row of layerList.querySelectorAll('[data-layer-dragging]'))delete row.dataset.layerDragging;
    layerDrag=null;
  }
  function startLayerDrag(event){
    const row=event.currentTarget,id=row.dataset.elementId;
    if(busy||drag||pan||layerDrag||wheelScale||!id||scene.elements.length<2||!event.dataTransfer){event.preventDefault();return;}
    layerDrag={id,before:fingerprint()};
    row.dataset.layerDragging='true';
    event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',id);
  }
  function planLayerDrop(y){
    if(!layerDrag||layerDrag.before!==fingerprint())return null;
    const rows=[...layerList.querySelectorAll('button[data-element-id]')];
    const from=rows.findIndex(row=>row.dataset.elementId===layerDrag.id);
    if(from<0)return null;
    const remaining=rows.filter((_,index)=>index!==from);
    if(!remaining.length)return null;
    // The small center zone supports dropping onto a row from either
    // direction. The visible marker always previews before or after.
    let index=remaining.findIndex(row=>{
      const r=row.getBoundingClientRect(),at=rows.indexOf(row),bias=from>at?4:-4;
      return y<r.top+r.height/2+bias;
    });
    if(index<0)index=remaining.length;
    const ids=remaining.map(row=>row.dataset.elementId);ids.splice(index,0,layerDrag.id);ids.reverse();
    return {ids,row:remaining[Math.min(index,remaining.length-1)],side:index===remaining.length?'after':'before'};
  }
  layerList.addEventListener('dragover',event=>{
    if(!layerDrag)return;
    event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect='move';
    const rect=layerList.getBoundingClientRect();
    if(event.clientY<rect.top+22)layerList.scrollTop-=12;
    else if(event.clientY>rect.bottom-22)layerList.scrollTop+=12;
    const plan=planLayerDrop(event.clientY);clearLayerDrop();if(plan)plan.row.dataset.dropSide=plan.side;
  });
  layerList.addEventListener('dragleave',event=>{
    if(!layerDrag)return;const r=layerList.getBoundingClientRect();
    if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)clearLayerDrop();
  });
  layerList.addEventListener('drop',event=>{
    if(!layerDrag)return;event.preventDefault();
    const plan=planLayerDrop(event.clientY);clearLayerDrag();
    if(!plan||plan.ids.every((id,i)=>scene.elements[i].id===id))return;
    apply({op:'reorderLayers',ids:plan.ids},selection);
  });

  function renderLists(){
    const assets=$('scene-assets'),layers=$('scene-layers');assets.replaceChildren();layers.replaceChildren();
    $('scene-asset-count').textContent=scene.assets.length;$('scene-layer-count').textContent=scene.elements.length;
    $('scene-assets-empty').hidden=scene.assets.length>0;$('scene-layers-empty').hidden=scene.elements.length>0;
    for(const a of scene.assets){
      const row=el('div','scene-asset-row'),copy=el('div','scene-row-copy'),name=el('span','scene-row-name',a.title),meta=el('span','scene-row-small',a.strokes+' strokes');
      name.title=a.title;copy.append(name,meta);
      const add=el('button','scene-icon-btn');add.type='button';add.title='Add another instance of '+a.title;add.setAttribute('aria-label',add.title);add.append(icon('sc-plus'));
      add.onclick=()=>{if(!busy){const id=makeId();apply({op:'addExisting',assetId:a.id,id},id);}};
      row.append(thumbnail(a),copy,add);
      if(!scene.elements.some(e=>e.assetId===a.id)){const remove=el('button','scene-icon-btn scene-unused-asset-remove');remove.type='button';remove.dataset.assetId=a.id;remove.title='Remove unused Illustration '+a.title;remove.setAttribute('aria-label',remove.title);remove.append(icon('sc-delete'));remove.onclick=()=>removeUnusedAsset(a);row.append(remove);}
      assets.append(row);
    }
    for(let i=scene.elements.length-1;i>=0;i--){
      const e=scene.elements[i],a=resourceFor(e),row=el('button','scene-layer-button');
      row.type='button';row.setAttribute('aria-pressed',String(e.id===selection));row.dataset.visible=String(e.visible);row.dataset.elementId=e.id;
      row.draggable=scene.elements.length>1;
      row.setAttribute('aria-describedby','scene-layer-order-help');
      const name=el('span','scene-row-name',e.name),copy=el('span','scene-row-copy');name.title=e.name;copy.append(name,el('span','scene-row-small',e.visible?'Visible':'Hidden'));
      row.append(el('span','scene-layer-number',String(i+1)),thumbnail(a,true),copy);
      if(row.draggable){
        const grip=el('span','scene-layer-grip');grip.append(icon('sc-grip'));grip.setAttribute('aria-hidden','true');row.append(grip);
        row.title='Drag to change visual order, or select and use Bring forward/Send backward.';
        row.addEventListener('dragstart',startLayerDrag);row.addEventListener('dragend',clearLayerDrag);
      }
      row.onclick=()=>{if(!busy&&!layerDrag)select(e.id);};layers.append(row);
    }
  }
  function renderInspector(){
    renderTitle();
    $('scene-format-width').value=scene.canvas.width;$('scene-format-height').value=scene.canvas.height;identifyFormat();
    $('scene-background').value=scene.canvas.background;$('scene-background-value').textContent=scene.canvas.background.toUpperCase();
    const e=current();$('scene-inspector-empty').hidden=Boolean(e);$('scene-element-controls').hidden=!e;
    if(e){
      const a=resourceFor(e);$('scene-resource-note').textContent=a.title+' · '+a.width+' × '+a.height+' px · '+a.strokes+' strokes';
      $('scene-element-name').value=e.name;setNumeric('scene-element-x',e.x);setNumeric('scene-element-y',e.y);setNumeric('scene-element-scale',e.scale,100);
      setNumeric('scene-element-rotation',e.rotation);$('scene-element-visible').checked=e.visible;
      const mode=globalThis.SceneEntrance.mode(e),blocked=entranceBlocked(e),note=$('scene-entrance-note');
      $('scene-element-entrance').value=mode;note.dataset.blocked=String(blocked);
      $('scene-element-hand').value=e.hand?.assetId||'none';$('scene-hand-settings').hidden=!e.hand;
      setNumeric('scene-hand-size',e.hand?.size??90);$('scene-hand-motion').value=e.hand?.motion||'NATURAL-LITE';
      $('scene-hand-note').textContent=mode!=='draw'?'Available only for Draw strokes.':e.hand?
        'Visible only while drawing. Size follows the paper and camera.' : 'Optional native drawing hand. Choose a hand to enable it.';
      $('scene-element-exit').value=e.exit?.mode||'stay';$('scene-exit-hold').value=exitSeconds(e.exit?.holdFrames??30);$('scene-exit-duration').value=exitSeconds(e.exit?.durationFrames??30);updateExitDraft();
      note.textContent=blocked?'Merge the drawing parts into one continuous clip before choosing another entrance.':!scene.timeline?'Create a timeline to preview this entrance. The final position stays unchanged.':mode==='draw'?'Draws native strokes and color. The timeline controls its timing.':'Uses the whole Illustration and its clip duration. Choose Draw strokes to split into parts.';
    }
  }
  const imageMap=()=>new Map([...cache].map(([id,f])=>[id,f.image]));
  function backingToScreen(){
    const rect=canvas.getBoundingClientRect();
    return {x:rect.width/canvas.width||1,y:rect.height/canvas.height||1};
  }
  function sceneToScreen(){
    const scale=backingToScreen();return {x:scale.x*layout.k,y:scale.y*layout.k};
  }
  function paint(override=wheelScale?.next||null){
    if(canvas.width!==scene.canvas.width||canvas.height!==scene.canvas.height){canvas.width=scene.canvas.width;canvas.height=scene.canvas.height;}
    layout=C.draw(ctx,scene,imageMap(),{selection:timelineUI?.cameraEditing()?null:selection,override,editorScale:backingToScreen()});
  }
  function ratioText(w,h){const gcd=(a,b)=>{while(b){const t=a%b;a=b;b=t;}return a;},v=gcd(w,h);return (w/v)+':'+(h/v);}
  function syncZoomControls(){
    const locked=Boolean(busy||drag||pan||wheelScale||timelineUI?.dragging()||timelineUI?.shotPreviewing());
    $('scene-zoom-value').textContent=Math.round(viewZoom*100)+' %';
    $('scene-fit').dataset.mode=viewFit?'fit':'manual';
    $('scene-fit').title=(viewFit?'Fit workspace to viewport':'Workspace zoom')+' · '+Math.round(viewZoom*100)+' %. Does not change the video framing.';
    $('scene-fit-mode').hidden=!viewFit;
    $('scene-zoom-fit').setAttribute('aria-pressed',String(viewFit));
    $('scene-zoom-fit').disabled=locked;
    $('scene-zoom-out').disabled=locked||viewZoom<=MIN_ZOOM+1e-10;
    $('scene-zoom-in').disabled=locked||viewZoom>=MAX_ZOOM-1e-10;
  }
  function fit(repaint=true,anchor=null){
    const format=scene.canvas.width+'x'+scene.canvas.height;
    if(format!==viewportFormat){viewportFormat=format;viewFit=true;}
    if(viewFit){
      const style=getComputedStyle(scrollSpace);
      // offsetWidth/Height includes a previous scrollbar. Fitting removes it
      // rather than losing part of the useful viewport to stale scrollbar space.
      const w=stage.offsetWidth-parseFloat(style.paddingLeft||0)-parseFloat(style.paddingRight||0),
        h=stage.offsetHeight-parseFloat(style.paddingTop||0)-parseFloat(style.paddingBottom||0);
      const k=Math.min(w/scene.canvas.width,h/scene.canvas.height,MAX_ZOOM);
      if(k>0&&Number.isFinite(k))viewZoom=k;
    }
    const width=Math.max(1,Math.floor(scene.canvas.width*viewZoom))+'px',height=Math.max(1,Math.floor(scene.canvas.height*viewZoom))+'px';
    const changed=paper.style.width!==width||paper.style.height!==height;
    // The paper's CSS size changes, but its backing canvas is always the
    // canonical scene format. No zoom-dependent document or PNG state.
    paper.style.width=width;paper.style.height=height;
    scrollSpace.style.setProperty('--paper-width',width);scrollSpace.style.setProperty('--paper-height',height);
    if(viewFit){stage.scrollLeft=0;stage.scrollTop=0;}
    else if(anchor){
      const rect=canvas.getBoundingClientRect();
      const x=rect.left+(anchor.world.x*layout.k+layout.dx)*rect.width/canvas.width,
        y=rect.top+(anchor.world.y*layout.k+layout.dy)*rect.height/canvas.height;
      stage.scrollLeft+=x-anchor.clientX;stage.scrollTop+=y-anchor.clientY;
    }
    if(repaint&&changed)paint(drag?.next||wheelScale?.next||null);
    syncZoomControls();timelineUI?.workspaceChanged();
  }
  function captureWorkspace(){return {session:viewSession,format:viewportFormat,fit:viewFit,zoom:viewZoom,left:stage.scrollLeft,top:stage.scrollTop};}
  function currentWorkspacePose(){
    const Camera=globalThis.SceneCamera,box=paper.getBoundingClientRect(),r=stage.getBoundingClientRect();
    if(box.width<=0||box.height<=0||stage.clientWidth<=0||stage.clientHeight<=0)return null;
    // The largest output-aspect crop inside the usable stage, not the
    // browser window, scrollbars, or the full arbitrary workspace rectangle.
    if(viewFit)return {pose:{...Camera.identity},limited:false,fit:true};
    const style=getComputedStyle(scrollSpace),left=parseFloat(style.paddingLeft||0),right=parseFloat(style.paddingRight||0),top=parseFloat(style.paddingTop||0),bottom=parseFloat(style.paddingBottom||0);
    const w=stage.clientWidth-left-right,h=stage.clientHeight-top-bottom;if(w<=0||h<=0)return null;
    const cx=r.left+stage.clientLeft+left+w/2,cy=r.top+stage.clientTop+top+h/2;
    const centerX=(cx-box.left)/box.width,centerY=(cy-box.top)/box.height,zoom=Math.max(1,box.width/w,box.height/h);
    const pose=Camera.clamp(centerX,centerY,zoom),limited=Math.abs(pose.centerX-centerX)>1e-8||Math.abs(pose.centerY-centerY)>1e-8||Math.abs(pose.zoom-zoom)>1e-8;
    return {pose,limited,fit:false};
  }
  function fitShotPreview(){viewFit=true;fit();}
  function restoreWorkspace(state){
    if(!state||state.session!==viewSession||state.format!==viewportFormat)return;
    viewFit=state.fit;viewZoom=state.zoom;fit();
    if(!viewFit){stage.scrollLeft=state.left;stage.scrollTop=state.top;}
  }
  function viewportCenter(){
    const r=stage.getBoundingClientRect();return {clientX:r.left+stage.clientWidth/2,clientY:r.top+stage.clientHeight/2};
  }
  function zoomBy(factor,location=viewportCenter()){
    if(busy||drag||pan||wheelScale||timelineUI?.dragging()||timelineUI?.shotPreviewing()||!Number.isFinite(factor)||factor<=0)return;
    if((factor<1&&viewZoom<=MIN_ZOOM)||(factor>1&&viewZoom>=MAX_ZOOM))return;
    const target=Math.max(MIN_ZOOM,Math.min(MAX_ZOOM,viewZoom*factor));
    if(Math.abs(target-viewZoom)<1e-10)return;
    const anchor={clientX:location.clientX,clientY:location.clientY,world:point(location)};
    viewFit=false;viewZoom=target;fit(true,anchor);
  }
  $('scene-zoom-out').onclick=()=>zoomBy(1/ZOOM_STEP);
  $('scene-zoom-in').onclick=()=>zoomBy(ZOOM_STEP);
  $('scene-zoom-fit').onclick=()=>{if(!busy&&!drag&&!pan&&!wheelScale&&!timelineUI?.dragging()&&!timelineUI?.shotPreviewing()){viewFit=true;fit();}};
  stage.addEventListener('scroll',()=>timelineUI?.workspaceChanged(),{passive:true});
  function finishWheelScale(commit){
    const gesture=wheelScale;if(!gesture)return;
    clearTimeout(gesture.timer);wheelScale=null;
    const changed=gesture.next.scale!==gesture.original;
    // Stale selection/revision is never silently modified.
    if(commit&&changed&&selection===gesture.id&&fingerprint()===gesture.fingerprint){if(!apply({op:'update',id:gesture.id,changes:{scale:gesture.next.scale}},gesture.id))render();}
    else render();
  }
  function wheelScaleSelection(event,delta){
    const e=current(),blocked=busy||drag||pan||layerDrag||savePending||spacePan||timelineUI?.dragging()||timelineUI?.cameraEditing()||timelineUI?.previewing()||event.shiftKey||event.altKey||event.metaKey;
    // Use the ordinary visible hit test; never scale another object, an empty
    // area, timeline, preview, or camera handles just because an item is selected.
    const view=wheelScale?{...scene,elements:scene.elements.map(item=>item.id===wheelScale.id?{...item,...wheelScale.next}:item)}:scene;
    const hit=event.target===canvas&&!blocked&&e?.visible&&Number.isFinite(delta)&&delta!==0?point(event):null;
    if(!hit||C.hit(view,hit.x,hit.y)!==e.id){if(wheelScale)finishWheelScale(true);return;}
    event.preventDefault();
    const prior=wheelScale?.next.scale??e.scale;
    const scale=Math.max(.001,Math.min(100,prior*Math.exp(Math.max(-.35,Math.min(.35,-delta*.0015)))));
    if(!wheelScale){if(scale===prior)return;wheelScale={id:e.id,original:e.scale,fingerprint:fingerprint(),next:{id:e.id,scale},timer:null};syncDisabled();}
    else {clearTimeout(wheelScale.timer);wheelScale.next={id:e.id,scale};}
    // Visual draft only, same drawing layer/centre/geometry. A single native
    // operation and its automatic camera reconciliation occur after the burst.
    paint(wheelScale.next);
    $('scene-selection-meta').textContent=e.name+' · Scale '+displayNumber(scale*100,2)+' %';
    wheelScale.timer=setTimeout(()=>finishWheelScale(true),WHEEL_SCALE_IDLE_MS);
  }
  stage.addEventListener('wheel',event=>{
    const multiplier=event.deltaMode===1?16:event.deltaMode===2?stage.clientHeight:1;
    const delta=event.deltaY*multiplier;
    if(!event.ctrlKey){wheelScaleSelection(event,delta);return;}
    // Ctrl+wheel continues to navigate the workspace, never the illustration.
    event.preventDefault();if(wheelScale)finishWheelScale(true);
    if(delta)zoomBy(Math.exp(Math.max(-2,Math.min(2,-delta*.002))),event);
  },{passive:false});

  function render(){
    SizeUI.render($('scene-size-status'),SizeUI.scene(scene));
    const e=current();renderLists();renderInspector();
    $('scene-workspace-meta').textContent=scene.canvas.width+' × '+scene.canvas.height+' · '+ratioText(scene.canvas.width,scene.canvas.height);
    $('scene-selection-meta').textContent=e?e.name+' · X '+displayNumber(e.x,2)+' · Y '+displayNumber(e.y,2):'No element selected';
    $('scene-empty-canvas').hidden=scene.elements.length>0;
    fit(false);paint();timelineUI?.render();syncDisabled();
  }
  function point(event){
    const rect=canvas.getBoundingClientRect(),bx=(event.clientX-rect.left)*canvas.width/rect.width,by=(event.clientY-rect.top)*canvas.height/rect.height;
    return {x:(bx-layout.dx)/layout.k,y:(by-layout.dy)/layout.k};
  }
  function cursorForCorner(element,asset,handle){
    const c=C.corners(element,asset).find(p=>p.id===handle),scale=sceneToScreen();
    const angle=Math.atan2((c.y-element.y)*scale.y,(c.x-element.x)*scale.x);
    return ['ew-resize','nwse-resize','ns-resize','nesw-resize'][((Math.round(angle/(Math.PI/4))%4)+4)%4];
  }
  function hoverCursor(event){
    if(busy||pan||wheelScale||spacePan){canvas.style.cursor='default';return;}
    const p=point(event),e=current(),handle=C.hitHandle(scene,selection,p.x,p.y,sceneToScreen());
    canvas.style.cursor=handle&&e?cursorForCorner(e,resourceFor(e),handle):C.hit(scene,p.x,p.y)?'grab':'default';
  }
  function updateDrag(p){
    const d=drag;if(!d)return;
    if(p.x===d.start.x&&p.y===d.start.y)d.next=null;
    else if(d.kind==='resize'){
      const change=C.resizeCorner(d.element,d.asset,d.handle,{x:p.x-d.grab.x,y:p.y-d.grab.y});
      d.next={id:d.id,...change};
    }else{
      d.next={id:d.id,x:Math.max(-65536,Math.min(65536,d.element.x+p.x-d.start.x)),y:Math.max(-65536,Math.min(65536,d.element.y+p.y-d.start.y))};
    }
    const display=d.next||d.element;paint(d.next);
    $('scene-selection-meta').textContent='X '+displayNumber(display.x,2)+' · Y '+displayNumber(display.y,2)+(d.kind==='resize'?' · Scale '+displayNumber(display.scale*100,2)+' %':'');
  }
  function finishDrag(event,commit){
    if(!drag||drag.pointer!==event.pointerId)return;const d=drag;drag=null;canvas.dataset.dragging='false';canvas.style.cursor='default';
    try{if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);}catch{}
    const n=d.next,e=d.element;
    if(commit&&n&&(n.x!==e.x||n.y!==e.y||(d.kind==='resize'&&n.scale!==e.scale))){
      const changes={x:n.x,y:n.y};if(d.kind==='resize')changes.scale=n.scale;
      apply({op:'update',id:d.id,changes},d.id);
    }else render();
  }
  canvas.addEventListener('pointerdown',event=>{
    if(wheelScale&&event.button===0&&!spacePan)finishWheelScale(true);
    if(busy||event.button!==0||drag||pan||wheelScale||spacePan||timelineUI?.dragging())return;
    const p=point(event),handle=C.hitHandle(scene,selection,p.x,p.y,sceneToScreen());
    if(handle){
      // Handles belong to the selection, even if another layer is drawn above it.
      const e=current(),asset=resourceFor(e),corner=C.corners(e,asset).find(c=>c.id===handle);
      drag={kind:'resize',pointer:event.pointerId,id:e.id,start:p,element:e,asset,handle,grab:{x:p.x-corner.x,y:p.y-corner.y},next:null};
      canvas.style.cursor=cursorForCorner(e,asset,handle);
    }else{
      select(C.hit(scene,p.x,p.y));const e=current();
      if(!e||!e.visible){canvas.focus({preventScroll:true});return;}
      drag={kind:'move',pointer:event.pointerId,id:e.id,start:p,element:e,next:null};canvas.dataset.dragging='true';canvas.style.cursor='grabbing';
    }
    canvas.focus({preventScroll:true});canvas.setPointerCapture(event.pointerId);syncDisabled();
  });
  canvas.addEventListener('pointermove',event=>{
    if(!drag){hoverCursor(event);return;}
    if(drag.pointer===event.pointerId)updateDrag(point(event));
  });
  canvas.addEventListener('pointerleave',()=>{if(!drag)canvas.style.cursor='default';});
  canvas.addEventListener('pointerup',event=>{
    if(drag?.pointer===event.pointerId)updateDrag(point(event));
    finishDrag(event,true);hoverCursor(event);
  });
  canvas.addEventListener('pointercancel',event=>finishDrag(event,false));
  canvas.addEventListener('lostpointercapture',event=>finishDrag(event,false));

  function setPanReady(){
    stage.dataset.panReady=String(spacePan&&!busy&&!drag);stage.dataset.panning=String(Boolean(pan));
  }
  function finishPan(pointer,restore=false){
    if(!pan||pan.pointer!==pointer)return;
    const previous=pan;pan=null;
    try{if(stage.hasPointerCapture(pointer))stage.releasePointerCapture(pointer);}catch{}
    if(restore){stage.scrollLeft=previous.left;stage.scrollTop=previous.top;}
    setPanReady();syncDisabled();
  }
  stage.addEventListener('pointerenter',()=>{stageHovered=true;});
  stage.addEventListener('pointerleave',()=>{stageHovered=false;});
  stage.addEventListener('pointerdown',event=>{
    if(wheelScale&&(event.button===1||(spacePan&&event.button===0)))finishWheelScale(true);
    if(busy||drag||pan||wheelScale||timelineUI?.dragging()||timelineUI?.shotPreviewing()||!(event.button===1||(spacePan&&event.button===0)))return;
    if(event.target instanceof Element&&event.target.closest('button,input,select,textarea,a'))return;
    event.preventDefault();event.stopPropagation();
    pan={pointer:event.pointerId,x:event.clientX,y:event.clientY,left:stage.scrollLeft,top:stage.scrollTop};
    stage.focus({preventScroll:true});stage.setPointerCapture(event.pointerId);setPanReady();syncDisabled();
  },true);
  stage.addEventListener('pointermove',event=>{
    if(!pan||event.pointerId!==pan.pointer)return;
    event.preventDefault();stage.scrollLeft=pan.left-(event.clientX-pan.x);stage.scrollTop=pan.top-(event.clientY-pan.y);
  });
  stage.addEventListener('pointerup',event=>finishPan(event.pointerId));
  stage.addEventListener('pointercancel',event=>finishPan(event.pointerId));
  stage.addEventListener('lostpointercapture',event=>finishPan(event.pointerId));
  stage.addEventListener('auxclick',event=>{if(event.button===1)event.preventDefault();});
  document.addEventListener('keydown',event=>{
    if(wheelScale&&(event.key==='Escape'||((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'))){event.preventDefault();event.stopImmediatePropagation();finishWheelScale(false);return;}
    if(wheelScale&&event.code==='Space')finishWheelScale(true);
    if(event.key==='Escape'&&pan){event.preventDefault();event.stopPropagation();finishPan(pan.pointer,true);return;}
    if(event.code!=='Space'||busy||drag||pan||wheelScale)return;
    if(event.target instanceof Element&&event.target.closest('input,textarea,select,button,a,[contenteditable="true"]'))return;
    if(!stageHovered&&!stage.contains(document.activeElement))return;
    event.preventDefault();spacePan=true;setPanReady();
  },true);
  document.addEventListener('keyup',event=>{
    if(event.code!=='Space'||!spacePan)return;
    event.preventDefault();spacePan=false;setPanReady();
  },true);
  window.addEventListener('blur',()=>{spacePan=false;setPanReady();if(wheelScale)finishWheelScale(true);if(pan)finishPan(pan.pointer);});

  canvas.addEventListener('keydown',event=>{
    if(busy||wheelScale||timelineUI?.cameraEditing())return;
    if(event.key==='Escape'){event.preventDefault();if(drag)finishDrag({pointerId:drag.pointer},false);else select(null);return;}
    if(drag)return;
    const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key],e=current();
    if(!direction||!e)return;
    event.preventDefault();const step=event.shiftKey?10:1;apply({op:'update',id:e.id,changes:{x:e.x+direction[0]*step,y:e.y+direction[1]*step}});
  });
  document.addEventListener('keydown',event=>{
    if(busy||drag||pan||layerDrag||wheelScale||timelineUI?.dragging()||event.target.matches('input,textarea,select,[contenteditable="true"]'))return;
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){event.preventDefault();restoreHistory(event.shiftKey?'redo':'undo');}
    else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='y'){event.preventDefault();restoreHistory('redo');}
    else if(event.key==='Delete'&&current()){event.preventDefault();if(!timelineUI?.cameraEditing()&&!timelineUI?.shotPreviewing())$('scene-remove').click();}
  });
  window.addEventListener('beforeunload',event=>{if(dirty()||busy||drag||wheelScale||savePending){event.preventDefault();event.returnValue='';}});
  if(typeof ResizeObserver==='function')new ResizeObserver(()=>fit()).observe(stage);else window.addEventListener('resize',fit);
  timelineUI=globalThis.SceneTimelineUI.create({scene:()=>scene,autoCamera:()=>autoCamera,changeAutoCamera,selection:()=>selection,select,apply,perform,post,verifiedPng,download,safeName,notice,report,fingerprint,assertActive,canonical:Canonical,entranceLabel,exitLabel,locked:()=>Boolean(busy||drag||pan||layerDrag||wheelScale),syncDisabled,fit:()=>requestAnimationFrame(fit),repaint:()=>paint(),captureWorkspace,currentWorkspacePose,fitShotPreview,restoreWorkspace,workspaceSession:()=>viewSession});
  render();
})();