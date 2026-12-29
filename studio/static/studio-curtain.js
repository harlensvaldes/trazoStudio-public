/* One pointer and keyboard interaction for mask and compaction curtains. */
(() => {
  'use strict';
  function attach({surface,divider,render,initial=0.5,valueText=percent=>`${percent} % visible`}){
    let position=initial,dragging=false;
    divider.setAttribute('role','slider');divider.tabIndex=0;
    divider.setAttribute('aria-valuemin','0');divider.setAttribute('aria-valuemax','100');
    function set(value){
      position=Math.max(0,Math.min(1,Number(value)||0));
      const percent=Math.round(position*100);
      divider.style.left=`${position*100}%`;
      divider.setAttribute('aria-valuenow',String(percent));
      divider.setAttribute('aria-valuetext',valueText(percent));
      render(position);
    }
    function fromPointer(event){const box=surface.getBoundingClientRect();set((event.clientX-box.left)/Math.max(1,box.width));}
    divider.addEventListener('pointerdown',event=>{
      if(event.button!==0)return;
      event.preventDefault();event.stopPropagation();dragging=true;
      divider.setPointerCapture(event.pointerId);fromPointer(event);
    });
    divider.addEventListener('pointermove',event=>{if(dragging)fromPointer(event);});
    for(const type of ['pointerup','pointercancel','lostpointercapture'])divider.addEventListener(type,()=>{dragging=false;});
    divider.addEventListener('keydown',event=>{
      let next=position;
      if(event.key==='ArrowLeft')next-=.01;
      else if(event.key==='ArrowRight')next+=.01;
      else if(event.key==='PageDown')next-=.1;
      else if(event.key==='PageUp')next+=.1;
      else if(event.key==='Home')next=0;
      else if(event.key==='End')next=1;
      else return;
      event.preventDefault();set(next);
    });
    set(initial);
    return Object.freeze({set,get:()=>position});
  }
  globalThis.StudioCurtain=Object.freeze({attach});
})();
