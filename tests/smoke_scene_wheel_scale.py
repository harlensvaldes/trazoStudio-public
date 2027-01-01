"""Real Scene browser smoke: run camera fixture generator and fixed-shot smoke first."""
import json,os,math
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE
ROOT=Path(__file__).resolve().parents[1]
OUT=Path(os.environ['TRAZO_WHEEL_EVIDENCE'])
INPUT=Path(os.environ['TRAZO_CAMERA_VIEWER_EVIDENCE'])
BASE=os.environ.get('TRAZO_SCENE_TEST_URL','http://127.0.0.1:8997')
SOURCE=INPUT/'two-drawings.scene'
start=json.loads(SOURCE.read_bytes())
def keys(d):return d['camera']['keyframes']
with sync_playwright() as pw:
 br=pw.chromium.launch(headless=True,executable_path=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'))
 ctx=br.new_context(viewport={'width':1366,'height':768},accept_downloads=True);ctx.add_init_script(SAVE_DOWNLOAD_DOUBLE)
 p=ctx.new_page();errors=[];p.on('pageerror',lambda e: errors.append(str(e)));p.goto(BASE+'/scene',wait_until='networkidle')
 def open_scene(path):
  p.locator('#scene-open-file').set_input_files(str(path));expect(p.locator('#scene-banner-text')).to_contain_text('Scene opened',timeout=60000);p.locator('#scene-dismiss').click()
 def save(name):
  with p.expect_download(timeout=60000) as ev:p.locator('#scene-save').click()
  target=OUT/(name+'.scene');ev.value.save_as(target);p.wait_for_function("document.querySelector('#scene-save-state').dataset.dirty==='false'")
  if p.locator('#scene-dismiss').is_visible():p.locator('#scene-dismiss').click();p.wait_for_timeout(120)
  return json.loads(target.read_bytes())
 def select(id):p.locator('[data-clip-id='+id+']').click()
 def point(x,y):
  b=p.locator('#scene-canvas').bounding_box();return b['x']+b['width']*x,b['y']+b['height']*y
 def wheel(x,y,delta):
  p.mouse.move(*point(x,y));p.mouse.wheel(0,delta);p.wait_for_timeout(350)
 def equal_except(a,b):
  assert {k:v for k,v in a.items() if k not in ('elements','camera')}=={k:v for k,v in b.items() if k not in ('elements','camera')}
  assert a['elements'][0]==b['elements'][0]
  assert {k:v for k,v in a['elements'][1].items() if k!='scale'}=={k:v for k,v in b['elements'][1].items() if k!='scale'}
 open_scene(SOURCE);select('a1');p.screenshot(path=str(OUT/'wheel-selected-before.png'))
 # Hardware-like actual wheel event from Playwright.
 wheel(.75,.5,-120);scaled=save('wheel-one');equal_except(scaled,start)
 assert math.isclose(scaled['elements'][1]['scale'],start['elements'][1]['scale']*math.exp(.18))
 assert keys(scaled)[:2]==keys(start)[:2] and keys(scaled)[2:4]!=keys(start)[2:4]
 p.screenshot(path=str(OUT/'wheel-after.png'))
 p.keyboard.press('Control+z');assert save('wheel-undo')==start
 p.keyboard.press('Control+y');assert save('wheel-redo')==scaled
 # Deterministic rapid synchronous browser input tests (one transaction and lock).
 x,y=point(.75,.5)
 pending=p.evaluate("""([x,y])=>{const c=document.querySelector('#scene-canvas');for(let i=0;i<3;i++)c.dispatchEvent(new WheelEvent('wheel',{deltaY:-40,clientX:x,clientY:y,bubbles:true,cancelable:true}));return document.querySelector('#scene-save').disabled}""",[x,y])
 assert pending
 p.wait_for_timeout(350);burst=save('wheel-burst');equal_except(burst,scaled)
 assert math.isclose(burst['elements'][1]['scale'],scaled['elements'][1]['scale']*math.exp(.18))
 p.keyboard.press('Control+z');assert save('wheel-burst-undo')==scaled
 # Cancel pending burst without accidentally undoing preceding edit.
 for key in ['Escape','z']:
  p.evaluate("""([x,y,key])=>{const c=document.querySelector('#scene-canvas');c.dispatchEvent(new WheelEvent('wheel',{deltaY:-40,clientX:x,clientY:y,bubbles:true,cancelable:true}));document.body.dispatchEvent(new KeyboardEvent('keydown',{key,ctrlKey:key==='z',bubbles:true,cancelable:true}));}""",[x,y,key])
  p.wait_for_timeout(350);assert save('wheel-cancel-'+key)==scaled
 wheel(.25,.5,-120);assert save('wheel-other')==scaled
 p.mouse.move(*point(.51,.06));p.mouse.wheel(0,-120);p.wait_for_timeout(350);assert save('wheel-empty')==scaled
 zoom=p.locator('#scene-zoom-value').text_content();p.keyboard.down('Control');wheel(.75,.5,-120);p.keyboard.up('Control')
 assert p.locator('#scene-zoom-value').text_content()!=zoom
 assert save('wheel-workspace')==scaled;p.locator('#scene-zoom-fit').click()
 p.locator('#scene-shot-frame').click();wheel(.75,.5,-120);p.locator('#scene-shot-frame').click();assert save('wheel-adjust')==scaled
 p.locator('#scene-shot-preview').click();p.wait_for_function("document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex==='194'",timeout=60000)
 wheel(.75,.5,-120);p.locator('#scene-shot-preview').click();assert save('wheel-preview')==scaled
 open_scene(OUT/'wheel-one.scene');assert save('wheel-reopened')==scaled
 fixed_path=INPUT/'fixed-and-auto-moved.scene';fixed=json.loads(fixed_path.read_bytes());open_scene(fixed_path);select('second_tail')
 wheel(676/960,.5,-120);moved=save('wheel-fixed');equal_except(moved,fixed)
 assert math.isclose(moved['elements'][1]['scale'],.24*math.exp(.18))
 before={k['frameIndex']:k for k in keys(fixed)};after={k['frameIndex']:k for k in keys(moved)}
 for i in [0,89,150,194]:assert before[i]==after[i],i
 for i in [105,149]:assert before[i]!=after[i],i
 p.keyboard.press('Control+z');assert save('wheel-fixed-undo')==fixed
 assert not errors,errors
 print(json.dumps({'actualWheel':True,'scaleBefore':start['elements'][1]['scale'],'scaleAfter':scaled['elements'][1]['scale'],'syntheticBurstOneUndo':True,'draftCancelEscapeCtrlZ':True,'blockedOtherEmptyPreviewAdjust':True,'ctrlWheelWorkspaceOnly':True,'saveReopen':True,'fixedKeysUnchanged':True,'sameInstanceAutoUpdated':True,'errors':errors}))
 ctx.close();br.close()
