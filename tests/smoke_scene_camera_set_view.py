"""Scene viewer camera UX; run the fixture generator before this real-browser smoke."""
import os
import json,sys,math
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
def snap(p,name):p.screenshot(path=str(OUT/(name+'.png')))
def save(p,name):
 with p.expect_download(timeout=60000) as ev:p.locator('#scene-save').click()
 target=OUT/(name+'.scene');ev.value.save_as(target);p.wait_for_function("document.querySelector('#scene-save-state').dataset.dirty==='false'")
 if p.locator('#scene-dismiss').is_visible():p.locator('#scene-dismiss').click();p.wait_for_timeout(150)
 return json.loads(target.read_bytes())
def workspace(p):return p.locator('#scene-stage').evaluate("(e)=>({left:e.scrollLeft,top:e.scrollTop,w:document.querySelector('#scene-paper').style.width,h:document.querySelector('#scene-paper').style.height,zoom:document.querySelector('#scene-zoom-value').textContent})")
def expected(p):
 # Independent measurement of viewport and displayed paper. Native Camera
 # has normalized limits 1..8; crop retains output aspect at any viewport ratio.
 geo=p.locator('#scene-stage').evaluate("""s=>{const r=s.getBoundingClientRect(),b=document.querySelector('#scene-paper').getBoundingClientRect(),pad=getComputedStyle(document.querySelector('#scene-scroll-space'));return {stage:{x:r.x+s.clientLeft,y:r.y+s.clientTop,w:s.clientWidth,h:s.clientHeight},paper:{x:b.x,y:b.y,w:b.width,h:b.height},pad:[pad.paddingLeft,pad.paddingRight,pad.paddingTop,pad.paddingBottom].map(parseFloat),fit:document.querySelector('#scene-fit').dataset.mode==='fit'}}""")
 if geo['fit']:return {'centerX':.5,'centerY':.5,'zoom':1},False
 a,b=geo['stage'],geo['paper'];l,r,t,bot=geo['pad'];w=a['w']-l-r;h=a['h']-t-bot
 cx=(a['x']+l+w/2-b['x'])/b['w'];cy=(a['y']+t+h/2-b['y'])/b['h'];z=max(1,b['w']/w,b['h']/h)
 zz=min(8,z);half=.5/zz;xx=max(half,min(1-half,cx));yy=max(half,min(1-half,cy))
 return {'centerX':xx,'centerY':yy,'zoom':zz},any(abs(x-y)>1e-8 for x,y in [(cx,xx),(cy,yy),(z,zz)])
def no_cam(d):return {k:v for k,v in d.items() if k!='camera'}
def equal_pose(a,b,tol=1e-7):return all(abs(a[k]-b[k])<tol for k in ('centerX','centerY','zoom'))
def guide_pose(p):
 r=p.locator('#scene-camera-capture-guide').evaluate("(e)=>[e.style.left,e.style.top,e.style.width,e.style.height].map(v=>parseFloat(v)/100)")
 return {'centerX':r[0]+r[2]/2,'centerY':r[1]+r[3]/2,'zoom':1/r[2]},r
def select(p,id):p.locator(f'[data-clip-id="{id}"]').click()
def pan_center(p,x,y):
 p.locator('#scene-stage').evaluate("""(s,v)=>{const r=s.getBoundingClientRect(),b=document.querySelector('#scene-paper').getBoundingClientRect();s.scrollLeft+=b.x+b.width*v[0]-r.x-s.clientLeft-s.clientWidth/2;s.scrollTop+=b.y+b.height*v[1]-r.y-s.clientTop-s.clientHeight/2;}""",[x,y])
 p.wait_for_timeout(100)
def verify_capture(p,original,clip,expected_pose,name):
 idx=[clip['startFrame'],clip['startFrame']+clip['durationFrames']-1];d=save(p,name)
 assert no_cam(d)==no_cam(original)
 for before,after in zip(original['camera']['keyframes'],d['camera']['keyframes']):
  if after['frameIndex'] not in idx:assert before==after,(before,after)
  else:
   assert equal_pose(after,expected_pose),(after,expected_pose)
   assert after['id'].startswith('auto_fixed_'),after
 return d
