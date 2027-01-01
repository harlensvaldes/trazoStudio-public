const {test}=require('node:test');
const assert=require('node:assert/strict');
const S=require('../studio/static/scene-camera-shots.js');
const C=require('../studio/static/scene-camera.js');
const make=(gap=30)=>({canvas:{width:960,height:540},assets:[{id:'a',width:800,height:600}],elements:[{id:'a1',assetId:'a',visible:true,x:240,y:270,scale:.28,rotation:0},{id:'a2',assetId:'a',visible:true,x:720,y:270,scale:.28,rotation:0}],timeline:{durationFrames:180+gap,clips:[{elementId:'a1',startFrame:0,durationFrames:90},{elementId:'a2',startFrame:90+gap,durationFrames:90}]}});
const copy=structuredClone;
test('all clips auto-fit, hold and move only in the existing gap',()=>{
 const s=make(),p=S.fit(s,'a1'),q=S.fit(s,'a2');
 s.camera=S.build(s,s);assert.equal(S.owned(s),true);
 for(let f=0;f<90;f++)assert.deepEqual(C.evaluate(s.camera,f),p);
 for(let f=120;f<210;f++)assert.deepEqual(C.evaluate(s.camera,f),q);
 assert.notDeepEqual(C.evaluate(s.camera,105),p);
});
test('same framing means no motion; adjacent shots use a cut',()=>{
 for(const gap of [0,30]){
  const s=make(gap),[a,b]=s.timeline.clips,p=S.fit(s,'a1');s.camera=S.build(s,s);
  const same=S.build(s,s,{clip:b,mode:'same'});
  for(let f=0;f<s.timeline.durationFrames;f++)assert.deepEqual(C.evaluate(same,f),p);
  assert.equal(s.camera.keyframes[2].easing,gap===0?'cut':'smooth');
 }
});
test('stable custom framing follows retiming and element translation',()=>{
 const s=make(),[a,b]=s.timeline.clips,p=C.clamp(.72,.5,2);
 s.camera=S.build(s,s,{clip:b,mode:'custom',pose:p});assert.equal(S.owned(s),true);
 const moved=copy(s);moved.timeline.clips[1].startFrame=150;moved.timeline.durationFrames=300;
 moved.camera=S.build(s,moved);assert.deepEqual(C.evaluate(moved.camera,150),p);
 const translated=copy(moved);translated.elements[1].x+=20;translated.camera=S.build(moved,translated);
 assert.ok(Math.abs(C.evaluate(translated.camera,150).centerX-p.centerX-20/960)<1e-12);
 const unchanged=copy(translated);unchanged.camera=S.build(translated,unchanged);assert.deepEqual(unchanged.camera,translated.camera);
});
test('split, reorder, merge, duplicate and delete retain association',()=>{
 const s=make(),[a,b]=s.timeline.clips,p=C.clamp(.70,.5,2);
 s.camera=S.build(s,s,{clip:b,mode:'custom',pose:p});
 const partition=copy(s);partition.timeline.clips=[{...a,clipId:'first'}, {...b,clipId:'rabbit1',durationFrames:45},{...b,clipId:'rabbit2',startFrame:165,durationFrames:45}];
 partition.camera=S.build(s,partition);assert.deepEqual(C.evaluate(partition.camera,120),p);assert.deepEqual(C.evaluate(partition.camera,165),p);
 const reordered=copy(partition);reordered.timeline.clips[1].startFrame=165;reordered.timeline.clips[2].startFrame=120;reordered.camera=S.build(partition,reordered);assert.equal(S.owned(reordered),true);
 const merged=copy(reordered);merged.timeline.clips=[reordered.timeline.clips[0],{...reordered.timeline.clips[2],durationFrames:90}];merged.camera=S.build(reordered,merged);assert.deepEqual(C.evaluate(merged.camera,120),p);
 const duplicate=copy(merged);duplicate.elements.push({...duplicate.elements[0],id:'a3',x:480});duplicate.timeline.clips.push({elementId:'a3',startFrame:210,durationFrames:90});duplicate.timeline.durationFrames=300;duplicate.camera=S.build(merged,duplicate);assert.equal(S.owned(duplicate),true);
 const removed=copy(duplicate);removed.elements=removed.elements.filter(e=>e.id!=='a2');removed.timeline.clips=removed.timeline.clips.filter(c=>c.elementId!=='a2');removed.camera=S.build(duplicate,removed);assert.equal(removed.camera.keyframes.length,4);assert.equal(S.owned(removed),true);
});
test('manual cameras never claim auto ownership',()=>{
 const s=make();s.camera=S.build(s,s);const manual=S.manual(s.camera);assert.equal(S.owned({...s,camera:manual}),false);
 for(let f=0;f<210;f++)assert.deepEqual(C.evaluate(manual,f),C.evaluate(s.camera,f));
});

