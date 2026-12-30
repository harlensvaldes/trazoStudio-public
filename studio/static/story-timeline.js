/* Story global time and non-overlapping visual fade; shared by browser and native player. */
(function(root,factory){
  const node=typeof module==='object'&&module.exports,api=factory(node?require('./story-document.js'):root.StoryDocument);
  if(node)module.exports=api;else root.StoryTimeline=api;
})(globalThis,Story=>{
  'use strict';
  const FPS=Story.FPS;
  const fail=message=>{throw Object.assign(new Error(message),{code:'INVALID_INPUT'});};
  function compile(story){
    Story.validate(story,{deep:false});let count=0;
    const segments=Object.freeze(story.scenes.map((e,i)=>{
      const startFrame=count,durationFrames=e.scene.timeline.durationFrames;count+=durationFrames;
      return Object.freeze({sceneId:e.id,sceneIndex:i,startFrame,durationFrames,endFrame:count});
    }));
    const incoming=story.scenes.map(e=>e.transition?.durationFrames??0);
    function evaluate(frameIndex){
      if(!Number.isSafeInteger(frameIndex)||frameIndex<0||frameIndex>=count)fail('Story frame index is outside the timeline.');
      const s=segments.find(v=>frameIndex>=v.startFrame&&frameIndex<v.endFrame),localFrame=frameIndex-s.startFrame;
      const a=incoming[s.sceneIndex],b=incoming[s.sceneIndex+1]??0;let fadeAlpha=0,transitionPhase=null;
      if(a&&localFrame<a){fadeAlpha=(a-1-localFrame)/(a-1);transitionPhase='incoming';}
      else if(b&&localFrame>=s.durationFrames-b){fadeAlpha=(localFrame-(s.durationFrames-b))/(b-1);transitionPhase='outgoing';}
      return {frameIndex,fps:FPS,sceneId:s.sceneId,sceneIndex:s.sceneIndex,sceneStartFrame:s.startFrame,sceneDurationFrames:s.durationFrames,localFrame,fadeAlpha,transitionPhase};
    }
    return Object.freeze({segments,count,fps:FPS,evaluate});
  }
  function applyFade(ctx,width,height,alpha){
    if(!Number.isFinite(alpha)||alpha<0||alpha>1)fail('Invalid Story fade alpha.');
    if(alpha===0)return;
    ctx.save();try{ctx.setTransform(1,0,0,1,0,0);ctx.globalCompositeOperation='source-over';ctx.fillStyle='#000000';ctx.globalAlpha=alpha;ctx.fillRect(0,0,width,height);}finally{ctx.restore();}
  }
  return Object.freeze({compile,evaluate:(s,i)=>compile(s).evaluate(i),applyFade});
});
