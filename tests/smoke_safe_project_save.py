"""Isolated actual Edge lifecycle test. File System Access handler is a deliberate double:
test actual UI events/activation/state/serialized bytes without touching native desktop chooser.
Fallback downloads are real browser downloads. No external files or data.
"""
import base64, json, os, subprocess, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
OUT=Path(os.environ['TRAZO_SAVE_TEST_DIR']);OUT.mkdir(parents=True,exist_ok=True)
BASE=os.environ['TRAZO_SAVE_TEST_URL']
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
SOURCE=ROOT/'.work/public-cactus-generated.trazo'

subprocess.run(['node','-e',"""const fs=require('fs'),p=require('path'),S=require('./studio/static/scene-document'),D=require('./studio/static/story-document');
const a=S.resource(fs.readFileSync(process.argv[1],'utf8'));let s=S.create({title:'Original scene',width:320,height:180});s=S.apply(s,{op:'add',asset:a,id:'asset'});s=S.apply(s,{op:'update',id:'asset',changes:{x:160,y:90,scale:.1}});s=S.apply(s,{op:'setTimeline',timeline:{version:1,fps:30,durationFrames:60,clips:[{elementId:'asset',startFrame:0,durationFrames:60}]}});
let d=D.create({title:'Original story',width:320,height:180});d=D.apply(d,{op:'addScene',id:'first',scene:s});
fs.writeFileSync(p.join(process.argv[2],'source.scene'),S.serialize(s));fs.writeFileSync(p.join(process.argv[2],'source.story'),D.serialize(d));""",str(SOURCE),str(OUT)],cwd=ROOT,check=True)
SHIM=r"""
window.saveAudit={mode:'success',calls:[],captured:null,release:null,activations:[]};
window.showSaveFilePicker=async function(options){
 const a=window.saveAudit;a.calls.push('picker');a.activations.push(navigator.userActivation.isActive);
 a.options=options;
 if(a.mode==='cancel')throw new DOMException('User cancelled','AbortError');
 if(a.mode==='permission')throw new DOMException('Permission denied','NotAllowedError');
 return {name:options.suggestedName,createWritable:async()=>{
  a.calls.push('create');
  if(a.mode==='revoked')throw new DOMException('Permission revoked','NotAllowedError');
  return {
    write:async blob=>{a.calls.push('write');a.captured=await blob.text();if(a.mode==='write-fail')throw Error('Disk write failed');
      if(a.mode==='hold-write')await new Promise(r=>a.release=r);},
    close:async()=>{a.calls.push('close');if(a.mode==='close-fail')throw Error('Disk close failed');
      if(a.mode==='hold-close')await new Promise(r=>a.release=r);a.calls.push('closed');},
    abort:async()=>{a.calls.push('abort');}
  };
 }};
};
"""
def paths(kind):
 if kind=='trazo':return '/', '#project-name','#save-project','#project-input',SOURCE
 return '/'+kind,'#'+kind+'-title','#'+kind+'-save','#'+kind+'-open-file',OUT/('source.'+kind)
def dirty(page,kind):
 return page.locator('#project-dirty').is_visible() if kind=='trazo' else page.locator('#'+kind+'-save-state').inner_text()=='Unsaved'
def message(page,kind):
 return page.locator('#toast' if kind=='trazo' else '#'+kind+'-banner-text').inner_text()
def wait_message(page,kind,fragment):
 sel='#toast' if kind=='trazo' else '#'+kind+'-banner-text'
 page.wait_for_function("([s,x])=>document.querySelector(s).textContent.includes(x)",arg=[sel,fragment],timeout=60000)
def set_title(page,kind,value):
 title=page.locator(paths(kind)[1]);title.fill(value);title.press('Tab')
 page.wait_for_function("([k])=>k==='trazo'?!document.querySelector('#project-dirty').hidden:document.querySelector('#'+k+'-save-state').dataset.dirty==='true'",arg=[kind],timeout=30000)
