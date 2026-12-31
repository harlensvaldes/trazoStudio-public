/* Resource-aware Scene undo retention, independent of presentation.
   Estimates logical payload storage + decoded preview RGBA, not JS heap. */
(function(root,factory){
  const node=typeof module==='object'&&module.exports,api=factory(node?require('./scene-document.js'):root.SceneDocument);
  if(node)module.exports=api;else root.SceneHistoryBudget=api;
})(globalThis,Scene=>{
  'use strict';
  const DEFAULT_LIMIT_BYTES=96*1024*1024;
  // Scene operations produce new immutable snapshots. Cache only small resource
  // descriptors, not payload copies; old snapshot keys can be garbage collected.
  const sceneRows=new WeakMap();
  function descriptors(scene){
    let rows=sceneRows.get(scene);
    if(rows)return rows;
    const assets=new Map(scene.assets.map(a=>[a.digest,{id:a.id,width:a.width,height:a.height}]));
    rows=Scene.sizeBudget(scene).contributors.map(c=>Object.freeze({key:c.kind+':'+c.digest,bytes:c.bytes,...(c.kind==='illustration'?{asset:assets.get(c.digest)}:{})}));
    sceneRows.set(scene,rows=Object.freeze(rows));return rows;
  }
  const validSize=(w,h)=>Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>0&&h>0&&Number.isSafeInteger(w*h*4);
  function previewBytes(entry,asset,limit){
    if(!entry)return 0;
    const image=entry.image;
    if(validSize(image?.naturalWidth,image?.naturalHeight))return image.naturalWidth*image.naturalHeight*4;
    if(validSize(image?.width,image?.height))return image.width*image.height*4;
    if(validSize(asset.width,asset.height))return asset.width*asset.height*4;
    return limit; // Unknown decoded dimensions: conservative bounded estimate.
  }
  const add=(resources,key,bytes)=>resources.set(key,Math.max(bytes,resources.get(key)||0));
  const sum=resources=>Array.from(resources.values()).reduce((a,b)=>a+b,0);
  function prune({current,past,future,cache,limitBytes=DEFAULT_LIMIT_BYTES}){
    if(!current||!Array.isArray(past)||!Array.isArray(future)||!Number.isSafeInteger(limitBytes)||limitBytes<=0)throw new Error('Invalid Scene history budget request.');
    const retained=new WeakMap();
    function resources(scene){
      let values=retained.get(scene);if(values)return values;
      values=new Map();
      for(const row of descriptors(scene)){
        add(values,row.key,row.bytes);
        if(row.asset){
          const bytes=previewBytes(cache?.get?.(row.asset.id),row.asset,limitBytes);
          if(bytes)add(values,'preview:'+row.asset.id,bytes);
        }
      }
      retained.set(scene,values);return values;
    }
    const currentResources=resources(current),currentBytes=sum(currentResources),effectiveLimitBytes=Math.max(limitBytes,currentBytes);
    // Working arrays hold the original history entry objects; never clone or
    // mutate a document, its source assets, or the provided cache.
    const before=past.slice(),after=future.slice();
    const hasExtra=stack=>stack.some(entry=>Array.from(resources(entry.scene)).some(([key,bytes])=>bytes>(currentResources.get(key)||0)));
    function estimate(){
      const all=new Map(currentResources);
      for(const entry of [...before,...after])for(const [key,bytes] of resources(entry.scene))add(all,key,bytes);
      return sum(all);
    }
    let estimatedBytes=estimate();
    while(estimatedBytes>effectiveLimitBytes&&(before.length||after.length)){
      const oldExtra=hasExtra(before),newExtra=hasExtra(after);
      // A stack containing only current resources adds no resource retention,
      // so don't erase unrelated metadata-only undo merely to drop extra redo.
      // Otherwise drop farthest entry (first index of longer stack); equal
      // distance favors preserving immediate undo over redo.
      if(oldExtra&&(!newExtra||before.length>after.length))before.shift();
      else if(newExtra)after.shift();
      else break;
      estimatedBytes=estimate();
    }
    const removedPast=past.length-before.length,removedFuture=future.length-after.length;
    return {past:before,future:after,removedPast,removedFuture,trimmed:removedPast+removedFuture>0,estimatedBytes,currentBytes,limitBytes,effectiveLimitBytes};
  }
  return Object.freeze({DEFAULT_LIMIT_BYTES,prune});
});
