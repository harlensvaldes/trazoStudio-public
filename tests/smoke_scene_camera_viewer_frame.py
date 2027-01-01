"""Scene viewer camera UX; run the fixture generator before this real-browser smoke."""
import os
import json,sys,hashlib,time
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
OUT=Path(os.environ.get('TRAZO_CAMERA_VIEWER_EVIDENCE',str(ROOT/'.work/camera-viewer')))
sys.path.insert(0,str(ROOT/'tests'))
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE
from scene_smoke_http_fixture import scene_post
from PIL import Image,ImageChops,ImageStat
from io import BytesIO
import base64
BASE=os.environ.get('TRAZO_SCENE_TEST_URL','http://127.0.0.1:8996')
SOURCE=OUT/'two-drawings.scene'
start=json.loads(SOURCE.read_bytes())
def without_camera(d):return {k:v for k,v in d.items() if k!='camera'}
with sync_playwright() as pw:
 br=pw.chromium.launch(headless=True,executable_path=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'),args=['--lang=en-US'])
 ctx=br.new_context(viewport={'width':1366,'height':768},accept_downloads=True);ctx.add_init_script(SAVE_DOWNLOAD_DOUBLE)
 p=ctx.new_page();errors=[];p.on('pageerror',lambda e: errors.append(str(e)))
 p.goto(BASE+'/scene',wait_until='networkidle')
 def open_scene(path):
  p.locator('#scene-open-file').set_input_files(str(path));expect(p.locator('#scene-banner-text')).to_contain_text('Scene opened',timeout=60000)
  p.locator('#scene-dismiss').click()
 def save(name):
  with p.expect_download(timeout=60000) as ev:p.locator('#scene-save').click()
  target=OUT/(name+'.scene');ev.value.save_as(target)
  p.wait_for_function("document.querySelector('#scene-save-state').dataset.dirty==='false'")
  if p.locator('#scene-dismiss').is_visible():p.locator('#scene-dismiss').click();p.wait_for_timeout(120)
  return json.loads(target.read_bytes())
 def screenshot(name):p.screenshot(path=str(OUT/(name+'.png')))
 def click(id):p.locator('#'+id).click()
 def pos():return int(p.locator('#scene-timeline-seek').input_value())
 def frame_rect():return p.locator('#scene-camera-viewport').evaluate("(e)=>[e.style.left,e.style.top,e.style.width,e.style.height]")
 def awaitframe(index):
  p.wait_for_function("f=>document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex===String(f)&&!document.querySelector('#scene-timeline-live-canvas').hidden",arg=index,timeout=60000)
 def seek(index):
  p.locator('#scene-timeline-seek').evaluate('(e,f)=>{e.value=f;e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));}',index);awaitframe(index)
 def pane_state():
  return p.locator('#scene-stage').evaluate("(e)=>({left:e.scrollLeft,top:e.scrollTop,w:document.querySelector('#scene-paper').style.width,h:document.querySelector('#scene-paper').style.height,zoom:document.querySelector('#scene-zoom-value').textContent})")
 open_scene(SOURCE)
 seek(40);click('scene-timeline-edit');assert pos()==40
 p.locator('[data-clip-id=a1]').click();assert pos()==40
 expect(p.locator('#scene-camera-overlay')).to_have_attribute('data-passive','true')
 expect(p.locator('#scene-camera-overlay')).to_be_visible()
 assert p.locator('#scene-camera-viewport').evaluate("e=>getComputedStyle(e).pointerEvents")=='none'
 assert p.locator('#scene-camera-overlay').evaluate("e=>getComputedStyle(e).pointerEvents")=='none'
 assert p.locator('#scene-context-clip').get_attribute('aria-selected')=='true'
 screenshot('03-after-select')
 rect=frame_rect()
 click('scene-zoom-in');assert frame_rect()==rect
 assert pos()==40
 assert save('view-only')==start
 workspace=pane_state()
 click('scene-shot-preview');awaitframe(194);assert pos()==194
 expect(p.locator('#scene-shot-preview')).to_have_text('Back to canvas')
 assert not p.locator('#scene-camera-overlay').is_visible()
 assert p.locator('#scene-zoom-in').is_disabled()
 b=p.locator('#scene-paper').bounding_box();s=p.locator('#scene-stage').bounding_box();assert b['y']>=s['y'] and b['y']+b['height']<=s['y']+s['height']+1,(b,s)
 screenshot('04-shot-preview')
 data=p.locator('#scene-timeline-live-canvas').evaluate('(e)=>e.toDataURL("image/png").split(",")[1]')
 browser=Image.open(BytesIO(base64.b64decode(data))).convert('RGB')
 result=scene_post(BASE,'timeline/frame',{'scene':start,'frameIndex':194,'profile':'preview' if browser.size==(640,360) else 'full'},timeout=120)
 native=Image.open(BytesIO(base64.b64decode(result['data']))).convert('RGB')
 if browser.size!=native.size:
  raise AssertionError((browser.size,native.size))
 mae=max(ImageStat.Stat(ImageChops.difference(browser,native)).mean);assert mae<3,mae
 click('scene-shot-preview');assert pos()==40 and pane_state()==workspace
 assert p.locator('[data-clip-id=a1]').get_attribute('aria-pressed')=='true'
 expect(p.locator('#scene-camera-overlay')).to_have_attribute('data-passive','true')
 assert save('preview-return')==start
 # fit workspace and adjust deliberately, not on selecting.
 click('scene-zoom-fit');click('scene-shot-frame');assert pos()==40
 expect(p.locator('#scene-camera-overlay')).to_have_attribute('data-editable','true')
 screenshot('05-after-adjust')
 h=p.locator('.scene-camera-handle[data-corner=se]').bounding_box();assert h
 x=h['x']+h['width']/2;y=h['y']+h['height']/2
 p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+13,y+8,steps=6);p.mouse.up()
 expect(p.locator('#scene-banner-text')).to_contain_text('Viewer frame updated')
 adjusted=save('Camera-viewer-frame-10s')
 assert without_camera(adjusted)==without_camera(start)
 assert adjusted['camera']['keyframes'][:2]==start['camera']['keyframes'][:2]
 assert adjusted['camera']['keyframes'][2:4]!=start['camera']['keyframes'][2:4]
 assert adjusted['camera']['keyframes'][4:]==start['camera']['keyframes'][4:]
 assert pos()==40
 click('scene-shot-frame')
 expect(p.locator('#scene-camera-overlay')).to_have_attribute('data-passive','true')
 # Change viewport only; object movement is not swallowed by passive frame.
 old=frame_rect();box=p.locator('#scene-canvas').bounding_box();x=box['x']+box['width']*.75;y=box['y']+box['height']*.5
 p.mouse.move(x,y);p.mouse.down();p.mouse.move(x-13,y,steps=5);p.mouse.up()
 moved=save('object-move');assert moved['elements']!=adjusted['elements'];assert moved['timeline']==adjusted['timeline']
 p.keyboard.press('Control+z');assert save('object-undo')==adjusted
 p.keyboard.press('Control+z');assert save('camera-undo')==start
 p.keyboard.press('Control+y');assert save('camera-redo')==adjusted
 open_scene(OUT/'Camera-viewer-frame-10s.scene');assert save('camera-reopen')==adjusted
 # Native 10 second demonstration through actual Export action.
 with p.expect_download(timeout=240000) as ev: click('scene-timeline-export')
 ev.value.save_as(OUT/'Camera-viewer-frame-smoke-10s.mp4')
 expect(p.locator('#scene-banner-text')).to_contain_text('Scene MP4 generated by Headless',timeout=60000)
 print(json.dumps({'previewFrame':194,'browserNativeMAE':mae,'noMutationSelectZoomPreview':True,'pureCameraDrag':True,'objectGesturePasses':True,'undoRedoReopen':True,'errors':errors}))
 assert not errors,errors
 ctx.close();br.close()
