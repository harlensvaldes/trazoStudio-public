/* UUID v4 for document operation receipts, including LAN HTTP origins. */
(function(root,factory){
  const api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;else root.TrazoRequestId=api;
})(globalThis,root=>{
  'use strict';
  function create(){
    const crypto=root.crypto;
    if(typeof crypto?.randomUUID==='function')return crypto.randomUUID();
    if(typeof crypto?.getRandomValues!=='function')throw new Error('Este navegador no ofrece generación aleatoria segura para identificar operaciones.');
    const bytes=crypto.getRandomValues(new Uint8Array(16));
    bytes[6]=(bytes[6]&0x0f)|0x40;
    bytes[8]=(bytes[8]&0x3f)|0x80;
    const hex=Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  return {create};
});
