'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const S=require('../studio/static/scene-subtitles.js');
const D=require('../studio/static/scene-document.js');
const {createCanvas}=require('../studio/headless/node_modules/@napi-rs/canvas');
const invalid=(fn,re)=>assert.throws(fn,e=>e.code==='INVALID_INPUT'&&(!re||re.test(e.message)));
const cue=(id,startFrame,endFrame,text='Caption')=>({id,startFrame,endFrame,text});
const track=(...cues)=>({version:1,cues});
const apply=(s,operation)=>D.apply(s,operation,{expected:D.fingerprint(s)});
const scene=()=>apply(D.create({width:320,height:180}),{op:'enableTimeline'});
test('SRT imports BOM, CRLF, accents, frame-quantized timing, captions and gaps without mutation',()=>{
  const text='\uFEFF001\r\n00:00:00,005 --> 00:00:00,500\r\n¡Niño! ¿Cómo estás?\r\n\r\n2\r\n00:00:01,010 --> 00:00:01,500\r\nDos líneas\r\n2 < 3 y 9 > 8\r\n';
  const parsed=S.parse('srt',text,{durationFrames:60});
  assert.deepEqual(parsed,track(cue('sub_1',1,15,'¡Niño! ¿Cómo estás?'),cue('sub_2',31,45,'Dos líneas\n2 < 3 y 9 > 8')));
  for(const [index,expected] of [[0,null],[1,'sub_1'],[14,'sub_1'],[15,null],[30,null],[31,'sub_2'],[44,'sub_2'],[45,null],[31,'sub_2'],[1,'sub_1']])
    assert.equal(S.evaluate(parsed,index)?.id??null,expected);
  assert.equal(S.evaluate(undefined,0),null);
});
test('TXT requires explicit range and distributes deterministic half-open integer frame intervals',()=>{
  const opts={durationFrames:60,startFrame:13,endFrame:31},txt='\uFEFFUno\r\n\r\nDos\r\nTres\r\nCuatro';
  const parsed=S.parse('txt',txt,opts);
  assert.deepEqual(parsed,track(cue('sub_1',13,17,'Uno'),cue('sub_2',17,22,'Dos'),cue('sub_3',22,26,'Tres'),cue('sub_4',26,31,'Cuatro')));
  assert.deepEqual(parsed,S.parse('txt',txt,opts));
  invalid(()=>S.parse('txt',txt,{durationFrames:60}),/explicit/);
  invalid(()=>S.parse('txt',txt,{durationFrames:60,startFrame:0,endFrame:2}),/at least one frame/);
  invalid(()=>S.parse('txt','Uno',{durationFrames:60,startFrame:60,endFrame:61}),/within/);
});
test('SRT malformed, duplicate index, original millisecond overlap, outside range and zero-frame cues reject',()=>{
  const p=t=>S.parse('srt',t,{durationFrames:60});
  invalid(()=>p('not srt'),/sequence number/);
  invalid(()=>p('1\n00:00:00,000 --> 00:00:00.500\nTexto'),/timestamp/);
  invalid(()=>p('1\n00:00:60,000 --> 00:00:61,000\nTexto'),/invalid timestamp/);
  invalid(()=>p('1\n00:00:01,000 --> 00:00:00,500\nTexto'),/end after/);
  invalid(()=>p('1\n00:00:00,001 --> 00:00:00,002\nTexto'),/at least one frame/);
  invalid(()=>p('1\n00:00:00,000 --> 00:00:02,001\nTexto'),/inside/);
  invalid(()=>p('1\n00:00:00,000 --> 00:00:00,030\nA\n\n2\n00:00:00,025 --> 00:00:00,100\nB'),/overlap/);
  invalid(()=>p('001\n00:00:00,000 --> 00:00:00,500\nA\n\n1\n00:00:00,500 --> 00:00:01,000\nB'),/unique positive/);
  invalid(()=>S.parse('srt','1\n00:00:00,000 --> 00:00:00,500\nTexto',{durationFrames:60,startFrame:0}),/omit/);
});
test('Plain text, limits and strict cue validation preserve literal math and reject controls/markup',()=>{
  const p=text=>S.parse('txt',text,{durationFrames:60,startFrame:0,endFrame:60});
  assert.equal(p('2 < 3 > 1').cues[0].text,'2 < 3 > 1');
  invalid(()=>p('<i>text</i>'),/plain text/);
  invalid(()=>p('A\tB'),/control/);invalid(()=>p('A\uD800B'),/Unicode/);
  invalid(()=>p('Á'.repeat(241)),/240/); invalid(()=>p('á'.repeat(65537)),/byte/);
  const c=cue('x',0,1,'🍀'.repeat(240));assert.equal(S.validate(track(c),60).cues[0].text,[...'🍀'].join('').repeat(240));
  invalid(()=>S.validate(track(cue('x',0,1,'a\nb\nc')),60),/two/);
  invalid(()=>S.validate(track(cue('x',0,1,'a\n ')),60),/nonempty/);
  invalid(()=>S.validate(track(cue('x',0,2),cue('x',2,3)),60),/duplicate/);
  invalid(()=>S.validate(track(cue('a',2,3),cue('b',0,1)),60),/overlap|chronological/);
  invalid(()=>S.validate(track(cue('bad/id',0,1)),60),/ID/);
  invalid(()=>S.validate(track({...cue('x',0,1),unexpected:true}),60),/Unsupported/);
  invalid(()=>S.validate({version:1,cues:[]},60),/requires/);
  invalid(()=>S.validate({version:1,cues:Array.from({length:513},(_,i)=>cue('c'+i,i,i+1))},600),/512/);
});
test('Canonical SRT export round-trips every 30fps phase and preserves cue text',()=>{
  const t=track(...Array.from({length:30},(_,i)=>cue('original_'+i,100+i,101+i,'Árbol '+i)));
  const out=S.toSrt(t),re=S.parse('srt',out,{durationFrames:18000});
  assert.deepEqual(re.cues.map(({id,...c})=>c),t.cues.map(({id,...c})=>c));
  const oversized=track(...Array.from({length:512},(_,i)=>cue('c'+i,i,i+1,'Á'.repeat(240))));
  invalid(()=>S.toSrt(oversized),/byte import limit/);
});
test('Scene operations are atomic, explicit, legacy-compatible and undo by snapshot',()=>{
  const initial=scene(),json=D.serialize(initial),fp=D.fingerprint(initial);
  assert.equal(Object.hasOwn(initial,'subtitles'),false);
  assert.equal(apply(initial,{op:'setSubtitles',subtitles:null}),initial);
  const t=track(cue('a',10,20,'Texto'),cue('b',25,58,'Otro'));
  const next=apply(initial,{op:'setSubtitles',subtitles:t});
  assert.equal(next.timeline,initial.timeline);assert.equal(next.elements,initial.elements);assert.equal(next.assets,initial.assets);
  assert.deepEqual(D.inspect(next).subtitles,t);assert.notEqual(D.fingerprint(next),fp);
  assert.deepEqual(D.open(D.serialize(next)),next);
  t.cues[0].text='Modified caller input';
  assert.equal(next.subtitles.cues[0].text,'Texto');
  const removed=apply(next,{op:'setSubtitles',subtitles:null});assert.equal(D.serialize(removed),json);assert.equal(D.fingerprint(removed),fp);
  assert.throws(()=>D.apply(next,{op:'setSubtitles',subtitles:null},{expected:fp}),e=>e.code==='STALE_REVISION');
  const nextJson=D.serialize(next);
  invalid(()=>apply(next,{op:'setTimeline',timeline:{...next.timeline,durationFrames:57}}),/inside/);
  invalid(()=>apply(next,{op:'importSubtitles',sourceFormat:'txt',text:'Hola'}),/range/);
  invalid(()=>apply(next,{op:'setSubtitles',subtitles:track(cue('bad',0,20,'a'),cue('bad2',10,30,'b'))}),/overlap/);
  assert.equal(D.serialize(next),nextJson);
  invalid(()=>D.validate({...initial,subtitles:null}),/properties|requires/);
  invalid(()=>apply(D.create(),{op:'setSubtitles',subtitles:track(cue('a',0,1))}),/timeline/);
});
test('Shared Canvas subtitle layout is normalized, safe, literal, two-line high contrast and strict on overflow',()=>{
  for(const [width,height] of [[1920,1080],[1080,1920],[640,360],[360,640]]){
    const c=createCanvas(width,height),ctx=c.getContext('2d'),t=track(cue('one',0,2,'¡Hola, lector!\n2 < 3'));
    const p=S.preflight(ctx,t);assert.equal(p.ready,true);
    const a=S.layout(ctx,t.cues[0]);assert.equal(a.valid,true);assert.equal(a.lines.length,2);
    const b=a.bounds,q=a.safeRect;assert.ok(b.left>=q.left&&b.right<=q.right&&b.top>=q.top&&b.bottom<=q.bottom);
    const result=S.render(ctx,t,0);assert.deepEqual(result.cue,t.cues[0]);assert.equal(result.layout.valid,true);
    assert.deepEqual(S.render(ctx,t,2),{cue:null,layout:null});
    const over=track(cue('long',0,2,'X'.repeat(240))),bad=S.preflight(ctx,over);
    assert.equal(bad.ready,false);assert.equal(bad.checks[0].valid,false);
    invalid(()=>S.render(ctx,over,0),/split/);
    c.width=c.height=1;
  }
});
