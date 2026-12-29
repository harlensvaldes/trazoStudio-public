/* Shared application actions around the locked EditorDocument core. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./editor-document.js'):root.EditorDocument);if(typeof module==='object'&&module.exports)module.exports=api;else root.TrazoDocumentActions=api;})(globalThis,E=>{
  'use strict';
  function setStrokeWidth(doc,ids,width){
    const next=E.validate(doc),chosen=new Set(ids);
    if(!chosen.size||!Number.isFinite(width)||width<=0||width>1000||[...chosen].some(id=>!next.strokes.some(s=>s.id===id)))throw new Error('Los datos de edición no son válidos.');
    for(const stroke of next.strokes)if(chosen.has(stroke.id))stroke.width=width;
    return E.validate(next);
  }
  function toSvg(doc){
    const data=E.validate(doc),size=`${data.width} ${data.height}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${data.width}px" height="${data.height}px" viewBox="0 0 ${size}">`+
      data.strokes.map(s=>`<path id="${s.id}" d="${s.d}" fill="none" stroke="${s.color}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round"${s.outer?' data-outline="outer"':''}/>`).join('')+'</svg>';
  }
  return {setStrokeWidth,toSvg};
});
