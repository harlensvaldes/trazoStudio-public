/* One lightweight native Quick Preview interaction, shared by Scene and Story. */
(function(root){
  'use strict';
  const D=root.ProjectDelivery;
  const seconds=frames=>(frames/30).toFixed(3).replace(/0+$/,'').replace(/\.$/,'');
  function chooseRange({canvas,frames,position}){
    const dims=D.gifDimensions(canvas),initial=D.defaultGifRange(frames,position);
    const dialog=document.createElement('dialog');dialog.id='gif-preview-dialog';dialog.className='project-gif-dialog';dialog.setAttribute('aria-labelledby','gif-preview-heading');
    dialog.innerHTML=`<form novalidate>
      <h2 id="gif-preview-heading">Quick preview GIF</h2>
      <p class="project-gif-description">Share a short, looping preview of your animation. The editable project stays unchanged.</p>
      <div class="project-gif-spec" id="gif-preview-spec"></div>
      <div class="project-gif-fields"><label for="gif-preview-start">Start at <span>seconds</span></label><div class="project-gif-start"><input id="gif-preview-start" type="number" min="0" step="any" required aria-describedby="gif-preview-range gif-preview-error"><button class="scene-btn" id="gif-preview-from-playhead" type="button">Use playhead</button></div>
      <label for="gif-preview-duration">Duration <span>seconds</span></label><input id="gif-preview-duration" type="number" min="0.2" max="15" step="0.1" required aria-describedby="gif-preview-range gif-preview-error"></div>
      <button class="scene-btn project-gif-from-start" id="gif-preview-from-start" type="button">From beginning</button>
      <output id="gif-preview-range" class="project-gif-range" aria-live="polite"></output><p id="gif-preview-error" role="status" class="project-gif-error" hidden></p>
      <div class="project-gif-actions"><button class="scene-btn" id="gif-preview-cancel" type="button">Cancel</button><button class="scene-btn scene-primary" id="gif-preview-submit" type="submit">Export GIF</button></div>
    </form>`;
    document.body.append(dialog);dialog.addEventListener('keydown',event=>event.stopPropagation());const $=id=>dialog.querySelector('#gif-preview-'+id),start=$('start'),duration=$('duration'),submit=$('submit'),error=$('error'),rangeText=$('range');
    $('spec').textContent=`${dims.width} × ${dims.height} px · 10 fps · infinite loop · no audio`;
    let chosen=null;
    function setRange(range){start.value=seconds(range.startFrame);duration.value=(range.durationMs/1000).toFixed(1);update();}
    function update(){
      try{
        const rawStart=start.valueAsNumber,rawDuration=duration.valueAsNumber;
        if(!Number.isFinite(rawStart)||rawStart<0||!Number.isFinite(rawDuration)||Math.abs(rawDuration*10-Math.round(rawDuration*10))>1e-6)throw new Error('Choose a start and a duration in tenths of a second (0.2–15.0 s).');
        const first=Math.round(rawStart*30),count=Math.round(rawDuration*10)*3;
        chosen=D.gifRange(first,first+count,frames);
        rangeText.textContent=`Selected: ${seconds(chosen.startFrame)}–${seconds(chosen.endFrameExclusive)} s · ${chosen.sampleCount} samples. Start snaps to the nearest source frame.`;
        if(position>initial.startFrame&&chosen.startFrame===initial.startFrame)rangeText.textContent+=' Playhead was too close to the end; start moved back to allow 0.2 s.';
        error.hidden=true;error.textContent='';submit.disabled=false;
      }catch(e){chosen=null;submit.disabled=true;const first=Math.round(start.valueAsNumber*30),max=Number.isSafeInteger(first)&&first>=0?Math.max(0,Math.floor(Math.min(450,frames-first)/3)/10):0;rangeText.textContent=`Available at this start: up to ${max.toFixed(1)} s on the 0.1 s grid.`;error.hidden=false;error.textContent=e.message;}
    }
    setRange(initial);start.oninput=duration.oninput=update;$('from-playhead').onclick=()=>setRange(initial);$('from-start').onclick=()=>setRange(D.defaultGifRange(frames,0));
    return new Promise(resolve=>{
      let answer=null;dialog.addEventListener('close',()=>{dialog.remove();resolve(answer);},{once:true});
      dialog.querySelector('form').onsubmit=e=>{e.preventDefault();update();if(chosen){answer=chosen;dialog.close();}};
      $('cancel').onclick=()=>dialog.close();dialog.showModal();start.focus();
    });
  }
  async function exportNative({kind,snapshot,fingerprint,frames,range,signal,assertCurrent,phase}){
    const dims=D.gifDimensions(snapshot.canvas),meta={kind,fingerprint,frames,...dims,startFrame:range.startFrame,endFrameExclusive:range.endFrameExclusive};
    const body=JSON.stringify({[kind]:snapshot,profile:'preview',expected:fingerprint,targetWidth:dims.width,targetHeight:dims.height,startFrame:range.startFrame,endFrameExclusive:range.endFrameExclusive});
    const url='/api/headless/'+(kind==='scene'?'scenes':'stories')+'/timeline/gif';
    const request=path=>root.TrazoHeadless.fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body,signal});
    async function requireOk(response,label){assertCurrent();if(response.ok)return;let detail;try{detail=(await response.json()).detail;}catch{}assertCurrent();throw new Error(typeof detail==='string'?detail:detail?.message||label+' failed ('+response.status+').');}
    assertCurrent();const pre=await request(url+'/preflight');await requireOk(pre,'GIF preflight');
    const preBytes=new Uint8Array(await pre.arrayBuffer());assertCurrent();const checked=D.verifyGifPreflight(preBytes,pre.headers,meta,root.TrazoHeadless.contractEvidence(pre,{publicRead:true}));
    if(!checked.ready)throw new Error(D.preflightMessage(checked.data).replace('Native MP4 is not ready.','GIF preview is not ready.'));
    phase('Rendering native GIF preview.');assertCurrent();const response=await request(url);await requireOk(response,'GIF export');
    if(response.headers.get('Content-Type')?.split(';')[0]!=='image/gif')throw new Error('Headless did not return a GIF preview.');
    const bytes=new Uint8Array(await response.arrayBuffer());assertCurrent();const evidence=root.TrazoHeadless.contractEvidence(response),verified=D.verifyGif(bytes,response.headers,meta,checked,evidence);assertCurrent();
    return {blob:new Blob([verified.bytes],{type:'image/gif'}),receipt:verified.receipt,name:D.outputName({title:snapshot.title,kind,mode:'gif',...dims})};
  }
  root.ProjectGifUI=Object.freeze({chooseRange,exportNative});
})(globalThis);
