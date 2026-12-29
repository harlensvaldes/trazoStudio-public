/* TS-094. Pure random-access gesture over AnimationTimeline's contact plan. */
(function(root){
  'use strict';
  const timeline=root.AnimationTimeline??require('./animation-timeline.js');
  const modes=Object.freeze(['CLASSIC','NATURAL-LITE']);
  function validate(mode){
    if(!modes.includes(mode))throw new RangeError('Movimiento de mano no válido.');
    return mode;
  }
  const clamp=x=>Math.max(0,Math.min(1,x));
  const ease=x=>x*x*(3-2*x);
  function prepare(paths,sequence,options){
    const schedule=timeline.handSchedule(paths,sequence,options);
    return {...schedule,paths};
  }
  function locate(events,time){
    let lo=0,hi=events.length-1;
    while(lo<hi){
      const mid=(lo+hi+1)>>1;
      if(events[mid].start<=time)lo=mid;else hi=mid-1;
    }
    return events[lo];
  }
  // Estimate direction over a spatial neighbourhood. A faster pen looks
  // farther ahead and has less angular freedom. Never rotate by the full tangent.
  function orientation(plan,index,u){
    const p=plan.paths[index],length=p.length,diag=plan.diagonal;
    if(length<diag*.0001)return 0;
    const speed=length/diag/Math.max(.001,plan.strokes[index].duration/1000);
    const span=Math.min(.32*length,diag*(.005+.004*Math.min(2,speed)));
    const d=length*u,a=p.pointAtLength(Math.max(0,d-span)),b=p.pointAtLength(Math.min(length,d+span));
    const dx=b.x-a.x,dy=b.y-a.y,n=Math.hypot(dx,dy);
    if(n<span*.1)return 0;
    const c=p.pointAtLength(d);
    const turn=((c.x-a.x)*(b.y-c.y)-(c.y-a.y)*(b.x-c.x))/(n*n);
    const degrees=3*dy/n+1.15*dx/n+Math.max(-.8,Math.min(.8,2*turn));
    return degrees*Math.PI/180/(1+.18*speed)*Math.min(1,length/(diag*.006));
  }
  function angleAt(plan,time){
    const event=locate(plan.events,time);
    const u=clamp((time-event.start)/event.duration);
    if(!event.gap)return orientation(plan,event.index,u);
    const a=orientation(plan,event.gap.from,1),b=orientation(plan,event.index,0);
    return a+(b-a)*ease(u);
  }
  function evaluate(time,plan){
    if(!Number.isFinite(time))throw new RangeError('Invalid motion time');
    if(!plan.events.length||time<0||time>=plan.budget.durationMs)
      return {state:'HIDDEN',contact:false,visible:false,point:null,angle:0,lift:0,
        inkProgress:clamp(time/plan.budget.durationMs)};
    const event=locate(plan.events,time),{gap,index,start,duration}=event;
    const u=clamp((time-start)/duration);
    // Symmetric triangular filter, including future samples, independent of seek order.
    let angle=0;
    for(let i=-5;i<=5;i++)angle+=(6-Math.abs(i))*angleAt(plan,time+i*22);
    angle/=36;
    const base={index,angle,visible:true,startMs:start,durationMs:duration,progress:u};
    if(!gap){
      const path=plan.paths[index],distance=path.length*u;
      return {...base,state:'DRAWING',contact:true,lift:0,distance,inkProgress:event.progress+u*event.weight,
        point:path.pointAtLength(distance)};
    }
    const edge=gap.kind==='long'?.14:.08;
    const state=u<edge?'PEN_UP':u>=1-edge?'PEN_DOWN':'TRAVEL';
    const f=ease(clamp((u-edge)/(1-2*edge)));
    const point={x:gap.a.x+(gap.b.x-gap.a.x)*f,y:gap.a.y+(gap.b.y-gap.a.y)*f};
    const lift=Math.min(.012,.002+.04*gap.ratio)*ease(clamp(Math.min(u,1-u)/edge));
    return {...base,state,point,contact:false,lift,inkProgress:event.progress};
  }
  function sample(plan,sequence,progress,phase){
    if(!plan)return sequence.sample(progress);
    const time=clamp(progress)*plan.budget.durationMs;
    const m=evaluate(phase&&phase!=='drawing'?-1:time,plan);
    if(!m.visible)return {...sequence.sample(progress),motion:{...m,inkProgress:progress}};
    const fractions=plan.paths.map((_,i)=>i<m.index?1:i===m.index&&m.contact?m.progress:0);
    return {fractions,motion:m,active:m.contact?{index:m.index,distance:m.distance}:null};
  }
  const api=Object.freeze({modes,validate,prepare,evaluate,sample});
  if(typeof module==='object'&&module.exports)module.exports=api;else root.HandMotion=api;
})(globalThis);
