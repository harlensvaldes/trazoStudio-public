const {test}=require('node:test');
const assert=require('node:assert/strict');
const E=require('../studio/static/editor-document.js');
const Format=require('../studio/static/project-format.js');
const R=require('../studio/headless/document_runtime.cjs');
const Actions=require('../studio/static/document-actions.js');
const canonical=require('../studio/herramientas/trazos-deterministas/src/canonical.js');
const Studio=require('../studio/static/structured-organization.js');
const ReferenceCoherence=require('../studio/static/compaction-reference-coherence.js');
const kit=require('../studio/herramientas/trazos-deterministas/src/node.js').toolkit();

function fixture(compacted=false,strokes=3,gap=0){
  const opened=R.execute({action:'create_blank',width:30,height:20});
  const state=opened.state,document=E.create(30,20);
  document.strokes=[
    {id:'a',d:'M 1 1 L 10 1',width:2,color:'#000000',outer:false},
    {id:'b',d:`M ${10+gap} 1 L 20 1`,width:2,color:'#000000',outer:false},
    {id:'c',d:'M 1 12 L 6 12',width:2,color:'#000000',outer:false},
  ].slice(0,strokes);
  state.history=E.history(document);state.project.editor.document=E.clone(document);
  state.project.result={width:30,height:20,paths:document.strokes.length,package_name:'ts079-synthetic',outer_width_max:2,warnings:[],
    files:{'trazos.svg':{mime:'image/svg+xml',data:Buffer.from(Actions.toSvg(document)).toString('base64')}},
    zip:Buffer.from('PK\x03\x04').toString('base64')};
  state.project.ui.view='result';state.project.ui.layers.strokes=true;state.project.editor.mode='traces';
  if(compacted)state.project.editor.compaction={version:1,id:'reference',width:30,height:20,
    initialFingerprint:canonical.fingerprint(document).value,maskSha256:null,
    strokes:Object.fromEntries(document.strokes.map(s=>[s.id,{d:s.d,width:s.width}])),
    appliedPasses:[],parameters:[]};
  Format.validate(state.project);return R.execute({action:'open',project:state.project});
}
const expected=state=>({documentId:state.documentId,revision:state.revision,fingerprint:canonical.fingerprint(state.history.present).value});
const repair=(state,id,ids,kind='deleteStrokes')=>({requestId:id,expected:expected(state),ids,config:{},reason:'Revisión geométrica explícita',findingIds:[],...(kind==='mergeStrokes'?{reverseIds:[]}:{})});

test('official reversal keeps identity, attributes and memberships with undo/redo',()=>{
  let state=fixture().state;
  const proposal={requestId:'reverse-a',expected:expected(state),operations:[{type:'reverseStrokes',ids:['a']}]};
  const simulation=R.execute({action:'organization_simulate',state,proposal});
  assert.equal(simulation.result.response.status,'simulated');
  assert.equal(state.history.past.length,0);
  const applied=R.execute({action:'organization_apply',state,proposal});state=applied.state;
  assert.equal(applied.result.response.status,'applied');
  assert.equal(applied.result.response.integrity.documentVerdict,'PASS');
  assert.equal(applied.result.response.historyEntries,1);
  const a=state.history.present.strokes[0];
  assert.deepEqual(E.pathSegments(a.d).start,[10,1]);
  assert.deepEqual(E.pathSegments(a.d).segments.at(-1).end,[1,1]);
  assert.equal(a.width,2);assert.equal(a.color,'#000000');assert.equal(a.id,'a');
  assert.equal(R.execute({action:'organization_apply',state,proposal}).result.response.replayed,true);
  const undone=R.execute({action:'undo',state,expected:{document_id:state.documentId,revision:state.revision,fingerprint:expected(state).fingerprint}});
  state=undone.state;assert.deepEqual(E.pathSegments(state.history.present.strokes[0].d).start,[1,1]);
  const redone=R.execute({action:'redo',state,expected:{document_id:state.documentId,revision:state.revision,fingerprint:expected(state).fingerprint}});
  Format.validate(R.execute({action:'export',state:redone.state}).result.project);
});

