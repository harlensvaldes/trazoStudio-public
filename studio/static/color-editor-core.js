/* Shared, DOM-free application of Studio's group and connected-region edits. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./color-regions.js'):root.ColorRegions);if(typeof module==='object'&&module.exports)module.exports=api;else root.ColorEditorCore=api;})(globalThis,Regions=>{
  'use strict';
  const color=value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value);
  function apply(svg,colors={},regions=[]){
    if(typeof svg!=='string'||!svg.startsWith('<svg')||!svg.trimEnd().endsWith('</svg>')||!colors||typeof colors!=='object'||Array.isArray(colors)||!Array.isArray(regions)||regions.length>10000)throw Error('La edición cromática no es válida.');
    for(const [from,to] of Object.entries(colors))if(!color(from)||!color(to))throw Error('Una sustitución cromática no es válida.');
    const root=svg.match(/^(<svg\b[^>]*>)([\s\S]*)(<\/svg>\s*)$/);
    if(!root)throw Error('El SVG de color no es válido.');
    const pathPattern=/<path\b([^>]*?)(?:\s*\/\s*>|>\s*<\/path>)/g;
    const attrs=text=>Object.fromEntries([...text.matchAll(/([A-Za-z][A-Za-z0-9:-]*)="([^"]*)"/g)].map(match=>[match[1],match[2]]));
    const serialize=values=>`<path ${Object.entries(values).map(([key,value])=>`${key}="${value}"`).join(' ')}/>`;
    const paths=[...root[2].matchAll(pathPattern)].map(match=>{const values=attrs(match[1]);if(!color(values.fill)||typeof values.d!=='string')throw Error('El SVG de color no es válido.');return {...values,original:values.fill.toLowerCase()};});
    if(root[2].replace(pathPattern,'').trim())throw Error('El SVG de color contiene elementos inesperados.');
    const palette=Object.entries(paths.reduce((found,path)=>(found[path.original]=(found[path.original]||0)+1,found),{}))
      .map(([original,contours])=>({original,contours}));
    for(const path of paths)path.fill=colors[path.original]||path.fill;
    let unresolved=0;
    for(const [index,region] of regions.entries()){
      if(!region||!color(region.original)||!color(region.color)||!Number.isFinite(region.x)||!Number.isFinite(region.y))throw Error('Una edición regional no es válida.');
      const path=paths.find(item=>item.original===region.original.toLowerCase());
      const split=path&&Regions.splitPath(path.d,region.x,region.y);
      if(!split){unresolved++;continue;}
      const part={...path,id:`region-edit-${index+1}`,d:split.selected,fill:region.color};
      path.d=split.remaining;paths.splice(paths.indexOf(path)+1,0,part);
    }
    return {svg:root[1]+paths.filter(path=>path.d).map(({original,...path})=>serialize(path)).join('')+root[3],unresolved,palette};
  }
  return {apply};
});
