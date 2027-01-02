/* One-shot Node application runtime. No browser, DOM or project-supplied code. */
'use strict';
const E=require('../static/editor-document.js');
const Actions=require('../static/document-actions.js');
const Format=require('../static/project-format.js');
const Organization=require('../static/structured-organization.js');
const Deterministic=require('../herramientas/trazos-deterministas/src/index.js');
const StrokeSelection=require('../static/stroke-selection.js');
const ReferenceCoherence=require('../static/compaction-reference-coherence.js');
const StructuredCompaction=require('../static/structured-compaction.js');
const MaskVisual=require('./mask_visual.cjs');
const ColorVisual=require('./color_visual.cjs');
const ColorEditorCore=require('../static/color-editor-core.js');
const FlatColorRuntime=require('./flat_color_runtime.cjs');
const Visual=require('./visual_runtime.cjs');
const StaticExport=require('./static_export.cjs');
const {createHash,randomUUID}=require('node:crypto');
const {deflateSync}=require('node:zlib');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const clone=E.clone;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const canonical=require('../herramientas/trazos-deterministas/src/canonical.js');
const lock=require('../herramientas/trazos-deterministas/editor-document.lock.json');
const editorSource=readFileSync(resolve(__dirname,'../static/editor-document.js'),'utf8').replace(/\r\n/g,'\n');
if(canonical.sha256(editorSource)!==lock.sha256Lf)throw Object.assign(new Error('EditorDocument no coincide con el lock.'),{code:'DEPENDENCY_MISMATCH'});
const kit=Deterministic.create(E,{origin:'headless',path:lock.path,sha256Lf:lock.sha256Lf,pinned:lock.sha256Lf,matches:true});
globalThis.TrazosDeterministas={canonical,geometry:require('../herramientas/trazos-deterministas/src/geometry.js')};
const fail=(code,message)=>{const e=new Error(message);e.code=code;throw e;};
// Current new-image controls, recorded independently of legacy .trazo fallbacks.
const DEFAULT_OPTIONS={threshold:'90','auto-threshold':false,'ink-mode':'neutral','magenta-sensitivity':'50','neutral-sensitivity':'50',
  'magenta-detector':'classic','magenta-amplitude':'15','magenta-minimum':'20','magenta-luminance-enabled':false,'magenta-luminance':'128',
  preprocessing:'none','suppress-dark-texture':false,'stroke-width':'','outer-width':'',simplify:'3','vector-algorithm':'classic',
  'adaptive-tolerance':'0.6','min-path-length':'0','stroke-order':'proximity',pupils:'trace','color-format':'png',
  'color-fill-under-ink':true,'color-smooth':false,shadows:false,strength:'65',spacing:'6','show-hand':true,'hand-size':'100',
  'animation-microstrokes':'reveal','animation-intro-enabled':true,'animation-intro-duration':'0.5',
  'animation-color-duration':'0.5','animation-final-hold':'2'};
const DEFAULT_UI={view:'mask',settingsTab:'strokes',zoom:1,checker:false,highlight:false,layers:{original:true,strokes:false,color:false,shadows:false}};
function crc32(buffer){let c=0xffffffff;for(const byte of buffer){c^=byte;for(let i=0;i<8;i++)c=c&1?(c>>>1)^0xedb88320:c>>>1;}return (c^0xffffffff)>>>0;}
function chunk(name,data){const header=Buffer.from(name),len=Buffer.alloc(4),crc=Buffer.alloc(4);len.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([header,data])));return Buffer.concat([len,header,data,crc]);}
function blankPng(width,height){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>16000000)fail('INVALID_INPUT','Dimensiones fuera de contrato.');
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=6;
  const raw=Buffer.alloc((width*4+1)*height);return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function freshProject(source){
  const [width,height]=Format.dimensions(Format.bytes(source.data,Format.MAX_SOURCE,'Imagen inválida.'),source.type);
  const project=baseProject(source);project.editor={version:1,title:source.name.slice(0,120),mode:'mask',document:E.create(width,height),maskApplied:[],sourceStrokes:null,appliedOptions:'',versions:[]};
  Format.validate(project);return project;
}
function baseProject(source){return {format:'trazo-studio',version:1,source,options:clone(DEFAULT_OPTIONS),result:null,colorEditor:null,ui:clone(DEFAULT_UI)};}
function open(project,ownedInput=false){
  const dims=Format.validate(project),p=ownedInput?project:clone(project);
  const document=p.editor?.document||E.create(dims.width,dims.height);
  ReferenceCoherence.validateArchive(p.editor?.compactionArchive||[],E);
  if(p.flatColor){
    if(!p.editor)fail('INVALID_PROJECT','La transferencia de color necesita EditorDocument.');
    if(p.flatColor.sketchHash!==createHash('sha256').update(Buffer.from(p.source.data,'base64')).digest('hex')||
      !p.flatColor.records||!p.flatColor.records[p.flatColor.current])fail('INVALID_PROJECT','La fuente de Flat Color Workspace no corresponde al proyecto.');
    for(const ref of [document.flatColorSnapshot,...(p.editor.versions||[]).map(v=>v.document.flatColorSnapshot)])
      if(ref&&!Object.hasOwn(p.flatColor.records,ref.id))fail('INVALID_PROJECT','Falta una revisión de Flat Color Workspace.');
  }else if(document.flatColorSnapshot)fail('INVALID_PROJECT','Faltan los datos de Flat Color Workspace.');
  if(p.colorEditor){const applied=ColorEditorCore.apply(Buffer.from(p.colorEditor.svg,'base64').toString('utf8'),p.colorEditor.colors||{},p.colorEditor.regions||[]);
    if(applied.unresolved)fail('INVALID_PROJECT','Una región cromática guardada no existe.');}
  return {documentId:randomUUID(),revision:0,project:p,history:E.history(document)};
}
function sync(state){
  if(state.project.editor)state.project.editor.document=clone(state.history.present);
  if(state.project.result){state.project.result.files['trazos.svg'].data=Buffer.from(Actions.toSvg(state.history.present),'utf8').toString('base64');state.project.result.paths=state.history.present.strokes.length;}
}
function identity(state){return {document_id:state.documentId,revision:state.revision,fingerprint:canonical.fingerprint(state.history.present).value,project_fingerprint:hash(state.project),can_undo:state.history.past.length>0,can_redo:state.history.future.length>0};}
function coherence(state){return ReferenceCoherence.create(E,{get:()=>state.project.editor?.compaction||null,
  getArchive:()=>state.project.editor?.compactionArchive||[],set:(reference,archive)=>{if(!state.project.editor)fail('UNAVAILABLE','Falta EditorDocument persistido.');
    if(reference)state.project.editor.compaction=clone(reference);else delete state.project.editor.compaction;
    if(archive.length)state.project.editor.compactionArchive=clone(archive);else delete state.project.editor.compactionArchive;}});}
function referenceStatus(state){return {active:state.project.editor?.compaction?.id||null,archived:state.project.editor?.compactionArchive?.length||0,
  transition:state.referenceTransition||null};}
const MASK_KEYS={'threshold':'threshold','auto_threshold':'auto-threshold','ink_mode':'ink-mode','magenta_sensitivity':'magenta-sensitivity',
  'neutral_sensitivity':'neutral-sensitivity','magenta_detector':'magenta-detector','magenta_amplitude':'magenta-amplitude',
  'magenta_minimum':'magenta-minimum','magenta_luminance':'magenta-luminance','preprocessing':'preprocessing',
  'suppress_dark_texture':'suppress-dark-texture','pupils':'pupils'};
const PROJECT_FIELDS=['threshold','auto-threshold','ink-mode','magenta-sensitivity','neutral-sensitivity','magenta-detector',
  'magenta-amplitude','magenta-minimum','magenta-luminance-enabled','magenta-luminance','preprocessing','suppress-dark-texture',
  'stroke-width','outer-width','simplify','vector-algorithm','adaptive-tolerance','min-path-length','stroke-order','pupils',
  'color-format','color-fill-under-ink','color-smooth','shadows','strength','spacing'];
function appliedOptionsKey(options){return JSON.stringify(Object.fromEntries(PROJECT_FIELDS.filter(key=>
  options['vector-algorithm']==='adaptive_bezier'||!['vector-algorithm','adaptive-tolerance'].includes(key))
  .map(key=>[key,options[key]])));}
