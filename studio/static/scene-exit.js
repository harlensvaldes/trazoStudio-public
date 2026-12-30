/* Scene Exit/Hold: deterministic lifecycle after the final native drawing clip.
   No timeline duplication, persisted coordinates or secondary renderer. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./scene-entrance.js'):root.SceneEntrance);if(typeof module==='object'&&module.exports)module.exports=api;else root.SceneExit=api;})(globalThis,Entrance=>{
  'use strict';
  const modes=Entrance.modes,MAX_FRAMES=18000;
  const fail=message=>{throw Object.assign(Error(message),{code:'INVALID_INPUT'});};
  function validate(value){
    const keys=['mode','holdFrames','durationFrames'];
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k))||
      !modes.includes(value.mode)||!Number.isSafeInteger(value.holdFrames)||value.holdFrames<0||value.holdFrames>MAX_FRAMES||
      !Number.isSafeInteger(value.durationFrames)||value.durationFrames<1||value.durationFrames>MAX_FRAMES||
      (value.mode==='instant'?value.durationFrames!==1:value.durationFrames<2))
      fail('Invalid Exit animation: hold uses integer frames; Instant requires one frame and animated exits at least two.');
    return value;
  }
  function requiredEnd(element,finalClipEnd){
    if(!Object.hasOwn(element,'exit'))return finalClipEnd;
    const c=validate(element.exit);return finalClipEnd+c.holdFrames+c.durationFrames;
  }
  function schedule(element,timeline){
    if(!timeline)return null;
    const clips=timeline.clips.filter(c=>c.elementId===element.id);
    if(!clips.length)return null;
    const finalClipEnd=Math.max(...clips.map(c=>c.startFrame+c.durationFrames)),c=Object.hasOwn(element,'exit')?validate(element.exit):null;
    const holdStart=finalClipEnd,holdEnd=c?finalClipEnd+c.holdFrames:timeline.durationFrames;
    return {elementId:element.id,mode:c?.mode??null,finalClipEnd,holdStart,holdEnd,exitStart:c?holdEnd:null,
      exitEnd:c?holdEnd+c.durationFrames:null,holdFrames:c?.holdFrames??holdEnd-holdStart,durationFrames:c?.durationFrames??0};
  }
  function phase(s,index){
    if(!s||!Number.isSafeInteger(index)||index<0)fail('Invalid Exit timeline frame.');
    if(index<s.finalClipEnd)return 'pending';
    if(s.mode===null||index<s.exitStart)return 'hold';
    return index<s.exitEnd?'exiting':'hidden';
  }
  function evaluate(element,asset,canvas,s,frameIndex){
    if(!s||s.mode===null)return null;
    const state=phase(s,frameIndex);if(state==='pending')return null;
    const {x,y,scale}=element;
    if(state==='hold')return {...s,phase:state,progress:0,x,y,scale,opacity:1};
    const p=state==='hidden'||s.mode==='instant'?1:Entrance.ease((frameIndex-s.exitStart)/(s.durationFrames-1));
    if(p===0)return {...s,phase:state,progress:0,x,y,scale,opacity:1};
    const {dx,dy}=Entrance.edgeDelta(element,asset,canvas,s.mode);
    return {...s,phase:state,progress:p,x:x+dx*p,y:y+dy*p,scale:s.mode==='scale'?scale*(1-p):scale,
      opacity:s.mode==='fade'?1-p:p===1?0:1};
  }
  // Same resolved lifecycle, visibility and cache policy for every renderer.
  function resolve(timed,elements,assets,canvas,index){
    const poses=[],transforms=new Map(),hiddenIds=new Set();let animating=false;
    for(const s of timed.exitItems??[]){const e=elements.get(s.elementId);if(!e?.visible||s.phase==='pending')continue;
      const p=evaluate(e,assets.get(e.assetId),canvas,s,index);poses.push(p);
      if(p.phase==='exiting'){animating=true;transforms.set(e.id,p);}
      if(p.opacity===0)hiddenIds.add(e.id);
    }
    return {poses,transforms,hiddenIds,animating};
  }
  return Object.freeze({modes,validate,requiredEnd,schedule,phase,evaluate,resolve});
});
