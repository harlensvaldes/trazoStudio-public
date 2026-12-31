"""Actual isolated Edge smoke for native Hold/Exit, with editable Illustration."""
from pathlib import Path
import hashlib
import json
import os
from playwright.sync_api import sync_playwright
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'.work/scene-qa/exit-ui'
OUT.mkdir(parents=True,exist_ok=True)
BASE=os.environ['TRAZO_SCENE_TEST_URL']
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
SOURCE=ROOT/'.work/public-cactus-generated.trazo'


def save(page,name):
    with page.expect_download(timeout=60000) as event:page.locator('#scene-save').click()
    p=OUT/(name+'.scene');event.value.save_as(p);return json.loads(p.read_bytes())


def seek(page,frame):
    page.locator('#scene-timeline-seek').evaluate('(el,frame)=>{el.value=frame;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));}',frame)
    page.wait_for_function("n=>document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex===String(n)&&!document.querySelector('#scene-timeline-live-canvas').hidden",arg=frame,timeout=60000)
    return hashlib.sha256(page.locator('#scene-timeline-live-canvas').evaluate('el=>el.toDataURL()').encode()).hexdigest()


with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EDGE,headless=True,args=['--lang=en-US'])
    page=browser.new_page(viewport={'width':1500,'height':1000},accept_downloads=True,locale='en-US')
    errors=[];requests=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    page.on('request',lambda r:requests.append(r.url))
    page.add_init_script(SAVE_DOWNLOAD_DOUBLE)
    page.goto(BASE+'/scene',wait_until='networkidle')
    page.locator('#scene-format-width').fill('640');page.locator('#scene-format-height').fill('360');page.locator('#scene-format-form button[type=submit]').click()
    page.locator('#scene-import-file').set_input_files(str(SOURCE))
    page.wait_for_function("document.querySelector('#scene-banner').dataset.kind==='success'",timeout=60000)
    mode=page.locator('#scene-element-exit');hold=page.locator('#scene-exit-hold');duration=page.locator('#scene-exit-duration');apply=page.locator('#scene-exit-apply');note=page.locator('#scene-exit-note');lane=page.locator('#scene-visibility-track')
    assert mode.input_value()=='stay' and apply.is_disabled() and lane.is_hidden()
    base=save(page,'base');assert 'exit' not in base['elements'][0] and 'timeline' not in base
    mode.select_option('fade');hold.fill('3');duration.fill('2')
    assert 'Create the timeline' in note.inner_text() and not apply.is_disabled()
    assert save(page,'draft-not-applied')==base
    apply.click();premodel=save(page,'configured-before-timeline');assert premodel['elements'][0]['exit']=={'mode':'fade','holdFrames':90,'durationFrames':60}
    page.locator('#scene-timeline-enable').click();assert 'including configured holds and exits' in page.locator('#scene-banner-text').inner_text();model=save(page,'enabled');clip=model['timeline']['clips'][0];final=clip['startFrame']+clip['durationFrames'];hs=final;he=hs+90;ee=he+60
    assert model['timeline']['durationFrames']==ee
    assert lane.is_visible() and lane.locator('[data-phase=hold]').get_attribute('data-start-frame')==str(hs)
    assert lane.locator('[data-phase=hold]').get_attribute('data-end-frame')==str(he) and lane.locator('[data-phase=exit]').get_attribute('data-end-frame')==str(ee)
    assert page.locator('#scene-timeline-track').evaluate('el=>el.getBoundingClientRect().height')==214
    assert page.locator('#scene-camera-track').evaluate('el=>el.getBoundingClientRect().height')==36
    page.locator('#scene-context-element').click()
    # Draft and overflow rejection are non-mutating and undoable configuration is a single change.
    hold.fill('600');assert apply.is_disabled() and 'Increase Scene (s)' in note.inner_text();assert save(page,'overflow-draft')==model
    hold.fill('3');assert apply.is_disabled()
    # Native local frame examination, including reverse seek, not MP4/frame HTTP.
    page.locator('#scene-timeline-frame').click()
    settled=seek(page,hs);late=seek(page,he-1);first=seek(page,he);middle=seek(page,he+30);end=seek(page,ee-1);reverse=seek(page,he+30)
    assert settled==late==first and middle!=settled and end!=middle and reverse==middle
    lane.locator('[data-phase=hold]').click();page.wait_for_function(f"Number(document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex)>={hs} && Number(document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex)<{he}")
    seek(page,he+30);mode.scroll_into_view_if_needed();page.screenshot(path=str(OUT/'fade-mid.png'))
    page.locator('#scene-timeline-edit').click()
    # Stay visible removes the optional property; old layout and appearance preserved.
    mode.select_option('stay');apply.click();stayed=save(page,'stay');assert 'exit' not in stayed['elements'][0] and stayed['timeline']==model['timeline'];assert lane.is_hidden()
    page.locator('#scene-undo').click();assert mode.input_value()=='fade' and save(page,'undo')==model
    page.locator('#scene-redo').click();assert mode.input_value()=='stay' and save(page,'redo')==stayed
    page.locator('#scene-undo').click()
    # Instant fixes the duration to one frame and does not change hold or any clip.
    mode.select_option('instant');assert duration.is_disabled();apply.click();instant=save(page,'instant');assert instant['elements'][0]['exit']=={'mode':'instant','holdFrames':90,'durationFrames':1} and instant['timeline']==model['timeline']
    page.locator('#scene-timeline-frame').click();assert seek(page,he-1)!=seek(page,he);page.locator('#scene-timeline-edit').click()
    # Saved bytes remain exact on reopen, preview is transient.
    page.locator('#scene-open-file').set_input_files(str(OUT/'instant.scene'));page.wait_for_function("document.querySelector('#scene-banner-text').textContent.includes('Scene opened')",timeout=60000)
    page.locator('#scene-timeline-clips button').first.click();assert mode.input_value()=='instant' and save(page,'reopened')==instant
    # B2 Draw remains splittable with an Exit. Hold starts only after final part.
    page.locator('#scene-timeline-upgrade').click();page.locator('#scene-timeline-split').click();page.locator('#scene-timeline-split-count').fill('7');page.locator('#scene-timeline-split-duration').fill('1.5');page.locator('#scene-timeline-split-apply').click()
    split=save(page,'split');assert len(split['timeline']['clips'])==2 and split['elements'][0]['exit']==instant['elements'][0]['exit']
    assert lane.locator('[data-phase=hold]').get_attribute('data-start-frame')==str(final)
    # Duplicate introduces its own clip/lifecycle; source clip and other data unchanged.
    page.locator('#scene-context-element').click();page.locator('#scene-duplicate').click();assert 'scene duration is now' in page.locator('#scene-banner-text').inner_text();dup=save(page,'duplicate');assert len(dup['elements'])==2 and dup['elements'][1]['exit']==split['elements'][0]['exit']
    assert dup['timeline']['clips'][:2]==split['timeline']['clips'] and dup['timeline']['durationFrames']>split['timeline']['durationFrames']
    assert dup['assets']==split['assets']
    mode.scroll_into_view_if_needed();page.screenshot(path=str(OUT/'duplicate-visibility.png'))
    assert not any('/timeline/frame' in x or '/timeline/video' in x for x in requests)
    assert not errors,errors
    receipt={'result':'PASS','defaultExitAbsent':True,'preTimelineConfiguration':True,'timelineSeedExtended':model['timeline']['durationFrames'],'holdFrames':[hs,he],'exitFrames':[he,ee],'frameHashes':{'settled':settled,'midExit':middle,'endExit':end},'overflowDraftRejectedWithoutMutation':True,'undoRedo':True,'instantOneFrame':True,'exactSaveReopen':True,'splitPreservedExit':True,'duplicatePreservedExistingClips':True,'nativePreviewHttpRequests':0,'pageErrors':errors}
    (OUT/'receipt.json').write_text(json.dumps(receipt,indent=2),encoding='utf-8');print(json.dumps(receipt));browser.close()