def title_value(page,kind):
 loc=page.locator(paths(kind)[1]);return loc.inner_text() if kind=='trazo' else loc.input_value()
def open_project(page,kind,source):
 page.locator(paths(kind)[3]).set_input_files(str(source))
 wait_message(page,kind,'Project opened' if kind=='trazo' else ('Scene opened' if kind=='scene' else 'Story opened'))
 if kind=='trazo': page.locator('#project-load-dialog').wait_for(state='hidden',timeout=60000)
def protection(page):
 return page.evaluate("()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented}")
def reset_mode(page,mode):
 page.evaluate("mode=>Object.assign(window.saveAudit,{mode,calls:[],captured:null,release:null,activations:[]})",mode)
def record(page):
 return page.evaluate("()=>({calls:window.saveAudit.calls,activations:window.saveAudit.activations,options:window.saveAudit.options,captured:!!window.saveAudit.captured})")
def wait_release(page):
 page.wait_for_function("typeof window.saveAudit.release==='function'",timeout=60000)
def click_save(page,kind):
 page.locator(paths(kind)[2]).click()
def assert_pending(page,kind):
 assert dirty(page,kind), (kind,message(page,kind))
 assert protection(page)
def open_initial(page,kind):
 page.goto(BASE+paths(kind)[0],wait_until='networkidle');open_project(page,kind,paths(kind)[4])
 # the file opened through the actual editor entry point is the confirmed baseline
 assert not dirty(page,kind)
