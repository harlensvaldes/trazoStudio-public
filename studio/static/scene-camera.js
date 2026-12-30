/* Scene camera: pure normalized paper viewport and deterministic frame easing. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SceneCamera=api;})(globalThis,()=>{
'use strict';
const MIN_ZOOM=1,MAX_ZOOM=8,MAX_KEYFRAMES=256,identity=Object.freeze({centerX:.5,centerY:.5,zoom:1});
const fail=message=>{throw Object.assign(Error(message),{code:'INVALID_INPUT'});};
const finite=v=>typeof v==='number'&&Number.isFinite(v),plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,keys)=>plain(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
function clamp(centerX,centerY,zoom){
  if(![centerX,centerY,zoom].every(finite))fail('Camera center and zoom must be finite numbers.');
  const z=Math.max(MIN_ZOOM,Math.min(MAX_ZOOM,zoom)),half=.5/z,bound=x=>Math.max(half,Math.min(1-half,x));
  return {centerX:bound(centerX),centerY:bound(centerY),zoom:z};
}
function validate(camera,durationFrames){
  if(!Number.isSafeInteger(durationFrames)||durationFrames<1)fail('Camera requires an enabled Scene timeline.');
  if(!exact(camera,['keyframes'])||!Array.isArray(camera.keyframes)||camera.keyframes.length<1||camera.keyframes.length>MAX_KEYFRAMES)fail('Camera must have between 1 and 256 keyframes.');
  const ids=new Set();let previous=-1;
  for(const key of camera.keyframes){
    if(!exact(key,['id','frameIndex','centerX','centerY','zoom','easing'])||typeof key.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(key.id)||ids.has(key.id)||!Number.isSafeInteger(key.frameIndex)||key.frameIndex<0||key.frameIndex>=durationFrames||key.frameIndex<=previous||!['smooth','linear','cut'].includes(key.easing))fail('Camera keyframes require unique IDs, ordered in-range frames and a supported easing.');
    const {centerX,centerY,zoom}=key;
    if(![centerX,centerY,zoom].every(finite)||zoom<MIN_ZOOM||zoom>MAX_ZOOM)fail('Camera zoom must be between 1 and 8.');
    const bounded=clamp(centerX,centerY,zoom);
    if(bounded.centerX!==centerX||bounded.centerY!==centerY)fail('Camera viewport must stay inside the paper.');
    previous=key.frameIndex;ids.add(key.id);
  }
  return camera;
}
function pose(key){const {centerX,centerY,zoom}=key;return {centerX,centerY,zoom};}
function evaluate(camera,frameIndex){
  if(!Number.isSafeInteger(frameIndex)||frameIndex<0)fail('Camera frame must be a nonnegative integer.');
  if(camera==null)return {...identity};
  const keys=camera.keyframes,first=keys[0],last=keys.at(-1);
  if(frameIndex<=first.frameIndex)return pose(first);
  if(frameIndex>=last.frameIndex)return pose(last);
  const next=keys.findIndex(k=>k.frameIndex>=frameIndex),to=keys[next],from=keys[next-1];
  if(frameIndex===to.frameIndex)return pose(to);
  if(to.easing==='cut')return pose(from);
  const t=(frameIndex-from.frameIndex)/(to.frameIndex-from.frameIndex),u=to.easing==='smooth'?t*t*(3-2*t):t,lerp=(a,b)=>a+(b-a)*u;
  return clamp(lerp(from.centerX,to.centerX),lerp(from.centerY,to.centerY),lerp(from.zoom,to.zoom));
}
function rect(pose,width,height){
  if(!finite(width)||!finite(height)||width<=0||height<=0)fail('Camera paper dimensions must be positive.');
  const p=clamp(pose.centerX,pose.centerY,pose.zoom),w=width/p.zoom,h=height/p.zoom;
  return {x:p.centerX*width-w/2,y:p.centerY*height-h/2,width:w,height:h};
}
return Object.freeze({MIN_ZOOM,MAX_ZOOM,MAX_KEYFRAMES,identity,clamp,validate,evaluate,rect});
});