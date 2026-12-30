/* Local Story audio transport. Sample windows and effective gains come from
   the same SceneAudio plan used by Scene and native MP4; no alternate mixer. */
(function(root){
  'use strict';
  const A=root.SceneAudio,SR=A.SAMPLE_RATE,SPF=A.SAMPLES_PER_FRAME;
  function create(){
    let context=null,clock=null;
    const nodes=[],buffers=new Map();
    function stop(){clock=null;for(const item of nodes.splice(0)){try{item.node.stop();}catch{}item.node.disconnect();item.gain.disconnect();}}
    async function unlock(){
      if(!context){const AudioContext=root.AudioContext||root.webkitAudioContext;if(!AudioContext)throw new Error('Web Audio is unavailable.');context=new AudioContext({sampleRate:SR});}
      await context.resume();if(context.state!=='running')throw new Error('Web Audio could not start.');
    }
    function buffer(source){
      if(buffers.has(source.digest))return buffers.get(source.digest);
      const bytes=A.decode(source),samples=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),data=context.createBuffer(2,source.sampleCount,SR),left=data.getChannelData(0),right=data.getChannelData(1);
      for(let i=0;i<source.sampleCount;i++){left[i]=samples.getInt16(i*4,true)/32768;right[i]=samples.getInt16(i*4+2,true)/32768;}
      buffers.set(source.digest,data);return data;
    }
    function start(scene,localFrame){
      stop();if(!scene.audio){buffers.clear();return false;}
      if(!context||context.state!=='running')throw new Error('Web Audio preview is not running.');
      const mix=A.mixPlan(scene.audio,scene.timeline.durationFrames),tracks=A.tracks(scene.audio),sceneSample=localFrame*SPF;
      const keep=new Set(Object.values(tracks).map(a=>a.source.digest));for(const key of buffers.keys())if(!keep.has(key))buffers.delete(key);
      try{
        for(const role of ['voice','music']){
          const range=mix.tracks[role];if(!range)continue;
          const relative=Math.max(0,sceneSample-range.sceneStartSample),delay=Math.max(0,range.sceneStartSample-sceneSample),available=Math.min(range.availableSamples-relative,range.durationSamples-relative);
          if(available>0&&range.effectiveGain>0){const data=buffer(tracks[role].source),node=context.createBufferSource(),gain=context.createGain();node.buffer=data;gain.gain.value=range.effectiveGain;node.connect(gain);gain.connect(context.destination);nodes.push({node,gain,delay,offset:range.sourceStartSample+relative,available});}
        }
        const when=context.currentTime+.035;clock={when};for(const item of nodes)item.node.start(when+item.delay/SR,item.offset/SR,item.available/SR);return true;
      }catch(error){stop();throw error;}
    }
    function elapsedMs(){return clock?Math.max(0,(context.currentTime-clock.when)*1000):null;}
    function release(){stop();buffers.clear();}
    function dispose(){release();if(context){void context.close().catch(()=>{});context=null;}}
    return Object.freeze({unlock,start,stop,elapsedMs,release,dispose});
  }
  root.StoryAudioPreview=Object.freeze({create});
})(globalThis);
