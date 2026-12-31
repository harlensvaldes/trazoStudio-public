"""Test-only File System Access success transport for historical browser smokes.

The native picker/handle is simulated. The actual serialized Blob becomes a real
browser download at successful close so existing tests can inspect its bytes.
The dedicated safe-project-save smoke covers blocked download fallback and
failure/cancel/permission/stale revisions separately.
"""
SAVE_DOWNLOAD_DOUBLE=r"""
window.showSaveFilePicker=async function(options){
  let bytes=null;
  return {name:options.suggestedName,createWritable:async()=>({
    write:async blob=>{bytes=blob;},
    close:async()=>{
      if(!bytes)throw Error('Missing writable test snapshot');
      const u=URL.createObjectURL(bytes),a=document.createElement('a');
      a.href=u;a.download=options.suggestedName;a.hidden=true;document.body.append(a);
      a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000);
    },
    abort:async()=>{bytes=null;}
  })};
};
"""
