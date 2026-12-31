"""Real Edge and protected native Scene parity for automatic camera ownership and overview."""
import base64, json, os, subprocess, hashlib
from pathlib import Path
from io import BytesIO
from urllib.request import build_opener, ProxyHandler, Request
from urllib.error import HTTPError
from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright,expect
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE
from scene_smoke_http_fixture import scene_post

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'.work/camera-consolidation';OUT.mkdir(parents=True,exist_ok=True)
BASE=os.environ['TRAZO_SCENE_TEST_URL'];assert BASE.startswith('http://127.0.0.1:')
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
ASSET=ROOT/'.work/public-cactus-generated.trazo'
REAR=ROOT/'.work/public-cactus-generated.trazo'
SOURCE=Path(os.environ['TRAZO_SCENE_AUTO_SOURCE']) if 'TRAZO_SCENE_AUTO_SOURCE' in os.environ else OUT/'auto-overview.scene'
if 'TRAZO_SCENE_AUTO_SOURCE' not in os.environ:
    subprocess.run(['node','-e',"""const fs=require('fs'),D=require('./studio/static/scene-document'),S=require('./studio/static/scene-camera-shots');
let s=D.create({title:'Automatic overview acceptance',width:960,height:540});for(const [i,x,scale] of [[0,240,.28],[1,720,.20]]){const asset=D.resource(fs.readFileSync(process.argv[1+i],'utf8'));s=D.apply(s,{op:'add',asset,id:'a'+i});s=D.apply(s,{op:'update',id:'a'+i,changes:{x,y:270,scale}});}
s=D.apply(s,{op:'setTimeline',timeline:{version:1,fps:30,durationFrames:300,clips:[{elementId:'a0',startFrame:0,durationFrames:90},{elementId:'a1',startFrame:105,durationFrames:90}]}});s=D.apply(s,{op:'setCamera',camera:S.build(s,s,null,true)});fs.writeFileSync(process.argv[3],D.serialize(s));""",str(ASSET),str(REAR),str(SOURCE)],cwd=ROOT,check=True)
raw=SOURCE.read_bytes();doc=json.loads(raw);assert doc['timeline']['durationFrames']==300 and len(doc['camera']['keyframes'])==6
# Required-mode negative check before authorized contract handshake.
req=Request(BASE+'/api/headless/scenes/timeline/frame',method='POST',data=json.dumps({'scene':doc,'frameIndex':299,'profile':'full'}).encode(),headers={'Content-Type':'application/json'})
try:
    build_opener(ProxyHandler({})).open(req,timeout=30)
    raise AssertionError('Protected native frame unexpectedly accepted without receipt')
except HTTPError as denied:
    assert denied.code in (403,428),denied.code