test('compacted deletion, merge, reversal and width archive R0 atomically and restore it with history',async()=>{
  for(const kind of ['delete','merge','reverse','width']){
    let state=fixture(true,kind==='delete'?3:2).state;
    const original=E.clone(state.project.editor.compaction),untouched=state.history.present.strokes[0];
    let result;
    if(kind==='reverse'){
      const request={requestId:'reverse-a',expected:expected(state),operations:[{type:'reverseStrokes',ids:['a']}]};
      assert.equal(R.execute({action:'organization_simulate',state,proposal:request}).result.response.referencePlan.action,'archive');
      result=R.execute({action:'organization_apply',state,proposal:request});
    }else if(kind==='width'){
      result=R.execute({action:'set_stroke_width',state,expected:{document_id:state.documentId,revision:0,fingerprint:expected(state).fingerprint},stroke_ids:['b'],width:3});
    }else{
      const request=repair(state,kind,kind==='merge'?['a','b']:['b'],kind==='merge'?'mergeStrokes':'deleteStrokes');
      const simulated=await R.execute({action:`organization_${kind}_simulate`,state,proposal:request});state=simulated.state;
      assert.equal(simulated.result.response.referencePlan.action,'archive');
      result=await R.execute({action:`organization_${kind}_apply`,state,proposal:request});
    }
    state=result.state;
    assert.equal(state.history.past.length,1,kind);
    assert.equal(state.project.editor.compaction,undefined,kind);
    assert.deepEqual(state.project.editor.compactionArchive[0].reference,original,kind);
    if(kind==='delete'||kind==='width')assert.deepEqual(state.history.present.strokes[0],untouched);
    const saved=R.execute({action:'export',state}).result.project;Format.validate(saved);
    assert.equal(R.execute({action:'open',project:saved}).state.project.editor.compactionArchive.length,1);
    state=R.execute({action:'undo',state,expected:{document_id:state.documentId,revision:state.revision,fingerprint:expected(state).fingerprint}}).state;
    assert.deepEqual(state.project.editor.compaction,original,kind);assert.equal(state.project.editor.compactionArchive,undefined);
    Format.validate(R.execute({action:'export',state}).result.project);
    state=R.execute({action:'redo',state,expected:{document_id:state.documentId,revision:state.revision,fingerprint:expected(state).fingerprint}}).state;
    assert.equal(state.project.editor.compaction,undefined);assert.equal(state.project.editor.compactionArchive.length,1);
    Format.validate(R.execute({action:'export',state}).result.project);
  }
});
test('compacted project remains valid through semantic commit, undo, redo and Studio-format reopen',()=>{
  let state=fixture(true,2).state;
  const proposal={requestId:'semantic-only',expected:expected(state),operations:[{type:'createGroup',as:'group',name:'Parte',ids:['a']}]};
  const changed=R.execute({action:'organization_apply',state,proposal});state=changed.state;
  assert.equal(changed.result.response.status,'applied');
  Format.validate(R.execute({action:'export',state}).result.project);
  const undo=R.execute({action:'undo',state,expected:{document_id:state.documentId,revision:state.revision,fingerprint:expected(state).fingerprint}});
  state=undo.state;assert.equal(state.history.present.groups.length,0);
  Format.validate(R.execute({action:'export',state}).result.project);
  const redo=R.execute({action:'redo',state,expected:{document_id:state.documentId,revision:state.revision,fingerprint:expected(state).fingerprint}});
  state=redo.state;assert.equal(state.history.present.groups.length,1);
  const saved=R.execute({action:'export',state}).result.project;Format.validate(saved);
  assert.equal(R.execute({action:'open',project:saved}).state.history.present.groups[0].name,'Parte');
  assert.equal(Object.keys(saved.editor.compaction.strokes).length,2);
});

test('invalid repair on compacted document leaves document and reference untouched',async()=>{
  let state=fixture(true,2).state;
  const before=JSON.stringify(state.project),fingerprint=expected(state).fingerprint;
  const bad=repair(state,'bad-delete',['a','b']);
  const simulation=await R.execute({action:'organization_delete_simulate',state,proposal:bad});state=simulation.state;
  assert.equal(simulation.result.response.status,'rejected');
  assert.equal(JSON.stringify(state.project),before);assert.equal(state.history.past.length,0);
  assert.equal(expected(state).fingerprint,fingerprint);
  const stale={...repair(state,'stale-delete',['b']),expected:{...expected(state),revision:99}};
  assert.equal((await R.execute({action:'organization_delete_apply',state,proposal:stale})).result.response.errors[0].code,'SIMULATION_REQUIRED');
  assert.equal(JSON.stringify(state.project),before);
});

