/* Gate B1/B2 timeline presentation. All schedules are validated and persisted by SceneDocument;
   interactive playback uses the shared browser renderer; full export stays native Headless. */
(function(){
  'use strict';
  function create(h){
    const $=id=>document.getElementById(id),FPS=globalThis.SceneTimeline.FPS,VIDEO_CAP=600,NATIVE_API='/api/headless/scenes/timeline/',Delivery=globalThis.ProjectDelivery;
    const panel=$('scene-timeline'),track=$('scene-timeline-track'),scroll=$('scene-timeline-scroll'),clips=$('scene-timeline-clips'),ruler=$('scene-timeline-ruler'),seek=$('scene-timeline-seek'),media=$('scene-timeline-media'),display=$('scene-timeline-live-canvas'),displayContext=display.getContext('2d');
    let position=0,expanded=true,drag=null,lastFingerprint=null,player=null,playerFingerprint=null,playing=false,rafId=null,anchorTime=0,anchorFrame=0,renderedFrame=-1,selectedClipId=null,splitOpen=false,splitOptions=new Map(),zonePlan=null,zoneFitPlan=null,zonePlanFingerprint=null,mergeOpen=false,mergePlan=null,mergeFingerprint=null,mergeSelectedId=null,mergeCandidates=new Map();
    let generation=0,prepareTask=null,pendingPlay=false,playToken=0,scrubTarget=null,scrubRaf=null,scrubWaiting=false,scrubPointer=null,warmTimer=null,warmIdle=null;
    let playerRequestedEdge=0,qualityTimer=null,qualityPending=false,lastScrubAt=-Infinity,rangeScrubbing=false;
    const TimeScale=globalThis.TimelineViewScale,timeZoom=$('scene-timeline-zoom'),zoomIn=$('scene-time-zoom-in'),zoomOut=$('scene-time-zoom-out'),zoomFit=$('scene-time-zoom-fit'),zoomReadout=$('scene-time-zoom-readout');
    let timeView=null,timeScaleRequested=null,timeViewSession=null,timeMeasureRaf=null,timeTicksRaf=null,timeMeasurePending=false,timeTickKey=null;
    const timeline=()=>h.scene().timeline,secs=n=>Number((n/FPS).toFixed(4)).toString(),frames=n=>Math.round(n*FPS);
    const audioUI=globalThis.SceneAudioUI.create(h,{track,scroll,pause:()=>{pendingPlay=false;playToken++;cancelScrub();pausePlayback();},seekAt:scrubFromPointer,blocked:()=>h.locked()||Boolean(drag||cameraDrag||cameraKeyDrag),changed:()=>{h.syncDisabled();lock();}});
    const subtitleUI=globalThis.SceneSubtitlesUI.create(h,{position:()=>position,seekFrame:requestFrame,blocked:()=>h.locked()||Boolean(drag||cameraDrag||cameraKeyDrag||audioUI.dragging())});
    const clipKey=c=>c.clipId||c.elementId;
    const entranceMode=c=>c?globalThis.SceneEntrance.mode(h.scene().elements.find(e=>e.id===c.elementId)):'draw';
    const isDraw=c=>entranceMode(c)==='draw';
    const entranceSplitHint='Choose Draw strokes in Element Properties to split this entrance into stroke parts or zones.';
    // Stable per-Illustration palette: sorted clip IDs, never timeline order.
    // Only multi-part instances receive colors; authored artwork is untouched.
    const ZONE_COLORS=[[205,66,79,29],[12,72,81,28],[140,42,76,26],[270,54,83,32],[44,78,74,26],[177,47,78,26],[330,54,82,29],[91,50,73,25],[235,61,83,32],[23,68,72,26],[294,52,75,27],[160,52,71,23],[2,62,73,30],[64,48,80,25],[218,39,73,23],[315,35,72,24]];
    function zoneColors(t){const out=new Map();if(t?.version!==2)return out;const byElement=new Map();for(const c of t.clips){if(!byElement.has(c.elementId))byElement.set(c.elementId,[]);byElement.get(c.elementId).push(c.clipId);}for(const ids of byElement.values())if(ids.length>1)ids.sort().forEach((id,index)=>out.set(id,index%ZONE_COLORS.length));return out;}

    function reorderRun(t,id){
      if(t?.version!==2)return [];
      const at=t.clips.findIndex(c=>c.clipId===id);if(at<0)return [];
      const element=t.clips[at].elementId;let first=at,last=at;
      while(first>0&&t.clips[first-1].elementId===element)first--;
      while(last<t.clips.length-1&&t.clips[last+1].elementId===element)last++;
      return t.clips.slice(first,last+1);
    }
    function planReorder(ids){const s=h.scene();return globalThis.SceneTimeline.planReorderParts(s.timeline,s.elements,s.assets,{clipIds:ids});}
    function reorderStatus(text='',invalid=false){const status=$('scene-timeline-reorder-status');status.dataset.invalid=String(invalid);status.textContent=text;}
    function reorderDefault(){const c=currentClip(),run=c?reorderRun(timeline(),clipKey(c)):[];return !c?'Drag parts to reorder, or move into free space.':!isDraw(c)?'Drag into free space to move this entrance. Choose Draw strokes to split.':run.length<2?'Drag into free space to move in time.':'Drag over a neighboring part to reorder, or into free space to move in time.';}
    function syncReorder(locked,c,t){
      const visible=t?.version===2,run=c?reorderRun(t,clipKey(c)):[],index=run.findIndex(v=>clipKey(v)===clipKey(c));
      $('scene-timeline-reorder-tools').hidden=!visible;
      $('scene-timeline-earlier').disabled=locked||index<=0;$('scene-timeline-later').disabled=locked||index<0||index>=run.length-1;
      if(!drag)reorderStatus(reorderDefault());
    }
    function applyReorder(ids,id,elementId){
      try{const plan=planReorder(ids);if(!plan.canReorder){reorderStatus(plan.reason||'Order is unchanged.',true);render();return false;}
        selectedClipId=id;if(h.apply({op:'reorderTimelineParts',clipIds:ids},elementId)){h.notice('Drawing parts reordered. Other illustrations, camera and audio are unchanged.','success');return true;}
      }catch(error){h.report(error);render();}return false;
    }
    function stepReorder(delta){const c=currentClip();if(!c||timeline()?.version!==2||h.locked()||drag)return;const run=reorderRun(timeline(),clipKey(c)),index=run.findIndex(v=>v.clipId===c.clipId),to=index+delta;if(to<0||to>=run.length)return;const ids=run.map(v=>v.clipId);ids.splice(index,1);ids.splice(to,0,c.clipId);applyReorder(ids,c.clipId,c.elementId);}
    function resetReorderPreview(d){
      for(const row of d.run||[]){const node=d.nodes.get(row.clipId);if(node){node.style.left=(row.startFrame/timeline().durationFrames*100)+'%';delete node.dataset.reorderPreview;delete node.dataset.reorderOrigin;}}
      d.marker?.remove();d.marker=null;d.plan=null;
    }
    function moveDirect(d,t,proposed,center){
      const run=d.run,first=run[0],last=run.at(-1),end=proposed+d.duration;
      const conflicts=t.clips.filter(c=>c.clipId!==d.id&&proposed<c.startFrame+c.durationFrames&&c.startFrame<end);
      if(!conflicts.length){
        if(d.orderKey!==null||d.plan||d.blockedReason)resetReorderPreview(d);
        d.orderKey=null;d.blockedReason=null;d.proposed=proposed;
        d.button.style.left=(proposed/t.durationFrames*100)+'%';d.button.dataset.dragging='true';d.button.title=secs(proposed)+' s';
        reorderStatus('Move to '+secs(proposed)+' s in free space. Release to apply; Esc to cancel.');return;
      }
      // A drop over another Illustration must never ripple its drawing times.
      // A same-instance but nonconsecutive clip is likewise not an eligible target.
      d.proposed=d.initial;delete d.button.dataset.dragging;
      if(run.length<2||conflicts.some(c=>!run.some(v=>v.clipId===c.clipId))||center<first.startFrame||center>=last.startFrame+last.durationFrames){
        resetReorderPreview(d);d.orderKey=null;d.blockedReason='Cannot cross another Illustration or leave this consecutive part sequence. Drag into free space instead.';reorderStatus(d.blockedReason,true);return;
      }
      d.blockedReason=null;const without=run.filter(c=>c.clipId!==d.id),to=without.filter(c=>center>=c.startFrame+c.durationFrames/2).length,ids=without.map(c=>c.clipId);ids.splice(to,0,d.id);const key=ids.join('|');if(key===d.orderKey)return;
      resetReorderPreview(d);d.orderKey=key;
      try{const plan=planReorder(ids);if(!plan.canReorder){reorderStatus('Order unchanged. Drag across the center of a neighboring part.');return;}
        d.plan=plan;for(const p of plan.parts){const node=d.nodes.get(p.clipId);if(node){node.style.left=(p.newStartFrame/t.durationFrames*100)+'%';node.dataset.reorderPreview='true';if(p.clipId===d.id)node.dataset.reorderOrigin='true';}}
        const part=plan.parts.find(p=>p.clipId===d.id),marker=el('span','scene-timeline-insertion');marker.setAttribute('aria-hidden','true');marker.style.left=(part.newStartFrame/t.durationFrames*100)+'%';clips.append(marker);d.marker=marker;
        reorderStatus('Preview: '+plan.parts.map(p=>p.label).join(' → ')+'. Release to reorder; Esc to cancel.');
      }catch(error){d.blockedReason=error.message;reorderStatus(error.message,true);}
    }

    const currentClip=()=>{
      const candidates=timeline()?.clips.filter(c=>c.elementId===h.selection())||[];
      return candidates.find(c=>clipKey(c)===selectedClipId)||candidates[0];
    };
    const setInput=(id,v)=>{const a=$(id);a.value=v===undefined?'':secs(v);a.dataset.original=a.value;};
    const readInput=(id,original)=>{const a=$(id);return a.value===a.dataset.original?original:frames(a.valueAsNumber);};
    const el=(tag,cls,text)=>{const a=document.createElement(tag);if(cls)a.className=cls;if(text!==undefined)a.textContent=text;return a;};
    // v2 clips identify a particular ordered subset, not just its element.
    // Selection is UI-only; composition selection still targets the illustration.
    function chooseClip(c){
      // A regular clip selection is composition navigation, not a timeline seek.
      leaveCameraEdit();if(!media.hidden||shotPreview||pendingPlay||scrubWaiting)clearMedia();
      selectedClipId=clipKey(c);closeSplit();closeZonePlan();closeMerge();h.select(c.elementId);
    }
    function selectedStrokeIds(){
      const c=currentClip();if(!c?.strokeIds)return [];
      const method=$('scene-timeline-split-method').value;
      if(method==='first'){
        const n=$('scene-timeline-split-count').valueAsNumber;return Number.isSafeInteger(n)&&n>0&&n<c.strokeIds.length?c.strokeIds.slice(0,n):[];
      }
      const option=splitOptions.get(method);return option?c.strokeIds.filter(id=>option.ids.has(id)):[];
    }
    function updateSplit({resetDuration=false}={}){
      const c=currentClip(),ids=selectedStrokeIds();if(!c?.strokeIds)return;
      const duration=$('scene-timeline-split-duration'),n=ids.length,total=c.strokeIds.length;
      const valid=n>0&&n<total&&c.durationFrames>=60;
      const limit=Math.max(30,c.durationFrames-30);
      duration.max=secs(limit);
      if(resetDuration){const value=Math.max(30,Math.min(limit,Math.round(c.durationFrames*n/total)));duration.value=secs(value);}
      const first=frames(duration.valueAsNumber),second=c.durationFrames-first;
      $('scene-timeline-split-result').textContent=valid?n+' strokes · '+secs(first)+' s / '+(total-n)+' remaining · '+secs(second)+' s':'Select a nonempty subset that does not contain every stroke.';
      $('scene-timeline-split-apply').disabled=h.locked()||!valid||!Number.isFinite(first)||first<30||second<30;
    }
    function closeSplit(){const form=$('scene-timeline-split-form'),wasOpen=!form.hidden;splitOpen=false;form.hidden=true;delete form.dataset.clipId;$('scene-timeline-split').setAttribute('aria-expanded','false');if(wasOpen)h.fit();}
    function openSplit(){
      leaveCameraEdit();closeZonePlan();closeMerge();pausePlayback();
      const c=currentClip();if(!isDraw(c)){h.notice(entranceSplitHint,'info');return;}if(!c?.strokeIds||c.strokeIds.length<2||c.durationFrames<60)return;
      const select=$('scene-timeline-split-method'),count=$('scene-timeline-split-count'),label=$('scene-timeline-split-label');
      select.replaceChildren(el('option','','First N strokes in clip'));select.firstChild.value='first';
      splitOptions=new Map();
      const inventory=globalThis.SceneTimeline.inventory(h.scene(),c.elementId);
      for(const [kind,entry] of [...(inventory.zones||[]).map(v=>['Zone',v]),...(inventory.groups||[]).map(v=>['Group',v])]){
        const ids=new Set(entry.strokeIds),matches=c.strokeIds.filter(id=>ids.has(id)).length;
        if(!matches||matches===c.strokeIds.length)continue;
        const key='named:'+splitOptions.size,name=entry.label||entry.name||entry.id;
        splitOptions.set(key,{ids,name});
        const option=el('option','',kind+' · '+name+' · '+matches+' strokes');option.value=key;select.append(option);
      }
      count.max=String(c.strokeIds.length-1);count.value=String(Math.max(1,Math.floor(c.strokeIds.length/2)));
      $('scene-timeline-split-count-wrap').hidden=false;count.disabled=false;count.required=true;label.value='';
      $('scene-timeline-split-info').textContent=c.label+' · '+c.strokeIds.length+' strokes · '+secs(c.durationFrames)+' s';
      splitOpen=true;$('scene-timeline-split-form').hidden=false;$('scene-timeline-split').setAttribute('aria-expanded','true');updateSplit({resetDuration:true});h.fit();
    }

    function closeZonePlan(){
      const panel=$('scene-timeline-zones-panel'),wasOpen=!panel.hidden;
      zonePlan=null;zoneFitPlan=null;zonePlanFingerprint=null;panel.hidden=true;
      $('scene-timeline-zones-fit-preview').hidden=true;$('scene-timeline-zones-fit-apply').hidden=true;
      $('scene-timeline-split-zones').setAttribute('aria-expanded','false');
      if(wasOpen)h.fit();
    }
    function openZonePlan(){
      const t=timeline(),c=currentClip();if(t?.version!==2||!c||h.locked()||drag)return;
      if(!isDraw(c)){h.notice(entranceSplitHint,'info');return;}
      leaveCameraEdit();pausePlayback();closeSplit();closeMerge();
      const s=h.scene(),plan=globalThis.SceneTimeline.planZoneSplit(t,s.elements,s.assets,{clipId:c.clipId});
      zonePlan=plan;zonePlanFingerprint=h.fingerprint();
      zoneFitPlan=!plan.canSplit&&plan.additionalFrames>0?globalThis.SceneTimeline.planZoneFit(t,s.elements,s.assets,{clipId:c.clipId}):null;
      const panel=$('scene-timeline-zones-panel'),list=$('scene-timeline-zones-list'),summary=$('scene-timeline-zones-summary');
      list.replaceChildren();panel.dataset.blocked=String(!plan.canSplit);
      $('scene-timeline-zones-info').textContent=c.label+' · '+c.strokeIds.length+' strokes · '+secs(c.durationFrames)+' s';
      summary.textContent=plan.canSplit?
        plan.parts.length+' proposed clips · '+secs(plan.availableDurationFrames)+' s total · Apply to confirm.':
        zoneFitPlan?.canFit?'These '+plan.parts.length+' zones require at least '+secs(plan.neededDurationFrames)+' s. Fit & split can extend the clip automatically. Review the timing changes below.':
        (plan.reason||'No subdivision is available.')+(plan.additionalFrames>0?
          ' Increase Clip (s) to at least '+secs(plan.neededDurationFrames)+' s and reopen this preview.':'');
      if(plan.changesStrokeOrder)summary.textContent+=' Grouping these zones changes the original stroke order. Apply only if this is the intended drawing order.';
      const fitPreview=$('scene-timeline-zones-fit-preview'),fitSummary=$('scene-timeline-zones-fit-summary'),shiftList=$('scene-timeline-zones-fit-shifts'),fitButton=$('scene-timeline-zones-fit-apply');
      shiftList.replaceChildren();fitPreview.hidden=!zoneFitPlan;fitButton.hidden=!zoneFitPlan;fitPreview.dataset.blocked=String(!zoneFitPlan?.canFit);
      if(zoneFitPlan){
        const fit=zoneFitPlan,delta=secs(fit.additionalFrames),count=fit.shiftedClips.length;
        const durationText='Clip: '+secs(fit.oldClipDurationFrames)+' s → '+secs(fit.newClipDurationFrames)+' s. Scene: '+secs(fit.oldSceneDurationFrames)+' s → '+secs(fit.newSceneDurationFrames)+' s.';
        fitSummary.textContent=fit.canFit?durationText+' '+count+' following '+(count===1?'clip shifts':'clips shift')+(count?' by +'+delta+' s.':' (none to move).')+' Existing gaps and final pause are preserved.':
          durationText+' '+(fit.reason||'The proposed fit is not available.');
        if(fit.canFit&&fit.newSceneDurationFrames>VIDEO_CAP)fitSummary.textContent+=' MP4 export is unavailable above 20 s; interactive preview remains available.';
        if(fit.canFit)for(const shifted of fit.shiftedClips){
          const original=t.clips.find(x=>x.clipId===shifted.clipId);
          const name=original?.label||shifted.clipId;
          shiftList.append(el('li','',name+' · start '+secs(shifted.oldStartFrame)+' s → '+secs(shifted.newStartFrame)+' s'));
        }
      }
      const displayParts=zoneFitPlan?.canFit?zoneFitPlan.plan.parts:plan.parts;
      for(const [index,part] of displayParts.entries()){
        const row=el('li','scene-timeline-zone-part'),name=el('strong','',part.label);
        const timing=part.durationFrames===null?'min '+secs(part.minDurationFrames)+' s':secs(part.durationFrames)+' s';
        name.title=part.label;row.append(el('span','',String(index+1)),name,el('small','',part.strokeIds.length+' strokes · '+timing));list.append(row);
      }
      panel.hidden=false;$('scene-timeline-split-zones').setAttribute('aria-expanded','true');lock();h.fit();
    }
    function closeMerge(){
      const panel=$('scene-timeline-merge-panel'),wasOpen=!panel.hidden;
      mergeOpen=false;mergePlan=null;mergeCandidates.clear();mergeFingerprint=null;mergeSelectedId=null;
      panel.hidden=true;$('scene-timeline-merge').setAttribute('aria-expanded','false');
      if(wasOpen)h.fit();
    }
    function mergeLabelValid(){
      const label=$('scene-timeline-merge-label').value.trim();return label.length>0&&label.length<=120;
    }
    function renderMergePlan(candidateId){
      const c=currentClip(),candidate=mergeCandidates.get(candidateId),plan=candidate?.plan||null;
      mergePlan=plan;
      const panel=$('scene-timeline-merge-panel'),summary=$('scene-timeline-merge-summary'),parts=$('scene-timeline-merge-parts'),label=$('scene-timeline-merge-label');
      parts.replaceChildren();panel.dataset.blocked=String(!plan?.canMerge);
      $('scene-timeline-merge-info').textContent=c.label+' · '+c.strokeIds.length+' strokes';
      summary.textContent=plan?.canMerge?
        plan.strokeIds.length+' strokes · '+secs(plan.durationFrames)+' s combined · Apply to confirm.':
        plan?.reason||'No other clip belongs to this Illustration instance.';
      if(plan?.changesStrokeOrder)summary.textContent+=' The merge changes the original stroke order. Apply only if this is the intended drawing order.';
      label.value=plan?.canMerge?plan.label:'';
      const proposed=candidate?[c,candidate.clip].sort((a,b)=>a.startFrame-b.startFrame):[c];
      for(const [index,clip] of proposed.entries()){
        if(index)parts.append(el('span','','+'));
        const card=el('div','scene-timeline-zone-part'),name=el('strong','',clip.label);
        name.title=clip.label;card.append(name,el('small','',clip.strokeIds.length+' strokes · '+secs(clip.durationFrames)+' s'));parts.append(card);
      }
      lock();
    }
    function openMerge(){
      const t=timeline(),c=currentClip();if(t?.version!==2||!c||h.locked()||drag)return;
      leaveCameraEdit();pausePlayback();closeSplit();closeZonePlan();
      const s=h.scene(),index=t.clips.findIndex(item=>item.clipId===c.clipId);
      // The nearest same-instance clip on either side is the only possible
      // touching candidate in that direction. The core decides eligibility.
      const prev=t.clips.slice(0,index).reverse().find(item=>item.elementId===c.elementId);
      const next=t.clips.slice(index+1).find(item=>item.elementId===c.elementId);
      mergeCandidates.clear();
      const select=$('scene-timeline-merge-other');select.replaceChildren();
      for(const clip of [prev,next].filter(Boolean)){
        const plan=globalThis.SceneTimeline.planMerge(t,s.elements,s.assets,{clipId:c.clipId,otherClipId:clip.clipId});
        mergeCandidates.set(clip.clipId,{clip,plan});
        const option=el('option','',clip.label+' · '+secs(clip.startFrame)+'–'+secs(clip.startFrame+clip.durationFrames)+' s'+(plan.canMerge?' · touching':' · blocked'));
        option.value=clip.clipId;select.append(option);
      }
      const preferred=[...mergeCandidates.entries()].find(([,v])=>v.plan.canMerge)?.[0]||mergeCandidates.keys().next().value;
      if(preferred)select.value=preferred;
      else {const option=el('option','','No matching clip');option.value='';select.append(option);}
      mergeOpen=true;mergeSelectedId=c.clipId;mergeFingerprint=h.fingerprint();
      $('scene-timeline-merge-panel').hidden=false;$('scene-timeline-merge').setAttribute('aria-expanded','true');
      renderMergePlan(preferred);h.fit();
    }

    const Camera=globalThis.SceneCamera,cameraTrack=$('scene-camera-track'),cameraKeys=$('scene-camera-keyframes'),cameraOverlay=$('scene-camera-overlay'),cameraViewport=$('scene-camera-viewport'),paper=$('scene-paper');
    let cameraEdit=false,cameraKeyId=null,cameraDrag=null,cameraKeyDrag=null,shotDraft=null,lastCameraMode=null,shotPreview=null,captureFeedbackTimer=null,captureRaf=null,advancedView=null,lastViewSession=null,lastViewMode=null;
    const viewSwitch=$('scene-timeline-advanced'),viewLabel=$('scene-timeline-view'),cameraLabel=document.querySelector('.scene-camera-label'),trackGrid=track.closest('.scene-timeline-grid');
    const captureGuide=$('scene-camera-capture-guide'),captureButton=$('scene-shot-from-view');
    const Shots=globalThis.SceneCameraShots;
    const cameraFrames=()=>h.scene().camera?.keyframes||[];
    const cameraKey=()=>cameraFrames().find(k=>k.id===cameraKeyId)||null;
    const keyAtPosition=()=>cameraFrames().find(k=>k.frameIndex===position)||null;
    function setCameraNumber(id,value,factor=1){const input=$(id);input.value=String(Number((value*factor).toFixed(4)));input.dataset.original=input.value;}
    function readCameraNumber(id,original,factor=1){const input=$(id);return input.value===input.dataset.original?original:input.valueAsNumber/factor;}
    function renderCameraPose(draft=null){
      const clip=h.autoCamera()&&currentClip(),passive=!cameraEdit&&!!clip&&expanded&&media.hidden&&!shotPreview;
      cameraOverlay.hidden=!timeline()||(!cameraEdit&&!passive);
      if(cameraOverlay.hidden){captureGuide.hidden=true;return;}
      const key=cameraKey(),editable=cameraEdit&&(Boolean(shotDraft)||!!key&&key.frameIndex===position);
      const pose=draft||shotDraft?.pose||Camera.evaluate(h.scene().camera,passive?clip.startFrame:position),{width,height}=h.scene().canvas,rect=Camera.rect(pose,width,height);
      cameraOverlay.dataset.editable=String(editable);cameraOverlay.dataset.passive=String(passive);cameraOverlay.dataset.dragging=String(Boolean(cameraDrag));
      cameraViewport.style.left=(rect.x/width*100)+'%';cameraViewport.style.top=(rect.y/height*100)+'%';
      cameraViewport.style.width=(rect.width/width*100)+'%';cameraViewport.style.height=(rect.height/height*100)+'%';
      cameraViewport.querySelector('.scene-camera-overlay-label').textContent=passive?'Viewer frame · '+(Shots.modeFor(h.scene(),clip)==='fixed'?'Fixed':Shots.modeFor(h.scene(),clip)==='fit'?'Auto':'Custom'):(shotDraft?'Adjust viewer frame':'Camera framing')+' · '+Number(pose.zoom.toFixed(2))+'×';
      renderCaptureGuide();
    }
    function samePose(a,b){return !!a&&!!b&&['centerX','centerY','zoom'].every(key=>Math.abs(a[key]-b[key])<=1e-8);}
    const captureTitle='Set camera to current view. Use Workspace zoom and pan to compose it first.';
    function renderCaptureGuide(){
      const clip=h.autoCamera()&&currentClip(),view=clip&&h.currentWorkspacePose();
      const available=!!view&&expanded&&!cameraEdit&&!shotPreview&&media.hidden&&!cameraOverlay.hidden;
      if(!available){captureGuide.hidden=true;return;}
      const savedPose=Camera.evaluate(h.scene().camera,clip.startFrame);
      // The blue frame is persistent; a dashed crop appears only when actual
      // workspace navigation proposes a new view. Fitting shows the full paper.
      const show=!view.fit&&!samePose(view.pose,savedPose);
      captureGuide.hidden=!show;
      if(!captureFeedbackTimer)captureButton.title=view.limited?captureTitle+' Paper or camera zoom limits constrain this view.':captureTitle;
      if(!show)return;
      const {width,height}=h.scene().canvas,rect=Camera.rect(view.pose,width,height);
      captureGuide.style.left=(rect.x/width*100)+'%';captureGuide.style.top=(rect.y/height*100)+'%';
      captureGuide.style.width=(rect.width/width*100)+'%';captureGuide.style.height=(rect.height/height*100)+'%';
      captureGuide.querySelector('span').textContent=view.limited?'Current view · limited':'Current view';
    }
    function workspaceChanged(){
      if(captureRaf!==null)return;
      captureRaf=requestAnimationFrame(()=>{captureRaf=null;renderCaptureGuide();});
    }
    function captureFeedback(label,message){
      if(captureFeedbackTimer!==null)clearTimeout(captureFeedbackTimer);
      captureButton.textContent=label;captureButton.title=message;$('scene-shot-feedback').textContent=message;
      captureFeedbackTimer=setTimeout(()=>{captureFeedbackTimer=null;captureButton.textContent='Set camera';renderCaptureGuide();},1800);
    }
    function setCameraToView(){
      const clip=currentClip(),view=h.currentWorkspacePose();
      if(!clip||!view||!h.autoCamera()||h.locked()||cameraEdit||shotPreview||!media.hidden||drag||cameraDrag||cameraKeyDrag||audioUI.dragging())return;
      try{
        const s=h.scene();
        if(Shots.modeFor(s,clip)==='fixed'&&samePose(Camera.evaluate(s.camera,clip.startFrame),view.pose)){
          captureFeedback('Already set',view.limited?'The camera already matches the bounded current view. No changes.':'The camera already matches your workspace view. No changes.');return;
        }
        const camera=Shots.build(s,s,{clip,mode:'fixed',pose:view.pose});
        if(h.apply({op:'setCamera',camera},clip.elementId))captureFeedback(view.limited?'Set (limited)':'Camera set',view.limited?'Camera set to the current view within paper and zoom limits. Undo reverses it; Save keeps it.':'Camera set to your current view. Undo reverses it; Save keeps it.');
      }catch(error){h.report(error);}
    }
    captureButton.onclick=setCameraToView;
    function syncTimelineView(){
      const session=h.workspaceSession(),auto=h.autoCamera();
      if(lastViewSession!==session||lastViewMode!==auto){advancedView=!auto;lastViewSession=session;lastViewMode=auto;}
      const visible=!!timeline()&&!!advancedView;
      if(trackGrid.dataset.cameraVisible!==String(visible)){trackGrid.dataset.cameraVisible=String(visible);panel.dataset.cameraVisible=String(visible);h.fit();}
      cameraTrack.hidden=cameraLabel.hidden=!visible;viewLabel.hidden=!timeline();viewSwitch.checked=!!advancedView;
    }
    viewSwitch.onchange=()=>{advancedView=viewSwitch.checked;syncTimelineView();renderCamera();};
    function syncCameraControls({fields=false}={}){
      const t=timeline(),keys=cameraFrames(),key=cameraKey(),exact=keyAtPosition(),editable=cameraEdit&&key?.frameIndex===position,locked=h.locked()||Boolean(drag||cameraDrag||cameraKeyDrag);
      $('scene-camera-edit').setAttribute('aria-pressed',String(cameraEdit));
      $('scene-camera-edit').textContent=cameraEdit?'Exit camera editor':'Edit camera';
      $('scene-camera-edit').disabled=locked||!t;
      $('scene-camera-add').disabled=locked||!t||Boolean(exact)||keys.length>=256;
      $('scene-camera-add').title=exact?'A keyframe already exists at the playhead.':'Add a camera keyframe at the playhead using its current framing.';
      $('scene-camera-key-count').textContent=h.autoCamera()?(keys.length/2)+' shot'+(keys.length===2?'':'s'):keys.length+(keys.length===1?' keyframe':' keyframes');
      $('scene-camera-key-count').title=Shots.hasOverview(h.scene())?'Includes the final overview':'';
      $('scene-camera-empty').hidden=keys.length>0;
      $('scene-camera-form').hidden=!editable;
      const status=$('scene-camera-status');
      const auto=h.autoCamera();
      const shot=currentClip(),showShot=auto&&!!shot&&expanded;
      $('scene-shot-tools').hidden=!showShot;
      captureButton.disabled=locked||audioUI.dragging()||!showShot||cameraEdit||!!shotPreview||!media.hidden;
      $('scene-shot-frame').disabled=locked||audioUI.dragging()||!showShot;
      $('scene-shot-frame').setAttribute('aria-pressed',String(!!shotDraft));
      $('scene-shot-frame').textContent=shotDraft?'Done adjusting':'Adjust shot';
      $('scene-shot-preview').disabled=locked||audioUI.dragging()||!showShot;
      $('scene-shot-preview').textContent=shotPreview?'Back to canvas':'Preview shot';
      $('scene-shot-preview').setAttribute('aria-pressed',String(!!shotPreview));
      $('scene-shot-hint').textContent=auto?'The blue viewer frame shows what viewers see. Set camera fixes your current workspace view to the canvas; Auto follows illustration placement.':'Manual camera is preserved. Use Camera to enable automatic framing.';
      $('scene-shot-mode').textContent=auto?'Use manual camera':'Enable automatic framing';
      $('scene-shot-mode').disabled=locked;$('scene-shot-mode').hidden=auto&&!advancedView;viewSwitch.disabled=locked||!t;
      const overview=Shots.hasOverview(h.scene()),overviewPlan=auto?Shots.overviewPlan(h.scene()):null;
      $('scene-overview-controls').hidden=!auto;
      $('scene-overview-toggle').checked=overview;
      $('scene-overview-toggle').disabled=locked||(!overview&&!overviewPlan?.ready);$('scene-overview-preview').hidden=!auto||!overview||advancedView;$('scene-overview-preview').disabled=locked||!overview;
      $('scene-overview-status').textContent=auto?(overviewPlan.ready?(overview?'Enabled · ':'')+'0.8 s smooth move; '+secs(overviewPlan.holdFrames)+' s final hold. '+(overviewPlan.outside.length?overviewPlan.outside.length+' illustration(s) extend beyond the paper; existing crop remains. ':'')+(overviewPlan.excluded.length?overviewPlan.excluded.length+' illustration(s) not visible at the end remain excluded.':''):overviewPlan.reason):'';

      $('scene-shot-draft').hidden=!shotDraft;$('scene-shot-guide').hidden=!!shotDraft;
      $('scene-shot-guide').textContent=auto?'Choose a drawing clip. Blue is the saved viewer frame. Zoom and pan, then Set camera to fix that view on the canvas. Adjust shot can resize it or restore Auto fit.':'Manual camera framing is preserved. Enable automatic framing only if you want to replace it.';
      $('scene-camera-advanced').hidden=auto;
      if(lastCameraMode!==auto){$('scene-camera-advanced').open=!auto;lastCameraMode=auto;}
      if(shotDraft){
        $('scene-shot-name').textContent=shotDraft.name+' · '+secs(shotDraft.clip.startFrame)+'–'+secs(shotDraft.clip.startFrame+shotDraft.clip.durationFrames)+' s';
        $('scene-shot-status').textContent='Drag the blue frame to move it, or drag a corner to make it tighter or wider. Changes apply on release; use Undo to reverse or Save to keep the project. Drawing timing stays unchanged.';
      }
      for(const id of ['scene-shot-fit','scene-shot-full','scene-shot-match'])$(id).disabled=locked;
      $('scene-shot-match').disabled=locked||!shotDraft||!timeline()?.clips.some(c=>c.startFrame<shotDraft.clip.startFrame);
      status.textContent=cameraEdit?(editable?'Drag the framing or corners. Apply numeric edits to this keyframe.':'Add a keyframe at this position to edit the framing.'):
        keys.length?'Camera framing applies in Play, View frame and MP4. Editor zoom remains independent.':'Camera off · Add a keyframe to frame your scene.';
      if(fields&&editable){
        setInput('scene-camera-time',key.frameIndex);
        $('scene-camera-time').max=secs(t.durationFrames-1);
        setCameraNumber('scene-camera-center-x',key.centerX,100);setCameraNumber('scene-camera-center-y',key.centerY,100);
        setCameraNumber('scene-camera-zoom',key.zoom);$('scene-camera-easing').value=key.easing;
      }
      for(const control of $('scene-camera-form').querySelectorAll('input,select,button'))control.disabled=locked||!editable;
      for(const button of cameraKeys.querySelectorAll('button'))button.disabled=h.locked()||Boolean(drag||cameraDrag);
    }
    function renderCamera(){
      const t=timeline(),keys=cameraFrames();syncTimelineView();
      if(!t){cameraEdit=false;cameraKeyId=null;shotDraft=null;}
      if(cameraKeyId&&!cameraKey())cameraKeyId=null;
      cameraKeys.replaceChildren();
      if(t&&h.autoCamera()){
        for(const c of t.clips){
          const name=h.scene().elements.find(e=>e.id===c.elementId)?.name||'Shot',button=el('button','scene-camera-shot',t.version===2?c.label:name);
          button.type='button';button.dataset.shotClip=clipKey(c);
          button.style.left=c.startFrame/t.durationFrames*100+'%';button.style.width=c.durationFrames/t.durationFrames*100+'%';
          button.title='Adjust the viewer frame: '+(t.version===2?name+' / '+c.label:name);button.setAttribute('aria-label',button.title);button.setAttribute('aria-pressed',String(clipKey(c)===selectedClipId));
          button.onclick=event=>{event.stopPropagation();chooseClip(c);openShot();};cameraKeys.append(button);
        }
        if(Shots.hasOverview(h.scene())){
          const p=Shots.overviewPlan(h.scene()),button=el('button','scene-camera-shot scene-camera-overview','Final overview');
          button.type='button';button.style.left=p.drawEnd/t.durationFrames*100+'%';button.style.width=(t.durationFrames-p.drawEnd)/t.durationFrames*100+'%';
          button.title='Preview the final overview';button.onclick=event=>{event.stopPropagation();leaveCameraEdit();requestFrame(p.last);};cameraKeys.append(button);
        }
      }else if(t)for(const key of keys){
        const button=el('button','scene-camera-keyframe');
        button.type='button';button.dataset.keyframeId=key.id;
        button.style.left=key.frameIndex/t.durationFrames*100+'%';
        button.dataset.edge=key.frameIndex===0?'start':key.frameIndex===t.durationFrames-1?'end':'';
        button.setAttribute('aria-pressed',String(key.id===cameraKeyId));
        button.title='Camera keyframe · '+secs(key.frameIndex)+' s · '+Number(key.zoom.toFixed(2))+'× · '+key.easing;
        button.setAttribute('aria-label',button.title+'. Drag to change time, or select to edit framing.');
        button.append(el('span'));
        button.addEventListener('pointerdown',event=>beginCameraKeyDrag(event,key,button));
        button.addEventListener('pointermove',moveCameraKeyDrag);
        button.addEventListener('pointerup',event=>finishCameraKeyDrag(event,true));
        button.addEventListener('pointercancel',event=>finishCameraKeyDrag(event,false));
        button.addEventListener('lostpointercapture',event=>finishCameraKeyDrag(event,false));
        button.addEventListener('click',event=>{if(event.detail===0&&!h.locked())selectCameraKey(key);});
        cameraKeys.append(button);
      }
      syncCameraControls({fields:true});renderCameraPose();
    }
    function leaveCameraEdit(){
      if(!cameraEdit&&!shotDraft)return;
      cameraEdit=false;shotDraft=null;renderCamera();h.repaint();h.fit();
    }
    function selectCameraKey(key){
      if(h.autoCamera()){const c=timeline()?.clips.find(c=>key&&key.frameIndex>=c.startFrame&&key.frameIndex<c.startFrame+c.durationFrames);if(c){chooseClip(c);openShot();}return;}
      shotDraft=null;$("scene-camera-advanced").open=true;clearMedia();closeSplit();closeZonePlan();closeMerge();
      cameraEdit=true;cameraKeyId=key?.id||null;
      if(key)position=key.frameIndex;
      updatePlayhead();renderCamera();h.repaint();h.fit();
    }
    function commitCamera(keys,nextId,nextPosition){
      const oldId=cameraKeyId,oldPosition=position;
      cameraKeyId=nextId;position=nextPosition;cameraEdit=true;
      const sorted=keys.slice().sort((a,b)=>a.frameIndex-b.frameIndex);
      const changed=h.apply({op:'setCamera',camera:sorted.length?{keyframes:sorted}:null},h.selection());
      if(!changed){cameraKeyId=oldId;position=oldPosition;updatePlayhead();renderCamera();}
      return changed;
    }
    function updateCameraKey(key,changes){
      return commitCamera(cameraFrames().map(k=>k.id===key.id?{...k,...changes}:k),key.id,changes.frameIndex??key.frameIndex);
    }
    function openShot(){
      if(h.locked()||!h.autoCamera()||!currentClip())return;
      try{
        const clip=currentClip(),pose=Camera.evaluate(h.scene().camera,clip.startFrame);
        clearMedia();closeSplit();closeZonePlan();closeMerge();
        const name=h.scene().elements.find(e=>e.id===clip.elementId).name;
        shotDraft={clip:{...clip},pose,name:timeline().version===2?name+' / '+clip.label:name,fingerprint:h.fingerprint()};
        cameraEdit=true;cameraKeyId=null;
        $('scene-context-camera').click();renderCamera();h.repaint();h.fit();
      }catch(error){h.report(error);}
    }
    function saveShot(mode,pose){
      if(!shotDraft||h.locked()||shotDraft.fingerprint!==h.fingerprint()||!currentClip()||clipKey(shotDraft.clip)!==clipKey(currentClip()))return;
      try{
        const clip=shotDraft.clip,nextMode=mode==='custom'&&Shots.modeFor(h.scene(),clip)==='fixed'?'fixed':mode,camera=Shots.build(h.scene(),h.scene(),{clip,mode:nextMode,pose});
        shotDraft=null;
        if(h.apply({op:'setCamera',camera},h.selection()))h.notice('Viewer frame updated. Save to keep the project.','success');
        openShot();
      }catch(error){h.report(error);renderCamera();}
    }
    function previewShot(){
      if(shotPreview){clearMedia();return;}
      const clip=currentClip();if(!clip||!h.autoCamera()||h.locked()||drag||cameraDrag||cameraKeyDrag||audioUI.dragging())return;
      leaveCameraEdit();clearMedia();
      // The final drawing frame is meaningful; a clip's start often shows no art.
      // Keep the original cursor so Back returns to the exact editing position.
      shotPreview={clipId:clipKey(clip),fingerprint:h.fingerprint(),oldPosition:position,workspace:h.captureWorkspace()};
      h.fitShotPreview();renderCameraPose();syncCameraControls();
      requestFrame(clip.startFrame+clip.durationFrames-1,{shot:true});
    }
    $('scene-shot-frame').onclick=()=>shotDraft?leaveCameraEdit():openShot();
    $('scene-shot-preview').onclick=previewShot;
    $('scene-shot-fit').onclick=()=>saveShot('fit');
    $('scene-shot-full').onclick=()=>saveShot('full');
    $('scene-shot-match').onclick=()=>saveShot('same');
    $('scene-overview-preview').onclick=()=>{const p=Shots.overviewPlan(h.scene());if(p.ready&&Shots.hasOverview(h.scene())&&!h.locked()){leaveCameraEdit();requestFrame(p.last);}};
    $('scene-overview-toggle').onchange=()=>{
      if(h.locked()||!h.autoCamera())return;
      try{
        const enabled=$('scene-overview-toggle').checked,camera=Shots.build(h.scene(),h.scene(),null,enabled);
        leaveCameraEdit();
        if(h.apply({op:'setCamera',camera},h.selection()))h.notice(enabled?'Final overview enabled. No drawing or audio timing changed.':'Final overview disabled.','success');
      }catch(error){h.report(error);renderCamera();}
    };
    $('scene-shot-mode').onclick=()=>{leaveCameraEdit();if(h.changeAutoCamera(!h.autoCamera())&&!h.autoCamera())$('scene-camera-advanced').open=true;renderCamera();};
    $('scene-camera-edit').onclick=()=>{
      if(h.locked()||drag||cameraDrag||cameraKeyDrag)return;
      if(cameraEdit)leaveCameraEdit();else selectCameraKey(keyAtPosition());
    };
    $('scene-camera-add').onclick=()=>{
      if(h.locked()||drag||cameraDrag||cameraKeyDrag||!timeline()||keyAtPosition())return;
      clearMedia();closeSplit();closeZonePlan();closeMerge();
      const pose=Camera.evaluate(h.scene().camera,position),key={id:'cam_'+globalThis.TrazoRequestId.create(),frameIndex:position,...pose,easing:'smooth'};
      if(commitCamera([...cameraFrames(),key],key.id,position))h.notice('Camera keyframe added.','success');
      h.fit();
    };
    $('scene-camera-form').onsubmit=event=>{
      event.preventDefault();const key=cameraKey();if(!key||!cameraEdit||h.locked()||drag||cameraDrag||cameraKeyDrag)return;
      try{
        const frameIndex=readInput('scene-camera-time',key.frameIndex),centerX=readCameraNumber('scene-camera-center-x',key.centerX,100),
          centerY=readCameraNumber('scene-camera-center-y',key.centerY,100),zoom=readCameraNumber('scene-camera-zoom',key.zoom);
        const pose=Camera.clamp(centerX,centerY,zoom),easing=$('scene-camera-easing').value;
        if(updateCameraKey(key,{frameIndex,...pose,easing})){
          h.notice(pose.centerX!==centerX||pose.centerY!==centerY||pose.zoom!==zoom?'Camera keyframe updated; framing was clamped within the paper.':'Camera keyframe updated.','success');
        }
      }catch(error){h.report(error);renderCamera();}
    };
    $('scene-camera-delete').onclick=()=>{
      const key=cameraKey();if(!key||h.locked()||drag||cameraDrag||cameraKeyDrag)return;
      if(commitCamera(cameraFrames().filter(k=>k.id!==key.id),null,position))h.notice('Camera keyframe deleted.','success');
    };
    function cameraPoint(event){
      const r=paper.getBoundingClientRect();return {x:(event.clientX-r.left)/r.width,y:(event.clientY-r.top)/r.height};
    }
    function beginCameraDrag(event){
      const key=cameraKey();if(!cameraEdit||(!shotDraft&&(!key||key.frameIndex!==position))||event.button!==0||h.locked()||drag||cameraDrag||cameraKeyDrag)return;
      event.preventDefault();event.stopPropagation();
      const target=event.target.closest('.scene-camera-handle')||cameraViewport,corner=target.dataset.corner||null,p=cameraPoint(event);
      const pose=shotDraft?.pose||Camera.clamp(key.centerX,key.centerY,key.zoom);
      const d={pointer:event.pointerId,target,key,corner,pose,start:p,next:pose,moved:false};
      if(corner){
        const sx=corner.endsWith('e')?1:-1,sy=corner.startsWith('s')?1:-1,half=.5/pose.zoom;
        d.sx=sx;d.sy=sy;d.anchor={x:pose.centerX-sx*half,y:pose.centerY-sy*half};
        d.grab={x:p.x-(pose.centerX+sx*half),y:p.y-(pose.centerY+sy*half)};
      }
      cameraDrag=d;target.setPointerCapture(event.pointerId);h.syncDisabled();renderCameraPose();
    }
    function moveCameraDrag(event){
      const d=cameraDrag;if(!d||event.pointerId!==d.pointer)return;
      event.preventDefault();event.stopPropagation();
      const p=cameraPoint(event);if(p.x!==d.start.x||p.y!==d.start.y)d.moved=true;
      if(d.corner){
        // Fixed-aspect crop resize about the opposite corner; constrain its
        // diagonal extent to the available paper and native zoom limits.
        const {width,height}=h.scene().canvas,{sx,sy,anchor,grab}=d;
        const maxSize=Math.min(1,sx>0?1-anchor.x:anchor.x,sy>0?1-anchor.y:anchor.y);
        const projected=((p.x-grab.x-anchor.x)*sx*width*width+(p.y-grab.y-anchor.y)*sy*height*height)/(width*width+height*height);
        const size=Math.max(1/8,Math.min(maxSize,projected));
        d.next=Camera.clamp(anchor.x+sx*size/2,anchor.y+sy*size/2,1/size);
      }else d.next=Camera.clamp(d.pose.centerX+p.x-d.start.x,d.pose.centerY+p.y-d.start.y,d.pose.zoom);
      renderCameraPose(d.next);
    }
    function finishCameraDrag(event,commit){
      const d=cameraDrag;if(!d||event.pointerId!==d.pointer)return;
      if(commit)moveCameraDrag(event);
      cameraDrag=null;try{if(d.target.hasPointerCapture(d.pointer))d.target.releasePointerCapture(d.pointer);}catch{}
      h.syncDisabled();
      if(commit&&d.moved&&shotDraft){saveShot('custom',d.next);}
      else if(commit&&d.moved&&(d.next.centerX!==d.pose.centerX||d.next.centerY!==d.pose.centerY||d.next.zoom!==d.pose.zoom))updateCameraKey(d.key,d.next);
      else renderCamera();
    }
    cameraViewport.addEventListener('pointerdown',beginCameraDrag);
    cameraViewport.addEventListener('pointermove',moveCameraDrag);
    cameraViewport.addEventListener('pointerup',e=>finishCameraDrag(e,true));
    cameraViewport.addEventListener('pointercancel',e=>finishCameraDrag(e,false));
    cameraViewport.addEventListener('lostpointercapture',e=>finishCameraDrag(e,false));
    function beginCameraKeyDrag(event,key,button){
      if(h.locked()||drag||cameraDrag||cameraKeyDrag||event.button!==0)return;
      if(h.autoCamera()){event.preventDefault();event.stopPropagation();selectCameraKey(key);return;}
      event.preventDefault();event.stopPropagation();pausePlayback();
      button.focus({preventScroll:true});
      cameraKeyDrag={pointer:event.pointerId,key,button,startX:event.clientX,scrollX:scroll.scrollLeft,width:track.getBoundingClientRect().width,frame:key.frameIndex,moved:false};
      button.setPointerCapture(event.pointerId);h.syncDisabled();
    }
    function moveCameraKeyDrag(event){
      const d=cameraKeyDrag,t=timeline();if(!d||d.pointer!==event.pointerId)return;
      event.preventDefault();event.stopPropagation();
      const dx=event.clientX-d.startX+scroll.scrollLeft-d.scrollX;
      if(Math.abs(dx)>3)d.moved=true;
      if(!d.moved)return;
      d.frame=Math.max(0,Math.min(t.durationFrames-1,d.key.frameIndex+Math.round(dx*t.durationFrames/d.width)));
      d.button.style.left=d.frame/t.durationFrames*100+'%';d.button.dataset.edge=d.frame===0?'start':d.frame===t.durationFrames-1?'end':'';d.button.dataset.dragging='true';
      $('scene-camera-status').textContent='Move camera keyframe to '+secs(d.frame)+' s';
    }
    function finishCameraKeyDrag(event,commit){
      const d=cameraKeyDrag;if(!d||d.pointer!==event.pointerId)return;
      if(commit)moveCameraKeyDrag(event);
      cameraKeyDrag=null;try{if(d.button.hasPointerCapture(d.pointer))d.button.releasePointerCapture(d.pointer);}catch{}
      h.syncDisabled();
      if(commit&&d.moved&&d.frame!==d.key.frameIndex){clearMedia();cameraEdit=true;updateCameraKey(d.key,{frameIndex:d.frame});}
      else if(commit&&!d.moved)selectCameraKey(d.key);
      else renderCamera();
    }
    cameraTrack.addEventListener('pointerdown',event=>{
      if(event.target.closest('button')||event.button!==0||h.locked()||drag||cameraDrag||cameraKeyDrag||!timeline())return;
      event.preventDefault();event.stopPropagation();
      const r=track.getBoundingClientRect();position=Math.max(0,Math.min(timeline().durationFrames-1,Math.floor((event.clientX-r.left)/r.width*timeline().durationFrames)));
      selectCameraKey(keyAtPosition());
    });

    // Playback is a transient view of the same scene snapshot. No MP4, server
    // render request, or persisted field is needed to play or seek.
    function playbackControls(){
      const button=$('scene-timeline-play');
      button.textContent=playing?'Pause':pendingPlay?'Cancel preview':!shotPreview&&!media.hidden&&position<timeline()?.durationFrames-1?'Resume':'Play';
      button.setAttribute('aria-pressed',String(playing));
      button.title=playing?'Pause interactive preview':pendingPlay?'Cancel preview preparation':(!media.hidden?'Resume interactive preview':'Play an interactive preview');
      media.dataset.playing=String(playing);
    }
    function pausePlayback(){
      const wasPlaying=playing;playing=false;audioUI.stop();if(rafId!==null)cancelAnimationFrame(rafId);rafId=null;
      playbackControls();if(wasPlaying)scheduleQualityUpgrade();
    }
    const QUALITY_TIERS=[640,960,1280,1600,1920];
    function previewTargetEdge(){
      const rect=$('scene-canvas').getBoundingClientRect(),native=Math.max(h.scene().canvas.width,h.scene().canvas.height);
      const dpr=Math.min(2,window.devicePixelRatio||1);
      const pixels=Math.ceil(Math.max(rect.width,rect.height)*dpr);
      const tier=QUALITY_TIERS.find(value=>value>=pixels)||QUALITY_TIERS.at(-1);
      // The adapter clamps to the actual scene dimensions and pixel budget;
      // its requested edge must be at least 640 even for a smaller scene.
      return Math.max(640,Math.min(native,tier));
    }
    function qualityAdequate(target=previewTargetEdge()){
      return !!player&&playerFingerprint===lastFingerprint&&
        (playerRequestedEdge>=target||Math.max(player.width,player.height)>=Math.min(target,Math.max(h.scene().canvas.width,h.scene().canvas.height)));
    }
    function qualityBusy(){
      return playing||Boolean(scrubPointer)||rangeScrubbing||scrubRaf!==null||scrubTarget!==null||scrubWaiting||performance.now()-lastScrubAt<200;
    }
    function cancelQuality(){
      if(qualityTimer!==null){clearTimeout(qualityTimer);qualityTimer=null;}
      qualityPending=false;
    }
    function scheduleQualityUpgrade(){
      // Avoid a layout read in the hot scrub path; measure only after settling.
      if(!timeline()?.clips.length){cancelQuality();return;}
      if(qualityTimer!==null)clearTimeout(qualityTimer);
      const token=generation;qualityPending=true;
      qualityTimer=setTimeout(()=>{
        qualityTimer=null;
        if(token!==generation||qualityAdequate()){qualityPending=false;return;}
        if(h.locked()||drag||cameraDrag||cameraKeyDrag||qualityBusy()||pendingPlay||prepareTask)return;
        qualityPending=false;
        if(player)void preparePlayer(false);
        else scheduleWarm();
      },300);
    }

    function previewStatus(text=''){$('scene-timeline-preview-status').textContent=text;}
    function cancelWarm(){
      if(warmTimer!==null){clearTimeout(warmTimer);warmTimer=null;}
      if(warmIdle!==null){if(typeof cancelIdleCallback==='function')cancelIdleCallback(warmIdle);else clearTimeout(warmIdle);warmIdle=null;}
    }
    function cancelScrub(){
      if(scrubRaf!==null)cancelAnimationFrame(scrubRaf);
      scrubRaf=null;scrubTarget=null;scrubWaiting=false;
    }
    function releaseScrubPointer(){
      const active=scrubPointer;scrubPointer=null;
      if(active)try{if(active.target.hasPointerCapture(active.id))active.target.releasePointerCapture(active.id);}catch{}
      syncTimeZoomControls();
    }
    function cancelPrepare(){
      const task=prepareTask;prepareTask=null;
      if(task)task.controller.abort();
      previewStatus();
    }
    function clearMedia({dispose=false}={}){
      generation++;playToken++;pendingPlay=false;rangeScrubbing=false;cancelWarm();cancelScrub();releaseScrubPointer();cancelPrepare();
      pausePlayback();cancelQuality();media.hidden=true;display.hidden=true;$('scene-timeline-edit').hidden=true;renderedFrame=-1;
      if(shotPreview){const previous=shotPreview;shotPreview=null;position=previous.oldPosition;h.restoreWorkspace(previous.workspace);updatePlayhead();}
      renderCameraPose();syncCameraControls();
      if(dispose&&player){player.dispose();player=null;playerFingerprint=null;playerRequestedEdge=0;display.width=display.height=1;}
      playbackControls();
    }
    function drawLocal(index){
      if(!player||playerFingerprint!==lastFingerprint)return false;
      const frame=player.frame(index),source=frame.canvas;
      if(!source||source.width!==player.width||source.height!==player.height||frame.evaluation?.frameIndex!==index)throw new Error('The preview frame does not match the scene.');
      if(display.width!==source.width||display.height!==source.height){display.width=source.width;display.height=source.height;}
      displayContext.clearRect(0,0,display.width,display.height);
      displayContext.drawImage(source,0,0);
      position=index;renderedFrame=index;display.dataset.frameIndex=String(index);display.dataset.activeClipId=frame.evaluation?.activeClipId||'';updatePlayhead();
      const wasHidden=media.hidden;
      media.hidden=false;display.hidden=false;$('scene-timeline-edit').hidden=!!shotPreview;
      $('scene-timeline-media-badge').textContent=(shotPreview?'Shot preview':frame.evaluation?.camera?'Camera preview':'Interactive preview')+' · '+source.width+'×'+source.height+' · '+secs(position)+' s';
      if(wasHidden){renderCameraPose();syncCameraControls();}
      playbackControls();return true;
    }
    function previewError(error){clearMedia({dispose:true});h.report(error);}
    // One asynchronous local preparation per scene fingerprint, without
    // locking controls. The most recent seek wins while resources decode.
    function preparePlayer(foreground=true){
      const s=h.scene(),t=s.timeline,expected=lastFingerprint;
      if(!t||h.locked()||drag||cameraDrag||cameraKeyDrag)return Promise.resolve(null);
      const target=previewTargetEdge();
      if(qualityAdequate(target))return Promise.resolve(player);
      if(player&&playerFingerprint===expected&&qualityBusy()&&!pendingPlay){scheduleQualityUpgrade();return Promise.resolve(player);}
      if(prepareTask?.fingerprint===expected){
        if(foreground){prepareTask.foreground=true;previewStatus('Preparing preview…');}
        return prepareTask.promise;
      }
      cancelWarm();cancelPrepare();
      const task={fingerprint:expected,generation,foreground,edge:target,controller:new AbortController(),promise:null};
      prepareTask=task;if(foreground)previewStatus('Preparing preview…');
      // Allow the newly moved head to paint before validation/decoding.
      task.promise=new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0))).then(async()=>{
        let prepared=null;
        try{
          if(prepareTask!==task||task.controller.signal.aborted)return null;
          task.edge=Math.max(task.edge,previewTargetEdge());
          prepared=await globalThis.SceneInteractive.prepare(s,{profile:'preview',previewEdge:task.edge,signal:task.controller.signal});
          if(prepareTask!==task||generation!==task.generation||lastFingerprint!==expected||task.controller.signal.aborted)return null;
          if(prepared.fingerprint!==expected||prepared.count!==t.durationFrames||prepared.fps!==FPS)throw new Error('The interactive preview does not match the scene.');
          // Keep the current player/raster during active playback or a rapid
          // scrub. A settled resize retries the quality upgrade when safe.
          if(player&&playerFingerprint===expected&&qualityBusy()&&!pendingPlay){scheduleQualityUpgrade();return player;}
          const previous=player,visible=!media.hidden;
          player=prepared;playerFingerprint=expected;playerRequestedEdge=task.edge;prepared=null;
          if(previous)previous.dispose();
          if(visible&&!playing&&!pendingPlay&&!scrubWaiting&&scrubTarget===null){try{drawLocal(position);}catch(error){previewError(error);return null;}}
          return player;
        }catch(error){if(prepareTask===task&&!task.controller.signal.aborted&&task.foreground)h.report(error);return null;}
        finally{
          if(prepared)prepared.dispose();
          if(prepareTask===task){prepareTask=null;previewStatus();if(player&&!qualityAdequate())scheduleQualityUpgrade();}
        }
      });
      return task.promise;
    }
    function scheduleWarm(){
      cancelWarm();
      const s=h.scene(),token=generation;
      if(!s.timeline?.clips.length||s.assets.reduce((n,a)=>n+a.payload.length,0)>8*1024*1024)return;
      warmTimer=setTimeout(()=>{
        warmTimer=null;const start=()=>{
          warmIdle=null;
          if(token===generation&&!h.locked()&&!drag&&!cameraDrag&&!cameraKeyDrag&&!scrubPointer&&!player&&!prepareTask)void preparePlayer(false);
        };
        warmIdle=typeof requestIdleCallback==='function'?requestIdleCallback(start,{timeout:650}):setTimeout(start,0);
      },220);
    }
    function playbackTick(now){
      rafId=null;if(!playing||!player)return;
      try{
        const elapsed=audioUI.elapsedMs()??(now-anchorTime);
        const at=Math.min(player.count-1,anchorFrame+Math.max(0,Math.floor(elapsed*FPS/1000)));
        if(at!==renderedFrame&&!drawLocal(at)){pausePlayback();return;}
        if(elapsed>=(player.count-anchorFrame)*1000/FPS){pausePlayback();return;}
        rafId=requestAnimationFrame(playbackTick);
      }catch(error){previewError(error);}
    }
    async function playPause(){
      if(playing){pausePlayback();return;}
      if(h.locked()||drag||cameraDrag||cameraKeyDrag||audioUI.dragging()||!timeline()?.clips.length)return;
      if(shotPreview)clearMedia();leaveCameraEdit();
      if(pendingPlay){pendingPlay=false;playToken++;cancelPrepare();playbackControls();return;}
      cancelScrub();releaseScrubPointer();pendingPlay=true;
      const token=++playToken,version=generation;playbackControls();
      // Resume AudioContext in the trusted Play gesture, not after decoding.
      const unlocked=audioUI.unlock().then(()=>null,error=>error);
      const ready=await preparePlayer(),audioError=await unlocked;
      if(token!==playToken||version!==generation)return;
      pendingPlay=false;playbackControls();
      if(!ready||h.locked()||player!==ready)return;
      if(audioError){previewError(audioError);return;}
      try{
        if(position>=ready.count-1)position=0;
        anchorFrame=position;anchorTime=performance.now();audioUI.start(position);playing=true;drawLocal(position);
        rafId=requestAnimationFrame(playbackTick);
      }catch(error){previewError(error);}
    }
    function scheduleScrub(){
      if(scrubRaf!==null||scrubTarget===null||h.locked()||drag||!player||playerFingerprint!==lastFingerprint)return;
      const token=generation;
      scrubRaf=requestAnimationFrame(()=>{
        scrubRaf=null;if(token!==generation||scrubTarget===null||h.locked()||drag)return;
        const latest=scrubTarget;scrubTarget=null;
        try{if(latest!==renderedFrame||media.hidden)drawLocal(latest);}catch(error){previewError(error);}
      });
    }
    function requestFrame(target=position,{shot=false}={}){
      if(h.locked()||drag||cameraDrag||cameraKeyDrag||audioUI.dragging()||!timeline())return;
      if(!shot&&shotPreview){const previous=shotPreview;shotPreview=null;h.restoreWorkspace(previous.workspace);syncCameraControls();$('scene-timeline-edit').hidden=media.hidden;}
      leaveCameraEdit();pendingPlay=false;playToken++;pausePlayback();lastScrubAt=performance.now();position=target;updatePlayhead();scrubTarget=position;scheduleQualityUpgrade();
      if(player&&playerFingerprint===lastFingerprint){scheduleScrub();return;}
      if(scrubWaiting){if(prepareTask){prepareTask.foreground=true;previewStatus('Preparing preview…');}return;}
      scrubWaiting=true;const token=generation;
      void preparePlayer().then(ready=>{
        if(token!==generation)return;
        scrubWaiting=false;if(ready)scheduleScrub();else{scrubTarget=null;if(shotPreview)clearMedia();}
      });
    }
    function scrubFromPointer(event){
      const t=timeline(),r=track.getBoundingClientRect();
      if(!t||r.width<=0)return;
      requestFrame(Math.floor((event.clientX-r.left)/r.width*t.durationFrames));
    }
    function beginScrubPointer(event){
      if(h.locked()||drag||audioUI.dragging()||scrubPointer||!timeline()||event.button!==0)return;
      event.preventDefault();event.stopPropagation();
      const target=event.currentTarget;scrubPointer={id:event.pointerId,target};
      target.focus({preventScroll:true});target.setPointerCapture(event.pointerId);syncTimeZoomControls();scrubFromPointer(event);
    }
    function moveScrubPointer(event){if(scrubPointer?.id===event.pointerId){event.preventDefault();scrubFromPointer(event);}}
    function finishScrubPointer(event,commit){
      if(scrubPointer?.id!==event.pointerId)return;
      if(commit)scrubFromPointer(event);releaseScrubPointer();scheduleQualityUpgrade();
    }
    function updatePlayhead(){
      const t=timeline();if(!t)return;
      position=Math.max(0,Math.min(t.durationFrames-1,Math.round(position)));
      seek.value=String(position);$('scene-timeline-time').textContent=secs(position)+' s';
      $('scene-timeline-export-frame').title='Export current frame PNG: frame '+(position+1)+' at '+secs(position)+' s.';
      $('scene-timeline-export-frame').setAttribute('aria-label',$('scene-timeline-export-frame').title);
      $('scene-timeline-playhead').style.left=(position/t.durationFrames*100)+'%';
      const locked=h.locked()||Boolean(drag||cameraDrag||cameraKeyDrag);
      $('scene-timeline-prev-frame').disabled=locked||position<=0;
      $('scene-timeline-next-frame').disabled=locked||position>=t.durationFrames-1;
      $('scene-camera-add').disabled=locked||Boolean(keyAtPosition())||cameraFrames().length>=256;
    }
    function lock(){
      const t=timeline(),locked=h.locked()||Boolean(drag||cameraDrag||cameraKeyDrag||audioUI.dragging()),c=currentClip();
      syncReorder(locked,c,t);
      $('scene-timeline-enable').disabled=locked||!h.scene().elements.length;
      $('scene-timeline-toggle').disabled=locked;
      $('scene-timeline-upgrade').disabled=locked||!t||t.version!==1||!t.clips.length;
      $('scene-timeline-split').disabled=locked||t?.version!==2||!c||!isDraw(c)||c.strokeIds.length<2||c.durationFrames<60;
      $('scene-timeline-split-zones').disabled=locked||t?.version!==2||!c||!isDraw(c);
      $('scene-timeline-split-zones').title=!isDraw(c)?entranceSplitHint:'Split by the existing Illustration zones.';
      $('scene-timeline-zones-apply').disabled=locked||!isDraw(c)||!zonePlan?.canSplit;
      $('scene-timeline-zones-fit-apply').disabled=locked||!isDraw(c)||!zoneFitPlan?.canFit;
      $('scene-timeline-zones-cancel').disabled=locked;
      $('scene-timeline-merge').disabled=locked||t?.version!==2||!c||!isDraw(c);
      $('scene-timeline-merge-other').disabled=locked||!mergeCandidates.size;
      $('scene-timeline-merge-label').disabled=locked||!mergePlan?.canMerge;
      $('scene-timeline-merge-apply').disabled=locked||!mergePlan?.canMerge||!mergeLabelValid();
      $('scene-timeline-merge-cancel').disabled=locked;
      $('scene-timeline-split').title=!isDraw(c)?entranceSplitHint:c?.strokeIds?.length<2?'The clip must contain at least two strokes.':c?.durationFrames<60?'Extend the clip to at least 2 seconds before splitting.':'Select a zone, group or range of strokes.';
      for(const input of $('scene-timeline-split-form').querySelectorAll('input,select,button'))input.disabled=locked;
      if(splitOpen&&!locked){$('scene-timeline-split-count').disabled=$('scene-timeline-split-method').value!=='first';updateSplit();}
      for(const id of ['scene-timeline-seek','scene-timeline-frame','scene-timeline-duration','scene-timeline-apply','scene-timeline-playhead-handle'])$(id).disabled=locked||!t;
      $('scene-timeline-prev-frame').disabled=locked||!t||position<=0;$('scene-timeline-next-frame').disabled=locked||!t||position>=t.durationFrames-1;
      if(!locked){scheduleScrub();if(qualityPending)scheduleQualityUpgrade();}
      for(const id of ['scene-timeline-start','scene-timeline-clip-duration'])$(id).disabled=locked||!c;
      const available=!!t&&t.clips.length>0;
      if(h.locked()&&playing)pausePlayback();
      $('scene-timeline-play').disabled=locked||!available;
      const delivery=Delivery.videoStatus({kind:'scene',canvas:h.scene().canvas,frames:t?.durationFrames}),budget=globalThis.ProjectSizeUI.scene(h.scene()),ready=delivery.ready&&budget.fits;
      const reason=available&&!ready?[...delivery.reasons,...(!budget.fits?['Scene project is over its embedded size limit. '+globalThis.ProjectSizeUI.summary(budget)]:[])].join(' '):'';
      $('scene-timeline-export').disabled=locked||!available||!ready;
      $('scene-timeline-preflight').disabled=locked||!available||!ready;
      $('scene-timeline-export-frame').disabled=locked||!available;
      $('scene-timeline-gif-preview').disabled=locked||!available||!budget.fits||t.durationFrames<6;
      $('scene-timeline-gif-preview').title=!budget.fits?'Reduce the project size before exporting a GIF.':'Export a selected silent looping GIF preview, up to 15 seconds.';
      $('scene-video-delivery-limit').hidden=!reason;$('scene-video-delivery-limit').textContent=reason;
      $('scene-timeline-export').title=reason||(h.scene().audio?'Export MP4 with audio at scene resolution.':'Export silent MP4 at scene resolution.');
      $('scene-timeline-edit').disabled=locked;
      // Do not disable the actively captured clip; pointerup must still arrive.
      for(const b of clips.querySelectorAll('button'))b.disabled=(h.locked()||Boolean(cameraDrag||cameraKeyDrag))&&!drag;
      for(const b of $('scene-visibility-track').querySelectorAll('button'))b.disabled=locked;
      syncCameraControls();audioUI.lock();subtitleUI.lock();syncTimeZoomControls();
    }
    function renderVisibility(){
      const s=h.scene(),t=s.timeline,e=s.elements.find(e=>e.id===h.selection()),lane=$('scene-visibility-track'),label=$('scene-visibility-label'),grid=lane.closest('.scene-timeline-grid');
      const schedule=e?.exit&&t?globalThis.SceneExit.schedule(e,t):null,visible=Boolean(schedule);
      if(grid.dataset.visibility!==String(visible)){grid.dataset.visibility=String(visible);h.fit();}
      lane.hidden=label.hidden=!visible;lane.replaceChildren();if(!visible)return;
      const name=$('scene-visibility-name');name.textContent=e.name;name.title=e.name;
      lane.dataset.elementId=e.id;
      for(const [phase,start,end,text] of [['hold',schedule.holdStart,schedule.holdEnd,'Hold'],['exit',schedule.exitStart,schedule.exitEnd,h.exitLabel(schedule.mode)]]){
        if(end<=start)continue;
        const button=el('button','scene-visibility-phase',text);button.type='button';button.dataset.phase=phase;button.dataset.startFrame=String(start);button.dataset.endFrame=String(end);
        button.style.left=start/t.durationFrames*100+'%';button.style.width=(end-start)/t.durationFrames*100+'%';
        button.title=text+' · '+secs(start)+'–'+secs(end)+' s · Click to preview';button.setAttribute('aria-label',button.title);
        button.onclick=event=>{event.stopPropagation();if(h.locked()||drag)return;const ratio=event.detail?((event.clientX-button.getBoundingClientRect().left)/button.getBoundingClientRect().width):.5;requestFrame(Math.max(start,Math.min(end-1,start+Math.floor((end-start)*ratio))));};
        lane.append(button);
      }
    }
    // Single, transient horizontal scale: all lanes keep their original native
    // frame-percentage positions. Zoom never enters SceneDocument or seeks.
    function timeZoomBlocked(){
      return h.locked()||Boolean(drag||cameraDrag||cameraKeyDrag||audioUI.dragging()||scrubPointer||rangeScrubbing);
    }
    function syncTimeZoomControls(){
      const visible=!!timeline()&&expanded,blocked=timeZoomBlocked(),locked=blocked||!timeView;
      timeZoom.hidden=!visible;
      zoomIn.disabled=!visible||locked||timeView.atMax;
      zoomOut.disabled=!visible||locked||timeView.atFit;
      zoomFit.disabled=!visible||locked;
      zoomFit.setAttribute('aria-pressed',String(!!timeView?.atFit));
      if(timeView){
        zoomReadout.textContent=Number((timeView.pxPerFrame/timeView.fitScale).toFixed(1))+'×';
        zoomReadout.title='About '+secs(Math.min(timeView.frameCount,timeView.viewport/timeView.pxPerFrame))+' s visible of '+secs(timeView.frameCount)+' s';
      }
      if(visible&&!blocked&&timeMeasurePending)scheduleTimeMeasure();
    }
    function renderTimeTicks(){
      if(!timeView||!timeline()||!expanded)return;
      const {major,minor}=TimeScale.tickSteps(timeView),ticks=TimeScale.ticks(timeView,scroll.scrollLeft);
      const key=[timeView.frameCount,major,minor,ticks[0]?.frame,ticks.at(-1)?.frame].join(':');
      if(timeTickKey===key)return;
      timeTickKey=key;ruler.replaceChildren();
      for(const row of ticks){
        const tick=el('span','scene-timeline-tick',row.label);
        tick.dataset.frame=String(row.frame);tick.style.left=(row.fraction*100)+'%';ruler.append(tick);
      }
      // The grid uses the same canonical frame fraction as ticks and clips.
      track.style.setProperty('--timeline-grid',(minor/timeView.frameCount*100)+'%');
    }
    function renderRuler(t){
      if(!t||!expanded)return;
      const session=h.workspaceSession(),fresh=session!==timeViewSession;
      if(fresh){timeViewSession=session;timeScaleRequested=null;timeView=null;timeTickKey=null;}
      if(timeZoomBlocked()){timeMeasurePending=true;return;}
      const next=TimeScale.resolve(t.durationFrames,scroll.clientWidth,timeScaleRequested);
      if(!next){timeMeasurePending=true;return;}
      timeMeasurePending=false;
      const previous=timeView,anchor=previous?TimeScale.anchor(previous,scroll.scrollLeft,position):null;
      const unchanged=previous&&previous.width===next.width&&previous.viewport===next.viewport&&previous.frameCount===next.frameCount;
      timeView=next;
      if(!unchanged){
        // Freeze the pixel width during pointer gestures, even if the outer
        // viewport resizes. ResizeObserver catches up after release.
        track.style.minWidth='0px';track.style.width=next.width+'px';
        scroll.scrollLeft=next.atFit?0:TimeScale.scrollForAnchor(next,anchor);
        timeTickKey=null;
      }
      renderTimeTicks();syncTimeZoomControls();
    }
    function scheduleTimeMeasure(){
      if(timeMeasureRaf!==null||!timeline()||!expanded)return;
      timeMeasureRaf=requestAnimationFrame(()=>{
        timeMeasureRaf=null;
        if(timeZoomBlocked()){timeMeasurePending=true;return;}
        renderRuler(timeline());
      });
    }
    function setTimeZoom(direction){
      if(!timeline()||!expanded||timeZoomBlocked())return;
      // Measure before a command if resize/new scene has not yet rendered.
      renderRuler(timeline());if(!timeView)return;
      timeScaleRequested=direction===0?null:TimeScale.nextScale(timeView,direction);
      renderRuler(timeline());
    }
    zoomOut.onclick=()=>setTimeZoom(-1);zoomIn.onclick=()=>setTimeZoom(1);zoomFit.onclick=()=>setTimeZoom(0);
    scroll.addEventListener('scroll',()=>{
      if(timeTicksRaf!==null)return;
      timeTicksRaf=requestAnimationFrame(()=>{timeTicksRaf=null;renderTimeTicks();});
    },{passive:true});
    const timeResizeObserver=typeof ResizeObserver==='function'?new ResizeObserver(scheduleTimeMeasure):null;
    timeResizeObserver?.observe(scroll);
    if(!timeResizeObserver)window.addEventListener('resize',scheduleTimeMeasure);
    function render(){
      const s=h.scene(),t=s.timeline,fp=h.fingerprint();
      if(shotDraft&&(shotDraft.fingerprint!==fp||shotDraft.clip.elementId!==h.selection()||!currentClip()||clipKey(shotDraft.clip)!==clipKey(currentClip()))){shotDraft=null;cameraEdit=false;h.repaint();}
      if(shotPreview&&(!expanded||!h.autoCamera()||shotPreview.fingerprint!==fp||!currentClip()||shotPreview.clipId!==clipKey(currentClip())))clearMedia();
      if(lastFingerprint!==fp){clearMedia({dispose:true});lastFingerprint=fp;closeSplit();closeZonePlan();closeMerge();scheduleWarm();}
      panel.dataset.enabled=String(Boolean(t));$('scene-timeline-empty').hidden=!!t;$('scene-timeline-enable').hidden=!!t;$('scene-timeline-toggle').hidden=!t;
      $('scene-timeline-upgrade').hidden=t?.version!==1;
      $('scene-timeline-split').hidden=t?.version!==2;$('scene-timeline-split-zones').hidden=t?.version!==2;$('scene-timeline-merge').hidden=t?.version!==2;
      if(!t||!expanded||t.version!==2){closeSplit();closeZonePlan();closeMerge();}
      if((!t||!expanded)&&(cameraEdit||shotDraft)){cameraEdit=false;shotDraft=null;h.repaint();}
      $('scene-timeline-body').hidden=!t||!expanded;$('scene-timeline-toggle').textContent=expanded?'Collapse':'Expand';$('scene-timeline-toggle').setAttribute('aria-expanded',String(expanded));
      $('scene-timeline-summary').textContent=t?secs(t.durationFrames)+' s · '+t.clips.length+(t.clips.some(c=>!isDraw(c))?(t.version===2?' parts':' elements')+' · drawing and entrances':t.version===2?' parts · stroke direction':' elements · drawing order'):'Drawing order independent of layer order';
      if(!t){position=0;timeView=null;timeScaleRequested=null;timeViewSession=null;timeTickKey=null;timeMeasurePending=false;ruler.replaceChildren();clips.replaceChildren();renderVisibility();renderCamera();audioUI.render();subtitleUI.render(fp);lock();return;}
      seek.max=String(Math.max(0,t.durationFrames-1));updatePlayhead();renderRuler(t);
      const c=currentClip();selectedClipId=c?clipKey(c):null;setInput('scene-timeline-duration',t.durationFrames);setInput('scene-timeline-start',c?.startFrame);setInput('scene-timeline-clip-duration',c?.durationFrames);
      $('scene-timeline-start').required=Boolean(c);$('scene-timeline-clip-duration').required=Boolean(c);
      if(splitOpen&&$('scene-timeline-split-form').dataset.clipId!==selectedClipId)closeSplit();
      if(zonePlan&&zonePlan.clipId!==selectedClipId)closeZonePlan();
      if(mergeOpen&&mergeSelectedId!==selectedClipId)closeMerge();
      clips.replaceChildren();const palette=zoneColors(t);
      for(const c of t.clips){
        const e=s.elements.find(e=>e.id===c.elementId),button=el('button','scene-timeline-clip');
        button.type='button';button.dataset.elementId=c.elementId;button.dataset.clipId=clipKey(c);button.dataset.part=String(t.version===2);button.style.left=(c.startFrame/t.durationFrames*100)+'%';button.style.width=(c.durationFrames/t.durationFrames*100)+'%';
        if(palette.has(c.clipId)){const color=palette.get(c.clipId),[hue,sat,light,dark]=ZONE_COLORS[color];button.dataset.zoneColor=String(color);for(const [k,v] of [['hue',hue],['sat',sat+'%'],['light',light+'%'],['dark',dark+'%']])button.style.setProperty('--zone-'+k,v);}
        button.setAttribute('aria-pressed',String(clipKey(c)===selectedClipId));
        const name=(e?.name||c.elementId)+(t.version===2?' · '+c.label:''),mode=entranceMode(c),draw=mode==='draw',label=h.entranceLabel(mode);
        button.dataset.entrance=mode;
        button.title=(draw?name:(e?.name||c.elementId)+' · '+label)+' · '+secs(c.startFrame)+'–'+secs(c.startFrame+c.durationFrames)+' s';
        button.setAttribute('aria-label',button.title+(t.version===2?'. Drag over a neighboring part to reorder, or into free space to move in time.':'. Drag to move, or select and edit timing.'));
        button.append(el('span','',draw?(t.version===2?c.label:name):label+' · '+(e?.name||c.elementId)),el('small','',secs(c.durationFrames)+' s'+(draw&&t.version===2?' · '+c.strokeIds.length+' strokes':'')));
        button.addEventListener('pointerdown',event=>beginDrag(event,c,button));
        button.addEventListener('pointermove',moveDrag);
        button.addEventListener('pointerup',event=>finishDrag(event,true));
        button.addEventListener('pointercancel',event=>finishDrag(event,false));
        button.addEventListener('lostpointercapture',event=>finishDrag(event,false));
        button.addEventListener('click',event=>{if(event.detail===0&&!h.locked())chooseClip(c);});
        clips.append(button);
      }
      $('scene-timeline-help').textContent=(c&&!isDraw(c)?'Selected entrance: '+h.entranceLabel(entranceMode(c))+'. '+entranceSplitHint+' ':'')+'Drag into free space to move a clip in time; drag over a neighboring part of the same Illustration to reorder. Gaps are pauses; a Draw strokes clip includes the color phase if present. Interactive preview has no MP4 export limit. '+(s.audio?'MP4 export includes the Voice/Music mix.':'Silent MP4 export.')+' Maximum 20 s in this version.'+(t.durationFrames>VIDEO_CAP?' Shorten the scene to 20 s to export an MP4.':'')+(t.version===2?' For Draw strokes, color appears after the final part of each Illustration is complete.':'');
      renderVisibility();renderCamera();audioUI.render();subtitleUI.render(fp);lock();
    }
    function commitSchedule(t,id){
      if(h.locked())return;
      // Full mutation goes through the shared validator. An overlap is never
      // resolved by shifting unrelated clips or truncating the requested clip.
      h.apply({op:'setTimeline',timeline:t},id);
    }
    function beginDrag(event,c,button){
      if(h.locked()||drag||audioUI.dragging()||event.button!==0)return;
      pendingPlay=false;playToken++;cancelScrub();pausePlayback();event.preventDefault();button.focus({preventScroll:true});
      drag={reorder:timeline()?.version===2,pointer:event.pointerId,id:clipKey(c),elementId:c.elementId,initial:c.startFrame,proposed:c.startFrame,duration:c.durationFrames,x:event.clientX,scrollX:scroll.scrollLeft,trackWidth:track.getBoundingClientRect().width,button,before:h.fingerprint(),moved:false};
      if(drag.reorder){drag.run=reorderRun(timeline(),c.clipId);drag.nodes=new Map(Array.from(clips.querySelectorAll('button[data-clip-id]'),node=>[node.dataset.clipId,node]));drag.orderKey=null;drag.marker=null;drag.plan=null;}
      button.setPointerCapture(event.pointerId);h.syncDisabled();lock();
    }
    function moveDrag(event){
      if(!drag||drag.pointer!==event.pointerId)return;const d=drag,t=timeline();
      if(Math.abs(event.clientX-d.x)>3)d.moved=true;
      if(!d.moved)return;
      const shift=event.clientX-d.x+scroll.scrollLeft-d.scrollX;
      const proposed=Math.max(0,Math.min(t.durationFrames-d.duration,d.initial+Math.round(shift*t.durationFrames/d.trackWidth)));
      if(d.reorder){moveDirect(d,t,proposed,d.initial+d.duration/2+shift*t.durationFrames/d.trackWidth);return;}
      d.proposed=proposed;
      d.button.style.left=(d.proposed/t.durationFrames*100)+'%';d.button.dataset.dragging='true';
      d.button.title=secs(d.proposed)+' s';
    }
    function finishDrag(event,commit){
      if(!drag||drag.pointer!==event.pointerId)return;if(commit&&Number.isFinite(event.clientX))moveDrag(event);const d=drag;drag=null;
      const reorderPlan=d.plan;if(d.reorder)resetReorderPreview(d);
      try{if(d.button.hasPointerCapture(d.pointer))d.button.releasePointerCapture(d.pointer);}catch{}
      delete d.button.dataset.dragging;
      const t=timeline();h.syncDisabled();
      if(d.reorder&&reorderPlan?.canReorder){if(commit&&d.before===h.fingerprint())applyReorder(reorderPlan.clipIds,d.id,d.elementId);else render();return;}
      if(d.reorder&&d.blockedReason){render();if(commit)reorderStatus(d.blockedReason,true);return;}
      if(commit&&d.before===h.fingerprint()&&d.proposed!==d.initial){
        const next={...t,clips:t.clips.map(c=>clipKey(c)===d.id?{...c,startFrame:d.proposed}:c)};
        selectedClipId=d.id;commitSchedule(next,d.elementId);
      }else if(commit&&!d.moved){const c=t.clips.find(c=>clipKey(c)===d.id);if(c)chooseClip(c);}
      else render();
    }
    $('scene-timeline-earlier').onclick=()=>stepReorder(-1);$('scene-timeline-later').onclick=()=>stepReorder(1);
    $('scene-timeline-enable').onclick=()=>{expanded=true;if(h.apply({op:'enableTimeline'})&&h.scene().elements.some(e=>e.exit))h.notice('Timeline created: '+secs(timeline().durationFrames)+' s, including configured holds and exits.','success');};
    $('scene-timeline-upgrade').onclick=()=>{if(h.apply({op:'enableStrokeTimeline'}))h.notice('Stroke direction enabled. Existing timings were preserved.','success');};
    $('scene-timeline-split').onclick=()=>{if(splitOpen)closeSplit();else try{openSplit();$('scene-timeline-split-form').dataset.clipId=selectedClipId;}catch(error){h.report(error);}};
    $('scene-timeline-split-cancel').onclick=closeSplit;
    $('scene-timeline-split-zones').onclick=()=>{if(zonePlan)closeZonePlan();else try{openZonePlan();}catch(error){h.report(error);}};
    $('scene-timeline-zones-cancel').onclick=closeZonePlan;
    $('scene-timeline-zones-apply').onclick=()=>{
      if(h.locked()||drag||!zonePlan?.canSplit||zonePlanFingerprint!==h.fingerprint())return;
      const plan=zonePlan;
      if(h.apply({op:'splitTimelineZones',clipId:plan.clipId},plan.elementId)){
        closeZonePlan();h.notice('Zone split applied: '+plan.parts.length+' clips. Other timings are unchanged.','success');
      }
    };
    $('scene-timeline-zones-fit-apply').onclick=()=>{
      if(h.locked()||drag||!zoneFitPlan?.canFit||zonePlanFingerprint!==h.fingerprint())return;
      const fit=zoneFitPlan;
      if(h.apply({op:'fitAndSplitTimelineZones',clipId:fit.clipId},fit.elementId)){
        closeZonePlan();h.notice('Fit & split applied: '+fit.plan.parts.length+' clips, scene extended by '+secs(fit.additionalFrames)+' s. Existing gaps and final pause preserved.','success');
      }
    };
    $('scene-timeline-merge').onclick=()=>{if(mergeOpen)closeMerge();else try{openMerge();}catch(error){h.report(error);}};
    $('scene-timeline-merge-other').onchange=()=>renderMergePlan($('scene-timeline-merge-other').value);
    $('scene-timeline-merge-label').oninput=()=>lock();
    $('scene-timeline-merge-cancel').onclick=closeMerge;
    $('scene-timeline-merge-apply').onclick=()=>{
      if(h.locked()||drag||!mergePlan?.canMerge||!mergeLabelValid()||mergeFingerprint!==h.fingerprint())return;
      const plan=mergePlan,otherClipId=$('scene-timeline-merge-other').value,oldSelection=selectedClipId,label=$('scene-timeline-merge-label').value.trim();
      selectedClipId=plan.clipId;
      if(h.apply({op:'mergeTimelineClips',clipId:mergeSelectedId,otherClipId,label},plan.elementId)){
        closeMerge();h.notice('Clips merged: '+plan.strokeIds.length+' strokes in '+secs(plan.durationFrames)+' s. Other timings are unchanged.','success');
      }else{selectedClipId=oldSelection;h.select(plan.elementId);}
    };
    $('scene-timeline-split-method').onchange=()=>{
      const first=$('scene-timeline-split-method').value==='first',count=$('scene-timeline-split-count');
      $('scene-timeline-split-count-wrap').hidden=!first;count.disabled=!first;count.required=first;
      const option=splitOptions.get($('scene-timeline-split-method').value);$('scene-timeline-split-label').value=option?.name?.slice(0,120)||'';
      updateSplit({resetDuration:true});
    };
    $('scene-timeline-split-count').oninput=()=>updateSplit({resetDuration:true});
    $('scene-timeline-split-duration').oninput=()=>updateSplit();
    $('scene-timeline-split-form').onsubmit=event=>{
      event.preventDefault();if(h.locked()||drag||!splitOpen)return;
      const c=currentClip(),ids=selectedStrokeIds();if(!c||!isDraw(c))return;
      const newClipId='c_'+globalThis.TrazoRequestId.create(),label=$('scene-timeline-split-label').value.trim()||'First part';
      const firstDurationFrames=frames($('scene-timeline-split-duration').valueAsNumber);
      if(h.apply({op:'splitTimelineClip',clipId:c.clipId,newClipId,strokeIds:ids,label,firstDurationFrames},c.elementId)){
        closeSplit();h.notice('Clip split: '+ids.length+' strokes and '+(c.strokeIds.length-ids.length)+' remaining. You can move each part independently.','success');
      }
    };
    $('scene-timeline-toggle').onclick=()=>{expanded=!expanded;render();h.fit();};
    $('scene-timeline-form').onsubmit=event=>{
      event.preventDefault();if(h.locked()||drag)return;
      const t=timeline(),c=currentClip();if(!t)return;
      const durationFrames=readInput('scene-timeline-duration',t.durationFrames);
      const next={...t,durationFrames,clips:t.clips.map(clip=>clip===c?{...clip,startFrame:readInput('scene-timeline-start',clip.startFrame),durationFrames:readInput('scene-timeline-clip-duration',clip.durationFrames)}:clip)};
      commitSchedule(next,h.selection());
    };
    seek.addEventListener('pointerdown',()=>{rangeScrubbing=true;syncTimeZoomControls();});
    for(const event of ['pointerup','pointercancel'])window.addEventListener(event,()=>{if(rangeScrubbing){rangeScrubbing=false;syncTimeZoomControls();scheduleQualityUpgrade();}},true);
    seek.oninput=()=>requestFrame(Number(seek.value));
    seek.onchange=()=>requestFrame(Number(seek.value));
    $('scene-timeline-prev-frame').onclick=()=>requestFrame(position-1);
    $('scene-timeline-next-frame').onclick=()=>requestFrame(position+1);
    for(const target of [ruler,$('scene-timeline-playhead-handle')]){
      target.addEventListener('pointerdown',beginScrubPointer);
      target.addEventListener('pointermove',moveScrubPointer);
      target.addEventListener('pointerup',event=>finishScrubPointer(event,true));
      target.addEventListener('pointercancel',event=>finishScrubPointer(event,false));
      target.addEventListener('lostpointercapture',event=>finishScrubPointer(event,false));
    }
    function stopForDelivery(){pendingPlay=false;playToken++;cancelScrub();releaseScrubPointer();cancelPrepare();cancelWarm();pausePlayback();}
    async function nativeJson(name,body,job,{publicRead=false}={}){
      const response=await globalThis.TrazoHeadless.fetch(NATIVE_API+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:job.controller.signal});
      let data;try{data=await response.json();}catch{throw new Error('Headless returned an invalid '+name+' response.');}
      h.assertActive(job);if(!response.ok)throw new Error(typeof data.detail==='string'?data.detail:data.detail?.message||'Native '+name+' failed.');
      return {data,evidence:globalThis.TrazoHeadless.contractEvidence(response,{publicRead})};
    }
    function exportFrame(){
      const s=h.scene(),expected=h.fingerprint(),frameIndex=position;if($('scene-timeline-export-frame').disabled||!s.timeline)return;
      stopForDelivery();
      void h.perform('Exporting full-resolution PNG for frame '+(frameIndex+1)+'.',async job=>{
        const {data,evidence}=await nativeJson('frame',{scene:s,profile:'full',frameIndex},job);
        const meta={kind:'scene',mode:'frame',fingerprint:expected,width:s.canvas.width,height:s.canvas.height,frameIndex,durationFrames:s.timeline.durationFrames,fps:FPS};
        const verified=Delivery.verifyPng(data,meta,evidence);h.assertActive(job);if(h.fingerprint()!==expected)throw new Error('The Scene changed during export.');
        h.download(new Blob([verified.bytes],{type:'image/png'}),Delivery.outputName({...meta,title:s.title}));
        h.notice('Frame '+(frameIndex+1)+' PNG generated at '+secs(frameIndex)+' s. '+Delivery.provenanceLabel(evidence)+' Download requested.','success');
      });
    }
    function checkVideo(){
      const s=h.scene(),expected=h.fingerprint();if($('scene-timeline-preflight').disabled||!s.timeline)return;
      stopForDelivery();
      void h.perform('Checking native MP4 readiness.',async job=>{
        const {data,evidence}=await nativeJson('preflight',{scene:s,profile:'full',targetWidth:s.canvas.width,targetHeight:s.canvas.height},job,{publicRead:true});
        const checked=Delivery.verifyPreflight(data,{fingerprint:expected,profile:'full',width:s.canvas.width,height:s.canvas.height,frames:s.timeline.durationFrames},evidence);
        h.assertActive(job);if(h.fingerprint()!==expected)throw new Error('The Scene changed during preflight.');
        h.notice(Delivery.preflightMessage(data),checked.ready?'success':'error');
      });
    }
    async function nativeVideo(profile,job,s,expected){
      const response=await globalThis.TrazoHeadless.fetch(NATIVE_API+'video',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scene:s,profile}),signal:job.controller.signal});
      if(!response.ok){let detail;try{detail=(await response.json()).detail;}catch{}throw new Error((typeof detail==='string'?detail:detail?.message)||'MP4 generation failed ('+response.status+').');}
      if(!response.headers.get('Content-Type')?.includes('video/mp4'))throw new Error('Headless did not return an MP4 video.');
      const evidence=globalThis.TrazoHeadless.contractEvidence(response),read=name=>response.headers.get('X-Scene-'+name);
      if(!/^[a-f0-9]{64}$/.test(read('Preflight-Sha256')||''))throw new Error('The native MP4 preflight receipt is missing.');
      const width=Number(read('Width')),height=Number(read('Height'));
      if(read('Fingerprint')!==expected||Number(read('Frames'))!==s.timeline.durationFrames||Number(read('Fps'))!==FPS||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||(profile==='full'&&(width!==s.canvas.width||height!==s.canvas.height)))throw new Error('The MP4 metadata does not match this scene.');
      const audioSamples=read('Audio-Samples'),audioRate=read('Audio-Sample-Rate'),A=globalThis.SceneAudio;
      if(s.audio?(audioSamples!==String(A.mixPlan(s.audio,s.timeline.durationFrames).sceneSamples)||audioRate!==String(A.SAMPLE_RATE)):(audioSamples!==null||audioRate!==null))throw new Error('The MP4 audio metadata does not match this scene.');
      const bytes=new Uint8Array(await response.arrayBuffer());h.assertActive(job);
      if(bytes.length<12||String.fromCharCode(...bytes.slice(4,8))!=='ftyp'||h.canonical.sha256(bytes)!==read('Sha256'))throw new Error('The MP4 does not match its SHA-256.');
      return {blob:new Blob([bytes],{type:'video/mp4'}),evidence};
    }
    function generateVideo(){
      const s=h.scene(),expected=h.fingerprint();if(!s.timeline||$('scene-timeline-export').disabled)return;
      stopForDelivery();
      void h.perform('Exporting native MP4 at full resolution.',async job=>{
        const {blob,evidence}=await nativeVideo('full',job,s,expected);h.assertActive(job);if(h.fingerprint()!==expected)throw new Error('The Scene changed during export.');
        h.download(blob,Delivery.outputName({title:s.title,kind:'scene',mode:'video',width:s.canvas.width,height:s.canvas.height,fps:FPS}));h.notice('Scene MP4 generated by Headless. '+Delivery.provenanceLabel(evidence)+' Download requested.','success');
      });
    }
    async function generateGif(){
      const s=h.scene(),expected=h.fingerprint();if(!s.timeline||$('scene-timeline-gif-preview').disabled)return;
      stopForDelivery();
      try{
        const range=await globalThis.ProjectGifUI.chooseRange({canvas:s.canvas,frames:s.timeline.durationFrames,position});
        if(!range)return;if(h.fingerprint()!==expected||h.locked())throw new Error('The Scene changed. Open GIF preview again.');
        void h.perform('Checking native GIF preview.',async job=>{
          const assertCurrent=()=>{h.assertActive(job);if(h.fingerprint()!==expected)throw new Error('The Scene changed during GIF export.');};
          const result=await globalThis.ProjectGifUI.exportNative({kind:'scene',snapshot:s,fingerprint:expected,frames:s.timeline.durationFrames,range,signal:job.controller.signal,assertCurrent,phase:message=>h.notice(message,'info',{dismiss:false,cancel:true})});
          assertCurrent();h.download(result.blob,result.name);h.notice('GIF preview generated: '+(range.durationMs/1000).toFixed(1)+' s. '+Delivery.provenanceLabel(result.receipt.contract)+' Download requested.','success');
        },{loading:true});
      }catch(error){h.report(error);}
    }
    $('scene-timeline-gif-preview').onclick=()=>void generateGif();
    $('scene-timeline-frame').onclick=()=>void requestFrame();$('scene-timeline-play').onclick=()=>void playPause();$('scene-timeline-export').onclick=generateVideo;$('scene-timeline-export-frame').onclick=exportFrame;$('scene-timeline-preflight').onclick=checkVideo;$('scene-timeline-edit').onclick=()=>clearMedia();
    track.addEventListener('keydown',event=>{
      if(event.target!==track&&event.target!==ruler&&event.target!==$('scene-timeline-playhead-handle'))return;
      if(event.code==='Space'){event.preventDefault();event.stopPropagation();void playPause();}
      else if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();event.stopPropagation();requestFrame(position+(event.key==='ArrowLeft'?-1:1));}
    });
    document.addEventListener('keydown',event=>{
      if(event.key!=='Escape')return;
      if(subtitleUI.cancel()){event.preventDefault();event.stopPropagation();}
      else if(audioUI.cancel()){event.preventDefault();event.stopPropagation();}
      else if(cameraDrag){event.preventDefault();event.stopPropagation();finishCameraDrag({pointerId:cameraDrag.pointer},false);}
      else if(cameraKeyDrag){event.preventDefault();event.stopPropagation();finishCameraKeyDrag({pointerId:cameraKeyDrag.pointer},false);}
      else if(cameraEdit){event.preventDefault();event.stopPropagation();leaveCameraEdit();}
      else if(drag){event.preventDefault();event.stopPropagation();finishDrag({pointerId:drag.pointer},false);}
      else if(mergeOpen&&!h.locked()){event.preventDefault();event.stopPropagation();closeMerge();}
      else if(zonePlan&&!h.locked()){event.preventDefault();event.stopPropagation();closeZonePlan();}
      else if((shotPreview||!media.hidden||pendingPlay||scrubWaiting)&&!h.locked()){event.preventDefault();event.stopPropagation();clearMedia();}
    },true);
    if(typeof ResizeObserver==='function')new ResizeObserver(scheduleQualityUpgrade).observe($('scene-paper'));
    window.addEventListener('resize',scheduleQualityUpgrade);
    window.addEventListener('pagehide',()=>{clearMedia({dispose:true});audioUI.dispose();if(captureRaf!==null)cancelAnimationFrame(captureRaf);if(captureFeedbackTimer!==null)clearTimeout(captureFeedbackTimer);if(timeMeasureRaf!==null)cancelAnimationFrame(timeMeasureRaf);if(timeTicksRaf!==null)cancelAnimationFrame(timeTicksRaf);timeResizeObserver?.disconnect();});
    return Object.freeze({render,lock,dragging:()=>Boolean(drag||cameraDrag||cameraKeyDrag||audioUI.dragging()),cameraEditing:()=>cameraEdit,shotPreviewing:()=>Boolean(shotPreview),previewing:()=>Boolean(!media.hidden||shotPreview||pendingPlay||scrubWaiting||scrubTarget!==null||scrubRaf!==null),workspaceChanged,clearMedia});
  }
  globalThis.SceneTimelineUI=Object.freeze({create});
})();