with sync_playwright() as pw:
 br=pw.chromium.launch(headless=True,executable_path=EDGE,args=['--lang=en-US'])
 ctx,p,errors=setup(br);open(p,'two-drawings')
 doc=json.loads((OUT/'two-drawings.scene').read_bytes());clip=doc['timeline']['clips'][1];select(p,'a1')
 assert p.locator('#scene-camera-capture-guide').is_hidden()
 click(p,'scene-shot-from-view');expect(p.locator('#scene-shot-from-view')).to_have_text('Camera set')
 fitted=verify_capture(p,doc,clip,{'centerX':.5,'centerY':.5,'zoom':1},'set-fit-full')
 click(p,'scene-shot-from-view');expect(p.locator('#scene-shot-from-view')).to_have_text('Already set');assert save(p,'set-fit-noop')==fitted
 p.keyboard.press('Control+z');assert save(p,'set-fit-undo')==doc
 # Real Workspace zoom >100%; pan centered on drawing. Current-view guide
 # is visibly distinct from saved camera, no mutation before explicit commit.
 for _ in range(7):
  if float(p.locator('#scene-zoom-value').inner_text().split()[0])>=120:break
  click(p,'scene-zoom-in')
 pan_center(p,.75,.5);assert float(p.locator('#scene-zoom-value').inner_text().split()[0])>100
 assert save(p,'navigation-before-set')==doc
 want,limited=expected(p);before=workspace(p);expect(p.locator('#scene-camera-capture-guide')).to_be_visible()
 guide,r=guide_pose(p);assert equal_pose(guide,want,1e-5),(guide,want);assert abs(r[2]-r[3])<1e-5
 snap(p,'09-set-camera-guide-landscape')
 # one explicit click. Same viewer crop, not moving workspace or playhead.
 click(p,'scene-shot-from-view');assert workspace(p)==before and position(p)==0
 expect(p.locator('#scene-camera-capture-guide')).to_be_hidden()
 after=verify_capture(p,doc,clip,want,'set-zoom-pan-native')
 snap(p,'10-set-camera-confirmed')
 click(p,'scene-shot-from-view');expect(p.locator('#scene-shot-from-view')).to_have_text('Already set');assert save(p,'set-zoom-pan-noop')==after
 p.keyboard.press('Control+z');assert save(p,'set-zoom-pan-undo')==doc
 assert not errors,errors;ctx.close()
 ctx,p,errors=setup(br,900,768);open(p,'portrait');doc=json.loads((OUT/'portrait.scene').read_bytes());clip=doc['timeline']['clips'][1];select(p,'a1')
 for _ in range(20):
  if p.locator('#scene-zoom-in').is_disabled():break
  click(p,'scene-zoom-in')
 pan_center(p,.5,.75);want,limited=expected(p);assert limited and want['zoom']==8,(want,limited)
 expect(p.locator('#scene-camera-capture-guide')).to_be_visible();guide,r=guide_pose(p);assert equal_pose(guide,want,1e-5)
 expect(p.locator('#scene-shot-from-view')).to_have_attribute('title', 'Set camera to current view. Use Workspace zoom and pan to compose it first. Paper or camera zoom limits constrain this view.')
 snap(p,'11-set-camera-limit-portrait')
 click(p,'scene-shot-from-view');expect(p.locator('#scene-shot-from-view')).to_have_text('Set (limited)')
 after=verify_capture(p,doc,clip,want,'set-portrait-limit');assert position(p)==0
 p.keyboard.press('Control+z');assert save(p,'set-portrait-undo')==doc
 # Same element, independently authored second clip.
 open(p,'split');doc=json.loads((OUT/'split.scene').read_bytes());parts=[c for c in doc['timeline']['clips'] if c['elementId']=='a1'];select(p,parts[1]['clipId'])
 for _ in range(7):
  if float(p.locator('#scene-zoom-value').inner_text().split()[0])>=120:break
  click(p,'scene-zoom-in')
 pan_center(p,.75,.5);want,_=expected(p);assert want['zoom']>1
 click(p,'scene-shot-from-view');after=verify_capture(p,doc,parts[1],want,'set-split-second-only')
 # Move and rescale the SAME illustration. A remains Auto, B Fixed.
 click(p,'scene-context-element')
 p.locator('#scene-element-x').fill('676');p.locator('#scene-element-scale').fill('24');p.locator('#scene-element-form button[type=submit]').click()
 moved=save(p,'fixed-and-auto-moved');a0,a1=parts[0]['startFrame'],parts[1]['startFrame']
 def key(d,f):return next(k for k in d['camera']['keyframes'] if k['frameIndex']==f)
 assert not equal_pose(key(moved,a0),key(after,a0)),(key(moved,a0),key(after,a0))
 assert key(moved,a1)==key(after,a1) and key(moved,194)==key(after,194)
 assert moved['timeline']==after['timeline'] and moved['assets']==after['assets']
 open(p,'fixed-and-auto-moved');select(p,parts[1]['clipId'])
 expect(p.locator('.scene-camera-overlay-label')).to_contain_text('Fixed')
 # The loaded fixed pair can be restored to auto fit without Advanced.
 click(p,'scene-shot-frame');click(p,'scene-shot-fit')
 auto=save(p,'fixed-auto-restored');assert key(auto,a1)['id'].startswith('auto_fit_')
 assert not equal_pose(key(auto,a1),key(after,a1));assert key(auto,a0)==key(moved,a0)
 p.keyboard.press('Control+z');assert save(p,'fixed-auto-undo')==moved
 # Native frame parity for the two loaded shots, authentic browser renderer.
 from scene_smoke_http_fixture import scene_post
 from PIL import Image,ImageChops,ImageStat
 from io import BytesIO
 import base64
 open(p,'fixed-and-auto-moved')
 for c in parts:
  select(p,c['clipId']);click(p,'scene-shot-preview');f=c['startFrame']+c['durationFrames']-1
  p.wait_for_function("f=>document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex===String(f)&&!document.querySelector('#scene-timeline-live-canvas').hidden",arg=f,timeout=60000)
  data=p.locator('#scene-timeline-live-canvas').evaluate('(e)=>e.toDataURL("image/png").split(",")[1]')
  browser=Image.open(BytesIO(base64.b64decode(data))).convert('RGB');profile='preview' if browser.size==(640,360) else 'full'
  result=scene_post(BASE,'timeline/frame',{'scene':moved,'frameIndex':f,'profile':profile},timeout=120)
  native=Image.open(BytesIO(base64.b64decode(result['data']))).convert('RGB');assert browser.size==native.size
  mae=max(ImageStat.Stat(ImageChops.difference(browser,native)).mean);assert mae<3,mae;print('Fixed/Auto native frame',f,mae)
  click(p,'scene-shot-preview')
 assert not errors,errors;ctx.close();br.close()
print('Set camera PASS: fit full paper; 120%+ pan guide matches independently computed crop; no mutation before commit, exact camera-only save; no-op does not add Undo or dirty; 900 portrait max8x limit honest; same-instance split only second modified, fixed stays on canvas through move/scale/reopen and Auto fit restores; native parity; zero JS errors.')