test('final overview only uses trailing time, stable final union and native keys',()=>{
 const s=make(15);s.timeline.durationFrames=300;s.camera=S.build(s,s);
 const before=s.camera,plan=S.overviewPlan(s);assert.equal(plan.ready,true);assert.equal(plan.moveFrames,24);assert.equal(plan.holdFrames,81);
 const enabled=S.build(s,s,null,true);assert.deepEqual(enabled.keyframes.slice(0,4),before.keyframes);
 assert.deepEqual(enabled.keyframes.map(k=>k.frameIndex),[0,89,105,194,218,299]);
 const saved={...s,camera:enabled};assert.equal(S.owned(saved),true);assert.equal(S.hasOverview(saved),true);
 for(let f=0;f<=194;f++)assert.deepEqual(C.evaluate(enabled,f),C.evaluate(before,f));
 for(let f=218;f<300;f++)assert.deepEqual(C.evaluate(enabled,f),plan.pose);
 assert.notDeepEqual(C.evaluate(enabled,206),plan.pose);
 const bounds=C.rect(plan.pose,960,540);
 for(const e of s.elements){for(const p of require('../studio/static/scene-composition.js').corners(e,s.assets[0]))assert.ok(p.x>=bounds.x-1e-8&&p.x<=bounds.x+bounds.width+1e-8&&p.y>=bounds.y-1e-8&&p.y<=bounds.y+bounds.height+1e-8);}
 assert.deepEqual(S.build(saved,saved,null,false),before);
 const shorter=copy(saved);shorter.timeline.durationFrames=220;
 assert.equal(S.overviewPlan(shorter).ready,false);assert.throws(()=>S.build(saved,shorter),/Extend Scene duration explicitly/);
});
test('overview excludes exits/hidden art, reports out of paper and never extends timeline',()=>{
 const s=make(15);s.timeline.durationFrames=300;s.elements[0].exit={mode:'fade',holdFrames:0,durationFrames:30};
 let p=S.overviewPlan(s);assert.equal(p.ready,true);assert.deepEqual(p.excluded,['a1']);assert.deepEqual(p.pose,S.fit(s,'a2'));
 s.elements[1].x=970;p=S.overviewPlan(s);assert.deepEqual(p.outside,['a2']);assert.deepEqual(p.pose,C.identity);assert.equal(s.timeline.durationFrames,300);
 s.elements[1].visible=false;p=S.overviewPlan(s);assert.equal(p.ready,false);assert.match(p.reason,/No illustration remains visible/);
});

test('stale derived poses/easing and overview edits do not claim auto ownership',()=>{
 const s=make(15);s.timeline.durationFrames=300;s.camera=S.build(s,s,null,true);assert.ok(S.owned(s));
 const moved=copy(s);moved.elements[0].x+=20;assert.equal(S.owned(moved),false);
 const ease=copy(s);ease.camera.keyframes[0].easing='cut';assert.equal(S.owned(ease),false);
 const forged=copy(s);for(let i=4;i<6;i++)forged.camera.keyframes[i]={...forged.camera.keyframes[i],...C.identity};
 assert.equal(S.owned(forged),false);
 const altered=copy(s);altered.timeline.clips[1].startFrame++;assert.equal(S.owned(altered),false);
});
test('native key limit refuses excess automatic parts and overview without mutation',()=>{
 const s=make(0);s.timeline.durationFrames=4000;
 s.timeline.clips=Array.from({length:128},(_,i)=>({elementId:'a1',clipId:'p'+i,startFrame:i*30,durationFrames:30}));
 const camera=S.build(s,s);assert.equal(camera.keyframes.length,256);
 assert.equal(S.overviewPlan(s).ready,false);assert.throws(()=>S.build(s,s,null,true),/key limit/);
 s.timeline.clips.push({elementId:'a1',clipId:'p128',startFrame:3840,durationFrames:30});
 const before=JSON.stringify(s);assert.throws(()=>S.build(s,s),/128 drawing clips/);assert.equal(JSON.stringify(s),before);
});

test('Set camera fixed viewport remains absolute while Auto and legacy Custom follow illustration',()=>{
 const s=make(15);s.timeline.durationFrames=300;
 // Two consecutive parts of the SAME illustration, independent authored poses.
 s.timeline.clips=[{...s.timeline.clips[0],clipId:'first',durationFrames:45},{...s.timeline.clips[0],clipId:'second',startFrame:45,durationFrames:45},s.timeline.clips[1]];
 s.camera=S.build(s,s);const fixed=C.clamp(.32,.43,2.4),clip=s.timeline.clips[1];
 s.camera=S.build(s,s,{clip,mode:'fixed',pose:fixed});assert.equal(S.owned(s),true);assert.equal(S.modeFor(s,clip),'fixed');
 const moved=copy(s);moved.elements[0].x+=60;moved.elements[0].scale*=1.2;moved.camera=S.build(s,moved);
 assert.deepEqual(C.evaluate(moved.camera,45),fixed);assert.deepEqual(C.evaluate(moved.camera,89),fixed);
 assert.notDeepEqual(C.evaluate(moved.camera,0),C.evaluate(s.camera,0));assert.equal(S.owned(moved),true);
 assert.equal(S.modeFor(moved,moved.timeline.clips[1]),'fixed');
 const automatic=S.build(moved,moved,{clip,mode:'fit'});assert.deepEqual(C.evaluate(automatic,45),S.fit(moved,'a1'));
 const legacy={...s,camera:S.build(s,s,{clip,mode:'custom',pose:fixed})};const legacyMoved={...moved,camera:S.build(legacy,moved)};
 assert.notDeepEqual(C.evaluate(legacyMoved.camera,45),fixed);assert.equal(S.modeFor(legacyMoved,clip),'custom');
 assert.deepEqual(C.evaluate(S.manual(moved.camera),45),fixed);
});
