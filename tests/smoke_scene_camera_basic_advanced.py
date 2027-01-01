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
def setup(br,w=1600,h=1000):
 ctx=br.new_context(viewport={'width':w,'height':h},accept_downloads=True);ctx.add_init_script(SAVE_DOWNLOAD_DOUBLE)
 p=ctx.new_page();errors=[];p.on('pageerror',lambda e: errors.append(str(e)))
 p.goto(BASE+'/scene',wait_until='networkidle');return ctx,p,errors
def open(p,name):
 p.locator('#scene-open-file').set_input_files(str(OUT/(name+'.scene')));expect(p.locator('#scene-banner-text')).to_contain_text('Scene opened',timeout=60000);p.locator('#scene-dismiss').click();p.wait_for_timeout(100)
def click(p,id):p.locator('#'+id).click()
def snap(p,name):p.screenshot(path=str(OUT/(name+'.png')))
def save(p,name):
 with p.expect_download(timeout=60000) as ev:p.locator('#scene-save').click()
 target=OUT/(name+'.scene');ev.value.save_as(target);p.wait_for_function("document.querySelector('#scene-save-state').dataset.dirty==='false'")
 if p.locator('#scene-dismiss').is_visible():p.locator('#scene-dismiss').click();p.wait_for_timeout(150)
 return json.loads(target.read_bytes())
def track(p,which):return p.locator('#scene-'+which+'-track')
def geometry(p,advanced,subs=False,vis=False):
 camera=track(p,'camera');assert camera.is_visible()==advanced
 label=p.locator('.scene-camera-label');assert label.is_visible()==advanced
 assert p.locator('#scene-timeline-advanced').is_checked()==advanced
 names=['drawing']+(['camera'] if advanced else [])+['audio','music']+(['subtitles'] if subs else [])+(['visibility'] if vis else [])
 # Timeline rows and their panel labels share exact top/bottom edges.
 rows=[]
 for name in names:
  lane=p.locator('#scene-timeline-clips') if name=='drawing' else track(p,name)
  lab=p.locator('.scene-'+name+'-label')
  b=lane.bounding_box();a=lab.bounding_box();assert b and a,(name,b,a)
  assert abs(b['y']-a['y'])<=1.1 and abs(b['height']-a['height'])<=1.1,(name,b,a)
  if rows:assert abs(rows[-1]['y']+rows[-1]['height']-b['y'])<=1.1,(name,rows[-1],b)
  rows.append(b)
 return p.locator('.scene-layout').bounding_box()['height']
def switch(p):
 p.locator('#scene-timeline-advanced').focus();p.keyboard.press('Space');p.wait_for_timeout(180)
with sync_playwright() as pw:
 br=pw.chromium.launch(headless=True,executable_path=EDGE,args=['--lang=en-US'])
 ctx,p,errors=setup(br);open(p,'two-drawings')
 doc=json.loads((OUT/'two-drawings.scene').read_bytes());p.locator('[data-clip-id=a1]').click()
 baseh=geometry(p,False);snap(p,'12-basic-view')
 switch(p);advh=geometry(p,True);assert abs(baseh-advh-36)<1,(baseh,advh);snap(p,'13-advanced-view')
 switch(p);assert geometry(p,False)==baseh
 assert save(p,'basic-advanced-view-only')==doc
 click(p,'scene-context-camera');expect(p.locator('#scene-overview-toggle')).to_be_visible();expect(p.locator('#scene-overview-toggle')).to_be_checked()
 expect(p.locator('#scene-overview-preview')).to_be_visible();click(p,'scene-overview-preview')
 p.wait_for_function("document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex==='299'&&!document.querySelector('#scene-timeline-live-canvas').hidden",timeout=60000)
 snap(p,'14-basic-final-overview');click(p,'scene-timeline-edit')
 assert save(p,'basic-overview-view-only')==doc
 open(p,'captions-exit');doc=json.loads((OUT/'captions-exit.scene').read_bytes());geometry(p,False,subs=True);p.locator('[data-clip-id=a0]').click()
 geometry(p,False,subs=True,vis=True);snap(p,'15-basic-captions-exit')
 switch(p);geometry(p,True,subs=True,vis=True);snap(p,'16-advanced-captions-exit')
 switch(p);geometry(p,False,subs=True,vis=True)
 assert save(p,'basic-advanced-captions-exit-unchanged')==doc
 open(p,'manual');doc=json.loads((OUT/'manual.scene').read_bytes());geometry(p,True);assert p.locator('#scene-shot-tools').is_hidden()
 switch(p);geometry(p,False);switch(p);geometry(p,True)
 assert save(p,'manual-basic-advanced-unchanged')==doc
 assert not errors,errors;ctx.close();br.close()
print('Basic/Advanced PASS, actual rows aligned with caption/exit and preserved doc; camera lane defaults Basic auto / Advanced manual, keyboard switch, manual explicit Basic possible, 36px default viewport reclaimed; Final overview visible and native f299 in Basic; zero JS errors.')
