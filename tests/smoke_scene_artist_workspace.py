"""Real Edge regression: bounded artist workspace, all tracks, both formats and both desktop sizes.
Run against isolated Studio via TRAZO_ARTIST_URL. The fixture is generated from a real editable Illustration; audio is a synthetic test pulse, not music.
"""
from pathlib import Path
import json,time,hashlib,os,subprocess
from playwright.sync_api import sync_playwright
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE
ROOT=Path(__file__).resolve().parents[1]
O=Path(os.environ.get('TRAZO_ARTIST_AUDIT_DIR',str(ROOT/'.work/artist003')));O.mkdir(parents=True,exist_ok=True)
B=os.environ['TRAZO_ARTIST_URL'];SOURCE=Path(os.environ.get('TRAZO_ARTIST_SOURCE',str(ROOT/'.work/public-cactus-generated.trazo')))
assert SOURCE.is_file(), 'Set TRAZO_ARTIST_SOURCE to a real editable .trazo fixture.'
FIXTURE=r'''
const fs=require('fs'),p=require('path'),R=process.argv[1],O=process.argv[2],D=require(p.join(R,'studio/static/scene-document.js')),C=require(p.join(R,'studio/herramientas/trazos-deterministas/src/canonical.js'));
const asset=D.resource(fs.readFileSync(process.argv[3],'utf8'));let base=D.create({title:'Workspace acceptance',width:1920,height:1080});
base=D.apply(base,{op:'add',asset,id:'art'});base=D.apply(base,{op:'enableTimeline'});base=D.apply(base,{op:'enableStrokeTimeline'});
for(const [name,w,h] of [['landscape',1920,1080],['portrait',1080,1920]]){
 let s=base;const apply=o=>{s=D.apply(s,o,{expected:D.fingerprint(s)});};
 apply({op:'setCanvas',canvas:{...s.canvas,width:w,height:h}});const id=s.elements[0].id;
 apply({op:'update',id,changes:{x:w/2,y:h/2,scale:Math.min(w/asset.width,h/asset.height)*.75}});
 const clip=s.timeline.clips[0];apply({op:'splitTimelineClip',clipId:clip.clipId,newClipId:'second',strokeIds:clip.strokeIds.slice(0,Math.min(100,Math.floor(clip.strokeIds.length/2))),label:'First paths',firstDurationFrames:45});
 apply({op:'setExit',id,exit:{mode:'fade',holdFrames:30,durationFrames:30}});
 apply({op:'setCamera',camera:{keyframes:[{id:'key1',frameIndex:0,centerX:.5,centerY:.5,zoom:1,easing:'smooth'},{id:'key2',frameIndex:120,centerX:.5,centerY:.5,zoom:1.15,easing:'smooth'}]}});
 for(const [role,start,duration] of [['voice',0,90],['music',25,115]]){const n=duration*1600,raw=Buffer.alloc(n*4);for(let i=0;i<n;i++){const value=i%160<80?240:-240;raw.writeInt16LE(value,i*4);raw.writeInt16LE(value,i*4+2);}
 const source={name:'test-pulse-'+role+'.wav',digest:C.sha256(raw),format:'pcm-s16le',sampleRate:48000,channels:2,sampleCount:n,payload:raw.toString('base64')};
 apply({op:'setAudioTrack',role,track:{source,startFrame:start,trimStartFrame:0,durationFrames:duration,gainPermille:role==='voice'?800:200,muted:false}})}
 apply({op:'setSubtitles',subtitles:{version:1,cues:[{id:'caption1',startFrame:20,endFrame:90,text:'A real test caption'},{id:'caption2',startFrame:100,endFrame:140,text:'The drawing is complete.'}]}});
 fs.writeFileSync(p.join(O,'all-tracks-'+name+'.scene'),D.serialize(s));
 console.log(name,D.fingerprint(s),s.timeline.durationFrames,s.timeline.clips.length);
}

'''
subprocess.run(['node','-e',FIXTURE,str(ROOT),str(O),str(SOURCE)],cwd=ROOT,check=True)
def dims(p):
 return p.evaluate("""()=>Object.fromEntries(['#scene-stage','#scene-canvas','#scene-timeline','#scene-track-rack','#scene-timeline-live-canvas'].map(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return [s,{w:r.width,h:r.height,y:r.y,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight}]}))""")
