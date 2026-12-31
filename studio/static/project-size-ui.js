/* Presentation of the canonical document-accounting results; no duplicate byte accounting. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ProjectSizeUI=api;})(globalThis,()=>{
  'use strict';
  const MIB=1048576,cache=new WeakMap();
  function units(bytes){return bytes>0&&bytes<MIB/10?'<0.1':(bytes/MIB).toFixed(1);}
  function magnitude(bytes){return bytes<MIB/10?bytes.toLocaleString('en-US')+(bytes===1?' byte':' bytes'):units(bytes)+' MiB';}
  function largest(budget){const a=budget.contributors[0];if(!a)return '';
    const role=a.kind==='audio'?(a.role==='voice'?'Voice':'Music'):'Illustration';
    const origin=a.sceneTitle?' in '+a.sceneTitle:'';
    const timing=a.kind==='audio'?' ('+Number((a.sourceSampleCount/a.sampleRate).toFixed(1))+' s source / '+Number((a.usedSampleCount/a.sampleRate).toFixed(1))+' s used)':'';
    return 'Largest: '+role+' '+a.name+origin+' ('+magnitude(a.bytes)+')'+timing+'.';
  }
  function state(budget){return !budget.fits?'over':budget.usedBytes>=budget.limitBytes*.8?'near':'ok';}
  function summary(budget){const status=state(budget),main=units(budget.usedBytes)+' / '+Number((budget.limitBytes/MIB).toFixed(1))+' MiB';
    if(status==='over')return main+' · over by '+magnitude(budget.excessBytes)+'. '+largest(budget);
    if(status==='near')return main+' · near limit. '+largest(budget);
    return main;
  }
  function exact(budget){return 'Embedded project size: '+budget.usedBytes.toLocaleString('en-US')+' / '+budget.limitBytes.toLocaleString('en-US')+' bytes. '+largest(budget);}
  function scene(document){let value=cache.get(document);if(!value){value=globalThis.SceneDocument.sizeBudget(document);cache.set(document,value);}return value;}
  function render(node,budget){const label='Project: '+summary(budget);if(node.textContent!==label)node.textContent=label;
    node.dataset.state=state(budget);node.dataset.usedBytes=String(budget.usedBytes);node.dataset.limitBytes=String(budget.limitBytes);
    node.title=exact(budget);node.setAttribute('aria-label',label+'. '+exact(budget));}
  function fileLimit(bytes,limit){return ' File size: '+bytes.toLocaleString('en-US')+' bytes; limit: '+limit.toLocaleString('en-US')+' bytes ('+Number((limit/MIB).toFixed(1))+' MiB). Choose a smaller file or divide the project.';}
  return Object.freeze({summary,exact,state,render,scene,fileLimit});
});
