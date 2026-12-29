/* Canvas backend for the shared Studio compaction facade; no DOM or browser. */
'use strict';
const {createCanvas,Path2D,Image,ImageData}=require('@napi-rs/canvas');
const {webcrypto}=require('node:crypto');
function install({port}={}){
  globalThis.crypto??=webcrypto;
  globalThis.TrazoCanvas2D={create:createCanvas,backend:'@napi-rs/canvas'};
  globalThis.Path2D=Path2D;
  globalThis.Image=Image;
  globalThis.ImageData=ImageData;
  const boundPort=Number.isInteger(port)&&port>=1&&port<=65535?port:8765;
  const base=process.env.TRAZOSTUDIO_SELF_URL||`http://127.0.0.1:${boundPort}`;
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)||Number(base.slice(base.lastIndexOf(':')+1))<1||
      Number(base.slice(base.lastIndexOf(':')+1))>65535)
    throw Object.assign(Error('TRAZOSTUDIO_SELF_URL debe indicar 127.0.0.1 con un puerto válido.'),{code:'INVALID_SELF_URL'});
  // Each facade owns its transport; reused workers do not overwrite global fetch.
  return async (url,options)=>{
    if(!['/api/compaction/simulate','/api/compaction/verify-subset'].includes(url))
      throw Object.assign(Error('Ruta interna de compactación no admitida.'),{code:'INVALID_FITTER_ROUTE'});
    try{return await globalThis.fetch(base+url,{...options,redirect:'error'});}
    catch(error){
      if(options?.signal?.aborted||error.name==='AbortError')throw error;
      throw Object.assign(Error(`No se pudo contactar al compactador en ${base}. Comprueba TRAZOSTUDIO_SELF_URL.`,{cause:error}),{code:'FITTER_UNREACHABLE'});
    }
  };
}
module.exports={install,backend:'@napi-rs/canvas'};