def save(p,name):
 with p.expect_download(timeout=30000) as ev:p.locator('#scene-save').click()
 dest=O/(name+'.scene');ev.value.save_as(dest);return json.loads(dest.read_bytes())
def wait_frame(p,n):
 start=time.perf_counter();p.locator('#scene-timeline-seek').evaluate('(e,n)=>{e.value=n;e.dispatchEvent(new Event("input",{bubbles:true}));}',n)
 p.wait_for_function("""n=>{const c=document.querySelector('#scene-timeline-live-canvas');return !c.hidden&&c.dataset.frameIndex===String(n)}""",arg=n,timeout=30000)
 return round((time.perf_counter()-start)*1000,1)
rec={}
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'),headless=True,args=['--lang=en-US'])
 for w,h in [(1366,768),(1920,1080)]:
  for form in ['landscape','portrait']:
   p=br.new_page(viewport={'width':w,'height':h},locale='en-US',accept_downloads=True);p.add_init_script(SAVE_DOWNLOAD_DOUBLE);p.set_default_timeout(12000)
   errors=[];requests=[];p.on('pageerror',lambda e:errors.append(str(e)));p.on('request',lambda r:requests.append(r.url))
   source=O/('all-tracks-'+form+'.scene');initial=json.loads(source.read_bytes());srcsha=hashlib.sha256(source.read_bytes()).hexdigest()
   tag=f'{form}-{w}';p.goto(B+'/scene',wait_until='networkidle');t=time.perf_counter();p.locator('#scene-open-file').set_input_files(str(source));p.wait_for_function("document.querySelector('#scene-layer-count').textContent.trim()==='1'",timeout=90000);p.wait_for_timeout(300)
   # Two same-turn clicks exercise the stale-context guard without adding model mutations.
   p.evaluate("()=>{document.querySelector('#scene-layers button').click();document.querySelector('#scene-context-format').click();}")
   p.wait_for_timeout(120);assert p.locator('#scene-context-format').get_attribute('aria-selected')=='true'
   p.locator('#scene-layers button').first.click();p.wait_for_timeout(150);p.wait_for_function("document.querySelector('#scene-context-element').getAttribute('aria-selected')==='true'");assert p.locator('#scene-context-element').get_attribute('aria-selected')=='true'
   d={'open_ms':round((time.perf_counter()-t)*1000,1),'initial':dims(p)}
   assert d['initial']['#scene-canvas']['h']>=280,d['initial']
   p.screenshot(path=str(O/f'final-{tag}-element.png'))
   # Contextual captions and actual cue fields. All other track data still exists.
   p.locator('#scene-subtitles-track button[data-cue-id]').first.click();p.wait_for_function("document.querySelector('#scene-context-captions').getAttribute('aria-selected')==='true'");assert p.locator('#scene-context-captions').get_attribute('aria-selected')=='true';p.wait_for_timeout(150);assert p.locator('#scene-subtitles-text').is_visible();p.screenshot(path=str(O/f'final-{tag}-caption.png'))
   d['caption']=dims(p);assert d['caption']['#scene-canvas']['h']>=280
   # Camera keyframe inspection, then switching out of editor must unlock drawing controls.
   p.locator('#scene-camera-track button[data-keyframe-id]').first.click();p.wait_for_function("document.querySelector('#scene-context-camera').getAttribute('aria-selected')==='true'");assert p.locator('#scene-context-camera').get_attribute('aria-selected')=='true';p.wait_for_timeout(150)
   assert p.locator('#scene-camera-form').is_visible();p.screenshot(path=str(O/f'final-{tag}-camera.png'))
   p.locator('#scene-context-audio').click();p.locator('#scene-audio-role-music').click();p.locator('#scene-audio-edit').click();p.wait_for_timeout(150);assert p.locator('#scene-audio-gain').is_visible();p.screenshot(path=str(O/f'final-{tag}-music.png'))
   p.locator('#scene-timeline-clips button').first.focus();p.keyboard.press('Enter');p.wait_for_function("document.querySelector('#scene-context-clip').getAttribute('aria-selected')==='true'");assert p.locator('#scene-context-clip').get_attribute('aria-selected')=='true';p.wait_for_timeout(100)
   # Zoom/pan does not modify project and fit restores actual paper. Resize via keyboard, then mouse partly.
   a=dims(p)['#scene-canvas']['w'];p.locator('#scene-zoom-in').click();p.locator('#scene-zoom-in').click();p.wait_for_timeout(150);b=dims(p)['#scene-canvas']['w'];assert b>a
   p.locator('#scene-context-format').click();p.wait_for_timeout(100);assert dims(p)['#scene-canvas']['w']==b
   p.locator('#scene-zoom-fit').click();p.wait_for_timeout(100);assert abs(dims(p)['#scene-canvas']['w']-a)<2
   r=p.locator('#scene-timeline-resizer');r.focus();old=dims(p)['#scene-timeline']['h'];p.keyboard.press('ArrowDown');p.wait_for_timeout(150);new=dims(p)['#scene-timeline']['h'];assert new<old
   box=r.bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2;p.mouse.move(x,y);p.mouse.down();p.mouse.move(x,y-12,steps=4);p.mouse.up();p.wait_for_timeout(150);assert dims(p)['#scene-timeline']['h']>=new+8
   d['resized']=dims(p);assert d['resized']['#scene-canvas']['h']>=280
   # Track rack real scroll; captions and visibility rows remain reachable.
   rack=p.locator('#scene-track-rack');rack.evaluate('e=>e.scrollTop=e.scrollHeight');p.wait_for_timeout(100);d['rack_scroll']=rack.evaluate('e=>e.scrollTop');assert p.locator('#scene-subtitles-track').is_visible();p.screenshot(path=str(O/f'final-{tag}-scroll.png'))
   ruler=p.locator('#scene-timeline-ruler').bounding_box();rb=rack.bounding_box();assert abs(ruler['y']-rb['y'])<=3,(ruler,rb)
   p.mouse.click(ruler['x']+ruler['width']*.25,ruler['y']+8);p.wait_for_function("()=>['37','38'].includes(document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex)",timeout=30000)
   d['sticky_ruler']=True
   # Still exact file before mutation.
   before=save(p,f'{tag}-view-only');assert before==initial
   # Actual native local seek, back to edit, dark theme, saved state unchanged.
   d['seek_ms']=[wait_frame(p,n) for n in [5,60,120,45,149]]
   wait_frame(p,0);p.locator('#scene-timeline-play').click();p.wait_for_function("Number(document.querySelector('#scene-timeline-live-canvas').dataset.frameIndex)>4",timeout=30000);p.locator('#scene-timeline-play').click();assert p.locator('#scene-timeline-play').get_attribute('aria-pressed')=='false';d['play_pause']=True
   wait_frame(p,149)
   p.screenshot(path=str(O/f'final-{tag}-preview.png'));p.locator('#scene-timeline-edit').click();p.locator('[data-theme-toggle]').click();p.wait_for_timeout(100);p.screenshot(path=str(O/f'final-{tag}-dark.png'))
   assert save(p,f'{tag}-after-view')==initial and hashlib.sha256(source.read_bytes()).hexdigest()==srcsha
   # Reorder actual two adjacent drawing parts; new order must not alter other tracks.
   rack.evaluate('e=>e.scrollTop=0');p.locator('#scene-context-clip').click()
   clips=p.locator('#scene-timeline-clips button');first=clips.nth(0).bounding_box();second=clips.nth(1).bounding_box();x=first['x']+first['width']/2;y=first['y']+first['height']/2
   p.mouse.move(x,y);p.mouse.down();p.mouse.move(second['x']+second['width']*.75,y,steps=15);p.mouse.up();p.wait_for_timeout(200)
   changed=save(p,f'{tag}-reordered');assert [c['clipId'] for c in changed['timeline']['clips']]==[c['clipId'] for c in initial['timeline']['clips']][::-1]
   for key in ['camera','audio','subtitles','assets','elements','canvas']:assert changed[key]==initial[key]
   p.locator('#scene-undo').click();assert save(p,f'{tag}-undo')==initial
   d['native_preview_http']=[u for u in requests if '/timeline/frame' in u or '/timeline/video' in u];assert not d['native_preview_http'];d['errors']=errors;assert not errors
   rec[tag]=d;(O/'all-tracks-receipt.json').write_text(json.dumps(rec,indent=2));print(tag,d,flush=True);p.close()
 br.close()