result={}
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=EDGE,headless=True,args=['--lang=en-US'])
 for kind in ('trazo','scene','story'):
  context=browser.new_context(accept_downloads=True,locale='en-US',viewport={'width':1500,'height':1000});context.add_init_script(SHIM);page=context.new_page();errors=[];page.on('pageerror',lambda e: errors.append(str(e)));page.on('dialog',lambda d:d.accept());downloads=[];page.on('download',lambda d:downloads.append(d.suggested_filename))
  open_initial(page,kind);set_title(page,kind,'Original edit '+kind);out={}
  for mode,fragment,expected in [('cancel','Save cancelled',['picker']),('permission','Permission denied',['picker']),('revoked','Permission revoked',['picker','create']),('write-fail','Disk write failed',['picker','create','write','abort']),('close-fail','Disk close failed',['picker','create','write','close','abort'])]:
   reset_mode(page,mode);click_save(page,kind);wait_message(page,kind,fragment);assert_pending(page,kind);r=record(page);assert r['calls']==expected and r['activations']==[True],(kind,mode,r);assert not downloads;out[mode]=r
   if kind=='scene' and mode in ('cancel','write-fail'):page.screenshot(path=str(OUT/('save-'+mode+'.png')))
  reset_mode(page,'hold-write');click_save(page,kind);wait_release(page);set_title(page,kind,'Second edit '+kind)
  page.evaluate("()=>window.saveAudit.release()");wait_message(page,kind,'Project changed during save');assert_pending(page,kind);r=record(page);assert r['calls']==['picker','create','write','abort'];out['staleBeforeClose']=r
  reset_mode(page,'hold-close');click_save(page,kind);wait_release(page)
  # Another click, even through synthetic click dispatch, cannot start another write.
  page.locator(paths(kind)[2]).evaluate("e=>e.dispatchEvent(new MouseEvent('click',{bubbles:true}))")
  assert record(page)['calls']==['picker','create','write','close']
  set_title(page,kind,'Third edit '+kind);page.evaluate("()=>window.saveAudit.release()")
  wait_message(page,kind,'Earlier');assert_pending(page,kind);r=record(page);assert r['calls']==['picker','create','write','close','closed'];out['staleDuringClose']=r
  # The exact bytes captured before close represent the earlier complete snapshot.
  payload=page.evaluate("()=>window.saveAudit.captured");d=json.loads(payload);assert (d['editor']['title'] if kind=='trazo' else d['title'])=='Second edit '+kind
  reset_mode(page,'success');click_save(page,kind);wait_message(page,kind,'saved:');assert not dirty(page,kind);assert not protection(page);r=record(page);assert r['calls']==['picker','create','write','close','closed'] and r['activations']==[True];out['success']=r
  if kind=='scene':page.screenshot(path=str(OUT/'save-confirmed.png'))
  saved=OUT/('confirmed.'+kind);saved.write_text(page.evaluate("()=>window.saveAudit.captured"),encoding='utf-8');open_project(page,kind,saved);assert title_value(page,kind)=='Third edit '+kind;assert not dirty(page,kind)
  if kind=='scene':page.screenshot(path=str(OUT/'save-reopened.png'))
  # A genuinely different project can replace the workspace while an old save
  # write is pending, but that stale stream must abort instead of closing.
  set_title(page,kind,'Discard old '+kind);reset_mode(page,'hold-write');click_save(page,kind);wait_release(page)
  open_project(page,kind,paths(kind)[4]);assert not dirty(page,kind)
  page.evaluate("()=>window.saveAudit.release()");wait_message(page,kind,'Project changed during save');assert not dirty(page,kind)
  assert record(page)['calls']==['picker','create','write','abort'];out['openDuringWrite']=True
  # Invalid native file while dirty preserves existing document and protection.
  set_title(page,kind,'Keep this '+kind);bad=OUT/('bad.'+kind);bad.write_text('{bad JSON',encoding='utf-8')
  page.locator(paths(kind)[3]).set_input_files(str(bad))
  if kind=='trazo':page.locator('#project-load-dialog').wait_for(state='hidden',timeout=60000)
  else:page.wait_for_function("k=>document.querySelector('#'+k+'-banner').dataset.kind==='error'",arg=kind,timeout=60000)
  assert title_value(page,kind)=='Keep this '+kind;assert_pending(page,kind)
  assert not errors,errors;assert not downloads
  out['nativeReopen']=True;out['invalidOpenPreserved']=True;result[kind]=out;context.close()
  # Real browser fallback with downloads blocked only (not simulated I/O).
  context=browser.new_context(accept_downloads=False);context.add_init_script("window.showSaveFilePicker=undefined;");page=context.new_page();dialogs=[];page.on('dialog',lambda d:(dialogs.append(d.type),d.dismiss()));open_initial(page,kind);set_title(page,kind,'Blocked fallback '+kind)
  with page.expect_download(timeout=60000) as ev: click_save(page,kind)
  failure=ev.value.failure();wait_message(page,kind,'Download requested, not confirmed');assert failure;assert_pending(page,kind)
  # beforeunload is a real navigation barrier, not merely a dirty CSS label.
  try:page.reload(wait_until='domcontentloaded',timeout=5000)
  except Exception:pass
  assert 'beforeunload' in dialogs and title_value(page,kind)=='Blocked fallback '+kind
  if kind=='scene':page.screenshot(path=str(OUT/'save-fallback-blocked.png'))
  result[kind]['blockedFallback']={'failure':failure,'beforeunload':dialogs};context.close()
  # Successful fallback download still deliberately unconfirmed until actual verified file open.
  context=browser.new_context(accept_downloads=True);context.add_init_script("window.showSaveFilePicker=undefined;");page=context.new_page();page.on('dialog',lambda d:d.accept());open_initial(page,kind);set_title(page,kind,'Downloaded '+kind)
  with page.expect_download(timeout=60000) as ev: click_save(page,kind)
  file=OUT/('fallback.'+kind);ev.value.save_as(file);wait_message(page,kind,'Download requested, not confirmed');assert_pending(page,kind);open_project(page,kind,file);assert title_value(page,kind)=='Downloaded '+kind;assert not dirty(page,kind)
  result[kind]['fallbackNativeReopen']=True;context.close()
 browser.close()
(OUT/'receipt.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
print(json.dumps({k:{'tests':list(v),'gesture':v['success']['activations'],'blocked':v['blockedFallback']} for k,v in result.items()},indent=2))
