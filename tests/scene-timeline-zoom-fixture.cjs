'use strict';
const fs=require('node:fs'),path=require('node:path');
const D=require('../studio/static/scene-document'),C=require('../studio/herramientas/trazos-deterministas/src/canonical');
const source=process.argv[2],out=process.argv[3];
if(!source||!out)throw Error('Usage: fixture input-camera-caption-exit.scene output.scene');
let s=D.open(fs.readFileSync(source,'utf8'));
// Deterministic test impulses (not music or production narration).
function pcm(name,startFrame,durationFrames,gainPermille){
 const count=durationFrames*1600,raw=Buffer.alloc(count*4);
 for(let i=0;i<count;i++){const value=i%1600===0?1024:0;raw.writeInt16LE(value,i*4);raw.writeInt16LE(-value,i*4+2);}
 return {source:{name,digest:C.sha256(raw),format:'pcm-s16le',sampleRate:48000,channels:2,sampleCount:count,payload:raw.toString('base64')},
 startFrame,trimStartFrame:0,durationFrames,gainPermille,muted:false};
}
s=D.apply(s,{op:'setAudioTrack',role:'voice',track:pcm('Voice test.wav',40,45,1000)});
s=D.apply(s,{op:'setAudioTrack',role:'music',track:pcm('Music lane test.wav',150,90,200)});
fs.writeFileSync(out,D.serialize(s));console.log(D.fingerprint(s));
