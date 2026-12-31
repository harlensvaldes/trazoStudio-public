"""Actual isolated Edge acceptance for native SRT/TXT subtitle editing."""
from pathlib import Path
from io import BytesIO
import base64, hashlib, json, os
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'.work/scene-qa/subtitles-ui';OUT.mkdir(parents=True,exist_ok=True)
BASE=os.environ['TRAZO_SCENE_TEST_URL']
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
SOURCE=ROOT/'.work/public-cactus-generated.trazo'
SRT=b'1\n00:00:00,500 --> 00:00:01,500\nA quiet sky.\n\n2\n00:00:02,000 --> 00:00:03,500\nA new adventure.\nTwo lines.\n'
TXT='Un ciel calme.\nUne nouvelle aventure.\nUne histoire en trac\u00e9s.\n'.encode('utf-8')


def save(page,name):
    with page.expect_download(timeout=60000) as event:page.locator('#scene-save').click()
    p=OUT/(name+'.scene');event.value.save_as(p);return json.loads(p.read_bytes())


def seek(page,frame):
    page.locator('#scene-timeline-seek').evaluate('(el,frame)=>{el.value=frame;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));}',frame)
    page.wait_for_function("n=>document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex===String(n)&&!document.querySelector('#scene-timeline-live-canvas').hidden",arg=frame,timeout=60000)
    return base64.b64decode(page.locator('#scene-timeline-live-canvas').evaluate('el=>el.toDataURL("image/png").split(",")[1]'))


def changed_bbox(a,b):
    return ImageChops.difference(Image.open(BytesIO(a)).convert('RGB'),Image.open(BytesIO(b)).convert('RGB')).getbbox()