function maskConfig(state){
  if(state.history.present.maskConfiguration)return clone(state.history.present.maskConfiguration);
  const o=state.project.options||{},number=(key,fallback)=>Number(o[key]??fallback);
  return {threshold:o['auto-threshold']?null:number('threshold',90),ink_mode:o['ink-mode']||'neutral',
    magenta_sensitivity:number('magenta-sensitivity',50),neutral_sensitivity:number('neutral-sensitivity',50),
    magenta_detector:o['magenta-detector']||'classic',magenta_amplitude:number('magenta-amplitude',15),
    magenta_minimum:number('magenta-minimum',20),magenta_luminance:o['magenta-luminance-enabled']?number('magenta-luminance',128):null,
    preprocessing:o.preprocessing||'none',suppress_dark_texture:Boolean(o['suppress-dark-texture']),pupils:o.pupils||'trace'};
}
function setMaskOptions(state,config){const o=state.project.options;
  for(const [key,field] of Object.entries(MASK_KEYS)){
    if(key==='auto_threshold')continue;
    if(key==='threshold'){o[field]=String(config.threshold??90);o['auto-threshold']=config.threshold===null;}
    else if(key==='magenta_luminance'){o[field]=String(config.magenta_luminance??128);o['magenta-luminance-enabled']=config.magenta_luminance!==null;}
    else o[field]=typeof config[key]==='number'?String(config[key]):config[key];
  }
}
// Copy JSON containers while safely sharing immutable scalar strings. Unlike a
// stringify/parse clone this does not allocate another encoded copy of layers.
function snapshotCopy(value){
  if(Array.isArray(value))return value.map(snapshotCopy);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,snapshotCopy(v)]));
  return value;
}
function maskSnapshot(state,kind='full'){
  const p=state.project;
  if(kind==='mask')return {kind,options:clone(p.options),preparation:clone(p.editor?.maskPreparation||null),preparationPresent:Object.hasOwn(p.editor||{},'maskPreparation')};
  if(kind==='flat')return {kind,flatColor:snapshotCopy(p.flatColor||null)};
  if(kind==='groups')return {kind,colorEditor:clone(p.colorEditor)};
  return {options:clone(state.project.options),preparation:clone(state.project.editor?.maskPreparation||null),
  preparationPresent:Object.hasOwn(state.project.editor||{},'maskPreparation'),
  result:snapshotCopy(state.project.result),sourceStrokes:state.project.editor?.sourceStrokes??null,
  maskApplied:clone(state.project.editor?.maskApplied||[]),appliedOptions:state.project.editor?.appliedOptions??'',mode:state.project.editor?.mode??'mask',
  colorEditor:clone(state.project.colorEditor),flatColor:snapshotCopy(state.project.flatColor||null),videoExport:clone(state.project.videoExport||null)};}
function restoreMaskSnapshot(state,snapshot){if(!snapshot)return;const p=state.project;
  if(snapshot.kind==='flat'){if(snapshot.flatColor)p.flatColor=snapshotCopy(snapshot.flatColor);else delete p.flatColor;return;}
  if(snapshot.kind==='groups'){p.colorEditor=clone(snapshot.colorEditor);return;}
  if(snapshot.kind==='mask'){
    p.options=clone(snapshot.options);
    if(snapshot.preparationPresent)p.editor.maskPreparation=clone(snapshot.preparation);else delete p.editor.maskPreparation;
    return;
  }
  p.options=clone(snapshot.options);
  if(snapshot.preparationPresent)p.editor.maskPreparation=clone(snapshot.preparation);else delete p.editor.maskPreparation;
  p.result=snapshotCopy(snapshot.result);p.editor.sourceStrokes=snapshot.sourceStrokes;p.editor.maskApplied=clone(snapshot.maskApplied);
  p.editor.appliedOptions=snapshot.appliedOptions;p.editor.mode=snapshot.mode;p.ui.view=p.result?'result':'mask';
  p.colorEditor=clone(snapshot.colorEditor);if(snapshot.flatColor)p.flatColor=snapshotCopy(snapshot.flatColor);else delete p.flatColor;
  if(snapshot.videoExport)p.videoExport=clone(snapshot.videoExport);else delete p.videoExport;}
// A visual configuration changes only options/videoExport. Unchanged assets stay
// in the project; putting them in each history entry duplicates their bytes on
// every Python/Node round trip even if references were shared inside one worker.
function visualSnapshot(state){const p=state.project;return {options:clone(p.options),
  videoExportPresent:Object.hasOwn(p,'videoExport'),videoExport:clone(p.videoExport??null)};}
function restoreVisualSnapshot(state,snapshot){const p=state.project;p.options=clone(snapshot.options);
  if(snapshot.videoExportPresent)p.videoExport=clone(snapshot.videoExport);else delete p.videoExport;}
function maskStatus(state){const config=maskConfig(state),edits=state.history.present.maskEdits,p=state.project,accepted=p.editor?.maskPreparation||null;
  const current=Boolean(accepted&&hash(config)===hash(accepted.configuration)&&hash(edits)===hash(accepted.edits)&&
    accepted.sourceSha256===createHash('sha256').update(Buffer.from(p.source.data,'base64')).digest('hex'));
  return {identity:identity(state),configuration:config,edits:clone(edits),source:{name:p.source.name,type:p.source.type,
    sha256:createHash('sha256').update(Buffer.from(p.source.data,'base64')).digest('hex')},accepted:{available:Boolean(accepted),current,
    id:accepted?.id||null,detector:accepted?.configuration?.magenta_detector||null},
    extraction:{available:Boolean(p.result),stale:Boolean(p.result&&(hash(config)!==hash((p.result.mask_configuration&&{
      threshold:p.result.mask_configuration.threshold_requested,ink_mode:p.result.mask_configuration.ink_mode,
      magenta_sensitivity:p.result.mask_configuration.magenta_sensitivity,neutral_sensitivity:p.result.mask_configuration.neutral_sensitivity,
      magenta_detector:p.result.mask_configuration.magenta_detector,magenta_amplitude:p.result.mask_configuration.magenta_amplitude,
      magenta_minimum:p.result.mask_configuration.magenta_minimum,magenta_luminance:p.result.mask_configuration.magenta_luminance,
      preprocessing:p.result.mask_configuration.preprocessing,suppress_dark_texture:p.result.mask_configuration.suppress_dark_texture,
      pupils:p.result.mask_configuration.pupils})||null)||hash(edits)!==hash(p.editor?.maskApplied||[])))},
    simulations:Object.keys(state.maskOperational?.simulations||{}),reference:referenceStatus(state)};
}
function maskResources(state){const memory=process.memoryUsage();return {serializedStateBytes:Buffer.byteLength(JSON.stringify(state)),
  rssBytes:memory.rss,heapUsedBytes:memory.heapUsed,canvasBackend:'@napi-rs/canvas'};}
