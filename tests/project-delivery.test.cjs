'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const D=require('../studio/static/project-delivery.js'),Canonical=require('../studio/herramientas/trazos-deterministas/src/canonical.js');
const sha='a'.repeat(64),contract={mode:'required',digest:'b'.repeat(64)};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aR5sAAAAASUVORK5CYII=','base64');
const expect={kind:'scene',mode:'frame',fingerprint:sha,width:1,height:1,profile:'full',frameIndex:10,durationFrames:60,fps:30};
const result={data:png.toString('base64'),sha256:Canonical.sha256(png),width:1,height:1,fingerprint:sha,profile:'full',backend:'@napi-rs/canvas',evaluation:{frameIndex:10,durationFrames:60,fps:30}};
test('safe filenames preserve title but escape path/device/control hazards and do not conflate temporal mode',()=>{
 assert.equal(D.safeName('CON'),'_CON');assert.equal(D.safeName('LPT1.foo'),'_LPT1.foo');assert.equal(D.safeName('NUL. '),'_NUL');assert.equal(D.safeName('..  '),'project');assert.equal(D.safeName('a/b:c'),'a-b-c');assert.equal(D.safeName('Café'),'Café');assert.ok(Buffer.byteLength(D.safeName('😀'.repeat(100)))<=160);assert.equal(D.safeName('art'+String.fromCharCode(0x202e)+'png'),'artpng');
 const base={title:'Café',kind:'scene',width:320,height:180};assert.equal(D.outputName({...base,mode:'composition'}),'Café-composition-320x180.png');assert.equal(D.outputName({...base,mode:'frame',frameIndex:0}),'Café-frame-0001-320x180.png');assert.equal(D.outputName({...base,mode:'video'}),'Café-320x180-30fps.mp4');assert.throws(()=>D.outputName({...base,mode:'frame',frameIndex:-1}));
});
test('full video limits are explicit for landscape, portrait, square, odd, 4k, duration and aggregate',()=>{
 for(const [width,height] of [[1920,1080],[1080,1920],[1080,1080]])assert.equal(D.videoStatus({kind:'scene',canvas:{width,height},frames:600}).ready,true);
 assert.match(D.videoStatus({kind:'scene',canvas:{width:321,height:180},frames:601}).reasons.join(' '),/even/);assert.match(D.videoStatus({kind:'scene',canvas:{width:321,height:180},frames:601}).reasons.join(' '),/20 seconds/);
 assert.match(D.videoStatus({kind:'story',canvas:{width:3840,height:2160},frames:9000,sceneCount:15}).reasons.join(' '),/Full HD/);
 assert.equal(D.videoStatus({kind:'story',canvas:{width:1920,height:1080},frames:9000,sceneCount:15,sceneFrames:Array(15).fill(600),serializedBytes:64*1024*1024}).ready,true);
 assert.match(D.videoStatus({kind:'story',canvas:{width:1920,height:1080},frames:9001,sceneCount:25,sceneFrames:[601],serializedBytes:64*1024*1024+1}).reasons.join(' '),/64 MiB/);
});
test('frame PNG binds native bytes, declared raster dimensions, immutable snapshot and exact temporal receipt',()=>{
 const verified=D.verifyPng(result,expect,contract);assert.deepEqual(Buffer.from(verified.bytes),png);assert.equal(verified.receipt.frameIndex,10);assert.equal(verified.receipt.contract.digest,contract.digest);assert.equal(JSON.stringify(verified.receipt).includes('secret'),false);assert.ok(Object.isFrozen(verified.receipt));
 for(const bad of [{...result,width:2},{...result,sha256:sha},{...result,fingerprint:'c'.repeat(64)},{...result,profile:'preview'},{...result,evaluation:{...result.evaluation,frameIndex:11}},{...result,evaluation:{...result.evaluation,durationFrames:61}}])assert.throws(()=>D.verifyPng(bad,expect,contract));
 const forged={...result,width:2};assert.throws(()=>D.verifyPng(forged,{...expect,width:2},contract),/raster dimensions/);assert.throws(()=>D.verifyPng(result,expect,{mode:'required',digest:'bad'}));assert.throws(()=>D.verifyPng(result,expect,{mode:'public',digest:null}));
});
test('composition is not current frame, Story binds local mapping, legacy provenance explicit',()=>{
 const composition={...result,profile:'scene-composition-preview'};delete composition.evaluation;
 const c=D.verifyPng(composition,{...expect,mode:'composition'},{mode:'legacy',digest:null});assert.equal(c.receipt.frameIndex,undefined);assert.deepEqual(c.receipt.contract,{mode:'legacy',digest:null});
 assert.throws(()=>D.verifyPng(composition,expect,contract));
 const storyExp={...expect,kind:'story',sceneId:'s1',localFrame:3,sceneFingerprint:'d'.repeat(64),fadeAlpha:.5,transitionPhase:'incoming'};
 const story={...result,evaluation:{...result.evaluation,sceneId:'s1',localFrame:3,sceneFingerprint:storyExp.sceneFingerprint,fadeAlpha:.5,transitionPhase:'incoming',scene:{frameIndex:3}}};assert.equal(D.verifyPng(story,storyExp,contract).receipt.localFrame,3);
 for(const bad of [{...story.evaluation,sceneId:'s2'},{...story.evaluation,localFrame:4},{...story.evaluation,scene:{frameIndex:4}},{...story.evaluation,fadeAlpha:0},{...story.evaluation,transitionPhase:'outgoing'}])assert.throws(()=>D.verifyPng({...story,evaluation:bad},storyExp,contract));
});
test('preflight result may fail; never report readiness if format mismatches or snapshot lies',()=>{
 const e={fingerprint:sha,profile:'full',width:320,height:180,frames:60};const n={fingerprint:sha,profile:'full',output:{width:320,height:180},frameCount:60,fps:30,ready:false,formatMatch:false};
 assert.equal(D.verifyPreflight(n,e,contract).ready,false);assert.equal(D.verifyPreflight(n,e,{mode:'public',digest:null}).contract.mode,'public');assert.equal(D.verifyPreflight({...n,ready:true,formatMatch:true},e,contract).ready,true);assert.throws(()=>D.verifyPreflight({...n,ready:true},e,contract));assert.throws(()=>D.verifyPreflight({...n,frameCount:59},e,contract));
});
test('transport binds contract evidence to exact response and rejects missing/mismatched digest without saving token',async()=>{
 const digest='c'.repeat(64),response=new Response('{}',{headers:{'X-Trazo-Contract-Mode':'required','X-Trazo-Contract-Digest':digest}});let next=response;
 const ctx={Headers,Response,Date,DOMException,WeakMap,fetch:async(url)=>url.endsWith('/ack')?new Response(JSON.stringify({receipt:'secret',contract_digest:digest,expires_in_seconds:1800})):url.endsWith('/contract')?new Response(JSON.stringify({manifest:{guide:'Guide'},contract_digest:digest,challenge:'challenge'})):next};ctx.globalThis=ctx;
 vm.runInNewContext(fs.readFileSync(require.resolve('../studio/static/headless-contract-client.js'),'utf8'),ctx);const t=ctx.TrazoHeadless;assert.equal(await t.fetch('/api/headless/scenes/timeline/frame'),response);assert.equal(t.contractEvidence(response).digest,digest);assert.ok(!JSON.stringify(t.contractEvidence(response)).includes('secret'));
 next=new Response('{}',{headers:{'X-Trazo-Contract-Mode':'required','X-Trazo-Contract-Digest':'e'.repeat(64)}});await t.fetch('/api/headless/scenes/timeline/frame');assert.throws(()=>t.contractEvidence(next),/does not match/);
 next=new Response('{}',{headers:{'X-Trazo-Contract-Mode':'legacy'}});await t.fetch('/api/headless/scenes/timeline/frame');assert.equal(t.contractEvidence(next).mode,'legacy');assert.equal(t.contractEvidence(next).digest,null);
 next=new Response('{}');await t.fetch('/api/headless/scenes/timeline/frame');assert.throws(()=>t.contractEvidence(next));assert.equal(t.contractEvidence(next,{publicRead:true}).mode,'public');assert.throws(()=>t.contractEvidence(new Response('{}',{headers:{'X-Trazo-Contract-Mode':'required','X-Trazo-Contract-Digest':digest}})));
});