with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EDGE,headless=True,args=['--lang=en-US'])
    page=browser.new_page(viewport={'width':1600,'height':1150},accept_downloads=True,locale='en-US')
    errors=[];requests=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None);page.on('request',lambda r:requests.append(r.url))
    page.add_init_script(SAVE_DOWNLOAD_DOUBLE)
    page.goto(BASE+'/scene',wait_until='networkidle');page.locator('#scene-format-width').fill('640');page.locator('#scene-format-height').fill('360');page.locator('#scene-format-form button[type=submit]').click()
    page.locator('#scene-import-file').set_input_files(str(SOURCE));page.wait_for_function("document.querySelector('#scene-banner').dataset.kind==='success'",timeout=60000);page.locator('#scene-timeline-enable').click()
    sub=lambda suffix:page.locator('#scene-subtitles-'+suffix)
    lane=sub('track');file=sub('file');applyImport=sub('import-apply');cueApply=sub('apply')
    assert lane.is_hidden() and page.locator('#scene-timeline-track').evaluate('el=>el.getBoundingClientRect().height')==184
    base=save(page,'legacy');assert 'subtitles' not in base
    page.locator('#scene-timeline-frame').click();old={n:seek(page,n) for n in (15,45,60,105)};page.locator('#scene-timeline-edit').click()
    sub('toggle').click();lane.wait_for(state='visible');sub('controls').wait_for(state='visible');assert lane.is_visible() and sub('controls').is_visible();assert page.locator('#scene-timeline-track').evaluate('el=>el.getBoundingClientRect().height')==220
    file.set_input_files({'name':'test.srt','mimeType':'text/plain','buffer':SRT});sub('import-preview').wait_for(state='visible');assert sub('import-list').locator('li').count()==2 and sub('import-range').is_hidden() and not applyImport.is_disabled()
    assert save(page,'srt-draft')==base
    page.screenshot(path=str(OUT/'srt-import-preview.png'));applyImport.click();model=save(page,'srt-applied');raw=model['subtitles']['cues'];assert [(c['startFrame'],c['endFrame']) for c in raw]==[(15,45),(60,105)] and raw[1]['text']=='A new adventure.\nTwo lines.'
    clean=dict(model);clean.pop('subtitles');assert clean==base
    assert lane.locator('button[data-cue-id]').count()==2
    lane.locator('button[data-cue-id]').first.click();sub('cue-form').wait_for(state='visible');page.wait_for_function("document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex==='15'",timeout=60000)
    now={n:seek(page,n) for n in (15,45,60,105,15)}
    assert now[45]==old[45] and now[105]==old[105]
    box=changed_bbox(old[15],now[15]);box2=changed_bbox(old[60],now[60]);assert box and box2 and box[1]>200 and box[3]<=332 and box2[1]>200 and box2[3]<=332
    assert seek(page,15)==now[15]
    page.screenshot(path=str(OUT/'native-caption.png'));page.locator('#scene-timeline-edit').click()
    # Reject overlapping timing, markup, and overlong text locally, with no mutation.
    sub('end').fill('2.5');assert cueApply.is_disabled() and sub('cue-status').get_attribute('data-invalid')=='true';assert save(page,'overlap-draft')==model
    sub('end').fill('1.75');sub('text').fill('<i>Not allowed</i>');assert cueApply.is_disabled();sub('text').fill('a'*241);assert cueApply.is_disabled();sub('text').fill('The sky opens.');assert not cueApply.is_disabled();cueApply.click();edited=save(page,'edited');assert edited['subtitles']['cues'][0]['endFrame']==53 and edited['subtitles']['cues'][0]['text']=='The sky opens.'
    page.locator('#scene-undo').click();assert save(page,'undo-edit')==model;page.locator('#scene-redo').click();assert save(page,'redo-edit')==edited
    # Export canonical frame-aligned SRT; reimport preview/confirmation does not alter identical data.
    with page.expect_download() as e:sub('export').click()
    exported=OUT/'captions.srt';e.value.save_as(exported);assert 'The sky opens.' in exported.read_text(encoding='utf-8');file.set_input_files(str(exported));sub('import-preview').wait_for(state='visible');assert sub('import-list').locator('li').count()==2 and not applyImport.is_disabled();applyImport.click();assert save(page,'srt-roundtrip')==edited
    # Add a new cue in a free interval; delete and restore by undo.
    seek(page,110);page.locator('#scene-timeline-edit').click();sub('add').click();sub('text').fill('A new scene.');assert not cueApply.is_disabled();cueApply.click();added=save(page,'added');assert len(added['subtitles']['cues'])==3 and added['subtitles']['cues'][-1]['startFrame']==110
    sub('delete').click();assert save(page,'deleted')==edited;page.locator('#scene-undo').click();assert save(page,'undo-delete')==added
    # An invalid file is never applied, and valid TXT requires an explicit estimated range.
    file.set_input_files({'name':'invalid.srt','mimeType':'text/plain','buffer':b'1\n00:00:00,000 --> 00:00:02,000\nOne\n\n2\n00:00:01,000 --> 00:00:03,000\nTwo\n'});sub('import-preview').wait_for(state='visible');assert applyImport.is_disabled() and sub('import-status').get_attribute('data-invalid')=='true';assert save(page,'invalid-srt')==added;sub('import-cancel').click()
    file.set_input_files({'name':'estimated.txt','mimeType':'text/plain','buffer':TXT});sub('import-preview').wait_for(state='visible');assert sub('import-range').is_visible() and 'not speech recognition' in sub('import-estimate').inner_text();sub('import-start').fill('4');sub('import-end').fill('1');assert applyImport.is_disabled();sub('import-start').fill('1');sub('import-end').fill('4');assert not applyImport.is_disabled() and sub('import-list').locator('li').count()==3;assert save(page,'txt-draft')==added
    page.screenshot(path=str(OUT/'txt-estimated-preview.png'));applyImport.click();estimated=save(page,'txt-applied');assert [(c['startFrame'],c['endFrame']) for c in estimated['subtitles']['cues']]==[(30,60),(60,90),(90,120)] and 'trac\u00e9s' in estimated['subtitles']['cues'][2]['text'];without=dict(estimated);without.pop('subtitles');assert without==base
    page.locator('#scene-undo').click();assert save(page,'undo-replace')==added;page.locator('#scene-redo').click();assert save(page,'redo-replace')==estimated
    page.locator('#scene-open-file').set_input_files(str(OUT/'txt-applied.scene'));page.wait_for_function("document.querySelector('#scene-banner-text').textContent.includes('Scene opened')",timeout=60000);assert save(page,'reopened')==estimated
    sub('clear').click();assert save(page,'cleared')==base;page.locator('#scene-undo').click();assert save(page,'undo-clear')==estimated;page.locator('#scene-redo').click();assert save(page,'redo-clear')==base
    if sub('toggle').get_attribute('aria-expanded')=='true':sub('toggle').click()
    assert lane.is_hidden() and page.locator('#scene-timeline-track').evaluate('el=>el.getBoundingClientRect().height')==184
    assert not any('/timeline/frame' in x or '/timeline/video' in x for x in requests),requests
    assert not errors,errors
    receipt={'result':'PASS','defaultCaptionAbsent':True,'nativeCaptionChangedBboxes':[box,box2],'exactInactiveFrames':True,'deterministicSeek':True,'SRTCueFrames':[(c['startFrame'],c['endFrame']) for c in raw],'invalidNoMutation':True,'atomicImportEditUndoRedo':True,'SRTExportRoundtrip':True,'TXTEstimatedExplicitRange':[(c['startFrame'],c['endFrame']) for c in estimated['subtitles']['cues']],'exactSaveReopen':True,'nativePreviewHttpRequests':0,'pageErrors':errors}
    (OUT/'receipt.json').write_text(json.dumps(receipt,indent=2),encoding='utf-8');print(json.dumps(receipt));browser.close()