report={'requiredNoReceiptRejected':True,'frames':[]}
with sync_playwright() as pw:
    br=pw.chromium.launch(headless=True,executable_path=EDGE,args=['--lang=en-US'])
    ctx=br.new_context(viewport={'width':1600,'height':1000},accept_downloads=True);ctx.add_init_script(SAVE_DOWNLOAD_DOUBLE)
    p=ctx.new_page();errors=[];p.on('pageerror',lambda e:errors.append(str(e)));p.goto(BASE+'/scene',wait_until='networkidle')
    def save(name):
        with p.expect_download(timeout=60000) as ev:p.locator('#scene-save').click()
        target=OUT/(name+'.scene');ev.value.save_as(target);p.wait_for_function("document.querySelector('#scene-save-state').dataset.dirty==='false'")
        return target
    def open(path):
        p.locator('#scene-open-file').set_input_files(str(path));expect(p.locator('#scene-banner-text')).to_contain_text('Scene opened',timeout=60000)
    empty=save('empty');open(empty)
    p.locator('#scene-import-file').set_input_files(str(ASSET));expect(p.locator('#scene-camera-key-count')).to_have_text('1 shot',timeout=60000)
    fresh=json.loads(save('empty-reopen-auto-placement').read_bytes());assert len(fresh['camera']['keyframes'])==2 and len(fresh['timeline']['clips'])==1
    open(SOURCE);expect(p.locator('#scene-camera-key-count')).to_have_text('3 shots');p.locator('#scene-context-camera').click();expect(p.locator('#scene-overview-toggle')).to_be_checked()
    for f in [89,104,194,206,218,299,194]:
        p.locator('#scene-timeline-seek').evaluate('(e,f)=>{e.value=f;e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));}',f)
        p.wait_for_function('f=>document.querySelector("#scene-timeline-live-canvas").dataset.frameIndex===String(f)&&!document.querySelector("#scene-timeline-live-canvas").hidden',arg=f,timeout=60000)
        data=p.locator('#scene-timeline-live-canvas').evaluate('(e)=>e.toDataURL("image/png").split(",")[1]')
        browser=Image.open(BytesIO(base64.b64decode(data))).convert('RGB')
        result=scene_post(BASE,'timeline/frame',{'scene':doc,'frameIndex':f,'profile':'full'},timeout=120)
        native=Image.open(BytesIO(base64.b64decode(result['data']))).convert('RGB')
        assert browser.size==native.size==(960,540),(browser.size,native.size)
        mae=max(ImageStat.Stat(ImageChops.difference(browser,native)).mean);assert mae<3,(f,mae)
        report['frames'].append({'frame':f,'mae':mae,'camera':result['evaluation']['camera'],'nativeSha':result['sha256']})
    assert report['frames'][2]['nativeSha']==report['frames'][-1]['nativeSha']
    assert json.loads(save('auto-reopened').read_bytes())==doc and SOURCE.read_bytes()==raw
    assert not errors,errors;report['emptyReopenAuto']=True;report['errors']=errors
    ctx.close();br.close()
# Native delivery of the exact saved standard camera keys, no alternative renderer.
opener=build_opener(ProxyHandler({}))
def http(method,route,body=None,receipt=None):
    headers={'Content-Type':'application/json'}
    if receipt:headers['X-Trazo-Contract']=receipt
    q=Request(BASE+route,method=method,headers=headers,data=None if body is None else json.dumps(body).encode())
    with opener.open(q,timeout=180) as response:return response.read(),response.headers
offer=json.loads(http('GET','/api/headless/discovery/contract')[0])
ack=json.loads(http('POST','/api/headless/discovery/contract/ack',{'challenge':offer['challenge'],'contract_digest':offer['contract_digest']})[0])
body={'scene':doc,'profile':'full','targetWidth':960,'targetHeight':540}
pre,headers=http('POST','/api/headless/scenes/timeline/preflight',body,ack['receipt']);checked=json.loads(pre);assert checked['ready'] and checked['frameCount']==300
movie,headers=http('POST','/api/headless/scenes/timeline/video',body,ack['receipt'])
assert headers['X-Trazo-Contract-Mode']=='required' and headers['X-Trazo-Contract-Digest']==offer['contract_digest']
assert headers['X-Scene-Frames']=='300' and headers['X-Scene-Sha256']==hashlib.sha256(movie).hexdigest()
dest=OUT/'public-auto-overview.mp4';dest.write_bytes(movie)
probe=json.loads(subprocess.run(['ffprobe','-v','error','-select_streams','v:0','-count_frames','-show_entries','stream=codec_name,width,height,nb_read_frames','-of','json',str(dest)],capture_output=True,check=True).stdout)
assert probe['streams']==[{'codec_name':'h264','width':960,'height':540,'nb_read_frames':'300'}]
subprocess.run(['ffmpeg','-v','error','-i',str(dest),'-f','null','-'],capture_output=True,check=True)
report['nativeVideo']={'frames':300,'sha256':hashlib.sha256(movie).hexdigest(),'fullDecode':True}
(OUT/'auto-parity.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report,indent=2))