test('Studio and Headless share the compacted-document reference transition',async()=>{
  const project=fixture(true,2).state.project,opened=R.execute({action:'open',project});let state=opened.state;
  const history=E.history(project.editor.document);let active=E.clone(project.editor.compaction),archive=[],revision=0;
  const coherence=ReferenceCoherence.create(E,{get:()=>active,getArchive:()=>archive,set:(next,entries)=>{active=E.clone(next);archive=E.clone(entries);}});
  const studio=Studio.create(E,kit,{read:()=>history.present,scope:()=>history,revision:()=>revision,available:()=>true,
    commit:(next,label)=>{const change=coherence.commit(history,label,next);if(change.changed)revision++;return change.changed;},
    undo:()=>coherence.undo(history),redo:()=>coherence.redo(history),afterCommit:()=>{},selection:()=>[],select:()=>{},
    referencePlan:(before,next)=>coherence.plan(history,next),referenceStatus:()=>({active:active?.id||null,archived:archive.length})},'studio-compact');
  const headlessRequest=repair(state,'same-compact-delete',['b']);
  const simulated=await R.execute({action:'organization_delete_simulate',state,proposal:headlessRequest});state=simulated.state;
  const h=await R.execute({action:'organization_delete_apply',state,proposal:headlessRequest});state=h.state;
  const official={requestId:'same-compact-delete',expected:studio.getDocument().expected,ids:['b'],config:{}};
  assert.equal((await studio.simulateDeleteStrokes({expected:official.expected,ids:['b'],config:{}})).referencePlan.action,'archive');
  assert.equal((await studio.deleteStrokes(official)).status,'applied');
  assert.deepEqual(history.present,state.history.present);
  assert.deepEqual(archive.map(({invalidatedAt,...entry})=>entry),state.project.editor.compactionArchive.map(({invalidatedAt,...entry})=>entry));
  assert.equal(active,null);
  assert.equal(coherence.undo(history),true);assert.ok(active);
  assert.equal(coherence.redo(history),true);assert.equal(active,null);
});

test('proximity merge exposes added connector and requires complete official comparison',async()=>{
  let state=fixture(false,2,1).state;
  const candidates=R.execute({action:'organization_merge_candidates',state,config:{mode:'proximity',maxGap:1,maxTangentAngle:30,maxConnectorAngle:30}});
  assert.equal(candidates.result.response.report.status,'complete');
  assert.ok(candidates.result.response.candidates.some(c=>c.eligible&&c.mode==='proximity'));
  const proposal={...repair(state,'join-gap',['a','b'],'mergeStrokes'),
    config:{mode:'proximity',maxGap:1,maxTangentAngle:30,maxConnectorAngle:30}};
  const simulated=await R.execute({action:'organization_merge_simulate',state,proposal});state=simulated.state;
  assert.equal(simulated.result.response.status,'simulated');
  assert.equal(simulated.result.response.mode,'proximity');
  assert.equal(simulated.result.response.addedSegments,1);
  assert.equal(simulated.result.response.connector.length,1);
  assert.equal(simulated.result.response.visualVerification,'NOT_VERIFIED');
  const applied=await R.execute({action:'organization_merge_apply',state,proposal});
  assert.equal(applied.result.response.status,'applied');
  assert.equal(applied.result.response.impact.status,'complete');
  assert.equal(applied.result.response.connector.length,1);
  Format.validate(R.execute({action:'export',state:applied.state}).result.project);
});