function maskAction(state,request){const action=request.action,body=request.body||{};
  if(action==='mask_context')return {result:{...maskStatus(state),sourceData:state.project.source.data,sourceType:state.project.source.type,
    inkSource:state.project.inkSource||null,processingSource:FlatColorRuntime.processingSource(state.project),projectOptions:clone(state.project.options)}};
  if(action==='mask_status')return {result:maskStatus(state)};
  if(action==='mask_list')return {result:{identity:identity(state),simulations:Object.values(state.maskOperational?.simulations||{}).map(sim=>({
    id:sim.id,expected:sim.expected,configuration:sim.configuration,edits:sim.edits,diagnostics:sim.diagnostics,
    timings:sim.timings,sourceSha256:sim.sourceSha256,dimensions:{width:sim.masks.structural_effective.width,
      height:sim.masks.structural_effective.height},current:hash(sim.expected)===hash({document_id:state.documentId,
      revision:state.revision,fingerprint:identity(state).fingerprint})}))}};
  if(action==='mask_discard'){
    expected(state,body.expected);const simulations=state.maskOperational?.simulations||{};
    if(!simulations[body.simulationId])fail('SIMULATION_NOT_FOUND','La alternativa no existe.');
    delete simulations[body.simulationId];return {state,result:{identity:identity(state),discarded:body.simulationId,
      remaining:Object.keys(simulations)}};
  }
  if(action==='mask_register'){
    expected(state,body.expected);if(body.sourceSha256!==maskStatus(state).source.sha256)fail('STALE_SOURCE','La imagen fuente cambiÃ³.');
    const operational=state.maskOperational??={simulations:{},receipts:{}};
    if(Object.keys(operational.simulations).length>=4)fail('SIMULATION_LIMIT','Conserva como mÃ¡ximo cuatro alternativas por sesiÃ³n.');
    if(Buffer.byteLength(JSON.stringify(body.masks))>64*1024*1024)fail('MASK_TOO_LARGE','Las evidencias superan 64 MB.');
    const id=randomUUID();operational.simulations[id]={id,expected:clone(body.expected),sourceSha256:body.sourceSha256,
      configuration:clone(body.configuration),edits:clone(body.edits),masks:clone(body.masks),diagnostics:clone(body.diagnostics),
      timings:clone(body.timings)};
    const artifactSha256={};
    for(const [key,value] of Object.entries(body.masks))if(value.png)artifactSha256[key]=createHash('sha256').update(Buffer.from(value.png,'base64')).digest('hex');
    return {state,result:{...maskStatus(state),simulation:{id,expected:body.expected,configuration:body.configuration,edits:body.edits,
      diagnostics:body.diagnostics,timings:body.timings,dimensions:body.dimensions,
      artifactSha256},runtime:maskResources(state)}};
  }
  if(action==='mask_visual'){
    const sim=body.simulationId==='accepted'?state.project.editor?.maskPreparation:state.maskOperational?.simulations?.[body.simulationId];
    if(!sim)fail('SIMULATION_NOT_FOUND','La mÃ¡scara solicitada no existe.');
    const other=body.compareWith?state.maskOperational?.simulations?.[body.compareWith]:null;
    if(body.compareWith&&!other)fail('SIMULATION_NOT_FOUND','La alternativa de comparaciÃ³n no existe.');
    if(other&&other.sourceSha256!==sim.sourceSha256)fail('SOURCE_MISMATCH','Las mÃ¡scaras pertenecen a distintas fuentes.');
    const current=body.simulationId==='accepted'?maskStatus(state).accepted.current:hash(sim.expected)===hash({
      document_id:state.documentId,revision:state.revision,fingerprint:identity(state).fingerprint});
    return {result:{identity:identity(state),simulationId:sim.id,sourceSha256:sim.sourceSha256,current,
      visual:MaskVisual.render(state.project.source,sim,other,body)}};
  }
  if(action==='mask_apply'){
    if(!state.project.editor)fail('UNAVAILABLE','El proyecto heredado no contiene EditorDocument persistido.');
    const ops=state.maskOperational??={simulations:{},receipts:{}};const id=body.requestId,requestHash=hash(body);
    const prior=ops.receipts[id];if(prior){if(prior.requestHash!==requestHash)fail('REQUEST_CONFLICT','El identificador ya pertenece a otra operaciÃ³n.');return {result:prior.response};}
    expected(state,body.expected);const sim=ops.simulations[body.simulationId];if(!sim)fail('SIMULATION_NOT_FOUND','Simula la mÃ¡scara antes de aplicarla.');
    if(hash(sim.expected)!==hash(body.expected)||sim.sourceSha256!==maskStatus(state).source.sha256)fail('STALE_SIMULATION','La propuesta ya no estÃ¡ vigente.');
    const before=identity(state),snapshot=maskSnapshot(state,'mask'),next=clone(state.history.present);
    next.maskEdits=clone(sim.edits);next.maskConfiguration=clone(sim.configuration);next.maskSelectionId=sim.id;
    const transition=coherence(state).commit(state.history,'Aplicar mÃ¡scara',next);
    if(transition.changed){state.history.past.at(-1).maskSnapshot=snapshot;state.revision++;state.referenceTransition=transition;sync(state);}
    setMaskOptions(state,sim.configuration);state.project.editor.maskPreparation=clone(sim);delete state.project.editor.maskPreparation.expected;
    const response={...maskStatus(state),receipt:{...receipt(state,'mask_apply',transition.changed||hash(snapshot.options)!==hash(state.project.options),before),
      reference:referenceStatus(state),extractionRegenerated:false}};
    ops.receipts[id]={requestHash,response:clone(response)};state.compactionOperational=null;state.compactionCalculation=null;
    return {state,result:response};
  }
  if(action==='mask_generation_preflight'){
    if(!state.project.editor)fail('UNAVAILABLE','El proyecto heredado no contiene EditorDocument persistido.');
    const ops=state.maskOperational??={simulations:{},receipts:{}};const id=body.requestId;
    const requestHash=hash({requestId:id,expected:body.expected,simulationId:body.simulationId,options:body.options});
    const prior=ops.receipts[id];if(prior){if(prior.requestHash!==requestHash)fail('REQUEST_CONFLICT','El identificador ya pertenece a otra operación.');
      return {result:{replayed:true,response:prior.response}};}
    expected(state,body.expected);const accepted=state.project.editor?.maskPreparation;
    if(!accepted||accepted.id!==body.simulationId||!maskStatus(state).accepted.current)fail('MASK_NOT_CURRENT','Acepta una máscara vigente antes de generar recorridos.');
    return {result:{replayed:false}};
  }
  if(action==='mask_generate')return (async()=>{
    if(!state.project.editor)fail('UNAVAILABLE','El proyecto heredado no contiene EditorDocument persistido.');
    const ops=state.maskOperational??={simulations:{},receipts:{}};const id=body.requestId,requestHash=hash({requestId:id,expected:body.expected,simulationId:body.simulationId,options:body.options});
    const prior=ops.receipts[id];if(prior){if(prior.requestHash!==requestHash)fail('REQUEST_CONFLICT','El identificador ya pertenece a otra operaciÃ³n.');return {result:prior.response};}
    expected(state,body.expected);const accepted=state.project.editor?.maskPreparation;
    if(!accepted||accepted.id!==body.simulationId||!maskStatus(state).accepted.current)fail('MASK_NOT_CURRENT','Acepta una mÃ¡scara vigente antes de generar recorridos.');
    const before=identity(state),snapshot=maskSnapshot(state),next=E.create(state.history.present.width,state.history.present.height);
    const generatedColor=await FlatColorRuntime.generated(state.project);
    if(generatedColor)next.flatColorSnapshot=generatedColor.snapshot;
    next.maskEdits=clone(state.history.present.maskEdits);next.maskConfiguration=clone(maskConfig(state));next.maskSelectionId=accepted.id;
    next.generationId=randomUUID();
    next.strokes=body.strokes.map((s,i)=>({id:s.id||`stroke-${String(i+1).padStart(4,'0')}`,d:E.normalizePath(s.d),
      width:Number(s.width),color:s.color||'#000000',outer:Boolean(s.outer),zone:null,pass:'detail',exterior:false,zonePinned:false,passPinned:false}));
    E.validate(next);if(next.strokes.length!==body.result.paths)fail('INVALID_RESULT','El SVG y el resultado del motor no coinciden.');
    const transition=coherence(state).commit(state.history,'Generar capas',next);
    if(!transition.changed)fail('UNCHANGED_RESULT','La extracciÃ³n no produjo cambios documentales.');
    state.history.past.at(-1).maskSnapshot=snapshot;state.project.result=clone(body.result);
    state.project.colorEditor=null;
    if(generatedColor)state.project.flatColor=generatedColor.saved;
    state.project.editor.sourceStrokes=body.result.files['trazos.svg'].data;state.project.editor.maskApplied=clone(next.maskEdits);
    state.project.editor.appliedOptions=appliedOptionsKey(body.options);state.project.editor.mode='traces';state.project.ui.view='result';
    state.revision++;state.referenceTransition=transition;sync(state);Format.validate(state.project);
    state.compactionOperational=null;state.compactionCalculation=null;
    const response={identity:identity(state),receipt:{...receipt(state,'mask_generate',true,before),reference:referenceStatus(state)},
      paths:next.strokes.length,impact:{replacedStrokes:snapshot.result?.paths||0,newStrokes:next.strokes.length,
        organizationReset:true,colorReplaced:true,compaction:transition.referenceAction},timings:body.result.timings_ms,
      runtime:maskResources(state)};
    ops.receipts[id]={requestHash,response:clone(response)};return {state,result:response};
  })();
  fail('UNKNOWN_OPERATION','OperaciÃ³n de mÃ¡scara desconocida.');
}
function organization(state){
  state.organization??={records:[],selection:[],simulations:{},diagnosticReport:null};
  const operational=state.organization;
  const adapter={read:()=>state.history.present,scope:()=>state.history,documentId:()=>state.documentId,revision:()=>state.revision,
    available:()=>Boolean(state.project.editor&&state.history.present.strokes.length),
    commit:(next,label)=>{const result=coherence(state).commit(state.history,label,next);if(result.changed){state.referenceTransition=result;state.revision++;sync(state);
      state.compactionOperational=null;state.compactionCalculation=null;}return result.changed;},
    referencePlan:(before,next)=>coherence(state).plan(state.history,next),referenceStatus:()=>referenceStatus(state),
    afterCommit:()=>{},selection:()=>[...operational.selection],select:ids=>{operational.selection=[...ids];},
    historyInfo:()=>({past:state.history.past.length,future:state.history.future.length,limit:state.history.limit})};
  const facade=Organization.create(E,kit,adapter,state.documentId,operational);
  return {facade,operational,save:()=>{const snapshot=facade.operationalState();operational.records=snapshot.records;operational.diagnosticReport=snapshot.diagnosticReport;}};
}
function organizationAction(state,request){
  const {facade,operational,save}=organization(state),action=request.action;
  const count=()=>({identity:identity(state),selection:[...operational.selection]});
  const rejected=(id,code,message)=>({state,result:{...count(),response:{status:'rejected',requestId:id||null,errors:[{code,message}],warnings:[],historyEntries:0}}});
  if(action==='organization_inspect'){
    const response=facade.inspect();if(response.status!=='ok')return {state,result:{...count(),response}};
    const {offset=0,limit=100,include_path=false}=request;
    const inventory=response.inventory;const strokes=inventory.strokes.slice(offset,offset+limit).map(s=>include_path?s:({...s,d:undefined}));
    return {state,result:{...count(),expected:response.expected,inventory:{...inventory,strokes},pagination:{offset,limit,total:inventory.strokes.length}}};
  }
  if(action==='organization_query'){
    const response=facade.query(request.criteria||{});
    if(response.status!=='ok')return {state,result:{...count(),response}};
    const ids=response.ids,offset=request.offset||0,limit=request.limit||100;
    return {state,result:{...count(),expected:response.expected,ids:ids.slice(offset,offset+limit),pagination:{offset,limit,total:ids.length}}};
  }
  if(action==='organization_select'){
    const expected=request.expected;const query=facade.query(request.criteria||{});
    if(query.status!=='ok')return {state,result:{...count(),response:query}};
    if(JSON.stringify(query.expected)!==JSON.stringify(expected))return {state,result:{...count(),response:facade.select({expected,ids:[]})}};
    let ids=query.ids;const byId=new Map(query.inventory.strokes.map(s=>[s.id,s]));
    if(request.region){const [x0,y0,x1,y1]=request.region;ids=ids.filter(id=>{const b=byId.get(id)?.geometry?.bounds;return b&&b[0]<=x1&&b[2]>=x0&&b[1]<=y1&&b[3]>=y0;});}
    if(request.polygon){
      if(!StrokeSelection.validPolygon(request.polygon))fail('INVALID_INPUT','El polígono de selección no es válido.');
      const geometry=ids.map(id=>({id,points:kit.geometry.walker(byId.get(id).d,2).points}));
      const hits=new Set(StrokeSelection.select(geometry,request.polygon,request.criterion||'majority'));ids=ids.filter(id=>hits.has(id));
    }
    const response=facade.select({expected,ids});return {state,result:{...count(),response}};
  }
  if(action==='organization_simulate'){
    if(operational.simulations[request.proposal?.requestId]?.kind)return rejected(request.proposal.requestId,'REQUEST_CONFLICT','El identificador ya pertenece a una propuesta de reparación.');
    const response=facade.simulateOrganization(request.proposal);
    if(response.status==='simulated')operational.simulations[request.proposal.requestId]=response;
    return {state,result:{...count(),response:{...response,application:{available:true,reason:null}}}};
  }
  if(action==='organization_apply'){
    if(operational.simulations[request.proposal?.requestId]?.kind)return rejected(request.proposal.requestId,'REQUEST_CONFLICT','El identificador ya pertenece a una propuesta de reparación.');
    const response=facade.applyOrganization(request.proposal);save();
    return {state,result:{...count(),response:{...response,reference:referenceStatus(state)}}};
  }
  if(action==='organization_merge_candidates')return {state,result:{...count(),response:facade.findMergeCandidates(request.config||{})}};
  if(['organization_delete_simulate','organization_delete_apply','organization_merge_simulate','organization_merge_apply'].includes(action)){
    const proposal=request.proposal,merge=action.includes('_merge_'),apply=action.endsWith('_apply');
    const kind=merge?'mergeStrokes':'deleteStrokes',id=proposal?.requestId;
    if(!proposal||typeof id!=='string'||!id)return rejected(id,'INVALID_INPUT','Falta un identificador de propuesta.');
    const prior=operational.simulations[id];
    if(prior&&prior.kind!==kind)return rejected(id,'REQUEST_CONFLICT','El identificador ya pertenece a otra operación.');
    if(prior&&!kit.canonical.equal(prior.proposal,proposal))return rejected(id,'REQUEST_CONFLICT','El identificador ya corresponde a otra propuesta.');
    if(!apply&&proposal.findingIds?.length){
      const diagnostic=operational.diagnosticReport;
      if(!diagnostic||!kit.canonical.equal(diagnostic.expected,proposal.expected)||proposal.findingIds.some(id=>!diagnostic.report.findings.some(f=>f.id===id)))
        return rejected(id,'FINDING_NOT_CURRENT','Los hallazgos indicados deben existir en un diagnóstico vigente del mismo documento.');
    }
    if(apply&&(!prior||prior.status!=='simulated'))return rejected(id,'SIMULATION_REQUIRED','Simula esta propuesta antes de aplicarla.');
    const official={requestId:id,expected:proposal.expected,ids:proposal.ids,config:proposal.config||{},...(merge?{reverseIds:proposal.reverseIds||[]}:{})};
    if(!apply)delete official.requestId;
    const method=merge?(apply?'mergeStrokes':'simulateMergeStrokes'):(apply?'deleteStrokes':'simulateDeleteStrokes');
    return facade[method](official).then(response=>{
      if(!apply&&response.status==='simulated')operational.simulations[id]={status:'simulated',kind,requestId:id,proposal:clone(proposal),afterFingerprint:response.afterFingerprint,
        integrity:clone(response.integrity),impact:{status:response.impact?.status,coverage:response.impact?.coverage,sequence:response.impact?.sequence,
          references:response.impact?.references,geometry:response.impact?.geometry,connectorCoverage:response.impact?.connectorCoverage}};
      if(apply)save();
      return {state,result:{...count(),response:{...response,requestId:id,reason:proposal.reason,findingIds:proposal.findingIds||[],
        visualVerification:'NOT_VERIFIED',
        reference:apply?referenceStatus(state):undefined,
        application:!apply?(merge&&response.status!=='simulated'?{available:false,reason:'MERGE_REJECTED'}:{available:true,reason:null}):undefined}}};
    });
  }
  if(action==='organization_request')return {state,result:{...count(),response:facade.getRequestStatus(request.request_id),simulation:operational.simulations[request.request_id]||null}};
  if(action==='organization_diagnose')return facade.diagnose(request.config||{},{maxMs:request.max_ms||2000}).then(response=>{save();return {state,result:{...count(),response:diagnosticCoverage(response)}};});
  if(action==='organization_diagnostic_results')return {state,result:{...count(),response:diagnosticCoverage(facade.diagnosticResults(request.criteria||{}))}};
  if(action==='organization_diagnostic_evidence')return {state,result:{...count(),response:diagnosticCoverage(facade.diagnosticEvidence(request.finding_id))}};
  if(action==='organization_compare_geometry')return {state,result:{...count(),response:facade.compareGeometry(request.comparison)}};
  if(action==='organization_reconcile')return {state,result:{...count(),response:facade.reconcile(request.receipt)}};
  fail('UNKNOWN_OPERATION','Operación de organización desconocida.');
}
function diagnosticCoverage(response){
  const source=response.report||response.evidence;
  if(response.status!=='ok'||!source)return response;
  return {...response,coverage:{status:source.status,complete:source.status==='complete',certification:'NOT_VERIFIED'}};
}
function colorStatus(state){
  const p=state.project,sourceSha256=createHash('sha256').update(Buffer.from(p.source.data,'base64')).digest('hex');
  const edited=FlatColorRuntime.processingSource(p),record=p.flatColor?.records?.[p.flatColor.current]||null;
  const extraction=maskStatus(state).extraction,flatPending=Boolean(edited&&record?.sourceKey!==record?.generatedKey);
  let appliedOptions=null;
  try{appliedOptions=JSON.parse(p.editor?.appliedOptions||'null');}catch{}
  const colorKeys=['color-format','color-fill-under-ink','color-smooth','shadows','strength','spacing'];
  const colorLayersStale=p.result&&!appliedOptions?null:Boolean(p.result&&appliedOptions&&colorKeys.some(key=>
    Object.hasOwn(appliedOptions,key)&&String(appliedOptions[key])!==String(p.options[key])));
  const files=p.result?.files||{},layers={};
  for(const [name,file] of Object.entries(files)){
    const bytes=Buffer.from(file.data,'base64');
    layers[name]={available:true,mime:file.mime,
      transparency:name==='color.svg'?'svg_alpha':name==='color.png'&&bytes.length>25&&[4,6].includes(bytes[25])?'png_alpha':
        name.startsWith('color.')?'unknown':'not_applicable',
      sha256:createHash('sha256').update(bytes).digest('hex'),
      current:!extraction.stale&&(name==='trazos.svg'?true:flatPending?false:colorLayersStale===null?null:!colorLayersStale)};
  }
  if(p.colorEditor)layers['color-simplificado.svg']={available:true,sha256:createHash('sha256').update(Buffer.from(p.colorEditor.svg,'base64')).digest('hex'),
    current:extraction.stale||flatPending?false:colorLayersStale===null?null:!colorLayersStale,
    inset:p.colorEditor.inset,edits:Object.keys(p.colorEditor.colors||{}).length+(p.colorEditor.regions||[]).length};
  return {identity:identity(state),source:{name:p.source.name,type:p.source.type,sha256:sourceSha256,width:state.history.present.width,height:state.history.present.height},
    configuration:{selected:{fill_under_ink:Boolean(p.options['color-fill-under-ink']),smooth:Boolean(p.options['color-smooth']),format:p.options['color-format']||'png',
      shadows:Boolean(p.options.shadows),shadow_strength:Number(p.options.strength),shadow_spacing:Number(p.options.spacing)},
      applied:appliedOptions?{fill_under_ink:Boolean(appliedOptions['color-fill-under-ink']),smooth:Boolean(appliedOptions['color-smooth']),
        format:appliedOptions['color-format'],shadows:Boolean(appliedOptions.shadows),shadow_strength:Number(appliedOptions.strength),
        shadow_spacing:Number(appliedOptions.spacing)}:p.result?.color_group_options||null},editedSource:edited?{sha256:edited.sha256,name:edited.name,generated:!flatPending}:null,
    flatColor:p.flatColor?{present:true,referenceSha256:record?.referenceId?p.flatColor.assets[record.referenceId]?.sha256:null,
      applied:record?.appliedId||null,proposal:record?.state?.proposalId||null,pending:flatPending,
      options:clone(record?.options||{}),barriers:clone(record?.state?.barriers||[]),
      decisions:clone(record?.state?.decisions||{}),sourceKey:record?.sourceKey||null,generatedKey:record?.generatedKey||null}:null,
    colorEditor:p.colorEditor?{inset:p.colorEditor.inset,colors:clone(p.colorEditor.colors||{}),regions:clone(p.colorEditor.regions||[]),
      showStrokes:p.colorEditor.showStrokes,above:p.colorEditor.above}:null,
    extractionStale:extraction.stale,colorLayersStale,available:Boolean(p.result),layers,selectedSimulationId:state.colorOperational?.selected||null,
    simulations:Object.values(state.colorOperational?.simulations||{}).map(s=>({id:s.id,kind:s.kind,current:hash(s.expected)===hash({document_id:state.documentId,revision:state.revision,fingerprint:identity(state).fingerprint}),
      calculationMs:s.computed.calculation_ms})),reference:referenceStatus(state)};
}
function colorContext(state){const status=colorStatus(state);return {...status,source:clone(state.project.source),
  processingSource:FlatColorRuntime.processingSource(state.project),maskApplied:clone(state.project.editor?.maskApplied||[]),
  configuration:maskConfig(state),resultOptions:clone(state.project.result?.color_group_options||null),hasResult:Boolean(state.project.result)};}
