"""Scene viewer camera UX; run the fixture generator before this real-browser smoke."""
import os
import json,sys
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
OUT=Path(os.environ.get('TRAZO_CAMERA_VIEWER_EVIDENCE',str(ROOT/'.work/camera-viewer')))
sys.path.insert(0,str(ROOT/'tests'))
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE
BASE=os.environ.get('TRAZO_SCENE_TEST_URL','http://127.0.0.1:8996'); EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
def setup(br,w=1366,h=768):
 ctx=br.new_context(viewport={'width':w,'height':h},accept_downloads=True);ctx.add_init_script(SAVE_DOWNLOAD_DOUBLE)
 p=ctx.new_page();errors=[];p.on('pageerror',lambda e: errors.append(str(e)))
 p.goto(BASE+'/scene',wait_until='networkidle');return ctx,p,errors
def open(p,name):
 p.locator('#scene-open-file').set_input_files(str(OUT/(name+'.scene')));expect(p.locator('#scene-banner-text')).to_contain_text('Scene opened',timeout=60000);p.locator('#scene-dismiss').click();p.wait_for_timeout(100)
def click(p,id):p.locator('#'+id).click()
def position(p):return int(p.locator('#scene-timeline-seek').input_value())
def awaitframe(p,f):p.wait_for_function("f=>document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex===String(f)&&!document.querySelector('#scene-timeline-live-canvas').hidden",arg=f,timeout=60000)
def seek(p,f):
 p.locator('#scene-timeline-seek').evaluate('(e,f)=>{e.value=f;e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));}',f);awaitframe(p,f)
def snap(p,name):p.screenshot(path=str(OUT/(name+'.png')))
def rect(p):return p.locator('#scene-camera-viewport').evaluate("(e)=>[e.style.left,e.style.top,e.style.width,e.style.height]")
def save(p,name):
 with p.expect_download(timeout=60000) as ev:p.locator('#scene-save').click()
 target=OUT/(name+'.scene');ev.value.save_as(target);p.wait_for_function("document.querySelector('#scene-save-state').dataset.dirty==='false'")
 if p.locator('#scene-dismiss').is_visible():p.locator('#scene-dismiss').click();p.wait_for_timeout(100)
 return json.loads(target.read_bytes())
def workspace(p):return p.locator('#scene-stage').evaluate("(e)=>({left:e.scrollLeft,top:e.scrollTop,w:document.querySelector('#scene-paper').style.width,h:document.querySelector('#scene-paper').style.height,zoom:document.querySelector('#scene-zoom-value').textContent})")
with sync_playwright() as pw:
 br=pw.chromium.launch(headless=True,executable_path=EDGE,args=['--lang=en-US'])
 ctx,p,errors=setup(br);open(p,'split')
 doc=json.loads((OUT/'split.scene').read_bytes());parts=[c for c in doc['timeline']['clips'] if c['elementId']=='a1'];first,second=[c['clipId'] for c in parts]
 p.locator(f'[data-clip-id="{first}"]').click();first_rect=rect(p);assert position(p)==0
 click(p,'scene-shot-frame');expect(p.locator('#scene-camera-overlay')).to_have_attribute('data-editable','true')
 p.keyboard.press('Delete');assert save(p,'delete-in-shot-edit')==doc
 p.locator(f'[data-clip-id="{second}"]').click();expect(p.locator('#scene-camera-overlay')).to_have_attribute('data-passive','true')
 assert not p.locator('#scene-shot-draft').is_visible() and first_rect!=rect(p) and position(p)==0
 # Verify a temporarily previewed split part cannot win against a later selection.
 click(p,'scene-shot-preview');p.locator(f'[data-clip-id="{first}"]').click()
 p.wait_for_timeout(600);assert p.locator('#scene-timeline-media').is_hidden() and position(p)==0
 p.locator(f'[data-clip-id="{second}"]').click();click(p,'scene-shot-preview');awaitframe(p,194)
 p.keyboard.press('Delete');assert save(p,'delete-in-shot-preview')==doc
 click(p,'scene-shot-preview');assert position(p)==0
 # Edit second split via explicit camera controls only, first part remains byte-exact.
 click(p,'scene-shot-frame');click(p,'scene-shot-full');snap(p,'06-split-adjust')
 revised=save(p,'split-revised');assert {k:v for k,v in revised.items() if k!='camera'}=={k:v for k,v in doc.items() if k!='camera'}
 assert [k for k in doc['camera']['keyframes'] if k['frameIndex']<parts[1]['startFrame']]==[k for k in revised['camera']['keyframes'] if k['frameIndex']<parts[1]['startFrame']]
 assert revised['camera']!=doc['camera']
 click(p,'scene-shot-frame');ctx.close();assert not errors,errors
 # At 900 logical viewport portrait; pan beyond fit then see entire shot, exact restore.
 ctx,p,errors=setup(br,900,768);open(p,'portrait');p.locator('[data-clip-id=a1]').click()
 assert p.locator('#scene-shot-tools').is_visible()
 for _ in range(7):
  if p.locator('#scene-zoom-in').is_enabled():click(p,'scene-zoom-in')
 p.locator('#scene-stage').evaluate("(e)=>{e.scrollLeft=80;e.scrollTop=111}")
 before=workspace(p);assert before['top']>0,before
 click(p,'scene-shot-preview');awaitframe(p,194)
 b=p.locator('#scene-paper').bounding_box();s=p.locator('#scene-stage').bounding_box()
 assert b['x']>=s['x']-1 and b['y']>=s['y']-1 and b['y']+b['height']<=s['y']+s['height']+1,(b,s)
 snap(p,'07-portrait-preview-900')
 click(p,'scene-shot-preview');assert workspace(p)==before and position(p)==0,(before,workspace(p))
 h=p.locator('.scene-workspace-head').bounding_box();g=p.locator('#scene-shot-tools').bounding_box()
 assert g['x']>=h['x'] and g['x']+g['width']<h['x']+h['width'],(h,g)
 assert save(p,'portrait-roundtrip')==json.loads((OUT/'portrait.scene').read_bytes())
 # Legacy manual remains untouched, no passive automation or new behavior.
 open(p,'manual');p.locator('[data-clip-id=a1]').click();assert p.locator('#scene-shot-tools').is_hidden() and p.locator('#scene-camera-overlay').is_hidden()
 click(p,'scene-context-camera');expect(p.locator('#scene-camera-advanced')).to_be_visible()
 click(p,'scene-camera-edit');expect(p.locator('#scene-camera-overlay')).to_be_visible()
 click(p,'scene-camera-edit');expect(p.locator('#scene-camera-overlay')).to_be_hidden()
 assert save(p,'manual-roundtrip')==json.loads((OUT/'manual.scene').read_bytes())
 open(p,'short-tail');click(p,'scene-context-camera');assert p.locator('#scene-overview-toggle').is_disabled();expect(p.locator('#scene-overview-status')).to_contain_text('at least 1.8 s')
 assert save(p,'short-tail-roundtrip')==json.loads((OUT/'short-tail.scene').read_bytes())
 snap(p,'08-overview-insufficient')
 ctx.close();br.close();assert not errors,errors
print('Adversarial PASS: split clip association and stale preview cancellation, 900 portrait fit + exact pan/zoom/playhead restoration, legacy manual unchanged, insufficient final overview explicit; zero page errors')
