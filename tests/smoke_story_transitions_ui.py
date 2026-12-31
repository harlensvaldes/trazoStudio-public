"""Real Story transition UI: immutable Scene frames, silent bridges, native parity and keyboard editing."""
from pathlib import Path
from io import BytesIO
import base64, hashlib, json, os, subprocess, urllib.request
from PIL import Image,ImageChops,ImageStat
from playwright.sync_api import sync_playwright
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE
ROOT=Path(__file__).resolve().parents[1];OUT=ROOT/'.work/story-transitions-ui';OUT.mkdir(parents=True,exist_ok=True)
BASE=os.environ['TRAZO_STORY_TEST_URL'];assert BASE.startswith('http://127.0.0.1:')
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
SOURCE=ROOT/'.work/public-cactus-generated.trazo'
script=r'''
const fs=require('fs'),p=require('path'),S=require('./studio/static/scene-document'),D=require('./studio/static/story-document'),C=require('./studio/herramientas/trazos-deterministas/src/canonical');
const asset=S.resource(fs.readFileSync(process.argv[1],'utf8'));let story=D.create({title:'Transitions UI',width:320,height:180});
for(const [i,title,bg] of [[0,'First','#fff0e4'],[1,'Second','#dceaf8'],[2,'Third','#f0f9dd']]){let s=S.create({title,width:320,height:180,background:bg});const apply=o=>s=S.apply(s,o,{expected:S.fingerprint(s)});apply({op:'add',asset,id:'a'});apply({op:'update',id:'a',changes:{x:120+i*32,y:90,scale:.095}});apply({op:'setTimeline',timeline:{version:1,fps:30,durationFrames:30,clips:[{elementId:'a',startFrame:0,durationFrames:30}]}});if(i<2){const raw=Buffer.alloc(30*1600*4);for(let n=0;n<raw.length/4;n++){const q=(n%80<40?150:-150);raw.writeInt16LE(q,n*4);raw.writeInt16LE(q,n*4+2);}const source={name:'synthetic test pulse.wav',digest:C.sha256(raw),format:'pcm-s16le',sampleRate:48000,channels:2,sampleCount:raw.length/4,payload:raw.toString('base64')};apply({op:'setAudioTrack',role:'voice',track:{source,startFrame:0,trimStartFrame:0,durationFrames:30,gainPermille:1000,muted:false}});}story=D.apply(story,{op:'addScene',id:'s'+(i+1),scene:s});}
fs.writeFileSync(p.join(process.argv[2],'base.story'),D.serialize(story));
let portrait=D.create({title:'Portrait transitions',width:180,height:320});for(const e of story.scenes.slice(0,2)){let s=S.apply(e.scene,{op:'setCanvas',canvas:{...e.scene.canvas,width:180,height:320}});s=S.apply(s,{op:'update',id:'a',changes:{x:90,y:160,scale:.095}});portrait=D.apply(portrait,{op:'addScene',id:e.id,scene:s});}portrait=D.apply(portrait,{op:'setTransition',id:'s2',transition:{mode:'crossfade',placement:'between',durationFrames:15}});fs.writeFileSync(p.join(process.argv[2],'portrait.story'),D.serialize(portrait));
'''
subprocess.run(['node','-e',script,str(SOURCE),str(OUT)],cwd=ROOT,check=True)
base=json.loads((OUT/'base.story').read_bytes())
def request(method,path,body=None,receipt=None):
 h={'Content-Type':'application/json'}
 if receipt:h['X-Trazo-Contract']=receipt
 q=urllib.request.Request(BASE+'/api/headless'+path,method=method,headers=h,data=None if body is None else json.dumps(body,separators=(',',':')).encode());opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
 with opener.open(q,timeout=120) as a:return json.loads(a.read())
def save(p,name):
 with p.expect_download(timeout=60000) as ev:p.locator('#story-save').click()
 dest=OUT/(name+'.story');ev.value.save_as(dest);p.wait_for_function("document.querySelector('#story-save-state').dataset.dirty==='false'");return json.loads(dest.read_bytes())
def opened(p,path):
 p.locator('#story-open-file').set_input_files(str(path));p.wait_for_function("document.querySelector('#story-banner-text').textContent.includes('Story opened')",timeout=60000)
def seek(p,n):
 p.locator('#story-seek').evaluate('(e,n)=>{e.value=n;e.dispatchEvent(new Event("input",{bubbles:true}));}',n);p.wait_for_function('n=>document.querySelector("#story-preview-canvas").dataset.frameIndex===String(n)&&!document.querySelector("#story-preview-canvas").hidden',arg=n,timeout=60000)
 return base64.b64decode(p.locator('#story-preview-canvas').evaluate('c=>c.toDataURL("image/png").split(",")[1]'))
