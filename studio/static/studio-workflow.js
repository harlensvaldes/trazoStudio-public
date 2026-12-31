/* TS-075: workflow presentation around the existing Studio document and actions. */
(() => {
  'use strict';
  const editor=window.StudioEditor;
  if(!editor||!document.body.classList.contains('manual-studio'))return;
  const $=selector=>document.querySelector(selector);
  const stages={
    prepare:{number:'01',label:'Prepare',subtitle:'Image, ink and mask',title:'Prepare the ink',description:'Review the effective mask before building the drawing.',mode:'mask',tasks:[['prepare-ink','Ink'],['prepare-brush','Correct mask'],['prepare-lab','Advanced calibration']]},
    traces:{number:'02',label:'Strokes',subtitle:'Drawing and paths',title:'Build the drawing',description:'Generate, organize and review paths on the artwork.',mode:'traces',tasks:[['traces-generate','Generate'],['traces-organize','Organize'],['traces-inspect','Inspect'],['traces-repair','Repair'],['traces-compact','Compact'],['traces-lab','Laboratory']]},
    color:{number:'03',label:'Color',subtitle:'Palette and shadows',title:'Shape the color',description:'Edit the palette and check its relationship to the ink.',mode:'color',tasks:[['color-palette','Palette'],['color-reference','From reference'],['color-shadows','Shadows'],['color-lab','Laboratory']]},
    animate:{number:'04',label:'Animate',subtitle:'Sequence and hand',title:'Make the process visible',description:'Explore the drawing order and rhythm.',mode:'traces',tasks:[['animate-sequence','Sequence'],['animate-playback','Playback']]},
    deliver:{number:'05',label:'Deliver',subtitle:'Image, video and layers',title:'Prepare the delivery',description:'Choose the final file for its intended use.',mode:'color',tasks:[['deliver-image','Image'],['deliver-video','Video'],['deliver-layers','Layers'],['deliver-quick','Quick preview']]}
  };
  const taskCopy={
    'prepare-ink':['Ink selection','Adjust the detector against the effective mask.'],
    'prepare-brush':['Correct mask','Add or remove ink and compare with the master image.'],
    'prepare-lab':['Advanced calibration','Exploratory options for difficult cases.'],
    'traces-generate':['Vector construction','Define how paths are extracted.'],
    'traces-organize':['Zones and groups','Order the drawing by parts and passes.'],
    'traces-inspect':['Paths','Find, frame and examine specific strokes.'],
    'traces-repair':['Diagnostics and editing','Simulate operations before applying them.'],
    'traces-compact':['Adaptive compaction','Evaluate calculated states with visual evidence.'],
    'traces-lab':['Experimental vectorization','Try algorithms and review compatibility.'],
    'color-palette':['Color groups','Analyze regions and edit the palette.'],
    'color-reference':['Color from reference','Transfer color from an aligned image.'],
    'color-shadows':['Shadows','Add a separate depth layer.'],
    'color-lab':['Experimental treatments','Check smoothing before updating.'],
    'animate-sequence':['Drawing order','Organization determines how each part appears.'],
    'animate-playback':['Playback','Adjust the hand and review the result in the player.'],
    'deliver-image':['Professional image','Compose a PNG at the resolution you need.'],
    'deliver-video':['Professional video','Control resolution, frames and duration.'],
    'deliver-layers':['Working files','Download edited or original layers.'],
    'deliver-quick':['Quick preview','Prepare a lightweight GIF for review.']
  };
  const taskIcons={
    'prepare-ink':'i-stage-prepare','prepare-brush':'i-task-brush','prepare-lab':'i-task-calibrate',
    'traces-generate':'i-task-generate','traces-organize':'i-task-organize','traces-inspect':'i-task-inspect','traces-repair':'i-task-repair','traces-compact':'i-task-compact','traces-lab':'i-task-lab',
    'color-palette':'i-stage-color','color-reference':'i-task-reference','color-shadows':'i-layer-shadows','color-lab':'i-task-lab',
    'animate-sequence':'i-task-sequence','animate-playback':'i-task-playback',
    'deliver-image':'i-image','deliver-video':'i-task-video','deliver-layers':'i-layers','deliver-quick':'i-task-quick'
  };
  const taskTileLabels={'prepare-brush':'Correct','prepare-lab':'Calibrate','traces-inspect':'Inspection','traces-lab':'Lab','color-reference':'Reference','color-lab':'Lab'};
  const left=$('#left-panel-content'),inspector=$('.settings-content'),canvas=$('.canvas-section');
  const create=(tag,className,text)=>{const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
  const button=(label,className)=>{const node=create('button',className,label);node.type='button';return node;};
  document.body.classList.add('ts-workflow');
  $('#left-panel-content').hidden=false;$('#right-panel-content').hidden=false;
  $('.workspace').classList.remove('left-collapsed','right-collapsed');

  // Primary file actions remain the original wired buttons.
  const fileActions=create('div','ts-file-actions');fileActions.setAttribute('role','group');fileActions.setAttribute('aria-label','File actions');
  fileActions.append($('#open-project'),$('#save-project'));
  $('.project').after(fileActions);
  const fileMenu=$('.editor-file-menu');fileActions.after(fileMenu);
  $('#open-project').innerHTML='<svg aria-hidden="true"><use href="#i-folder-open"/></svg>';
  $('#save-project').innerHTML='<svg aria-hidden="true"><use href="#i-save-project"/></svg>';
  const preference=$('.playback-default-preference'),prefGroup=create('details','ts-file-preferences');
  prefGroup.append(create('summary','', 'Preferences'),preference);$('.editor-file-menu .editor-menu-items').append(prefGroup);
  $('.editor-file-menu .editor-menu-items').append($('#editor-versions'));
  const deliverTop=button('Deliver ↗','ts-deliver-top');$('.top-actions').append(deliverTop);

  const stageNav=create('nav','ts-stage-nav');stageNav.setAttribute('aria-label','Production stages');
  for(const [id,config] of Object.entries(stages)){
    const item=button('','ts-stage-button');item.dataset.tsStage=id;
    item.innerHTML=`<svg aria-hidden="true"><use href="#i-stage-${id}"/></svg><span class="ts-stage-label">${config.label}</span>`;
    item.setAttribute('aria-label',config.label);item.title=`${config.label} · ${config.subtitle}`;
    stageNav.append(item);
  }
  left.querySelector('.panel-rule').before(create('div','ts-flow-label','Workflow'),stageNav);
  const layersClose=button('Close layers','ts-layers-close');left.prepend(layersClose);
  const labButton=button('','ts-lab-button');
  labButton.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 3h6m-5 0v6l-5.8 9.2A2 2 0 0 0 5.9 21h12.2a2 2 0 0 0 1.7-2.8L14 9V3M8 16h8"/></svg><span><strong>Laboratory</strong><small>Experimental options</small></span><span class="ts-lab-arrow" aria-hidden="true">↗</span>';
  left.append(labButton);
  $('#open-side').hidden=true;
  const labDialog=create('dialog','ts-lab-dialog');labDialog.id='ts-lab-dialog';labDialog.setAttribute('aria-labelledby','ts-lab-title');
  labDialog.innerHTML=`<div class="ts-lab-head"><h2 id="ts-lab-title">Laboratory</h2><button type="button" class="ts-lab-close" aria-label="Close laboratory">×</button></div><p>Research controls and options retained for compatibility. Review each result on the artwork.</p><div class="ts-lab-links"><button type="button" data-ts-go="prepare-lab">Mask calibration</button><button type="button" data-ts-go="traces-lab">Experimental vectorization</button><button type="button" data-ts-go="color-lab">Experimental color</button><button type="button" data-ts-go="deliver-layers">Layered painting</button></div>`;
  document.body.append(labDialog);
  labButton.addEventListener('click',()=>labDialog.showModal());
  labDialog.querySelector('.ts-lab-close').addEventListener('click',()=>labDialog.close());
  labDialog.addEventListener('click',event=>{if(event.target===labDialog)labDialog.close();const go=event.target.closest('[data-ts-go]');if(!go)return;labDialog.close();activate(go.dataset.tsGo.split('-')[0],go.dataset.tsGo);});

  const stageHead=create('header','ts-stage-head');
  stageHead.innerHTML='<div><span class="ts-stage-index"></span><h1></h1><p></p></div><div class="ts-mobile-actions"><button type="button" class="ts-mobile-layers" aria-controls="left-panel-content" aria-expanded="false">Layers</button><button type="button" class="ts-mobile-inspector" aria-controls="right-panel-content" aria-expanded="false">Settings</button></div>';
  const taskNav=create('nav','ts-task-nav');taskNav.setAttribute('role','tablist');taskNav.setAttribute('aria-label','Stage tools');
  stageHead.append(taskNav);canvas.prepend(stageHead);
  const inspectorTitle=$('.settings-title');
  inspectorTitle.innerHTML='<div><span class="ts-inspector-context"></span><h2></h2><p></p></div><button type="button" class="ts-inspector-handle" aria-label="Open settings" aria-expanded="false">⌃</button>';
  const mobileInspector=stageHead.querySelector('.ts-mobile-inspector'),mobileLayers=stageHead.querySelector('.ts-mobile-layers'),sheetHandle=inspectorTitle.querySelector('.ts-inspector-handle');
  function setSheet(open){document.body.classList.toggle('ts-inspector-open',open);mobileInspector.setAttribute('aria-expanded',String(open));sheetHandle.setAttribute('aria-expanded',String(open));sheetHandle.setAttribute('aria-label',open?'Collapse settings':'Open settings');}
  function setLayers(open){document.body.classList.toggle('ts-layers-open',open);mobileLayers.setAttribute('aria-expanded',String(open));if(open)setSheet(false);}
  mobileInspector.addEventListener('click',()=>setSheet(!document.body.classList.contains('ts-inspector-open')));
  mobileLayers.addEventListener('click',()=>setLayers(!document.body.classList.contains('ts-layers-open')));
  layersClose.addEventListener('click',()=>setLayers(false));
  sheetHandle.addEventListener('click',()=>setSheet(!document.body.classList.contains('ts-inspector-open')));
  const mobileMedia=matchMedia('(max-width:900px)');
  const compactProjectMedia=matchMedia('(max-width:1000px)');
  const project=$('.project'),projectLabel=project.querySelector('span');
  const topActions=$('.top-actions'),themeSwitch=$('.theme-switch'),history=$('.editor-history-actions'),focusMode=$('#focus-mode');
  const mobileUtilities=create('div','ts-mobile-utilities');
  const historyHolder=create('div','ts-mobile-utility');
  historyHolder.append(create('span','', 'History'));
  mobileUtilities.append(historyHolder);
  function placeFileMenu(){
    if(mobileMedia.matches){
      projectLabel.textContent='Project name';$('#source-card').after(project);project.after(mobileUtilities);left.append(fileMenu);
      historyHolder.append(history);
    }else{
      topActions.prepend(history);topActions.insertBefore(themeSwitch,focusMode);mobileUtilities.remove();
      if(compactProjectMedia.matches){projectLabel.textContent='Project name';$('#source-card').after(project);}
      else{projectLabel.textContent='WORKSPACE';fileActions.before(project);}
      fileActions.after(fileMenu);
    }
  }
  mobileMedia.addEventListener('change',placeFileMenu);compactProjectMedia.addEventListener('change',placeFileMenu);placeFileMenu();

  // Existing controls are moved, never cloned. Their event listeners and IDs stay intact.
  const panes=new Map();
  for(const config of Object.values(stages))for(const [id] of config.tasks){const pane=create('section','ts-task-pane');pane.id='ts-pane-'+id;pane.dataset.tsPane=id;pane.setAttribute('role','tabpanel');pane.setAttribute('aria-labelledby','ts-tab-'+id);pane.hidden=true;inspector.append(pane);panes.set(id,pane);}
  const into=(id,selector)=>{const node=$(selector);if(node)panes.get(id).append(node);return node;};
  const mask=into('prepare-ink','#mask-panel');
  // Keep experimental fields inside the mask panel so its existing delegated
  // listeners continue to handle project state and live preview updates.
  const maskChildren=[...mask.children],experimentalStart=maskChildren.findIndex(node=>node.matches('label[for="preprocessing"]'));
  const experimentalEnd=maskChildren.findIndex(node=>node.matches('label[for="pupils"]'));
  for(const node of maskChildren.slice(experimentalStart,experimentalEnd))node.classList.add('ts-experiment-control');
  const magentaV2=$('#magenta-v2-controls');mask.append(magentaV2);magentaV2.classList.add('ts-experiment-control');
  into('prepare-brush','#editor-brush-properties');
  const generation=into('traces-generate','#editor-generation');
  new MutationObserver(()=>{
    if(['traces-generate','traces-lab','color-palette','color-shadows','color-lab'].includes(current.task)&&!generation.open)generation.open=true;
  }).observe(generation,{attributes:true,attributeFilter:['open']});
  $('#classic-simplify-control').before($('label[for="stroke-width"]'),$('#stroke-width'));
  $('#stroke-preset option[value="custom"]').hidden=true;
  const generate=into('prepare-ink','.settings-bottom');
  const sequence=into('traces-inspect','.editor-sequence');
  const selection=into('traces-inspect','#editor-selection-properties');
  // Reuse the native controls; concise selected-stroke properties stay visible.
  const selectionActions=create('div','ts-selection-actions');
  selectionActions.append(selection.querySelector('label[for="editor-stroke-width"]'),selection.querySelector('.editor-unit-input'),$('#editor-reverse'));
  selection.append(selectionActions);
  const selectionDetails=create('details','ts-selection-details');selectionDetails.append(create('summary','','Geometry and selection help'));
  for(const node of [...selection.querySelectorAll(':scope > p')])selectionDetails.append(node);
  selection.append(selectionDetails);
  const zones=into('traces-organize','#editor-zones-panel');
  const policies=$('.editor-order-policies');if(policies)zones.querySelector('.editor-zones-body').prepend(policies);
  const repair=into('traces-repair','#editor-stroke-tools');
  const compact=into('traces-compact','#editor-compaction');
  const palette=into('color-palette','#color-groups-panel');
  const colorResults=into('color-palette','#editor-color-results');
  const reference=into('color-reference','.flat-color-workspace');
  into('color-reference','.flat-color-reviewer');
  const playback=panes.get('animate-playback');
  for(const selector of ['#editor-play','.editor-playback .editor-seek','#editor-preview-toggle','#hand-option']){const node=$(selector);if(node)playback.append(node);}
  editor.playbackUi.dock(playback,$('#drop-zone'));
  const exports=into('deliver-layers','.editor-export-menu');exports.open=true;
  new MutationObserver(()=>{if(current.task==='deliver-layers'&&!exports.open)exports.open=true;}).observe(exports,{attributes:true,attributeFilter:['open']});
  const colorDownloads=into('deliver-layers','.editor-color-downloads');if(colorDownloads)colorDownloads.open=true;
  into('deliver-image','#editor-export-professional-png');
  into('deliver-video','#editor-export-professional-video');
  editor.pngExportUi.dock(panes.get('deliver-image'));
  editor.professionalVideoUi.dock(panes.get('deliver-video'));
  for(const [id,title] of [['video-duration','Animation duration (s)'],['video-intro-duration','Intro duration (s)']]){
    const label=$('#'+id).closest('label');label.firstChild.textContent=title+' ';
    for(const node of [...label.childNodes])if(node.nodeType===Node.TEXT_NODE&&node!==label.firstChild&&node.textContent.trim()==='s')node.remove();
  }
  into('deliver-quick','#editor-export-animation');
  $('#editor-export-animation').textContent='Export quick preview GIF';
  $('#animation-export-title').textContent='Export quick preview GIF';
  $('#animation-export-dialog > p').textContent='GIF ends with edited colors if groups were analyzed; otherwise it uses original color.';
  const previewFormat=$('#animation-format option[value="mp4"]');if(previewFormat)previewFormat.remove();
  // Quick Preview is GIF-only; the old recorder warning is unrelated to professional FFmpeg MP4.
  $('#mp4-unavailable').hidden=true;
  $('label[for="animation-format"]').hidden=true;$('#animation-format').hidden=true;
  const moveDownloads=()=>{const downloads=$('#individual-downloads');if(downloads&&downloads.parentElement!==panes.get('deliver-layers'))panes.get('deliver-layers').append(downloads);};
  new MutationObserver(moveDownloads).observe(generate,{childList:true});moveDownloads();
  for(const id of ['traces-organize','traces-inspect','traces-repair','traces-compact','animate-sequence','animate-playback','deliver-image','deliver-video','deliver-layers','deliver-quick']){
    const note=create('p','ts-empty-message','Generate strokes to use this tool.');panes.get(id).prepend(note);
  }
  panes.get('prepare-lab').prepend(create('p','ts-experiment-note','V2 detector, preparation and texture reduction. Compare each setting against the effective mask.'));
  panes.get('traces-lab').prepend(create('p','ts-experiment-note','Adaptive Bézier and outer contour remain experimental. Vertical order and length-based removal are retained here only for existing projects.'));
  panes.get('color-lab').prepend(create('p','ts-experiment-note','Color smoothing may reconstruct details approximately. Compare before updating.'));
  panes.get('deliver-image').prepend(create('p','ts-export-intro','Configure resolution, background and layers before downloading professional PNG.'));
  panes.get('deliver-video').prepend(create('p','ts-export-intro','Professional MP4 includes available strokes, color and shadows even if hidden in the viewer. Preserves animation, hand and quality settings.'));
  panes.get('deliver-quick').prepend(create('p','ts-export-intro','Lightweight GIF for quick review.'));

  // The effective mask and compaction share one draggable, keyboard-accessible curtain.
  const artboard=$('#artboard'),master=create('img','ts-mask-master');master.alt='Master image for comparing with the mask';master.draggable=false;
  const divider=create('div','ts-mask-divider ts-curtain-divider');divider.setAttribute('aria-label','Divider between effective mask and master image');
  const maskHandle=create('span','ts-curtain-handle','‹ ›');maskHandle.setAttribute('aria-hidden','true');divider.append(maskHandle);
  artboard.append(master,divider);
  const maskCompare=create('div','ts-mask-compare');maskCompare.innerHTML='<span>Effective mask</span><span class="ts-mask-compare-help">Drag the orange divider to compare</span><span>Master image</span>';
  $('.editor-comparison').prepend(maskCompare);
  StudioCurtain.attach({surface:artboard,divider,initial:.5,valueText:percent=>`${percent} % effective mask visible`,render:position=>artboard.style.setProperty('--ts-mask-cut',`${position*100}%`)});
  const original=$('#view-original');
  function updateMaster(){master.src=original.currentSrc||original.src||'';}
  new MutationObserver(updateMaster).observe(original,{attributes:true,attributeFilter:['src']});updateMaster();

  const stageForTask=id=>Object.entries(stages).find(([,config])=>config.tasks.some(([task])=>task===id))?.[0];
  const current={stage:'prepare',task:'prepare-ink'};
  let switching=false;
  const ready=()=>Boolean(editor.hasStrokes());
  function refreshReady(){document.body.classList.toggle('ts-no-strokes',!ready());}
  function refreshInspectorHeading(){const [heading,description]=taskCopy[current.task],config=stages[current.stage];
    const context=`${config.label} · ${config.tasks.find(([id])=>id===current.task)[1]}`;
    if(inspectorTitle.querySelector('.ts-inspector-context').textContent!==context)inspectorTitle.querySelector('.ts-inspector-context').textContent=context;
    if(inspectorTitle.querySelector('h2').textContent!==heading)inspectorTitle.querySelector('h2').textContent=heading;
    if(inspectorTitle.querySelector('p').textContent!==description)inspectorTitle.querySelector('p').textContent=description;
  }
  new MutationObserver(refreshInspectorHeading).observe(inspectorTitle,{childList:true,subtree:true,characterData:true});
  function configureShared(stage,task){
    if(task==='prepare-ink'||task==='prepare-lab')panes.get(task).append(mask);
    if(['traces-generate','traces-lab','color-palette','color-shadows','color-lab'].includes(task)){
      panes.get(task).append(generation);generation.open=true;
      const tab=task.startsWith('traces')?'strokes':task==='color-shadows'?'shadows':'color';
      selectSettingsTab($(`#settings-tab-${tab}`));
      $('#stroke-advanced-toggle')?.setAttribute('aria-expanded',String(task==='traces-lab'));
      if($('#stroke-advanced'))$('#stroke-advanced').hidden=task!=='traces-lab';
    }
    if(['prepare-ink','prepare-brush','prepare-lab','traces-generate','traces-lab','color-palette','color-shadows','color-lab'].includes(task))panes.get(task).append(generate);
    if(task==='traces-inspect'||task==='animate-sequence')panes.get(task).append(sequence);
    if(task==='traces-compact')compact.open=true;
    if(task==='deliver-layers')exports.open=true;
    if(task==='traces-organize'&&zones.hidden&&!$('#editor-zones-toggle').hidden)$('#editor-zones-toggle').click();
    if(task==='traces-repair'&&repair.hidden&&!$('#editor-stroke-tools-toggle').hidden)$('#editor-stroke-tools-toggle').click();
    if(stage==='color'&&task==='color-palette'&&palette.hidden&&ready())$('#color-groups-panel').hidden=false;
  }
  function activate(stage,task){
    const config=stages[stage];if(!config)return;
    if(!config.tasks.some(([id])=>id===task))task=config.tasks[0][0];
    if(current.task==='deliver-video'&&task!=='deliver-video'&&editor.professionalVideoUi.busy()){
      toast('Wait for or cancel export before leaving Video.');return;
    }
    if(current.task==='animate-playback'&&task!=='animate-playback')editor.playbackUi.close();
    if(current.task==='deliver-image'&&task!=='deliver-image')editor.pngExportUi.close();
    if(current.task==='deliver-video'&&task!=='deliver-video')editor.professionalVideoUi.close();
    switching=true;document.body.dataset.tsStage=stage;document.body.dataset.tsTask=task;
    current.stage=stage;current.task=task;
    setLayers(false);
    if(document.body.dataset.editorMode!==config.mode)editor.setMode(config.mode);
    configureShared(stage,task);
    stageHead.querySelector('.ts-stage-index').textContent=`${config.number} / 05`;
    stageHead.querySelector('h1').textContent=config.title;stageHead.querySelector('p').textContent=config.description;
    refreshInspectorHeading();
    taskNav.replaceChildren();taskNav.dataset.tsStage=stage;
    for(const [id,label] of config.tasks){
      if(id==='traces-lab'&&task!==id)continue;
      const item=button(label,'ts-task-button');item.id='ts-tab-'+id;item.dataset.tsTask=id;item.setAttribute('role','tab');item.setAttribute('aria-controls','ts-pane-'+id);item.setAttribute('aria-selected',String(id===task));item.tabIndex=id===task?0:-1;
      item.classList.add('ts-task-tile');item.innerHTML=`<svg aria-hidden="true"><use href="#${taskIcons[id]}"/></svg><span class="ts-task-label">${taskTileLabels[id]||label}</span>`;item.setAttribute('aria-label',label);item.title=label;
      taskNav.append(item);
    }
    if(task==='traces-lab')taskNav.scrollLeft=taskNav.scrollWidth-taskNav.clientWidth;
    for(const [id,pane] of panes)pane.hidden=id!==task;
    globalThis.StudioCompactionUI?.syncVisibility();
    if(task==='animate-playback'&&ready())editor.playbackUi.show({autoplay:false});
    if(task==='deliver-image'&&ready())editor.pngExportUi.open();
    if(task==='deliver-video'&&ready())editor.professionalVideoUi.open();
    for(const item of stageNav.querySelectorAll('button')){const active=item.dataset.tsStage===stage;item.classList.toggle('active',active);if(active)item.setAttribute('aria-current','step');else item.removeAttribute('aria-current');}
    refreshReady();
    if(task==='color-reference')editor.layersChanged();
    if(task==='prepare-ink'||task==='prepare-lab')editor.layersChanged();
    requestAnimationFrame(()=>{fitCanvas();switching=false;});
  }
  stageNav.addEventListener('click',event=>{const target=event.target.closest('[data-ts-stage]');if(target)activate(target.dataset.tsStage,stages[target.dataset.tsStage].tasks[0][0]);});
  taskNav.addEventListener('click',event=>{const target=event.target.closest('[data-ts-task]');if(target)activate(current.stage,target.dataset.tsTask);});
  taskNav.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;const buttons=[...taskNav.querySelectorAll('button')],index=buttons.indexOf(document.activeElement);if(index<0)return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;const nextTask=buttons[next].dataset.tsTask;buttons[next].click();taskNav.querySelector(`[data-ts-task="${nextTask}"]`)?.focus();});
  deliverTop.addEventListener('click',()=>activate('deliver','deliver-image'));
  new MutationObserver(()=>{refreshReady();if(switching)return;const mode=document.body.dataset.editorMode,expected=stages[current.stage].mode;if(mode!==expected&&stages[mode])activate(mode,stages[mode].tasks[0][0]);}).observe(document.body,{attributes:true,attributeFilter:['data-editor-mode']});
  new MutationObserver(refreshReady).observe($('#editor-sequence-count'),{childList:true,subtree:true});
  new ResizeObserver(()=>{if(!document.body.classList.contains('ts-workflow'))return;requestAnimationFrame(fitCanvas);}).observe($('#drop-zone'));
  // Keep the new shell's panels open; the legacy collapse shortcuts remain harmless.
  renderWorkspace();
  activate('prepare','prepare-ink');
  window.StudioWorkflow=Object.freeze({getState:()=>({...current}),navigate:activate});
})();
