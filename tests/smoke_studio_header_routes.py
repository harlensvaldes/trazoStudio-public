"""Actual Edge route/header regression; one synthetic browser DataTransfer tests
the existing source drop listener (not a native OS desktop file drag)."""
import json, os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect,TimeoutError

BASE=os.environ['TRAZO_HEADER_TEST_URL'].rstrip('/')
OUT=Path(os.environ['TRAZO_HEADER_TEST_DIR']);OUT.mkdir(parents=True,exist_ok=True)
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
long_title="TrazoStudio editable document " + "a" * 85
records={}
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=EDGE,args=['--lang=en-US'])
    ctx=browser.new_context(viewport={'width':900,'height':768},accept_downloads=True)
    ctx.add_init_script("window.headerPickerCalls=0;window.showSaveFilePicker=()=>{window.headerPickerCalls++;return Promise.reject(new DOMException('Cancel','AbortError'));};")
    page=ctx.new_page();errors=[];dialogs=[];decision={'accept':False}
    page.on('pageerror',lambda e:errors.append(str(e)))
    def dialog(d):
        dialogs.append(d.type)
        if decision['accept']:d.accept()
        else:d.dismiss()
    page.on('dialog',dialog)
    page.goto(BASE+'/',wait_until='networkidle')
    expect(page.locator('#save-project')).to_be_enabled(timeout=30000)
    # Open options and source instead of duplicating project controls.
    page.locator('.editor-file-menu > summary').click()
    expect(page.locator('.editor-file-menu .product-version')).to_be_visible()
    page.locator('.editor-file-menu > summary').click()
    page.locator('.ts-mobile-layers').click()
    with page.expect_file_chooser(timeout=3000) as source:
        page.locator('#source-card').click()
    assert source.value.element.get_attribute('id')=='file-input'
    source.value.set_files([])
    page.locator('.ts-layers-close').click()
    page.locator('.ts-deliver-top').click()
    expect(page.locator('button[data-ts-stage="deliver"]')).to_have_attribute('aria-current','step')
    # Preserve the route's actual source-drop validation.
    original=page.locator('#project-name').inner_text()
    page.locator('#drop-zone').evaluate("""e=>{const d=new DataTransfer();d.items.add(new File(['not a source image'],'wrong.scene',{type:'application/json'}));e.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:d}));}""")
    expect(page.locator('#toast')).to_contain_text('Select a PNG or JPEG image.')
    assert page.locator('#project-name').inner_text()==original
    assert page.locator('#project-dirty').is_hidden()
    # Modal accelerators cannot open the project picker or close the modal.
    page.locator('.ts-mobile-layers').click();page.locator('.ts-lab-button').click()
    expect(page.locator('#ts-lab-dialog')).to_be_visible()
    page.keyboard.press('Control+s')
    assert page.evaluate('window.headerPickerCalls')==0
    expect(page.locator('#ts-lab-dialog')).to_be_visible();page.keyboard.press('Escape')
    page.locator('.ts-layers-close').click()
    # Actual mode navigation, title draft guard, and exact fixed file positions.
    for i,kind in enumerate(('trazo','scene','story')):
        current='/' if kind=='trazo' else '/'+kind
        next_path=('/scene','/story','/')[i]
        title=page.locator('#project-name' if kind=='trazo' else '#'+kind+'-title')
        assert 'Ctrl+S' in (page.locator('header [data-header-file=save]').get_attribute('title') or '')
        before=title.inner_text() if kind=='trazo' else title.input_value()
        title.fill(long_title)
        assert page.evaluate('document.documentElement.scrollWidth===innerWidth')
        assert page.locator('header [data-header-file="open"]').bounding_box()['x']==722
        assert page.locator('header [data-header-file="save"]').bounding_box()['x']==791
        target=page.locator(f'header nav a[href="{next_path}"]')
        dialogs.clear();decision['accept']=False
        try:target.click(timeout=5000)
        except TimeoutError:pass
        assert 'beforeunload' in dialogs and page.url==BASE+current
        assert (title.inner_text() if kind=='trazo' else title.input_value())==long_title
        # Reverting text even after blur stays consistent with existing route model.
        title.fill(before);title.press('Enter')
        decision['accept']=True
        target.click();page.wait_for_url(BASE+next_path,timeout=30000)
        if next_path=='/':expect(page.locator('#save-project')).to_be_enabled(timeout=30000)
        else:expect(page.locator('header [data-header-file="save"]')).to_be_visible()
        assert page.locator('header nav a[aria-current="page"]').get_attribute('href')==next_path
        records[kind]={'navigationGuard':True,'longTitle':True,'openX':722,'saveX':791,'route':current,'next':next_path}
    assert not errors,errors
    records['sourceDrop']={'invalidTypePreserved':True,'browserFileChooser':True,'modalSaveBlocked':True}
    ctx.close();browser.close()
(OUT/'header-route-receipt.json').write_text(json.dumps(records,indent=2),encoding='utf-8')
print(json.dumps(records,indent=2))
