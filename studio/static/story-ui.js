/* Story workspace: document transactions, presentation and native I/O only.
   Timeline mapping, transitions and pixels come from shared Story/Scene APIs. */
(function(){
  'use strict';
  const D=globalThis.StoryDocument,S=globalThis.SceneDocument,T=globalThis.StoryTimeline,Canonical=globalThis.TrazosDeterministas.canonical,FPS=D.FPS,Delivery=globalThis.ProjectDelivery;
  const $=id=>document.getElementById('story-'+id),display=$('preview-canvas'),ctx=display.getContext('2d'),audio=globalThis.StoryAudioPreview.create(),API='/api/headless/stories/';
  const MAX_HISTORY=24,HISTORY_BYTES=128*1024*1024;
  let story=D.create(),info=D.inspect(story),plan=T.compile(story),saved=info.fingerprint,selection=null,past=[],future=[],busy=null,drag=null,savePending=false;
  let runtime=null,runtimeController=null,preparation=null,generation=0,frameRequest=0,desired=null,seekTask=null,displayed=null,position=0,playing=false,starting=false,playToken=0,raf=null,clock=null,playbackLimit=null,audioPreview=true,audioError='';
  let transitionId=null,transitionReturn=null,transitionMode=null;
  const current=()=>story.scenes.find(e=>e.id===selection)||null,segment=id=>plan.segments.find(v=>v.sceneId===id),hasAudio=()=>story.scenes.some(e=>!!e.scene.audio);
  let titleRendered=null;
  const titleField=$('title');
  const titleDraft=()=>titleRendered!==null&&titleField.value.trim()!==story.title;
  const dirty=()=>saved!==info.fingerprint||titleDraft();
  function updateTitleDirty(){const value=dirty();$('save-state').dataset.dirty=String(value);$('save-state').textContent=value?'Unsaved':'No changes';}
  function renderTitle(){if(titleRendered!==story.title){titleField.value=story.title;titleRendered=story.title;}}
  function cancelTitleDraft(){titleField.value=story.title;titleRendered=story.title;updateTitleDirty();}
  function commitTitleDraft(){
    const title=titleField.value.trim();
    if(!title||title===story.title){cancelTitleDraft();return true;}
    if(!apply({op:'rename',title})){updateTitleDirty();return false;}
    cancelTitleDraft();return true;
  }
  const secs=n=>String(Number((n/FPS).toFixed(4))),time=n=>secs(n)+' s',makeId=()=> 's_'+globalThis.TrazoRequestId.create();
  const legacyFade=value=>value?.mode==='fade-black'&&!value.placement,bridgeFor=id=>plan.bridges?.find(b=>b.toSceneId===id),
    transitionLabel=value=>!value?'Cut':legacyFade(value)?'Legacy black fade':({'fade-black':'Fade through black','fade-white':'Fade through white',crossfade:'Crossfade','push-left':'Push left','push-right':'Push right','push-up':'Push up','push-down':'Push down'}[value.mode]||value.mode),
    boundaryEntry=()=>story.scenes.find(e=>e.id===transitionId)||null;
  const safeName=name=>String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').trim().replace(/[. ]+$/g,'').slice(0,110)||'story';
  const el=(tag,cls,text)=>{const a=document.createElement(tag);if(cls)a.className=cls;if(text!==undefined)a.textContent=text;return a;};
  const icon=id=>{const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS('http://www.w3.org/2000/svg','use');u.setAttribute('href','#'+id);svg.append(u);svg.setAttribute('aria-hidden','true');return svg;};
  const err=e=>e?.message||String(e),clampFrame=n=>Math.max(0,Math.min(plan.count-1,Number.isFinite(n)?Math.round(n):0));
  const abort=()=>new DOMException('Story preview cancelled.','AbortError');
  function download(blob,name){const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name;a.hidden=true;document.body.append(a);try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}}
  function notice(message,kind='info',{working=false}={}){const banner=$('banner');banner.hidden=false;banner.dataset.kind=kind;$('banner-text').textContent=message;$('loading-spinner').hidden=!working;$('cancel').hidden=!working;$('dismiss').hidden=working;}
  const report=error=>notice(err(error),'error');
  $('dismiss').onclick=()=>{if(!busy)$('banner').hidden=true;};$('cancel').onclick=()=>{if(busy){busy.controller.abort();notice('Cancelling.','info',{working:true});$('cancel').disabled=true;}};
  function assertJob(job){if(busy!==job||job.controller.signal.aborted)throw abort();}
  async function perform(message,work){
    if(busy||drag)return;
    stopPlayback();const job={controller:new AbortController()},before=info.fingerprint;busy=job;notice(message,'info',{working:true});$('layout').setAttribute('aria-busy','true');lock();
    try{await new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)));assertJob(job);await work(job);}
    catch(error){if(error.name==='AbortError'||job.controller.signal.aborted)notice('Cancelled. The Story was not replaced.');else report(error);}
    finally{if(busy===job){busy=null;$('layout').setAttribute('aria-busy','false');$('loading-spinner').hidden=true;$('cancel').hidden=true;$('dismiss').hidden=false;}lock();if(plan.count&&(before!==info.fingerprint||!displayed||displayed.frameIndex!==position))requestSeek(position);}
  }
  function pruneHistory(){
    while(past.length>MAX_HISTORY)past.shift();while(future.length>MAX_HISTORY)future.shift();
    const retained=()=>{const seen=new Set(),docs=[story,...past.map(x=>x.story),...future.map(x=>x.story)];let n=0;for(const doc of docs)for(const e of doc.scenes)if(!seen.has(e.scene)){seen.add(e.scene);n+=S.serializedBytes(e.scene);}return n;};
    while(retained()>HISTORY_BYTES&&(past.length||future.length)){if(past.length)past.shift();else future.shift();}
  }
  function state(){return {story,info,selection,position};}
  function adopt(next,nextSelection=selection,{record=true,seekSelection=false,positionOverride=null}={}){
    const summary=D.inspect(next),changed=summary.fingerprint!==info.fingerprint;if(changed&&record){past.push(state());future=[];}
    if(changed)resetPreview();story=next;info=summary;plan=T.compile(story);selection=story.scenes.some(e=>e.id===nextSelection)?nextSelection:null;
    position=positionOverride===null?(seekSelection&&selection?segment(selection).startFrame:clampFrame(position)):clampFrame(positionOverride);
    pruneHistory();render();if(changed&&!busy&&plan.count)requestSeek(position);return changed;
  }
  function apply(op,nextSelection=selection,options={}){
    if(busy||drag)return false;try{return adopt(D.apply(story,op,{expected:info.fingerprint}),nextSelection,options);}
    catch(error){report(error);return false;}
  }
  function history(direction){if(busy||drag)return;const from=direction==='undo'?past:future,to=direction==='undo'?future:past,entry=from.pop();if(!entry)return;to.push(state());adopt(entry.story,entry.selection,{record:false,positionOverride:entry.position});}
  $('undo').onclick=()=>history('undo');$('redo').onclick=()=>history('redo');
  function replaceDocument(next){resetPreview();story=next;info=D.inspect(story);plan=T.compile(story);saved=info.fingerprint;past=[];future=[];selection=story.scenes[0]?.id||null;position=0;titleRendered=null;render();}
  function readFile(file,max,extension){if(!file||!file.size||file.size>max)throw new Error('Choose a nonempty '+extension+' file no larger than '+Math.floor(max/1048576)+' MiB.'+(file?.size>max?globalThis.ProjectSizeUI.fileLimit(file.size,max):''));if(!file.name.toLowerCase().endsWith(extension))throw new Error('Choose an editable '+extension+' file.');return file.arrayBuffer().then(raw=>new TextDecoder('utf-8',{fatal:true}).decode(raw));}
  $('new').onclick=()=>{if(busy||drag||dirty()&&!window.confirm('Start a new Story? Unsaved changes will be lost.'))return;replaceDocument(D.create());notice('New Story ready.');};
  $('open').onclick=()=>{if(!busy&&!drag)$('open-file').click();};$('open-file').onchange=event=>{const file=event.target.files[0];event.target.value='';if(!file||dirty()&&!window.confirm('Open another Story? Unsaved changes will be lost.'))return;void perform('Opening editable Story.',async job=>{const text=await readFile(file,D.LIMITS.storyBytes,'.story');assertJob(job);const next=D.open(text);assertJob(job);replaceDocument(next);notice('Story opened: '+next.scenes.length+' scenes.','success');});};
  $('save').onclick=async()=>{
    if(busy||drag||savePending||!commitTitleDraft())return;
    const snapshot=story,revision=info.fingerprint;savePending=true;lock();
    try{
      const result=await globalThis.ProjectSave.save({name:safeName(snapshot.title)+'.story',extension:'.story',isCurrent:()=>info.fingerprint===revision&&!titleDraft(),
        prepare:()=>new Blob([D.serialize(snapshot)],{type:'application/json;charset=utf-8'}),download});
      if(result.status==='confirmed'){
        if(info.fingerprint===revision){
          saved=revision;
          if(!titleDraft())notice('Story saved: '+result.name,'success');
          else notice('Earlier Story revision saved. Current title draft is not saved.');
        }else notice('Earlier Story revision saved. Current workspace was not marked as saved.');
      }else if(result.status==='cancelled')notice('Save cancelled. Your changes are still here.');
      else notice('Download requested, not confirmed. Check the file, then reopen that .story to confirm. Unsaved changes remain protected.');
    }catch(error){report(error);}
    finally{savePending=false;lock();}
  };
  titleField.oninput=updateTitleDirty;
  titleField.onchange=titleField.onblur=commitTitleDraft;
  titleField.onkeydown=event=>{
    if(event.key==='Enter'||event.key==='Escape'){
      event.preventDefault();event.stopPropagation();
      if(event.key==='Escape')cancelTitleDraft();
      titleField.blur();
    }
  };
  const pick=()=>{if(!busy&&!drag&&story.scenes.length<D.LIMITS.scenes)$('import-file').click();};$('add').onclick=$('empty-add').onclick=pick;
  $('import-file').onchange=event=>{const files=Array.from(event.target.files);event.target.value='';if(!files.length)return;void perform('Reading and validating Scene files.',async job=>{
    if(story.scenes.length+files.length>D.LIMITS.scenes)throw new Error('A Story can contain at most '+D.LIMITS.scenes+' Scenes.');
    let next=story,first=null;
    for(const file of files){assertJob(job);const text=await readFile(file,S.LIMITS.sceneBytes,'.scene');assertJob(job);const scene=S.open(text);
      if(!next.scenes.length)next=D.apply(next,{op:'setCanvas',canvas:{width:scene.canvas.width,height:scene.canvas.height}},{expected:D.fingerprint(next)});
      const id=makeId();first=first||id;next=D.apply(next,{op:'addScene',id,scene},{expected:D.fingerprint(next)});
    }
    assertJob(job);adopt(next,first,{seekSelection:true});notice('Added '+files.length+' scene'+(files.length===1?'':'s')+'. All editable Scene contents are retained.','success');
  });};
  $('replace').onclick=()=>{if(!busy&&current())$('replace-file').click();};$('replace-file').onchange=event=>{const file=event.target.files[0],entry=current();event.target.value='';if(!file||!entry)return;void perform('Reading replacement Scene.',async job=>{const text=await readFile(file,S.LIMITS.sceneBytes,'.scene');assertJob(job);const scene=S.open(text),next=D.apply(story,{op:'replaceScene',id:entry.id,scene},{expected:info.fingerprint});assertJob(job);adopt(next,entry.id,{seekSelection:true});notice('Scene replaced. Other Scene documents are unchanged.','success');});};
  $('save-scene').onclick=()=>{const e=current();if(!e||busy)return;try{download(new Blob([S.serialize(e.scene)],{type:'application/json;charset=utf-8'}),safeName(e.scene.title)+'.scene');notice('Editable Scene download requested. Open it in Scene, save your edits, then replace it here.','success');}catch(error){report(error);}};
  $('remove').onclick=()=>{const e=current();if(!e||busy||drag)return;const index=story.scenes.indexOf(e),next=story.scenes[index+1]?.id||story.scenes[index-1]?.id||null;if(apply({op:'removeScene',id:e.id},next,{seekSelection:true}))notice('Scene removed. Undo restores it.','success');};
  function select(id,{seek=true}={}){if(busy||drag||!segment(id))return;selection=id;renderSelection();updateSelection();lock();if(seek)requestSeek(segment(id).startFrame);}
  function reorder(ids,id=selection){if(apply({op:'reorderScenes',ids},id,{seekSelection:true})){notice('Scene order updated. Scene durations and contents are unchanged.','success');return true;}return false;}
  function step(direction){const i=story.scenes.findIndex(e=>e.id===selection),at=i+direction;if(i<0||at<0||at>=story.scenes.length)return;const ids=story.scenes.map(e=>e.id);[ids[i],ids[at]]=[ids[at],ids[i]];reorder(ids);}
  $('earlier').onclick=()=>step(-1);$('later').onclick=()=>step(1);
  function clearDrag(){drag=null;for(const card of $('scenes').querySelectorAll('button')){delete card.dataset.dragging;delete card.dataset.dropSide;}lock();}
  function wireCard(card,id){card.onclick=()=>select(id);card.draggable=story.scenes.length>1;
    card.ondragstart=event=>{if(busy||!event.dataTransfer||story.scenes.length<2){event.preventDefault();return;}stopPlayback();drag={id,fingerprint:info.fingerprint};event.dataTransfer.setData('text/plain',id);event.dataTransfer.effectAllowed='move';card.dataset.dragging='true';};
    card.ondragover=event=>{if(!drag||drag.id===id)return;event.preventDefault();event.dataTransfer.dropEffect='move';for(const c of $('scenes').querySelectorAll('[data-drop-side]'))delete c.dataset.dropSide;card.dataset.dropSide=event.clientY<card.getBoundingClientRect().top+card.offsetHeight/2?'before':'after';};
    card.ondragleave=()=>{delete card.dataset.dropSide;};card.ondragend=clearDrag;
    card.ondrop=event=>{if(!drag||drag.id===id)return;event.preventDefault();const d=drag,side=card.dataset.dropSide||(event.clientY<card.getBoundingClientRect().top+card.offsetHeight/2?'before':'after');clearDrag();if(d.fingerprint!==info.fingerprint)return;const ids=story.scenes.map(e=>e.id).filter(k=>k!==d.id),at=ids.indexOf(id)+(side==='after'?1:0);ids.splice(at,0,d.id);reorder(ids,d.id);};
  }
  function renderCards(){
    const list=$('scenes');list.replaceChildren();for(const [i,e] of story.scenes.entries()){
      if(i){const boundary=el('button','story-transition-button'),label=transitionLabel(e.transition);boundary.type='button';boundary.dataset.transitionId=e.id;boundary.dataset.mode=e.transition?.mode||'cut';boundary.setAttribute('aria-haspopup','dialog');boundary.append(el('span','story-transition-mark','◇'),el('span','',label+(e.transition?' · '+time(e.transition.durationFrames)+(legacyFade(e.transition)?'/side':'') :'')));boundary.title='Transition from '+story.scenes[i-1].scene.title+' to '+e.scene.title+': '+label+(e.transition?' · '+time(e.transition.durationFrames)+(legacyFade(e.transition)?' per side':' added time'):'');boundary.setAttribute('aria-label',boundary.title);boundary.onclick=()=>openTransition(e.id,boundary);list.append(boundary);}
      const card=el('button','story-scene-card');card.type='button';card.dataset.sceneId=e.id;
      const copy=el('span','story-scene-info');copy.append(el('strong','',e.scene.title),el('small','',time(e.scene.timeline.durationFrames)));
      card.append(el('span','story-scene-number',String(i+1).padStart(2,'0')),copy,icon('st-grip'));card.title='Scene '+(i+1)+': '+e.scene.title+' · '+time(e.scene.timeline.durationFrames);card.setAttribute('aria-label',card.title);wireCard(card,e.id);list.append(card);
    }
    $('scene-count').textContent=story.scenes.length;$('scenes-empty').hidden=!!story.scenes.length;
  }
  function updateSelection(){for(const b of document.querySelectorAll('#story-scenes button[data-scene-id],#story-timeline button[data-scene-id]'))b.setAttribute('aria-pressed',String(b.dataset.sceneId===selection));}
  function transitionDraft(){const mode=$('transition').value;if(mode==='cut')return null;const durationFrames=Math.round($('transition-duration').valueAsNumber*FPS);return mode==='legacy-fade-black'?{mode:'fade-black',durationFrames}:{mode,durationFrames,placement:'between'};}
  function updateTransitionDraft(){
    if(!$('transition-dialog').open)return false;
    const e=boundaryEntry(),i=story.scenes.indexOf(e),mode=$('transition').value,note=$('transition-note'),duration=$('transition-duration'),draft=transitionDraft(),legacy=mode==='legacy-fade-black',locked=!!busy||!!drag;
    $('transition-duration-wrap').hidden=mode==='cut';duration.required=mode!=='cut';duration.disabled=locked||mode==='cut';$('transition-duration-label').textContent=legacy?'Fade (s per side)':'Duration (s)';
    let valid=!!e&&i>0,changed=false,message='',delta=0;
    if(valid){
      const next={...e};if(draft)next.transition=draft;else delete next.transition;
      changed=Boolean(draft)!==Boolean(e.transition)||Boolean(draft&&e.transition&&(draft.mode!==e.transition.mode||draft.durationFrames!==e.transition.durationFrames||draft.placement!==e.transition.placement));
      if(draft&&(!Number.isInteger(draft.durationFrames)||draft.durationFrames<2||draft.durationFrames>300)){valid=false;message='Enter a duration of 2 to 300 frames (0.067 to 10 seconds).';}
      else if(changed)try{const candidate={...story,scenes:story.scenes.map((entry,j)=>j===i?next:entry)},candidatePlan=T.compile(candidate);delta=candidatePlan.count-plan.count;}catch(error){valid=false;message=err(error);}
      if(valid){if(!draft)message='Cut directly between Scenes. No added transition frames.';else if(legacy)message='Legacy fade changes the final '+time(draft.durationFrames)+' of the previous Scene and the first '+time(draft.durationFrames)+' of this Scene. No frames are added; Scene audio is unchanged.';else message=transitionLabel(draft)+(mode.startsWith('push-')?' moves both endpoint images '+mode.slice(5)+'.':'.')+' Inserts '+draft.durationFrames+' silent frames ('+time(draft.durationFrames)+') between complete Scenes. No original drawing or audio is trimmed, retimed or overlapped.';}
    }else message='Choose a boundary between two Scenes.';
    note.textContent=message;note.dataset.invalid=String(!valid);$('transition-duration-change').textContent=valid?'Story: '+time(plan.count)+' → '+time(plan.count+delta)+(delta?' ('+(delta>0?'+':'−')+time(Math.abs(delta))+')':' (unchanged)'):'No timing changes have been applied.';
    $('transition-apply').disabled=locked||!valid||!changed;$('transition-preview').disabled=locked||!valid||changed;$('transition-preview').title=changed?'Apply the draft first.':'Play the applied transition and a short surrounding interval.';return valid&&changed;
  }
  function openTransition(id,trigger){
    if(busy||drag||$('transition-dialog').open)return;const e=story.scenes.find(v=>v.id===id),i=story.scenes.indexOf(e);if(!e||i<=0)return;
    stopPlayback();transitionId=id;transitionReturn=trigger;const legacy=legacyFade(e.transition),mode=legacy?'legacy-fade-black':e.transition?.mode||'cut';
    $('transition-boundary').textContent=story.scenes[i-1].scene.title+' → '+e.scene.title;
    $('transition').querySelector('[value="legacy-fade-black"]').hidden=!legacy;$('transition').value=mode;transitionMode=mode;
    $('transition-duration').value=secs(e.transition?.durationFrames??15);$('transition-dialog').showModal();updateTransitionDraft();$('transition').focus();
  }
  function previewBoundary(id){
    const s=segment(id),e=story.scenes.find(v=>v.id===id);if(!s||!e)return;
    const bridge=bridgeFor(id),legacy=legacyFade(e.transition)?e.transition.durationFrames:0,start=Math.max(0,(bridge?.startFrame??s.startFrame-legacy)-9),end=Math.min(plan.count,(bridge?.endFrame??s.startFrame+legacy)+9);
    requestSeek(start);void play({endFrame:end});
  }
  $('transition').onchange=()=>{const mode=$('transition').value;if((transitionMode==='cut'||transitionMode==='legacy-fade-black')&&mode!=='cut'&&mode!=='legacy-fade-black')$('transition-duration').value=secs(15);transitionMode=mode;updateTransitionDraft();};$('transition-duration').oninput=updateTransitionDraft;
  $('transition-dialog').addEventListener('keydown',event=>event.stopPropagation());
  $('transition-dialog').addEventListener('close',()=>{const target=transitionReturn;transitionId=null;transitionReturn=null;transitionMode=null;if(target?.isConnected)target.focus();});
  $('transition-cancel').onclick=()=>$('transition-dialog').close();$('transition-preview').onclick=()=>{if($('transition-preview').disabled)return;const id=transitionId;$('transition-dialog').close();previewBoundary(id);};
  $('transition-form').onsubmit=event=>{event.preventDefault();const e=boundaryEntry();if(!e||!updateTransitionDraft())return;try{const next=D.apply(story,{op:'setTransition',id:e.id,transition:transitionDraft()},{expected:info.fingerprint}),before=plan.count,id=e.id;$('transition-dialog').close();if(adopt(next,id)){const delta=plan.count-before;notice('Transition applied. Story duration '+(delta?'changed by '+(delta>0?'+':'−')+time(Math.abs(delta))+'.':'is unchanged.'),'success');Array.from($('scenes').querySelectorAll('button[data-transition-id]')).find(button=>button.dataset.transitionId===id)?.focus();previewBoundary(id);}}catch(error){$('transition-note').dataset.invalid='true';$('transition-note').textContent=err(error)+' No timings changed.';report(error);}};
  function renderSelection(){
    const e=current();$('selected').hidden=!e;$('selected-empty').hidden=!!e;$('selected-title').textContent=e?e.scene.title:'Properties';
    if(e){const seg=segment(e.id);$('selected-summary').textContent='Scene '+(seg.sceneIndex+1)+' · '+time(seg.durationFrames)+' · '+time(seg.startFrame)+'–'+time(seg.endFrame)+' · '+e.scene.elements.length+' elements';}
  }
  function renderTimeline(){
    const lane=$('timeline'),ruler=$('ruler'),track=$('timeline-track');lane.replaceChildren();ruler.replaceChildren();$('timeline-empty').hidden=!!plan.count;
    const seconds=plan.count/FPS,step=seconds>180?30:seconds>60?10:seconds>30?5:seconds>15?2:1;
    track.style.width='max(100%, '+Math.max(1,Math.ceil(seconds*48))+'px)';track.style.setProperty('--story-grid',plan.count?(step*FPS/plan.count*100)+'%':'60px');
    if(!plan.count)return;
    for(let n=0;n<seconds;n+=step){const tick=el('span','story-tick',n+' s');tick.style.left=(n*FPS/plan.count*100)+'%';ruler.append(tick);}
    for(const s of plan.segments){const entry=story.scenes[s.sceneIndex],button=el('button','story-segment');button.type='button';button.dataset.sceneId=s.sceneId;button.dataset.startFrame=String(s.startFrame);button.dataset.endFrame=String(s.endFrame);button.style.left=s.startFrame/plan.count*100+'%';button.style.width=s.durationFrames/plan.count*100+'%';button.title=entry.scene.title+' · '+time(s.startFrame)+'-'+time(s.endFrame);button.setAttribute('aria-label',button.title);
      const nextTransition=story.scenes[s.sceneIndex+1]?.transition,outgoing=legacyFade(nextTransition)?nextTransition.durationFrames:0,incoming=legacyFade(entry.transition)?entry.transition.durationFrames:0;
      for(const [kind,n] of [['in',incoming],['out',outgoing]])if(n){const stripe=el('span','story-fade-'+kind);stripe.style.width=n/s.durationFrames*100+'%';stripe.title='Fade through black';stripe.setAttribute('aria-hidden','true');button.append(stripe);}
      button.append(el('strong','',(s.sceneIndex+1)+'. '+entry.scene.title),el('small','',time(s.durationFrames)+(incoming?' · Fade in':'' )+(outgoing?' · Fade out':'')));
      button.onclick=event=>{if(busy||drag)return;select(s.sceneId,{seek:false});const r=button.getBoundingClientRect(),at=event.detail?Math.floor((event.clientX-r.left)/r.width*s.durationFrames):0;requestSeek(s.startFrame+Math.max(0,Math.min(s.durationFrames-1,at)));};lane.append(button);
    }
    for(const b of plan.bridges||[]){const node=el('button','story-bridge',transitionLabel({mode:b.mode,placement:'between'}));node.type='button';node.dataset.transitionId=b.toSceneId;node.dataset.startFrame=String(b.startFrame);node.dataset.endFrame=String(b.endFrame);node.style.left=b.startFrame/plan.count*100+'%';node.style.width=b.durationFrames/plan.count*100+'%';node.title=transitionLabel({mode:b.mode,placement:'between'})+' · '+time(b.durationFrames)+' · edit transition';node.setAttribute('aria-label',node.title);node.setAttribute('aria-haspopup','dialog');node.onclick=()=>openTransition(b.toSceneId,node);lane.append(node);}
  }
  function updatePosition(){
    position=clampFrame(position);$('seek').max=String(Math.max(0,plan.count-1));$('seek').value=String(position);$('time').textContent=time(position)+' / '+time(plan.count);$('export-frame').title='Export current frame PNG: frame '+(position+1)+' at '+time(position)+'.';$('export-frame').setAttribute('aria-label',$('export-frame').title);$('playhead').hidden=!plan.count;$('playhead').style.left=(plan.count?position/plan.count*100:0)+'%';
    const mapping=plan.count?plan.evaluate(position):null;for(const b of document.querySelectorAll('#story-scenes button[data-scene-id],#story-timeline button[data-scene-id]'))b.dataset.active=String(mapping?.kind!=='transition'&&b.dataset.sceneId===mapping?.sceneId);for(const b of document.querySelectorAll('button[data-transition-id]'))b.dataset.active=String(mapping?.kind==='transition'&&b.dataset.transitionId===mapping.toSceneId);
  }
  function audioLabel(){const node=$('audio-status');node.textContent=hasAudio()?(audioError?'Preview: silent; MP4 includes scene audio':'Preview: Scene audio'):'No embedded audio';node.title=audioError||'Local preview uses the same scene sample windows and gains. Scene changes may buffer.';}
  function render(){
    globalThis.ProjectSizeUI.render($('size-status'),info.sizeBudget);
    renderTitle();$('total-duration').textContent=time(plan.count);$('total-frames').textContent=plan.count;$('overview-format').textContent=story.scenes.length?story.canvas.width+' × '+story.canvas.height:'First Scene';$('format').textContent=story.scenes.length?story.canvas.width+' x '+story.canvas.height+' · 30 fps':'Defined by first Scene';$('timeline-summary').textContent=story.scenes.length+' scene'+(story.scenes.length===1?'':'s')+' · '+time(plan.count);renderCards();renderSelection();renderTimeline();updateSelection();updatePosition();audioLabel();
    if(!plan.count){display.hidden=true;$('preview-empty').hidden=false;$('active-scene').textContent='No active Scene';$('local-position').textContent='';$('preview-format').textContent='';}
    lock();
  }
  function lock(){
    const e=current(),i=story.scenes.indexOf(e),locked=!!busy||!!drag,available=plan.count>0;
    for(const id of ['title','new','open','save'])$(id).disabled=locked;$('save').disabled=locked||savePending;$('undo').disabled=locked||!past.length;$('redo').disabled=locked||!future.length;
    $('add').disabled=$('empty-add').disabled=locked||story.scenes.length>=D.LIMITS.scenes;
    $('earlier').disabled=locked||i<=0;$('later').disabled=locked||i<0||i>=story.scenes.length-1;
    for(const id of ['replace','save-scene','remove'])$(id).disabled=locked||!e;
    $('transition').disabled=locked;if($('transition-dialog').open)updateTransitionDraft();
    for(const b of $('scenes').querySelectorAll('button'))b.disabled=!!busy;for(const b of $('timeline').querySelectorAll('button'))b.disabled=locked;
    for(const id of ['seek','view-frame','play'])$(id).disabled=locked||!available;
    $('prev-frame').disabled=locked||!available||position<=0;$('next-frame').disabled=locked||!available||position>=plan.count-1;
    const delivery=Delivery.videoStatus({kind:'story',canvas:story.canvas,frames:plan.count,sceneCount:story.scenes.length,sceneFrames:story.scenes.map(e=>e.scene.timeline.durationFrames),serializedBytes:info.serializedBytes}),reason=available&&!delivery.ready?delivery.reasons.join(' '):'';
    $('export').disabled=locked||!available||!delivery.ready;$('preflight').disabled=locked||!available||!delivery.ready;$('export-frame').disabled=locked||!available;
    $('gif-preview').disabled=locked||!available||plan.count<6||info.serializedBytes>Delivery.LIMITS.storyBytes;
    $('gif-preview').title=info.serializedBytes>Delivery.LIMITS.storyBytes?'Reduce the project size before exporting a GIF.':'Export a selected silent looping GIF preview, up to 15 seconds.';
    $('video-delivery-limit').hidden=!reason;$('video-delivery-limit').textContent=reason;$('export').title=reason||'Export Story MP4 with native Scene audio and captions.';
    updateTitleDirty();$('cancel').disabled=!!busy?.controller.signal.aborted;playbackControls();
  }
  // Preview and playback use only local native StoryInteractive. The newest
  // seek wins; an old scene preparation may finish but cannot paint a newer
  // document or an obsolete requested frame.
  function playbackControls(){$('play').textContent=playing?'Pause':starting?'Cancel preview':displayed&&position<plan.count-1?'Resume':'Play';$('play').setAttribute('aria-pressed',String(playing));}
  function loading(text=''){$('preview-loading').hidden=!text;$('preview-loading-text').textContent=text;}
  function stopPlayback(){playToken++;starting=false;playing=false;clock=null;playbackLimit=null;if(raf!==null)cancelAnimationFrame(raf);raf=null;audio.stop();playbackControls();}
  function resetPreview(){stopPlayback();generation++;frameRequest++;desired=null;seekTask=null;runtimeController?.abort();runtimeController=null;preparation=null;runtime?.dispose();runtime=null;displayed=null;audio.release();audioPreview=true;audioError='';loading();display.hidden=true;$('preview-empty').hidden=!!plan.count;}
  function previewEdge(){const rect=$('stage').getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1),want=Math.ceil(Math.max(rect.width,rect.height)*dpr),tiers=[640,960,1280,1600,1920];return tiers.find(n=>n>=want)||1920;}
  async function ensureRuntime(index,token){
    if(runtime)return runtime;if(preparation)return preparation.promise;
    const controller=new AbortController(),task={controller,promise:null};runtimeController=controller;preparation=task;
    task.promise=(async()=>{let player=null;try{player=await globalThis.StoryInteractive.prepare(story,{profile:'preview',previewEdge:previewEdge(),initialFrame:index,signal:controller.signal});if(generation!==token||preparation!==task||controller.signal.aborted)throw abort();if(player.fingerprint!==info.fingerprint||player.count!==plan.count||player.fps!==FPS)throw new Error('The Story player does not match the saved snapshot.');runtime=player;player=null;return runtime;}finally{if(player)player.dispose();if(preparation===task)preparation=null;}})();return task.promise;
  }
  function fitDisplay(){if(display.hidden)return;const stage=$('stage'),style=getComputedStyle(stage),w=stage.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight),h=stage.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom),scale=Math.min(w/display.width,h/display.height);if(scale>0){display.style.width=Math.floor(display.width*scale)+'px';display.style.height=Math.floor(display.height*scale)+'px';}}
  function activeHeader(mapping){
    if(mapping.kind==='transition'){const a=story.scenes[mapping.fromSceneIndex],b=story.scenes[mapping.toSceneIndex];$('active-scene').textContent='Transition · '+a.scene.title+' → '+b.scene.title;$('local-position').textContent=transitionLabel({mode:mapping.mode,placement:'between'})+' · '+time(mapping.offset+1)+' / '+time(mapping.transitionDurationFrames)+' · Silent';}
    else{const e=story.scenes[mapping.sceneIndex];$('active-scene').textContent='Scene '+(mapping.sceneIndex+1)+' / '+story.scenes.length+' · '+e.scene.title;$('local-position').textContent='Local '+time(mapping.localFrame)+' / '+time(mapping.sceneDurationFrames)+(mapping.transitionPhase?' · Legacy fade '+mapping.transitionPhase:'');}
    $('preview-format').textContent=display.width+' x '+display.height+' · Native preview';
  }
  async function drawFrame(index,token,accept=()=>true){
    if(generation!==token||!plan.count)throw abort();const mapping=plan.evaluate(index),bridge=mapping.kind==='transition',changing=!runtime||!displayed||(bridge?displayed.kind!=='transition'||displayed.toSceneId!==mapping.toSceneId:displayed.kind==='transition'||displayed.sceneId!==mapping.sceneId);
    if(changing)loading(bridge?'Preparing transition':'Preparing Scene '+(mapping.sceneIndex+1)+' · '+story.scenes[mapping.sceneIndex].scene.title);
    try{
      const player=await ensureRuntime(index,token);if(generation!==token)throw abort();const result=await player.frame(index);if(generation!==token||!accept())return null;
      if(!Object.entries(mapping).every(([key,value])=>result.evaluation?.[key]===value)||result.canvas.width!==player.width||result.canvas.height!==player.height)throw new Error('Native Story frame does not match the requested frame.');
      if(bridge&&(result.evaluation.fromSceneFingerprint!==info.scenes[mapping.fromSceneIndex].fingerprint||result.evaluation.toSceneFingerprint!==info.scenes[mapping.toSceneIndex].fingerprint))throw new Error('Native transition endpoints do not match the saved Scenes.');
      if(display.width!==player.width||display.height!==player.height){display.width=player.width;display.height=player.height;}ctx.clearRect(0,0,display.width,display.height);ctx.drawImage(result.canvas,0,0);display.hidden=false;$('preview-empty').hidden=true;fitDisplay();
      displayed=mapping;position=index;display.dataset.frameIndex=String(index);display.dataset.kind=bridge?'transition':'scene';
      for(const field of ['sceneId','localFrame','fadeAlpha','transitionPhase','transitionMode','fromSceneId','toSceneId','transitionOffset','transitionProgress'])delete display.dataset[field];
      if(bridge){display.dataset.transitionMode=mapping.mode;display.dataset.fromSceneId=mapping.fromSceneId;display.dataset.toSceneId=mapping.toSceneId;display.dataset.transitionOffset=String(mapping.offset);display.dataset.transitionProgress=String(mapping.progress);}else{display.dataset.sceneId=mapping.sceneId;display.dataset.localFrame=String(mapping.localFrame);display.dataset.fadeAlpha=String(mapping.fadeAlpha);display.dataset.transitionPhase=mapping.transitionPhase||'';}
      activeHeader(mapping);updatePosition();lock();return mapping;
    }finally{if(generation===token&&changing)loading();}
  }
  function previewFailure(error,token){if(generation!==token||error.name==='AbortError')return;stopPlayback();loading();report(error);}
  function pump(){if(seekTask||!desired||busy)return;const task={token:generation,promise:null};seekTask=task;
    task.promise=(async()=>{try{while(desired&&generation===task.token&&!busy){const req=desired;desired=null;try{await drawFrame(req.index,task.token,()=>req.id===frameRequest);}catch(error){previewFailure(error,task.token);}}}finally{if(seekTask===task){seekTask=null;if(desired)pump();}}})();}
  function requestSeek(index=position){if(busy||drag||!plan.count)return;stopPlayback();position=clampFrame(index);desired={index:position,id:++frameRequest};updatePosition();lock();pump();}
  async function startClock(mapping,token){
    if(token!==playToken)return false;const bridge=mapping.kind==='transition',interval=bridge?bridgeFor(mapping.toSceneId):segment(mapping.sceneId),entry=bridge?null:story.scenes[mapping.sceneIndex];if(!interval)return false;
    if(audioPreview&&entry?.scene.audio){
      loading('Preparing Scene audio.');await new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)));if(token!==playToken){loading();return false;}
      try{audio.start(entry.scene,mapping.localFrame);}catch(error){audioPreview=false;audioError=err(error);audio.stop();audioLabel();notice('Audio preview is unavailable in this browser. Native MP4 still includes Scene audio.','info');}
      loading();
    }else audio.stop();clock={frame:mapping.frameIndex,endFrame:interval.endFrame,now:performance.now()};return true;
  }
  async function play({endFrame=null}={}){
    if(busy||drag||!plan.count)return;if(playing||starting){stopPlayback();return;}
    const token=++playToken,gen=generation;playbackLimit=endFrame;starting=true;playbackControls();
    // Unlock Web Audio in the user's Play gesture; no silent autoplay claim.
    if(hasAudio()){try{await audio.unlock();if(token!==playToken||gen!==generation)return;audioPreview=true;audioError='';}catch(error){if(token!==playToken||gen!==generation)return;audioPreview=false;audioError=err(error);audioLabel();}}else audioPreview=true;
    try{
      if(token!==playToken||gen!==generation)return;if(seekTask)await seekTask.promise;if(token!==playToken||gen!==generation)return;
      const target=position>=plan.count-1&&endFrame===null?0:position,mapping=displayed?.frameIndex===target?displayed:await drawFrame(target,gen,()=>token===playToken);
      if(!mapping||token!==playToken||gen!==generation)return;
      playing=true;starting=false;audioLabel();playbackControls();if(await startClock(mapping,token)&&token===playToken)raf=requestAnimationFrame(now=>void tick(now,token,gen));
    }catch(error){previewFailure(error,gen);}finally{if(token===playToken&&starting){starting=false;playbackControls();}}
  }
  async function tick(now,token,gen){
    raf=null;if(!playing||token!==playToken||gen!==generation||!clock)return;
    try{
      const end=Math.min(clock.endFrame,playbackLimit??plan.count),elapsed=audioPreview?audio.elapsedMs():null,target=clock.frame+Math.floor((elapsed===null?now-clock.now:elapsed)*FPS/1000);
      if(target>=end){
        audio.stop();if(displayed?.frameIndex!==end-1)await drawFrame(end-1,gen,()=>token===playToken);
        if(token!==playToken||gen!==generation)return;
        if(end>=plan.count||end===playbackLimit){stopPlayback();updatePosition();lock();return;}
        const next=await drawFrame(end,gen,()=>token===playToken);if(!next||token!==playToken||gen!==generation)return;
        if(!await startClock(next,token))return;
      }else if(target!==displayed?.frameIndex)await drawFrame(Math.max(clock.frame,target),gen,()=>token===playToken);
      if(playing&&token===playToken&&gen===generation)raf=requestAnimationFrame(v=>void tick(v,token,gen));
    }catch(error){previewFailure(error,gen);}
  }
  $('seek').oninput=()=>requestSeek($('seek').valueAsNumber);$('seek').onchange=()=>requestSeek($('seek').valueAsNumber);$('view-frame').onclick=()=>requestSeek(position);$('play').onclick=()=>void play();$('prev-frame').onclick=()=>requestSeek(position-1);$('next-frame').onclick=()=>requestSeek(position+1);
  $('ruler').onpointerdown=event=>{if(event.button!==0||busy||!plan.count)return;event.preventDefault();const r=$('ruler').getBoundingClientRect();requestSeek(Math.floor((event.clientX-r.left)/r.width*plan.count));};
  $('timeline-track').onkeydown=event=>{if(event.target!==$('timeline-track'))return;if(event.code==='Space'){event.preventDefault();void play();}else if(['ArrowRight','ArrowLeft'].includes(event.key)){event.preventDefault();requestSeek(position+(event.key==='ArrowRight'?1:-1));}};
  async function nativeJson(name,body,job,{publicRead=false}={}){
    const response=await globalThis.TrazoHeadless.fetch(API+'timeline/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:job.controller.signal});
    let data;try{data=await response.json();}catch{throw new Error('Headless returned an invalid '+name+' response.');}
    assertJob(job);if(!response.ok)throw new Error(typeof data.detail==='string'?data.detail:data.detail?.message||'Native '+name+' failed.');
    return {data,evidence:globalThis.TrazoHeadless.contractEvidence(response,{publicRead})};
  }
  function stopForDelivery(){stopPlayback();frameRequest++;desired=null;}
  $('export-frame').onclick=()=>{
    if($('export-frame').disabled)return;
    const snapshot=story,expected=info.fingerprint,frameIndex=position,mapping=plan.evaluate(frameIndex),meta={kind:'story',mode:'frame',fingerprint:expected,width:snapshot.canvas.width,height:snapshot.canvas.height,frameIndex,durationFrames:plan.count,fps:FPS,...(mapping.kind==='transition'?{transition:{...mapping,fromSceneFingerprint:S.fingerprint(snapshot.scenes[mapping.fromSceneIndex].scene),toSceneFingerprint:S.fingerprint(snapshot.scenes[mapping.toSceneIndex].scene)}}:{sceneId:mapping.sceneId,localFrame:mapping.localFrame,sceneFingerprint:S.fingerprint(snapshot.scenes[mapping.sceneIndex].scene),fadeAlpha:mapping.fadeAlpha,transitionPhase:mapping.transitionPhase})};
    stopForDelivery();void perform('Exporting full-resolution PNG for frame '+(frameIndex+1)+'.',async job=>{
      const {data,evidence}=await nativeJson('frame',{story:snapshot,profile:'full',frameIndex},job),verified=Delivery.verifyPng(data,meta,evidence);
      assertJob(job);if(info.fingerprint!==expected)throw new Error('The Story changed during export.');
      download(new Blob([verified.bytes],{type:'image/png'}),Delivery.outputName({...meta,title:snapshot.title}));
      notice('Frame '+(frameIndex+1)+' PNG generated at '+time(frameIndex)+'. '+Delivery.provenanceLabel(evidence)+' Download requested.','success');
    });
  };
  $('preflight').onclick=()=>{
    if($('preflight').disabled)return;const snapshot=story,expected=info.fingerprint,count=plan.count;
    stopForDelivery();void perform('Checking native Story MP4 readiness.',async job=>{
      const {data,evidence}=await nativeJson('preflight',{story:snapshot,profile:'full',targetWidth:snapshot.canvas.width,targetHeight:snapshot.canvas.height},job,{publicRead:true});
      const checked=Delivery.verifyPreflight(data,{fingerprint:expected,profile:'full',width:snapshot.canvas.width,height:snapshot.canvas.height,frames:count},evidence);
      assertJob(job);if(info.fingerprint!==expected)throw new Error('The Story changed during preflight.');notice(Delivery.preflightMessage(data),checked.ready?'success':'error');
    });
  };
  $('gif-preview').onclick=async()=>{
    if($('gif-preview').disabled)return;const snapshot=story,expected=info.fingerprint,count=plan.count;stopForDelivery();
    try{
      const range=await globalThis.ProjectGifUI.chooseRange({canvas:snapshot.canvas,frames:count,position});
      if(!range)return;if(info.fingerprint!==expected||busy||drag)throw new Error('The Story changed. Open GIF preview again.');
      void perform('Checking native GIF preview.',async job=>{
        const assertCurrent=()=>{assertJob(job);if(info.fingerprint!==expected)throw new Error('The Story changed during GIF export.');};
        const result=await globalThis.ProjectGifUI.exportNative({kind:'story',snapshot,fingerprint:expected,frames:count,range,signal:job.controller.signal,assertCurrent,phase:message=>notice(message,'info',{working:true})});
        assertCurrent();download(result.blob,result.name);notice('GIF preview generated: '+(range.durationMs/1000).toFixed(1)+' s. '+Delivery.provenanceLabel(result.receipt.contract)+' Download requested.','success');
      });
    }catch(error){report(error);}
  };
  $('export').onclick=()=>{if($('export').disabled)return;const expected=info.fingerprint,snapshot=story,count=plan.count;stopForDelivery();void perform('Exporting native Story MP4. This may take time.',async job=>{
    const result=await globalThis.TrazoHeadless.fetch(API+'timeline/video',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({story:snapshot,profile:'full',targetWidth:snapshot.canvas.width,targetHeight:snapshot.canvas.height}),signal:job.controller.signal});
    assertJob(job);if(!result.ok){let detail;try{detail=(await result.json()).detail;}catch{}throw new Error(typeof detail==='string'?detail:detail?.message||'Story export failed ('+result.status+').');}
    if(!result.headers.get('Content-Type')?.includes('video/mp4'))throw new Error('Headless did not return a Story MP4.');const evidence=globalThis.TrazoHeadless.contractEvidence(result),header=name=>result.headers.get('X-Story-'+name);
    if(header('Fingerprint')!==expected||Number(header('Frames'))!==count||Number(header('Fps'))!==FPS||Number(header('Width'))!==snapshot.canvas.width||Number(header('Height'))!==snapshot.canvas.height||!/^([a-f0-9]{64})$/.test(header('Preflight-Sha256')||''))throw new Error('The native MP4 metadata does not match this Story.');
    const includesAudio=snapshot.scenes.some(e=>!!e.scene.audio);if(includesAudio?(header('Audio-Samples')!==String(count*globalThis.SceneAudio.SAMPLES_PER_FRAME)||header('Audio-Sample-Rate')!==String(globalThis.SceneAudio.SAMPLE_RATE)):(header('Audio-Samples')!==null||header('Audio-Sample-Rate')!==null))throw new Error('The native MP4 audio metadata does not match this Story.');
    const bytes=new Uint8Array(await result.arrayBuffer());assertJob(job);if(bytes.length<12||String.fromCharCode(...bytes.slice(4,8))!=='ftyp'||Canonical.sha256(bytes)!==header('Sha256'))throw new Error('The Story MP4 does not match its SHA-256.');if(info.fingerprint!==expected)throw new Error('The Story changed during export.');download(new Blob([bytes],{type:'video/mp4'}),Delivery.outputName({title:snapshot.title,kind:'story',mode:'video',width:snapshot.canvas.width,height:snapshot.canvas.height,fps:FPS}));notice('Native Story MP4 generated: '+count+' frames. '+Delivery.provenanceLabel(evidence)+' Download requested.','success');
  });};
  window.addEventListener('beforeunload',event=>{if(dirty()||savePending){event.preventDefault();event.returnValue='';}});window.addEventListener('keydown',event=>{if(event.key==='Escape'){if(playing||starting){stopPlayback();event.preventDefault();}else if(seekTask){resetPreview();lock();event.preventDefault();}else if(drag){clearDrag();event.preventDefault();}return;}if(!(event.ctrlKey||event.metaKey)||event.target.matches?.('input,textarea,select'))return;const key=event.key.toLowerCase();if(key==='z'){event.preventDefault();history(event.shiftKey?'redo':'undo');}else if(key==='y'){event.preventDefault();history('redo');}});
  if(typeof ResizeObserver==='function')new ResizeObserver(fitDisplay).observe($('stage'));window.addEventListener('resize',fitDisplay);window.addEventListener('pagehide',()=>{resetPreview();audio.dispose();});render();
})();
