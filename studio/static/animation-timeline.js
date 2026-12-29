/* Playback clock and phases, independent of the DOM or any artwork renderer. */
(function(root){
  'use strict';
  // The pure clock retains legacy fallbacks; projects pass their effective preferences explicitly.
  const legacy=(root.StudioAudiovisualDefaults??require('./audiovisual-defaults.js')).legacy;
  const clamp=value=>Math.max(0,Math.min(1,value));
  function durations(config={}){
    const drawingDuration=config.drawingDuration??20000,rate=config.rate??1,colorDuration=config.colorDuration??legacy.colorDuration,initialHold=config.initialHold??0,finalHold=config.finalHold??legacy.finalHold,hasColor=Boolean(config.hasColor);
    const introEnabled=config.introEnabled??legacy.introEnabled,introRequested=config.introDuration??legacy.introDuration;
    for(const [key,value] of Object.entries({drawingDuration,rate,colorDuration,initialHold,finalHold,introRequested}))if(!Number.isFinite(value)||value<(key==='drawingDuration'||key==='rate'?Number.EPSILON:0))throw new RangeError(`Invalid ${key}`);
    if(typeof introEnabled!=='boolean'||(introEnabled&&(introRequested<100||introRequested>3000)))throw new RangeError('Invalid intro');
    const drawing=drawingDuration/rate,color=hasColor?colorDuration:0,intro=introEnabled?introRequested:0,total=intro+initialHold+drawing+color+finalHold;
    if(!Number.isFinite(drawing)||!Number.isFinite(total))throw new RangeError('Invalid total duration');
    return {drawingDuration:drawing,colorDuration:color,introDuration:intro,introEnabled,initialHold,finalHold,totalDuration:total,rate,hasColor};
  }
  function evaluate(config,time){
    if(!Number.isFinite(time))throw new RangeError('Invalid time');
    const d=durations(config),elapsed=Math.max(0,Math.min(d.totalDuration,time)),drawStart=d.introDuration+d.initialHold,drawTime=elapsed-drawStart,drawEnd=drawStart+d.drawingDuration,colorEnd=drawEnd+d.colorDuration;
    const intro=elapsed<d.introDuration;
    return {...d,elapsed,progress:clamp(elapsed/d.totalDuration),drawingProgress:intro?1:clamp(drawTime/d.drawingDuration),colorProgress:intro?Number(d.hasColor):d.hasColor?(d.colorDuration?clamp((elapsed-drawEnd)/d.colorDuration):Number(elapsed>=drawEnd)):0,
      phase:elapsed>=d.totalDuration?'finished':intro?'intro':elapsed<drawStart?'initialHold':elapsed<drawEnd?'drawing':elapsed<colorEnd?'color':'finalHold'};
  }
  function schedule(config,fps){
    // GIF review uses Studio's official 10 FPS encoder; MP4 settings remain 24/25/30/60.
    if(![10,24,25,30,60].includes(fps))throw new RangeError('Invalid FPS');
    const total=durations(config).totalDuration,count=Math.max(1,Math.round(total*fps/1000));if(!Number.isSafeInteger(count))throw new RangeError('Frame count too large');
    return {fps,count,requestedDuration:total,encodedDuration:count*1000/fps,quantizationError:count*1000/fps-total,
      frame(index){if(!Number.isInteger(index)||index<0||index>=count)throw new RangeError('Invalid frame');return {index,pts:index*1000/fps,time:index===count-1?total:Math.min(total,index*1000/fps)};}};
  }
  function previewDimensions(width,height,limit){
    const scale=Math.min(1,limit/Math.max(width,height));
    return {width:Math.max(2,Math.floor(width*scale/2)*2),
      height:Math.max(2,Math.floor(height*scale/2)*2)};
  }
  function gifFrame(index,count,hasColor){
    if(!Number.isInteger(index)||!Number.isInteger(count)||index<0||index>=count||count<20||count>200)
      throw new RangeError('Invalid GIF frame');
    const fadeFrames=hasColor?8:0,holdFrames=5,drawingFrames=count-fadeFrames-holdFrames;
    if(index<drawingFrames)return {drawing:(index+5)/(drawingFrames+4),color:0,phase:'drawing'};
    if(index<drawingFrames+fadeFrames)return {drawing:1,color:(index-drawingFrames+1)/fadeFrames,phase:'color'};
    return {drawing:1,color:hasColor?1:0,phase:'finalHold'};
  }
  function create({onUpdate=()=>{},now=()=>performance.now(),requestFrame=callback=>requestAnimationFrame(callback),cancelFrame=id=>cancelAnimationFrame(id)}={}){
    let drawingDuration=20000,colorDuration=legacy.colorDuration,finalHold=legacy.finalHold,rate=1,hasColor=false,introEnabled=legacy.introEnabled,introDuration=legacy.introDuration;
    let elapsed=0,started=0,frame=null,running=false;
    const drawingTime=()=>drawingDuration/rate;
    const colorTime=()=>hasColor?colorDuration:0;
    const totalTime=()=>durations({drawingDuration,colorDuration,finalHold,rate,hasColor,introEnabled,introDuration}).totalDuration;
    function state(){
      const {hasColor:_hasColor,initialHold:_initialHold,...value}=evaluate({drawingDuration,colorDuration,finalHold,rate,hasColor,introEnabled,introDuration},elapsed);
      return {...value,running};
    }
    const emit=()=>onUpdate(state());
    function sample(){if(running)elapsed=Math.min(totalTime(),Math.max(0,now()-started));}
    function halt(){if(frame!==null)cancelFrame(frame);frame=null;running=false;}
    function tick(time){
      frame=null;if(!running)return;
      elapsed=Math.min(totalTime(),Math.max(0,time-started));
      if(elapsed>=totalTime())running=false;
      emit();if(running)frame=requestFrame(tick);
    }
    function play(){
      if(running)return;
      if(elapsed>=totalTime())elapsed=0;
      started=now()-elapsed;running=true;emit();frame=requestFrame(tick);
    }
    function pause(){sample();halt();emit();}
    function seek(milliseconds){
      if(!Number.isFinite(milliseconds))return;
      elapsed=Math.max(0,Math.min(totalTime(),milliseconds));
      if(elapsed>=totalTime())halt();else if(running)started=now()-elapsed;
      emit();
    }
    function restart(autoplay=true){halt();elapsed=0;emit();if(autoplay)play();}
    function configure(changes){
      durations({drawingDuration:changes.drawingDuration??drawingDuration,colorDuration:changes.colorDuration??colorDuration,finalHold:changes.finalHold??finalHold,rate:changes.rate??rate,hasColor:changes.hasColor??hasColor,introEnabled:changes.introEnabled??introEnabled,introDuration:changes.introDuration??introDuration});
      sample();const previous=state(),resume=running;halt();
      drawingDuration=changes.drawingDuration??drawingDuration;
      colorDuration=changes.colorDuration??colorDuration;
      finalHold=changes.finalHold??finalHold;rate=changes.rate??rate;hasColor=changes.hasColor??hasColor;introEnabled=changes.introEnabled??introEnabled;introDuration=changes.introDuration??introDuration;
      const intro=introEnabled?introDuration:0,drawStart=intro;
      elapsed=previous.phase==='intro'?Math.min(intro,previous.introDuration?previous.elapsed/previous.introDuration*intro:0):
        previous.phase==='drawing'?drawStart+previous.drawingProgress*drawingTime():
        previous.phase==='finalHold'?drawStart+drawingTime()+colorTime()+(previous.finalHold?Math.min(1,(previous.elapsed-previous.introDuration-previous.drawingDuration-previous.colorDuration)/previous.finalHold):0)*finalHold:
        drawStart+drawingTime()+previous.colorProgress*colorTime();
      if(previous.elapsed===0&&!previous.running)elapsed=0;
      if(previous.phase==='finished')elapsed=totalTime();
      emit();if(resume&&elapsed<totalTime())play();
    }
    return {state,configure,play,pause,seek,restart,dispose:halt};
  }
  // Reserve only whole, observable travel windows. Drawing order never follows
  // the ranking: it is used exclusively to assign the finite time budget.
  function handSchedule(paths,sequence,{width,height,durationMs,fps}){
    if(![width,height,durationMs,fps].every(x=>Number.isFinite(x)&&x>0))
      throw new RangeError('Invalid motion timing');
    const diagonal=Math.hypot(width,height),period=1000/fps;
    const {weights,starts,total,allMicro}=sequence;
    const targets=allMicro?[]:paths.map((_,i)=>i).filter(i=>weights[i]>0);
    const density=targets.length*period/durationMs;
    const speed=total/diagonal*period/durationMs;
    const gaps=[],incoming=[],events=[],strokes=[];
    for(let j=1;j<targets.length;j++){
      const from=targets[j-1],to=targets[j],p=paths[from],q=paths[to];
      const a=p.pointAtLength(p.length),b=q.pointAtLength(0);
      const distance=Math.hypot(a.x-b.x,a.y-b.y),ratio=distance/diagonal;
      const short=Math.min(p.length,q.length)/diagonal<.004;
      const threshold=Math.min(.045,.009+.35*speed+.006*Math.min(2,density));
      const kind=ratio>=.12?'long':ratio<(short?Math.max(.025,threshold*1.6):threshold)?'micro':'medium';
      const importance=ratio*(short&&kind!=='long'?.76:1);
      const gap={from,to,a,b,distance,ratio,kind,importance,duration:0};
      gaps.push(gap);incoming[to]=gap;
    }
    // Sparse scenes can afford expressive transfers. Dense scenes preserve
    // contact time and spend fewer frames on secondary movements.
    const cap=.08+.07/(1+density*3);
    let remaining=Math.floor(durationMs*cap/period);
    for(const g of gaps.filter(g=>g.kind!=='micro').sort((a,b)=>b.importance-a.importance||a.to-b.to)){
      const long=g.kind==='long',minimum=long?5:3;
      if(remaining<minimum)break;
      const wanted=Math.round((.065+.36*Math.sqrt(g.ratio))/(1+Math.min(.4,speed))*fps);
      const count=Math.min(remaining,Math.max(minimum,wanted));
      g.duration=count*period;
      remaining-=count;
    }
    const transitionMs=gaps.reduce((sum,g)=>sum+g.duration,0),drawMs=durationMs-transitionMs;
    let t=0;
    for(const index of targets){
      const gap=incoming[index];
      if(gap){
        gap.start=t;
        if(gap.duration){
          events.push({start:t,duration:gap.duration,gap,index,progress:starts[index]/total});
          t+=gap.duration;
        }
      }
      const duration=index===targets.at(-1)?durationMs-t:drawMs*weights[index]/total;
      const event={start:t,duration,index,progress:starts[index]/total,weight:weights[index]/total};
      events.push(event);strokes[index]=event;t+=duration;
    }
    // Weightless micro marks reveal at the preceding stroke's end, before travel.
    let boundary=0;
    paths.forEach((_,i)=>{
      if(strokes[i])boundary=strokes[i].start+strokes[i].duration;
      else strokes[i]={start:allMicro?durationMs*starts[i]/total:boundary,duration:0};
    });
    const budget={durationMs,drawMs,transitionMs,fps,cap,gaps:gaps.length,
      assigned:gaps.filter(g=>g.duration>0).length};
    return {events,strokes,gaps,incoming,budget,diagonal};
  }
  root.AnimationTimeline={handSchedule,create,evaluate,durations,schedule,gifFrame,previewDimensions};
  if(typeof module!=='undefined')module.exports=root.AnimationTimeline;
})(globalThis);
