/* Scene audio presentation and local Web Audio transport. Timing and sample
   ranges come exclusively from SceneAudio; native export stays Headless. */
(function(){
  'use strict';
  function create(h,{track,scroll,pause,seekAt,changed,blocked}){
    const A=globalThis.SceneAudio,$=id=>document.getElementById(id),FPS=A.FPS,SR=A.SAMPLE_RATE,SPF=A.SAMPLES_PER_FRAME;
    const form=$('scene-audio-form'),status=$('scene-audio-status'),roles=['voice','music'];
    const roleName=role=>role==='voice'?'Voice':'Music',prefix=role=>role==='voice'?'scene-audio':'scene-music',roleEl=(role,id)=>$(prefix(role)+'-'+id);
    let selected='voice',fileRole='voice',pending=null,open=false,drag=null,fp=null,context=null,clock=null;
    const waveKeys=new Map(),buffers=new Map(),nodes=[];
    const secs=n=>String(Number((n/FPS).toFixed(4))),frames=n=>Math.round(n*FPS);
    const srcFrames=s=>Math.ceil(s.sampleCount/SPF),audio=()=>h.scene().audio,tracks=()=>A.tracks(audio()),current=(role=selected)=>tracks()[role]||null,timeline=()=>h.scene().timeline,legacy=()=>audio()?.version===1;
    function updateOp(role,changes){return legacy()?{op:'updateAudio',changes}:{op:'updateAudioTrack',role,changes};}
    function setOp(role,track){return legacy()?{op:'setAudio',audio:track?{version:1,...track}:null}:{op:'setAudioTrack',role,track};}
    const field=(id,n)=>{const a=$(id);a.value=String(n);a.dataset.original=a.value;};
    function readFrame(id,original){const a=$(id);return a.value===a.dataset.original?original:frames(a.valueAsNumber);}
    function readGain(original){const a=$('scene-audio-gain');return a.value===a.dataset.original?original:Math.round(a.valueAsNumber*10);}
    function sourceInfo(a){return roleName(selected)+' · '+a.source.name+' · '+Number((a.source.sampleCount/SR).toFixed(3))+' s source · 48 kHz stereo · embedded in .scene';}
    function fill(a){
      field('scene-audio-start',secs(a.startFrame));field('scene-audio-trim',secs(a.trimStartFrame));field('scene-audio-duration',secs(a.durationFrames));field('scene-audio-gain',a.gainPermille/10);$('scene-audio-muted').checked=a.muted;
      $('scene-audio-source-info').textContent=sourceInfo(a);updatePlan();
    }
    function proposed(){const a=pending||current();if(!a)return null;return {...a,startFrame:readFrame('scene-audio-start',a.startFrame),trimStartFrame:readFrame('scene-audio-trim',a.trimStartFrame),durationFrames:readFrame('scene-audio-duration',a.durationFrames),gainPermille:readGain(a.gainPermille),muted:$('scene-audio-muted').checked};}
    let sizeProjection=null;
    function projectedBudget(clip,prospective){const document=h.scene(),key=[selected,clip.startFrame,clip.trimStartFrame,clip.durationFrames,clip.gainPermille,clip.muted].join(':');
      if(!sizeProjection||sizeProjection.document!==document||sizeProjection.source!==clip.source||sizeProjection.key!==key){const audio=legacy()?{version:1,...clip}:prospective;sizeProjection={document,source:clip.source,key,budget:globalThis.SceneDocument.sizeBudget({...document,audio})};}
      return sizeProjection.budget;
    }
    function updatePlan(){
      const a=proposed(),out=$('scene-audio-plan');delete out.dataset.projectedBytes;delete out.dataset.projectedFits;if(!a||!timeline())return false;
      try{A.validateClip(a,timeline().durationFrames,{deep:false});out.dataset.invalid='false';
        const end=a.startFrame+a.durationFrames,sourceEnd=a.trimStartFrame+a.durationFrames,unused=srcFrames(a.source)-sourceEnd;
        out.textContent=(pending?'Import will use ':'Audio uses ')+secs(a.durationFrames)+' s at '+secs(a.startFrame)+'–'+secs(end)+' s. '+(a.trimStartFrame?secs(a.trimStartFrame)+' s trimmed from the start. ':'')+(unused>0?secs(unused)+' s of source remains unused. ':'')+'Drawing clips, camera and scene duration stay unchanged.';
        const prospective={version:2,tracks:{...tracks(),[selected]:a}},mix=A.mixPlan(prospective,timeline().durationFrames);if(mix.denominator>1000)out.textContent+=' Headroom: '+roles.filter(r=>mix.tracks[r]).map(r=>roleName(r)+' '+Number((mix.tracks[r].effectiveGain*100).toFixed(1))+'%').join(' / ')+' effective gain across the scene.';
        const budget=projectedBudget(a,prospective);out.dataset.projectedBytes=String(budget.usedBytes);out.dataset.projectedFits=String(budget.fits);
        if(pending||globalThis.ProjectSizeUI.state(budget)!=='ok')out.textContent+=' Project after '+(pending?'import':'edit')+': '+globalThis.ProjectSizeUI.summary(budget)+'. The complete audio source stays embedded; trimming changes playback only.';
        if(!budget.fits){out.dataset.invalid='true';$('scene-audio-apply').disabled=true;return false;}
        $('scene-audio-apply').disabled=blocked()||Boolean(drag);return true;
      }catch(error){out.dataset.invalid='true';out.textContent=error.message+' Adjust start, trim or duration to fit the source and scene.';$('scene-audio-apply').disabled=true;return false;}
    }
    function show(a,role=selected){selected=role;open=true;form.hidden=false;for(const r of roles)roleEl(r,'clip').setAttribute('aria-pressed',String(r===selected));$('scene-audio-edit').setAttribute('aria-expanded','true');fill(a);h.fit();renderRole();lock();}
    function close(){const was=open;pending=null;sizeProjection=null;open=false;form.hidden=true;for(const r of roles)roleEl(r,'clip').setAttribute('aria-pressed','false');$('scene-audio-edit').setAttribute('aria-expanded','false');if(was)h.fit();}
    function waveform(a,role){
      const range=A.sampleRange(a,timeline().durationFrames),start=range.sourceStartSample,end=start+range.availableSamples,wave=roleEl(role,'waveform');
      const key=a.source.digest+':'+start+':'+end+':'+range.durationSamples;
      if(key===waveKeys.get(role))return;waveKeys.set(role,key);const ctx=wave.getContext('2d');ctx.clearRect(0,0,wave.width,wave.height);
      if(end<=start)return;
      const result=A.waveform(a.source,{bins:512,startSample:start,endSample:end}),bins=result.bins;
      ctx.fillStyle=role==='voice'?'#388d76':'#8065b2';const full=range.durationSamples;
      for(const b of bins){const x=(b.startSample-start)/full*wave.width,w=Math.max(1,(b.endSample-b.startSample)/full*wave.width);const lo=Math.min(b.minL,b.minR)/32768,hi=Math.max(b.maxL,b.maxR)/32768;ctx.fillRect(x,(1-hi)*wave.height/2,w,Math.max(1,(hi-lo)*wave.height/2));}
    }
    function renderMix(){
      const label=$('scene-audio-headroom');label.textContent='';label.dataset.normalized='false';if(!audio()||!timeline())return;
      const mix=A.mixPlan(audio(),timeline().durationFrames),parts=roles.filter(r=>mix.tracks[r]).map(r=>roleName(r)+' '+Number((mix.tracks[r].effectiveGain*100).toFixed(1))+'%');
      label.dataset.normalized=String(mix.denominator>1000);label.textContent=(mix.denominator>1000?'Headroom applied (fixed for scene): ':'Effective gain: ')+parts.join(' · ');
      label.title=mix.denominator>1000?'Overlapping tracks share a fixed gain ceiling to avoid clipping. Requested volumes are preserved.':'No headroom reduction needed.';
    }
    function renderRole(){const a=current();for(const r of roles)$('scene-audio-role-'+r).setAttribute('aria-pressed',String(r===selected));$('scene-audio-edit').hidden=!a;$('scene-audio-edit').textContent=roleName(selected)+' settings';$('scene-audio-import').textContent=(a?'Replace ':'Import ')+selected;status.textContent=pending?'Review '+selected+' import.':a?(a.source.name+' · '+secs(a.durationFrames)+' s'+(a.muted?' · muted':'')):'No '+selected+' track.';}
    function render(){
      const nextFp=h.fingerprint(),t=timeline(),all=tracks();
      if(fp!==nextFp){fp=nextFp;close();const keep=new Set(Object.values(all).map(a=>a.source.digest));for(const key of buffers.keys())if(!keep.has(key))buffers.delete(key);if(legacy())selected='voice';}
      $('scene-audio-legacy').hidden=!legacy();
      for(const role of roles){const a=all[role],clip=roleEl(role,'clip');roleEl(role,'empty').hidden=!!a;clip.hidden=!a;roleEl(role,'label-status').textContent=a?(a.muted?'Muted':'1 track'):'No track';
        if(a&&t){clip.style.left=(a.startFrame/t.durationFrames*100)+'%';clip.style.width=(a.durationFrames/t.durationFrames*100)+'%';clip.dataset.muted=String(a.muted);roleEl(role,'clip-name').textContent=a.source.name;clip.title=roleName(role)+': '+a.source.name+' · '+secs(a.startFrame)+'-'+secs(a.startFrame+a.durationFrames)+' s. Drag to move.';clip.setAttribute('aria-label',clip.title);try{waveform(a,role);}catch(error){waveKeys.delete(role);h.report(error);}}
        if(!a)waveKeys.delete(role);
      }
      renderRole();renderMix();lock();
    }
    function lock(){const locked=blocked()||Boolean(drag)||!timeline();for(const id of ['scene-audio-import','scene-audio-edit','scene-audio-role-voice','scene-audio-role-music','scene-audio-legacy-voice','scene-audio-legacy-music'])$(id).disabled=locked;for(const r of roles){roleEl(r,'empty').disabled=locked;roleEl(r,'clip').disabled=blocked()&&!drag;}for(const e of form.querySelectorAll('input,button'))e.disabled=locked; $('scene-audio-remove').hidden=!!pending;$('scene-audio-remove').textContent='Remove '+selected;$('scene-audio-apply').textContent=pending?'Apply import':'Apply '+selected+' settings';if(open&&!locked)updatePlan();}
    function choose(role){if(blocked()||drag)return;close();selected=role;fileRole=role;renderRole();lock();}
    function migrationNeeded(role){if(legacy()&&role==='music'){h.notice('Assign the legacy audio to Voice or Music before importing a second track.','info');return true;}return false;}
    async function importFile(file,role){
      if(!timeline()||blocked()||drag||migrationNeeded(role))return;
      close();selected=role;let source=null;const expected=h.fingerprint();
      await h.perform('Decoding audio with Headless.',async job=>{
        if(!file.size||file.size>32*1024*1024)throw new Error('Audio input must be nonempty and no larger than 32 MiB.');
        const name=Array.from(file.name.trim()).slice(0,120).join('').replace(/[/\\\x00]/g,'-').slice(0,120).trim();
        if(!name)throw new Error('Invalid audio filename.');
        const response=await globalThis.TrazoHeadless.fetch('/api/headless/scenes/audio/import',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Audio-Name':encodeURIComponent(name)},body:file,signal:job.controller.signal});
        let json;try{json=await response.json();}catch{throw new Error('Invalid audio import response ('+response.status+').');}
        h.assertActive(job);if(!response.ok){const detail=json.detail;throw new Error(typeof detail==='string'?detail:detail?.message||'Audio import failed.');}
        A.validateSource(json.source);if(json.source.name!==name)throw new Error('Headless returned a different audio name.');source=json.source;h.notice('Audio ready. Review the proposed import before applying.','info');
      });
      if(!source||!timeline()||expected!==h.fingerprint())return;
      pending={source,startFrame:0,trimStartFrame:0,durationFrames:Math.min(srcFrames(source),timeline().durationFrames),gainPermille:1000,muted:false};
      show(pending,role);
    }
    const pick=role=>{if(!blocked()&&timeline()&&!drag&&!migrationNeeded(role)){choose(role);fileRole=role;$('scene-audio-file').click();}};
    $('scene-audio-import').onclick=()=>pick(selected);for(const r of roles){roleEl(r,'empty').onclick=()=>pick(r);$('scene-audio-role-'+r).onclick=()=>choose(r);$('scene-audio-legacy-'+r).onclick=()=>{if(!legacy())return;if(h.apply({op:'migrateAudioToTrack',role:r})){selected=r;render();h.notice('Legacy audio assigned to '+roleName(r)+'.','success');}};}
    $('scene-audio-file').onchange=event=>{const file=event.target.files[0];event.target.value='';if(file)void importFile(file,fileRole);};
    $('scene-audio-edit').onclick=()=>{if(open)close();else if(current())show(current());};
    $('scene-audio-cancel').onclick=()=>{close();renderRole();};
    $('scene-audio-remove').onclick=()=>{if(current()&&h.apply(setOp(selected,null))){close();h.notice(roleName(selected)+' removed.','success');}};
    form.oninput=updatePlan;
    form.onsubmit=event=>{event.preventDefault();if(blocked()||drag||!open||!updatePlan())return;const a=proposed(),role=selected;const importing=!!pending,op=importing?setOp(role,a):updateOp(role,{startFrame:a.startFrame,trimStartFrame:a.trimStartFrame,durationFrames:a.durationFrames,gainPermille:a.gainPermille,muted:a.muted});if(h.apply(op)){close();h.notice(importing?roleName(role)+' imported.':roleName(role)+' settings saved.','success');}};
    for(const role of roles){const clip=roleEl(role,'clip');
      clip.addEventListener('pointerdown',event=>{if(event.button!==0||blocked()||drag||!current(role))return;event.preventDefault();event.stopPropagation();pause();const a=current(role);drag={id:event.pointerId,role,clip,x:event.clientX,scrollX:scroll.scrollLeft,width:track.getBoundingClientRect().width,initial:a.startFrame,next:a.startFrame,duration:a.durationFrames,fp:h.fingerprint(),moved:false};clip.setPointerCapture(event.pointerId);changed();});
      clip.addEventListener('pointermove',event=>{const d=drag,t=timeline();if(!d||event.pointerId!==d.id)return;const shift=event.clientX-d.x+scroll.scrollLeft-d.scrollX;if(Math.abs(shift)>3)d.moved=true;if(!d.moved)return;d.next=Math.max(0,Math.min(t.durationFrames-d.duration,d.initial+Math.round(shift*t.durationFrames/d.width)));clip.style.left=d.next/t.durationFrames*100+'%';clip.dataset.dragging='true';});
      clip.addEventListener('pointerup',e=>finish(e,true));clip.addEventListener('pointercancel',e=>finish(e,false));clip.addEventListener('lostpointercapture',e=>finish(e,false));clip.addEventListener('click',e=>{if(e.detail===0&&current(role)&&!blocked()){choose(role);show(current(role),role);}});
      roleEl(role,'track').addEventListener('pointerdown',e=>{if(e.target.closest('button')||e.button!==0||blocked()||drag)return;seekAt(e);});
    }
    function finish(event,commit){const d=drag;if(!d||event.pointerId!==d.id)return;drag=null;const clip=d.clip;try{if(clip.hasPointerCapture(d.id))clip.releasePointerCapture(d.id);}catch{}delete clip.dataset.dragging;changed();if(commit&&d.fp===h.fingerprint()&&d.next!==d.initial){selected=d.role;h.apply(updateOp(d.role,{startFrame:d.next}));}else{render();if(commit&&!d.moved&&current(d.role)){choose(d.role);show(current(d.role),d.role);}}}
    function cancel(){if(drag){finish({pointerId:drag.id},false);return true;}if(open){close();renderRole();return true;}return false;}
    function stop(){clock=null;for(const item of nodes.splice(0)){try{item.node.stop();}catch{}item.node.disconnect();item.gain.disconnect();}}
    function unlock(){if(!audio())return Promise.resolve();try{if(!context){const AudioContext=window.AudioContext||window.webkitAudioContext;if(!AudioContext)throw new Error('Web Audio is not available in this browser.');context=new AudioContext({sampleRate:SR});}return context.resume();}catch(error){return Promise.reject(error);}}
    function prepareBuffer(source){
      if(buffers.has(source.digest))return buffers.get(source.digest);
      const bytes=A.decode(source),samples=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),next=context.createBuffer(2,source.sampleCount,SR),left=next.getChannelData(0),right=next.getChannelData(1);
      for(let i=0;i<source.sampleCount;i++){left[i]=samples.getInt16(i*4,true)/32768;right[i]=samples.getInt16(i*4+2,true)/32768;}
      buffers.set(source.digest,next);return next;
    }
    function start(frame){
      stop();const a=audio(),t=timeline();if(!a)return false;
      if(!context||context.state!=='running')throw new Error('Audio preview could not start. Press Play again.');
      const mix=A.mixPlan(a,t.durationFrames),all=tracks(),sceneSample=frame*SPF;
      for(const role of roles){const range=mix.tracks[role];if(!range)continue;
        const relative=Math.max(0,sceneSample-range.sceneStartSample),delay=Math.max(0,range.sceneStartSample-sceneSample),available=Math.min(range.availableSamples-relative,range.durationSamples-relative);
        if(available>0&&range.effectiveGain>0){const data=prepareBuffer(all[role].source),node=context.createBufferSource(),gain=context.createGain();node.buffer=data;gain.gain.value=range.effectiveGain;node.connect(gain);gain.connect(context.destination);nodes.push({node,gain,delay,offset:range.sourceStartSample+relative,available});}
      }
      const when=context.currentTime+.035;clock={when,frame};for(const item of nodes)item.node.start(when+item.delay/SR,item.offset/SR,item.available/SR);return true;
    }
    function elapsedMs(){return clock?Math.max(0,(context.currentTime-clock.when)*1000):null;}
    function dispose(){stop();buffers.clear();}
    return Object.freeze({render,lock,dragging:()=>Boolean(drag),cancel,unlock,start,stop,elapsedMs,dispose});
  }
  globalThis.SceneAudioUI=Object.freeze({create});
})();
