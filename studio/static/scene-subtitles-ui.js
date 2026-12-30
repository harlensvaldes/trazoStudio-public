/* Subtitle editing and import presentation. The shared SceneSubtitles module
   owns parsing, validation and frame timing; SceneDocument owns all changes.
   Subtitle pixels are composed by the native shared renderer, never this UI. */
(function(){
  'use strict';
  function create(h,{position,seekFrame,blocked}){
    const S=globalThis.SceneSubtitles,FPS=globalThis.SceneTimeline.FPS,$=id=>document.getElementById('scene-subtitles-'+id);
    const lane=$('track'),grid=lane.closest('.scene-timeline-grid'),panel=$('controls'),form=$('cue-form'),importPanel=$('import-preview');
    let fp=null,expanded=false,selectedId=null,cueOpen=false,draftId=null,cueValid=false,proposed=null,pending=null,importTrack=null,importError='',reading=false,readToken=0;
    const timeline=()=>h.scene().timeline,track=()=>h.scene().subtitles||null,cues=()=>track()?.cues||[],selected=()=>cues().find(c=>c.id===selectedId)||null;
    const secs=n=>String(Number((n/FPS).toFixed(4))),frames=n=>Math.round(n*FPS),message=e=>e?.message||String(e);
    const el=(tag,cls,text)=>{const a=document.createElement(tag);if(cls)a.className=cls;if(text!==undefined)a.textContent=text;return a;};
    const setStatus=(node,text,invalid=false)=>{node.textContent=text;node.dataset.invalid=String(invalid);};
    function closeImport(){readToken++;reading=false;pending=null;importTrack=null;importError='';}
    function closeCue(){selectedId=null;cueOpen=false;draftId=null;cueValid=false;proposed=null;}
    function fill(c){$('start').value=secs(c.startFrame);$('end').value=secs(c.endFrame);$('text').value=c.text;updateCue();}
    function updateCue(){
      cueValid=false;proposed=null;
      if(!cueOpen||!timeline()){lock();return;}
      try{
        const cue={id:draftId||selectedId,startFrame:frames($('start').valueAsNumber),endFrame:frames($('end').valueAsNumber),text:$('text').value};
        const next={version:1,cues:[...cues().filter(c=>c.id!==cue.id),cue].sort((a,b)=>a.startFrame-b.startFrame||a.id.localeCompare(b.id))};
        S.validate(next,timeline().durationFrames);const old=selected();
        cueValid=!old||old.startFrame!==cue.startFrame||old.endFrame!==cue.endFrame||old.text!==cue.text;
        proposed=next;
        setStatus($('cue-status'),secs(cue.startFrame)+'-'+secs(cue.endFrame)+' s · '+Array.from(cue.text).length+' characters. '+(cueValid?'Apply to confirm the timing and text.':'Cue unchanged.'));
      }catch(error){setStatus($('cue-status'),message(error),true);}
      lock();
    }
    function importOptions(){
      const opts={durationFrames:timeline().durationFrames};
      if(pending.sourceFormat==='txt'){opts.startFrame=frames($('import-start').valueAsNumber);opts.endFrame=frames($('import-end').valueAsNumber);}
      return opts;
    }
    function previewImport(){
      importTrack=null;$('import-list').replaceChildren();if(!pending||!timeline()){lock();return;}
      $('import-name').textContent=pending.name+' · '+pending.sourceFormat.toUpperCase();$('import-range').hidden=pending.sourceFormat!=='txt';
      try{
        const opts=importOptions();importTrack=S.parse(pending.sourceFormat,pending.text,opts);
        const next=importTrack.cues;
        for(const c of next)$('import-list').append(el('li','',secs(c.startFrame)+'-'+secs(c.endFrame)+' s  '+c.text));
        setStatus($('import-status'),next.length+' cue'+(next.length===1?'':'s')+' · '+secs(next[0].startFrame)+'-'+secs(next.at(-1).endFrame)+' s. '+(pending.sourceFormat==='txt'?'Estimated line timing, not speech recognition. ':'')+(track()?'Apply replaces the existing '+cues().length+' cues; Undo restores them.':'Apply imports the proposed cues.'));
      }catch(error){setStatus($('import-status'),message(error)+' No cues have changed.',true);}
      lock();h.fit();
    }
    function render(nextFp=h.fingerprint()){
      const t=timeline(),data=track();
      if(fp!==nextFp){
        fp=nextFp;closeImport();draftId=null;proposed=null;cueValid=false;
        if(cueOpen&&selected())fill(selected());else closeCue();
      }
      if(!t){expanded=false;closeCue();closeImport();}
      const show=!!t&&(expanded||!!data);
      if(grid.dataset.subtitles!==String(show)){grid.dataset.subtitles=String(show);h.fit();}
      lane.hidden=$('label').hidden=!show;panel.hidden=!t||!expanded;form.hidden=!expanded||!cueOpen;importPanel.hidden=!expanded||!pending;
      $('toggle').setAttribute('aria-expanded',String(expanded));$('toggle').textContent='Subtitles'+(data?' ('+data.cues.length+')':'');
      $('count').textContent=data?data.cues.length+' cue'+(data.cues.length===1?'':'s'):'No cues';lane.replaceChildren();
      if(show&&data){
        for(const c of data.cues){
          const button=el('button','scene-subtitles-cue',c.text.replace(/\n/g,' '));button.type='button';button.dataset.cueId=c.id;button.dataset.startFrame=String(c.startFrame);button.dataset.endFrame=String(c.endFrame);
          button.style.left=c.startFrame/t.durationFrames*100+'%';button.style.width=(c.endFrame-c.startFrame)/t.durationFrames*100+'%';button.setAttribute('aria-pressed',String(selectedId===c.id));
          button.title=secs(c.startFrame)+'-'+secs(c.endFrame)+' s · '+c.text;button.setAttribute('aria-label',button.title);
          button.onclick=event=>{event.stopPropagation();if(blocked())return;closeImport();expanded=true;selectedId=c.id;draftId=null;cueOpen=true;fill(c);render();seekFrame(c.startFrame);};lane.append(button);
        }
      }else if(show){const button=el('button','scene-subtitles-empty','+ Import subtitles');button.type='button';button.onclick=pick;lane.append(button);}
      setStatus($('status'),reading?'Reading subtitle file.':importError||(pending?'Review the proposed import before applying.':data?data.cues.length+' editable cue'+(data.cues.length===1?'':'s')+' · Select a cue to edit or preview.':'No captions. Import or add a cue.'),!!importError);
      if(pending)previewImport();lock();h.fit();
    }
    function lock(){
      const locked=blocked()||!timeline();
      for(const id of ['toggle','import','add'])$(id).disabled=locked||reading;
      $('export').disabled=locked||!track()||reading;$('clear').disabled=locked||!track()||reading;
      for(const b of lane.querySelectorAll('button'))b.disabled=locked||reading;
      for(const control of form.querySelectorAll('input,textarea,button'))control.disabled=locked||reading;
      for(const control of importPanel.querySelectorAll('input,button'))control.disabled=locked||reading;
      $('apply').disabled=locked||reading||!cueValid;$('delete').hidden=!selected();$('import-apply').disabled=locked||reading||!importTrack;
    }
    function pick(){if(!blocked()&&timeline()&&!reading)$('file').click();}
    $('toggle').onclick=()=>{if(blocked())return;expanded=!expanded;if(!expanded){closeImport();closeCue();}render();};
    $('import').onclick=pick;
    $('file').onchange=event=>{const file=event.target.files[0];event.target.value='';if(file)void readFile(file);};
    async function readFile(file){
      if(blocked()||!timeline())return;
      closeCue();closeImport();expanded=true;reading=true;const token=++readToken,expected=h.fingerprint();render(expected);
      try{
        const sourceFormat=file.name.toLowerCase().endsWith('.srt')?'srt':file.name.toLowerCase().endsWith('.txt')?'txt':null;
        if(!sourceFormat)throw new Error('Choose a UTF-8 .srt or .txt file.');
        if(!file.size||file.size>S.MAX_INPUT_BYTES)throw new Error('Subtitle file must be nonempty and no larger than 128 KiB.');
        const bytes=await file.arrayBuffer();if(token!==readToken||expected!==h.fingerprint())return;
        const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
        pending={sourceFormat,text,name:file.name};
        if(sourceFormat==='txt'){
          const voice=globalThis.SceneAudio.tracks(h.scene().audio).voice,t=timeline(),start=voice?.startFrame??0,end=voice?voice.startFrame+voice.durationFrames:t.durationFrames;
          $('import-start').value=secs(start);$('import-end').value=secs(end);
          $('import-estimate').textContent=(voice?'Voice clip range suggested. ':'Whole scene range suggested. ')+'Choose the explicit range; line timing is estimated, not speech recognition.';
        }
      }catch(error){if(token===readToken&&expected===h.fingerprint()){pending=null;importError=message(error)+'. No cues have changed.';}}
      finally{if(token===readToken){reading=false;render();}}
    }
    $('import-start').oninput=$('import-end').oninput=previewImport;
    $('import-cancel').onclick=()=>{closeImport();render();};
    $('import-apply').onclick=()=>{
      if(blocked()||reading||!pending||!importTrack||fp!==h.fingerprint())return;
      const opts=importOptions(),model=importTrack,sourceFormat=pending.sourceFormat,text=pending.text;
      const op={op:'importSubtitles',sourceFormat,text};if(sourceFormat==='txt'){op.startFrame=opts.startFrame;op.endFrame=opts.endFrame;}
      if(JSON.stringify(track())===JSON.stringify(model)){closeImport();render();h.notice('Subtitles already match the imported cues.','info');return;}
      cueOpen=false;selectedId=null;if(h.apply(op)){closeImport();render();h.notice('Imported '+model.cues.length+' subtitle cues. Other timing is unchanged.','success');}
    };
    $('add').onclick=()=>{
      if(blocked()||!timeline())return;closeImport();selectedId=null;expanded=true;cueOpen=true;draftId='sub_'+globalThis.TrazoRequestId.create();
      const start=Math.min(timeline().durationFrames-1,Math.max(0,position())),end=Math.min(timeline().durationFrames,start+60);
      fill({startFrame:start,endFrame:end,text:''});render();$('text').focus();
    };
    form.oninput=updateCue;
    form.onsubmit=event=>{
      event.preventDefault();if(blocked()||!cueValid||!proposed||fp!==h.fingerprint())return;
      const previous=selectedId;if(draftId)selectedId=draftId;
      if(h.apply({op:'setSubtitles',subtitles:proposed})){h.notice('Subtitle cue applied.','success');}else selectedId=previous;
    };
    $('cancel').onclick=()=>{closeCue();render();};
    $('delete').onclick=()=>{
      const c=selected();if(blocked()||!c)return;const next=cues().filter(x=>x.id!==c.id);
      if(h.apply({op:'setSubtitles',subtitles:next.length?{version:1,cues:next}:null})){closeCue();render();h.notice('Subtitle cue removed.','success');}
    };
    $('clear').onclick=()=>{if(!blocked()&&track()&&h.apply({op:'setSubtitles',subtitles:null})){closeCue();closeImport();render();h.notice('All subtitle cues removed. Undo restores them.','success');}};
    $('export').onclick=()=>{if(blocked()||!track())return;try{h.download(new Blob([S.toSrt(track())],{type:'text/plain;charset=utf-8'}),h.safeName(h.scene().title)+'.srt');h.notice('Frame-aligned SRT download requested.','success');}catch(error){h.report(error);}};
    function cancel(){if(pending||reading){closeImport();render();return true;}if(cueOpen){closeCue();render();return true;}return false;}
    return Object.freeze({render,lock,cancel});
  }
  globalThis.SceneSubtitlesUI=Object.freeze({create});
})();
