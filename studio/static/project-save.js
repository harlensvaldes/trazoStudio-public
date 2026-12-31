/* Confirm editable project writes only after the selected filesystem stream closes.
   Download fallback is intentionally unconfirmed; never clears the dirty revision. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;else root.ProjectSave=api;
})(globalThis,root=>{
  'use strict';
  const labels={'.trazo':'TrazoStudio Illustration','.scene':'TrazoStudio Scene','.story':'TrazoStudio Story'};
  async function save({name,extension,prepare,download,isCurrent=()=>true},host=root){
    if(!Object.hasOwn(labels,extension)||typeof name!=='string'||!name.toLowerCase().endsWith(extension)||typeof prepare!=='function'||typeof download!=='function'||typeof isCurrent!=='function')throw new Error('Invalid project save request.');
    // Call the picker directly, before serialization or any other await, so the
    // browser's transient activation from the actual Save gesture is preserved.
    let handle=null;
    if(host.isSecureContext===true&&typeof host.showSaveFilePicker==='function'){
      try{
        handle=await host.showSaveFilePicker({suggestedName:name,types:[{description:labels[extension],accept:{'application/json':[extension]}}],excludeAcceptAllOption:true});
      }catch(error){if(error?.name==='AbortError')return {status:'cancelled'};throw error;}
      if(!handle||typeof handle.createWritable!=='function')throw new Error('The project file could not be opened for writing.');
    }
    const assertCurrent=()=>{if(!isCurrent())throw new Error('Project changed during save. Save the current project again.');};
    assertCurrent();
    const blob=await prepare();
    assertCurrent();
    if(!blob||typeof blob.size!=='number'||blob.size<=0)throw new Error('The project snapshot is empty.');
    if(!handle){download(blob,name);return {status:'download-requested'};}
    let stream;
    try{
      stream=await handle.createWritable();
      assertCurrent();
      await stream.write(blob);
      assertCurrent();
      await stream.close();
    }catch(error){
      if(stream&&typeof stream.abort==='function'){try{await stream.abort();}catch{}}
      throw error;
    }
    return {status:'confirmed',name:handle.name||name};
  }
  return Object.freeze({save});
});