test('native preflight human feedback explains actual failures without claiming artistic acceptance',()=>{
 const result={ready:false,encoderAvailable:false,formatMatch:false,scenes:[{sceneIndex:1,preflight:{subtitleChecks:[{valid:false}],checks:[{verdict:'FAIL'}]}}]};
 const message=D.preflightMessage(result);assert.match(message,/FFmpeg/);assert.match(message,/format/);assert.match(message,/Scene 2: 1 subtitle/);assert.match(message,/safe-frame/);assert.match(D.preflightMessage({...result,encoderDiagnostic:{code:'PROBE_TIMEOUT',message:'Encoder capability check timed out. Retry after the system is less busy.',retryable:true}}),/Retry after the system is less busy/);
 assert.match(D.preflightMessage({ready:true,output:{width:320,height:180},frameCount:60,fps:30}),/Artistic approval is separate/);assert.match(D.provenanceLabel({mode:'legacy'}),/unavailable/);
});

test('transition frame PNG binds both immutable endpoints, exact interval/progress and no fabricated local Scene frame',()=>{
 const transition={kind:'transition',mode:'push-left',frameIndex:10,fps:30,startFrame:8,endFrame:12,transitionDurationFrames:4,offset:2,progress:3/5,fromSceneId:'a',fromSceneIndex:0,fromLocalFrame:7,toSceneId:'b',toSceneIndex:1,toLocalFrame:0,fromSceneFingerprint:'c'.repeat(64),toSceneFingerprint:'d'.repeat(64)};
 const expected={...expect,kind:'story',transition},evaluation={...result.evaluation,...transition,fromScene:{frameIndex:7},toScene:{frameIndex:0}},frame={...result,evaluation};
 const verified=D.verifyPng(frame,expected,contract);assert.deepEqual(verified.receipt.transition,transition);assert.ok(Object.isFrozen(verified.receipt.transition));assert.equal(verified.receipt.sceneId,undefined);assert.deepEqual(Buffer.from(verified.bytes),png);
 for(const edits of [{mode:'push-right'},{offset:1},{progress:.4},{fromSceneId:'z'},{toSceneId:'z'},{startFrame:9},{endFrame:13},{fromLocalFrame:6},{toLocalFrame:1},{fromSceneFingerprint:'a'.repeat(64)},{toSceneFingerprint:'b'.repeat(64)},{fromSceneIndex:2},{toSceneIndex:2},{transitionDurationFrames:3},{fromScene:{frameIndex:6}},{toScene:{frameIndex:1}},{sceneId:'a'},{localFrame:7},{scene:{frameIndex:7}}])assert.throws(()=>D.verifyPng({...frame,evaluation:{...evaluation,...edits}},expected,contract),/transition endpoints/);
 assert.throws(()=>D.verifyPng(frame,{...expected,transition:{...transition,progress:0}},contract),/transition endpoints/);
 assert.throws(()=>D.verifyPng(frame,{...expect,kind:'story',sceneId:'a',localFrame:7,sceneFingerprint:transition.fromSceneFingerprint,fadeAlpha:0,transitionPhase:null},contract),/Story-to-Scene/);
});