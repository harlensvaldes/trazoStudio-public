'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const D=require('../studio/static/project-delivery.js'), C=require('../studio/herramientas/trazos-deterministas/src/canonical.js');
const gif=Buffer.from('R0lGODlhAgACAIEAAP///wAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQICgAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQICgAAACwAAAAAAgACAIEAAAAAAAAAAAAAAAAIBgABCAQQEAA7','base64');
const fingerprint='f'.repeat(64),evidence={mode:'required',digest:'b'.repeat(64)},expected={kind:'scene',fingerprint,width:2,height:2,frames:31,startFrame:0,endFrameExclusive:6};
// Includes a decimal spelling lost by JSON.parse()/JSON.stringify(): verify the actual bytes.
const raw=Buffer.from('{"audio":false,"durationMs":200,"format":"gif","formatMatch":true,"fps":30,"frameCount":31,"frameRange":{"endFrameExclusive":6,"startFrame":0},"fingerprint":"'+fingerprint+'","loop":0,"maxOutputBytes":33554432,"output":{"height":2,"width":2},"outputFps":10,"profile":"preview","ready":true,"sampleCount":2,"sampleIndices":[0,5],"samplingRule":"start-plus-3k-last-end-minus-1","sourceFps":30,"sourceFrames":31,"geometry":1.0}');
const ph=new Headers({'X-Scene-Preflight-Sha256':C.sha256(raw)});
const pre=()=>D.verifyGifPreflight(raw,ph,expected,{mode:'public',digest:null});
function headers(bytes=gif,overrides={}){return new Headers(Object.fromEntries(Object.entries({Fingerprint:fingerprint,Sha256:C.sha256(bytes),'Preflight-Sha256':C.sha256(raw),Width:'2',Height:'2',Frames:'2','Stored-Frames':'2',Fps:'10','Source-Start':'0','Source-End-Exclusive':'6','Sampling-Rule':D.GIF_RULE,'Duration-Ms':'200',Loop:'0',...overrides}).map(([k,v])=>['X-Scene-'+k,v])));}
test('range and dimensions honor pinned frame, odd source, no upscale and exact 0.1s grid',()=>{
 assert.deepEqual(D.gifDimensions({width:361,height:641}),{width:360,height:640});assert.deepEqual(D.gifDimensions({width:80,height:65}),{width:80,height:64});
 assert.deepEqual(D.gifRange(8,14,30).sampleIndices,[8,13]);assert.equal(D.defaultGifRange(151,149).startFrame,145);assert.equal(D.defaultGifRange(700,248).durationMs,15000);
 for(const row of [[0,5,30],[0,7,30],[0,453,900],[-1,5,30],[29,35,30]])assert.throws(()=>D.gifRange(...row));
});
test('canonical bytes are hashed exactly and JSON numbers are not reserialized',()=>{
 assert.notEqual(C.sha256(Buffer.from(JSON.stringify(JSON.parse(raw)))),C.sha256(raw));assert.equal(pre().sha256,C.sha256(raw));
 assert.throws(()=>D.verifyGifPreflight(raw,new Headers({'X-Scene-Preflight-Sha256':'f'.repeat(64)}),expected,{mode:'public',digest:null}),/SHA/);
 assert.throws(()=>D.verifyGifPreflight(raw,ph,{...expected,endFrameExclusive:9},{mode:'public',digest:null}),/range/);
});
test('valid GIF verifies dimensions, loop, exact duration, stored frame count and provenance',()=>{
 assert.deepEqual(D.inspectGif(gif),{width:2,height:2,frames:2,durationMs:200,loop:0});
 const r=D.verifyGif(gif,headers(),expected,pre(),evidence);assert.equal(r.receipt.preflightSha256,C.sha256(raw));assert.equal(r.receipt.storedFrames,2);assert.equal(r.receipt.contract.mode,'required');
});
test('reject malicious receipt mismatch or stale digest, nonnumeric/absent headers and bad hash',()=>{
 for(const [k,v] of [['Preflight-Sha256','e'.repeat(64)],['Fingerprint','a'.repeat(64)],['Sha256','d'.repeat(64)],['Frames','2x'],['Stored-Frames','1'],['Duration-Ms','300'],['Source-Start','1'],['Source-End-Exclusive','9'],['Fps','30'],['Width','3'],['Loop','1']]){
  assert.throws(()=>D.verifyGif(gif,headers(gif,{[k]:v}),expected,pre(),evidence),/GIF/);
 }
 assert.throws(()=>D.verifyGif(gif,headers(),expected,{...pre(),ready:false},evidence));
 assert.throws(()=>D.verifyGif(gif,headers(),expected,{...pre(),range:D.gifRange(3,9,31)},evidence));
 assert.throws(()=>D.verifyGif(gif,headers(),expected,pre(),{mode:'required',digest:null}));
});
test('reject malformed or truncated GIF even when file SHA and metadata are internally supplied',()=>{
 const mutations=[
  g=>g[0]=0, g=>g[6]=3, g=>g[g.indexOf(Buffer.from([0x21,0xf9]))+4]=11,
  g=>g[g.indexOf(Buffer.from([0x21,0xf9]))+3]|=1,
  g=>g[g.indexOf(Buffer.from('NETSCAPE2.0'))+13]=1,
  g=>g[g.length-1]=0
 ];
 for(const mutate of mutations){const g=Buffer.from(gif);mutate(g);assert.throws(()=>D.verifyGif(g,headers(g),expected,pre(),evidence),/GIF/);}
 assert.throws(()=>D.verifyGif(gif.subarray(0,-2),headers(gif.subarray(0,-2)),expected,pre(),evidence));
});
