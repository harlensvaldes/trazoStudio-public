/* Native browser Story playback: select the shared Scene renderer for a
   global frame, copy its actual output, then apply the shared transition. */
(function(root){
  'use strict';
  const D=root.StoryDocument,T=root.StoryTimeline,Scene=root.SceneDocument,Transition=root.StoryTransitionRender;
  const abort=()=>new DOMException('Story preview was cancelled.','AbortError');
  const fail=message=>{throw Object.assign(Error(message),{code:'INVALID_PROJECT'});};
  async function prepare(story,{profile='preview',previewEdge,initialFrame=0,signal}={}){
    const checkOuter=()=>{if(signal?.aborted)throw abort();};checkOuter();D.validate(story);
    const plan=T.compile(story),fingerprint=D.fingerprint(story);if(!plan.count)fail('Add at least one Scene to preview the Story.');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    let active=null,pending=null,disposed=false,sequence=0,dimensionsSet=false,bridgeCache=null,tail=Promise.resolve();
    function check(ticket){checkOuter();if(disposed||ticket!==sequence)throw abort();}
    function releaseActive(){active?.player.dispose();active=null;}
    function clearBridge(){if(bridgeCache){for(const source of [bridgeCache.from,bridgeCache.to])source.canvas.width=source.canvas.height=1;bridgeCache=null;}}
    async function activate(sceneIndex,ticket){
      check(ticket);const entry=story.scenes[sceneIndex];
      if(!entry)fail('The story frame does not match its Scene.');
      if(active?.id===entry.id)return active;
      releaseActive();const controller=new AbortController(),cancel=()=>controller.abort();signal?.addEventListener('abort',cancel,{once:true});pending=controller;
      let player=null;
      try{
        player=await root.SceneInteractive.prepare(entry.scene,{profile,...(previewEdge===undefined?{}:{previewEdge}),signal:controller.signal});
        check(ticket);if(controller.signal.aborted)throw abort();
        const sceneFingerprint=Scene.fingerprint(entry.scene);
        if(player.fingerprint!==sceneFingerprint||player.count!==entry.scene.timeline.durationFrames||player.fps!==plan.fps)fail('The native Scene preview does not match the Story snapshot.');
        if(dimensionsSet&&(player.width!==canvas.width||player.height!==canvas.height))fail('Story Scenes must render at the same dimensions.');
        if(!dimensionsSet){canvas.width=player.width;canvas.height=player.height;dimensionsSet=true;}
        active={id:entry.id,player,sceneFingerprint};player=null;return active;
      }finally{if(player)player.dispose();if(pending===controller)pending=null;signal?.removeEventListener('abort',cancel);}
    }
    function nativeFrame(loaded,localFrame){
      const result=loaded.player.frame(localFrame);
      if(!result.canvas||result.canvas.width!==canvas.width||result.canvas.height!==canvas.height||result.evaluation?.frameIndex!==localFrame)fail('The native Scene frame does not match the Story mapping.');
      return result;
    }
    async function capture(sceneIndex,localFrame,ticket){
      const loaded=await activate(sceneIndex,ticket);check(ticket);
      const result=nativeFrame(loaded,localFrame),snapshot=document.createElement('canvas');
      snapshot.width=canvas.width;snapshot.height=canvas.height;snapshot.getContext('2d').drawImage(result.canvas,0,0);
      return {canvas:snapshot,evaluation:result.evaluation,fingerprint:loaded.sceneFingerprint};
    }
    async function getBridge(mapping,ticket){
      if(bridgeCache?.startFrame===mapping.startFrame)return bridgeCache;
      clearBridge();let from,to;
      try{
        from=await capture(mapping.fromSceneIndex,mapping.fromLocalFrame,ticket);releaseActive();check(ticket);
        to=await capture(mapping.toSceneIndex,mapping.toLocalFrame,ticket);check(ticket);
        bridgeCache={startFrame:mapping.startFrame,from,to};return bridgeCache;
      }catch(error){for(const source of [from,to])if(source)source.canvas.width=source.canvas.height=1;throw error;}
      finally{releaseActive();}
    }
    function dispose(){if(disposed)return;disposed=true;sequence++;pending?.abort();releaseActive();clearBridge();canvas.width=canvas.height=1;}
    // Preparation of initial Scene is enough to establish the output dimensions.
    // The bridge endpoints are obtained only on the first actual frame request.
    try{const m=plan.evaluate(initialFrame);await activate(m.kind==='transition'?m.fromSceneIndex:m.sceneIndex,sequence);}
    catch(error){dispose();throw error;}
    function frame(index){
      check(sequence);const mapping=plan.evaluate(index),ticket=++sequence;
      // Cancel obsolete preparation, and drain it before beginning another.
      // No overlap between two Scene preparations, even under rapid scrub.
      pending?.abort();
      const task=tail.then(async()=>{
        check(ticket);
        if(mapping.kind==='transition'){
          const {from,to}=await getBridge(mapping,ticket);check(ticket);
          Transition.drawBridge(ctx,canvas.width,canvas.height,from.canvas,to.canvas,mapping.mode,mapping.progress);
          return {canvas,evaluation:{...mapping,durationFrames:plan.count,fromSceneFingerprint:from.fingerprint,toSceneFingerprint:to.fingerprint,fromScene:from.evaluation,toScene:to.evaluation}};
        }
        clearBridge();const loaded=await activate(mapping.sceneIndex,ticket);check(ticket);
        const result=nativeFrame(loaded,mapping.localFrame);
        ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(result.canvas,0,0);T.applyFade(ctx,canvas.width,canvas.height,mapping.fadeAlpha);
        return {canvas,evaluation:{...mapping,sceneFingerprint:loaded.sceneFingerprint,scene:result.evaluation}};
      });
      tail=task.catch(()=>{});return task;
    }
    return Object.freeze({width:canvas.width,height:canvas.height,fps:plan.fps,count:plan.count,fingerprint,profile,frame,dispose});
  }
  root.StoryInteractive=Object.freeze({prepare});
})(globalThis);