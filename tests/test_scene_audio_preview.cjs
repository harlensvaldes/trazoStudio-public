// Browser transport scheduling proof, independent of OS audio device.
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const A=require('../studio/static/scene-audio.js');globalThis.SceneAudio=A;
const elementos=new Map();globalThis.document={getElementById(id){if(!elementos.has(id))elementos.set(id,{addEventListener(){},dataset:{},style:{}});return elementos.get(id);}};
let ctx;class Context{
  constructor(){ctx=this;this.currentTime=10;this.state='suspended';this.destination={};this.started=[];this.stopped=0;}
  resume(){this.state='running';return Promise.resolve();}
  createBuffer(channels,length,rate){assert.equal(channels,2);assert.equal(rate,48000);const data=[new Float32Array(length),new Float32Array(length)];return {getChannelData:i=>data[i]};}
  createBufferSource(){return {connect(){},disconnect(){},start:(...args)=>this.started.push(args),stop:()=>this.stopped++};}
  createGain(){const g={gain:{value:0},connect(){},disconnect(){}};this.gain=g;return g;}
}
globalThis.window={AudioContext:Context};require('../studio/static/scene-audio-ui.js');
const sourceBytes=Buffer.alloc(10001*4);sourceBytes.writeInt16LE(1000,0);sourceBytes.writeInt16LE(-1000,2);
const source={name:'test-pulse.wav',digest:crypto.createHash('sha256').update(sourceBytes).digest('hex'),format:'pcm-s16le',sampleRate:48000,channels:2,sampleCount:10001,payload:sourceBytes.toString('base64')};
let scene={timeline:{durationFrames:12},audio:{version:1,source,startFrame:3,trimStartFrame:2,durationFrames:5,gainPermille:400,muted:false}};
const ui=globalThis.SceneAudioUI.create({scene:()=>scene},{track:{},scroll:{},pause(){},seekAt(){},changed(){},blocked(){return false;}});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
test('audio clock schedules exact offset, trim, gain and partial tail, without playing on prepare',async()=>{
 await ui.unlock();assert.equal(ctx.started.length,0);assert.equal(ui.start(0),true);assert.equal(ctx.started.length,1);
 const [when,offset,duration]=ctx.started[0];near(when,10.035+3/30);near(offset,3200/48000);near(duration,6801/48000);near(ctx.gain.gain.value,.4);
 ctx.currentTime=10.235;near(ui.elapsedMs(),200);ui.stop();assert.equal(ctx.stopped,1);assert.equal(ui.elapsedMs(),null);
 ui.start(5);const [resumeAt,resumeOffset,resumeDuration]=ctx.started[1];near(resumeAt,10.270);near(resumeOffset,6400/48000);near(resumeDuration,3601/48000);ui.stop();
});
test('muted, completed and absent audio create no source node',()=>{
 scene.audio={...scene.audio,muted:true};ui.start(0);assert.equal(ctx.started.length,2);assert.equal(ui.elapsedMs(),0);ui.stop();
 scene.audio={...scene.audio,muted:false};ui.start(8);assert.equal(ctx.started.length,2);ui.stop();
 delete scene.audio;assert.equal(ui.start(0),false);assert.equal(ui.elapsedMs(),null);ui.dispose();
});
