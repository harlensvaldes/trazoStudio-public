const {test}=require('node:test');
const assert=require('node:assert/strict');
const {save}=require('../studio/static/project-save.js');
const req=(extra={})=>({name:'proof.scene',extension:'.scene',prepare:async()=>new Blob(['{}']),download:()=>{throw Error('unexpected download');},...extra});
const host=picker=>({isSecureContext:true,showSaveFilePicker:picker});
test('picker invoked before preparation, write and close awaited; success only after close',async()=>{
 const order=[];let finish;const closeGate=new Promise(r=>finish=r);
 const result=save(req({prepare:async()=>{order.push('prepare');return new Blob(['snapshot']);}}),host(async options=>{
  order.push('picker');assert.equal(options.suggestedName,'proof.scene');assert.deepEqual(options.types[0].accept,{'application/json':['.scene']});
  return {name:'explicit.scene',createWritable:async()=>({write:async b=>{order.push('write');assert.equal(await b.text(),'snapshot')},close:async()=>{order.push('close');await closeGate;order.push('closed')},abort:()=>assert.fail()})};
 }));
 assert.deepEqual(order,['picker']);let settled=false;result.then(()=>settled=true);while(!order.includes('close'))await new Promise(r=>setImmediate(r));assert.equal(settled,false);finish();assert.deepEqual(await result,{status:'confirmed',name:'explicit.scene'});assert.deepEqual(order,['picker','prepare','write','close','closed']);
});
test('picker cancellation avoids serialization, write and fallback download',async()=>{
 const result=await save(req({prepare:()=>assert.fail()}),host(async()=>{throw Object.assign(Error('cancelled'),{name:'AbortError'})}));assert.deepEqual(result,{status:'cancelled'});
});
test('write and close failure both abort without reporting success or fallback',async()=>{
 for(const phase of ['write','close']){let aborted=0;await assert.rejects(save(req(),host(async()=>({createWritable:async()=>({write:async()=>{if(phase==='write')throw Error('disk write failed')},close:async()=>{if(phase==='close')throw Error('disk close failed')},abort:async()=>{aborted++}})}))),/disk/);assert.equal(aborted,1);}
});
test('unavailable picker requests download without claiming confirmation',async()=>{
 let blob,name;assert.deepEqual(await save(req({download:(v,n)=>{blob=v;name=n}}),{isSecureContext:false,showSaveFilePicker:()=>assert.fail()}),{status:'download-requested'});assert.equal(name,'proof.scene');assert.equal(await blob.text(),'{}');
});
test('preparation and permission errors fail safely; no fallback or writable allocation',async()=>{
 await assert.rejects(save(req({prepare:async()=>{throw Error('stale')}}),host(async()=>({createWritable:()=>assert.fail()}))),/stale/);
 await assert.rejects(save(req({prepare:()=>assert.fail()}),host(async()=>{throw Object.assign(Error('permission denied'),{name:'NotAllowedError'})})),/permission denied/);
});

test('stale revision before preparation or during write cannot commit',async()=>{
 let current=false;await assert.rejects(save(req({isCurrent:()=>current,prepare:()=>assert.fail()}),host(async()=>({createWritable:()=>assert.fail()}))),/changed/);
 current=true;let aborted=0;await assert.rejects(save(req({isCurrent:()=>current}),host(async()=>({createWritable:async()=>({write:async()=>{current=false},close:()=>assert.fail(),abort:async()=>aborted++})}))),/changed/);assert.equal(aborted,1);
});
