/* Artist-first Scene workspace: presentation only; existing controls and state remain authoritative. */
(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const timeline=$('scene-timeline'), body=$('scene-timeline-body'), sidebar=document.querySelector('.scene-inspector');
  if(!timeline||!body||!sidebar)return;
  document.body.classList.add('scene-artist-workspace');
  const nav=document.createElement('nav');nav.className='scene-context-tabs';nav.setAttribute('role','tablist');nav.setAttribute('aria-label','Scene properties');
  const panels=new Map(),tabs=new Map();
  const format=$('scene-format-form').closest('.scene-panel-section'),element=$('scene-element-controls').closest('.scene-panel-section');
  const spec=[
    ['format','Format',[format]],['element','Element',[element]],
    ['clip','Clip',[$('scene-timeline-form'),$('scene-timeline-reorder-tools'),$('scene-timeline-split-form'),$('scene-timeline-zones-panel'),$('scene-timeline-merge-panel')]],
    ['camera','Camera',[$('scene-camera-controls')]],['audio','Audio',[$('scene-audio-controls')]],
    ['captions','Captions',[$('scene-subtitles-controls')]]
  ];
  for(const [key,label,nodes] of spec){
    const button=document.createElement('button');button.type='button';button.className='scene-context-tab';button.textContent=label;button.id='scene-context-'+key;button.setAttribute('role','tab');button.setAttribute('aria-controls','scene-context-panel-'+key);nav.append(button);tabs.set(key,button);
    const panel=document.createElement('section');panel.id='scene-context-panel-'+key;panel.className='scene-context-panel';panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',button.id);panel.hidden=true;
    if(!['format','element'].includes(key)){
      const header=document.createElement('header');header.className='scene-context-heading';
      const kicker=document.createElement('div');kicker.className='scene-kicker';kicker.textContent='Timeline';header.append(kicker);
      const h=document.createElement('h2');h.textContent=key==='clip'?'Clip timing and parts':key==='camera'?'Camera framing':key==='audio'?'Voice and music':'Subtitle cues';header.append(h);
      panel.append(header);
    }
    for(const node of nodes)panel.append(node);
    panels.set(key,panel);sidebar.append(panel);
  }
  sidebar.prepend(nav);
  const elementControls=$('scene-element-controls');elementControls.querySelector('.scene-entrance-form').before($('scene-element-form'));
  const timingGrid=body.querySelector('.scene-timeline-grid');
  const rack=document.createElement('div');rack.className='scene-track-rack';rack.id='scene-track-rack';rack.tabIndex=0;rack.setAttribute('aria-label','Timeline tracks; scroll vertically to see all tracks');
  timingGrid.before(rack);rack.append(timingGrid);
  // Keep the existing ruler and playhead handle above scrolled lanes. No duplicate timeline.
  const pinRuler=()=>rack.style.setProperty('--artist-track-scroll',Math.max(0,Math.min(rack.scrollTop,$('scene-timeline-track').clientHeight-23))+'px');
  rack.addEventListener('scroll',pinRuler,{passive:true});
  new ResizeObserver(pinRuler).observe(rack);
  const resizer=document.createElement('div');resizer.className='scene-timeline-resizer';resizer.id='scene-timeline-resizer';resizer.tabIndex=0;resizer.setAttribute('role','separator');resizer.setAttribute('aria-label','Resize timeline');resizer.setAttribute('aria-orientation','horizontal');resizer.setAttribute('aria-controls','scene-timeline-body');resizer.title='Drag up or down to resize timeline. Arrow keys resize when focused.';timeline.prepend(resizer);
  const help=$('scene-timeline-help'),info=document.createElement('details');info.className='scene-timeline-info';const summary=document.createElement('summary');summary.textContent='Timeline help';info.append(summary);help.before(info);info.append(help);rack.append(info);
  // A single property context is shown, never duplicated. A tab change is editor view state.
  let context='format',lastTimeline=false,drag=null,contextAction=0,explicitContextAction=-1;
  function show(key){
    if(!panels.has(key)||tabs.get(key).hidden)return;
    if(key!=='camera'&&context==='camera'&&$('scene-camera-edit').getAttribute('aria-pressed')==='true')$('scene-camera-edit').click();
    if(key==='captions'&&$('scene-subtitles-controls').hidden)$('scene-subtitles-toggle').click();
    const changed=context!==key||panels.get(key).hidden;context=key;
    for(const [name,tab] of tabs){const active=name===key;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;panels.get(name).hidden=!active;}
    if(changed)sidebar.scrollTop=0;
  }
  function reconcile(){
    const available=timeline.dataset.enabled==='true';
    for(const key of ['clip','camera','audio','captions'])tabs.get(key).hidden=!available;
    resizer.hidden=!available||body.hidden;
    if(!available&&!['format','element'].includes(context))show('format');
    if(available&&!lastTimeline)show('clip');
    lastTimeline=available;
  }
  for(const [key,tab] of tabs)tab.addEventListener('click',()=>{explicitContextAction=contextAction;show(key);});
  nav.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
    const visible=[...tabs.values()].filter(b=>!b.hidden),i=visible.indexOf(document.activeElement);
    if(i<0)return;e.preventDefault();
    const j=e.key==='Home'?0:e.key==='End'?visible.length-1:(i+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)+visible.length)%visible.length;
    visible[j].click();visible[j].focus();
  });
  document.addEventListener('pointerdown',e=>{
    contextAction++;if(e.target.closest('button')?.disabled)return;
    if(e.target.closest('#scene-timeline-clips button'))show('clip');
    else if(e.target.closest('#scene-camera-track button'))show('camera');
    else if(e.target.closest('#scene-audio-track button,#scene-music-track button'))show('audio');
  },true);
  document.addEventListener('click',e=>{
    // Native handlers may stop propagation or synchronously rebuild layers/clips.
    // Capture original event path; update view only after native selection completes.
    const action=++contextAction,path=e.composedPath(),within=selector=>path.some(node=>node instanceof Element&&node.matches(selector));
    let next;
    if(within('#scene-timeline-split,#scene-timeline-split-zones,#scene-timeline-merge,#scene-timeline-earlier,#scene-timeline-later,#scene-timeline-clips'))next='clip';
    else if(within('#scene-camera-track,.scene-camera-label'))next='camera';
    else if(within('#scene-audio-track,#scene-music-track,.scene-audio-label,.scene-music-label'))next='audio';
    else if(within('#scene-subtitles-toggle,#scene-subtitles-track,.scene-subtitles-label'))next='caption-toggle';
    else if(within('#scene-canvas,#scene-layers,#scene-visibility-track'))next='element';
    if(next)requestAnimationFrame(()=>{
      if(action!==contextAction)return;
      if(next==='caption-toggle'){
        if(!$('scene-subtitles-controls').hidden)show('captions');else if(context==='captions')show('clip');
      }else show(next);
    });
  },true);
  // Track labels are genuine keyboard-operable shortcuts to the existing panels.
  for(const [selector,key,role] of [['.scene-drawing-label','clip'],['.scene-camera-label','camera'],['.scene-audio-label','audio','voice'],['.scene-music-label','audio','music'],['.scene-subtitles-label','captions'],['.scene-visibility-label','element']]){
    const label=document.querySelector(selector);if(!label)continue;
    label.tabIndex=0;label.setAttribute('role','button');label.setAttribute('aria-label','Edit '+(role||key)+' settings');
    const activate=()=>{show(key);if(role)$('scene-audio-role-'+role).click();};
    label.addEventListener('click',activate);label.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate();}});
  }
  new MutationObserver(reconcile).observe(timeline,{attributes:true,attributeFilter:['data-enabled']});
  new MutationObserver(reconcile).observe(body,{attributes:true,attributeFilter:['hidden']});
  // Automatic import selection may reveal Element, but must never override a
  // newer explicit Format choice or reselect Element on ordinary redraw/save.
  const selectedLayer=()=>$('scene-layers').querySelector('[aria-pressed=true]')?.dataset.elementId||null;
  let previousLayer=selectedLayer();
  const layerSelection=new MutationObserver(()=>{
    const next=selectedLayer(),changed=next!==previousLayer;previousLayer=next;
    if(changed&&next&&context==='format'&&explicitContextAction!==contextAction)show('element');
  });
  layerSelection.observe($('scene-layers'),{childList:true});

  function maxHeight(){
    const layout=$('scene-layout'),style=getComputedStyle(layout);
    const workspaceMin=parseFloat(style.minHeight)||0;
    return Math.max(130, Math.round(layout.getBoundingClientRect().height+timeline.getBoundingClientRect().height-workspaceMin));
  }
  function setHeight(height){
    const value=Math.max(130,Math.min(maxHeight(),Math.round(height)));
    timeline.style.setProperty('--artist-timeline-size',value+'px');
    resizer.setAttribute('aria-valuemin','130');resizer.setAttribute('aria-valuemax',String(maxHeight()));resizer.setAttribute('aria-valuenow',String(value));
  }
  resizer.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();drag={id:e.pointerId,y:e.clientY,h:timeline.getBoundingClientRect().height};resizer.setPointerCapture(e.pointerId);resizer.dataset.dragging='true';});
  resizer.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId)setHeight(drag.h+drag.y-e.clientY);});
  function stop(e){if(drag?.id===e.pointerId){drag=null;delete resizer.dataset.dragging;}}
  resizer.addEventListener('pointerup',stop);resizer.addEventListener('pointercancel',stop);resizer.addEventListener('lostpointercapture',stop);
  resizer.addEventListener('keydown',e=>{
    if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;e.preventDefault();
    const size=timeline.getBoundingClientRect().height;setHeight(e.key==='Home'?130:e.key==='End'?maxHeight():size+(e.key==='ArrowUp'?24:-24));
  });
  new ResizeObserver(()=>{const h=Math.round(timeline.getBoundingClientRect().height);resizer.setAttribute('aria-valuemin','130');resizer.setAttribute('aria-valuemax',String(maxHeight()));resizer.setAttribute('aria-valuenow',String(h));}).observe(timeline);
  reconcile();show($('scene-element-controls').hidden?'format':'element');
})();
