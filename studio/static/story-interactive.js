/* Native browser Story playback: select the shared Scene renderer for a
   global frame, copy its actual output, then apply the shared transition. */
(function(root){
  'use strict';
  const D=root.StoryDocument,T=root.StoryTimeline,Scene=root.SceneDocument;
  const abort=()=>new DOMException('Story preview was cancelled.','AbortError');
  const fail=message=>{throw Object.assign(Error(message),{code:'INVALID_PROJECT'});};
  async function prepare(story,{profile='preview',previewEdge,initialFrame=0,signal}={}){
    const checkOuter=()=>{if(signal?.aborted)throw abort();};checkOuter();D.validate(story);
    const plan=T.compile(story),fingerprint=D.fingerprint(story);if(!plan.count)fail('Add at least one Scene to preview the Story.');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    let active=null,pending=null,disposed=false,sequence=0,dimensionsSet=false;
    function check(){checkOuter();if(disposed)throw abort();}
    function cancelPending(){const p=pending;pending=null;p?.controller.abort();}
    async function activate(index){
      check();const mapping=plan.evaluate(index),entry=story.scenes[mapping.sceneIndex];
      if(!entry||entry.id!==mapping.sceneId)fail('The story frame does not match its Scene.');
      if(active?.id===entry.id){if(pending)cancelPending();return active;}
      if(pending?.id===entry.id)return pending.promise;
      cancelPending();active?.player.dispose();active=null;const controller=new AbortController(),cancel=()=>controller.abort();signal?.addEventListener('abort',cancel,{once:true});
      const task={id:entry.id,controller,promise:null};pending=task;
      task.promise=(async()=>{
        let player=null;
        try{
          player=await root.SceneInteractive.prepare(entry.scene,{profile,...(previewEdge===undefined?{}:{previewEdge}),signal:controller.signal});
          check();if(pending!==task||controller.signal.aborted)throw abort();
          const sceneFingerprint=Scene.fingerprint(entry.scene);
          if(player.fingerprint!==sceneFingerprint||player.count!==entry.scene.timeline.durationFrames||player.fps!==plan.fps)fail('The native Scene preview does not match the Story snapshot.');
          if(dimensionsSet&&(player.width!==canvas.width||player.height!==canvas.height))fail('Story Scenes must render at the same dimensions.');
          if(!dimensionsSet){canvas.width=player.width;canvas.height=player.height;dimensionsSet=true;}
          active={id:entry.id,player,sceneFingerprint};player=null;return active;
        }finally{if(player)player.dispose();if(pending===task)pending=null;signal?.removeEventListener('abort',cancel);}
      })();
      return task.promise;
    }
    function dispose(){if(disposed)return;disposed=true;sequence++;cancelPending();active?.player.dispose();active=null;canvas.width=canvas.height=1;}
    try{await activate(initialFrame);}catch(error){dispose();throw error;}
    async function frame(index){
      check();const ticket=++sequence,mapping=plan.evaluate(index),loaded=await activate(index);check();if(ticket!==sequence)throw abort();
      const result=loaded.player.frame(mapping.localFrame);
      if(!result.canvas||result.canvas.width!==canvas.width||result.canvas.height!==canvas.height||result.evaluation?.frameIndex!==mapping.localFrame)fail('The native Scene frame does not match the Story mapping.');
      // Never apply the outgoing/incoming fade to SceneInteractive's cached
      // raster; future random seeks must see its unchanged native Scene.
      ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(result.canvas,0,0);T.applyFade(ctx,canvas.width,canvas.height,mapping.fadeAlpha);
      return {canvas,evaluation:{...mapping,sceneFingerprint:loaded.sceneFingerprint,scene:result.evaluation}};
    }
    return Object.freeze({width:canvas.width,height:canvas.height,fps:plan.fps,count:plan.count,fingerprint,profile,frame,dispose});
  }
  root.StoryInteractive=Object.freeze({prepare});
})(globalThis);