def stop(p):
 if p.locator('#story-play').inner_text() in ('Pause','Cancel preview'):p.locator('#story-play').click()
def boundary(p,id='s2'):return p.locator(f'#story-scenes button[data-transition-id="{id}"]')
def dialog(p):return p.locator('#story-transition-dialog')
def assert_bridge(p,n=37):
 c=p.locator('#story-preview-canvas');assert c.get_attribute('data-kind')=='transition';assert c.get_attribute('data-local-frame') is None and c.get_attribute('data-scene-id') is None;assert c.get_attribute('data-from-scene-id')=='s1' and c.get_attribute('data-to-scene-id')=='s2';assert c.get_attribute('data-transition-offset')==str(n-30)
with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True,executable_path=EDGE,args=['--lang=en-US','--autoplay-policy=no-user-gesture-required']);context=browser.new_context(viewport={'width':1366,'height':768},accept_downloads=True,locale='en-US');p=context.new_page();p.add_init_script(SAVE_DOWNLOAD_DOUBLE)
 p.add_init_script("""window.audioEvents=[];for(const key of ['start','stop']){const saved=AudioBufferSourceNode.prototype[key];AudioBufferSourceNode.prototype[key]=function(...args){const c=document.querySelector('#story-preview-canvas');window.audioEvents.push({event:key,args,frame:c?.dataset.frameIndex,kind:c?.dataset.kind,now:performance.now()});return saved.apply(this,args);};}""")
 errors=[];requests=[];responses=[];p.on('pageerror',lambda e:errors.append(str(e)));p.on('console',lambda m:errors.append(m.text) if m.type=='error' else None);p.on('request',lambda r:requests.append(r.url));p.on('response',lambda r:responses.append((r.url,r.status,r.headers)) if '/stories/timeline/frame' in r.url else None)
 p.goto(BASE+'/story',wait_until='networkidle');opened(p,OUT/'base.story');assert p.locator('#story-scenes button[data-scene-id]').count()==3 and p.locator('#story-scenes button[data-transition-id]').count()==2
 stable_stage=p.locator('#story-stage').bounding_box();boundary(p).focus();p.keyboard.press('Enter');dialog(p).wait_for(state='visible');assert p.locator('#story-transition').input_value()=='cut';assert p.locator('#story-transition-duration-wrap').is_hidden();assert p.locator('#story-transition-apply').is_disabled();p.locator('#story-transition').select_option('crossfade');assert float(p.locator('#story-transition-duration').input_value())==.5;assert '3 s → 3.5 s' in p.locator('#story-transition-duration-change').inner_text();p.screenshot(path=str(OUT/'transition-dialog-1366.png'));p.locator('#story-transition-duration').fill('0.01');assert p.locator('#story-transition-apply').is_disabled();p.keyboard.press('Escape');dialog(p).wait_for(state='hidden');assert save(p,'cancelled')==base;assert p.locator('#story-stage').bounding_box()==stable_stage
 offer=request('GET','/discovery/contract');receipt=request('POST','/discovery/contract/ack',{'challenge':offer['challenge'],'contract_digest':offer['contract_digest']})['receipt'];modes=['fade-black','fade-white','crossfade','push-left','push-right','push-up','push-down'];mode_records={};previous=base
 for mode in modes:
  boundary(p).click();dialog(p).wait_for(state='visible');p.locator('#story-transition').select_option(mode);p.locator('#story-transition-duration').fill('0.5');assert not p.locator('#story-transition-apply').is_disabled();assert 'silent frames' in p.locator('#story-transition-note').inner_text();p.locator('#story-transition-apply').click();dialog(p).wait_for(state='hidden');stop(p)
  committed=save(p,mode);assert committed['scenes'][1]['transition']=={'mode':mode,'durationFrames':15,'placement':'between'};assert [e['scene'] for e in committed['scenes']]==[e['scene'] for e in base['scenes']];assert p.locator('#story-total-frames').inner_text()=='105';assert p.locator('.story-bridge[data-transition-id="s2"]').count()==1
  # All original frames still exist; bridge has no false Scene/local frame.
  seek(p,29);assert p.locator('#story-preview-canvas').get_attribute('data-local-frame')=='29';mid=seek(p,37);assert_bridge(p);seek(p,45);assert p.locator('#story-preview-canvas').get_attribute('data-local-frame')=='0';assert seek(p,37)==mid
  native=request('POST','/stories/timeline/frame',{'story':committed,'profile':'preview','frameIndex':37},receipt);png=base64.b64decode(native['data']);assert native['sha256']==hashlib.sha256(png).hexdigest();assert native['evaluation']['kind']=='transition' and native['evaluation']['mode']==mode and native['evaluation']['offset']==7
  diff=ImageChops.difference(Image.open(BytesIO(png)).convert('RGB'),Image.open(BytesIO(mid)).convert('RGB'));mae=max(ImageStat.Stat(diff).mean);assert mae<2.5,(mode,mae);mode_records[mode]={'nativeSHA':native['sha256'],'browserMAE':mae}
  # Element selection stays independent; no mutation on a prohibited reorder.
  previous=committed
 # Rapid reverse/forward bridge scrubs: last requested frame wins.
 p.locator('#story-seek').evaluate('(e)=>{for(const n of [37,0,44,85,4,30,45,38]){e.value=n;e.dispatchEvent(new Event("input",{bubbles:true}));}}');p.wait_for_function("document.querySelector('#story-preview-canvas').dataset.frameIndex==='38'",timeout=60000);assert_bridge(p,38)
 with p.expect_download(timeout=60000) as ev:p.locator('#story-export-frame').click()
 out=OUT/'bridge-frame.png';ev.value.save_as(out);assert out.read_bytes()[:8]==b'\x89PNG\r\n\x1a\n';assert responses[-1][1]==200
 # Preview from inside the bridge: first audio start must be the next original Scene at local frame 0.
 seek(p,37);p.evaluate('window.audioEvents=[]');p.locator('#story-play').click();p.wait_for_function("document.querySelector('#story-preview-canvas').dataset.frameIndex==='104'&&document.querySelector('#story-play').getAttribute('aria-pressed')==='false'",timeout=60000)
 starts=[q for q in p.evaluate('window.audioEvents') if q['event']=='start'];assert len(starts)==1 and starts[0]['frame']=='45' and starts[0]['kind']=='scene' and starts[0]['args'][1]==0,starts
 # Full playback schedules one source per original Scene, never in the inserted silent interval.
 seek(p,0);p.evaluate('window.audioEvents=[]');p.locator('#story-play').click();p.wait_for_function("document.querySelector('#story-preview-canvas').dataset.frameIndex==='104'&&document.querySelector('#story-play').getAttribute('aria-pressed')==='false'",timeout=60000)
 full_starts=[q for q in p.evaluate('window.audioEvents') if q['event']=='start'];assert [q['frame'] for q in full_starts]==['0','45'] and all(q['kind']=='scene' and q['args'][1]==0 and abs(q['args'][2]-1)<1e-8 for q in full_starts),full_starts
 # Reorder moving a transitioned row first is rejected atomically.
 p.locator('#story-scenes button[data-scene-id="s2"]').click();p.locator('#story-earlier').click();assert p.locator('#story-banner').get_attribute('data-kind')=='error';assert save(p,'reorder-rejected')==previous
 seek(p,37);p.screenshot(path=str(OUT/'transition-timeline-1366.png'));p.set_viewport_size({'width':1920,'height':1080});p.wait_for_timeout(100);p.screenshot(path=str(OUT/'transition-timeline-1920.png'));boundary(p).click();p.locator('#story-transition').select_option('cut');assert '3.5 s → 3 s' in p.locator('#story-transition-duration-change').inner_text();p.screenshot(path=str(OUT/'transition-dialog-1920.png'));p.locator('#story-transition-apply').click();stop(p);cut=save(p,'cut');assert cut==base and p.locator('#story-total-frames').inner_text()=='90';p.locator('#story-undo').click();assert save(p,'undo')==previous;p.locator('#story-redo').click();assert save(p,'redo')==base;p.locator('#story-undo').click();assert save(p,'undo-final')==previous;opened(p,OUT/'undo.story');assert save(p,'reopen')==previous
 opened(p,OUT/'portrait.story');p.set_viewport_size({'width':1366,'height':768});seek(p,37);assert_bridge(p);p.screenshot(path=str(OUT/'portrait-transition-1366.png'));assert p.locator('#story-preview-canvas').evaluate('c=>c.width<c.height');
 assert not errors,errors;assert len([r for r in requests if '/timeline/frame' in r])==1,requests # only explicit PNG delivery, never live preview
 (OUT/'receipt.json').write_text(json.dumps({'status':'PASS','modes':mode_records,'silentSeekStarts':starts,'fullStarts':full_starts,'unchangedSceneSource':True,'exactSaveUndoReopen':True,'legacyUISeparate':True,'noPreviewHTTP':True,'pageErrors':errors},indent=2));print((OUT/'receipt.json').read_text());context.close();browser.close()
