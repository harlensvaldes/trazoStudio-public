/* Scene subtitles: canonical discrete timing and shared Canvas2D screen-space layout.
   Source text is local, literal plain text. No recognition or HTML renderer. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SceneSubtitles=api;})(globalThis,()=>{
  'use strict';
  const FPS=30,MAX_CUES=512,MAX_INPUT_BYTES=128*1024,MAX_CUE_CODEPOINTS=240,MAX_FRAMES=18000,FONT_FAMILY='Arial';
  const idPattern=/^[A-Za-z0-9_-]{1,80}$/;
  const controlPattern=/[\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029]/u;
  const markupPattern=/<\/?[A-Za-z][A-Za-z0-9:_-]*(?:\s+[^<>\n]*)?\/?>|<!--|<![A-Za-z]|<\?/u;
  const fail=message=>{throw Object.assign(new Error(message),{code:'INVALID_INPUT'});};
  const isPlain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  function keys(value,allowed){if(!isPlain(value)||Object.keys(value).some(k=>!allowed.includes(k)))fail('Unsupported subtitle properties.');}
  const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
  function textRules(value,prefix){
    if(typeof value!=='string'||!value.trim()||[...value].length>MAX_CUE_CODEPOINTS)fail(prefix+' requires 1–'+MAX_CUE_CODEPOINTS+' characters of plain text.');
    if(controlPattern.test(value)||[...value].some(c=>{const cp=c.codePointAt(0);return cp>=0xd800&&cp<=0xdfff;}))
      fail(prefix+' contains unsupported control characters or invalid Unicode.');
    if(markupPattern.test(value))fail(prefix+': plain text cues only. Remove HTML-like tags.');
    const lines=value.split('\n');
    if(lines.length>2||lines.some(s=>!s.trim()))fail(prefix+' must have at most two nonempty lines.');
  }
  function validate(track,durationFrames){
    if(!int(durationFrames,30,MAX_FRAMES))fail('Create a timeline before adding subtitles.');
    keys(track,['version','cues']);
    if(track.version!==1||!Array.isArray(track.cues)||!int(track.cues.length,1,MAX_CUES))fail('A subtitle track requires 1–'+MAX_CUES+' cues.');
    let lastEnd=0;const ids=new Set();
    for(let i=0;i<track.cues.length;i++){
      const c=track.cues[i],prefix='Subtitle cue '+(i+1);
      keys(c,['id','startFrame','endFrame','text']);
      if(typeof c.id!=='string'||!idPattern.test(c.id)||ids.has(c.id))fail(prefix+' has an invalid or duplicate ID.');
      ids.add(c.id);
      if(!int(c.startFrame,0,durationFrames-1)||!int(c.endFrame,c.startFrame+1,durationFrames))
        fail(prefix+' must occupy at least one frame inside the Scene timeline.');
      if(c.startFrame<lastEnd)fail(prefix+' overlaps the previous cue or is not in chronological order.');
      textRules(c.text,prefix);lastEnd=c.endFrame;
    }
    return track;
  }
  function normalizeInput(text){
    if(typeof text!=='string'||text.length>MAX_INPUT_BYTES||new TextEncoder().encode(text).length>MAX_INPUT_BYTES)
      fail('Subtitle file exceeds the '+MAX_INPUT_BYTES+' byte UTF-8 limit.');
    if([...text].some(c=>{const cp=c.codePointAt(0);return cp>=0xd800&&cp<=0xdfff;}))fail('Invalid Unicode in subtitle file.');
    const normalized=text.replace(/^\uFEFF/u,'').replace(/\r\n/g,'\n');
    if(controlPattern.test(normalized))fail('Subtitle file contains unsupported control characters. Use UTF-8 with LF or CRLF line breaks.');
    return normalized.replace(/^[ \n]+|[ \n]+$/g,'');
  }
  function timestamp(raw,idx){
    const match=/^(\d{2}):(\d{2}):(\d{2}),(\d{3})$/.exec(raw);
    if(!match||+match[2]>59||+match[3]>59)fail('SRT cue '+idx+' has an invalid timestamp; use HH:MM:SS,mmm.');
    const hour=+match[1],minute=+match[2],second=+match[3],millis=+match[4];
    return ((hour*60+minute)*60+second)*1000+millis;
  }
  function parse(format,text,options={}){
    keys(options,['durationFrames','startFrame','endFrame']);
    const {durationFrames,startFrame,endFrame}=options;
    if(!int(durationFrames,30,MAX_FRAMES))fail('Create a timeline before importing subtitles.');
    const input=normalizeInput(text);if(!input.trim())fail('Subtitle file is empty.');
    let cues;
    if(format==='srt'){
      if(Object.hasOwn(options,'startFrame')||Object.hasOwn(options,'endFrame'))fail('SRT already contains timing; omit the TXT frame range.');
      const blocks=input.split(/\n(?: *\n)+/);
      if(blocks.length>MAX_CUES)fail('Too many subtitle cues; maximum '+MAX_CUES+'.');
      const sourceNumbers=new Set();let lastEndMs=0;
      cues=blocks.map((block,i)=>{
        const lines=block.split('\n'),idx=i+1,sourceId=lines.shift()?.trim(),when=lines.shift()?.trim();
        if(!/^\d{1,9}$/.test(sourceId??'')||sourceNumbers.has(+sourceId)||+sourceId<1)fail('SRT cue '+idx+' requires a unique positive sequence number.');
        sourceNumbers.add(+sourceId);
        const timing=/^(\d{2}:\d{2}:\d{2},\d{3}) +--> +(\d{2}:\d{2}:\d{2},\d{3})$/.exec(when??'');
        if(!timing)fail('SRT cue '+idx+' requires a start and end timestamp separated by -->.');
        const startMs=timestamp(timing[1],idx),endMs=timestamp(timing[2],idx);
        if(endMs<=startMs)fail('SRT cue '+idx+' must end after it starts.');
        if(startMs<lastEndMs)fail('SRT cue '+idx+' overlaps the previous cue or is not in chronological order.');
        lastEndMs=endMs;
        return {id:'sub_'+idx,startFrame:Math.ceil(startMs*FPS/1000),endFrame:Math.ceil(endMs*FPS/1000),text:lines.map(v=>v.trim()).join('\n')};
      });
    }else if(format==='txt'){
      if(!int(startFrame,0,durationFrames-1)||!int(endFrame,startFrame+1,durationFrames))
        fail('TXT import requires an explicit start/end frame range within the Scene timeline.');
      const texts=input.split('\n').map(s=>s.trim()).filter(Boolean),count=texts.length;
      if(!count||count>MAX_CUES)fail('TXT requires 1–'+MAX_CUES+' nonempty lines.');
      const span=endFrame-startFrame;
      if(count>span)fail('TXT range must contain at least one frame per cue.');
      cues=texts.map((caption,i)=>({id:'sub_'+(i+1),startFrame:startFrame+Math.floor(i*span/count),endFrame:startFrame+Math.floor((i+1)*span/count),text:caption}));
    }else fail('Subtitle format must be SRT or TXT.');
    return validate({version:1,cues},durationFrames);
  }
  // Evaluate the immutable validated track; binary-search each direct or reverse seek.
  function evaluate(track,frameIndex){
    if(!track)return null;
    if(!int(frameIndex,0,MAX_FRAMES-1))fail('Invalid subtitle frame index.');
    let lo=0,hi=track.cues.length-1;
    while(lo<=hi){const mid=(lo+hi)>>1,c=track.cues[mid];if(frameIndex<c.startFrame)hi=mid-1;else if(frameIndex>=c.endFrame)lo=mid+1;else return c;}
    return null;
  }
  function safeRect(width,height){return height>width?{left:.10,top:.08,right:.90,bottom:.82}:{left:.07,top:.07,right:.93,bottom:.92};}
  function layout(ctx,cue){
    const width=ctx.canvas.width,height=ctx.canvas.height,safe=safeRect(width,height);
    const fontSize=Math.max(12,Math.floor(Math.min(width,height)*.042)),paddingX=Math.ceil(fontSize*.56),paddingY=Math.ceil(fontSize*.32),font='bold '+fontSize+'px '+FONT_FAMILY;
    const left=Math.ceil(safe.left*width),right=Math.floor(safe.right*width),top=Math.ceil(safe.top*height),bottom=Math.floor(safe.bottom*height);
    const safeWidth=right-left,maxTextWidth=safeWidth-paddingX*2,center=(left+right)/2;
    ctx.save();
    try{
      ctx.font=font;ctx.textAlign='center';ctx.textBaseline='alphabetic';
      function metrics(text){
        const m=ctx.measureText(text),advance=m.width;
        // Width is conservative around the centered baseline, including bearings.
        const extent=Math.max(advance/2,Math.abs(m.actualBoundingBoxLeft??0),Math.abs(m.actualBoundingBoxRight??0));
        const ascent=Math.max(fontSize*.82,m.actualBoundingBoxAscent??0),descent=Math.max(fontSize*.22,m.actualBoundingBoxDescent??0);
        return {width:extent*2,ascent,descent,advance};
      }
      const lines=[];
      for(const row of cue.text.split('\n')){
        // Only ordinary interword spaces are used as wrap opportunities; content
        // stays literal, and an unbreakable word is diagnosed rather than clipped.
        let line='';
        for(const word of row.trim().split(/ +/)){
          const candidate=line?line+' '+word:word;
          if(line&&metrics(candidate).width>maxTextWidth){lines.push(line);line=word;}else line=candidate;
        }
        lines.push(line);
      }
      const measured=lines.map(metrics),ascent=Math.ceil(Math.max(...measured.map(m=>m.ascent))),descent=Math.ceil(Math.max(...measured.map(m=>m.descent))),lineHeight=Math.ceil(Math.max(fontSize*1.25,ascent+descent));
      const textWidth=Math.ceil(Math.max(...measured.map(m=>m.width))),boxWidth=Math.ceil(textWidth+paddingX*2),boxHeight=paddingY*2+ascent+descent+Math.max(0,lines.length-1)*lineHeight;
      const rect={x:center-boxWidth/2,y:bottom-boxHeight,width:boxWidth,height:boxHeight};
      const bounds={left:rect.x/width,top:rect.y/height,right:(rect.x+rect.width)/width,bottom:(rect.y+rect.height)/height};
      const finite=measured.every(v=>Number.isFinite(v.width)&&Number.isFinite(v.ascent)&&Number.isFinite(v.descent)&&v.advance>0);
      if(!finite)fail('Subtitle '+cue.id+' cannot be measured with the current Canvas font.');
      const valid=lines.length<=2&&bounds.left>=safe.left-1e-10&&bounds.top>=safe.top-1e-10&&bounds.right<=safe.right+1e-10&&bounds.bottom<=safe.bottom+1e-10;
      return {safeRect:safe,bounds,lines,fontSize,font,valid,...(!valid?{reason:'Subtitle '+cue.id+' does not fit within two lines and the safe frame. Shorten or split the cue.'}:{}),rect,center,baseline:rect.y+paddingY+ascent,lineHeight};
    }finally{ctx.restore();}
  }
  function render(ctx,track,frameIndex){
    const cue=evaluate(track,frameIndex);if(!cue)return {cue:null,layout:null};
    const placed=layout(ctx,cue);if(!placed.valid)fail(placed.reason);
    ctx.save();
    try{
      ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.fillStyle='#111827';
      const r=placed.rect;ctx.fillRect(r.x,r.y,r.width,r.height);
      ctx.font=placed.font;ctx.textAlign='center';ctx.textBaseline='alphabetic';ctx.fillStyle='#ffffff';
      placed.lines.forEach((text,i)=>ctx.fillText(text,placed.center,placed.baseline+i*placed.lineHeight));
    }finally{ctx.restore();}
    return {cue,layout:placed};
  }
  function preflight(ctx,track){
    const checks=track?track.cues.map(c=>{
      try{const p=layout(ctx,c);return {cueId:c.id,startFrame:c.startFrame,endFrame:c.endFrame,safeRect:p.safeRect,bounds:p.bounds,lineCount:p.lines.length,fontSize:p.fontSize,valid:p.valid,...(p.reason?{reason:p.reason}:{})};}
      catch(e){if(e.code!=='INVALID_INPUT')throw e;return {cueId:c.id,startFrame:c.startFrame,endFrame:c.endFrame,safeRect:safeRect(ctx.canvas.width,ctx.canvas.height),bounds:null,valid:false,reason:e.message};}
    }):[];
    return {checks,ready:checks.every(c=>c.valid)};
  }
  function formatTimestamp(frame){
    const ms=Math.floor(frame*1000/FPS),h=Math.floor(ms/3600000),min=Math.floor(ms%3600000/60000),sec=Math.floor(ms%60000/1000);
    return [h,min,sec].map(v=>String(v).padStart(2,'0')).join(':')+','+String(ms%1000).padStart(3,'0');
  }
  function toSrt(track){
    validate(track,MAX_FRAMES);
    const result=track.cues.map((cue,i)=>(i+1)+'\n'+formatTimestamp(cue.startFrame)+' --> '+formatTimestamp(cue.endFrame)+'\n'+cue.text).join('\n\n')+'\n';
    if(new TextEncoder().encode(result).length>MAX_INPUT_BYTES)fail('Exported SRT exceeds the '+MAX_INPUT_BYTES+' byte import limit. Shorten the track before exporting.');
    return result;
  }
  return Object.freeze({FPS,MAX_CUES,MAX_INPUT_BYTES,MAX_CUE_CODEPOINTS,FONT_FAMILY,validate,parse,evaluate,safeRect,layout,render,preflight,toSrt});
});
