/* Shared, presentation-free .trazo envelope and document validation. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./editor-document.js'):root.EditorDocument);if(typeof module==='object'&&module.exports)module.exports=api;else root.TrazoProjectFormat=api;})(globalThis,E=>{
  'use strict';
  const MAX_PROJECT=128*1024*1024,MAX_SOURCE=12*1024*1024;
  const bad=(message='El formato de proyecto no es compatible.')=>{throw new Error(message);};
  function bytes(data,limit,label){
    if(typeof data!=='string'||data.length>Math.ceil(limit/3)*4+4||data.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(data))bad(label);
    let decoded;try{decoded=Uint8Array.from(atob(data),c=>c.charCodeAt(0));}catch{bad(label);}
    if(!decoded.length||decoded.length>limit)bad(label);return decoded;
  }
  function dimensions(data,type){
    if(type==='image/png'){
      if(data.length<24||[137,80,78,71,13,10,26,10].some((n,i)=>data[i]!==n)||String.fromCharCode(...data.slice(12,16))!=='IHDR')bad('La imagen PNG del proyecto no es válida.');
      const read=n=>(data[n]*0x1000000+data[n+1]*65536+data[n+2]*256+data[n+3])>>>0;
      return [read(16),read(20)];
    }
    if(data.length<4||data[0]!==255||data[1]!==216)bad('La imagen JPEG del proyecto no es válida.');
    let i=2;while(i+8<data.length){
      if(data[i++]!==255)bad('La imagen JPEG del proyecto no es válida.');
      let marker=data[i++];while(marker===255)marker=data[i++];
      if(marker===217||marker===218)break;
      if(i+1>=data.length)break;const size=data[i]*256+data[i+1];if(size<2||i+size>data.length)break;
      if([192,193,194,195,198,199,201,202,203,205,206,207].includes(marker)&&size>=7)return [data[i+3]*256+data[i+4],data[i+5]*256+data[i+6]];
      i+=size;
    }
    bad('La imagen JPEG del proyecto no es válida.');
  }
  function png(data){return data.length>=8&&[137,80,78,71,13,10,26,10].every((n,i)=>data[i]===n);}
  function zip(data){return data.length>=4&&data[0]===80&&data[1]===75&&data[2]===3&&data[3]===4;}
  function safeSvg(data,width,height,color=false){
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes(data,32*1024*1024,'El SVG del proyecto no es válido.'));
    const source=text.replace(/^\s*<\?xml[^>]*\?>\s*/,'').trim();
    const root=source.match(/^<svg\b([^>]*)>([\s\S]*)<\/svg>$/);
    if(!root)bad('El SVG del proyecto no es válido.');
    function attrs(text,allowed){
      const values={};let remaining=text;
      const pattern=/^\s+([A-Za-z][A-Za-z0-9:-]*)=(?:"([^"]*)"|'([^']*)')/;
      while(remaining.trim()){
        const found=remaining.match(pattern);if(!found||!allowed.has(found[1])||Object.hasOwn(values,found[1]))bad('El SVG contiene atributos no admitidos.');
        values[found[1]]=found[2]??found[3];remaining=remaining.slice(found[0].length);
      }
      return values;
    }
    const top=attrs(root[1],new Set(['xmlns','version','width','height','viewBox']));
    if(top.xmlns!=='http://www.w3.org/2000/svg'||top.viewBox!==`0 0 ${width} ${height}`)bad('El SVG del proyecto no es válido.');
    const pathPattern=/<path\b([^>]*)\s*\/>|<path\b([^>]*)><\/path>/g;
    let remaining=root[2].replace(pathPattern,(_,a,b)=>{
      const p=attrs(a??b,new Set(['id','data-outline','d','fill','fill-rule','stroke','stroke-width','stroke-linecap','stroke-linejoin']));
      if(color){
        const parts=p.d?.match(/[Mm]\s*[^Mm]*?(?:[Zz]|$)/g);
        if(!parts||parts.join('').replace(/\s+/g,'')!==p.d.replace(/\s+/g,''))bad('El trazado de color no es válido.');
        for(const part of parts)E.pathSegments(part);
      }else E.pathSegments(p.d);
      if(!/^(none|#[0-9a-fA-F]{6})$/.test(p.fill||'')||!/^(none|#[0-9a-fA-F]{6})$/.test(p.stroke||''))bad('El trazado del proyecto no es válido.');
      if(!color&&(p.fill!=='none'||!Number.isFinite(Number(p['stroke-width']))||Number(p['stroke-width'])<=0))bad('El grosor del proyecto no es válido.');
      if(['stroke-linecap','stroke-linejoin'].some(k=>p[k]!=null&&p[k]!=='round')||p['fill-rule']!=null&&p['fill-rule']!=='evenodd')bad('El estilo del proyecto no es válido.');
      return '';
    });
    if(remaining.trim())bad('El SVG contiene elementos no admitidos.');
    return true;
  }
  function validateVideoSettings(spec){
    if(!spec||![24,25,30,60].includes(spec.fps)||!Number.isInteger(spec.crf)||spec.crf<0||spec.crf>51||
      !Number.isSafeInteger(spec.width)||!Number.isSafeInteger(spec.height)||spec.width<2||spec.height<2||spec.width%2||spec.height%2||
      spec.width>4096||spec.height>4096||spec.width*spec.height>16777216||!Number.isFinite(spec.duration)||spec.duration<1||spec.duration>3600||
      !/^#[0-9a-f]{6}$/i.test(spec.background))bad('Configuración audiovisual inválida.');
    if(Object.hasOwn(spec,'hand')&&typeof spec.hand!=='boolean'||Object.hasOwn(spec,'handSize')&&(!Number.isFinite(spec.handSize)||spec.handSize<=0||spec.handSize>400)||
      Object.hasOwn(spec,'introEnabled')&&typeof spec.introEnabled!=='boolean'||Object.hasOwn(spec,'introDuration')&&(!Number.isInteger(spec.introDuration)||spec.introDuration<100||spec.introDuration>3000)||
      Object.hasOwn(spec,'colorDuration')&&(!Number.isInteger(spec.colorDuration)||spec.colorDuration<0||spec.colorDuration>60000)||
      Object.hasOwn(spec,'finalHold')&&(!Number.isInteger(spec.finalHold)||spec.finalHold<0||spec.finalHold>3600000))bad('Configuración audiovisual inválida.');
    return spec;
  }
  function validate(project){
    if(!project||typeof project!=='object'||Array.isArray(project)||project.format!=='trazo-studio'||project.version!==1||
      !project.source||typeof project.source!=='object'||!project.options||typeof project.options!=='object'||Array.isArray(project.options)||!project.ui||typeof project.ui!=='object')bad();
    const source=project.source;
    if(Object.hasOwn(project.options,'animation-hand-asset')){
      const assets=globalThis.HandAssets??require('./hand-assets.js');
      if(!assets.options.values.includes(project.options['animation-hand-asset']))bad('Recurso de mano no válido.');
    }
    if(Object.hasOwn(project.options,'animation-hand-motion')&&
      !['CLASSIC','NATURAL-LITE'].includes(project.options['animation-hand-motion']))bad('Movimiento de mano no válido.');
    if(Object.hasOwn(project,'videoExport'))validateVideoSettings(project.videoExport);
    if(!['image/png','image/jpeg'].includes(source.type)||typeof source.name!=='string'||source.name.length>255)bad('La imagen del proyecto no es válida.');
    const [width,height]=dimensions(bytes(source.data,MAX_SOURCE,'La imagen del proyecto no es válida.'),source.type);
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>64000000)bad('Las dimensiones de la imagen no son válidas.');
    const ui=project.ui;
    if(!['original','result','mask','animation','color-groups'].includes(ui.view)||!['strokes','color','shadows'].includes(ui.settingsTab)||
      !Number.isFinite(ui.zoom)||ui.zoom<0.5||ui.zoom>2||typeof ui.checker!=='boolean'||typeof ui.highlight!=='boolean'||
      !ui.layers||!['original','strokes','color','shadows'].every(k=>typeof ui.layers[k]==='boolean'))bad('La vista del proyecto no es válida.');
    if(project.result!==null){
      const r=project.result;if(!r||r.width!==width||r.height!==height||!Number.isInteger(r.paths)||r.paths<0||!r.files||typeof r.files!=='object'||
        !r.files['trazos.svg']||typeof r.files['trazos.svg'].data!=='string'||typeof r.zip!=='string')bad('Las capas del proyecto no son válidas.');
      for(const [name,file] of Object.entries(r.files)){
        const mime={'trazos.svg':'image/svg+xml','color.svg':'image/svg+xml','color.png':'image/png','sombras.png':'image/png'}[name];
        if(!mime||!file||file.mime!==mime||typeof file.data!=='string')bad('Las capas del proyecto no son válidas.');
        if(name.endsWith('.svg'))safeSvg(file.data,width,height,name==='color.svg');
        else if(!png(bytes(file.data,MAX_PROJECT,'El PNG del proyecto no es válido.')))bad('El PNG del proyecto no es válido.');
      }
      if(!zip(bytes(r.zip,MAX_PROJECT,'El archivo de capas del proyecto no es válido.')))bad('El archivo de capas del proyecto no es válido.');
      for(const name of ['color_preview_png','color_export_png','mask_preview_png','mask_detector_png'])
        if(r[name]!=null&&!png(bytes(r[name],MAX_PROJECT,'El PNG del proyecto no es válido.')))bad('El PNG del proyecto no es válido.');
    }else if(!['original','mask'].includes(ui.view))bad('La vista guardada necesita capas generadas.');
    if(project.editor!=null){
      const editor=project.editor;
      if(editor.version!==1||typeof editor.title!=='string'||editor.title.length>120||!['mask','traces','color'].includes(editor.mode)||
        !Array.isArray(editor.versions)||editor.versions.length>5||!Array.isArray(editor.maskApplied))bad('La edición del proyecto no es válida.');
      const document=E.validate(editor.document);
      if(document.width!==width||document.height!==height||project.result&&document.strokes.length!==project.result.paths)bad('La edición no coincide con las capas del proyecto.');
      E.validate({...E.create(width,height),maskEdits:editor.maskApplied});
      if(editor.sourceStrokes!=null)safeSvg(editor.sourceStrokes,width,height);
      for(const version of editor.versions){
        if(!version||!version.document||!version.result||version.document.width!==width||version.document.height!==height)bad('La versión guardada no es válida.');
        E.validate(version.document);E.validate({...E.create(width,height),maskEdits:version.maskApplied});
        if(version.sourceStrokes!=null)safeSvg(version.sourceStrokes,width,height);
        validate({...project,editor:null,result:version.result,options:version.options,colorEditor:version.colorEditor,ui:{...ui,view:'result'}});
      }
      if(editor.compaction!=null){
        const Compaction=typeof module==='object'&&module.exports?require('./structured-compaction.js'):globalThis.StructuredCompaction;
        Compaction.attach(E,{read:()=>document,commit:()=>{}}).validate(editor.compaction,document);
      }
    }
    if(project.colorEditor!=null){if(!project.result||typeof project.colorEditor.svg!=='string')bad('Los colores del proyecto no son válidos.');safeSvg(project.colorEditor.svg,width,height,true);}
    return {width,height};
  }
  return {validate,validateVideoSettings,bytes,dimensions,safeSvg,MAX_PROJECT,MAX_SOURCE};
});
