'use strict';
const Runtime=require('./document_runtime.cjs');
const Resources=require('./resource_transport.cjs');
const Visual=require('./visual_runtime.cjs');
const {createHash}=require('node:crypto');
const {appendFileSync}=require('node:fs');
const preparations=new Map();
const scenePreparations=new Map();
const storyPreparations=new Map();
const preparationCount=()=>preparations.size+scenePreparations.size+storyPreparations.size;
let requests=0,input='',chain=Promise.resolve();
const MAX_LINE=300*1024*1024;
function prepare(request){
  if(preparationCount()>=2)throw Object.assign(Error('Límite de preparaciones del trabajador.'),{code:'PREPARATION_LIMIT'});
  const {state,expected,view={},preparation_id:id}=request;
  if(!id||preparations.has(id)||storyPreparations.has(id))throw Object.assign(Error('Identificador de preparación repetido.'),{code:'REQUEST_CONFLICT'});
  const summary=Runtime.execute({action:'inspect',state,offset:0,limit:1}).result;
  if(!expected||expected.document_id!==summary.document_id||expected.revision!==summary.revision||
    expected.fingerprint!==summary.fingerprint)
    throw Object.assign(Error('La instantánea documental no coincide.'),{code:'STALE_REVISION'});
  const compiled=Visual.compile(state.project,state.history.present,view),prepared=Visual.prepareFrames(compiled);
  preparations.set(id,{prepared,identity:{document_id:summary.document_id,revision:summary.revision,
    fingerprint:summary.fingerprint,project_fingerprint:summary.project_fingerprint},view});
  const identity=preparations.get(id).identity;
  const snapshotId=createHash('sha256').update(JSON.stringify({identity,configuration:compiled.id})).digest('hex');
  return {preparation_id:id,identity,configuration_id:compiled.id,snapshot_id:snapshotId,
    plan:Visual.planInfo(compiled),dimensions:compiled.config.dimensions,pid:process.pid};
}
function run(request){
  requests++;
  if(request.action==='scene_timeline_frame')return {result:require('./scene_timeline_runtime.cjs').frame(request.scene,{frameIndex:request.frameIndex,profile:request.profile})};
  if(request.action==='scene_timeline_prepare'){
    const id=request.preparation_id;
    if(preparationCount()>=2)throw Object.assign(Error('Límite de preparaciones del trabajador.'),{code:'PREPARATION_LIMIT'});
    if(!id||scenePreparations.has(id)||preparations.has(id)||storyPreparations.has(id))throw Object.assign(Error('Identificador de preparación repetido.'),{code:'REQUEST_CONFLICT'});
    const entry=require('./scene_timeline_runtime.cjs').prepare(request.scene,{profile:request.profile});
    scenePreparations.set(id,entry);
    return {result:{preparation_id:id,width:entry.width,height:entry.height,count:entry.count,fps:entry.fps,fingerprint:entry.fingerprint,...(request.scene.audio?{audioPlan:request.scene.audio.version===1?require('../static/scene-audio.js').sampleRange(request.scene.audio,entry.count):require('../static/scene-audio.js').mixPlan(request.scene.audio,entry.count)}:{})}};
  }
  if(request.action==='scene_timeline_prepared_frame'){
    const entry=scenePreparations.get(request.preparation_id);
    if(!entry)throw Object.assign(Error('Preparación Scene no disponible.'),{code:'PREPARATION_NOT_FOUND'});
    return {result:entry.frame(request.frameIndex,request.frameEncoding)};
  }
  if(request.action==='scene_timeline_release'){
    const entry=scenePreparations.get(request.preparation_id);
    if(entry){try{entry.dispose();}finally{scenePreparations.delete(request.preparation_id);}}
    return {result:{released:Boolean(entry)}};
  }
  if(typeof request.action==='string' && request.action.startsWith('scene_'))return require('./scene_runtime.cjs').execute(request);
  if(request.action==='story_timeline_prepare'){
    const id=request.preparation_id;
    if(preparationCount()>=2)throw Object.assign(Error('Worker preparation limit.'),{code:'PREPARATION_LIMIT'});
    if(!id||storyPreparations.has(id)||scenePreparations.has(id)||preparations.has(id))throw Object.assign(Error('Duplicate preparation identifier.'),{code:'REQUEST_CONFLICT'});
    const entry=require('./story_runtime.cjs').prepare(request.story,{profile:request.profile});
    storyPreparations.set(id,entry);
    return {result:{preparation_id:id,width:entry.width,height:entry.height,count:entry.count,fps:entry.fps,fingerprint:entry.fingerprint,segments:entry.segments,audioPlans:entry.audioPlans,...(entry.bridges?{bridges:entry.bridges}:{})}};
  }
  if(request.action==='story_timeline_prepared_frame'){
    const entry=storyPreparations.get(request.preparation_id);
    if(!entry)throw Object.assign(Error('Story preparation not available.'),{code:'PREPARATION_NOT_FOUND'});
    return {result:entry.frame(request.frameIndex,request.frameEncoding)};
  }
  if(request.action==='story_timeline_release'){
    const entry=storyPreparations.get(request.preparation_id);
    if(entry){try{entry.dispose();}finally{storyPreparations.delete(request.preparation_id);}}
    return {result:{released:Boolean(entry)}};
  }
  if(typeof request.action==='string' && request.action.startsWith('story_'))return require('./story_runtime.cjs').execute(request);
  if(request.action==='worker_stats')return {result:{pid:process.pid,requests,preparations:preparationCount(),
    rss_bytes:process.memoryUsage().rss}};
  if(request.action==='prepare_visual')return {result:prepare(request)};
  if(request.action==='release_preparation'){
    const entry=preparations.get(request.preparation_id);
    if(entry){entry.prepared.dispose();preparations.delete(request.preparation_id);}
    return {result:{released:Boolean(entry)}};
  }
  if(request.action==='prepared_frame'||request.action==='prepared_evaluate'){
    const entry=preparations.get(request.preparation_id);
    if(!entry)throw Object.assign(Error('Preparación no disponible.'),{code:'PREPARATION_NOT_FOUND'});
    const body=request.body||{},compiled=entry.prepared.compiled;
    if(request.action==='prepared_evaluate')return {result:{identity:entry.identity,
      evaluation:Visual.evaluate(compiled,body),plan:Visual.planInfo(compiled)}};
    return {result:{identity:entry.identity,configuration:compiled.config,plan:Visual.planInfo(compiled),
      ...Visual.renderPrepared(entry.prepared,body)}};
  }
  // Every request was decoded privately for this worker operation. No caller
  // retains these objects; Python alone owns the committed document snapshot.
  return Runtime.execute(request,{ownedInput:true});
}
function enqueue(line){if(!line)return;
  chain=chain.then(async()=>{
    let response,action,afterParse;
    const optimized=line.startsWith('{"__trazo_transport__":');
    const diagnostics=process.env.TRAZO_HEADLESS_DIAGNOSTICS==='1',started=performance.now();
    const before=diagnostics?process.memoryUsage():null;
    try{const request=Resources.unpack(line);action=request.action;line=null;
      if(diagnostics)afterParse=process.memoryUsage();
      response={ok:true,...await run(request)};}
    catch(error){response=error.code==='RESOURCE_PROTOCOL_INVALID'?{transport_error:{code:'WORKER_LOST',message:error.message}}:{ok:false,error:{code:error.code||'INVALID_PROJECT',message:error.message||'Operación no válida.'}};}
    if(diagnostics)response.worker_diagnostics={pid:process.pid,before,afterParse,afterRun:process.memoryUsage(),
      preparations:preparationCount(),runMs:performance.now()-started};
    response.worker_rss_bytes=process.memoryUsage().rss;
    let serialized,transport;
    try{
      if(optimized){const encoded=Resources.pack(response);serialized=encoded.raw+'\n';transport=encoded.stats;}
      else serialized=JSON.stringify(response)+'\n';
    }catch(error){serialized=JSON.stringify({transport_error:{code:error.message.includes('exceeds the configured limit')?'RESULT_TOO_LARGE':'WORKER_LOST',message:error.message}})+'\n';}
    if(diagnostics&&process.env.TRAZO_HEADLESS_TRACE){
      try{appendFileSync(process.env.TRAZO_HEADLESS_TRACE+'.node',JSON.stringify({action,pid:process.pid,
        afterSerialize:process.memoryUsage(),resourceTransport:transport,responseBytes:Buffer.byteLength(serialized),
        elapsedMs:performance.now()-started,historicalMaxRssKiB:process.resourceUsage().maxRSS})+'\n');}catch{}
    }
    await new Promise(resolve=>process.stdout.write(serialized,resolve));
  });
}
process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>{
  input+=chunk;
  if(input.length>MAX_LINE){process.stderr.write('Request too large');process.exit(2);}
  let end;while((end=input.indexOf('\n'))!==-1){enqueue(input.slice(0,end));input=input.slice(end+1);}
});
process.stdin.on('end',()=>{if(input.trim())enqueue(input);chain.catch(error=>{process.stderr.write(String(error));process.exitCode=2;});});
