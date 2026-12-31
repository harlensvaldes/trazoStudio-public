/* Shared delivery policy and verification. Never renders or changes a document. */
(function(root,factory){
  const node=typeof module==='object'&&module.exports,api=factory(node?require('../herramientas/trazos-deterministas/src/canonical.js'):root.TrazosDeterministas.canonical);
  if(node)module.exports=api;else root.ProjectDelivery=api;
})(globalThis,Canonical=>{
  'use strict';
  const FPS=30,MAX_EDGE=1920,MAX_PIXELS=1920*1080,LIMITS=Object.freeze({sceneFrames:600,storyFrames:9000,storyScenes:24,storyBytes:64*1024*1024});
  const SHA=/^[a-f0-9]{64}$/;const invalid=message=>{throw new Error(message);};
  const integer=(value,min=1)=>Number.isSafeInteger(value)&&value>=min;
  const checkSize=({width,height}={})=>integer(width)&&integer(height);
  // Suffixes are English; retain the author's title and Unicode accents. Windows
  // device names are forbidden even with an extension; escape them before suffixes.
  function safeName(title,fallback='project'){
    const clean=String(title??'').normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,'-').trim().replace(/^[. ]+|[. ]+$/g,'');
    let name='',used=0;const encoder=new TextEncoder();
    for(const char of clean.replace(/[\u202a-\u202e\u2066-\u2069\ud800-\udfff]/gu,'')){
      const length=encoder.encode(char).length;if(used+length>160)break;name+=char;used+=length;
    }
    name=name.replace(/[. ]+$/g,'')||fallback;
    if(/^(?:CON|PRN|AUX|NUL|COM[1-9\u00b9\u00b2\u00b3]|LPT[1-9\u00b9\u00b2\u00b3])(?:\.|$)/i.test(name))name='_'+name;
    return name;
  }
  function outputName({title,kind,mode,width,height,frameIndex,fps=FPS}){
    if(!['illustration','scene','story'].includes(kind)||!checkSize({width,height}))invalid('Invalid delivery filename metadata.');
    const stem=safeName(title,kind),size=`${width}x${height}`;
    if(mode==='composition')return `${stem}-composition-${size}.png`;
    if(mode==='frame'){
      if(!integer(frameIndex,0))invalid('Invalid delivery frame index.');
      return `${stem}-frame-${String(frameIndex+1).padStart(4,'0')}-${size}.png`;
    }
    if(mode==='video'&&integer(fps))return `${stem}-${size}-${fps}fps.mp4`;
    if(mode==='gif')return `${stem}-preview-${size}.gif`;
    invalid('Unsupported delivery file type.');
  }
  // The backend owns format/duration validation; these checks only explain the
  // currently supported native full MP4 constraints before a costly request.
  function videoStatus({kind,canvas,frames,sceneCount,sceneFrames,serializedBytes}){
    if(!['scene','story'].includes(kind))invalid('Unknown native delivery document kind.');
    const reasons=[];
    if(!integer(frames))reasons.push('Create a timeline before exporting MP4.');
    if(kind==='scene'&&integer(frames)&&frames>LIMITS.sceneFrames)reasons.push('Scene MP4 is limited to 600 frames (20 seconds). Shorten the timeline or assemble Scenes in Story.');
    if(kind==='story'){
      if(integer(frames)&&frames>LIMITS.storyFrames)reasons.push('Story MP4 is limited to 9,000 frames (300 seconds).');
      if(sceneCount!==undefined&&(!integer(sceneCount)||sceneCount>LIMITS.storyScenes))reasons.push('Story requires 1 to 24 Scenes.');
      if(Array.isArray(sceneFrames)&&sceneFrames.some(f=>!integer(f)||f>LIMITS.sceneFrames))reasons.push('Each Story Scene must have a timeline of at most 600 frames (20 seconds).');
      if(serializedBytes!==undefined&&(!integer(serializedBytes)||serializedBytes>LIMITS.storyBytes))reasons.push('Story files are limited to 64 MiB, including embedded Illustrations and audio.');
    }
    if(!checkSize(canvas))reasons.push('Choose valid paper dimensions.');
    else if(canvas.width%2||canvas.height%2)reasons.push('MP4 requires even width and height. Adjust the paper format.');
    else if(Math.max(canvas.width,canvas.height)>MAX_EDGE||canvas.width*canvas.height>MAX_PIXELS)reasons.push('Full-resolution MP4 supports at most 1,920 px on the long edge and 2,073,600 total pixels. Choose a Full HD or smaller paper format.');
    return Object.freeze({ready:reasons.length===0,reasons:Object.freeze(reasons),profile:'full',width:canvas?.width??null,height:canvas?.height??null,fps:FPS,frames:integer(frames)?frames:null,durationSeconds:integer(frames)?frames/FPS:null});
  }
  function contractEvidence(evidence){
    if(evidence?.mode==='required'&&SHA.test(evidence.digest))return Object.freeze({mode:'required',digest:evidence.digest});
    if(evidence?.mode==='legacy'&&evidence.digest===null)return Object.freeze({mode:'legacy',digest:null});
    invalid('Native delivery contract provenance is unavailable or invalid.');
  }
  function verifyPng(data,expected,evidence){
    const {kind,mode,fingerprint,width,height,frameIndex,durationFrames,fps=FPS,profile='full',sceneId,localFrame,sceneFingerprint,fadeAlpha,transitionPhase,transition}=expected??{};
    if(!['scene','story'].includes(kind)||!['composition','frame'].includes(mode)||!SHA.test(fingerprint)||!checkSize({width,height}))invalid('Invalid PNG delivery snapshot.');
    if(mode==='composition'&&kind!=='scene')invalid('Only Scene can export a static composition.');
    if(data?.fingerprint!==fingerprint||data?.width!==width||data?.height!==height||data?.backend!=='@napi-rs/canvas'||data.profile!==(mode==='composition'?'scene-composition-preview':profile))invalid('The PNG does not match the requested delivery snapshot.');
    if(mode==='frame'){
      if(!integer(frameIndex,0)||!integer(durationFrames)||frameIndex>=durationFrames||fps!==FPS||data.evaluation?.frameIndex!==frameIndex||data.evaluation?.durationFrames!==durationFrames||data.evaluation?.fps!==fps)invalid('The PNG does not match the requested timeline frame.');
      if(kind==='story'&&transition){
        const evaluation=data.evaluation,keys=['kind','mode','startFrame','endFrame','transitionDurationFrames','offset','progress','fromSceneId','fromSceneIndex','fromLocalFrame','toSceneId','toSceneIndex','toLocalFrame','fromSceneFingerprint','toSceneFingerprint'];
        const {startFrame,endFrame,transitionDurationFrames:n,offset,progress,fromSceneId,toSceneId,fromSceneIndex,toSceneIndex,fromLocalFrame,toLocalFrame,fromSceneFingerprint,toSceneFingerprint}=transition;
        if(transition.kind!=='transition'||!['fade-black','fade-white','crossfade','push-left','push-right','push-up','push-down'].includes(transition.mode)||!integer(startFrame,0)||!integer(endFrame)||!integer(n,2)||n>300||endFrame-startFrame!==n||!integer(offset,0)||offset>=n||frameIndex!==startFrame+offset||endFrame>durationFrames||progress!==(offset+1)/(n+1)||!fromSceneId||!toSceneId||fromSceneId===toSceneId||!integer(fromSceneIndex,0)||toSceneIndex!==fromSceneIndex+1||!integer(fromLocalFrame,0)||toLocalFrame!==0||!SHA.test(fromSceneFingerprint)||!SHA.test(toSceneFingerprint)||keys.some(key=>evaluation[key]!==transition[key])||evaluation.fromScene?.frameIndex!==fromLocalFrame||evaluation.toScene?.frameIndex!==toLocalFrame||Object.hasOwn(evaluation,'sceneId')||Object.hasOwn(evaluation,'localFrame')||Object.hasOwn(evaluation,'scene'))invalid('The PNG does not match the saved Story transition endpoints.');
      }else if(kind==='story'&&(data.evaluation?.kind==='transition'||!sceneId||!integer(localFrame,0)||!SHA.test(sceneFingerprint)||data.evaluation.sceneId!==sceneId||data.evaluation.localFrame!==localFrame||data.evaluation.sceneFingerprint!==sceneFingerprint||data.evaluation.scene?.frameIndex!==localFrame||!Number.isFinite(fadeAlpha)||fadeAlpha<0||fadeAlpha>1||!['incoming','outgoing',null].includes(transitionPhase)||data.evaluation.fadeAlpha!==fadeAlpha||data.evaluation.transitionPhase!==transitionPhase))invalid('The PNG does not match the Story-to-Scene frame mapping.');
    }
    if(typeof data.data!=='string'||!SHA.test(data.sha256)||!data.data.length)invalid('Incomplete PNG delivery response.');
    let bytes;try{bytes=Uint8Array.from(atob(data.data),c=>c.charCodeAt(0));}catch{invalid('Invalid base64 PNG delivery.');}
    if(bytes.length<33||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)||Canonical.sha256(bytes)!==data.sha256)invalid('The PNG does not match its SHA-256.');
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if(view.getUint32(8)!==13||String.fromCharCode(...bytes.slice(12,16))!=='IHDR'||view.getUint32(16)!==width||view.getUint32(20)!==height)invalid('PNG raster dimensions differ from the requested output.');
    const contract=contractEvidence(evidence),receipt={kind,mode,fingerprint,sha256:data.sha256,width,height,profile:data.profile,backend:data.backend,contract};
    if(mode==='frame')Object.assign(receipt,{frameIndex,durationFrames,fps});
    if(mode==='frame'&&kind==='story')Object.assign(receipt,transition?{transition:Object.freeze({...transition})}:{sceneId,localFrame,sceneFingerprint,fadeAlpha,transitionPhase});
    return Object.freeze({bytes,receipt:Object.freeze(receipt)});
  }
  function verifyPreflight(data,expected,evidence){
    if(!data||data.fingerprint!==expected?.fingerprint||data.profile!==expected.profile||data.output?.width!==expected.width||data.output?.height!==expected.height||data.frameCount!==expected.frames||data.fps!==FPS||typeof data.ready!=='boolean'||typeof data.formatMatch!=='boolean'||data.ready&&!data.formatMatch)invalid('Native preflight does not match this delivery snapshot.');
    return Object.freeze({fingerprint:data.fingerprint,profile:data.profile,width:data.output.width,height:data.output.height,frameCount:data.frameCount,fps:data.fps,formatMatch:data.formatMatch,ready:data.ready,contract:evidence?.mode==='public'&&evidence.digest===null?Object.freeze({mode:'public',digest:null}):contractEvidence(evidence)});
  }
  function preflightMessage(data){
    const reasons=[];
    if(data?.encoderAvailable===false)reasons.push(typeof data.encoderDiagnostic?.message==='string'&&data.encoderDiagnostic.message.trim()?data.encoderDiagnostic.message:'FFmpeg MP4 encoder is unavailable.');
    if(data?.formatMatch===false)reasons.push('Native output format differs from the requested format.');
    const rows=Array.isArray(data?.scenes)?data.scenes.map(row=>({name:'Scene '+(row.sceneIndex+1)+': ',value:row.preflight})):[{name:'',value:data}];
    for(const row of rows){
      const subtitleFails=(row.value?.subtitleChecks||[]).filter(c=>c.valid===false).length;
      if(subtitleFails)reasons.push(row.name+subtitleFails+' subtitle cue(s) do not fit the output.');
      const safeFails=(row.value?.checks||[]).filter(c=>c.verdict==='FAIL').length;
      if(safeFails)reasons.push(row.name+safeFails+' requested safe-frame check(s) failed.');
    }
    if(data?.ready===true)return 'Native MP4 preflight passed: '+data.output.width+' x '+data.output.height+' px, '+data.frameCount+' frames at '+data.fps+' FPS. Artistic approval is separate.';
    return 'Native MP4 is not ready. '+(reasons.join(' ')||'Review native output constraints and the project before exporting.');
  }
  const GIF_FPS=10,GIF_MAX_FRAMES=450,GIF_MAX_BYTES=32*1024*1024,GIF_RULE='start-plus-3k-last-end-minus-1';
  function gifDimensions(canvas){
    if(!checkSize(canvas))invalid('Choose valid paper dimensions.');
    const scale=Math.min(1,640/Math.max(canvas.width,canvas.height));
    return Object.freeze({width:Math.max(2,2*Math.floor(canvas.width*scale/2)),height:Math.max(2,2*Math.floor(canvas.height*scale/2))});
  }
  function gifRange(startFrame,endFrameExclusive,total){
    const length=endFrameExclusive-startFrame;
    if(!integer(startFrame,0)||!integer(endFrameExclusive)||!integer(total)||endFrameExclusive>total||length<6||length>GIF_MAX_FRAMES||length%3)invalid('Choose a range from 0.2 to 15 seconds, in tenths of a second, within the timeline.');
    const samples=[];for(let i=startFrame;i<endFrameExclusive-3;i+=3)samples.push(i);samples.push(endFrameExclusive-1);
    return Object.freeze({startFrame,endFrameExclusive,sampleCount:samples.length,sampleIndices:Object.freeze(samples),durationMs:samples.length*100});
  }
  function defaultGifRange(total,position=0){
    if(!integer(total,6))invalid('A GIF preview needs at least 0.2 seconds.');
    const start=Math.min(Math.max(0,Number.isSafeInteger(position)?position:0),total-6);
    return gifRange(start,start+3*Math.floor(Math.min(GIF_MAX_FRAMES,total-start)/3),total);
  }
  function gifPrefix(kind){if(!['scene','story'].includes(kind))invalid('Unknown GIF delivery document.');return kind==='scene'?'X-Scene-':'X-Story-';}
  function gifMeta(expected){
    if(!SHA.test(expected?.fingerprint)||!checkSize(expected))invalid('Invalid native GIF snapshot.');
    gifPrefix(expected.kind);return gifRange(expected.startFrame,expected.endFrameExclusive,expected.frames);
  }
  function verifyGifPreflight(bytes,headers,expected,evidence){
    const range=gifMeta(expected),header=headers.get(gifPrefix(expected.kind)+'Preflight-Sha256');
    if(!(bytes instanceof Uint8Array)||!SHA.test(header||'')||Canonical.sha256(bytes)!==header)invalid('The GIF preflight bytes do not match their SHA-256.');
    let data;try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{invalid('Native GIF preflight is not valid JSON.');}
    const verified=verifyPreflight(data,{...expected,profile:'preview'},evidence);
    if(data.format!=='gif'||data.sourceFrames!==expected.frames||data.sourceFps!==FPS||data.frameRange?.startFrame!==range.startFrame||data.frameRange?.endFrameExclusive!==range.endFrameExclusive||data.outputFps!==GIF_FPS||data.sampleCount!==range.sampleCount||data.durationMs!==range.durationMs||data.samplingRule!==GIF_RULE||data.audio!==false||data.loop!==0||data.maxOutputBytes!==GIF_MAX_BYTES||!Array.isArray(data.sampleIndices)||data.sampleIndices.length!==range.sampleCount||!data.sampleIndices.every((i,k)=>i===range.sampleIndices[k]))invalid('Native GIF preflight does not match the selected source range.');
    return Object.freeze({...verified,range,sha256:header,data});
  }
  // GIF container verification, not a second renderer: the server decodes every
  // raster. Check logical canvas, disposal timing, loop, and complete block bounds.
  function inspectGif(bytes){
    if(!(bytes instanceof Uint8Array)||bytes.length<14||bytes.length>GIF_MAX_BYTES)invalid('Invalid GIF file size.');
    let at=0;const take=n=>{if(!integer(n,0)||at+n>bytes.length)invalid('Truncated GIF block.');const start=at;at+=n;return bytes.subarray(start,at);};
    const byte=()=>take(1)[0],text=n=>String.fromCharCode(...take(n)),word=()=>{const a=take(2);return a[0]+256*a[1];};
    const sig=text(6);if(sig!=='GIF89a'&&sig!=='GIF87a')invalid('Invalid GIF signature.');
    const width=word(),height=word(),flags=byte();take(2);
    if(!integer(width)||!integer(height)||Math.max(width,height)>640)invalid('Invalid GIF canvas dimensions.');
    const hasGlobal=Boolean(flags&128);if(hasGlobal)take(3*(2**((flags&7)+1)));
    let pending=null,loop=null,frames=0,durationMs=0,trailer=false;
    function skipBlocks(){let size,total=0;while((size=byte())!==0){take(size);total+=size;}return total;}
    while(at<bytes.length){
      const marker=byte();if(marker===0x3b){trailer=true;break;}
      if(marker===0x21){
        const type=byte();
        if(type===0xf9){
          if(pending!==null||byte()!==4)invalid('Invalid GIF graphic control block.');
          const control=byte(),delay=word();byte();if(byte()!==0||control&1||delay<10||delay%10)invalid('GIF must be opaque with 100 ms aligned frame delays.');pending=delay*10;
        }else if(type===0xff){
          const n=byte();if(n!==11)invalid('Invalid GIF application extension.');const name=text(n);
          if(name==='NETSCAPE2.0'||name==='ANIMEXTS1.0'){if(loop!==null||byte()!==3||byte()!==1)invalid('Invalid GIF loop extension.');loop=word();if(byte()!==0||loop!==0)invalid('GIF must loop indefinitely.');}
          else skipBlocks();
        }else if(type===0xfe)skipBlocks();else invalid('Unsupported GIF extension.');
      }else if(marker===0x2c){
        const left=word(),top=word(),w=word(),h=word(),packed=byte();
        if(pending===null||!w||!h||left+w>width||top+h>height)invalid('Invalid GIF frame rectangle or timing.');
        if(packed&128)take(3*(2**((packed&7)+1)));else if(!hasGlobal)invalid('GIF frame has no color table.');
        const lzw=byte();if(lzw<2||lzw>8||!skipBlocks())invalid('Invalid GIF image data.');
        frames++;durationMs+=pending;pending=null;if(frames>150||durationMs>15000)invalid('GIF exceeds preview limits.');
      }else invalid('Invalid GIF block marker.');
    }
    if(!trailer||at!==bytes.length||pending!==null||loop!==0||!frames||durationMs<200)invalid('GIF is incomplete or does not loop.');
    return Object.freeze({width,height,frames,durationMs,loop});
  }
  function verifyGif(bytes,headers,expected,preflight,evidence){
    const range=gifMeta(expected),prefix=gifPrefix(expected.kind),read=name=>headers.get(prefix+name);
    if(!(bytes instanceof Uint8Array)||bytes.length<14||bytes.length>GIF_MAX_BYTES)invalid('Invalid GIF file size.');
    const number=name=>{const s=read(name);if(!/^(?:0|[1-9][0-9]*)$/.test(s||'')||!Number.isSafeInteger(Number(s)))invalid('Invalid GIF receipt field: '+name);return Number(s);};
    const sha=read('Sha256');if(!preflight?.ready||preflight.profile!=='preview'||preflight.width!==expected.width||preflight.height!==expected.height||preflight.frameCount!==expected.frames||preflight.range?.startFrame!==range.startFrame||preflight.range?.endFrameExclusive!==range.endFrameExclusive||preflight.range?.sampleCount!==range.sampleCount||!SHA.test(preflight.sha256)||read('Preflight-Sha256')!==preflight.sha256||preflight.fingerprint!==expected.fingerprint||read('Fingerprint')!==expected.fingerprint||read('Sampling-Rule')!==GIF_RULE||number('Source-Start')!==range.startFrame||number('Source-End-Exclusive')!==range.endFrameExclusive||number('Frames')!==range.sampleCount||number('Fps')!==GIF_FPS||number('Duration-Ms')!==range.durationMs||number('Loop')!==0||number('Width')!==expected.width||number('Height')!==expected.height||!SHA.test(sha||'')||Canonical.sha256(bytes)!==sha)invalid('Native GIF receipt does not match this preview range or file SHA-256.');
    const info=inspectGif(bytes);if(info.width!==expected.width||info.height!==expected.height||info.frames!==number('Stored-Frames')||info.frames>range.sampleCount||info.durationMs!==range.durationMs||info.loop!==0)invalid('Decoded GIF container timing or dimensions differ from the native receipt.');
    const contract=contractEvidence(evidence);
    return Object.freeze({bytes,receipt:Object.freeze({kind:expected.kind,mode:'gif',fingerprint:expected.fingerprint,width:info.width,height:info.height,sha256:sha,preflightSha256:preflight.sha256,range,storedFrames:info.frames,contract})});
  }
  function provenanceLabel(evidence){return evidence.mode==='required'?'Native contract and file SHA verified.':'File SHA verified; legacy contract provenance unavailable.';}
  return Object.freeze({FPS,MAX_EDGE,MAX_PIXELS,LIMITS,safeName,outputName,videoStatus,verifyPng,verifyPreflight,contractEvidence,preflightMessage,provenanceLabel,GIF_FPS,GIF_RULE,gifDimensions,gifRange,defaultGifRange,verifyGifPreflight,inspectGif,verifyGif});
});
