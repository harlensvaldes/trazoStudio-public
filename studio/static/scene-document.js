/* Scene composition document; shared by Studio and Headless. No DOM, no I/O. */
(function(root,factory){
  const node=typeof module==='object'&&module.exports;
  const api=factory(node?require('./project-format.js'):root.TrazoProjectFormat,
    node?require('../herramientas/trazos-deterministas/src/canonical.js'):root.TrazosDeterministas.canonical,node?require('./scene-timeline.js'):root.SceneTimeline,node?require('./scene-camera.js'):root.SceneCamera,node?require('./scene-audio.js'):root.SceneAudio,node?require('./scene-entrance.js'):root.SceneEntrance,node?require('./scene-exit.js'):root.SceneExit,node?require('./scene-subtitles.js'):root.SceneSubtitles);
  if(node)module.exports=api;else root.SceneDocument=api;
})(globalThis,(Format,C,T,Camera,Audio,Entrance,Exit,Subtitles)=>{
  'use strict';
  const LIMITS=Object.freeze({side:4096,pixels:16777216,assetBytes:32*1024*1024,sceneBytes:64*1024*1024,assets:12,elements:64});
  const FORMATS=Object.freeze([{id:'landscape',label:'16:9 landscape',width:1920,height:1080},{id:'portrait',label:'9:16 portrait',width:1080,height:1920},{id:'square',label:'1:1 square',width:1080,height:1080}]);
  const fail=(message,code='INVALID_INPUT')=>{throw Object.assign(new Error(message),{code});};
  const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const keys=(v,allowed)=>{if(!plain(v)||Object.keys(v).some(k=>!allowed.includes(k)))fail('Unsupported Scene properties.');};
  const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
  const label=v=>typeof v==='string'&&v.trim().length>0&&v.length<=120;
  const finite=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
  const bytes=v=>new TextEncoder().encode(v).length;
  // Calculate the exact serialized UTF-8 byte budget without repeatedly copying
  // embedded resources on every metadata-only edit. Cache only immutable string
  // values by object identity; mutation/replacement invalidates the cache.
  const payloadSizes=new WeakMap();
  function payloadBytes(resource){
    const cached=payloadSizes.get(resource);
    if(cached?.payload===resource.payload)return cached.bytes;
    const count=bytes(JSON.stringify(resource.payload))-2;
    payloadSizes.set(resource,{payload:resource.payload,bytes:count});return count;
  }
  function serializedBytes(s){
    const assets=s.assets.map(a=>({...a,payload:''}));
    const blank=clip=>({...clip,source:{...clip.source,payload:''}});
    const audio=s.audio?.version===1?blank(s.audio):s.audio?.version===2?{version:2,tracks:Object.fromEntries(Object.entries(s.audio.tracks).map(([role,clip])=>[role,blank(clip)]))}:null;
    let total=bytes(JSON.stringify({...s,assets,...(audio?{audio}:{})}));
    for(const a of s.assets)total+=payloadBytes(a);
    for(const clip of Object.values(Audio.tracks(s.audio)))total+=payloadBytes(clip.source);
    return total;
  }
  function budgetFor(s,usedBytes){
    const contributors=s.assets.map(a=>({kind:'illustration',name:a.title,digest:a.digest,bytes:payloadBytes(a)}));
    for(const [role,clip] of Object.entries(Audio.tracks(s.audio))){
      const source=clip.source,sourceStartSample=clip.trimStartFrame*Audio.SAMPLES_PER_FRAME;
      contributors.push({kind:'audio',role,name:source.name,digest:source.digest,bytes:payloadBytes(source),
        sourceSampleCount:source.sampleCount,sourceStartSample,usedSampleCount:Math.min(clip.durationFrames*Audio.SAMPLES_PER_FRAME,source.sampleCount-sourceStartSample),sampleRate:source.sampleRate});
    }
    contributors.sort((a,b)=>b.bytes-a.bytes);
    const limitBytes=LIMITS.sceneBytes,metadataBytes=usedBytes-contributors.reduce((n,c)=>n+c.bytes,0);
    return {limitBytes,usedBytes,remainingBytes:Math.max(0,limitBytes-usedBytes),excessBytes:Math.max(0,usedBytes-limitBytes),fits:usedBytes<=limitBytes,metadataBytes,contributors};
  }
  // Accounting, not validation. Also accepts a prospective candidate assembled
  // from native valid inputs before committing the actual document operation.
  function sizeBudget(s){return budgetFor(s,serializedBytes(s));}
  function assertWithinSize(s){
    const used=serializedBytes(s);
    if(used>LIMITS.sceneBytes)throw sizeLimitError('Scene',budgetFor(s,used));
    return s;
  }
  const humanMiB=n=> (n/1048576).toFixed(1)+' MiB';
  function sizeLimitError(scope,budget){
    const heaviest=budget.contributors[0],lim=budget.limitBytes/1048576+' MiB';
    const prefix=scope==='Scene'?'Scene file is too large (combined asset limit: maximum '+lim+').':'Story file is too large (maximum '+lim+').';
    const used=budget.excessBytes<104858?'just over '+lim:humanMiB(budget.usedBytes);
    const label=heaviest?(heaviest.kind==='audio'?(heaviest.role==='voice'?'Voice':'Music'):'Illustration')+' '+heaviest.name:'';
    const origin=heaviest?.sceneTitle?' in '+heaviest.sceneTitle:'';
    const duration=heaviest?.kind==='audio'?' ('+Number((heaviest.sourceSampleCount/heaviest.sampleRate).toFixed(1))+' s source / '+Number((heaviest.usedSampleCount/heaviest.sampleRate).toFixed(1))+' s used)':'';
    const detail=heaviest?' Largest contributor: '+label+origin+' — '+humanMiB(heaviest.bytes)+duration+'.':'';
    return Object.assign(new Error(prefix+' Would use '+used+'.'+detail+' Reduce asset or audio source size, or divide the project.'),{code:'PROJECT_TOO_LARGE',sizeBudget:budget});
  }
  function size(w,h){if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<64||h<64||w>LIMITS.side||h>LIMITS.side||w*h>LIMITS.pixels)fail('Scene format is outside supported limits.');}
  function canvas(v){keys(v,['width','height','background']);size(v.width,v.height);if(typeof v.background!=='string'||!/^#[0-9a-f]{6}$/i.test(v.background))fail('Invalid scene background.');}
  function create(configuration={}){
    keys(configuration,['title','width','height','background']);
    const {title='Untitled scene',width=1920,height=1080,background='#ffffff'}=configuration;
    const scene={format:'trazo-scene',version:1,title,canvas:{width,height,background},assets:[],elements:[]};
    validate(scene);return scene;
  }
  function parseIllustration(payload){
    if(typeof payload!=='string'||payload.length>LIMITS.assetBytes||bytes(payload)>LIMITS.assetBytes)fail('Illustration asset is too large.');
    let project;try{project=JSON.parse(payload);}catch{fail('The Illustration file is not valid JSON.','INVALID_PROJECT');}
    let dimensions;try{dimensions=Format.validate(project);}catch(error){fail(error.message,'INVALID_PROJECT');}
    if(!project.result||!project.editor?.document?.strokes?.length)fail('The illustration requires generated, editable strokes.','NO_STROKES');
    return {project,width:dimensions.width,height:dimensions.height,strokes:project.editor.document.strokes.length};
  }
  function resource(payload,name){
    const p=parseIllustration(payload),digest=C.sha256(payload);
    const title=String(name||p.project.editor.title||p.project.source.name||'Illustration').trim().slice(0,120);
    if(!label(title))fail('Invalid asset name.');
    return {id:'a_'+digest,kind:'illustration',title,digest,width:p.width,height:p.height,strokes:p.strokes,payload};
  }
  function checkResource(a,deep){
    keys(a,['id','kind','title','digest','width','height','strokes','payload']);
    if(a.kind!=='illustration'||!label(a.title)||!/^([a-f0-9]{64})$/.test(a.digest)||a.id!=='a_'+a.digest||
      !Number.isSafeInteger(a.width)||a.width<1||!Number.isSafeInteger(a.height)||a.height<1||a.width*a.height>64000000||
      !Number.isSafeInteger(a.strokes)||a.strokes<1||typeof a.payload!=='string'||a.payload.length>LIMITS.assetBytes)fail('Invalid asset identity.');
    if(deep){
      const p=parseIllustration(a.payload);
      if(C.sha256(a.payload)!==a.digest||p.width!==a.width||p.height!==a.height||p.strokes!==a.strokes)fail('Illustration asset has been altered.','INVALID_PROJECT');
    }
  }
  function checkHand(h){
    keys(h,['assetId','size','motion']);
    if(!['A','B','C','D'].includes(h.assetId)||!finite(h.size,10,400)||!['CLASSIC','NATURAL-LITE'].includes(h.motion))fail('Invalid drawing hand settings.');
  }
  function checkElement(e,refs){
    keys(e,['id','assetId','name','x','y','scale','rotation','visible','entrance','exit','hand']);
    if(Object.hasOwn(e,'entrance'))Entrance.validate(e.entrance);
    if(Object.hasOwn(e,'exit'))Exit.validate(e.exit);
    if(Object.hasOwn(e,'hand')){checkHand(e.hand);if(Entrance.mode(e)!=='draw')fail('Remove the drawing hand before choosing a non-Draw entrance.');}
    if(!id(e.id)||!refs.has(e.assetId)||!label(e.name)||!finite(e.x,-65536,65536)||!finite(e.y,-65536,65536)||
      !finite(e.scale,.001,100)||!finite(e.rotation,-360,360)||typeof e.visible!=='boolean')fail('Invalid element or transform.');
  }
  function validate(s,{deep=true}={}){
    keys(s,['format','version','title','canvas','assets','elements','timeline','camera','audio','subtitles']);
    if(s.format!=='trazo-scene'||s.version!==1||!label(s.title)||!Array.isArray(s.assets)||!Array.isArray(s.elements)||
      s.assets.length>LIMITS.assets||s.elements.length>LIMITS.elements)fail('Invalid Scene format.','INVALID_PROJECT');
    canvas(s.canvas);
    const refs=new Set(),ids=new Set();let total=0;
    for(const a of s.assets){checkResource(a,false);if(refs.has(a.id))fail('Duplicate asset.');refs.add(a.id);total+=deep?bytes(a.payload):a.payload.length;}
    if(total>LIMITS.sceneBytes)fail('The scene exceeds its asset limit.');
    for(const e of s.elements){checkElement(e,refs);if(ids.has(e.id))fail('Duplicate element.');ids.add(e.id);}
    if(Object.hasOwn(s,'timeline'))T.validate(s.timeline,s.elements,s.assets);
    if(Object.hasOwn(s,'camera'))Camera.validate(s.camera,s.timeline?.durationFrames);
    if(Object.hasOwn(s,'audio')){
      Audio.validate(s.audio,s.timeline?.durationFrames,{deep:false});
      if(total+Object.values(Audio.tracks(s.audio)).reduce((sum,clip)=>sum+clip.source.payload.length,0)>LIMITS.sceneBytes)throw sizeLimitError('Scene',sizeBudget(s));
    }
    if(Object.hasOwn(s,'subtitles'))Subtitles.validate(s.subtitles,s.timeline?.durationFrames);
    // Legacy asset-only dictionaries could pass validation when the escaped
    // canonical envelope was oversized. Preserve inspection/recovery, not the
    // ability to create another unsavable document or a larger revision.
    if(deep){if(s.audio||s.subtitles)assertWithinSize(s);for(const a of s.assets)checkResource(a,true);if(s.audio)Audio.validate(s.audio,s.timeline?.durationFrames);}
    return s;
  }
  function metadata(s){
    return {format:s.format,version:s.version,title:s.title,canvas:s.canvas,assets:s.assets.map(({payload,...a})=>a),elements:s.elements,...(Object.hasOwn(s,'timeline')?{timeline:s.timeline}:{}),...(Object.hasOwn(s,'camera')?{camera:s.camera}:{}),...(Object.hasOwn(s,'audio')?{audio:Audio.metadata(s.audio)}:{}),...(Object.hasOwn(s,'subtitles')?{subtitles:s.subtitles}:{})};
  }
  function fingerprint(s){validate(s,{deep:false});return C.fingerprint(metadata(s)).value;}
  function inspect(s){validate(s,{deep:false});return {...metadata(s),fingerprint:fingerprint(s),sizeBudget:sizeBudget(s),...(s.audio?.version===2?{audioMix:Audio.mixPlan(s.audio,s.timeline.durationFrames)}:{})};}
  function defaultElement(s,a,instanceId){
    const {width:w,height:h}=s.canvas,scale=Math.max(.001,Math.min(w*.42/a.width,h*.68/a.height,100));
    const x=s.elements.length===0?w*.30:s.elements.length===1?w*.72:w*.5;
    return {id:instanceId,assetId:a.id,name:a.title,x,y:h*.5,scale,rotation:0,visible:true};
  }
  function apply(s,c,{expected}={}){
    validate(s,{deep:false});
    if(expected!==undefined&&expected!==fingerprint(s))fail('The Scene revision has changed.','STALE_REVISION');
    if(!plain(c)||typeof c.op!=='string')fail('Invalid Scene operation.');
    let next={...s},index,element;
    const find=()=>{index=s.elements.findIndex(e=>e.id===c.id);if(index<0)fail('Element not found.');element=s.elements[index];};
    switch(c.op){
      case 'enableTimeline':keys(c,['op']);if(Object.hasOwn(s,'timeline'))return s;next.timeline=T.seed(s.elements);break;
      case 'setTimeline':keys(c,['op','timeline']);if(s.timeline?.version===2&&c.timeline?.version!==2)fail('Stroke direction cannot be discarded implicitly.');next.timeline=T.normalize(c.timeline,s.elements,s.assets);break;
      case 'enableStrokeTimeline':keys(c,['op']);if(s.timeline?.version===2)return s;next.timeline=T.upgrade(s.timeline??T.seed(s.elements),s.elements,s.assets);break;
      case 'splitTimelineClip':keys(c,['op','clipId','newClipId','strokeIds','label','firstDurationFrames']);if(!s.timeline)fail('No timeline exists.');next.timeline=T.split(s.timeline,s.elements,s.assets,c);break;
      case 'splitTimelineZones':keys(c,['op','clipId']);if(!s.timeline)fail('No timeline exists.');next.timeline=T.splitZones(s.timeline,s.elements,s.assets,c);break;
      case 'fitAndSplitTimelineZones':keys(c,['op','clipId']);if(!s.timeline)fail('No timeline exists.');next.timeline=T.fitAndSplitZones(s.timeline,s.elements,s.assets,c);break;
      case 'mergeTimelineClips':keys(c,['op','clipId','otherClipId','label']);if(!s.timeline)fail('No timeline exists.');next.timeline=T.mergeClips(s.timeline,s.elements,s.assets,c);break;
      case 'reorderTimelineParts':keys(c,['op','clipIds']);if(!s.timeline)fail('No timeline exists.');next.timeline=T.reorderParts(s.timeline,s.elements,s.assets,c);break;
      case 'setCamera':{
        keys(c,['op','camera']);if(!Object.hasOwn(c,'camera'))fail('Camera operation requires camera or null.');
        if(c.camera===null){delete next.camera;break;}
        Camera.validate(c.camera,s.timeline?.durationFrames);next.camera={keyframes:c.camera.keyframes.map(k=>({...k}))};break;
      }
      case 'setAudio':{
        keys(c,['op','audio']);if(s.audio?.version===2||c.audio&&c.audio.version!==1)fail('Use role operations for Voice and Music tracks.');if(!Object.hasOwn(c,'audio'))fail('Audio operation requires audio or null.');
        if(c.audio===null){delete next.audio;break;}Audio.validate(c.audio,s.timeline?.durationFrames);next.audio={...c.audio,source:{...c.audio.source}};break;
      }
      case 'updateAudio':{
        keys(c,['op','changes']);if(!s.audio)fail('No audio track exists.');if(s.audio.version!==1)fail('Use role operations for Voice and Music tracks.');keys(c.changes,['startFrame','trimStartFrame','durationFrames','gainPermille','muted']);
        if(!Object.keys(c.changes).length)fail('Audio changes cannot be empty.');next.audio={...s.audio,...c.changes};break;
      }
      case 'migrateAudioToTrack':{
        keys(c,['op','role']);Audio.role(c.role);if(s.audio?.version!==1)fail('Only legacy audio can be migrated.');const {version,...clip}=s.audio;next.audio={version:2,tracks:{[c.role]:clip}};break;
      }
      case 'setAudioTrack':{
        keys(c,['op','role','track']);Audio.role(c.role);if(s.audio?.version===1)fail('Migrate legacy audio to Voice or Music first.');if(!Object.hasOwn(c,'track'))fail('Audio track operation requires track or null.');
        const tracks={...(s.audio?.tracks||{})};
        if(c.track===null){if(!Object.hasOwn(tracks,c.role))fail('Audio role does not exist.');delete tracks[c.role];}
        else{Audio.validateClip(c.track,s.timeline?.durationFrames);tracks[c.role]={...c.track,source:{...c.track.source}};}
        if(Object.keys(tracks).length)next.audio={version:2,tracks};else delete next.audio;break;
      }
      case 'updateAudioTrack':{
        keys(c,['op','role','changes']);Audio.role(c.role);if(s.audio?.version!==2||!Object.hasOwn(s.audio.tracks,c.role))fail('Audio role does not exist. Migrate legacy audio first.');
        keys(c.changes,['startFrame','trimStartFrame','durationFrames','gainPermille','muted']);if(!Object.keys(c.changes).length)fail('Audio changes cannot be empty.');
        next.audio={version:2,tracks:{...s.audio.tracks,[c.role]:{...s.audio.tracks[c.role],...c.changes}}};break;
      }
      case 'setSubtitles':{
        keys(c,['op','subtitles']);if(!Object.hasOwn(c,'subtitles'))fail('Subtitles operation requires a track or null.');
        if(c.subtitles===null){if(!Object.hasOwn(s,'subtitles'))return s;delete next.subtitles;break;}
        Subtitles.validate(c.subtitles,s.timeline?.durationFrames);
        next.subtitles={version:1,cues:c.subtitles.cues.map(cue=>({...cue}))};break;
      }
      case 'importSubtitles':{
        keys(c,['op','sourceFormat','text','startFrame','endFrame']);
        next.subtitles=Subtitles.parse(c.sourceFormat,c.text,{durationFrames:s.timeline?.durationFrames,
          ...(Object.hasOwn(c,'startFrame')?{startFrame:c.startFrame}:{}),...(Object.hasOwn(c,'endFrame')?{endFrame:c.endFrame}:{})});break;
      }
      case 'setCanvas':keys(c,['op','canvas']);next.canvas={...c.canvas};break;
      case 'rename':keys(c,['op','title']);next.title=c.title;break;
      case 'add':{
        keys(c,['op','asset','id']);checkResource(c.asset,true);
        const existing=s.assets.find(a=>a.id===c.asset.id);
        const a=existing||{...c.asset};
        next.assets=existing?s.assets:[...s.assets,a];next.elements=[...s.elements,defaultElement(s,a,c.id)];break;
      }
      case 'addExisting':{
        keys(c,['op','assetId','id']);const a=s.assets.find(a=>a.id===c.assetId);if(!a)fail('Asset not found.');
        next.elements=[...s.elements,defaultElement(s,a,c.id)];break;
      }
      case 'setHand':{
        keys(c,['op','id','hand']);find();if(!Object.hasOwn(c,'hand'))fail('Hand operation requires settings or null.');
        if(c.hand!==null)checkHand(c.hand);
        if(c.hand===null&&!Object.hasOwn(element,'hand')||c.hand!==null&&element.hand?.assetId===c.hand.assetId&&element.hand.size===c.hand.size&&element.hand.motion===c.hand.motion)return s;
        const changed={...element};if(c.hand===null)delete changed.hand;else changed.hand={...c.hand};
        next.elements=s.elements.map((e,i)=>i===index?changed:e);break;
      }
      case 'setExit':{
        keys(c,['op','id','exit']);find();if(!Object.hasOwn(c,'exit'))fail('Exit operation requires settings or null.');
        if(c.exit!==null)Exit.validate(c.exit);
        if(c.exit===null&&!Object.hasOwn(element,'exit')||c.exit!==null&&element.exit?.mode===c.exit.mode&&element.exit.holdFrames===c.exit.holdFrames&&element.exit.durationFrames===c.exit.durationFrames)return s;
        const changed={...element};if(c.exit===null)delete changed.exit;else changed.exit={...c.exit};
        next.elements=s.elements.map((e,i)=>i===index?changed:e);break;
      }
      case 'setEntrance':{
        keys(c,['op','id','entrance']);find();if(!Object.hasOwn(c,'entrance'))fail('Entrance operation requires a mode or null.');
        if(c.entrance!==null)Entrance.validate(c.entrance);
        if(c.entrance===null&&!Object.hasOwn(element,'entrance')||c.entrance===element.entrance)return s;
        const changed={...element};if(c.entrance===null)delete changed.entrance;else changed.entrance=c.entrance;
        next.elements=s.elements.map((e,i)=>i===index?changed:e);break;
      }
      case 'update':{
        keys(c,['op','id','changes']);find();keys(c.changes,['name','x','y','scale','rotation','visible']);
        next.elements=s.elements.map((e,i)=>i===index?{...e,...c.changes}:e);break;
      }
      case 'remove':keys(c,['op','id']);find();next.elements=s.elements.filter((_,i)=>i!==index);break;
      case 'removeUnusedAsset':{
        keys(c,['op','assetId']);
        if(!s.assets.some(a=>a.id===c.assetId))fail('Illustration asset not found.');
        if(s.elements.some(e=>e.assetId===c.assetId))fail('This Illustration is in use. Remove its instances before removing the unused asset.');
        next.assets=s.assets.filter(a=>a.id!==c.assetId);break;
      }
      case 'duplicate':keys(c,['op','id','newId']);find();next.elements=[...s.elements,{...element,id:c.newId,x:element.x+24,y:element.y+24}];break;
      case 'reorderLayers':{
        keys(c,['op','ids']);
        const byId=new Map(s.elements.map(e=>[e.id,e]));
        if(!Array.isArray(c.ids)||c.ids.length!==s.elements.length||new Set(c.ids).size!==c.ids.length||Array.from(c.ids).some(v=>!id(v)||!byId.has(v)))
          fail('Layer order must include each element exactly once.');
        if(c.ids.every((value,i)=>value===s.elements[i].id))return s;
        next.elements=c.ids.map(value=>byId.get(value));break;
      }
      case 'layer':{
        keys(c,['op','id','direction']);find();
        if(!['front','back','forward','backward'].includes(c.direction))fail('Invalid layer order.');
        const position=c.direction==='front'?s.elements.length-1:c.direction==='back'?0:c.direction==='forward'?Math.min(s.elements.length-1,index+1):Math.max(0,index-1);
        next.elements=s.elements.slice();next.elements.splice(index,1);next.elements.splice(position,0,element);break;
      }
      default:fail('Unsupported Scene operation.');
    }
    if(Object.hasOwn(s,'timeline')&&['add','addExisting','duplicate','remove'].includes(c.op))next.timeline=T.reconcile(s.timeline,next.elements,next.assets);
    validate(next,{deep:false});
    const usedAfter=serializedBytes(next);
    if(usedAfter>LIMITS.sceneBytes){
      const usedBefore=serializedBytes(s);
      // Permit only a strictly smaller revision for a legacy overbudget input.
      // No new/increasing/unchanged oversized revision is admitted.
      if(s.audio||s.subtitles||next.audio||next.subtitles||usedBefore<=LIMITS.sceneBytes||usedAfter>=usedBefore)throw sizeLimitError('Scene',budgetFor(next,usedAfter));
    }
    return next;
  }
  function serialize(s){validate(s);assertWithinSize(s);return JSON.stringify(s);}
  function open(text){if(typeof text!=='string'||text.length>LIMITS.sceneBytes||bytes(text)>LIMITS.sceneBytes)fail('Scene file is too large.');let s;try{s=JSON.parse(text);}catch{fail('The Scene file is not valid JSON.','INVALID_PROJECT');}return validate(s);}
  return Object.freeze({LIMITS,FORMATS,create,resource,parseIllustration,validate,inspect,fingerprint,apply,serialize,open,serializedBytes,sizeBudget,sizeLimitError,assertWithinSize});
});
