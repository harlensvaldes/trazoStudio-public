"""Actual isolated Edge title-draft lifecycle in all editors.
FSA picker/stream is a deliberate double; navigation and file-open inputs are real.
No user project or OS file handle is written.
"""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect,TimeoutError

BASE=os.environ['TRAZO_SAVE_TEST_URL'].rstrip('/')
OUT=Path(os.environ['TRAZO_SAVE_TEST_DIR']);OUT.mkdir(parents=True,exist_ok=True)
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
SHIM=r"""
window.draftAudit={mode:'success',calls:[],captured:null,release:null};
window.showSaveFilePicker=async function(options){
 const a=window.draftAudit;a.calls.push('picker');
 if(a.mode==='cancel')throw new DOMException('User cancelled','AbortError');
 return {name:options.suggestedName,createWritable:async()=>{a.calls.push('create');return {
  write:async blob=>{a.calls.push('write');a.captured=await blob.text();if(a.mode==='hold-write')await new Promise(r=>a.release=r);},
  close:async()=>{a.calls.push('close');if(a.mode==='hold-close')await new Promise(r=>a.release=r);if(a.mode==='close-fail')throw Error('Disk close failed');a.calls.push('closed');},
  abort:async()=>{a.calls.push('abort');}
 };}};
};
"""
def selectors(kind):
    if kind=='trazo':return '/','#project-name','#save-project','#project-input','#toast'
    return '/'+kind,'#'+kind+'-title','#'+kind+'-save','#'+kind+'-open-file','#'+kind+'-banner-text'
def title(page,kind):return page.locator(selectors(kind)[1])
def value(page,kind):return title(page,kind).inner_text() if kind=='trazo' else title(page,kind).input_value()
def dirty(page,kind):
    return page.locator('#project-dirty').is_visible() if kind=='trazo' else page.locator('#'+kind+'-save-state').inner_text()=='Unsaved'
def protected(page):
    return page.evaluate("()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented}")
def pending(page,kind,expected=True):
    assert dirty(page,kind)==expected,(kind,value(page,kind),dirty(page,kind))
    assert protected(page)==expected,(kind,'beforeunload',expected)
def msg(page,kind,fragment):
    expect(page.locator(selectors(kind)[4])).to_contain_text(fragment,timeout=30000)
def reset(page,mode):
    page.evaluate("m=>Object.assign(window.draftAudit,{mode:m,calls:[],captured:null,release:null})",mode)
def record(page):return page.evaluate("()=>window.draftAudit")
def captured_title(page,kind):
    data=json.loads(page.evaluate('window.draftAudit.captured'))
    return data['editor']['title'] if kind=='trazo' else data['title']
def save(page,kind,synthetic=False):
    button=page.locator(selectors(kind)[2])
    if synthetic:button.evaluate("e=>e.click()")
    else:button.click()
def wait_release(page):page.wait_for_function("typeof window.draftAudit.release==='function'")
def release(page):page.evaluate("window.draftAudit.release()")
def commit(page,kind,text,key='Tab'):
    title(page,kind).fill(text);title(page,kind).press(key)
def verified_save(page,kind,text,synthetic=False):
    reset(page,'success');save(page,kind,synthetic)
    page.wait_for_function("window.draftAudit.calls.includes('closed')")
    msg(page,kind,'saved:');assert captured_title(page,kind)==text
    pending(page,kind,False)

