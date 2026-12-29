/* Private message-scoped resources. No filesystem, session registry or cache. */
'use strict';
const {createHash}=require('node:crypto');
const VERSION='resources-v1',REF='$trazo_ref',OBJECT='$trazo_object';
const MIN_STRING=4096,MAX_BYTES=256*1024*1024;
class ResourceError extends Error {constructor(message){super(message);this.code='RESOURCE_PROTOCOL_INVALID';}}
const digest=value=>createHash('sha256').update(Buffer.from(value,'utf16le')).digest('hex');
function jsonSize(value){
  const strings=new Map();
  function size(v){
    if(typeof v==='string'){if(!strings.has(v))strings.set(v,Buffer.byteLength(JSON.stringify(v)));return strings.get(v);}
    if(Array.isArray(v))return 2+Math.max(0,v.length-1)+Array.from(v,x=>size(x)).reduce((n,x)=>n+x,0);
    if(v&&typeof v==='object'){const entries=Object.entries(v).filter(([,x])=>x!==undefined);return 2+Math.max(0,entries.length-1)+entries.reduce((n,[k,x])=>n+size(k)+1+size(x),0);}
    return v===undefined?4:Buffer.byteLength(JSON.stringify(v));
  }
  return size(value);
}
function pack(value,maxBytes=MAX_BYTES){
  const started=performance.now(),logical=jsonSize(value);
  if(logical>maxBytes)throw new ResourceError('Expanded resource message exceeds the configured limit');
  const resources=Object.create(null),identities=new Map();let references=0;
  function encode(v){
    if(typeof v==='string'&&v.length>=MIN_STRING){
      let key=identities.get(v);
      if(key===undefined){key=digest(v);if(Object.hasOwn(resources,key)&&resources[key]!==v)throw new ResourceError('Resource digest collision');resources[key]=v;identities.set(v,key);}
      references++;return {[REF]:key};
    }
    if(Array.isArray(v))return Array.from(v,x=>x===undefined?null:encode(x));
    if(v&&typeof v==='object'){
      const entries=Object.entries(v).filter(([,x])=>x!==undefined).map(([k,x])=>[k,encode(x)]);
      if(entries.length===1&&(Object.hasOwn(v,REF)||Object.hasOwn(v,OBJECT)))return {[OBJECT]:entries};
      return Object.fromEntries(entries);
    }
    return v;
  }
  const payload=encode(value);let raw=JSON.stringify({__trazo_transport__:VERSION,resources,payload});
  const fallback=Buffer.byteLength(raw)>maxBytes;
  if(fallback){raw=JSON.stringify(value);if(Buffer.byteLength(raw)>maxBytes)throw new ResourceError('Encoded resource message exceeds the configured limit');}
  return {raw,stats:{expanded_bytes:logical,wire_bytes:Buffer.byteLength(raw),resources:fallback?0:Object.keys(resources).length,references:fallback?0:references,legacy_fallback:fallback,pack_ms:performance.now()-started}};
}
function unpack(raw,maxBytes=MAX_BYTES){
  if(Buffer.byteLength(raw)>maxBytes)throw new ResourceError('Encoded resource message exceeds the configured limit');
  const value=JSON.parse(raw);
  if(!value||typeof value!=='object'||!Object.hasOwn(value,'__trazo_transport__')){
    if(jsonSize(value)>maxBytes)throw new ResourceError('Expanded legacy message exceeds the configured limit');return value;
  }
  if(value.__trazo_transport__!==VERSION||Object.keys(value).sort().join(',')!=='__trazo_transport__,payload,resources')throw new ResourceError('Unsupported or malformed resource envelope');
  const resources=value.resources;
  if(!resources||typeof resources!=='object'||Array.isArray(resources))throw new ResourceError('Malformed resource table');
  for(const [key,text] of Object.entries(resources))if(typeof text!=='string'||digest(text)!==key)throw new ResourceError('Resource digest mismatch');
  function decode(v){
    if(Array.isArray(v))return v.map(decode);
    if(v&&typeof v==='object'){
      const keys=Object.keys(v);
      if(keys.length===1&&keys[0]===REF){if(typeof v[REF]!=='string'||!Object.hasOwn(resources,v[REF]))throw new ResourceError('Missing resource reference');return resources[v[REF]];}
      if(keys.length===1&&keys[0]===OBJECT){
        if(!Array.isArray(v[OBJECT])||v[OBJECT].some(e=>!Array.isArray(e)||e.length!==2||typeof e[0]!=='string'))throw new ResourceError('Malformed escaped resource object');
        return Object.fromEntries(v[OBJECT].map(([k,x])=>[k,decode(x)]));
      }
      return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,decode(x)]));
    }
    return v;
  }
  const result=decode(value.payload);
  if(jsonSize(result)>maxBytes)throw new ResourceError('Expanded resource message exceeds the configured limit');
  return result;
}
module.exports={pack,unpack,jsonSize,ResourceError};
