/* Story global frame grid: immutable Scene segments, legacy fades, and explicit inserted bridges. */
(function(root,factory){
  const node=typeof module==='object'&&module.exports,api=factory(node?require('./story-document.js'):root.StoryDocument);
  if(node)module.exports=api;else root.StoryTimeline=api;
})(globalThis,Story=>{
  'use strict';
  const FPS=Story.FPS;
  const fail=message=>{throw Object.assign(new Error(message),{code:'INVALID_INPUT'});};
  function compile(story){
    Story.validate(story,{deep:false});let count=0;
    const segments=[],bridges=[],intervals=[];
    for(const [i,e] of story.scenes.entries()){
      const n=Story.bridgeFrames(e);
      if(n){
        const from=segments[i-1],startFrame=count;count+=n;
        const bridge=Object.freeze({mode:e.transition.mode,startFrame,endFrame:count,durationFrames:n,
          fromSceneId:from.sceneId,fromSceneIndex:from.sceneIndex,fromLocalFrame:from.durationFrames-1,
          toSceneId:e.id,toSceneIndex:i,toLocalFrame:0});
        bridges.push(bridge);intervals.push(Object.freeze({kind:'transition',...bridge}));
      }
      const startFrame=count,durationFrames=e.scene.timeline.durationFrames;count+=durationFrames;
      const segment=Object.freeze({sceneId:e.id,sceneIndex:i,startFrame,durationFrames,endFrame:count});
      segments.push(segment);intervals.push(Object.freeze({kind:'scene',...segment}));
    }
    Object.freeze(segments);Object.freeze(bridges);Object.freeze(intervals);
    const incoming=story.scenes.map(e=>Story.legacyFadeFrames(e));
    function evaluate(frameIndex){
      if(!Number.isSafeInteger(frameIndex)||frameIndex<0||frameIndex>=count)fail('Story frame index is outside the timeline.');
      const s=intervals.find(v=>frameIndex>=v.startFrame&&frameIndex<v.endFrame);
      if(s.kind==='transition'){
        const {kind,durationFrames:transitionDurationFrames,...bridge}=s,offset=frameIndex-s.startFrame;
        return {kind,frameIndex,fps:FPS,...bridge,transitionDurationFrames,offset,progress:(offset+1)/(transitionDurationFrames+1)};
      }
      const localFrame=frameIndex-s.startFrame;
      const a=incoming[s.sceneIndex],b=incoming[s.sceneIndex+1]??0;let fadeAlpha=0,transitionPhase=null;
      if(a&&localFrame<a){fadeAlpha=(a-1-localFrame)/(a-1);transitionPhase='incoming';}
      else if(b&&localFrame>=s.durationFrames-b){fadeAlpha=(localFrame-(s.durationFrames-b))/(b-1);transitionPhase='outgoing';}
      return {frameIndex,fps:FPS,sceneId:s.sceneId,sceneIndex:s.sceneIndex,sceneStartFrame:s.startFrame,sceneDurationFrames:s.durationFrames,localFrame,fadeAlpha,transitionPhase};
    }
    return Object.freeze({segments,bridges,intervals,count,fps:FPS,evaluate});
  }
  function applyFade(ctx,width,height,alpha){
    if(!Number.isFinite(alpha)||alpha<0||alpha>1)fail('Invalid Story fade alpha.');
    if(alpha===0)return;
    ctx.save();try{ctx.setTransform(1,0,0,1,0,0);ctx.globalCompositeOperation='source-over';ctx.fillStyle='#000000';ctx.globalAlpha=alpha;ctx.fillRect(0,0,width,height);}finally{ctx.restore();}
  }
  return Object.freeze({compile,evaluate:(s,i)=>compile(s).evaluate(i),applyFade});
});
