'use strict';
const fs=require('node:fs'),path=require('node:path');
const D=require('../studio/static/scene-document'),S=require('../studio/static/scene-camera-shots'),C=require('../studio/static/scene-camera');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]||path.join(root,'.work/camera-viewer'));
const generated=path.join(root,'.work/public-cactus-generated.trazo');
const inputs=[generated,generated];
fs.mkdirSync(out,{recursive:true});
const W=(name,s)=>fs.writeFileSync(path.join(out,name+'.scene'),D.serialize(s));
let src=D.create({title:'Camera - two drawings',width:960,height:540});
for(const [i,x,scale] of [[0,240,.28],[1,720,.20]]){
 const asset=D.resource(fs.readFileSync(inputs[i],'utf8'));src=D.apply(src,{op:'add',asset,id:'a'+i});
 src=D.apply(src,{op:'update',id:'a'+i,changes:{x,y:270,scale,name:i?'Second illustration':'First illustration'}});
}
src=D.apply(src,{op:'setTimeline',timeline:{version:1,fps:30,durationFrames:300,clips:[{elementId:'a0',startFrame:0,durationFrames:90},{elementId:'a1',startFrame:105,durationFrames:90}]}});src=D.apply(src,{op:'setCamera',camera:S.build(src,src,null,true)});W('two-drawings',src);
let s=D.apply(src,{op:'enableStrokeTimeline'});s=D.apply(s,{op:'setCamera',camera:S.build(src,s,null,true)});
const q=s.timeline.clips.find(c=>c.elementId==='a1'),before=s;
s=D.apply(s,{op:'splitTimelineClip',clipId:q.clipId,newClipId:'second_tail',strokeIds:q.strokeIds.slice(0,Math.floor(q.strokeIds.length/2)),label:'First strokes',firstDurationFrames:45});
s=D.apply(s,{op:'setCamera',camera:S.build(before,s,null,true)});
s=D.apply(s,{op:'setCamera',camera:S.build(s,s,{clip:s.timeline.clips.find(c=>c.clipId==='second_tail'),mode:'custom',pose:C.clamp(.72,.5,3.2)},true)});W('split',s);
let m=D.apply(src,{op:'setCamera',camera:S.manual(src.camera)});W('manual',m);
m=D.apply(src,{op:'setCamera',camera:null});m=D.apply(m,{op:'setTimeline',timeline:{...m.timeline,durationFrames:225}});m=D.apply(m,{op:'setCamera',camera:S.build(m,m)});W('short-tail',m);
let p=D.create({title:'Camera portrait',width:540,height:960});
for(const [i,x,y,scale] of [[0,270,230,.22],[1,270,700,.20]]){p=D.apply(p,{op:'add',asset:src.assets.find(a=>a.id===src.elements[i].assetId),id:'a'+i});p=D.apply(p,{op:'update',id:'a'+i,changes:{name:src.elements[i].name,x,y,scale}});}
p=D.apply(p,{op:'setTimeline',timeline:{...src.timeline}});p=D.apply(p,{op:'setCamera',camera:S.build(p,p,null,true)});W('portrait',p);
let captions=D.apply(src,{op:'setExit',id:'a0',exit:{mode:'fade',holdFrames:10,durationFrames:20}});
captions=D.apply(captions,{op:'setSubtitles',subtitles:{version:1,cues:[{id:'caption',startFrame:0,endFrame:90,text:'Caption track test'}]}});
captions=D.apply(captions,{op:'setCamera',camera:S.build(src,captions,null,true)});W('captions-exit',captions);
console.log('Native camera viewer fixtures: '+out);
