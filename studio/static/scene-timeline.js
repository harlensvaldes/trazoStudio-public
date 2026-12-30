/* Scene B1/B2: integer-frame semantic timing, independent of visual layer order. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./scene-exit.js'):root.SceneExit);if(typeof module==='object'&&module.exports)module.exports=api;else root.SceneTimeline=api;})(globalThis,Exit=>{
  'use strict';
  const FPS=30,MIN_CLIP=30,DEFAULT_CLIP=90,DEFAULT_GAP=15,DEFAULT_HOLD=60,MAX_FRAMES=18000,MAX_PARTS=256;
  const fail=message=>{throw Object.assign(new Error(message),{code:'INVALID_INPUT'});};
  const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const keys=(v,allowed)=>{if(!plain(v)||Object.keys(v).some(k=>!allowed.includes(k))||allowed.some(k=>!Object.hasOwn(v,k)))fail('Invalid timeline contract.');};
  const identifier=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
  const label=v=>typeof v==='string'&&v.trim().length>0&&v.length<=120;
  const assetCache=new WeakMap();
  function assetInventory(asset){
    if(!asset||typeof asset.payload!=='string')fail('The Illustration for this instance was not found.');
    const cached=assetCache.get(asset);
    if(cached?.payload===asset.payload)return cached.value;
    let document;try{document=JSON.parse(asset.payload).editor.document;}catch{fail('Illustration has no valid stroke document.');}
    const strokeIds=document.strokes.map(s=>s.id),idSet=new Set(strokeIds);
    if(!strokeIds.length||strokeIds.length!==asset.strokes||idSet.size!==strokeIds.length||strokeIds.some(v=>typeof v!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v)))fail('Invalid stroke identities.');
    const index=new Map(strokeIds.map((id,i)=>[id,i]));
    const groups=(document.groups||[]).map(g=>{
      const members=new Set(g.members||[]);
      return {id:g.id,name:g.name,strokeIds:strokeIds.filter(id=>members.has(id))};
    }).filter(g=>g.strokeIds.length);
    const zones=(document.zones||[]).map(z=>({id:z.id,name:z.name,
      strokeIds:document.strokes.filter(s=>s.zone===z.id).map(s=>s.id)})).filter(z=>z.strokeIds.length);
    // Keep only the immutable semantic inventory, not an extra complete project.
    const value={strokeIds,index,groups,zones};assetCache.set(asset,{payload:asset.payload,value});return value;
  }
  function inventory(scene,elementId){
    const e=scene.elements.find(x=>x.id===elementId);
    if(!e)fail('Scene element not found.');
    const a=scene.assets.find(x=>x.id===e.assetId),v=assetInventory(a);
    const group=g=>({...g,strokeIds:[...g.strokeIds]});
    return {elementId,assetId:e.assetId,strokeIds:[...v.strokeIds],groups:v.groups.map(group),zones:v.zones.map(group)};
  }
  function shape(t,elements,assets=[],{sorted=true}={}){
    keys(t,['version','fps','durationFrames','clips']);
    if(![1,2].includes(t.version)||t.fps!==FPS||!Number.isSafeInteger(t.durationFrames)||t.durationFrames<MIN_CLIP||t.durationFrames>MAX_FRAMES||
      !Array.isArray(t.clips)||t.clips.length>MAX_PARTS||(t.version===1&&t.clips.length!==elements.length))
      fail('The timeline must include all elements and respect duration limits.');
    const byElement=new Map(elements.map(e=>[e.id,e])),byAsset=new Map(assets.map(a=>[a.id,a])),seen=new Set(),clipIds=new Set(),partitions=new Map(),clips=[];
    if(t.version===2)for(const e of elements){const info=assetInventory(byAsset.get(e.assetId));partitions.set(e.id,{info,seen:new Set(),count:0});}
    for(const c of t.clips){
      keys(c,t.version===1?['elementId','startFrame','durationFrames']:['clipId','elementId','strokeIds','label','startFrame','durationFrames']);
      if(typeof c.elementId!=='string'||!byElement.has(c.elementId)||
        !Number.isSafeInteger(c.startFrame)||c.startFrame<0||!Number.isSafeInteger(c.durationFrames)||c.durationFrames<MIN_CLIP||
        c.startFrame+c.durationFrames>t.durationFrames)fail('Invalid timeline clip: element, start or duration is outside the contract.');
      if(t.version===1){if(seen.has(c.elementId))fail('B1 allows only one clip per element.');seen.add(c.elementId);}
      else{
        if(!identifier(c.clipId)||clipIds.has(c.clipId)||!label(c.label)||!Array.isArray(c.strokeIds)||!c.strokeIds.length)fail('Invalid part identity, label or stroke selection.');
        clipIds.add(c.clipId);const part=partitions.get(c.elementId);let prior=-1;
        if(++part.count>1&&Object.hasOwn(byElement.get(c.elementId),'entrance'))fail('Entrance animations use one complete Illustration clip. Merge the parts or switch to Draw strokes.');
        for(const id of c.strokeIds){
          const index=part.info.index.get(id);
          if(typeof id!=='string'||index===undefined||index<=prior||part.seen.has(id))
            fail('Each part must contain disjoint original stroke IDs in Illustration order.');
          prior=index;part.seen.add(id);
        }
      }
      clips.push(c);
    }
    if(t.version===2)for(const part of partitions.values())if(part.seen.size!==part.info.strokeIds.length)fail('Each stroke in the instance must belong to exactly one part.');
    const ordered=clips.slice().sort((a,b)=>a.startFrame-b.startFrame||a.elementId.localeCompare(b.elementId));
    let end=0;
    for(let i=0;i<ordered.length;i++){
      const c=ordered[i];if(c.startFrame<end)fail('Clips overlap: leave space between drawings.');
      if(sorted&&c!==clips[i])fail('Clips must be stored in chronological order.');
      end=c.startFrame+c.durationFrames;
    }
    for(const e of elements)if(Object.hasOwn(e,'exit')){const s=Exit.schedule(e,t);if(!s||s.exitEnd>t.durationFrames)fail('Exit for '+e.name+' requires Scene duration of at least '+(s?.exitEnd??0)+' frames. Extend the Scene or shorten Hold/Exit.');}
    return ordered;
  }
  function validate(t,elements,assets=[]){shape(t,elements,assets);return t;}
  function normalize(t,elements,assets=[]){
    const clips=shape(t,elements,assets,{sorted:false}).map(c=>t.version===2?{...c,strokeIds:[...c.strokeIds]}:{...c});
    return validate({...t,clips},elements,assets);
  }
  function seed(elements){
    const clips=elements.map((e,i)=>({elementId:e.id,startFrame:i*(DEFAULT_CLIP+DEFAULT_GAP),durationFrames:DEFAULT_CLIP}));
    const durationFrames=Math.max(clips.length?clips.at(-1).startFrame+DEFAULT_CLIP+DEFAULT_HOLD:DEFAULT_HOLD,...clips.map((c,i)=>Exit.requiredEnd(elements[i],c.startFrame+c.durationFrames)));
    return validate({version:1,fps:FPS,durationFrames,clips},elements);
  }
  function upgrade(t,elements,assets){
    validate(t,elements,assets);if(t.version===2)return t;
    const scene={elements,assets};
    const clips=t.clips.map((c,i)=>({...c,clipId:'c'+(i+1),strokeIds:inventory(scene,c.elementId).strokeIds,label:'Full drawing'}));
    return validate({...t,version:2,clips},elements,assets);
  }
  function split(t,elements,assets,{clipId,newClipId,strokeIds,label:partLabel,firstDurationFrames}){
    if(t.version!==2)fail('Enable stroke direction before splitting a clip.');
    validate(t,elements,assets);
    const c=t.clips.find(x=>x.clipId===clipId);
    if(c&&Object.hasOwn(elements.find(e=>e.id===c.elementId),'entrance'))fail('Entrance animations use one complete Illustration clip. Switch to Draw strokes before splitting.');
    if(!c||!identifier(newClipId)||t.clips.some(x=>x.clipId===newClipId)||!label(partLabel)||!Array.isArray(strokeIds)||
      !strokeIds.length||strokeIds.length>=c.strokeIds.length||new Set(strokeIds).size!==strokeIds.length||
      !Number.isSafeInteger(firstDurationFrames)||firstDurationFrames<MIN_CLIP||c.durationFrames-firstDurationFrames<MIN_CLIP)
      fail('Splitting requires a proper subset, a new identity and at least one second per clip.');
    const allowed=new Set(c.strokeIds);
    if(Array.from(strokeIds).some(id=>!allowed.has(id)))fail('Selection includes strokes outside the clip.');
    const selection=new Set(strokeIds);
    const first={...c,strokeIds:c.strokeIds.filter(id=>selection.has(id)),label:partLabel,durationFrames:firstDurationFrames};
    const rest={...c,clipId:newClipId,strokeIds:c.strokeIds.filter(id=>!selection.has(id)),label:('Remaining · '+c.label).slice(0,120),
      startFrame:c.startFrame+firstDurationFrames,durationFrames:c.durationFrames-firstDurationFrames};
    return validate({...t,clips:t.clips.flatMap(x=>x===c?[first,rest]:[x])},elements,assets);
  }
  // Preview an optional zone subdivision without editing geometry, the source
  // Illustration or the selected clip. First stroke occurrence defines cue order.
  function planZoneSplit(t,elements,assets,{clipId}={}){
    if(t?.version!==2)fail('Enable stroke direction before splitting a clip by zones.');
    validate(t,elements,assets);
    const clip=t.clips.find(c=>c.clipId===clipId);
    if(!clip)fail('Timeline clip not found.');
    const element=elements.find(e=>e.id===clip.elementId);
    if(Object.hasOwn(element,'entrance'))fail('Entrance animations use one complete Illustration clip. Switch to Draw strokes before splitting.');
    const resource=assets.find(a=>a.id===element.assetId),info=assetInventory(resource);
    const zoneByStroke=new Map(),partsByZone=new Map();
    for(const zone of info.zones)for(const id of zone.strokeIds)zoneByStroke.set(id,zone);
    for(const id of clip.strokeIds){
      const zone=zoneByStroke.get(id),zoneId=zone?.id??null;
      if(!partsByZone.has(zoneId))partsByZone.set(zoneId,{zoneId,label:zoneId===null?'Unassigned strokes':label(zone?.name)?zone.name:('Zone '+zoneId).slice(0,120),strokeIds:[],
        firstStrokeIndex:info.index.get(id),minDurationFrames:MIN_CLIP,clipId:null,startFrame:null,durationFrames:null});
      partsByZone.get(zoneId).strokeIds.push(id);
    }
    const parts=[...partsByZone.values()],availableDurationFrames=clip.durationFrames,neededDurationFrames=parts.length*MIN_CLIP,
      additionalFrames=Math.max(0,neededDurationFrames-availableDurationFrames);
    let reason=null;
    if(parts.length<2)reason='This clip has fewer than two populated zones or unassigned stroke groups.';
    else if(t.clips.length+parts.length-1>MAX_PARTS)reason=`Splitting would exceed the ${MAX_PARTS}-clip timeline limit.`;
    else if(additionalFrames)reason=`This split requires ${neededDurationFrames} frames (${additionalFrames} additional frames). Increase the clip duration first; other clips will not be shifted.`;
    const canSplit=reason===null;
    if(canSplit){
      const remaining=availableDurationFrames-neededDurationFrames,total=clip.strokeIds.length;
      // Integer largest-remainder apportionment, breaking ties by first appearance.
      const apportioned=parts.map((part,index)=>{const weight=remaining*part.strokeIds.length;return {index,whole:Math.floor(weight/total),remainder:weight%total};});
      const leftover=remaining-apportioned.reduce((sum,p)=>sum+p.whole,0);
      for(const p of apportioned.slice().sort((a,b)=>b.remainder-a.remainder||a.index-b.index).slice(0,leftover))p.whole++;
      const used=new Set(t.clips.map(c=>c.clipId));let serial=1,start=clip.startFrame;
      for(let index=0;index<parts.length;index++){
        const part=parts[index];if(index===0)part.clipId=clip.clipId;else{while(used.has('c'+serial))serial++;part.clipId='c'+serial++;used.add(part.clipId);}
        part.startFrame=start;part.durationFrames=MIN_CLIP+apportioned[index].whole;start+=part.durationFrames;
      }
      if(start!==clip.startFrame+clip.durationFrames)fail('Zone split did not preserve the clip duration.');
    }
    const grouped=parts.flatMap(part=>part.strokeIds),changesStrokeOrder=grouped.some((id,index)=>id!==clip.strokeIds[index]);
    return {clipId,elementId:clip.elementId,availableDurationFrames,neededDurationFrames,additionalFrames,canSplit,reason,changesStrokeOrder,parts};
  }
  function splitZones(t,elements,assets,{clipId}){
    const plan=planZoneSplit(t,elements,assets,{clipId});if(!plan.canSplit)fail(plan.reason);
    const replacement=plan.parts.map(p=>({clipId:p.clipId,elementId:plan.elementId,strokeIds:p.strokeIds,label:p.label,startFrame:p.startFrame,durationFrames:p.durationFrames}));
    return validate({...t,clips:t.clips.flatMap(c=>c.clipId===clipId?replacement:[c])},elements,assets);
  }
  // Explicit alternative to a blocked zone subdivision. Expanding one clip
  // preserves every subsequent gap and the final hold by translating all
  // later clips and the scene endpoint, never compressing their durations.
  function expandedZoneTimeline(t,clipId,additionalFrames){
    const clip=t.clips.find(c=>c.clipId===clipId);
    return {...t,durationFrames:t.durationFrames+additionalFrames,clips:t.clips.map(c=>c===clip?{...c,durationFrames:c.durationFrames+additionalFrames}:
      c.startFrame>clip.startFrame?{...c,startFrame:c.startFrame+additionalFrames}:c)};
  }
  function planZoneFit(t,elements,assets,{clipId}={}){
    const original=planZoneSplit(t,elements,assets,{clipId}),clip=t.clips.find(c=>c.clipId===clipId),
      eligible=!original.canSplit&&original.parts.length>=2&&t.clips.length+original.parts.length-1<=MAX_PARTS&&original.additionalFrames>0,
      additionalFrames=eligible?original.additionalFrames:0,oldClipDurationFrames=clip.durationFrames,
      oldSceneDurationFrames=t.durationFrames,newClipDurationFrames=oldClipDurationFrames+additionalFrames,newSceneDurationFrames=oldSceneDurationFrames+additionalFrames;
    let reason=null,plan=null,shiftedClips=[];
    if(!eligible)reason=original.reason??'This clip already has enough time for its zones.';
    else if(newSceneDurationFrames>MAX_FRAMES)reason=`Fitting the zones would exceed the ${MAX_FRAMES}-frame scene duration limit.`;
    else{
      const adjusted=expandedZoneTimeline(t,clipId,additionalFrames);
      plan=planZoneSplit(adjusted,elements,assets,{clipId});
      if(!plan.canSplit){reason=plan.reason;plan=null;}
      else shiftedClips=t.clips.filter(c=>c.startFrame>clip.startFrame).map(c=>({clipId:c.clipId,oldStartFrame:c.startFrame,
        newStartFrame:c.startFrame+additionalFrames,durationFrames:c.durationFrames}));
    }
    return {canFit:reason===null&&plan!==null,reason,clipId,elementId:clip.elementId,additionalFrames,oldClipDurationFrames,newClipDurationFrames,
      oldSceneDurationFrames,newSceneDurationFrames,shiftedClips,plan};
  }
  function fitAndSplitZones(t,elements,assets,{clipId}){
    const fit=planZoneFit(t,elements,assets,{clipId});if(!fit.canFit)fail(fit.reason);
    return splitZones(expandedZoneTimeline(t,clipId,fit.additionalFrames),elements,assets,{clipId});
  }
  // Merge two touching clips from the same instance, without changing any
  // neighboring cue or the stroke partition. The original Illustration
  // order is restored within the merged clip; expose a warning if that
  // differs from the previous in-time order.
  function planMerge(t,elements,assets,{clipId,otherClipId,label:partLabel}){
    if(t?.version!==2)fail('Enable stroke direction before merging clips.');
    validate(t,elements,assets);
    const a=t.clips.find(c=>c.clipId===clipId),b=t.clips.find(c=>c.clipId===otherClipId);
    if(!a||!b)fail('Timeline clip not found.');
    const ordered=[a,b].sort((x,y)=>x.startFrame-y.startFrame),[first,second]=ordered,clipIds=ordered.map(c=>c.clipId);
    const name=partLabel===undefined?(first.label+' + '+second.label).slice(0,120):partLabel;
    const blocked=reason=>({canMerge:false,reason,clipIds,elementId:first.elementId===second.elementId?first.elementId:null,clipId:null,strokeIds:[],
      label:typeof name==='string'?name:null,startFrame:null,durationFrames:null,changesStrokeOrder:false});
    if(a===b)return blocked('Select two distinct clips.');
    if(first.elementId!==second.elementId)return blocked('Only clips from the same Illustration instance can be merged.');
    if(first.startFrame+first.durationFrames!==second.startFrame)
      return blocked('The clips must touch in the timeline. Move them next to each other without a gap or another clip between them.');
    if(!label(name))return blocked('Enter a nonempty clip name of at most 120 characters.');
    const e=elements.find(x=>x.id===first.elementId),asset=assets.find(x=>x.id===e.assetId);
    const inTime=[...first.strokeIds,...second.strokeIds],selected=new Set(inTime);
    const strokeIds=assetInventory(asset).strokeIds.filter(id=>selected.has(id));
    if(strokeIds.length!==inTime.length)fail('The merged clip did not preserve the original stroke partition.');
    return {canMerge:true,reason:null,clipIds,elementId:first.elementId,clipId:first.clipId,strokeIds,label:name,
      startFrame:first.startFrame,durationFrames:first.durationFrames+second.durationFrames,changesStrokeOrder:strokeIds.some((id,i)=>id!==inTime[i])};
  }
  function mergeClips(t,elements,assets,{clipId,otherClipId,label:partLabel}){
    if(!label(partLabel))fail('Enter a nonempty clip name of at most 120 characters.');
    const plan=planMerge(t,elements,assets,{clipId,otherClipId,label:partLabel});if(!plan.canMerge)fail(plan.reason);
    const merged={clipId:plan.clipId,elementId:plan.elementId,strokeIds:plan.strokeIds,label:plan.label,startFrame:plan.startFrame,durationFrames:plan.durationFrames};
    const clips=t.clips.flatMap(c=>c.clipId===plan.clipId?[merged]:plan.clipIds.includes(c.clipId)?[]:[c]);
    return validate({...t,clips},elements,assets);
  }
  // Reorder only a contiguous chronological segment of one instance. Every
  // selected clip keeps its own duration, label, ID and native stroke order;
  // the existing gaps remain in their ordinal positions between new clips.
  function planReorderParts(t,elements,assets,{clipIds}={}){
    if(t?.version!==2)fail('Enable stroke direction before reordering clips.');
    validate(t,elements,assets);
    if(!Array.isArray(clipIds)||clipIds.length<2||clipIds.length>MAX_PARTS||Array.from(clipIds).some(value=>!identifier(value))||new Set(clipIds).size!==clipIds.length)fail('Reorder requires at least two unique clip IDs.');
    const byId=new Map(t.clips.map((clip,index)=>[clip.clipId,{clip,index}])),selected=clipIds.map(id=>byId.get(id));
    if(selected.some(value=>!value))fail('Timeline clip not found.');
    const firstIndex=Math.min(...selected.map(value=>value.index)),lastIndex=Math.max(...selected.map(value=>value.index)),old=t.clips.slice(firstIndex,lastIndex+1),elementId=old[0].elementId;
    if(old.length!==clipIds.length||old.some(clip=>clip.elementId!==elementId))fail('Reorder requires one contiguous segment of the same Illustration instance; no omitted or intervening clips.');
    const oldClipIds=old.map(clip=>clip.clipId),startFrame=old[0].startFrame,endFrame=old.at(-1).startFrame+old.at(-1).durationFrames,
      gaps=old.slice(1).map((clip,index)=>clip.startFrame-old[index].startFrame-old[index].durationFrames),changesOrder=clipIds.some((id,index)=>id!==oldClipIds[index]);
    let nextStart=startFrame;
    const parts=selected.map(({clip},index)=>{
      const part={clipId:clip.clipId,label:clip.label,oldStartFrame:clip.startFrame,oldEndFrame:clip.startFrame+clip.durationFrames,newStartFrame:nextStart,newEndFrame:nextStart+clip.durationFrames,durationFrames:clip.durationFrames,gapAfterFrames:gaps[index]??0};
      nextStart=part.newEndFrame+part.gapAfterFrames;return part;
    });
    if(nextStart!==endFrame)fail('Reorder did not preserve the segment duration.');
    return {canReorder:changesOrder,reason:changesOrder?null:'The clips are already in this order.',elementId,clipIds:[...clipIds],oldClipIds,startFrame,endFrame,gaps,parts,changesOrder};
  }
  function reorderParts(t,elements,assets,{clipIds}){
    const plan=planReorderParts(t,elements,assets,{clipIds});if(!plan.canReorder)fail(plan.reason);
    const byId=new Map(t.clips.map(clip=>[clip.clipId,clip])),index=t.clips.findIndex(clip=>clip.clipId===plan.oldClipIds[0]);
    const reordered=plan.parts.map(part=>({...byId.get(part.clipId),startFrame:part.newStartFrame}));
    return validate({...t,clips:[...t.clips.slice(0,index),...reordered,...t.clips.slice(index+reordered.length)]},elements,assets);
  }
  function reconcile(t,elements,assets=[]){
    const ids=new Set(elements.map(e=>e.id)),kept=t.clips.filter(c=>ids.has(c.elementId)),known=new Set(kept.map(c=>c.elementId));
    const used=new Set(kept.map(c=>c.clipId));let serial=1;
    let clips=kept.slice(),durationFrames=t.durationFrames;
    for(const e of elements){
      if(known.has(e.id))continue;
      const startFrame=clips.length?clips.at(-1).startFrame+clips.at(-1).durationFrames+DEFAULT_GAP:0;
      const clip={elementId:e.id,startFrame,durationFrames:DEFAULT_CLIP};
      if(t.version===2){
        while(used.has('c'+serial))serial++;
        Object.assign(clip,{clipId:'c'+serial++,label:'Full drawing',strokeIds:inventory({elements,assets},e.id).strokeIds});used.add(clip.clipId);
      }
      clips.push(clip);
      durationFrames=Math.max(durationFrames,startFrame+DEFAULT_CLIP+DEFAULT_HOLD,Exit.requiredEnd(e,startFrame+DEFAULT_CLIP));
    }
    if(clips.length===t.clips.length&&clips.every((c,i)=>c===t.clips[i])&&durationFrames===t.durationFrames)return t;
    return validate({...t,durationFrames,clips},elements,assets);
  }
  function compile(scene){
    if(!Object.hasOwn(scene,'timeline'))fail('Create a timeline before playing the scene.');
    const t=validate(scene.timeline,scene.elements,scene.assets),byId=new Map(scene.elements.map(e=>[e.id,[]]));
    for(const c of t.clips)byId.get(c.elementId).push(c);
    const exits=scene.elements.filter(e=>Object.hasOwn(e,'exit')).map(e=>Exit.schedule(e,t));
    function evaluate(frameIndex){
      if(!Number.isSafeInteger(frameIndex)||frameIndex<0||frameIndex>=t.durationFrames)fail('Scene frame is outside the timeline.');
      let activeElementId=null,activeClipId=null;
      const items=scene.elements.map(e=>{
        const clips=byId.get(e.id);
        if(t.version===1){
          const c=clips[0],local=frameIndex-c.startFrame;
          const state=local<0?'pending':local<c.durationFrames?'active':'complete';
          if(state==='active')activeElementId=e.id;
          return {elementId:e.id,state,localFrame:state==='pending'?null:Math.min(local,c.durationFrames-1),clipDurationFrames:c.durationFrames};
        }
        const finished=clips.filter(c=>frameIndex>=c.startFrame+c.durationFrames);
        const active=clips.find(c=>frameIndex>=c.startFrame&&frameIndex<c.startFrame+c.durationFrames);
        const state=active?'active':finished.length===clips.length?'complete':finished.length?'partial':'pending';
        if(active){activeElementId=e.id;activeClipId=active.clipId;}
        return {elementId:e.id,state,completedClipIds:finished.map(c=>c.clipId),activeClipId:active?.clipId??null,
          localFrame:active?frameIndex-active.startFrame:null,clipDurationFrames:active?.durationFrames??null};
      });
      const exitItems=exits.length?{exitItems:exits.map(s=>({...s,phase:Exit.phase(s,frameIndex)}))}:{};
      return t.version===1?{frameIndex,fps:FPS,durationFrames:t.durationFrames,activeElementId,items,...exitItems}:
        {frameIndex,fps:FPS,durationFrames:t.durationFrames,activeElementId,activeClipId,items,...exitItems};
    }
    return Object.freeze({evaluate});
  }
  function evaluate(scene,frameIndex){return compile(scene).evaluate(frameIndex);}
  return Object.freeze({FPS,MIN_CLIP,DEFAULT_CLIP,DEFAULT_GAP,DEFAULT_HOLD,MAX_FRAMES,MAX_PARTS,validate,normalize,seed,upgrade,split,planZoneSplit,splitZones,planZoneFit,fitAndSplitZones,planMerge,mergeClips,planReorderParts,reorderParts,reconcile,inventory,compile,evaluate});
});
