/* Viewer zone/group panel and analysis lifecycle; geometry lives in the document. */
(function(root){
  'use strict';
  const ns='http://www.w3.org/2000/svg';
  function attach(o){
    const E=root.EditorDocument,$=selector=>document.querySelector(selector);
    const el=(tag,attrs={},text)=>{const node=document.createElement(tag);for(const[k,v]of Object.entries(attrs))node.setAttribute(k,v);if(text!=null)node.textContent=text;return node;};
    const markup=(node,html)=>{const t=document.createElement('template');t.innerHTML=html;node.append(t.content);};
    const colors=['#b79af3','#75c8c0','#e5b673','#df91b6','#8aafe7','#c5c779'];
    const zoneColor=id=>{const n=/^zone-(\d+)$/.exec(id);return colors[n?(Number(n[1])-1)%colors.length:[...id].reduce((sum,c)=>sum+c.charCodeAt(0),0)%colors.length];};
    let panelOpen=true,busy=false,request=0,abort=null,dialogAction=null,message='',zoneDrag=null,cleanupCandidates=null;
    const panel=el('section',{id:'editor-zones-panel',class:'editor-zones-panel','aria-labelledby':'editor-zones-title',hidden:''});
    markup(panel,'<div class="editor-zones-header"><div><strong id="editor-zones-title">Zones and groups</strong><span id="editor-zones-count"></span></div><button type="button" id="editor-zones-close" aria-label="Close zones and groups" title="Close panel">×</button></div><div class="editor-zones-body"></div>');
    $('#drop-zone').append(panel);
    const toggle=el('button',{type:'button',id:'editor-zones-toggle','aria-controls':'editor-zones-panel','aria-expanded':'true',hidden:''},'Zones and groups');
    $('.editor-comparison').append(toggle);
    const cleanupControls=el('div',{id:'editor-cleanup-controls',class:'editor-cleanup-controls',hidden:''});
    markup(cleanupControls,'<span id="editor-cleanup-status" role="status" aria-live="polite"></span><button type="button" id="editor-cleanup-apply">Delete selected</button><button type="button" id="editor-cleanup-cancel">Cancel</button>');
    function startCleanup(){
      const candidates=o.document().strokes.filter(s=>s.pass==='micro').map(s=>s.id);
      if(!candidates.length){o.toast('There are no microdetails. Suggest zones or classify strokes as microdetails.');return;}
      cleanupCandidates=new Set(candidates);o.selectTool();o.select(candidates);
    }
    cleanupControls.querySelector('#editor-cleanup-cancel').addEventListener('click',()=>{cleanupCandidates=null;o.select([]);});
    cleanupControls.querySelector('#editor-cleanup-apply').addEventListener('click',()=>{
      const ids=o.selection().filter(id=>cleanupCandidates?.has(id));
      if(!ids.length)return;
      if(ids.length===o.document().strokes.length){o.toast('Keep at least one stroke so the result remains editable.');return;}
      try{const next=E.removeStrokes(o.document(),ids);cleanupCandidates=null;o.change('Clean up microdetails',next);}catch(error){o.toast(error.message);}
    });

    const grouping=el('div',{class:'editor-grouping-controls'});
    markup(grouping,'<div class="editor-zone-actions"><button type="button" id="editor-analyze-zones">Suggest zones</button><button type="button" id="editor-new-zone">New zone</button><label><input type="checkbox" id="editor-show-zones"> Show zones</label><label title="Hide color only while editing strokes; exports retain color."><input type="checkbox" id="editor-show-color" checked aria-controls="view-color view-color-groups" aria-describedby="editor-color-visibility-help"> Show color layer</label></div><p id="editor-color-visibility-help" class="editor-color-visibility-help"></p><p id="editor-grouping-status" role="status" aria-live="polite"></p>');
    const body=panel.querySelector('.editor-zones-body');body.append(grouping);
    const emptyControls=el('div',{class:'editor-empty-prune'});
    markup(emptyControls,'<button type="button" id="editor-prune-empty">Remove empty items</button><span id="editor-empty-count"></span><p id="editor-prune-result" role="status" aria-live="polite"></p>');body.append(emptyControls);
    $('#editor-prune-empty').addEventListener('click',()=>{
      if(busy||o.processing())return;
      try{
        const before=o.document(),next=E.pruneEmpty(before),zones=before.zones.length-next.zones.length,groups=before.groups.length-next.groups.length;
        if(zones||groups)o.change('Remove empty zones and groups',next);
        const text=`${zones} zones deleted · ${groups} groups deleted · ${next.strokes.length} strokes retained.`;
        $('#editor-prune-result').textContent=text;o.toast(text);
      }catch(error){$('#editor-prune-result').textContent=error.message;o.toast(error.message);}
    });
    const orderNotice=el('section',{id:'editor-order-notice',class:'editor-order-notice','aria-labelledby':'editor-order-notice-title',hidden:''});
    markup(orderNotice,'<strong id="editor-order-notice-title"></strong><p id="editor-order-notice-text" role="status" aria-live="polite"></p><button type="button" id="editor-apply-order" aria-controls="editor-sequence-list">Update order</button>');body.append(orderNotice);
    const groupActions=el('div',{class:'editor-sequence-actions editor-group-actions'});
    for(const id of ['editor-group','editor-ungroup','editor-clear-selection'])groupActions.append($(`#${id}`));body.append(groupActions);
    const list=el('div',{id:'editor-groups-list','aria-label':'Zones, collections and manual groups'});body.append(list,cleanupControls);
    const policies=el('div',{class:'editor-order-policies',role:'group','aria-label':'Animation order'});
    markup(policies,'<button type="button" data-order-policy="manual">Manual</button><button type="button" data-order-policy="objects">By object</button><button type="button" data-order-policy="passes">By pass</button>');
    $('#editor-sequence-body').prepend(policies);
    const properties=el('div',{class:'editor-zone-properties'});
    markup(properties,'<label for="editor-zone-assignment">Primary zone</label><select id="editor-zone-assignment"></select><label for="editor-pass-assignment">Pass</label><select id="editor-pass-assignment"><option value="" disabled>Mixed</option><option value="main">Main</option><option value="detail">Interior and details</option><option value="micro">Microdetail</option></select>');
    body.append(properties);
    function setPanelOpen(open){panelOpen=open;renderControls();}
    toggle.addEventListener('click',()=>setPanelOpen(!panelOpen));
    $('#editor-zones-close').addEventListener('click',()=>{setPanelOpen(false);toggle.focus({preventScroll:true});});
    $('#editor-show-color').addEventListener('change',event=>o.setColorVisible(event.target.checked));
    // Panel scrolling belongs to the list, including when the canvas is zoomed.
    panel.addEventListener('wheel',event=>event.stopPropagation(),{passive:true});
    for(const name of ['dragenter','dragleave','dragover','drop'])panel.addEventListener(name,event=>event.stopPropagation());
    function clearZoneDrag(){zoneDrag=null;list.querySelectorAll('.editor-zone-dragging,.editor-zone-drop-before,.editor-zone-drop-after').forEach(n=>n.classList.remove('editor-zone-dragging','editor-zone-drop-before','editor-zone-drop-after'));}
    function moveZone(id,before){if(o.processing())return;try{o.change('Reorder zones',E.moveZone(o.document(),id,before));}catch(error){o.toast(error.message);}}
    const lassoButton=el('button',{type:'button','data-editor-tool':'lasso',title:'Lasso (L)','aria-label':'Lasso','aria-pressed':'false'});
    markup(lassoButton,'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17C-2 9 9 1 18 6s4 14-7 12c-5-1-5-5-1-5 5 0 3 9-2 10" stroke-dasharray="3 2"/></svg>');
    $('.editor-tools').append(lassoButton);
    const lassoControls=el('div',{class:'editor-lasso-controls',hidden:''});
    markup(lassoControls,'<strong>Lasso</strong><div role="group" aria-label="Lasso mode"><button type="button" data-lasso-operation="replace" aria-pressed="true">Replace</button><button type="button" data-lasso-operation="add" aria-pressed="false">Add</button><button type="button" data-lasso-operation="remove" aria-pressed="false">Subtract</button></div><label for="editor-lasso-criterion">Criterion</label><select id="editor-lasso-criterion"><option value="majority">Mostly inside</option><option value="touch">Any part inside</option></select><span>Shift adds · Alt subtracts · Esc cancels</span>');
    $('.editor-comparison').after(lassoControls);
    let operation='replace';
    const sample=root.StrokeSelection.createSampler(id=>o.surface.querySelector(`[data-drawing-id="${CSS.escape(id)}"]`));
    const geometry=()=>sample(o.document().strokes);
    const lasso=root.StrokeLasso.attach({surface:o.surface,active:()=>o.interactive()&&o.tool()==='lasso',geometry:()=>geometry().filter(stroke=>!o.visible||o.visible(stroke.id)),
      selection:o.selection,commit:ids=>o.select(ids),operation:()=>operation,criterion:()=>$('#editor-lasso-criterion').value,
      token:o.token,preview:ids=>{const chosen=new Set(ids||[]);for(const line of o.surface.querySelectorAll('[data-drawing-id]'))line.classList.toggle('editor-lasso-preview',ids!==null&&chosen.has(line.dataset.drawingId));if(ids!==null)$('#editor-sequence-count').textContent=`${ids.length} strokes in lasso`;else updateCount();}});
    function updateCount(){const doc=o.document(),n=o.selection().length;$('#editor-sequence-count').textContent=`${doc.strokes.length} strokes${n?` · ${n} ${n===1?'selected':'selected'}`:''}`;o.inspectionCount?.();}
    function reset(){cleanupCandidates=null;request++;abort?.abort();abort=null;busy=false;message='';clearZoneDrag();lasso.cancel();panelOpen=true;$('#editor-show-zones').checked=false;}
    function openDialog(kind,id=null){
      const doc=o.document(),item=id?(kind==='zone'?doc.zones:doc.groups).find(g=>g.id===id):null;
      dialogAction={kind,id,token:o.token(),ids:[...o.selection()]};
      $('#editor-group-dialog h2').textContent=id?'Rename':kind==='zone'?'Create zone':'Create group';
      $('#editor-group-dialog .editor-primary').textContent=id?'Save name':kind==='zone'?'Create zone':'Create group';
      $('#editor-group-name').value=item?.name||'';$('#editor-group-dialog').showModal();$('#editor-group-name').focus();
    }
    $('#editor-group').addEventListener('click',()=>openDialog('group'));
    $('#editor-ungroup').addEventListener('click',()=>o.change('Remove group membership',E.ungroup(o.document(),o.selection())));
    $('#editor-new-zone').addEventListener('click',()=>openDialog('zone'));
    $('#editor-group-dialog').addEventListener('close',()=>{
      const action=dialogAction;dialogAction=null;if(!action||$('#editor-group-dialog').returnValue!=='create')return;
      if(action.token!==o.token())return o.toast('The drawing changed; select the strokes again.');
      const name=$('#editor-group-name').value.trim();let next;
      try{
        if(action.id){next=E.clone(o.document());const item=(action.kind==='zone'?next.zones:next.groups).find(g=>g.id===action.id);if(!item)return;item.name=name;}
        else next=action.kind==='zone'?E.createZone(o.document(),action.ids,name):E.group(o.document(),action.ids,name);
        panelOpen=true;o.change(action.id?'Rename':action.kind==='zone'?'Create zone':'Create group',next);
      }catch(error){o.toast(error.message);}
    });
    $('#editor-zone-assignment').addEventListener('change',event=>o.change('Assign zone',E.assignZone(o.document(),o.selection(),event.target.value||null)));
    $('#editor-pass-assignment').addEventListener('change',event=>o.change('Change pass',E.setPass(o.document(),o.selection(),event.target.value)));
    function applyOrder(policy){
      if(!o.result()||o.processing()||busy)return false;
      try{const g=Object.fromEntries(geometry().map(s=>[s.id,s]));o.change('Apply drawing order',E.setOrderPolicy(o.document(),policy,g));return o.document().orderPolicy===policy&&!o.document().orderStale;}catch(error){o.toast(error.message);return false;}
    }
    for(const button of policies.querySelectorAll('[data-order-policy]'))button.addEventListener('click',()=>applyOrder(button.dataset.orderPolicy));
    $('#editor-apply-order').addEventListener('click',()=>{const policy=o.document().orderPolicy==='manual'?'objects':o.document().orderPolicy;if(applyOrder(policy))toggle.focus({preventScroll:true});});
    for(const button of lassoControls.querySelectorAll('[data-lasso-operation]'))button.addEventListener('click',()=>{operation=button.dataset.lassoOperation;for(const b of lassoControls.querySelectorAll('[data-lasso-operation]'))b.setAttribute('aria-pressed',String(b===button));});
    $('#editor-show-zones').addEventListener('change',()=>o.render());
    $('#editor-analyze-zones').addEventListener('click',analyze);
    async function analyze(){
      const result=o.result(),file=o.file();if(!result||!result.mask_preview_png||!file||o.pending()||busy||o.processing())return;
      const serial=++request,token=o.token(),document=o.document();busy=true;message='';abort=new AbortController();renderControls();
      try{
        const form=new FormData();form.append('file',file);form.append('mask',new Blob([Uint8Array.from(atob(result.mask_preview_png),c=>c.charCodeAt(0))],{type:'image/png'}),'mask.png');
        const samples=geometry().map(s=>({id:s.id,width:s.width,length:s.length,closed:s.closed,points:s.points.map(p=>[Math.round(Math.max(0,Math.min(document.width,p[0]))*10000)/10000,Math.round(Math.max(0,Math.min(document.height,p[1]))*10000)/10000])}));
        form.append('strokes',new Blob([JSON.stringify(samples)],{type:'application/json'}),'strokes.json');form.append('ink_mode',result.color_group_options?.ink_mode||'all');
        const response=await fetch('/api/stroke-zones',{method:'POST',body:form,signal:abort.signal}),data=await response.json();
        if(!response.ok)throw new Error(typeof data.detail==='string'?data.detail:'Could not suggest zones.');
        if(serial!==request||token!==o.token()||document!==o.document()||result!==o.result()||file!==o.file()){message='The drawing changed; suggest zones again.';return;}
        if(!document.zones.length)$('#editor-show-zones').checked=true;
        panelOpen=true;o.change('Suggest zones',E.applyAnalysis(document,data));
      }catch(error){if(serial===request&&error.name!=='AbortError'){message=error.message;o.toast(message);}}
      finally{if(serial===request){busy=false;abort=null;renderControls();}}
    }
    function renderControls(){
      const doc=o.document(),ready=Boolean(o.result()&&doc.strokes.length),selected=new Set(o.selection()),chosen=doc.strokes.filter(s=>selected.has(s.id));
      const usedZones=new Set(doc.strokes.map(s=>s.zone)),emptyZones=doc.zones.filter(z=>!usedZones.has(z.id)).length,emptyGroups=doc.groups.filter(g=>!g.members.length).length;
      $('#editor-empty-count').textContent=`${emptyZones} zones · ${emptyGroups} empty groups`;
      $('#editor-prune-empty').disabled=!ready||busy||o.processing()||!(emptyZones+emptyGroups);
      // The result describes only the document to which that click applied.
      if(emptyControls.lastDocument!==doc){$('#editor-prune-result').textContent='';emptyControls.lastDocument=doc;}
      lassoButton.hidden=o.mode()!=='traces';lassoControls.hidden=!(o.interactive()&&o.tool()==='lasso');
      if(cleanupCandidates){const existing=new Set(doc.strokes.map(s=>s.id));for(const id of cleanupCandidates)if(!existing.has(id))cleanupCandidates.delete(id);}
      cleanupControls.hidden=!cleanupCandidates||o.mode()!=='traces'||!ready;
      const cleanupCount=cleanupCandidates?[...selected].filter(id=>cleanupCandidates.has(id)).length:0;
      $('#editor-cleanup-status').textContent=cleanupCandidates?`${cleanupCount} of ${cleanupCandidates.size} candidates selected. Shift + click to retain or reselect.`:'';
      $('#editor-cleanup-apply').disabled=!cleanupCount||busy||o.processing();

      toggle.hidden=o.mode()!=='traces'||!ready;panel.hidden=toggle.hidden||!panelOpen;toggle.setAttribute('aria-expanded',String(!panel.hidden));toggle.setAttribute('aria-pressed',String(!panel.hidden));
      $('#editor-zones-count').textContent=chosen.length?`${chosen.length} strokes selected`:`${doc.zones.length} zones · ${doc.groups.length} groups`;
      properties.hidden=!chosen.length;
      const pending=doc.orderStale&&doc.orderPolicy!=='manual',manual=doc.orderPolicy==='manual'&&doc.zones.length>0;
      orderNotice.hidden=!ready||!(pending||manual);orderNotice.classList.toggle('is-pending',pending);
      const noticeTitle=pending?'Drawing order needs updating':'You are using manual order',noticeText=pending?`You changed zones or passes. The sequence still uses the previous order. Update ${doc.orderPolicy==='objects'?'By object':'By pass'} to apply changes.`:'Zones do not change manual order. Apply By object to draw them in list order.';
      if($('#editor-order-notice-title').textContent!==noticeTitle)$('#editor-order-notice-title').textContent=noticeTitle;
      if($('#editor-order-notice-text').textContent!==noticeText)$('#editor-order-notice-text').textContent=noticeText;
      $('#editor-apply-order').textContent=pending?'Update order':'Apply by object';$('#editor-apply-order').disabled=!ready||busy||o.processing();
      toggle.textContent=pending?'Zones and groups · Pending':'Zones and groups';toggle.classList.toggle('editor-order-pending',pending);
      for(const button of policies.querySelectorAll('[data-order-policy]')){const active=button.dataset.orderPolicy===doc.orderPolicy;button.setAttribute('aria-pressed',String(active));button.classList.toggle('editor-order-pending',active&&pending);button.title=active&&pending?'Changes are pending. Click Update order in Zones and groups.':'';button.disabled=!ready||busy||o.processing()||(button.dataset.orderPolicy!=='manual'&&!doc.zones.length);}
      $('#editor-analyze-zones').disabled=!ready||!o.result()?.mask_preview_png||busy||o.processing()||o.pending();$('#editor-analyze-zones').textContent=busy?'Analyzing…':doc.zones.length?'Recalculate zones':'Suggest zones';
      $('#editor-new-zone').disabled=!chosen.length||o.processing();$('#editor-show-zones').disabled=!doc.zones.length;
      $('#editor-grouping-status').textContent=message||(busy?'Analyzing the current result…':o.pending()?'Update the drawing to suggest zones.':doc.zones.length?`${doc.zones.length} geometric zones · refine selection with the lasso`:'Suggest zones or group a selection.');
      const select=$('#editor-zone-assignment');select.replaceChildren(el('option',{value:''},'No zone'));
      for(const zone of doc.zones)select.append(el('option',{value:zone.id},zone.name));
      const zoneIds=new Set(chosen.map(s=>s.zone));if(zoneIds.size>1)select.prepend(el('option',{value:'__mixed',disabled:''},'Mixed zones'));
      select.value=zoneIds.size>1?'__mixed':chosen[0]?.zone||'';select.disabled=!chosen.length||o.processing();
      const passes=new Set(chosen.map(s=>s.pass));$('#editor-pass-assignment').value=passes.size===1?chosen[0].pass:'';$('#editor-pass-assignment').disabled=!chosen.length||o.processing();
      renderGroups();
    }
    function renderGroups(){
      const focused=list.contains(document.activeElement)?document.activeElement.dataset.groupFocus:null,scroll=list.scrollTop;
      list.replaceChildren();const doc=o.document(),selected=new Set(o.selection());
      function section(title){list.append(el('h3',{class:'editor-groups-heading'},title));}
      function row(name,ids,color,kind,id){
        const node=el('div',{class:'editor-group-row'}),choose=el('button',{type:'button',class:'editor-group-choose'},`${name} · ${ids.length}`);
        const key=`${kind||'collection'}:${id||name}`;choose.dataset.groupFocus=key;
        choose.setAttribute('aria-pressed',String(ids.length>0&&ids.every(id=>selected.has(id))));
        choose.style.setProperty('--zone-color',color||'#bfa4e5');choose.disabled=!ids.length;
        choose.addEventListener('click',event=>event.altKey?o.select(root.StrokeSelection.combine(o.selection(),ids,'remove')):event.shiftKey?o.select(root.StrokeSelection.combine(o.selection(),ids,'add')):o.select(ids));node.append(choose);
        if(kind==='zone'){
          node.draggable=!o.processing();node.dataset.zoneId=id;
          const handle=el('span',{class:'editor-zone-handle','aria-hidden':'true',title:'Drag to reorder'},'⠿');node.prepend(handle);
          choose.title='Select zone. Alt + up/down arrow to reorder.';
          node.addEventListener('dragstart',event=>{if(o.processing())return event.preventDefault();event.stopPropagation();zoneDrag={id,token:o.token()};event.dataTransfer.setData('application/x-trazostudio-zone',id);event.dataTransfer.effectAllowed='move';node.classList.add('editor-zone-dragging');});
          node.addEventListener('dragover',event=>{if(!zoneDrag||zoneDrag.id===id||zoneDrag.token!==o.token()||o.processing())return;event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='move';const after=event.clientY>node.getBoundingClientRect().y+node.getBoundingClientRect().height/2;for(const n of list.querySelectorAll('.editor-zone-drop-before,.editor-zone-drop-after'))n.classList.remove('editor-zone-drop-before','editor-zone-drop-after');node.classList.add(after?'editor-zone-drop-after':'editor-zone-drop-before');});
          node.addEventListener('dragleave',event=>{if(!node.contains(event.relatedTarget))node.classList.remove('editor-zone-drop-before','editor-zone-drop-after');});
          node.addEventListener('drop',event=>{event.preventDefault();event.stopPropagation();const drag=zoneDrag,after=event.clientY>node.getBoundingClientRect().y+node.getBoundingClientRect().height/2;clearZoneDrag();if(!drag||drag.token!==o.token()||drag.id===id)return;const zones=o.document().zones,index=zones.findIndex(z=>z.id===id);moveZone(drag.id,after?(zones[index+1]?.id??null):id);});
          node.addEventListener('dragend',clearZoneDrag);
          node.addEventListener('keydown',event=>{if(!event.altKey||!['ArrowUp','ArrowDown'].includes(event.key)||!event.target.matches('.editor-group-choose'))return;event.preventDefault();event.stopPropagation();const zones=o.document().zones,index=zones.findIndex(z=>z.id===id);if(event.key==='ArrowUp'&&index>0)moveZone(id,zones[index-1].id);if(event.key==='ArrowDown'&&index<zones.length-1)moveZone(id,zones[index+2]?.id??null);});
        }
        if(kind==='micro'){
          const clean=el('button',{type:'button',class:'editor-group-remove','aria-label':'Clean up microdetails',title:'Review microdetail cleanup','aria-controls':'editor-cleanup-controls','aria-expanded':String(Boolean(cleanupCandidates))},'\u{1f5d1}');
          clean.disabled=!ids.length||busy||o.processing();clean.addEventListener('click',startCleanup);node.append(clean);
        }
        if(id){const rename=el('button',{type:'button',class:'editor-group-rename','aria-label':`Rename ${name}`,title:'Rename'},'✎');rename.dataset.groupFocus=`rename:${key}`;rename.addEventListener('click',()=>openDialog(kind,id));node.append(rename);
          if(kind==='group'||doc.zones.find(z=>z.id===id)?.manual){const remove=el('button',{type:'button',class:'editor-group-remove','aria-label':`Remove ${name}`,title:'Remove set'},'×');remove.addEventListener('click',()=>{const next=E.clone(o.document());if(kind==='group')next.groups=next.groups.filter(g=>g.id!==id);else{next.zones=next.zones.filter(z=>z.id!==id);for(const s of next.strokes)if(s.zone===id){s.zone=null;s.zonePinned=false;}next.orderStale=next.orderPolicy!=='manual';}o.change('Remove set',next);});node.append(remove);}}
        list.append(node);
      }
      if(doc.zones.length){section('Zones');list.append(el('p',{class:'editor-zone-order-help'},'Drag to reorder · Alt + ↑/↓. Then apply By object.'));doc.zones.forEach(z=>row(z.name,doc.strokes.filter(s=>s.zone===z.id).map(s=>s.id),zoneColor(z.id),'zone',z.id));}
      section('Collections');row('Outer silhouette',doc.strokes.filter(s=>s.exterior||s.outer).map(s=>s.id),'#c9b1ef');row('Microdetails',doc.strokes.filter(s=>s.pass==='micro').map(s=>s.id),'#e5b673','micro');
      if(doc.groups.length){section('Manual groups');for(const group of doc.groups)row(group.name,group.members,'#bfa4e5','group',group.id);}
      if(!doc.groups.length&&!doc.zones.length)list.append(el('p',{class:'editor-help'},'Encircle strokes with the lasso and click Group or New zone.'));
      list.scrollTop=scroll;
      if(focused)list.querySelector(`[data-group-focus="${CSS.escape(focused)}"]`)?.focus({preventScroll:true});
    }
    function renderOverlay(){
      o.surface.querySelectorAll('.editor-zone-overlay').forEach(node=>node.remove());
      if(!$('#editor-show-zones').checked||o.mode()!=='traces'||!o.interactive())return;
      const doc=o.document();if(!doc.zoneGrid)return;
      const group=document.createElementNS(ns,'g');group.setAttribute('class','editor-zone-overlay');group.setAttribute('pointer-events','none');
      // Zone tint is a viewing aid; never inherit the icon SVG stroke from the interface.
      group.setAttribute('stroke','none');
      doc.zones.forEach(zone=>{if(!zone.path)return;const path=document.createElementNS(ns,'path');path.setAttribute('d',zone.path);path.setAttribute('transform',`scale(${doc.width/doc.zoneGrid.width} ${doc.height/doc.zoneGrid.height})`);path.setAttribute('fill',zoneColor(zone.id));path.setAttribute('fill-opacity','.14');path.setAttribute('fill-rule','evenodd');group.append(path);});o.surface.prepend(group);
    }
    return {renderControls,renderOverlay,geometry,analyze,reset,cancelLasso:lasso.cancel,isLassoActive:lasso.isActive,isBusy:()=>busy};
  }
  root.StrokeWorkspace={attach};
})(globalThis);
