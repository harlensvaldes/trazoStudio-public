/* Story document: composition between complete editable Scenes. Shared DOM-free core. */
(function(root,factory){
  const node=typeof module==='object'&&module.exports;
  const api=factory(node?require('./scene-document.js'):root.SceneDocument,node?require('../herramientas/trazos-deterministas/src/canonical.js'):root.TrazosDeterministas.canonical);
  if(node)module.exports=api;else root.StoryDocument=api;
})(globalThis,(Scene,C)=>{
  'use strict';
  const LIMITS=Object.freeze({scenes:24,sceneFrames:600,totalFrames:9000,storyBytes:64*1024*1024,transitionFrames:300,side:4096,pixels:16777216});
  const FPS=30;
  const fail=(message,code='INVALID_INPUT')=>{throw Object.assign(new Error(message),{code});};
  const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const keys=(v,allowed)=>{if(!plain(v)||Object.keys(v).some(k=>!allowed.includes(k)))fail('Unsupported Story properties.');};
  const label=v=>typeof v==='string'&&v.trim().length>0&&v.length<=120;
  const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
  const bytes=v=>new TextEncoder().encode(v).length;
  const frames=e=>e.scene.timeline.durationFrames;
  const BRIDGE_MODES=Object.freeze(['fade-black','fade-white','crossfade','push-left','push-right','push-up','push-down']);
  const bridgeFrames=e=>e.transition?.placement==='between'?e.transition.durationFrames:0;
  const legacyFadeFrames=e=>e.transition?.mode==='fade-black'&&!Object.hasOwn(e.transition,'placement')?e.transition.durationFrames:0;
  const durationFrames=s=>s.scenes.reduce((n,e)=>n+frames(e)+bridgeFrames(e),0);
  function canvas(v){
    keys(v,['width','height']);const {width:w,height:h}=v;
    if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<64||h<64||w>LIMITS.side||h>LIMITS.side||w*h>LIMITS.pixels)fail('Story format is outside supported limits.');
  }
  function transition(v){
    keys(v,['mode','durationFrames','placement']);
    if(!Number.isSafeInteger(v.durationFrames)||v.durationFrames<2||v.durationFrames>LIMITS.transitionFrames)fail('Story transitions require 2 to 300 frames. Omit the transition for a cut.');
    if(Object.hasOwn(v,'placement')){
      if(v.placement!=='between'||!BRIDGE_MODES.includes(v.mode))fail('Unsupported between-Scene transition mode or placement.');
    }else if(v.mode!=='fade-black')fail('New transitions require explicit placement between Scenes. Legacy fade-black is the only mode without placement.');
  }
  // Count the exact JSON UTF-8 bytes without materializing copies of embedded
  // Scene payloads during metadata edits. Scene uses the same canonical byte count.
  const outerBytes=s=>bytes(JSON.stringify({...s,scenes:s.scenes.map(e=>({...e,scene:null}))}));
  function serializedBytes(s){return outerBytes(s)+s.scenes.reduce((n,e)=>n+Scene.serializedBytes(e.scene)-4,0);}
  function sizeBudget(s){
    const contributors=[],scenes=[];
    for(const [sceneIndex,e] of s.scenes.entries()){
      const budget=Scene.sizeBudget(e.scene);
      scenes.push({sceneId:e.id,sceneTitle:e.scene.title,bytes:budget.usedBytes});
      for(const row of budget.contributors)contributors.push({...row,sceneId:e.id,sceneTitle:e.scene.title,sceneIndex});
    }
    contributors.sort((a,b)=>b.bytes-a.bytes);
    const limitBytes=LIMITS.storyBytes,usedBytes=outerBytes(s)+scenes.reduce((n,e)=>n+e.bytes-4,0);
    return {limitBytes,usedBytes,remainingBytes:Math.max(0,limitBytes-usedBytes),excessBytes:Math.max(0,usedBytes-limitBytes),fits:usedBytes<=limitBytes,
      metadataBytes:usedBytes-contributors.reduce((n,c)=>n+c.bytes,0),contributors,scenes};
  }
  function checkScene(s,dimensions,deep){
    Scene.validate(s,{deep});
    if(s.canvas.width!==dimensions.width||s.canvas.height!==dimensions.height)fail('Scene format differs from the Story format; change it explicitly in Scene before importing.');
    if(!s.timeline||s.timeline.fps!==FPS)fail('A Scene requires an explicit 30 FPS timeline before importing.');
    if(s.timeline.durationFrames>LIMITS.sceneFrames)fail('Each Story scene is limited to 600 frames (20 seconds).','FRAME_LIMIT');
  }
  function validate(s,{deep=true}={}){
    keys(s,['format','version','title','canvas','scenes']);
    if(s.format!=='trazo-story'||s.version!==1||!label(s.title)||!Array.isArray(s.scenes)||s.scenes.length>LIMITS.scenes)fail('Invalid Story format.','INVALID_PROJECT');
    canvas(s.canvas);let total=0;const ids=new Set();
    for(let i=0;i<s.scenes.length;i++){
      const e=s.scenes[i];keys(e,['id','scene','transition']);
      if(!id(e.id)||ids.has(e.id))fail('Invalid or duplicate Story scene ID.');ids.add(e.id);
      if(Object.hasOwn(e,'transition')){if(!i)fail('The first scene must have no incoming transition.');transition(e.transition);}
      checkScene(e.scene,s.canvas,false);total+=frames(e)+bridgeFrames(e);
      if(total>LIMITS.totalFrames)fail('A Story is limited to 9000 frames (300 seconds), including inserted transitions.','FRAME_LIMIT');
    }
    for(let i=0;i<s.scenes.length;i++){
      const e=s.scenes[i],incoming=legacyFadeFrames(e),outgoing=i+1<s.scenes.length?legacyFadeFrames(s.scenes[i+1]):0;
      if(incoming+outgoing>frames(e))fail('Incoming and outgoing legacy fade durations cannot overlap or exceed the Scene timeline.');
    }
    if(serializedBytes(s)>LIMITS.storyBytes)throw Scene.sizeLimitError('Story',sizeBudget(s));
    if(deep)for(const e of s.scenes)checkScene(e.scene,s.canvas,true);
    return s;
  }
  function create(configuration={}){
    keys(configuration,['title','width','height']);const {title='Untitled story',width=1920,height=1080}=configuration;
    return validate({format:'trazo-story',version:1,title,canvas:{width,height},scenes:[]});
  }
  function metadata(s){
    return {format:s.format,version:s.version,title:s.title,canvas:s.canvas,scenes:s.scenes.map(e=>({id:e.id,title:e.scene.title,fingerprint:Scene.fingerprint(e.scene),durationFrames:frames(e),...(Object.hasOwn(e,'transition')?{transition:e.transition}:{})})),durationFrames:durationFrames(s),fps:FPS};
  }
  function fingerprint(s){validate(s,{deep:false});return C.fingerprint(metadata(s)).value;}
  function inspect(s){validate(s,{deep:false});const summary=metadata(s),budget=sizeBudget(s);return {...summary,fingerprint:C.fingerprint(summary).value,serializedBytes:budget.usedBytes,sizeBudget:budget};}
  function apply(s,c,{expected}={}){
    validate(s,{deep:false});if(expected!==undefined&&expected!==C.fingerprint(metadata(s)).value)fail('The Story revision has changed.','STALE_REVISION');
    if(!plain(c)||typeof c.op!=='string')fail('Invalid Story operation.');
    const next={...s},index=()=>{const i=s.scenes.findIndex(e=>e.id===c.id);if(i<0)fail('Scene not found in Story.');return i;};
    switch(c.op){
      case 'rename':keys(c,['op','title']);next.title=c.title;break;
      case 'setCanvas':{
        keys(c,['op','canvas']);canvas(c.canvas);if(c.canvas.width===s.canvas.width&&c.canvas.height===s.canvas.height)return s;
        if(s.scenes.length)fail('Change Story format before importing scenes; existing Scenes are not resized.');next.canvas={...c.canvas};break;
      }
      case 'addScene':keys(c,['op','id','scene']);checkScene(c.scene,s.canvas,false);next.scenes=[...s.scenes,{id:c.id,scene:c.scene}];break;
      case 'replaceScene':{
        keys(c,['op','id','scene']);const i=index();checkScene(c.scene,s.canvas,false);next.scenes=s.scenes.map((e,j)=>j===i?{...e,scene:c.scene}:e);break;
      }
      case 'removeScene':{
        keys(c,['op','id']);const i=index();next.scenes=s.scenes.filter((_,j)=>j!==i);break;
      }
      case 'reorderScenes':{
        keys(c,['op','ids']);const byId=new Map(s.scenes.map(e=>[e.id,e]));
        if(!Array.isArray(c.ids)||c.ids.length!==s.scenes.length||new Set(c.ids).size!==s.scenes.length||Array.from(c.ids).some(v=>!id(v)||!byId.has(v)))fail('Story order must include each scene exactly once.');
        if(c.ids.every((value,i)=>value===s.scenes[i].id))return s;next.scenes=c.ids.map(value=>byId.get(value));break;
      }
      case 'setTransition':{
        keys(c,['op','id','transition']);const i=index();if(!Object.hasOwn(c,'transition'))fail('Transition operation requires a transition or null for a cut.');
        const e={...s.scenes[i]};if(c.transition===null){if(!Object.hasOwn(e,'transition'))return s;delete e.transition;}else{transition(c.transition);e.transition={...c.transition};}
        next.scenes=s.scenes.map((entry,j)=>j===i?e:entry);break;
      }
      default:fail('Unsupported Story operation.');
    }
    validate(next,{deep:false});
    if(c.op==='addScene'||c.op==='replaceScene')checkScene(c.scene,s.canvas,true);
    return next;
  }
  function serialize(s){validate(s);const value=JSON.stringify(s);if(bytes(value)>LIMITS.storyBytes)fail('Story file is too large (maximum 64 MiB).','PROJECT_TOO_LARGE');return value;}
  function open(text){
    if(typeof text!=='string'||text.length>LIMITS.storyBytes||bytes(text)>LIMITS.storyBytes)fail('Story file is too large (maximum 64 MiB).','PROJECT_TOO_LARGE');
    let s;try{s=JSON.parse(text);}catch{fail('The Story file is not valid JSON.','INVALID_PROJECT');}return validate(s);
  }
  return Object.freeze({LIMITS,FPS,BRIDGE_MODES,create,validate,inspect,fingerprint,apply,serialize,open,serializedBytes,sizeBudget,durationFrames,bridgeFrames,legacyFadeFrames});
});
