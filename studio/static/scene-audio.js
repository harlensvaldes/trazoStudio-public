/* Native Scene audio: canonical stereo PCM, integer frame/sample timing shared by Studio and Headless. */
(function(root,factory){
  const node=typeof module==='object'&&module.exports;
  const api=factory(node?require('../herramientas/trazos-deterministas/src/canonical.js'):root.TrazosDeterministas.canonical);
  if(node)module.exports=api;else root.SceneAudio=api;
})(globalThis,C=>{
  'use strict';
  const FPS=30,SAMPLE_RATE=48000,CHANNELS=2,SAMPLES_PER_FRAME=1600,MAX_SAMPLES=180*SAMPLE_RATE,MAX_PAYLOAD=Math.ceil(MAX_SAMPLES*4/3)*4;
  const fail=message=>{throw Object.assign(new Error(message),{code:'INVALID_INPUT'});};
  const keys=(v,allowed)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!allowed.includes(k)))fail('Unsupported audio properties.');};
  const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
  function validateSource(source,{deep=true}={}){
    keys(source,['name','digest','format','sampleRate','channels','sampleCount','payload']);
    if(typeof source.name!=='string'||!source.name.trim()||source.name.length>120||!(/^[a-f0-9]{64}$/.test(source.digest))||source.format!=='pcm-s16le'||source.sampleRate!==SAMPLE_RATE||source.channels!==CHANNELS||!integer(source.sampleCount,1,MAX_SAMPLES)||typeof source.payload!=='string'||source.payload.length!==Math.ceil(source.sampleCount*4/3)*4)fail('Invalid canonical audio source.');
    if(deep){const raw=decode(source);if(C.sha256(raw)!==source.digest)fail('Audio source digest does not match.');}
    return source;
  }
  function decode(source){
    validateSource(source,{deep:false});
    const p=source.payload,expected=source.sampleCount*4,padding=(3-expected%3)%3;
    if(!/^[A-Za-z0-9+/]*={0,2}$/.test(p)||p.endsWith('='.repeat(padding+1))||(padding&&!p.endsWith('='.repeat(padding))))fail('Invalid canonical audio base64.');
    const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    if(padding&& (alphabet.indexOf(p[p.length-padding-1]) & (padding===1?3:15)))fail('Noncanonical audio base64.');
    let raw;
    try{if(typeof Buffer!=='undefined')raw=Buffer.from(p,'base64');else {const bin=atob(p);raw=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)raw[i]=bin.charCodeAt(i);}}catch{fail('Invalid audio base64.');}
    if(raw.length!==expected)fail('Audio sample count does not match.');return raw;
  }
  const ROLES=Object.freeze(['voice','music']);
  const CLIP_KEYS=['source','startFrame','trimStartFrame','durationFrames','gainPermille','muted'];
  function role(value){if(!ROLES.includes(value))fail('Audio role must be Voice or Music.');return value;}
  function validateClip(clip,durationFrames,{deep=true}={}){
    keys(clip,CLIP_KEYS);
    validateSource(clip.source,{deep});
    const sourceFrames=Math.ceil(clip.source.sampleCount/SAMPLES_PER_FRAME);
    if(!integer(durationFrames,1,18000)||!integer(clip.startFrame,0,durationFrames-1)||!integer(clip.trimStartFrame,0,sourceFrames-1)||!integer(clip.durationFrames,1,sourceFrames)||clip.startFrame+clip.durationFrames>durationFrames||clip.trimStartFrame+clip.durationFrames>sourceFrames||!integer(clip.gainPermille,0,1000)||typeof clip.muted!=='boolean')fail('Audio clip is outside its source or Scene timeline.');
    return clip;
  }
  function tracks(audio){
    if(!audio)return {};
    if(audio.version===1){const {version,...clip}=audio;return {voice:clip};}
    if(audio.version===2)return audio.tracks;
    fail('Unsupported audio version.');
  }
  function validate(audio,durationFrames,{deep=true}={}){
    if(audio?.version===1){keys(audio,['version',...CLIP_KEYS]);const {version,...clip}=audio;validateClip(clip,durationFrames,{deep});}
    else if(audio?.version===2){
      keys(audio,['version','tracks']);keys(audio.tracks,ROLES);
      if(!Object.keys(audio.tracks).length)fail('At least one audio role is required.');
      for(const r of ROLES)if(Object.hasOwn(audio.tracks,r))validateClip(audio.tracks[r],durationFrames,{deep});
    }else fail('Unsupported audio version.');
    return audio;
  }
  function clipMetadata(clip){const {payload,...source}=clip.source;return {...clip,source};}
  function metadata(audio){
    if(audio.version===1)return clipMetadata(audio);
    return {version:2,tracks:Object.fromEntries(ROLES.filter(r=>Object.hasOwn(audio.tracks,r)).map(r=>[r,clipMetadata(audio.tracks[r])]))};
  }
  function sampleRange(audio,sceneDurationFrames){
    if(audio?.version===1)validate(audio,sceneDurationFrames,{deep:false});else validateClip(audio,sceneDurationFrames,{deep:false});
    const sceneStartSample=audio.startFrame*SAMPLES_PER_FRAME,sourceStartSample=audio.trimStartFrame*SAMPLES_PER_FRAME,durationSamples=audio.durationFrames*SAMPLES_PER_FRAME;
    return {sceneStartSample,sourceStartSample,durationSamples,availableSamples:Math.min(durationSamples,audio.source.sampleCount-sourceStartSample),sceneSamples:sceneDurationFrames*SAMPLES_PER_FRAME,gainPermille:audio.gainPermille,muted:audio.muted};
  }
  // Fixed headroom across the whole scene only when two positive, unmuted
  // clip intervals overlap. No dynamic gain jumps, ducking or hidden timing.
  function mixPlan(audio,sceneDurationFrames){
    validate(audio,sceneDurationFrames,{deep:false});
    const input=tracks(audio),out=Object.fromEntries(ROLES.filter(r=>Object.hasOwn(input,r)).map(r=>[r,sampleRange(input[r],sceneDurationFrames)])),v=out.voice,m=out.music;
    const overlap=Boolean(v&&m&&!v.muted&&!m.muted&&v.gainPermille>0&&m.gainPermille>0&&Math.max(v.sceneStartSample,m.sceneStartSample)<Math.min(v.sceneStartSample+v.durationSamples,m.sceneStartSample+m.durationSamples));
    const denominator=overlap?Math.max(1000,v.gainPermille+m.gainPermille):1000;
    for(const range of Object.values(out))range.effectiveGain=range.muted?0:range.gainPermille/denominator;
    return {version:audio.version,sceneSamples:sceneDurationFrames*SAMPLES_PER_FRAME,denominator,overlap,tracks:out};
  }
  function evaluateClip(audio,frameIndex){
    const local=frameIndex-audio.startFrame,state=local<0?'pending':local>=audio.durationFrames?'complete':'active';
    return {state,localFrame:state==='active'?local:null,sourceStartSample:state==='active'?(audio.trimStartFrame+local)*SAMPLES_PER_FRAME:null,gainPermille:audio.gainPermille,muted:audio.muted};
  }
  function evaluate(audio,frameIndex){
    if(!audio)return null;
    if(!integer(frameIndex,0,17999))fail('Invalid audio frame index.');
    if(audio.version===1)return evaluateClip(audio,frameIndex);
    return {version:2,tracks:Object.fromEntries(ROLES.filter(r=>Object.hasOwn(audio.tracks,r)).map(r=>[r,evaluateClip(audio.tracks[r],frameIndex)]))};
  }
  function waveform(source,{bins=512,startSample=0,endSample}={}){
    validateSource(source,{deep:false});if(endSample===undefined)endSample=source.sampleCount;
    if(!integer(bins,1,1024)||!integer(startSample,0,source.sampleCount-1)||!integer(endSample,startSample+1,source.sampleCount))fail('Invalid waveform range.');
    const raw=decode(source),view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),n=Math.min(bins,endSample-startSample),out=[];
    for(let i=0;i<n;i++){
      const a=startSample+Math.floor(i*(endSample-startSample)/n),b=startSample+Math.floor((i+1)*(endSample-startSample)/n);
      let minL=32767,maxL=-32768,minR=32767,maxR=-32768;
      for(let j=a;j<b;j++){const l=view.getInt16(j*4,true),r=view.getInt16(j*4+2,true);minL=Math.min(minL,l);maxL=Math.max(maxL,l);minR=Math.min(minR,r);maxR=Math.max(maxR,r);}
      out.push({startSample:a,endSample:b,minL,maxL,minR,maxR});
    }
    return {digest:source.digest,sampleRate:SAMPLE_RATE,channels:CHANNELS,startSample,endSample,bins:out};
  }
  return Object.freeze({FPS,SAMPLE_RATE,CHANNELS,SAMPLES_PER_FRAME,MAX_SAMPLES,MAX_PAYLOAD,ROLES,role,tracks,validateSource,validateClip,validate,decode,metadata,sampleRange,mixPlan,evaluate,waveform});
});
