"""Actual isolated Edge acceptance for native three-Scene Story, with editable files."""
from pathlib import Path
from io import BytesIO
import base64, hashlib, json, os, subprocess, urllib.request
from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE

ROOT=Path(__file__).resolve().parents[1];OUT=ROOT/'.work/story-qa/ui';OUT.mkdir(parents=True,exist_ok=True)
BASE=os.environ['TRAZO_STORY_TEST_URL'];EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
SOURCE=ROOT/'.work/public-cactus-generated.trazo'
# Real editable source, bounded native Scene operations, original test pulse (not music).
fixture=r'''
const fs=require('fs'),p=require('path'),S=require('./studio/static/scene-document.js'),C=require('./studio/herramientas/trazos-deterministas/src/canonical.js');
const asset=S.resource(fs.readFileSync(process.argv[1],'utf8'));
for(const [i,title,n,entrance] of [[0,'First drawing',45,null],[1,'Second caption',50,'fade'],[2,'Third instant',40,'instant'],[3,'Replacement',50,'scale']]){
  let s=S.create({title,width:320,height:180});const apply=op=>{s=S.apply(s,op,{expected:S.fingerprint(s)});};apply({op:'add',asset,id:'a'});apply({op:'update',id:'a',changes:{x:140+i*12,y:90,scale:.095}});apply({op:'setTimeline',timeline:{version:1,fps:30,durationFrames:n,clips:[{elementId:'a',startFrame:0,durationFrames:30}]}});if(entrance)apply({op:'setEntrance',id:'a',entrance});
  if(i===1||i===3)apply({op:'setSubtitles',subtitles:{version:1,cues:[{id:'cue',startFrame:5,endFrame:40,text:title}]}});
  if(i===0||i===2){const count=n*1600,raw=Buffer.alloc(count*4);for(let k=0;k<count;k++){const v=k%100<50?120:-120;raw.writeInt16LE(v,k*4);raw.writeInt16LE(-v,k*4+2);}const source={name:'test-pulse.wav',digest:C.sha256(raw),format:'pcm-s16le',sampleRate:48000,channels:2,sampleCount:count,payload:raw.toString('base64')};apply({op:'setAudio',audio:{version:1,source,startFrame:0,trimStartFrame:0,durationFrames:n,gainPermille:600,muted:false}});}
  fs.writeFileSync(p.join(process.argv[2],i+'.scene'),S.serialize(s));
}
'''
subprocess.run(['node','-e',fixture,str(SOURCE),str(OUT)],cwd=ROOT,check=True)
original=[json.loads((OUT/(str(i)+'.scene')).read_bytes()) for i in range(4)]


def save(page,name):
    with page.expect_download(timeout=60000) as event:page.locator('#story-save').click()
    p=OUT/(name+'.story');event.value.save_as(p);page.wait_for_function("document.querySelector('#story-save-state').dataset.dirty==='false'");return json.loads(p.read_bytes())


def seek(page,frame):
    page.locator('#story-seek').evaluate('(el,frame)=>{el.value=frame;el.dispatchEvent(new Event("input",{bubbles:true}));}',frame)
    page.wait_for_function("n=>document.querySelector('#story-preview-canvas').dataset.frameIndex===String(n)&&!document.querySelector('#story-preview-canvas').hidden&&document.querySelector('#story-preview-loading').hidden",arg=frame,timeout=60000)
    return base64.b64decode(page.locator('#story-preview-canvas').evaluate('el=>el.toDataURL("image/png").split(",")[1]'))


def call(method,path,body=None,receipt=None):
    h={'Content-Type':'application/json'}
    if receipt:h['X-Trazo-Contract']=receipt
    req=urllib.request.Request(BASE+'/api/headless'+path,method=method,headers=h,data=None if body is None else json.dumps(body,separators=(',',':')).encode())
    with urllib.request.urlopen(req,timeout=120) as res:return json.loads(res.read())


