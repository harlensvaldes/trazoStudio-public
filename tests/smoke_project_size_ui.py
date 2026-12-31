"""Real Studio capacity indicators, pending audio projection, unused asset removal and undo."""
from pathlib import Path
import json,os,struct,wave,hashlib
from playwright.sync_api import sync_playwright
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'.work'/'artist005-size-ui';OUT.mkdir(parents=True,exist_ok=True)
BASE=os.environ['TRAZO_SCENE_TEST_URL']
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
SOURCE=Path(os.environ.get('TRAZO_ARTIST_SOURCE',str(ROOT/'.work/public-cactus-generated.trazo')))
WAV=OUT/'owned-pulse.wav';raw=b''.join(struct.pack('<hh',v,-v) for i in range(6*48000) for v in [140 if i%80<40 else -140])
with wave.open(str(WAV),'wb') as f:f.setnchannels(2);f.setsampwidth(2);f.setframerate(48000);f.writeframes(raw)
def save(page,kind,name):
    with page.expect_download(timeout=60000) as ev:page.locator('#'+kind+'-save').click()
    dest=OUT/(name+'.'+kind);ev.value.save_as(dest);data=dest.read_bytes()
    used=int(page.locator('#'+kind+'-size-status').get_attribute('data-used-bytes'))
    assert used==len(data),(used,len(data))
    assert page.locator('#'+kind+'-size-status').get_attribute('data-limit-bytes')==str(64*1024*1024)
    return json.loads(data),dest,used
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=EDGE,args=['--lang=en-US'])
    ctx=browser.new_context(viewport={'width':1366,'height':768},accept_downloads=True,locale='en-US');ctx.add_init_script(SAVE_DOWNLOAD_DOUBLE)
    page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(BASE+'/scene',wait_until='networkidle')
    empty,_,empty_size=save(page,'scene','empty')
    page.locator('#scene-import-file').set_input_files(str(SOURCE));page.wait_for_function("document.querySelector('#scene-banner-text').textContent.includes('Illustration added')",timeout=90000)
    assert page.locator('.scene-unused-asset-remove').count()==0
    page.locator('#scene-timeline-enable').click();base,_,base_size=save(page,'scene','with-illustration');assert base_size>empty_size
    page.locator('#scene-context-audio').click();page.locator('#scene-audio-file').set_input_files(str(WAV));plan=page.locator('#scene-audio-plan')
    page.wait_for_function("document.querySelector('#scene-audio-plan').dataset.projectedFits==='true'",timeout=90000)
    projected=int(plan.get_attribute('data-projected-bytes'));assert projected>base_size
    assert 'Project after import:' in plan.inner_text() and 'complete audio source stays embedded' in plan.inner_text() and '1 s of source remains unused' in plan.inner_text()
    assert save(page,'scene','pending-no-mutation')[0]==base
    page.screenshot(path=str(OUT/'audio-size-projection.png'));page.locator('#scene-audio-apply').click()
    with_audio,_,audio_size=save(page,'scene','audio-imported');assert audio_size==projected
    source=with_audio['audio']['tracks']['voice']['source'];assert source['digest']==hashlib.sha256(raw).hexdigest()
    page.locator('#scene-audio-edit').click();page.locator('#scene-audio-trim').fill('1');page.locator('#scene-audio-duration').fill('2')
    page.wait_for_function("document.querySelector('#scene-audio-plan').dataset.projectedFits==='true'")
    revised=int(plan.get_attribute('data-projected-bytes'));assert abs(revised-audio_size)<64
    page.locator('#scene-audio-apply').click();trimmed,scene_path,trimmed_size=save(page,'scene','trimmed')
    assert trimmed_size==revised and trimmed['audio']['tracks']['voice']['source']==source
    page.locator('#scene-layers button').first.click();page.wait_for_function("document.querySelector('#scene-context-element').getAttribute('aria-selected')==='true'")
    page.locator('#scene-remove').click();unused,_,unused_size=save(page,'scene','unused');assert not unused['elements'] and len(unused['assets'])==1 and unused['audio']==trimmed['audio']
    remove=page.locator('.scene-unused-asset-remove');assert remove.count()==1 and remove.is_visible()
    page.screenshot(path=str(OUT/'unused-remove.png'));remove.click();removed,_,removed_size=save(page,'scene','removed')
    assert not removed['assets'] and not removed['elements'] and removed_size<unused_size and removed['audio']==trimmed['audio']
    page.locator('#scene-undo').click();assert save(page,'scene','undo-unused')[0]==unused
    page.locator('#scene-undo').click();assert save(page,'scene','undo-element')[0]==trimmed and page.locator('.scene-unused-asset-remove').count()==0
    page.locator('#scene-redo').click();page.locator('#scene-redo').click();assert save(page,'scene','redo-both')[0]==removed
    page.locator('#scene-open-file').set_input_files(str(scene_path));page.wait_for_function("document.querySelector('#scene-banner-text').textContent.includes('Scene opened')",timeout=90000)
    assert save(page,'scene','reopened')[0]==trimmed
    page.get_by_role('link',name='Story',exact=True).click();page.wait_for_load_state('networkidle');story0,_,story0_size=save(page,'story','empty-story')
    page.locator('#story-import-file').set_input_files(str(scene_path));page.wait_for_function("document.querySelector('#story-scene-count').textContent.trim()==='1'",timeout=90000)
    story,story_path,story_size=save(page,'story','with-scene');assert story['scenes'][0]['scene']==trimmed and story_size>story0_size
    page.screenshot(path=str(OUT/'story-size.png'));page.locator('#story-remove').click();assert save(page,'story','story-removed')[0]==story0
    page.locator('#story-undo').click();assert save(page,'story','story-undo')[0]==story
    assert not errors,errors
    result={'status':'PASS','sceneBytes':{'empty':empty_size,'illustration':base_size,'audioProjection':projected,'audioActual':audio_size,'trimmed':trimmed_size,'unused':unused_size,'cleaned':removed_size},'storyBytes':story_size,'exactBudgetMatchesSavedBytes':True,'audioTrimPreservesFullSource':True,'unusedRemovalUndoRedoExact':True,'pageErrors':errors}
    (OUT/'receipt.json').write_text(json.dumps(result,indent=2),encoding='utf-8');print(json.dumps(result))
    ctx.close();browser.close()
