/* Thin merge consumer of the existing controlled-edit workflow. Shared stale,
   busy, raster, comparison, receipt and history behavior stays in deletion-panel. */
(function(root,factory){const common=typeof module==='object'&&module.exports?require('./deletion-panel.js'):root.TrazosDeletionPanel,api=factory(common);if(typeof module==='object'&&module.exports)module.exports=api;else root.TrazosMergePanel=api;})(globalThis,common=>{
 'use strict';
 const DEFAULTS={mode:'exact',maxGap:1,maxTangentAngle:30,maxConnectorAngle:30,maxIntersectionChecks:20000};
 const sameIds=(a,b)=>{if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length)return false;const x=[...a].sort(),y=[...b].sort();return x.every((id,n)=>id===y[n]);};
 const configKey=c=>JSON.stringify(Object.entries(mergeConfig(c)).sort(([a],[b])=>a.localeCompare(b)));
 function mergeConfig(input={}){
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Merge settings: an object is required.');
  const c={...DEFAULTS,...input};if(!['exact','proximity'].includes(c.mode))throw Error('Merge settings: unsupported mode.');
  for(const key of ['maxGap','maxTangentAngle','maxConnectorAngle','maxIntersectionChecks'])if(!Number.isFinite(c[key])||(key==='maxGap'?c[key]<=0:key==='maxIntersectionChecks'?c[key]<1||!Number.isInteger(c[key]):c[key]<0||c[key]>180))throw Error('Invalid merge settings: '+key);
  return c;
 }
 function withTurnPolicy(config,enabled){const next={...config};if(enabled)next.junctionPolicy='round-opaque-explicit';else delete next.junctionPolicy;return next;}
 const actualMode=impact=>impact.geometry?.mode||impact.mode||impact.config?.mode||'exact';
 function canApplyImpact(impact){const intersection=impact.geometry?.connector?.intersectionAssessment||impact.intersectionAssessment;return actualMode(impact)!=='proximity'||impact.status==='complete'&&impact.coverage?.status==='complete'&&impact.connectorCoverage?.status==='complete'&&intersection?.status==='clear';}
 function controllerOptions(reversal,configuration){return {simulateMethod:'simulateMergeStrokes',applyMethod:'mergeStrokes',normalizeConfig:mergeConfig,canApplyImpact,validateIds:ids=>{if(ids.length!==2)throw Error('Select exactly two strokes for this merge mode.');},extraRequestFields:()=>({reverseIds:[...reversal()]}),isCurrent:r=>sameIds(r.reverseIds||[],reversal())&&(!configuration||configKey(r.config)===configKey(configuration()))};}
 function createController(getApi,selection,reversal=()=>[],configuration){return common.createController(getApi,selection,controllerOptions(reversal,configuration));}
 function describeImpact(impact){
  const g=impact.geometry||{},connector=g.connector||impact.connector,coverage=impact.connectorCoverage||{},fmt=n=>typeof n==='number'&&Number.isFinite(n)?n.toFixed(3):'unavailable',mode=actualMode(impact),intersection=impact.intersectionAssessment||connector?.intersectionAssessment||impact.candidate?.intersectionAssessment;
  return [
   `Actual mode: ${mode==='proximity'?'proximity (adds a straight line)':'exact (no new geometry)'}. Requested mode: ${impact.config?.mode==='proximity'?'proximity':'exact'}. Added length: ${fmt(g.addedLength)} px.`,
   'Hypothetical merge. IDs and provenance: '+JSON.stringify(impact.mapping||impact.idMapping||impact.provenance||{}),
   'Explicit orientations: '+JSON.stringify(impact.orientations||impact.reverseIds||[])+'. Original oriented segments are preserved.',
   ...(connector?['New straight line: '+JSON.stringify(connector.start)+' → '+JSON.stringify(connector.end)+'. Angles (degrees): '+JSON.stringify(connector.angles||{})+'. Distance-to-width ratio: '+fmt(connector.distanceWidthRatio)+'.']:[]),
   ...(mode==='proximity'?[
    `Total connector ink: ${fmt(coverage.connectorInkArea)} px². Exclusive new ink compared with the union of the entire original drawing: ${fmt(coverage.exclusiveInkArea)} px². Connector comparison: ${coverage.status==='complete'?'complete under active limits':'PARTIAL or unresolved; application disabled'}.`,
    'Connector intersections: '+JSON.stringify(intersection||{status:'unavailable'})+'. The bounded method does not certify all ink topology or colorable regions.',
    'A gap may be intentional. Connecting requires an explicit decision; a short distance does not demonstrate improvement. The highlighted connector is shown separately and is excluded from before/after raster comparison.'
   ]:['Coincident endpoints: the exact join policy is retained and no straight line is added.']),
   'A partial or numerical comparison does not demonstrate graphic equivalence. Merging and reversals can change playback and colorable regions.'
  ];
 }
 function attach(container,o){
  const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;},reversed=new Set(),controls=[],api=()=>o.api?.()||globalThis.StudioEditor?.organization;let configuration;
  const workflow=common.attachWorkflow(container,{...o,workflow:{title:'Controlled merge',name:'merge',slug:'fusion',className:'trazos-merge-panel',defaultConfig:DEFAULTS,explanation:'Select two compatible open strokes that are consecutive in the manual sequence. Exact mode preserves geometry. Proximity mode adds only a straight line between endpoints: it neither smooths nor moves curves. Every reversal and application is explicit.',controllerOptions:controllerOptions(()=>[...reversed],()=>JSON.parse(configuration.value)),describeImpact,extraViewEntries:[['originalA','Original stroke A'],['originalB','Original stroke B'],['connector','Highlighted new connector (separate view)']],onRefresh:({busy})=>{for(const control of controls)control.disabled=busy;}}});
  configuration=workflow.settings.querySelector('textarea');
  const section=el('details'),heading=el('summary','Mode, tolerances and explicit orientation'),choices=el('div'),find=el('button','Find merge candidates'),result=el('div'),turnLabel=el('label'),turn=el('input'),modeLabel=el('label'),mode=el('select');
  section.open=true;find.type='button';mode.setAttribute('aria-label','Merge mode');for(const [value,title]of [['exact','Exact (no new geometry)'],['proximity','Proximity (adds a straight line)']]){const option=el('option',title);option.value=value;mode.append(option);}modeLabel.append(el('span','Merge mode '),mode);modeLabel.style.display='block';controls.push(mode,turn,find);
  section.append(heading,modeLabel,el('p','Initial values are starting settings, not universal optimum thresholds. Parameters are not searched automatically.'));
  const numeric=[];
  for(const [key,title,min,max,step]of [
   ['maxGap','Maximum gap (px)',String(Number.MIN_VALUE),null,'any'],
   ['maxTangentAngle','Tangent continuity tolerance (degrees)','0','180','any'],
   ['maxConnectorAngle','Connector direction tolerance (degrees)','0','180','any'],
   ['maxIntersectionChecks','Maximum intersection checks','1',null,'1']
  ]){const label=el('label'),input=el('input');input.type='number';input.min=min;if(max!==null)input.max=max;input.step=step;input.setAttribute('aria-label',title);label.append(el('span',title+' '),input);label.style.display='block';section.append(label);controls.push(input);numeric.push([key,input]);input.addEventListener('input',()=>changeConfig(c=>({...c,[key]:input.value===''?null:Number(input.value)})));}
  turn.type='checkbox';turn.setAttribute('aria-label','Evaluate opaque round join with turn');turnLabel.append(turn,document.createTextNode(' Evaluate opaque round join with turn (coincident endpoints only)'));turnLabel.style.display='block';
  section.append(el('p','Gap must be greater than zero. Angular tolerances range from 0 to 180 degrees and are used only for proximity connections.'),turnLabel,el('p','Turn policy retains its exact scope: it applies to coincident endpoints, including in Proximity mode. Exact tangent continuity is required by default. The alternative requires opaque ink and compatible round caps/joins; review its raster comparison.'),choices,find,result);workflow.panel.insertBefore(section,workflow.settings);
  function syncControls(){try{const c=mergeConfig(JSON.parse(configuration.value));mode.value=c.mode;for(const [key,input]of numeric)input.value=String(c[key]);turn.checked=c.junctionPolicy==='round-opaque-explicit';}catch{ /* Keep the edited value visible; simulation validates before contacting the service. */ }}
  function changeConfig(update){if(workflow.phase==='applying'){syncControls();return;}try{configuration.value=JSON.stringify(update(JSON.parse(configuration.value)));configuration.dispatchEvent(new Event('input',{bubbles:true}));}catch(e){workflow.reset();result.replaceChildren(el('p','Invalid settings: '+e.message));}}
  mode.addEventListener('change',()=>changeConfig(c=>({...c,mode:mode.value})));
  turn.addEventListener('change',()=>changeConfig(c=>withTurnPolicy(c,turn.checked)));
  configuration.addEventListener('input',()=>{syncControls();result.replaceChildren();try{mergeConfig(JSON.parse(configuration.value));}catch(e){result.append(el('p','Invalid settings: '+e.message));}});
  let shown='';
  function refresh(){const ids=o.selection(),key=ids.join('\u0000');if(key!==shown){shown=key;reversed.clear();choices.replaceChildren();for(const id of ids){const label=el('label'),input=el('input');input.type='checkbox';input.value=id;input.addEventListener('change',()=>{if(workflow.phase==='applying'){input.checked=reversed.has(id);return;}input.checked?reversed.add(id):reversed.delete(id);workflow.reset();});label.append(input,document.createTextNode(' Explicitly reverse '+id));label.style.cssText='display:block;overflow-wrap:anywhere';choices.append(label);}result.replaceChildren();workflow.reset();}for(const input of choices.querySelectorAll('input'))input.disabled=workflow.busy;workflow.refresh();}
  find.onclick=async()=>{try{find.disabled=true;const source=api().getDocument(),snapshot=configuration.value;if(source.status!=='ok')throw Error('No document available');const response=await api().findMergeCandidates({...mergeConfig(JSON.parse(snapshot)),maxCandidates:10000,maxChecks:50000});const now=api().getDocument();if(JSON.stringify(source.expected)!==JSON.stringify(now.expected)||snapshot!==configuration.value)throw Error('Document or settings changed; query again.');const report=response.report||response.candidatesReport||response;const all=Array.isArray(report.candidates)?report.candidates:Array.isArray(response.candidates)?response.candidates:[];const selected=new Set(o.selection());const candidates=selected.size===2?all.filter(c=>{const ids=c.ids||c.strokeIds||c.participants?.map(p=>p.id)||[];return ids.length===2&&ids.every(id=>selected.has(id));}):all.slice(0,30);result.replaceChildren(el('p',`${candidates.length} candidates shown${selected.size===2?' for selection':' (maximum 30; select via inspector)'}. Status: ${report.status||response.status}.`));const pre=el('pre',JSON.stringify({...report,candidates},null,2));pre.style.cssText='max-height:300px;overflow:auto;white-space:pre-wrap';result.append(pre);if(!candidates.length)result.append(el('p','No candidate found in the bounded report. Inspect evidence and select two specific strokes; simulation will assess their incompatibilities.'));}catch(e){result.replaceChildren(el('p',e.message));}finally{find.disabled=workflow.busy;}};
  syncControls();refresh();return {refresh,reset:()=>{reversed.clear();shown='';workflow.reset();refresh();},get impact(){return workflow.impact;}};
 }
 return {createController,withTurnPolicy,mergeConfig,describeImpact,attach};
});
