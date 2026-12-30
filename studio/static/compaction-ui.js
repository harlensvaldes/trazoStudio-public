/* TS-003 compactation controls. The document and proposal remain in StudioEditor.compaction. */
(() => {
  'use strict';
  const editor=globalThis.StudioEditor;
  if(!editor)return;
  const panel=document.createElement('details');
  panel.id='editor-compaction';panel.className='editor-compaction';
  panel.innerHTML=`
    <summary>Adaptive compaction <span id="compaction-pass-label"></span></summary>
    <div class="compaction-body">
      <p class="compaction-help">Choose a tolerance and calculate alternatives. The drawing remains intact until you apply the selected state.</p>
      <details id="compaction-settings" class="compaction-settings" open><summary>Calculation settings</summary>
      <details class="compaction-advanced"><summary>Session references</summary><div class="compaction-reference" aria-label="Compaction references">
        <div><span>R0 · initial geometry</span><strong id="compaction-reference">—</strong></div>
        <div><span>Rn · current geometry</span><strong id="compaction-current">—</strong></div>
        <div><span>Effective mask</span><strong id="compaction-mask">—</strong></div>
        <div><span>Selected strokes</span><strong id="compaction-selected">0</strong></div>
      </div></details>
      <label for="compaction-scope">Scope</label>
      <select id="compaction-scope"><option value="all">Entire drawing</option><option value="selected">Selected strokes only</option></select>
      <label for="compaction-tolerance">Fitting tolerance</label>
      <div class="compaction-tolerance"><input type="number" id="compaction-tolerance" min="0.10" max="2.00" step="0.05" value="0.60" inputmode="decimal"><span>px</span></div>
      <p class="compaction-help">Processed-image pixels. Review the result before applying it.</p>
      <button type="button" id="compaction-simulate" class="compaction-primary">Calculate optimizations</button>
      <button type="button" id="compaction-cancel" hidden>Cancel calculation</button>
      </details>
      <p id="compaction-message" class="compaction-message" role="status" aria-live="polite">Generate strokes to start a session.</p>
      <details id="compaction-results" hidden>
        <summary>State details</summary>
        <div id="compaction-summary" class="compaction-summary" aria-label="Pass summary"></div>
        <h3>Strokes in this alternative</h3>
        <p class="compaction-help">Click a stroke to examine its nodes and differences. Rejected strokes are preserved in all states.</p>
        <div id="compaction-selection-preview" class="compaction-selection-preview" aria-live="polite"></div>
        <div id="compaction-node-detail" class="compaction-node-detail" hidden><strong id="compaction-node-title"></strong><img id="compaction-node-image" alt="Current and proposed nodes of the selected stroke"></div>
        <details class="compaction-advanced"><summary>Full measurements</summary><dl id="compaction-statistics" class="compaction-statistics"></dl></details>
        <div id="compaction-strokes" class="compaction-strokes"></div>
        <details id="compaction-warning-details" class="compaction-advanced" hidden><summary id="compaction-warning-summary">Warnings</summary><div id="compaction-warnings" class="compaction-warnings"></div></details>
      </details>
      <details class="compaction-advanced"><summary>History and restoration</summary><div class="compaction-actions"><button type="button" id="compaction-undo">Undo</button><button type="button" id="compaction-redo">Redo</button><button type="button" id="compaction-restore">Restore original</button></div></details>
    </div><div id="compaction-explorer" class="compaction-explorer" hidden>
      <label class="compaction-state-label" for="compaction-state-slider">Explore states</label>
      <input type="range" id="compaction-state-slider" min="0" max="0" step="1" value="0" aria-label="Calculated geometry state">
      <p id="compaction-state-caption" class="compaction-help" aria-live="polite"></p>
      <label class="compaction-state-label" for="compaction-compare-reference">Compare with</label>
      <select id="compaction-compare-reference" aria-label="Comparison reference"><option value="-1">Original</option></select>
    </div><div class="compaction-actions compaction-commit-actions"><label id="compaction-accept-warnings-label" class="compaction-accept-warnings" hidden><input type="checkbox" id="compaction-accept-warnings"> I explicitly accept the accumulated warnings for the selected state. Properties marked indeterminate are not certified.</label><button type="button" id="compaction-apply" disabled>Apply selected state</button><button type="button" id="compaction-discard" disabled>Discard alternatives</button></div>`;
  const inspector=document.querySelector('.settings-content');
  const sequence=inspector?.querySelector('#editor-sequence-body')?.closest('.editor-sequence');
  if(!inspector)return;
  if(sequence)sequence.before(panel);else inspector.prepend(panel);
  const progressDialog=document.createElement('dialog');progressDialog.id='compaction-progress-dialog';progressDialog.className='compaction-progress-dialog';progressDialog.setAttribute('aria-labelledby','compaction-progress-title');
  progressDialog.innerHTML=`<div class="compaction-progress-content" role="status" aria-live="polite"><div class="compaction-spinner" aria-hidden="true"></div><h2 id="compaction-progress-title">Calculating alternatives</h2><p id="compaction-progress-stage">Preparing…</p><p id="compaction-progress-count"></p><p id="compaction-progress-time">0 s</p><button type="button" id="compaction-progress-cancel" hidden>Cancel calculation</button></div>`;
  document.body.append(progressDialog);

  const bar=document.createElement('div');bar.id='compaction-comparison';bar.className='compaction-comparison';bar.hidden=true;
  bar.innerHTML=`<label class="compaction-toolbar-field" for="compaction-geometry">Geometry <select id="compaction-geometry" aria-label="Visible geometry"><option value="original">Original</option><option value="current">Current</option><option value="proposal">Proposal</option><option value="compare">Compare</option></select></label>
    <label class="compaction-toolbar-field" id="compaction-compare-style-label" for="compaction-compare-style">View <select id="compaction-compare-style" aria-label="Comparison type"><option value="curtain">Wipe</option><option value="side">Side by side</option><option value="overlay">Overlay</option></select></label>
    <label class="compaction-toolbar-check"><input type="checkbox" id="compaction-show-nodes"> Show nodes</label>
    <label class="compaction-toolbar-check"><input type="checkbox" id="compaction-show-sketch" checked> Sketch as watermark</label>
    <label class="compaction-toolbar-check"><input type="checkbox" id="compaction-show-color"> Show color</label>
    <label class="compaction-toolbar-field" for="compaction-diagnostic">Diagnostic <select id="compaction-diagnostic" aria-label="Visual diagnostic"><option value="none">None</option><option value="mask" title="Ink detected in the effective structural mask">Structural mask</option><option value="differences" title="Cumulative differences from the effective mask">Cumulative differences</option><option value="newDifferences" title="Differences added by this pass">Pass differences</option></select></label>
    <label id="compaction-roi-label" class="compaction-toolbar-check" hidden><input type="checkbox" id="compaction-roi"> Stroke region only</label>
    <span id="compaction-legend" class="compaction-legend" aria-live="polite"></span>
    <div id="compaction-metric-strip" class="compaction-metric-strip" aria-label="Compaction metrics"></div>`;
  const comparison=document.querySelector('.editor-comparison');comparison?.after(bar);
  const artboard=document.querySelector('#artboard');
  const sketchVisual=document.createElement('img');sketchVisual.id='compaction-sketch-visual';sketchVisual.className='canvas-layer';sketchVisual.alt='Original sketch as watermark';sketchVisual.hidden=true;
  const visual=document.createElement('img');visual.id='compaction-visual';visual.className='canvas-layer';visual.alt='Compaction geometry';visual.hidden=true;
  const colorVisual=document.createElement('img');colorVisual.id='compaction-color-visual';colorVisual.className='canvas-layer';colorVisual.alt='';colorVisual.hidden=true;
  const nodeVisual=document.createElement('img');nodeVisual.id='compaction-node-visual';nodeVisual.className='canvas-layer';nodeVisual.alt='';nodeVisual.hidden=true;
  const proposalNodeVisual=document.createElement('img');proposalNodeVisual.id='compaction-proposal-node-visual';proposalNodeVisual.className='canvas-layer';proposalNodeVisual.alt='';proposalNodeVisual.hidden=true;
  const diagnosticVisual=document.createElement('img');diagnosticVisual.id='compaction-diagnostic-visual';diagnosticVisual.className='canvas-layer';diagnosticVisual.alt='';diagnosticVisual.hidden=true;
  const backdrop=document.createElement('div');backdrop.id='compaction-visual-backdrop';backdrop.hidden=true;
  const split=document.createElement('div');split.id='compaction-split';split.className='compaction-split';split.hidden=true;split.tabIndex=0;split.setAttribute('aria-label','Side-by-side comparison: current geometry on the left, proposal on the right. Scroll to zoom; drag to pan both views.');
  split.innerHTML='<figure class="compaction-pane"><figcaption>Current</figcaption><div class="compaction-pane-frame"><img class="compaction-pane-sketch" alt=""><img class="compaction-pane-color" alt=""><img class="compaction-pane-geometry" alt="Current geometry"><img class="compaction-pane-nodes" alt=""><img class="compaction-pane-diagnostic" alt=""></div></figure><figure class="compaction-pane"><figcaption>Proposal</figcaption><div class="compaction-pane-frame"><img class="compaction-pane-sketch" alt=""><img class="compaction-pane-color" alt=""><img class="compaction-pane-geometry" alt="Proposed geometry"><img class="compaction-pane-nodes" alt=""><img class="compaction-pane-diagnostic" alt=""></div></figure>';
  const wipe=document.createElement('div');wipe.id='compaction-wipe';wipe.className='compaction-wipe';wipe.hidden=true;wipe.setAttribute('aria-label','Wipe comparison. Drag the divider to reveal the selected geometry.');
  wipe.innerHTML='<div class="compaction-wipe-side compaction-wipe-reference"><div class="compaction-wipe-frame"><img class="compaction-wipe-sketch" alt=""><img class="compaction-wipe-color" alt=""><img class="compaction-wipe-geometry" alt="Reference geometry"><img class="compaction-wipe-nodes" alt=""><img class="compaction-wipe-diagnostic" alt=""></div></div><div class="compaction-wipe-side compaction-wipe-selected"><div class="compaction-wipe-frame"><img class="compaction-wipe-sketch" alt=""><img class="compaction-wipe-color" alt=""><img class="compaction-wipe-geometry" alt="Selected geometry"><img class="compaction-wipe-nodes" alt=""><img class="compaction-wipe-diagnostic" alt=""></div></div><div class="compaction-wipe-divider ts-curtain-divider" role="slider" tabindex="0" aria-label="Wipe position" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50" aria-valuetext="50 % of reference visible"><span class="compaction-wipe-handle ts-curtain-handle" aria-hidden="true">‹ ›</span></div>';
  const roiOutline=document.createElement('div');roiOutline.id='compaction-roi-outline';roiOutline.hidden=true;roiOutline.setAttribute('aria-hidden','true');
  artboard?.append(backdrop,sketchVisual,colorVisual,visual,nodeVisual,proposalNodeVisual,diagnosticVisual,split,wipe,roiOutline);
  const q=id=>document.getElementById(id);
  let busy=false,pending=null,stateList=null,lastStatus=null,view='current',focusStroke=null,requestSerial=0,cancelController=null,requiresExplicitAcceptance=false,compareZoom=1,compareX=0,compareY=0,wipePosition=0.5,curtain;
  const number=value=>value===null||value===undefined||value===''?null:Number.isFinite(Number(value))?Number(value):null;
  const fmt=(value,digits=0)=>{const n=number(value);return n===null?'—':new Intl.NumberFormat('en-US',{maximumFractionDigits:digits}).format(n);};
  const label=value=>value==null||value===''?'—':String(value);
  const requestId=()=>globalThis.crypto?.randomUUID?.()||`compaction-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const field=(object,...keys)=>{for(const key of keys)if(object?.[key]!==undefined&&object[key]!==null)return object[key];return null;};
  const asset=value=>typeof value==='string'?value:typeof value?.url==='string'?value.url:typeof value?.dataUrl==='string'?value.dataUrl:null;
  const isResultView=()=>document.querySelector('.tab.active')?.dataset.view==='result';
  const isTraceMode=()=>document.body.dataset.editorMode==='traces'&&(!document.body.classList.contains('ts-workflow')||document.body.dataset.tsTask==='traces-compact');
  const available=()=>Boolean(editor.compaction&&editor.hasStrokes?.());
  const selectedIds=()=>editor.selection?.()||[];
  const message=(value,kind='')=>{q('compaction-message').textContent=value;q('compaction-message').dataset.kind=kind;};
  let progressClock=null,progressStarted=0;
  const setProgress=value=>{q('compaction-progress-stage').textContent=typeof value==='string'?value:value?.stage||'Calculating…';
    q('compaction-progress-count').textContent=typeof value==='object'&&value?`${value.statesReady||0} available states · ${fmt(value.segmentsCurrent)} segments`:'';};
  function showProgress(mode){
    q('compaction-progress-title').textContent=mode==='calculate'?'Calculating optimizations':'Applying selected state';
    setProgress(mode==='calculate'?'Preparing references…':'Verifying selected state…');
    q('compaction-progress-cancel').hidden=mode!=='calculate';
    progressStarted=performance.now();q('compaction-progress-time').textContent='0 s';
    progressClock=setInterval(()=>{q('compaction-progress-time').textContent=`${Math.floor((performance.now()-progressStarted)/1000)} s`;},250);
    progressDialog.showModal();
  }
  function hideProgress(){if(progressClock){clearInterval(progressClock);progressClock=null;}if(progressDialog.open)progressDialog.close();}
  progressDialog.addEventListener('cancel',event=>{event.preventDefault();if(cancelController)editor.compaction.cancelCalculation();});
  q('compaction-progress-cancel').addEventListener('click',()=>{editor.compaction.cancelCalculation();setProgress('Cancelling calculation…');});
  function failure(result){
    const errors=result?.errors;if(Array.isArray(errors)&&errors.length)return errors.map(e=>e.message||String(e)).join(' ');
    return result?.message||result?.error||null;
  }
  function ensure(result,verb){
    if(result?.status==='rejected'||result?.status==='indeterminate'||result?.status==='blocked'||result?.ok===false)throw new Error(failure(result)||`${verb} could not be completed.`);
    return result;
  }
  function renderReference(status){
    const reference=status?.reference||{},mask=status?.mask||{},stats=status?.statistics||{};
    const r0=field(reference,'initialFingerprint','fingerprint','geometryFingerprint','originalFingerprint','r0Fingerprint');
    q('compaction-reference').textContent=r0?`${String(r0).slice(0,12)}…`:'—';
    q('compaction-reference').title=`R0 fingerprint: ${label(r0)} · Session: ${label(reference.id)}`;
    const current=field(status?.expected,'fingerprint')||field(status,'currentFingerprint','fingerprint')||field(reference,'currentFingerprint','acceptedFingerprint','rnFingerprint');
    q('compaction-current').textContent=current?`${String(current).slice(0,12)}…`:'—';q('compaction-current').title=label(current);
    const maskId=field(mask,'identity','id','hash','sha256','name')||field(reference,'maskIdentity');
    const freshness=field(mask,'freshness','status')||'unverified';
    const freshnessLabel={verified:'current and verified',stale:'outdated',missing:'unavailable'}[freshness]||freshness;
    q('compaction-mask').textContent=`${maskId?`${String(maskId).slice(0,12)}…`:'—'} · ${freshnessLabel}`;
    q('compaction-mask').title=`${label(maskId)} · ${freshnessLabel}`;
    q('compaction-pass-label').textContent=status?.passNumber!=null?`· pass ${status.passNumber}`:'';
    q('compaction-selected').textContent=fmt(selectedIds().length);
  }
  const metrics=[
    ['Initial segments',['segmentsInitial','initialSegments','baselineSegments','r0Segments']],
    ['Current segments',['segmentsCurrent','currentSegments','rnSegments']],
    ['Proposed segments',['segmentsProposed','proposedSegments','candidateSegments']],
    ['Pass reduction',['passReduction','reductionPass','reductionThisPass']],
    ['Cumulative reduction',['reductionAccumulated','cumulativeReduction','reductionCumulative']],
    ['Compacted strokes',['strokesCompacted','compactedStrokes','compacted']],
    ['Preserved strokes',['unchanged','strokesRetained','retainedStrokes','retained']],
    ['Rejected strokes',['strokesRejected','rejectedStrokes','rejected']],
    ['Geometric deviation',['geometricDeviation','maxDeviation','deviation','maxCenterlineDeviation']],
    ['Cumulative deviation',['cumulativeDeviation','deviationAccumulated']],
    ['Mask coverage',['maskCoverage','coverage','coveragePixels']],
    ['New coverage loss',['newLoss','inkLost','lostInk','lostPixels','missingPixels']],
    ['Recovered coverage',['recovered','inkGained','gainedInk','gainedPixels']],
    ['New additional ink',['newOutside','extraPixels']],
  ];
  function metricValue(stats,keys){
    const direct=field(stats,...keys);if(direct!==null)return direct;
    for(const group of ['segments','reduction','strokes','geometry','mask','ink']){const nested=stats?.[group];const v=field(nested,...keys);if(v!==null)return v;}
    return null;
  }
  function displayMetric(value){
    if(value===null)return 'Not measured';
    if(typeof value==='number')return fmt(value,3);
    if(typeof value==='object'){
      if(value.value!==undefined)return `${displayMetric(value.value)}${value.unit?` ${value.unit}`:''}`;
      if(value.pixels!==undefined)return `${displayMetric(value.pixels)} px`;
      return Object.entries(value).map(([k,v])=>`${k}: ${displayMetric(v)}`).join(' · ');
    }
    return String(value);
  }
  function renderStatistics(stats){
    const dl=q('compaction-statistics');dl.replaceChildren();
    for(const [name,keys] of metrics){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=displayMetric(metricValue(stats,keys));dl.append(dt,dd);}
    q('compaction-results').hidden=false;
  }
  function renderSummary(result){
    const stats=result.statistics||{},box=q('compaction-summary'),strip=q('compaction-metric-strip');box.replaceChildren();strip.replaceChildren();
    const items=[
      ['Original',stats.segmentsInitial],['Current · applied',stats.segmentsCurrent],['Selected state · provisional',stats.segmentsProposed],
      ['This pass · provisional',stats.reductionPass],[result.index===0?'Cumulative · applied':'From original · provisional',result.reductionFromOriginal],
      ['Pass',result.index===0?'Initial':result.passNumber],['Tolerance',`${fmt(result.tolerance??Number(q('compaction-tolerance').value),2)} px`],
      ['Verified',stats.compacted],['Needs review',stats.indeterminate],['Rejected',stats.rejected],['Unchanged',stats.unchanged]
    ];
    for(const [name,value] of items){const cell=document.createElement('div');cell.className='compaction-summary-item';const title=document.createElement('span'),number=document.createElement('strong');title.textContent=name;number.textContent=typeof value==='string'?value:fmt(value);cell.append(title,number);box.append(cell);strip.append(cell.cloneNode(true));}
  }
  function clearProposal(){
    pending=null;stateList=null;focusStroke=null;view='current';requiresExplicitAcceptance=false;
    panel.classList.remove('has-alternatives');q('compaction-explorer').hidden=true;
    q('compaction-settings').open=true;
    q('compaction-results').hidden=true;q('compaction-statistics').replaceChildren();q('compaction-strokes').replaceChildren();
    q('compaction-warnings').replaceChildren();q('compaction-warning-details').hidden=true;
    q('compaction-accept-warnings').checked=false;q('compaction-accept-warnings-label').hidden=true;
    q('compaction-node-detail').hidden=true;q('compaction-summary').replaceChildren();q('compaction-metric-strip').replaceChildren();q('compaction-selection-preview').textContent='';
    q('compaction-state-slider').value='0';q('compaction-state-slider').max='0';q('compaction-state-caption').textContent='';
  }
  function proposedStrokes(result){
    if(Array.isArray(result?.strokes))return result.strokes;
    if(result?.strokes&&typeof result.strokes==='object')return Object.entries(result.strokes).map(([id,item])=>({id,...item}));
    return [];
  }
  function warningItems(result){const value=result?.warnings||[];return Array.isArray(value)?value:[];}
  function renderWarnings(result){
    const items=warningItems(result),box=q('compaction-warnings');box.replaceChildren();q('compaction-warning-details').hidden=!items.length;
    q('compaction-warning-summary').textContent=`${items.length} warning${items.length===1?'':'s'} · review before applying`;
    let needsAcceptance=false;
    const addWarning=warning=>{
      const row=document.createElement('p');const category=typeof warning==='object'?field(warning,'category','class','severity'):null;
      const categoryName=category?`[${category}] `:'';row.textContent=categoryName+(typeof warning==='string'?warning:field(warning,'message','description','code')||'Warning');
      box.append(row);
    };
    for(const warning of items)if(typeof warning!=='object'||!field(warning,'category','class','severity')||String(field(warning,'category','class','severity')).toUpperCase()==='B')needsAcceptance=true;
    items.slice(0,60).forEach(addWarning);
    if(items.length>60){const more=document.createElement('button');more.type='button';more.textContent=`Show ${fmt(items.length-60)} remaining warnings`;
      more.addEventListener('click',()=>{items.slice(60).forEach(addWarning);more.remove();});box.append(more);}
    requiresExplicitAcceptance=Boolean(result?.requiresExplicitAcceptance||needsAcceptance);
    q('compaction-accept-warnings-label').hidden=!requiresExplicitAcceptance;
    q('compaction-accept-warnings').checked=false;
  }
  function renderStrokes(result){
    const rows=proposedStrokes(result).filter(stroke=>String(stroke.status||'').toUpperCase()!=='UNCHANGED'),box=q('compaction-strokes');box.replaceChildren();
    if(!rows.length){const p=document.createElement('p');p.className='compaction-help';p.textContent='Initial state: no stroke proposals yet.';box.append(p);return;}
    for(const stroke of rows){
      const id=stroke.id||stroke.strokeId;if(!id)continue;
      const row=document.createElement('div');row.className='compaction-stroke';
      const name=document.createElement('button');name.type='button';name.textContent=id;name.title=`Inspect ${id}`;
      name.addEventListener('click',()=>{focusStroke=id;q('compaction-show-nodes').checked=true;q('compaction-roi').checked=true;showVisual();renderFocus();});
      const state=String(field(stroke,'decision','status','outcome','verdict')||'').toUpperCase();
      const status=document.createElement('span');status.textContent={COMPACTED:'Verified',ACCEPTED:'Verified',INDETERMINATE:'Needs review',REJECTED:'Rejected',UNCHANGED:'Unchanged'}[state]||label(state);
      if(String(stroke.status||'').toUpperCase()==='INDETERMINATE')status.title='Indeterminate result: review the warnings. Explicit acceptance required.';
      const reduction=number(stroke.metrics?.segments_before)-number(stroke.metrics?.segments_after);if(Number.isFinite(reduction)&&reduction>0)status.textContent+=` · −${fmt(reduction)}`;
      row.append(name,status);box.append(row);
    }
    renderFocus();
  }
  function renderSelectionPreview(){
    const stats=pending?.statistics||{},mask=stats.mask||{};
    requiresExplicitAcceptance=Boolean(pending?.requiresExplicitAcceptance);
    q('compaction-accept-warnings-label').hidden=!requiresExplicitAcceptance;
    if(!requiresExplicitAcceptance)q('compaction-accept-warnings').checked=false;
    q('compaction-selection-preview').textContent=pending
      ?`${fmt(pending.reductionFromStart)} fewer segments since calculation began · ${fmt(pending.warnings?.length||0)} accumulated warnings · mask: ${fmt(mask.candidateMissing)} uncovered px and ${fmt(mask.candidateOutside)} px of outside ink. The state will be rechecked before it is applied.`:'';
  }
  function renderFocus(){
    for(const row of q('compaction-strokes').children){const id=row.querySelector('button')?.textContent;row.classList.toggle('is-focused',id===focusStroke);}
    const zoom=asset(pending?.visuals?.strokes?.[focusStroke]?.nodesZoom);
    q('compaction-node-detail').hidden=!zoom;
    if(zoom){const counts=pending?.visuals?.strokes?.[focusStroke]?.nodeCounts;q('compaction-node-title').textContent=`${focusStroke} · ${counts?`${counts[0]} → ${counts[1]} nodes`:'enlarged nodes'}`;q('compaction-node-image').src=zoom;}
    else q('compaction-node-image').removeAttribute('src');
  }
  function roiBounds(){
    if(!focusStroke||!q('compaction-roi').checked)return null;
    const path=document.querySelector(`#editor-stroke-canvas [data-drawing-id="${CSS.escape(focusStroke)}"]`),canvas=q('editor-stroke-canvas');
    const box=path?.getBBox?.(),vb=canvas?.viewBox?.baseVal;if(!box||!vb?.width||!vb?.height)return null;
    const width=Number(path.getAttribute('stroke-width'))||1,pad=Math.max(12,width*3),left=Math.max(0,box.x-pad),top=Math.max(0,box.y-pad),right=Math.min(vb.width,box.x+box.width+pad),bottom=Math.min(vb.height,box.y+box.height+pad);
    return {left:left/vb.width*100,top:top/vb.height*100,right:(vb.width-right)/vb.width*100,bottom:(vb.height-bottom)/vb.height*100};
  }
  const setImage=(element,url)=>{element.hidden=!url;if(url)element.src=url;else element.removeAttribute('src');};
  function diagnosticAsset(){
    const mode=q('compaction-diagnostic').value;if(mode==='none')return null;
    if(q('compaction-roi').checked&&focusStroke){const local=asset(pending?.visuals?.strokes?.[focusStroke]?.[mode]);if(local)return local;}
    return asset(pending?.visuals?.[mode]);
  }
  function setSplitTransform(){for(const frame of [...split.querySelectorAll('.compaction-pane-frame'),...wipe.querySelectorAll('.compaction-wipe-frame')])frame.style.transform=`translate(${compareX}px, ${compareY}px) scale(${compareZoom})`;}
  function setWipePosition(position){curtain.set(position);}
  function showVisual(){
    const visible=isTraceMode()&&isResultView()&&Boolean(pending),style=q('compaction-compare-style').value,
      side=visible&&view==='compare'&&style==='side',curtain=visible&&view==='compare'&&style==='curtain';
    const sketch=visible&&q('compaction-show-sketch').checked?(q('view-original').currentSrc||q('view-original').src):null;
    bar.hidden=!visible;backdrop.hidden=!visible;split.hidden=!side;wipe.hidden=!curtain;
    artboard?.classList.toggle('compaction-view-active',visible);
    const base=view==='compare'?'overlay':view==='current'?'actual':view,geometry=visible&&!side&&!curtain?asset(pending?.visuals?.[base]):null;
    setImage(sketchVisual,!side&&!curtain?sketch:null);
    setImage(visual,geometry);visual.alt=view==='compare'?'Overlay of current and proposed geometry':`Geometry ${view}`;
    const color=visible&&q('compaction-show-color').checked?asset(pending?.visuals?.colorBackground):null;
    setImage(colorVisual,!side&&!curtain?color:null);
    const nodes=visible&&q('compaction-show-nodes').checked;
    setImage(nodeVisual,!side&&!curtain&&nodes?asset(pending?.visuals?.nodeLayers?.[view==='compare'?'current':view==='current'?'actual':view]):null);
    setImage(proposalNodeVisual,!side&&!curtain&&nodes&&view==='compare'?asset(pending?.visuals?.nodeLayers?.proposal):null);
    setImage(diagnosticVisual,!side&&!curtain&&visible?diagnosticAsset():null);
    const roi=!side&&visible?roiBounds():null,clip=roi?`inset(${roi.top}% ${roi.right}% ${roi.bottom}% ${roi.left}%)`:'';
    for(const layer of [sketchVisual,visual,colorVisual,nodeVisual,proposalNodeVisual,diagnosticVisual])layer.style.clipPath=clip;
    roiOutline.hidden=!roi;
    if(roi)Object.assign(roiOutline.style,{left:`${roi.left}%`,top:`${roi.top}%`,right:`${roi.right}%`,bottom:`${roi.bottom}%`});
    if(side){
      const panes=[...split.querySelectorAll('.compaction-pane')];
      panes[0].querySelector('figcaption').textContent=Number(q('compaction-compare-reference').value)===-1?'Original':Number(q('compaction-compare-reference').value)===0?'Initial state':'Intermediate state';
      panes[1].querySelector('figcaption').textContent='Selected state';
      for(const [index,name] of ['current','proposal'].entries()){
        const pane=panes[index];setImage(pane.querySelector('.compaction-pane-sketch'),sketch);setImage(pane.querySelector('.compaction-pane-geometry'),asset(pending.visuals?.[name]));
        setImage(pane.querySelector('.compaction-pane-color'),color);
        setImage(pane.querySelector('.compaction-pane-nodes'),nodes?asset(pending.visuals?.nodeLayers?.[name]):null);
        setImage(pane.querySelector('.compaction-pane-diagnostic'),index===1?diagnosticAsset():null);
      }
      setSplitTransform();
    }
    if(curtain){
      for(const [index,name] of ['current','proposal'].entries()){
        const half=wipe.querySelectorAll('.compaction-wipe-side')[index];
        setImage(half.querySelector('.compaction-wipe-sketch'),sketch);
        setImage(half.querySelector('.compaction-wipe-geometry'),asset(pending.visuals?.[name]));
        setImage(half.querySelector('.compaction-wipe-color'),color);
        setImage(half.querySelector('.compaction-wipe-nodes'),nodes?asset(pending.visuals?.nodeLayers?.[name]):null);
        setImage(half.querySelector('.compaction-wipe-diagnostic'),index===1||q('compaction-diagnostic').value==='mask'?diagnosticAsset():null);
        for(const layer of half.querySelectorAll('img'))layer.style.clipPath=clip;
      }
      setWipePosition(wipePosition);setSplitTransform();
    }
    const geometrySelect=q('compaction-geometry');
    for(const option of geometrySelect.options)option.disabled=option.value==='compare'?!asset(pending?.visuals?.current)||!asset(pending?.visuals?.proposal):!asset(pending?.visuals?.[option.value==='current'?'actual':option.value]);
    q('compaction-compare-style-label').hidden=view!=='compare';
    q('compaction-show-nodes').disabled=!pending?.visuals?.nodeLayers;
    q('compaction-show-color').disabled=!asset(pending?.visuals?.colorBackground);
    for(const option of q('compaction-diagnostic').options)option.disabled=option.value!=='none'&&!asset(pending?.visuals?.[option.value]);
    q('compaction-roi-label').hidden=!focusStroke;
    const legend=[];
    if(view==='compare')legend.push(curtain?'Wipe: reference on the left · selected state on the right':side?'Left: selected reference · Right: selected state':'Dashed blue: selected reference · Solid orange: selected state');
    if(nodes)legend.push(view==='compare'?'Blue circles: selected reference nodes · Orange squares: selected state':view==='proposal'?'Orange squares: selected state nodes':'Blue circles: reference nodes');
    if(q('compaction-diagnostic').value!=='none')legend.push(q('compaction-diagnostic').value==='mask'?'Effective structural mask':`${q('compaction-diagnostic').value==='differences'?'Includes previous differences':'Only differences from this pass'} · Gray: match · Blue: lost ink · Red: added ink · Green: recovered coverage`);
    q('compaction-legend').textContent=legend.join(' · ');
  }
  function syncControls(){
    const active=available(),hasStates=Boolean(stateList?.states?.length),selection=selectedIds();
    renderSelectionPreview();
    panel.hidden=!isTraceMode()||!active;
    q('compaction-simulate').disabled=busy||!active||(q('compaction-scope').value==='selected'&&!selection.length);
    q('compaction-simulate').textContent='Calculate optimizations';
    q('compaction-apply').disabled=busy||!hasStates||pending?.index===0||(requiresExplicitAcceptance&&!q('compaction-accept-warnings').checked);
    q('compaction-apply').title=requiresExplicitAcceptance&&!q('compaction-accept-warnings').checked?'Accept the accumulated warnings before applying.':'';
    q('compaction-apply').textContent='Apply selected state';
    q('compaction-discard').disabled=busy||!hasStates;
    q('compaction-state-slider').disabled=busy||!hasStates||stateList.states.length<2;
    q('compaction-compare-reference').disabled=busy||!hasStates;
    q('compaction-undo').disabled=busy||!active||!(lastStatus?.history?.past??editor.historyInfo?.().past);
    q('compaction-redo').disabled=busy||!active||!(lastStatus?.history?.future??editor.historyInfo?.().future);
    q('compaction-restore').disabled=busy||!active||!lastStatus?.reference;
    showVisual();
  }
  async function refresh(){
    const serial=++requestSerial;if(!editor.compaction){message('Tool unavailable.','error');syncControls();return;}
    try{
      const status=await editor.compaction.status();if(serial!==requestSerial)return;
      lastStatus=status;renderReference(status);
      if(stateList&&!status?.alternatives){clearProposal();message('Previous alternatives became outdated after a document change.');}
      if(stateList)q('compaction-pass-label').textContent='· alternatives calculated';
      if(!pending&&available())message('Choose the tolerance and calculate geometry alternatives.');
      syncControls();
    }catch(error){if(serial===requestSerial){message(error.message||String(error),'error');syncControls();}}
  }
  async function run(action,success,mode=null){
    if(busy)return;busy=true;syncControls();
    try{if(mode){showProgress(mode);await new Promise(resolve=>setTimeout(resolve,0));}const result=ensure(await action(),success);await refresh();message(result?.status==='no_change'?'No changes to apply.':success||'Operation completed.');return result;}
    catch(error){message(error.message||String(error),'error');return null;}
    finally{hideProgress();busy=false;syncControls();}
  }
  function showState(index){
    if(!stateList?.states?.[index])return;
    panel.classList.add('has-alternatives');q('compaction-explorer').hidden=false;
    q('compaction-settings').open=false;
    const chosen=ensure(editor.compaction.selectState(index),'Select state');
    const reference=q('compaction-compare-reference'),old=Number(reference.value);reference.replaceChildren();
    const original=document.createElement('option');original.value='-1';original.textContent='Original';reference.append(original);
    for(const state of stateList.states){if(state.index===index)continue;const option=document.createElement('option');option.value=String(state.index);
      option.textContent=state.index===0?`Initial state · ${fmt(state.segments)} segments`:`Intermediate state · ${fmt(state.segments)} segments`;reference.append(option);}
    reference.value=old!==index&&[...reference.options].some(option=>Number(option.value)===old)?String(old):'-1';
    const result=ensure(editor.compaction.getState(index,Number(reference.value)),'Get state');
    pending=result;stateList.selectedIndex=chosen.index;focusStroke=null;q('compaction-roi').checked=false;
    q('compaction-state-slider').max=String(stateList.states.length-1);q('compaction-state-slider').value=String(index);
    q('compaction-state-slider').setAttribute('aria-valuetext',index===0?'Initial state':`Alternative with ${fmt(result.segments)} segments`);
    q('compaction-state-caption').textContent=index===0?`Initial state · ${fmt(result.segments)} segments`:`Calculated alternative · ${fmt(result.segments)} segments · ${fmt(result.reductionFromStart)} fewer from start`;
    q('compaction-pass-label').textContent='· alternatives calculated';
    renderSummary(result);renderStatistics(result.statistics||{});renderStrokes(result);renderWarnings(result);syncControls();
  }
  function updateComparison(){if(!pending)return;const result=ensure(editor.compaction.getState(pending.index,Number(q('compaction-compare-reference').value)),'Compare states');
    pending=result;showVisual();}
  q('compaction-simulate').addEventListener('click',async()=>{
    const tolerance=Number(q('compaction-tolerance').value),scope=q('compaction-scope').value;
    if(!Number.isFinite(tolerance)||tolerance<0.1||tolerance>2){message('Tolerance must be between 0.10 and 2.00 px.','error');return;}
    const strokeIds=scope==='selected'?selectedIds():[];
    cancelController=new AbortController();q('compaction-cancel').hidden=false;q('compaction-cancel').disabled=false;
    clearProposal();message('Calculating alternatives sin modificar el dibujo…');
    busy=true;syncControls();showProgress('calculate');await new Promise(resolve=>setTimeout(resolve,0));
    let result=null;
    try{result=await editor.compaction.calculate({scope,strokeIds,tolerance},{signal:cancelController.signal,onProgress:setProgress});
      if(result?.status==='rejected')throw new Error(failure(result)||'Could not calculate alternatives.');}
    catch(error){message(error.message||String(error),'error');}
    finally{hideProgress();busy=false;q('compaction-cancel').hidden=true;cancelController=null;await refresh();}
    if(!result)return;
    stateList=editor.compaction.listStates();if(stateList?.status==='rejected'){message(failure(stateList)||'Could not list states.','error');return;}
    view='compare';q('compaction-geometry').value=view;q('compaction-compare-style').value='curtain';q('compaction-roi').checked=false;q('compaction-show-nodes').checked=true;q('compaction-show-sketch').checked=true;q('compaction-show-color').checked=false;q('compaction-diagnostic').value='none';compareZoom=1;compareX=compareY=0;wipePosition=0.5;
    document.querySelector('#editor-zones-close')?.click();
    showState(0);
    if(result.reason==='exhausted')message(stateList.states.length>1?'Calculation complete. Select an alternative with the slider; none is applied automatically.':'No useful new proposals for these settings.');
    else if(result.reason==='cancelled')message('Calculation cancelled. You can inspect the resulting states; the project remains intact.');
    else message(`Calculation stopped: ${result.reason}. Choose from the available states.`);
  });
  q('compaction-cancel').addEventListener('click',()=>{editor.compaction.cancelCalculation();q('compaction-cancel').disabled=true;message('Cancelling calculation…');});
  q('compaction-apply').addEventListener('click',async()=>{
    if(!pending)return;
    const acceptWarnings=q('compaction-accept-warnings').checked;
    if(requiresExplicitAcceptance&&!acceptWarnings){message('Review and explicitly accept the eligible warnings.','error');return;}
    const result=await run(()=>editor.compaction.applySelectedState({requestId:requestId(),acceptWarnings},{onProgress:setProgress}),'Selected state applied. You can calculate new alternatives if desired.','apply');
    if(result){clearProposal();syncControls();}
  });
  q('compaction-discard').addEventListener('click',async()=>{
    if(!pending)return;
    const result=await run(()=>editor.compaction.discardAlternatives(),'Alternatives discarded.');
    if(result){clearProposal();syncControls();}
  });
  q('compaction-undo').addEventListener('click',async()=>{await run(()=>editor.compaction.undo(),'Last operation undone.');});
  q('compaction-redo').addEventListener('click',async()=>{await run(()=>editor.compaction.redo(),'Operation redone.');});
  q('compaction-restore').addEventListener('click',async()=>{
    const strokeIds=q('compaction-scope').value==='selected'?selectedIds():[];
    if(q('compaction-scope').value==='selected'&&!strokeIds.length){message('Select strokes to restore or choose the entire drawing.','error');return;}
    const result=await run(()=>editor.compaction.restore({requestId:requestId(),expected:lastStatus?.expected,strokeIds}),'Original geometry restored with a reversible operation.');
    if(result){clearProposal();syncControls();}
  });
  q('compaction-scope').addEventListener('change',syncControls);
  q('compaction-state-slider').addEventListener('input',event=>{try{showState(Number(event.target.value));}catch(error){message(error.message||String(error),'error');}});
  q('compaction-compare-reference').addEventListener('change',()=>{try{updateComparison();}catch(error){message(error.message||String(error),'error');}});
  q('compaction-roi').addEventListener('change',showVisual);
  q('compaction-accept-warnings').addEventListener('change',syncControls);
  q('compaction-geometry').addEventListener('change',event=>{view=event.target.value;showVisual();});
  for(const id of ['compaction-compare-style','compaction-show-nodes','compaction-show-sketch','compaction-show-color','compaction-diagnostic'])q(id).addEventListener('change',showVisual);
  split.addEventListener('wheel',event=>{event.preventDefault();event.stopPropagation();compareZoom=Math.max(1,Math.min(8,compareZoom*(event.deltaY<0?1.15:1/1.15)));if(compareZoom===1)compareX=compareY=0;setSplitTransform();},{passive:false});
  let drag=null;
  split.addEventListener('pointerdown',event=>{if(event.button!==0)return;drag={x:event.clientX,y:event.clientY,originX:compareX,originY:compareY};split.setPointerCapture(event.pointerId);});
  split.addEventListener('pointermove',event=>{if(!drag)return;compareX=drag.originX+event.clientX-drag.x;compareY=drag.originY+event.clientY-drag.y;setSplitTransform();});
  for(const type of ['pointerup','pointercancel'])split.addEventListener(type,()=>{drag=null;});
  split.addEventListener('keydown',event=>{if(event.key==='0'){compareZoom=1;compareX=compareY=0;}else if(event.key==='+'||event.key==='=')compareZoom=Math.min(8,compareZoom*1.2);else if(event.key==='-')compareZoom=Math.max(1,compareZoom/1.2);else if(event.key==='ArrowLeft')compareX-=20;else if(event.key==='ArrowRight')compareX+=20;else if(event.key==='ArrowUp')compareY-=20;else if(event.key==='ArrowDown')compareY+=20;else return;event.preventDefault();setSplitTransform();});
  wipe.addEventListener('wheel',event=>{event.preventDefault();event.stopPropagation();compareZoom=Math.max(1,Math.min(8,compareZoom*(event.deltaY<0?1.15:1/1.15)));if(compareZoom===1)compareX=compareY=0;setSplitTransform();},{passive:false});
  let wipePan=null;
  wipe.addEventListener('pointerdown',event=>{if(event.button!==0||event.target.closest('.compaction-wipe-divider'))return;wipePan={x:event.clientX,y:event.clientY,originX:compareX,originY:compareY};wipe.setPointerCapture(event.pointerId);});
  wipe.addEventListener('pointermove',event=>{if(!wipePan)return;compareX=wipePan.originX+event.clientX-wipePan.x;compareY=wipePan.originY+event.clientY-wipePan.y;setSplitTransform();});
  for(const type of ['pointerup','pointercancel'])wipe.addEventListener(type,()=>{wipePan=null;});
  const divider=wipe.querySelector('.compaction-wipe-divider');
  curtain=StudioCurtain.attach({surface:wipe,divider,initial:wipePosition,valueText:percent=>`${percent} % of reference visible`,render:position=>{
    wipePosition=position;const percent=position*100;
    wipe.querySelector('.compaction-wipe-reference').style.clipPath=`inset(0 ${100-percent}% 0 0)`;
    wipe.querySelector('.compaction-wipe-selected').style.clipPath=`inset(0 0 0 ${percent}%)`;
  }});
  document.querySelector('#editor-undo')?.addEventListener('click',()=>queueMicrotask(refresh));
  document.querySelector('#editor-redo')?.addEventListener('click',()=>queueMicrotask(refresh));
  globalThis.StudioCompactionUI=Object.freeze({refresh,syncVisibility:syncControls,clear(){clearProposal();lastStatus=null;syncControls();}});
  refresh();
})();
