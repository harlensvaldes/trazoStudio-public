"""Independent actual browser shared Studio header acceptance; no OS save writes.

Real native file input activation is observed as an actual browser filechooser
and injected only with disposable fixture files. File System Access picker/stream
is a deliberate double which verifies synchronous transient user activation.
"""
import json, os, hashlib
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

BASE=os.environ['TRAZO_HEADER_TEST_URL'].rstrip('/')
OUT=Path(os.environ['TRAZO_HEADER_TEST_DIR']);OUT.mkdir(parents=True,exist_ok=True)
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
SHIM=r"""
window.headerQA={mode:'success',calls:[],captured:null,release:null};
window.showSaveFilePicker=function(options){
 const a=window.headerQA;a.calls.push({event:'picker',active:navigator.userActivation.isActive,name:options.suggestedName});
 if(a.mode==='cancel')return Promise.reject(new DOMException('User cancelled','AbortError'));
 if(a.mode==='fallback')return Promise.reject(new DOMException('Picker unavailable','NotSupportedError'));
 return Promise.resolve({name:options.suggestedName,createWritable:async()=>({
  write:async blob=>{a.calls.push({event:'write'});a.captured=await blob.text();},
  close:async()=>{a.calls.push({event:'close'});if(a.mode==='hold')await new Promise(r=>a.release=r);if(a.mode==='failure')throw Error('QA disk close failed');a.calls.push({event:'closed'});},
  abort:async()=>{a.calls.push({event:'abort'});}
 })});
};
"""
MODES={'trazo':{'route':'/','title':'#project-name','open':'#open-project','save':'#save-project','undo':'#editor-undo','redo':'#editor-redo','dirty':'#project-dirty','status':'#toast','header':'header.topbar'},
       'scene':{'route':'/scene','title':'#scene-title','open':'#scene-open','save':'#scene-save','undo':'#scene-undo','redo':'#scene-redo','dirty':'#scene-save-state','status':'#scene-banner-text','header':'header.scene-topbar'},
       'story':{'route':'/story','title':'#story-title','open':'#story-open','save':'#story-save','undo':'#story-undo','redo':'#story-redo','dirty':'#story-save-state','status':'#story-banner-text','header':'header.scene-topbar'}}

def title(page,kind):
    p=page.locator(MODES[kind]['title']);return p.inner_text() if kind=='trazo' else p.input_value()

def dirty(page,kind):
    p=page.locator(MODES[kind]['dirty']);return p.is_visible() if kind=='trazo' else p.inner_text()=='Unsaved'

def guard(page):return page.evaluate("()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented}")
def reset(page,mode='success'):page.evaluate("m=>Object.assign(window.headerQA,{mode:m,calls:[],captured:null,release:null})",mode)
def record(page):return page.evaluate('window.headerQA.calls')
def wait_close(page):page.wait_for_function("window.headerQA.calls.some(c=>c.event==='closed')",timeout=30000)
def save_bytes(page):return page.evaluate('window.headerQA.captured')
def captured_title(data,kind):return data['editor']['title'] if kind=='trazo' else data['title']
def assert_status(page,kind,fragment):expect(page.locator(MODES[kind]['status'])).to_contain_text(fragment,timeout=30000)

def layout(page,kind):
    spec=MODES[kind];header=page.locator(spec['header']);assert header.count()==1
    boxes={}
    for key in ('title','open','save','undo','redo'):
        loc=page.locator(spec[key]);assert loc.count()==1 and loc.is_visible(),(kind,key)
        assert header.locator(spec[key]).count()==1,(kind,key,'not in actual header')
        box=loc.bounding_box();assert box and box['x']>=-1 and box['x']+box['width']<=page.viewport_size['width']+1,(kind,key,box)
        if key!='title':assert loc.get_attribute('aria-label') or loc.inner_text().strip() or loc.get_attribute('title'),(kind,key,'missing accessible name')
        boxes[key]=box
    dup=page.evaluate("()=>Array.from(document.querySelectorAll('[id]')).map(e=>e.id).filter((x,i,a)=>a.indexOf(x)!==i)");assert dup==[],(kind,dup)
    over=page.evaluate("()=>document.documentElement.scrollWidth>window.innerWidth+1");assert not over,(kind,page.viewport_size,'document horizontal overflow')
    # Header buttons must not overlap. Horizontal rows may wrap; no hidden hit targets.
    for i,(name,a) in enumerate(boxes.items()):
        for name2,b in list(boxes.items())[i+1:]:
            ox=min(a['x']+a['width'],b['x']+b['width'])-max(a['x'],b['x']);oy=min(a['y']+a['height'],b['y']+b['height'])-max(a['y'],b['y']);assert ox<=1 or oy<=1,(kind,name,name2,ox,oy)
    return boxes

