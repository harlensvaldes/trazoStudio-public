"""Scene time-zoom actual Studio UI acceptance, not mocked timeline.
Run scene-camera-viewer-fixture.cjs then scene-timeline-zoom-fixture.cjs with captions-exit.scene.
The save picker is the existing test-only successful transport.
"""
import base64,hashlib,json,math,os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE
from scene_smoke_http_fixture import scene_post

ROOT=Path(__file__).resolve().parents[1]
OUT=Path(os.environ['TRAZO_TIME_ZOOM_EVIDENCE'])
BASE=os.environ.get('TRAZO_SCENE_TEST_URL','http://127.0.0.1:8998')
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
SOURCE=OUT/'timeline-zoom.scene'
start=json.loads(SOURCE.read_bytes())
N=start['timeline']['durationFrames']
report=[]
def position(p):return int(p.locator('#scene-timeline-seek').input_value())
def state(p):return p.evaluate("""()=>{const t=document.querySelector('#scene-timeline-track'),s=document.querySelector('#scene-timeline-scroll'),r=t.getBoundingClientRect();return {width:r.width,left:r.left,viewport:s.clientWidth,scroll:s.scrollLeft,scrollWidth:s.scrollWidth,top:r.top,ticks:[...document.querySelectorAll('.scene-timeline-tick')].map(e=>[+e.dataset.frame,e.textContent,e.getBoundingClientRect().left-r.left]),dirty:document.querySelector('#scene-save-state').dataset.dirty,undo:document.querySelector('#scene-undo').disabled}}""")
def set_scroll(p,x):
 p.locator('#scene-timeline-scroll').evaluate('(e,x)=>{e.scrollLeft=x}',x)
 p.wait_for_timeout(120)
def assert_fit(p):
 v=state(p)
 assert abs(v['width']-v['viewport'])<=1 and abs(v['scroll'])<=1,v
 assert p.locator('#scene-time-zoom-out').is_disabled()
 expect(p.locator('#scene-time-zoom-fit')).to_have_attribute('aria-pressed','true')
 return v
def click(p,id):p.locator('#'+id).click()
def save(p,name):
 with p.expect_download(timeout=60000) as ev:p.locator('#scene-save').click()
 path=OUT/(name+'.scene');ev.value.save_as(path)
 p.wait_for_function("document.querySelector('#scene-save-state').dataset.dirty==='false'")
 if p.locator('#scene-dismiss').is_visible():p.locator('#scene-dismiss').click();p.wait_for_timeout(100)
 return json.loads(path.read_bytes()),path
def open_fixture(p):
 p.locator('#scene-open-file').set_input_files(str(SOURCE))
 expect(p.locator('#scene-banner-text')).to_contain_text('Scene opened',timeout=60000);p.locator('#scene-dismiss').click()
 p.wait_for_function("!document.querySelector('#scene-time-zoom-in').disabled")
 p.wait_for_timeout(180)
def frame_wait(p,idx):
 p.wait_for_function("""f=>document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex===String(f)&&!document.querySelector('#scene-timeline-live-canvas').hidden""",arg=idx,timeout=60000)
def screen_x(p,frame):
 v=state(p);return v['left']+frame/N*v['width']
def point_ruler(p,frame):
 p.locator('#scene-timeline-ruler').evaluate("e=>e.closest('.scene-track-rack').scrollTop=0")
 p.wait_for_timeout(60)
 b=p.locator('#scene-timeline-ruler').bounding_box()
 x=screen_x(p,frame+.5);y=b['y']+12
 clip=p.locator('#scene-timeline-scroll').bounding_box()
 assert clip['x']<=x<clip['x']+clip['width'] and 0<y<p.viewport_size['height'],(x,y,clip,b)
 return x,y
def native_hash(doc,frame):
 r=scene_post(BASE,'timeline/frame',{'scene':doc,'frameIndex':frame,'profile':'preview'},timeout=120)
 return hashlib.sha256(base64.b64decode(r['data'])).hexdigest()
def compare_geometry(p,doc):
 v=state(p);framecount=doc['timeline']['durationFrames'];checks=[]
 st=p.locator('#scene-timeline-track').bounding_box()
 for selector,frm,dur in [
  *[(f'.scene-timeline-clip[data-element-id="{c["elementId"]}"]',c['startFrame'],c['durationFrames']) for c in doc['timeline']['clips']],
  *[(f'.scene-camera-shot[data-shot-clip="{c["elementId"]}"]',c['startFrame'],c['durationFrames']) for c in doc['timeline']['clips']],
  ('#scene-audio-clip',doc['audio']['tracks']['voice']['startFrame'],doc['audio']['tracks']['voice']['durationFrames']),
  ('#scene-music-clip',doc['audio']['tracks']['music']['startFrame'],doc['audio']['tracks']['music']['durationFrames']),
  ('#scene-subtitles-track button',0,90),
  ('#scene-visibility-track button[data-phase="hold"]',90,10),
  ('#scene-visibility-track button[data-phase="exit"]',100,20)]:
  node=p.locator(selector).first;assert node.count(),selector;box=node.bounding_box();assert box,selector
  dx=abs(box['x']-st['x']-frm/framecount*st['width']);dw=abs(box['width']-dur/framecount*st['width'])
  assert dx<=1.1 and dw<=1.1,(selector,box,frm,dur,st,dx,dw);checks.append(max(dx,dw))
 for f,_label,x in v['ticks']:assert abs(x-f/framecount*v['width'])<.15,(f,x,v)
 assert len(v['ticks'])<=math.ceil((v['viewport']+192)/72)+4
 return max(checks)