with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=EDGE,headless=True,args=['--lang=en-US','--autoplay-policy=no-user-gesture-required'])
    page=browser.new_page(viewport={'width':1600,'height':1000},accept_downloads=True,locale='en-US')
    page.add_init_script("""window.audioStarts=[];const old=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(...args){window.audioStarts.push({args,rate:this.buffer.sampleRate,samples:this.buffer.length,contextTime:this.context.currentTime});return old.apply(this,args);};""")
    errors=[];requests=[];headers=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None);page.on('request',lambda r:requests.append(r.url));page.on('response',lambda r:headers.append(r.headers) if '/stories/timeline/video' in r.url else None)
    page.add_init_script(SAVE_DOWNLOAD_DOUBLE)
    page.goto(BASE+'/story',wait_until='networkidle');assert page.locator('#story-preview-empty').is_visible();assert page.locator('nav a[aria-current=page]').inner_text()=='Story'
    page.locator('#story-import-file').set_input_files([str(OUT/(str(i)+'.scene')) for i in range(3)]);page.wait_for_function("document.querySelector('#story-banner-text').textContent.includes('Added 3 scenes')",timeout=60000)
    base=save(page,'base');assert base['canvas']=={'width':320,'height':180};assert [e['scene'] for e in base['scenes']]==original[:3]
    ids=[e['id'] for e in base['scenes']];cards=page.locator('#story-scenes button[data-scene-id]');assert cards.count()==3 and page.locator('#story-scenes button[data-transition-id]').count()==2
    cards.nth(2).click();page.locator('#story-earlier').click();moved=save(page,'earlier');assert [e['id'] for e in moved['scenes']]==[ids[0],ids[2],ids[1]]
    page.locator('#story-undo').click();assert save(page,'undo-earlier')==base;page.locator('#story-redo').click();assert save(page,'redo-earlier')==moved;page.locator('#story-undo').click()
    # Native HTML5 drag, insert third before first, Undo exact prior sequence.
    cards.nth(2).drag_to(cards.first,target_position={'x':40,'y':5});dragged=save(page,'dragged');assert [e['id'] for e in dragged['scenes']]==[ids[2],ids[0],ids[1]];page.locator('#story-undo').click();assert save(page,'undo-drag')==base
    # Existing legacy Story keeps its original fade-through-black semantics. The new
    # boundary editor exposes the historical per-side setting without inserting time.
    legacy=json.loads(json.dumps(base));legacy['scenes'][1]['transition']={'mode':'fade-black','durationFrames':3};legacy_path=OUT/'legacy.story';legacy_path.write_text(json.dumps(legacy),encoding='utf8')
    page.locator('#story-open-file').set_input_files(str(legacy_path));page.wait_for_function("document.querySelector('#story-banner-text').textContent.includes('Story opened')",timeout=60000)
    page.locator('#story-scenes button[data-transition-id]').first.click();assert page.locator('#story-transition').input_value()=='legacy-fade-black';page.locator('#story-transition-duration').fill('0.2');page.locator('#story-transition-apply').click();fade=save(page,'fade');assert fade['scenes'][1]['transition']=={'mode':'fade-black','durationFrames':6};assert [e['scene'] for e in fade['scenes']]==original[:3]
    page.locator('#story-earlier').click();assert page.locator('#story-banner').get_attribute('data-kind')=='error';assert save(page,'rejected-reorder')==fade
    # Cross-scene random seek + live shared fade; no native frame HTTP in browser.
    got={n:seek(page,n) for n in (38,39,42,44,45,48,50,80,95,134,42)};assert Image.open(BytesIO(got[44])).convert('RGB').getextrema()==((0,0),(0,0),(0,0));assert got[44]==got[45];assert seek(page,42)==got[42]
    assert float(page.locator('#story-preview-canvas').get_attribute('data-fade-alpha'))==0.6
    page.screenshot(path=str(OUT/'story-fade-preview.png'))
    # Native parity from protected API in a separate Python client, not browser preview.
    offer=call('GET','/discovery/contract');receipt=call('POST','/discovery/contract/ack',{'challenge':offer['challenge'],'contract_digest':offer['contract_digest']})['receipt'];mae=[]
    for n in (38,42,44,45,48,50,80,95,134):
        native=call('POST','/stories/timeline/frame',{'story':fade,'profile':'preview','frameIndex':n},receipt);raw=base64.b64decode(native['data']);assert hashlib.sha256(raw).hexdigest()==native['sha256'];diff=ImageChops.difference(Image.open(BytesIO(raw)).convert('RGB'),Image.open(BytesIO(got[n])).convert('RGB'));mae.append(max(ImageStat.Stat(diff).mean))
    assert max(mae)<2.5,mae
    # Actual Play crosses both boundaries, stops at final frame, and schedules each owned pulse on WebAudio.
    seek(page,0);page.evaluate('window.audioStarts=[]');page.locator('#story-play').click();page.wait_for_function("document.querySelector('#story-preview-canvas').dataset.frameIndex==='134'&&document.querySelector('#story-play').getAttribute('aria-pressed')==='false'",timeout=60000)
    starts=page.evaluate('window.audioStarts');assert len(starts)==2 and all(r['rate']==48000 and r['args'][1]==0 for r in starts),starts
    assert abs(starts[0]['args'][2]-1.5)<1e-8 and abs(starts[1]['args'][2]-40/30)<1e-8,starts
    # Replace selected Scene, original order and incoming fade retained. Download exact editable Scene.
    cards.nth(1).click();page.locator('#story-replace-file').set_input_files(str(OUT/'3.scene'));page.wait_for_function("document.querySelector('#story-banner-text').textContent.includes('Scene replaced')",timeout=60000)
    replaced=save(page,'replaced');assert [e['id'] for e in replaced['scenes']]==ids and replaced['scenes'][1]['scene']==original[3] and replaced['scenes'][1]['transition']==fade['scenes'][1]['transition']
    assert replaced['scenes'][0]==fade['scenes'][0] and replaced['scenes'][2]==fade['scenes'][2]
    with page.expect_download() as e:page.locator('#story-save-scene').click()
    out=OUT/'downloaded.scene';e.value.save_as(out);assert json.loads(out.read_bytes())==original[3]
    page.locator('#story-open-file').set_input_files(str(OUT/'replaced.story'));page.wait_for_function("document.querySelector('#story-banner-text').textContent.includes('Story opened')",timeout=60000);assert save(page,'reopened')==replaced
    seek(page,80);page.locator('#story-dismiss').click();page.screenshot(path=str(OUT/'story-native-preview.png'))
    # Native MP4 from the actual UI: header verification is built into Story UI.
    with page.expect_download(timeout=180000) as event:page.locator('#story-export').click()
    movie=OUT/'story-native.mp4';event.value.save_as(movie);assert movie.read_bytes()[4:8]==b'ftyp';assert len(headers)==1 and headers[0]['x-story-frames']=='135' and headers[0]['x-story-audio-samples']==str(135*1600)
    assert hashlib.sha256(movie.read_bytes()).hexdigest()==headers[0]['x-story-sha256'];assert headers[0]['x-story-fingerprint']
    assert not any('/timeline/frame' in url for url in requests),requests
    assert not errors,errors
    receipt={'result':'PASS','sceneCount':3,'firstFormatAdopted':True,'exactImportAndReopen':True,'reorderUndoRedo':True,'transitionGuard':True,'fadeBlackEndpointsExact':True,'nativeBrowserParityMaxMAE':max(mae),'webAudioNativeTwoSceneStarts':starts,'sourceDownloadExact':True,'mp4':{'bytes':movie.stat().st_size,'sha256':headers[0]['x-story-sha256'],'frames':135,'audioSamples':135*1600},'pageErrors':errors,'browserFrameHttpRequests':0}
    (OUT/'receipt.json').write_text(json.dumps(receipt,indent=2),encoding='utf-8');print(json.dumps(receipt));browser.close()