report={}
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EDGE,headless=True,args=['--lang=en-US'])
    for kind,spec in MODES.items():
        context=browser.new_context(viewport={'width':1366,'height':768},accept_downloads=True);context.add_init_script(SHIM);page=context.new_page();errors=[];dialogs=[];decision={'accept':False}
        page.on('pageerror',lambda e:errors.append(str(e)))
        def dialog(d):
            dialogs.append(d.type);d.accept() if decision['accept'] else d.dismiss()
        page.on('dialog',dialog);page.goto(BASE+spec['route'],wait_until='networkidle');expect(page.locator(spec['save'])).to_be_enabled(timeout=30000)
        result={'layouts':{},'route':spec['route']};original=title(page,kind);assert not dirty(page,kind) and not guard(page)
        for w,h in ((1366,768),(1920,1080),(900,700)):
            page.set_viewport_size({'width':w,'height':h});page.wait_for_timeout(120)
            result['layouts'][str(w)]={}
            for theme in ('light','dark'):
                current=page.evaluate("()=>document.documentElement.dataset.theme||document.body.dataset.theme||''")
                if current!=theme:
                    page.locator('[data-theme-toggle]').click();page.wait_for_timeout(100)
                result['layouts'][str(w)][theme]=layout(page,kind)
                page.screenshot(path=str(OUT/f'{kind}-{w}-{theme}.png'))
        page.set_viewport_size({'width':1366,'height':768})
        # Active title draft commits exactly through Ctrl+S with the real key gesture.
        initial_history=[page.locator(spec[k]).is_enabled() for k in ('undo','redo')]
        revision=page.evaluate('state.revision') if kind=='trazo' else None
        t=page.locator(spec['title']);t.fill('Independent header draft');assert dirty(page,kind) and guard(page)
        reset(page);page.keyboard.press('Control+s');wait_close(page);calls=record(page)
        assert [x['event'] for x in calls]==['picker','write','close','closed'] and calls[0]['active'] is True,(kind,calls)
        assert captured_title(json.loads(save_bytes(page)),kind)=='Independent header draft' and not dirty(page,kind) and not guard(page)
        valid=OUT/f'valid.{kind}';valid.write_text(save_bytes(page),encoding='utf-8');valid_sha=hashlib.sha256(valid.read_bytes()).hexdigest()
        # Undo and redo must still use the same actual native history buttons.
        if kind!='trazo':
            expect(page.locator(spec['undo'])).to_be_enabled();page.locator(spec['undo']).click();assert title(page,kind)==original and dirty(page,kind)
            expect(page.locator(spec['redo'])).to_be_enabled();page.locator(spec['redo']).click();assert title(page,kind)=='Independent header draft' and not dirty(page,kind)
        else:
            # Illustration title is not drawing-document history; preserve that prior behavior.
            assert page.evaluate('state.revision')==revision+1 and [page.locator(spec[k]).is_enabled() for k in ('undo','redo')]==initial_history
            t.press('Tab');assert page.evaluate('state.revision')==revision+1
        # Canceled and failed saves may not claim success or clear dirtiness.
        t.fill('Unwritten title');reset(page,'cancel');page.keyboard.press('Control+s');assert_status(page,kind,'Save cancelled');assert dirty(page,kind) and guard(page)
        reset(page,'failure');page.locator(spec['save']).click();assert_status(page,kind,'QA disk close failed');assert dirty(page,kind) and guard(page)
        # Actual browser download fallback still cannot clear the dirty revision.
        page.evaluate('window.savedHeaderPicker=window.showSaveFilePicker;window.showSaveFilePicker=undefined')
        with page.expect_download(timeout=30000) as downloaded:page.keyboard.press('Control+s')
        assert downloaded.value.suggested_filename.endswith('.'+kind) and dirty(page,kind) and guard(page)
        page.evaluate('()=>{window.showSaveFilePicker=window.savedHeaderPicker;}')
        reset(page,'hold');page.keyboard.press('Control+s');page.wait_for_function("typeof window.headerQA.release==='function'");page.keyboard.press('Control+s');assert len([x for x in record(page) if x['event']=='picker'])==1
        t.fill('Draft while held');page.evaluate('window.headerQA.release()');assert_status(page,kind,'Earlier');assert dirty(page,kind) and guard(page) and title(page,kind)=='Draft while held'
        # Real header Open gesture fires actual filechooser, not set_input_files directly.
        # A dirty project asks before replacement; rejected/wrong bytes cannot erase draft.
        decision['accept']=False;dialogs.clear()
        with page.expect_file_chooser(timeout=3000) as chosen:page.locator(spec['open']).click()
        chosen.value.set_files(str(valid));assert 'confirm' in dialogs and title(page,kind)=='Draft while held' and dirty(page,kind)
        decision['accept']=True;bad=OUT/f'wrong.{kind}';bad.write_text('{"format":"wrong","version":1}',encoding='utf-8')
        with page.expect_file_chooser(timeout=3000) as chosen:page.locator(spec['open']).click()
        chosen.value.set_files(str(bad))
        if kind=='trazo':expect(page.locator('#project-load-dialog')).to_be_hidden(timeout=30000)
        else:page.wait_for_function("k=>document.querySelector('#'+k+'-banner').dataset.kind==='error'",arg=kind,timeout=30000)
        assert title(page,kind)=='Draft while held' and dirty(page,kind)
        # Legacy Scene extension still opens by content; no duplicate picker listeners.
        if kind=='scene':legacy=OUT/'legacy.trazo';legacy.write_bytes(valid.read_bytes());target=legacy
        else:target=valid
        with page.expect_file_chooser(timeout=3000) as chosen:page.locator(spec['open']).click()
        chosen.value.set_files(str(target));assert_status(page,kind,{'trazo':'Project opened','scene':'Scene opened','story':'Story opened'}[kind]);assert title(page,kind)=='Independent header draft' and not dirty(page,kind) and not guard(page)
        assert hashlib.sha256(valid.read_bytes()).hexdigest()==valid_sha
        # Illustration editor-only collapse and focus cannot hide canonical file actions.
        if kind=='trazo':
            # Current TS075 workflow intentionally hides the old sidebar toggles; compact drawers are the real controls.
            page.set_viewport_size({'width':900,'height':700});page.wait_for_timeout(150)
            for opener,closer in (('.ts-mobile-layers','.ts-layers-close'),('.ts-mobile-inspector','.ts-inspector-handle')):
                page.locator(opener).click();layout(page,kind);page.locator(closer).click();layout(page,kind)
            page.set_viewport_size({'width':1366,'height':768});page.locator('#focus-mode').click();layout(page,kind)
            page.screenshot(path=str(OUT/'trazo-focus-header.png'))
        assert not errors,errors
        result.update({'nativeOpenFileChooser':True,'simulatedSaveUserActivation':True,'shortcutOnePicker':True,'dirtyGuard':True,'cancelFailureAndPendingProtected':True,'undoRedo':True,'wrongOpenPreserved':True,'legacySceneOpen':kind=='scene','errors':errors,'fixtureSha':valid_sha});report[kind]=result;context.close()
    browser.close()
(OUT/'receipt.json').write_text(json.dumps(report,indent=2),encoding='utf-8');print(json.dumps({k:{a:b for a,b in v.items() if a!='layouts'} for k,v in report.items()},indent=2))