function acceptedColor(state){
  const p=state.project;
  if(p.colorEditor)return {id:'accepted',kind:'groups',configuration:{colors:p.colorEditor.colors||{},regions:p.colorEditor.regions||[]},
    computed:{actual:p.result?.files?.['color.svg']?.data||p.colorEditor.svg,simplified:p.colorEditor.svg}};
  const saved=p.flatColor,record=saved?.records?.[saved.current],applied=saved?.assets?.[record?.appliedId];
  if(applied){const proposal=saved.proposals[record.state.proposalId],reference=saved.assets[record.referenceId];
    return {id:'accepted',kind:'transfer',reference:{data:reference.base64},computed:{proposal,
      render:{composite_png:applied.base64,fills_png:record.sourceKey===record.generatedKey?p.result?.color_export_png||null:null}}};}
  if(p.result&&(p.result.files?.['color.png']||p.result.files?.['color.svg']))
    return {id:'accepted',kind:'layers',configuration:p.result.color_group_options||{},computed:{}};
  return null;
}
async function colorAction(state,request){
  const action=request.action,body=request.body||{},ops=state.colorOperational??={simulations:{},receipts:{}};
  if(action==='color_context')return {result:colorContext(state)};
  if(action==='color_status')return {result:colorStatus(state)};
  if(action==='color_configure'){
    if(!state.project.editor)fail('UNAVAILABLE','Falta EditorDocument persistido.');
    const prior=ops.receipts[body.request_id],requestHash=hash(body);
    if(prior){if(prior.requestHash!==requestHash)fail('REQUEST_CONFLICT','El identificador ya pertenece a otra operación.');return {result:prior.response};}
    expected(state,body.expected);
    const fields={color_format:'color-format',fill_under_ink:'color-fill-under-ink',smooth:'color-smooth',
      shadows:'shadows',shadow_strength:'strength',shadow_spacing:'spacing'};
    const changes=Object.entries(fields).filter(([field,key])=>Object.hasOwn(body,field)&&String(body[field])!==String(state.project.options[key]));
    if(!Object.keys(fields).some(field=>Object.hasOwn(body,field)))fail('INVALID_INPUT','Indica al menos un ajuste de color.');
    const before=identity(state),snapshot=maskSnapshot(state);
    if(changes.length){
      const next=clone(state.history.present);next.colorConfigurationRevisionId=randomUUID();
      const transition=coherence(state).commit(state.history,'Configurar color',next);
      if(!transition.changed)fail('UNCHANGED_RESULT','No se registraron los ajustes de color.');
      state.history.past.at(-1).maskSnapshot=snapshot;
      for(const [field,key] of changes)state.project.options[key]=['strength','spacing'].includes(key)?String(body[field]):body[field];
      state.revision++;state.referenceTransition=transition;sync(state);Format.validate(state.project);
    }
    const response={...colorStatus(state),receipt:{...receipt(state,'color_configure',changes.length>0,before),
      reference:referenceStatus(state),regenerationRequired:changes.length>0&&Boolean(state.project.result)}};
    ops.receipts[body.request_id]={requestHash,response:clone(response)};return {state,result:response};
  }
  if(action==='color_list')return {result:{identity:identity(state),simulations:colorStatus(state).simulations}};
  if(action==='color_get'){
    const sim=ops.simulations[body.simulationId];if(!sim)fail('SIMULATION_NOT_FOUND','La alternativa cromática no existe.');
    return {result:{identity:identity(state),simulation:{id:sim.id,kind:sim.kind,expected:sim.expected,
      current:hash(sim.expected)===hash({document_id:state.documentId,revision:state.revision,fingerprint:identity(state).fingerprint}),
      configuration:sim.configuration||sim.computed.options,calculationMs:sim.computed.calculation_ms,
      palette:sim.kind==='groups'?sim.palette:null,
      proposal:sim.kind==='transfer'?{hash:sim.computed.proposal.proposal_hash,regions:sim.computed.proposal.regions,
        assignments:sim.computed.proposal.assignments,report:sim.computed.render.report}:null}}};
  }
  if(action==='color_select'){
    expected(state,body.expected);if(!ops.simulations[body.simulationId])fail('SIMULATION_NOT_FOUND','La alternativa cromática no existe.');
    ops.selected=body.simulationId;return {state,result:{identity:identity(state),selected:body.simulationId}};
  }
  if(action==='color_register'){
    expected(state,body.expected);if(Object.keys(ops.simulations).length>=4)fail('SIMULATION_LIMIT','Conserva como máximo cuatro alternativas cromáticas.');
    if(!['groups','transfer'].includes(body.kind)||Buffer.byteLength(JSON.stringify(body.computed))>64*1024*1024)fail('INVALID_INPUT','El resultado cromático no está dentro del contrato.');
    const source=body.kind==='groups'?FlatColorRuntime.processingSource(state.project)||state.project.source:state.project.source;
    if(body.sourceSha256!==createHash('sha256').update(Buffer.from(source.data,'base64')).digest('hex'))fail('STALE_SOURCE','La fuente cromática cambió.');
    let palette=null;
    if(body.kind==='groups'){
      if(body.computed.width!==state.history.present.width||body.computed.height!==state.history.present.height)fail('INVALID_RESULT','El análisis no coincide con el lienzo.');
      for(const key of ['actual','simplified'])Format.safeSvg(body.computed[key],body.computed.width,body.computed.height,true);
      const applied=ColorEditorCore.apply(Buffer.from(body.computed.simplified,'base64').toString('utf8'),body.configuration.colors,body.configuration.regions);
      if(applied.unresolved)fail('INVALID_INPUT','Una o más ediciones regionales no corresponden al margen elegido.');
      palette=applied.palette;
      Format.safeSvg(Buffer.from(applied.svg).toString('base64'),body.computed.width,body.computed.height,true);
    }else if(body.computed.proposal.source_sha256!==body.sourceSha256||!body.computed.render.result_hash)fail('INVALID_RESULT','La transferencia no corresponde a la imagen maestra.');
    const id=randomUUID();ops.simulations[id]={...clone(body),id,palette};
    return {state,result:{...colorStatus(state),simulation:{id,kind:body.kind,expected:body.expected,
      configuration:body.configuration||body.computed.options,calculationMs:body.computed.calculation_ms,palette,
      proposal:body.kind==='transfer'?{hash:body.computed.proposal.proposal_hash,regions:body.computed.proposal.regions,
        assignments:body.computed.proposal.assignments,report:body.computed.render.report}:null,
      sha256:body.kind==='groups'?createHash('sha256').update(Buffer.from(body.computed.simplified,'base64')).digest('hex'):
        body.computed.render.result_hash},runtime:maskResources(state)}};
  }
  if(action==='color_discard'){
    expected(state,body.expected);if(!ops.simulations[body.simulationId])fail('SIMULATION_NOT_FOUND','La alternativa no existe.');
    delete ops.simulations[body.simulationId];if(ops.selected===body.simulationId)ops.selected=null;
    return {state,result:{identity:identity(state),discarded:body.simulationId,remaining:Object.keys(ops.simulations)}};
  }
  if(action==='color_visual'){
    const sim=body.simulationId==='accepted'?acceptedColor(state):ops.simulations[body.simulationId];
    const other=body.compareWith?(body.compareWith==='accepted'?acceptedColor(state):ops.simulations[body.compareWith]):null;
    if(!sim||body.compareWith&&!other)fail('SIMULATION_NOT_FOUND','La alternativa cromática no existe.');
    const status=colorStatus(state),current=body.simulationId==='accepted'?Boolean(!status.extractionStale&&status.colorLayersStale===false&&!status.flatColor?.pending):
      hash(sim.expected)===hash({document_id:state.documentId,revision:state.revision,fingerprint:identity(state).fingerprint});
    return {result:{identity:identity(state),simulationId:sim.id,current,
      configurationSha256:hash(sim.configuration||sim.computed.options||{}),
      visual:ColorVisual.render(state.project,sim,other,body)}};
  }
  if(action==='color_apply'){
    if(!state.project.editor)fail('UNAVAILABLE','Falta EditorDocument persistido.');
    const prior=ops.receipts[body.requestId],requestHash=hash(body);
    if(prior){if(prior.requestHash!==requestHash)fail('REQUEST_CONFLICT','El identificador ya pertenece a otra operación.');return {result:prior.response};}
    expected(state,body.expected);const sim=ops.simulations[body.simulationId];if(!sim)fail('SIMULATION_NOT_FOUND','Simula el color antes de aplicarlo.');
    if(hash(sim.expected)!==hash(body.expected))fail('STALE_SIMULATION','La alternativa ya no está vigente.');
    const before=identity(state),snapshot=maskSnapshot(state,sim.kind==='groups'?'groups':'flat'),next=clone(state.history.present);
    if(sim.kind==='groups'){
      const c=sim.configuration;state.project.colorEditor={svg:sim.computed.simplified,inset:c.inset,colors:clone(c.colors),regions:clone(c.regions),
        showStrokes:true,above:false};next.colorEditorRevisionId=sim.id;
    }else{
      const accepted=await FlatColorRuntime.accept(state.project,{...sim.computed,reference:sim.reference});
      state.project.flatColor=accepted.saved;next.flatColorSnapshot=accepted.snapshot;
    }
    const transition=coherence(state).commit(state.history,sim.kind==='groups'?'Editar grupos de color':'Aplicar transferencia cromática',next);
    if(!transition.changed)fail('UNCHANGED_RESULT','La aplicación cromática no produjo cambios.');
    state.history.past.at(-1).maskSnapshot=snapshot;state.revision++;state.referenceTransition=transition;sync(state);Format.validate(state.project);
    const response={...colorStatus(state),receipt:{...receipt(state,'color_apply',true,before),reference:referenceStatus(state),
      geometryChanged:false,colorKind:sim.kind}};ops.receipts[body.requestId]={requestHash,response:clone(response)};
    return {state,result:response};
  }
  fail('UNKNOWN_OPERATION','Operación cromática desconocida.');
}
function compaction(state,selfPort,authorization){
  // Credential lives only in this operation's transport closure, never the document.
  const fitterFetch=require('./canvas_runtime.cjs').install({port:selfPort,authorization});
  const adapter={fitterFetch,read:()=>state.history.present,scope:()=>state.history,documentId:()=>state.documentId,revision:()=>state.revision,
    available:()=>Boolean(state.project.editor&&state.project.result&&state.history.present.strokes.length),
    commit:(next,label)=>{const change=coherence(state).commit(state.history,label,next,{compactionPass:true});
      if(change.changed){state.revision++;sync(state);}return change.changed;},
    undo:()=>{const changed=coherence(state).undo(state.history);if(changed){state.revision++;sync(state);}return changed;},
    redo:()=>{const changed=coherence(state).redo(state.history);if(changed){state.revision++;sync(state);}return changed;},
    afterCommit:()=>{},selection:()=>state.compactionSelection||[],archive:()=>state.project.editor?.compactionArchive||[],
    historyInfo:()=>({past:state.history.past.length,future:state.history.future.length,limit:state.history.limit}),
    mask:()=>({png:state.project.result?.mask_preview_png,availability:state.project.result?.mask_availability?.structural_effective,
      configuration:state.project.result?.mask_configuration,
      stale:JSON.stringify(state.history.present.maskEdits)!==JSON.stringify(state.project.editor?.maskApplied||[])}),
    color:()=>state.project.result?.files?.['color.png']||state.project.result?.files?.['color.svg']||null};
  const facade=StructuredCompaction.attach(E,adapter);
  facade.hydrate(state.project.editor?.compaction||null);
  facade.hydrateOperational(state.compactionOperational||null);
  const save=()=>{if(!state.project.editor)return;const reference=facade.serialize();if(reference)state.project.editor.compaction=reference;
    else delete state.project.editor.compaction;
    state.compactionOperational=facade.operationalState();};
  return {facade,save};
}
async function compactionAction(state,request){
  const started=performance.now();
  const {facade,save}=compaction(state,request.selfPort,request.fitterAuthorization),action=request.action,body=request.body||{};
  let response;
  if(action==='compaction_status')response=facade.status();
  else if(action==='compaction_calculate'){
    expected(state,body.expected);
    const calculationId=randomUUID();
    state.compactionSelection=body.strokeIds||[];
    response=await facade.calculate({scope:body.scope,tolerance:body.tolerance,strokeIds:body.strokeIds,
      zoneId:body.zoneId,groupId:body.groupId,pass:body.pass});
    if(response.status!=='rejected')state.compactionCalculation={id:calculationId,expected:body.expected,
      referenceId:facade.serialize()?.id||null,configuration:{...body,expected:undefined}};
    else state.compactionCalculation=null;
    response={...response,calculationId:response.status==='rejected'?null:calculationId};
  }else if(action==='compaction_list')response=facade.listStates();
  else if(action==='compaction_get')response=facade.getState(body.index,body.compareWith??-1);
  else if(action==='compaction_compare')response=facade.compareStates(body.fromIndex,body.toIndex);
  else if(action==='compaction_select'){
    expected(state,body.expected);
    if(body.calculationId!==state.compactionCalculation?.id)fail('CALCULATION_MISMATCH','El cálculo ya no está vigente.');
    response=facade.selectState(body.index);
  }else if(action==='compaction_apply'){
    const receipts=state.compactionReceipts||{};
    const prior=receipts[body.requestId],requestHash=hash(body);
    if(prior){if(prior.requestHash!==requestHash)fail('REQUEST_CONFLICT','El identificador ya pertenece a otra aplicación.');
      return {state,result:{identity:identity(state),response:prior.response,reference:referenceStatus(state)}};}
    expected(state,body.expected);
    if(body.calculationId!==state.compactionCalculation?.id)fail('CALCULATION_MISMATCH','El cálculo ya no está vigente.');
    if(body.referenceId!==facade.serialize()?.id)fail('REFERENCE_CONFLICT','R0 cambió desde el cálculo.');
    const selection=facade.listStates();if(selection.status==='rejected'||selection.selectedIndex!==body.index)fail('STATE_MISMATCH','Selecciona el estado solicitado antes de aplicar.');
    response=await facade.applySelectedState({requestId:body.requestId,acceptWarnings:body.acceptWarnings});
    if(response.status==='applied'||response.status==='applied_visualization_failed'||response.status==='no_change'){
      state.compactionReceipts??={};state.compactionReceipts[body.requestId]={requestHash,response:clone(response)};
      if(response.status!=='no_change')state.compactionCalculation=null;
    }
  }else if(action==='compaction_visual'){
    if(body.calculationId!==state.compactionCalculation?.id)fail('CALCULATION_MISMATCH','El cálculo ya no está vigente.');
    const compared=body.view==='curtain'?facade.renderCurtain(body):facade.getState(body.index,body.compareWith??-1);
    if(compared.status!=='ok')response=compared;
    else response={...compared,visuals:compared.visuals};
  }else fail('UNKNOWN_OPERATION','Operación de compactación desconocida.');
  save();
  return {state,result:{identity:identity(state),response,calculationId:state.compactionCalculation?.id||null,
    reference:referenceStatus(state),runtime:{elapsedMs:Math.round((performance.now()-started)*1000)/1000,
      stateBytes:Buffer.byteLength(JSON.stringify(state.compactionOperational||null)),
      responseBytes:Buffer.byteLength(JSON.stringify(response)),rssBytes:process.memoryUsage().rss,
      heapUsedBytes:process.memoryUsage().heapUsed,canvasBackend:'@napi-rs/canvas'}}};
}
function summary(state,offset=0,limit=100){
  const d=state.history.present,p=state.project,strokes=d.strokes.slice(offset,offset+limit);
  return {...identity(state),title:p.editor?.title??p.source.name,source:{name:p.source.name,type:p.source.type},dimensions:{width:d.width,height:d.height},
    editor_mode:p.editor?.mode??null,project_options:clone(p.options),video_export:p.videoExport?clone(p.videoExport):null,
    has_editor_document:Boolean(p.editor),result_path_count:p.result?.paths??0,
    version_names:(p.editor?.versions||[]).map(v=>v.name),
    extension_keys:Object.keys(p).filter(k=>!['format','version','source','options','result','colorEditor','ui','editor','flatColor','videoExport'].includes(k)),
    counts:{strokes:d.strokes.length,groups:d.groups.length,zones:d.zones.length,mask_edits:d.maskEdits.length,versions:p.editor?.versions?.length||0},
    layers:Object.keys(p.result?.files||{}),has_result:p.result!==null,has_color:Boolean(p.result?.files?.['color.png']||p.result?.files?.['color.svg']),
    has_compaction:Boolean(p.editor?.compaction),compaction_reference_id:p.editor?.compaction?.id||null,compaction_archived_count:p.editor?.compactionArchive?.length||0,
    has_flat_color:Boolean(p.flatColor),has_video_settings:Boolean(p.videoExport),
    order_policy:d.orderPolicy,groups:clone(d.groups),zones:clone(d.zones),strokes:strokes.map(s=>({id:s.id,width:s.width,color:s.color,outer:s.outer,zone:s.zone,pass:s.pass,
      geometry_length:kit.geometry.describe(s.d).length,geometry_length_unit:'px',path_data_chars:s.d.length})),
    pagination:{offset,limit,total:d.strokes.length}};
}
function expected(state,value){if(!value||value.document_id!==state.documentId||value.revision!==state.revision||value.fingerprint!==identity(state).fingerprint)fail('STALE_REVISION','La identidad, revisión o huella esperada no coincide con el documento activo.');}
function receipt(state,operation,changed,before){return {operation,status:changed?'applied':'unchanged',changed,before,after:identity(state)};}
function visualStatus(state){
  const document=state.history.present,configuration=Visual.settings(state.project,document);
  let availability={ready:true,code:null,message:null,configurationId:null};
  try{availability.configurationId=Visual.compile(state.project,document).id;}
  catch(error){availability={ready:false,code:error.code||'INVALID_PROJECT',message:error.message,configurationId:null};}
  return {identity:identity(state),configuration,availability,strokeCount:document.strokes.length,
    reference:referenceStatus(state),backend:'@napi-rs/canvas'};
}
function visualAction(state,request){
  const action=request.action,body=request.body||{};
  if(action==='visual_status')return {result:visualStatus(state)};
  if(action==='visual_configure'){
    if(!state.project.editor)fail('UNAVAILABLE','Falta EditorDocument persistido.');
    const ops=state.visualOperational??={receipts:{}};
    const requestHash=hash(body),prior=ops.receipts[body.request_id];
    if(prior){if(prior.requestHash!==requestHash)fail('REQUEST_CONFLICT','El identificador ya pertenece a otra operaciÃ³n.');
      return {result:prior.response};}
    expected(state,body.expected);
    if(!body.playback&&!body.video)fail('INVALID_INPUT','Indica ajustes audiovisuales.');
    // Validate a candidate view, owning only fields this transaction can edit.
    // Format/settings validators read the other components without mutating them.
    const project={...state.project,options:clone(state.project.options)};
    if(project.videoExport)project.videoExport=clone(project.videoExport);
    Visual.settings(project,state.history.present);
    const playbackFields={hand_asset:'animation-hand-asset',hand_motion:'animation-hand-motion',microstrokes:'animation-microstrokes',intro_enabled:'animation-intro-enabled',
      intro_duration_ms:'animation-intro-duration',color_duration_ms:'animation-color-duration',final_hold_ms:'animation-final-hold',
      hand:'show-hand',hand_size:'hand-size'};
    for(const [field,key] of Object.entries(playbackFields))if(Object.hasOwn(body.playback||{},field)){
      const value=body.playback[field];project.options[key]=field.endsWith('_ms')?String(value/1000):
        field==='hand_size'?String(value):value;
      const videoField={intro_enabled:'introEnabled',intro_duration_ms:'introDuration',color_duration_ms:'colorDuration',
        final_hold_ms:'finalHold'}[field];
      if(project.videoExport&&videoField)project.videoExport[videoField]=value;
    }
    if(body.video){project.videoExport={...Visual.settings(project,state.history.present).video,...body.video};
      const video=project.videoExport;
      for(const [key,value] of Object.entries({'animation-intro-enabled':video.introEnabled,
        'animation-intro-duration':String(video.introDuration/1000),'animation-color-duration':String(video.colorDuration/1000),
        'animation-final-hold':String(video.finalHold/1000),'show-hand':video.hand,'hand-size':String(video.handSize)}))
        project.options[key]=value;
    }
    Visual.settings(project,state.history.present);Format.validate(project);
    const changed=hash({options:project.options,videoExport:project.videoExport||null})!==
      hash({options:state.project.options,videoExport:state.project.videoExport||null});
    const before=identity(state);
    if(changed){
      const snapshot=visualSnapshot(state),next=clone(state.history.present);
      next.visualConfigurationRevisionId=randomUUID();
      const transition=coherence(state).commit(state.history,'Configurar animaciÃ³n',next);
      if(!transition.changed)fail('UNCHANGED_RESULT','No se registraron los ajustes audiovisuales.');
      state.history.past.at(-1).visualSnapshot=snapshot;
      state.project.options=project.options;
      if(project.videoExport)state.project.videoExport=project.videoExport;else delete state.project.videoExport;
      state.revision++;state.referenceTransition=transition;sync(state);Format.validate(state.project);
    }
    const response={...visualStatus(state),receipt:{...receipt(state,'visual_configure',changed,before),
      reference:referenceStatus(state)}};
    ops.receipts[body.request_id]={requestHash,response:clone(response)};
    return {state,result:response};
  }
  expected(state,body.expected);
  const started=performance.now(),compiled=Visual.compile(state.project,state.history.present,body),
    compileMs=performance.now()-started;
  if(action==='visual_sequence')return {result:{identity:identity(state),...Visual.sequencePage(compiled,body.offset??0,body.limit??100),
    runtime:{compileMs,elapsedMs:performance.now()-started}}};
  if(action==='visual_evaluate')return {result:{identity:identity(state),plan:Visual.planInfo(compiled),
    evaluation:Visual.evaluate(compiled,body),runtime:{compileMs,elapsedMs:performance.now()-started}}};
  if(action==='visual_frame')return {result:{identity:identity(state),configuration:compiled.config,
    plan:Visual.planInfo(compiled),...Visual.render(compiled,body),runtime:{compileMs,elapsedMs:performance.now()-started}}};
  if(action==='visual_samples'){
    const times=body.timesMs,indices=body.frameIndices;
    if((times===undefined)===(indices===undefined)||!(times||indices)?.length||(times||indices).length>8||
      !Number.isInteger(body.width)||!Number.isInteger(body.height)||body.width<1||body.height<1||
      body.width>640||body.height>640||body.width*body.height*(times||indices).length>2000000)
      fail('INVALID_INPUT','El lote visual debe contener de 1 a 8 fotogramas y hasta dos millones de pixeles.');
    const frames=(times||indices).map(value=>Visual.render(compiled,times?{timeMs:value}:{frameIndex:value}));
    return {result:{identity:identity(state),configuration:compiled.config,plan:Visual.planInfo(compiled),
      frames,backend:'@napi-rs/canvas',runtime:{compileMs,elapsedMs:performance.now()-started}}};
  }
  fail('UNKNOWN_OPERATION','OperaciÃ³n visual desconocida.');
}
function execute(request,{ownedInput=false}={}){
  const {action}=request;
  if(action==='open'){const state=open(request.project,ownedInput);return {state,result:summary(state)};}
  if(action==='create_source'){
    const source=request.source;if(!source||!['image/png','image/jpeg'].includes(source.type)||typeof source.name!=='string')fail('INVALID_INPUT','Fuente no admitida.');
    const state=open(freshProject(source));return {state,result:summary(state)};
  }
  if(action==='create_blank'){
    const state=open(freshProject({name:'Sin título.png',type:'image/png',data:blankPng(request.width,request.height)}));return {state,result:summary(state)};
  }
  const state=request.state;if(!state||!state.project||!state.history)fail('NO_DOCUMENT','La sesión no contiene un proyecto.');
  if(action==='inspect'){
    const offset=request.offset??0,limit=request.limit??100;
    if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>500)fail('INVALID_INPUT','Paginación fuera de contrato.');
    return {result:summary(state,offset,limit)};
  }
  if(action==='export'){
    const project=ownedInput?{...state.project}:clone(state.project);
    if(project.editor)project.editor=ownedInput?{...project.editor,document:state.history.present}:
      {...project.editor,document:clone(state.history.present)};
    Format.validate(project);return {result:{project,identity:identity(state),bytes:Buffer.byteLength(JSON.stringify(project))}};
  }
  if(action==='export_assets'){
    expected(state,request.expected);
    return {result:{identity:identity(state),...StaticExport.assets(state.project,state.history.present)}};
  }
  if(action==='export_composition'){
    expected(state,request.expected);
    return {result:{identity:identity(state),...StaticExport.composition(state.project,state.history.present,request.spec)}};
  }
  if(action.startsWith('mask_'))return maskAction(state,request);
  if(action.startsWith('visual_'))return visualAction(state,request);
  if(action.startsWith('color_'))return colorAction(state,request);
  if(action.startsWith('compaction_'))return compactionAction(state,request);
  if(action.startsWith('organization_'))return organizationAction(state,request);
  if(['set_stroke_width','undo','redo'].includes(action)){
    expected(state,request.expected);const before=identity(state);let changed=false;
    if(action==='set_stroke_width'){
      if(!state.project.editor)fail('UNAVAILABLE','El proyecto no contiene EditorDocument persistido.');
      if(!Array.isArray(request.stroke_ids)||request.stroke_ids.length>50000)fail('INVALID_INPUT','Selección de trazos no válida.');
      const next=Actions.setStrokeWidth(state.history.present,request.stroke_ids,request.width);
      const transition=coherence(state).commit(state.history,'Cambiar grosor',next);changed=transition.changed;if(changed)state.referenceTransition=transition;
    }else if(action==='undo'){
      const entry=state.history.past.at(-1),target=entry?.maskSnapshot,current=target?maskSnapshot(state,target.kind):null,
        visualTarget=entry?.visualSnapshot,visualCurrent=visualTarget?visualSnapshot(state):null;
      changed=coherence(state).undo(state.history);if(changed){state.referenceTransition={referenceAction:'restored_by_undo'};
        if(target){state.history.future.at(-1).maskSnapshot=current;restoreMaskSnapshot(state,target);}
        if(visualTarget){state.history.future.at(-1).visualSnapshot=visualCurrent;restoreVisualSnapshot(state,visualTarget);}}
    }else{
      const entry=state.history.future.at(-1),target=entry?.maskSnapshot,current=target?maskSnapshot(state,target.kind):null,
        visualTarget=entry?.visualSnapshot,visualCurrent=visualTarget?visualSnapshot(state):null;
      changed=coherence(state).redo(state.history);if(changed){state.referenceTransition={referenceAction:'restored_by_redo'};
        if(target){state.history.past.at(-1).maskSnapshot=current;restoreMaskSnapshot(state,target);}
        if(visualTarget){state.history.past.at(-1).visualSnapshot=visualCurrent;restoreVisualSnapshot(state,visualTarget);}}
    }
    if(changed){state.revision++;sync(state);state.compactionOperational=null;state.compactionCalculation=null;}
    return {state,result:{receipt:{...receipt(state,action,changed,before),reference:referenceStatus(state)},summary:summary(state)}};
  }
  fail('UNKNOWN_OPERATION','Operación no disponible.');
}
module.exports={execute};