test('uncompacted selective deletion and exact merge remain reversible and persist',async()=>{
  let state=fixture().state;
  const del=repair(state,'delete-c',['c']);
  const simulation=await R.execute({action:'organization_delete_simulate',state,proposal:del});state=simulation.state;
  assert.equal(simulation.result.response.status,'simulated');
  assert.equal(simulation.result.response.integrity.ok,true);
  assert.equal(state.history.past.length,0);
  const crossKind={requestId:del.requestId,expected:expected(state),operations:[{type:'reverseStrokes',ids:['a']}]};
  assert.equal(R.execute({action:'organization_simulate',state,proposal:crossKind}).result.response.errors[0].code,'REQUEST_CONFLICT');
  assert.equal(R.execute({action:'organization_apply',state,proposal:crossKind}).result.response.errors[0].code,'REQUEST_CONFLICT');
  const applied=await R.execute({action:'organization_delete_apply',state,proposal:del});state=applied.state;
  assert.equal(applied.result.response.status,'applied');assert.equal(applied.result.response.historyEntries,1);
  assert.deepEqual(state.history.present.strokes.map(s=>s.id),['a','b']);
  assert.equal((await R.execute({action:'organization_delete_apply',state,proposal:del})).result.response.replayed,true);
  const conflicting={...del,reason:'Otro motivo'};
  assert.equal((await R.execute({action:'organization_delete_apply',state,proposal:conflicting})).result.response.errors[0].code,'REQUEST_CONFLICT');
  const merge=repair(state,'merge-ab',['a','b'],'mergeStrokes');
  const mergedSimulation=await R.execute({action:'organization_merge_simulate',state,proposal:merge});state=mergedSimulation.state;
  assert.equal(mergedSimulation.result.response.status,'simulated');
  const merged=await R.execute({action:'organization_merge_apply',state,proposal:merge});state=merged.state;
  assert.equal(merged.result.response.status,'applied');assert.equal(merged.result.response.mode,'exact');
  assert.equal(state.history.present.strokes.length,1);
  const saved=R.execute({action:'export',state}).result.project;Format.validate(saved);
  const reopened=R.execute({action:'open',project:saved});assert.equal(reopened.state.history.present.strokes.length,1);
  const undo=R.execute({action:'undo',state,expected:{document_id:state.documentId,revision:state.revision,fingerprint:expected(state).fingerprint}});
  state=undo.state;assert.equal(state.history.present.strokes.length,2);
  const redo=R.execute({action:'redo',state,expected:{document_id:state.documentId,revision:state.revision,fingerprint:expected(state).fingerprint}});
  Format.validate(R.execute({action:'export',state:redo.state}).result.project);
});

test('Studio and Headless use the same document logic for reversal, deletion and exact merge',async()=>{
  for(const kind of ['reverse','delete','merge']){
    const project=fixture().state.project,opened=R.execute({action:'open',project});let state=opened.state;
    const history=E.history(project.editor.document);let revision=0,selection=[];
    const studio=Studio.create(E,kit,{read:()=>history.present,scope:()=>history,revision:()=>revision,available:()=>true,
      commit:(next,label)=>{const changed=E.commit(history,label,next);if(changed)revision++;return changed;},
      afterCommit:()=>{},selection:()=>selection,select:ids=>{selection=ids;}},'studio-'+kind);
    if(kind==='reverse'){
      const request={requestId:'same-reverse',expected:expected(state),operations:[{type:'reverseStrokes',ids:['a']}]};
      const headless=R.execute({action:'organization_apply',state,proposal:request});
      assert.equal(headless.result.response.status,'applied');
      const local=studio.applyOrganization({...request,expected:studio.getDocument().expected});
      assert.equal(local.status,'applied');state=headless.state;
    }else{
      const request=repair(state,'same-'+kind,kind==='delete'?['c']:['a','b'],kind==='delete'?'deleteStrokes':'mergeStrokes');
      const sim=await R.execute({action:`organization_${kind}_simulate`,state,proposal:request});state=sim.state;
      const headless=await R.execute({action:`organization_${kind}_apply`,state,proposal:request});
      assert.equal(headless.result.response.status,'applied');state=headless.state;
      const official={requestId:request.requestId,expected:studio.getDocument().expected,ids:request.ids,config:{},
        ...(kind==='merge'?{reverseIds:[]}:{})};
      const local=await studio[kind==='delete'?'deleteStrokes':'mergeStrokes'](official);
      assert.equal(local.status,'applied');
    }
    assert.deepEqual(state.history.present,history.present,kind);
  }
});

test('merge simulation application availability reflects eligibility without modifying geometry',async()=>{
  const state=fixture().state, before=JSON.stringify(state.project), identity=expected(state);
  const rejected=await R.execute({action:'organization_merge_simulate',state,proposal:repair(state,'bad-merge',['a','c'],'mergeStrokes')});
  assert.equal(rejected.result.response.status,'rejected');
  assert.equal(rejected.result.response.validation.ok,false);
  assert.deepEqual(rejected.result.response.application,{available:false,reason:'MERGE_REJECTED'});
  assert.equal(rejected.result.response.errors[0].code,'MERGE_INCOMPATIBLE');
  assert.equal(JSON.stringify(rejected.state.project),before);
  assert.deepEqual(expected(rejected.state),identity);
  const valid=await R.execute({action:'organization_merge_simulate',state:rejected.state,proposal:repair(state,'good-merge',['a','b'],'mergeStrokes')});
  assert.equal(valid.result.response.status,'simulated');
  assert.deepEqual(valid.result.response.application,{available:true,reason:null});
  assert.equal(JSON.stringify(valid.state.project),before);
  assert.deepEqual(expected(valid.state),identity);
});