def drag_clip(p,selector,delta_frames):
 node=p.locator(selector);node.scroll_into_view_if_needed();p.wait_for_timeout(80)
 b=node.bounding_box();vp=p.locator('#scene-timeline-scroll').bounding_box();rack=p.locator('.scene-track-rack').bounding_box()
 left=max(b['x']+8,vp['x']+12);right=min(b['x']+b['width']-8,vp['x']+vp['width']-12)
 top=max(b['y']+5,rack['y']+24);bottom=min(b['y']+b['height']-5,rack['y']+rack['height']-3)
 assert left<right and top<bottom,(selector,b,vp,rack)
 v=state(p);dx=delta_frames*v['width']/N;x=(left+right)/2;y=(top+bottom)/2
 if x+dx>=vp['x']+vp['width']-5:x=left
 assert vp['x']+5<x+dx<vp['x']+vp['width']-5,(selector,x,dx,vp)
 p.mouse.move(x,y);p.mouse.down()
 assert p.locator('#scene-time-zoom-in').is_disabled()
 p.mouse.move(x+dx,y,steps=6);p.mouse.up();p.wait_for_timeout(80)

with sync_playwright() as pw:
 br=pw.chromium.launch(headless=True,executable_path=EDGE,args=['--lang=en-US'])
 for w,h in [(1366,768),(900,768),(1920,1080)]:
  ctx=br.new_context(viewport={'width':w,'height':h},accept_downloads=True);ctx.add_init_script(SAVE_DOWNLOAD_DOUBLE)
  p=ctx.new_page();errors=[];p.on('pageerror',lambda e: errors.append(str(e)))
  p.goto(BASE+'/scene',wait_until='networkidle');open_fixture(p)
  initial=assert_fit(p);assert initial['dirty']=='false' and initial['undo']
  p.locator('.scene-timeline-clip[data-element-id=a0]').click()
  p.locator('#scene-timeline-advanced').focus();p.keyboard.press('Space');p.wait_for_timeout(100)
  assert p.locator('#scene-camera-track').is_visible()
  initial=assert_fit(p);maxerr=compare_geometry(p,start)
  x,y=point_ruler(p,45);p.mouse.move(x,y);p.mouse.down()
  assert p.locator('#scene-time-zoom-in').is_disabled()
  p.mouse.up();frame_wait(p,45);assert position(p)==45
  before=p.locator('#scene-timeline-live-canvas').evaluate('e=>e.toDataURL("image/png")')
  native_before=native_hash(start,45) if w==1366 else None
  p.screenshot(path=str(OUT/f'{w}-fit.png'))
  # Keyboard button activation and anchor invariant on normal zoom.
  pre=state(p);target_x=screen_x(p,45)
  p.locator('#scene-time-zoom-in').focus();p.keyboard.press('Space');p.wait_for_timeout(100)
  post=state(p);assert post['width']>pre['width'] and position(p)==45
  assert abs(screen_x(p,45)-target_x)<=1.2,(pre,post,screen_x(p,45),target_x)
  assert p.locator('#scene-timeline-live-canvas').evaluate('e=>e.toDataURL("image/png")')==before
  for _ in range(12):
   if p.locator('#scene-time-zoom-in').is_disabled():break
   click(p,'scene-time-zoom-in');p.wait_for_timeout(70)
  high=state(p);assert abs(high['width']/N-20)<.01 and position(p)==45,high
  assert p.locator('#scene-time-zoom-in').is_disabled()
  assert p.locator('#scene-time-zoom-out').is_enabled()
  # Scroll to exact 90-second-frame boundary and scrub at arbitrary zoom.
  set_scroll(p,high['width']*90/N-high['viewport']*.22)
  maxerr=max(maxerr,compare_geometry(p,start))
  if w==1366:p.screenshot(path=str(OUT/f'{w}-zoom.png'))
  x,y=point_ruler(p,97);p.mouse.move(x,y);p.mouse.down();assert p.locator('#scene-time-zoom-out').is_disabled()
  x2,y2=point_ruler(p,101);p.mouse.move(x2,y2,steps=5);p.mouse.up();frame_wait(p,101);assert position(p)==101
  click(p,'scene-timeline-edit');assert position(p)==101
  maxerr=max(maxerr,compare_geometry(p,start))
  # Workspace navigation has independent controls and never changes temporal scale.
  v=state(p);click(p,'scene-zoom-in');assert abs(state(p)['width']-v['width'])<.01
  click(p,'scene-zoom-fit');assert abs(state(p)['width']-v['width'])<.01
  stable=state(p);assert stable['dirty']=='false' and stable['undo']
  saved,path=save(p,f'{w}-view-only');assert saved==start
  assert path.read_bytes()==SOURCE.read_bytes(),(len(path.read_bytes()),len(SOURCE.read_bytes()))
  if native_before:
   native_after=native_hash(saved,45);assert native_before==native_after
  if w!=1366:p.screenshot(path=str(OUT/f'{w}-zoom.png'))
  # Fit all resets visible scroll, not playhead or the project.
  click(p,'scene-time-zoom-fit');p.wait_for_timeout(120);assert_fit(p);assert position(p)==101
  assert state(p)['dirty']=='false' and state(p)['undo']
  # Collapse/expand, reselect advanced and verify exact Fit remains.
  click(p,'scene-timeline-toggle');assert p.locator('#scene-timeline-zoom').is_hidden()
  click(p,'scene-timeline-toggle');p.wait_for_timeout(120);assert_fit(p)
  if w==1366:
   # Pending wheel transaction locks the time-zoom controls; Esc rolls back.
   p.locator('.scene-timeline-clip[data-element-id=a0]').click()
   p.locator('#scene-zoom-fit').click()
   b=p.locator('#scene-canvas').bounding_box()
   blocked=p.evaluate("""([x,y])=>{document.querySelector('#scene-canvas').dispatchEvent(new WheelEvent('wheel',{deltaY:-40,clientX:x,clientY:y,bubbles:true,cancelable:true}));return document.querySelector('#scene-time-zoom-in').disabled}""",[b['x']+b['width']*.25,b['y']+b['height']*.5])
   assert blocked;p.keyboard.press('Escape');p.wait_for_timeout(220)
   assert state(p)['dirty']=='false' and p.locator('#scene-time-zoom-in').is_enabled()
   # Genuine drawing and audio drag while zoomed; durations/assets intact.
   for _ in range(12):
    if p.locator('#scene-time-zoom-in').is_disabled():break
    click(p,'scene-time-zoom-in');p.wait_for_timeout(70)
   set_scroll(p,105*20-160)
   drag_clip(p,'.scene-timeline-clip[data-element-id=a1]',7)
   moved,_=save(p,'drawing-drag');c=next(c for c in moved['timeline']['clips'] if c['elementId']=='a1')
   assert c['startFrame']==112 and c['durationFrames']==90,c
   assert {k:v for k,v in moved.items() if k not in ('timeline','camera')}=={k:v for k,v in start.items() if k not in ('timeline','camera')}
   assert moved['timeline']['durationFrames']==N
   p.keyboard.press('Control+z')
   undone,_=save(p,'drawing-undo');assert undone==start
   set_scroll(p,40*20-140);drag_clip(p,'#scene-audio-clip',4)
   voice,_=save(p,'voice-drag')
   assert voice['audio']['tracks']['voice']['startFrame']==44
   assert {k:v for k,v in voice.items() if k!='audio'}=={k:v for k,v in start.items() if k!='audio'}
   assert voice['audio']['tracks']['music']==start['audio']['tracks']['music']
   assert {k:v for k,v in voice['audio']['tracks']['voice'].items() if k!='startFrame'}=={k:v for k,v in start['audio']['tracks']['voice'].items() if k!='startFrame'}
   set_scroll(p,150*20-100);drag_clip(p,'#scene-music-clip',5)
   music,_=save(p,'music-drag')
   assert music['audio']['tracks']['music']['startFrame']==155
   assert music['audio']['tracks']['voice']==voice['audio']['tracks']['voice']
   assert {k:v for k,v in music.items() if k!='audio'}=={k:v for k,v in start.items() if k!='audio'}
   p.keyboard.press('Control+z');p.keyboard.press('Control+z');undo,_=save(p,'audio-undo');assert undo==start
   # View resize while zoomed preserves an absolute view scale.
   p.set_viewport_size({'width':1100,'height':768});p.wait_for_timeout(200)
   assert abs(state(p)['width']/N-20)<.01
   click(p,'scene-time-zoom-fit');assert_fit(p)
  assert not errors,errors
  report.append({'viewport':[w,h],'maxLaneErrorPx':maxerr,'fitWidth':initial['width'],'maxWidth':high['width'],'frameScrub':101,'viewOnlyByteIdentical':True,'nativePreviewSha256':native_before,'errors':errors})
  ctx.close()
 br.close()
(OUT/'browser-receipt.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report))