results={}
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EDGE,headless=True,args=['--lang=en-US'])
    for kind in ('trazo','scene','story'):
        context=browser.new_context(viewport={'width':1500,'height':1000},accept_downloads=True)
        context.add_init_script(SHIM);page=context.new_page();errors=[];dialogs=[];decision={'accept':False}
        page.on('pageerror',lambda e:errors.append(str(e)))
        def dialog(d):
            dialogs.append(d.type)
            if decision['accept']:d.accept()
            else:d.dismiss()
        page.on('dialog',dialog)
        page.goto(BASE+selectors(kind)[0],wait_until='networkidle')
        if kind=='trazo':expect(page.locator('#save-project')).to_be_enabled(timeout=30000)
        original=value(page,kind);pending(page,kind,False)
        # Input alone must immediately protect, without a canonical transaction.
        title(page,kind).fill('Unsaved draft');pending(page,kind)
        title(page,kind).press('Escape');assert value(page,kind)==original;pending(page,kind,False)
        # A committed edit survives Escape of a later draft; Enter and blur commit once.
        commit(page,kind,'Committed title','Enter');pending(page,kind)
        title(page,kind).fill('Throw away this draft');title(page,kind).press('Escape')
        assert value(page,kind)=='Committed title';pending(page,kind)
        verified_save(page,kind,'Committed title')
        # During close the canonical file may finish, but title input not yet
        # blurred is an unsaved draft, and the real reload must be blocked.
        commit(page,kind,'Canonical next','Tab');reset(page,'hold-close');save(page,kind);wait_release(page)
        title(page,kind).fill('Draft while close pending');pending(page,kind)
        release(page);msg(page,kind,'Earlier');assert captured_title(page,kind)=='Canonical next'
        assert value(page,kind)=='Draft while close pending';pending(page,kind)
        try:page.reload(wait_until='domcontentloaded',timeout=4000)
        except TimeoutError:pass
        assert 'beforeunload' in dialogs and value(page,kind)=='Draft while close pending',(kind,dialogs,value(page,kind))
        pending(page,kind)
        page.screenshot(path=str(OUT/f'{kind}-draft-blocked.png'))
        # Current canonical bytes were saved; reverting that draft is clean.
        title(page,kind).fill('Canonical next');pending(page,kind,False)
        title(page,kind).fill('Cancel draft');title(page,kind).press('Escape')
        assert value(page,kind)=='Canonical next';pending(page,kind,False)
        # Before close the stale file is aborted instead of closing.
        reset(page,'hold-write');save(page,kind);wait_release(page);title(page,kind).fill('Draft during write')
        release(page);msg(page,kind,'Project changed during save');pending(page,kind)
        assert page.evaluate('window.draftAudit.calls')==['picker','create','write','abort']
        title(page,kind).press('Escape');pending(page,kind,False)
        # Explicit Save while focus remains in title commits exactly once; a
        # synthetic click exercises that path without relying on pointer blur.
        revision=page.evaluate('state.revision') if kind=='trazo' else None
        title(page,kind).fill('Explicit save draft');pending(page,kind)
        verified_save(page,kind,'Explicit save draft',synthetic=True)
        if kind=='trazo':
            assert page.evaluate('state.revision')==revision+1
            title(page,kind).press('Tab');assert page.evaluate('state.revision')==revision+1
        else:
            page.locator(f'#{kind}-undo').click();assert value(page,kind)=='Canonical next';pending(page,kind)
            page.locator(f'#{kind}-redo').click();assert value(page,kind)=='Explicit save draft';pending(page,kind,False)
        # Cancellation and failed close preserve the committed title.
        title(page,kind).fill('Cancelled save draft');reset(page,'cancel');save(page,kind,synthetic=True)
        msg(page,kind,'Save cancelled');assert value(page,kind)=='Cancelled save draft';pending(page,kind)
        reset(page,'close-fail');save(page,kind);msg(page,kind,'Disk close failed');pending(page,kind)
        verified_save(page,kind,'Cancelled save draft')
        valid=OUT/f'confirmed.{kind}';valid.write_text(page.evaluate('window.draftAudit.captured'),encoding='utf-8')
        # Replacing from a valid file is confirmed only when accepted.
        title(page,kind).fill('Do not discard draft');dialogs.clear();decision['accept']=False
        page.locator(selectors(kind)[3]).set_input_files(str(valid))
        assert 'confirm' in dialogs,(kind,dialogs);assert value(page,kind)=='Do not discard draft';pending(page,kind)
        # A failed validation after consent cannot clear the visible draft.
        decision['accept']=True;bad=OUT/f'invalid.{kind}';bad.write_text('{invalid json',encoding='utf-8')
        page.locator(selectors(kind)[3]).set_input_files(str(bad))
        if kind=='trazo':
            page.locator('#project-load-dialog').wait_for(state='hidden',timeout=30000)
        else:
            page.wait_for_function("k=>document.querySelector('#'+k+'-banner').dataset.kind==='error'",arg=kind,timeout=30000)
        assert value(page,kind)=='Do not discard draft';pending(page,kind)
        # Real opening of the earlier confirmed bytes resets draft only now.
        page.locator(selectors(kind)[3]).set_input_files(str(valid))
        msg(page,kind,'Project opened' if kind=='trazo' else ('Scene opened' if kind=='scene' else 'Story opened'))
        if kind=='trazo':page.locator('#project-load-dialog').wait_for(state='hidden',timeout=30000)
        assert value(page,kind)=='Cancelled save draft';pending(page,kind,False)
        if kind!='trazo':
            # New uses the same draft-aware discard guard, even without blur.
            title(page,kind).fill('Draft before New');dialogs.clear();decision['accept']=False
            page.locator(f'#{kind}-new').evaluate("e=>e.click()")
            assert 'confirm' in dialogs and value(page,kind)=='Draft before New'
            pending(page,kind)
            decision['accept']=True;page.locator(f'#{kind}-new').evaluate("e=>e.click()")
            assert value(page,kind)==original;pending(page,kind,False)
        assert not errors,errors
        results[kind]={'inputProtected':True,'escapeRevert':True,'closeDraftProtected':True,'actualReloadBlocked':True,
          'staleBeforeCloseAborted':True,'canonicalRevertClean':True,'explicitSaveOneCommit':True,
          'cancelCloseFailureProtected':True,'replaceRejected':True,'invalidOpenPreserved':True,'validReopenClean':True,'newGuard':kind!='trazo'}
        print(kind,json.dumps(results[kind]),flush=True)
        context.close()
    browser.close()
(OUT/'title-draft-receipt.json').write_text(json.dumps(results,indent=2),encoding='utf-8')