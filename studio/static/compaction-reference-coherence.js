/* Shared document/reference transition for Studio and Headless. No renderer or geometry algorithm. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CompactionReferenceCoherence=api;})(globalThis,()=>{
  'use strict';
  const clone=value=>value==null?value:JSON.parse(JSON.stringify(value));
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function impact(before,after){
    const old=new Map(before.strokes.map(s=>[s.id,s])),current=new Map(after.strokes.map(s=>[s.id,s]));
    const removed=[...old.keys()].filter(id=>!current.has(id)),added=[...current.keys()].filter(id=>!old.has(id));
    const geometry=[...current].filter(([id,s])=>old.has(id)&&old.get(id).d!==s.d).map(([id])=>id);
    const width=[...current].filter(([id,s])=>old.has(id)&&old.get(id).width!==s.width).map(([id])=>id);
    const mask=!same(before.maskEdits,after.maskEdits);
    return {removed,added,geometry,width,mask,affectsReference:Boolean(removed.length||added.length||geometry.length||width.length||mask)};
  }
  function validateArchive(entries,E){
    if(!Array.isArray(entries)||entries.length>1000)throw Error('Archivo de referencias de compactación inválido.');
    const ids=new Set();
    for(const entry of entries){
      const ref=entry?.reference;
      if(!entry||typeof entry.id!=='string'||ids.has(entry.id)||typeof entry.reason!=='string'||!ref||ref.version!==1||
        typeof ref.id!=='string'||!Number.isInteger(ref.width)||!Number.isInteger(ref.height)||
        !/^[a-f0-9]{64}$/.test(ref.initialFingerprint)||!ref.strokes||typeof ref.strokes!=='object'||Array.isArray(ref.strokes)||
        !Array.isArray(ref.appliedPasses)||!Array.isArray(ref.parameters))throw Error('Referencia histórica de compactación inválida.');
      ids.add(entry.id);
      for(const [id,s] of Object.entries(ref.strokes)){
        if(!id||!s||typeof s.d!=='string'||!Number.isFinite(s.width)||s.width<=0)throw Error('Recorrido histórico inválido.');
        E.pathSegments(s.d);
      }
      for(const pass of ref.appliedPasses){
        if(!pass||!Array.isArray(pass.ids)||!pass.afterD||pass.ids.some(id=>!ref.strokes[id]||typeof pass.afterD[id]!=='string'))throw Error('Pasada histórica inválida.');
        for(const id of pass.ids)E.pathSegments(pass.afterD[id]);
      }
    }
    return true;
  }
  function create(E,adapter){
    if(!E?.commit||!E?.undo||!E?.redo||!adapter?.get||!adapter?.set)throw Error('Falta el historial o el adaptador de referencias.');
    const snapshot=()=>({active:clone(adapter.get()),archive:clone(adapter.getArchive?.()||[])});
    const plan=(history,next)=>{const change=impact(history.present,next),active=adapter.get();return {action:active&&change.affectsReference?'archive':'preserve',
      reason:change.mask?'mask_changed':change.removed.length||change.added.length?'stroke_identity_changed':change.width.length?'stroke_width_changed':change.geometry.length?'stroke_geometry_changed':null,
      affected:change,activeReferenceId:active?.id||null};};
    function commit(history,label,next,options={}){
      const before=snapshot(),change=impact(history.present,next),invalidate=Boolean(before.active&&change.affectsReference&&!options.compactionPass);
      if(invalidate&&before.archive.length>=1000)throw Error('El archivo de referencias de compactación alcanzó su límite.');
      let after=null;
      if(invalidate){
        const entry={id:`${before.active.id}:${before.archive.length+1}`,reason:change.mask?'mask_changed':change.removed.length||change.added.length?'stroke_identity_changed':change.width.length?'stroke_width_changed':'stroke_geometry_changed',
          beforeFingerprint:before.active.initialFingerprint,invalidatedAt:new Date().toISOString(),reference:before.active};
        after={active:null,archive:[...before.archive,entry]};validateArchive(after.archive,E);
      }
      const changed=E.commit(history,label,next);
      if(!changed)return {changed:false,referenceAction:'preserved',impact:change};
      history.past.at(-1).compactionSnapshot=before;
      if(invalidate)adapter.set(after.active,after.archive);
      return {changed:true,referenceAction:invalidate?'archived':'preserved',impact:change,archivedReferenceId:invalidate?before.active.id:null};
    }
    function transition(history,kind){
      const entry=history[kind==='undo'?'past':'future'].at(-1);if(!entry)return false;
      const before=snapshot(),target=clone(entry.compactionSnapshot||before),changed=E[kind](history);
      if(!changed)return false;
      history[kind==='undo'?'future':'past'].at(-1).compactionSnapshot=before;
      validateArchive(target.archive,E);adapter.set(target.active,target.archive);
      return true;
    }
    return {commit,undo:history=>transition(history,'undo'),redo:history=>transition(history,'redo'),snapshot,plan,impact,validateArchive:entries=>validateArchive(entries,E)};
  }
  return {create,impact,validateArchive};
});
