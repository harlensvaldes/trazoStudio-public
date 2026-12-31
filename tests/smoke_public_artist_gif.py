"""Real Edge UI Quick Preview GIF delivery, using only the generated public Illustration."""
from pathlib import Path
import hashlib, json, os, subprocess
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1];OUT=ROOT/'.work/public-artist-gif';OUT.mkdir(parents=True,exist_ok=True)
BASE=os.environ['TRAZO_SCENE_TEST_URL'];assert BASE.startswith('http://127.0.0.1:')
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
subprocess.run(['node','-e',"""const fs=require('fs'),p=require('path'),S=require('./studio/static/scene-document'),D=require('./studio/static/story-document');
const a=S.resource(fs.readFileSync(process.argv[1],'utf8'));let s=S.create({title:'Public cactus drawing',width:320,height:180});const apply=o=>s=S.apply(s,o,{expected:S.fingerprint(s)});apply({op:'add',asset:a,id:'a'});apply({op:'update',id:'a',changes:{x:160,y:90,scale:.1}});apply({op:'enableTimeline'});apply({op:'enableStrokeTimeline'});let c=s.timeline.clips[0];apply({op:'setTimeline',timeline:{...s.timeline,durationFrames:36,clips:[{...c,startFrame:0,durationFrames:30}]}});apply({op:'setHand',id:'a',hand:{assetId:'D',size:80,motion:'CLASSIC'}});let t=D.create({title:'Public cactus Story',width:320,height:180});t=D.apply(t,{op:'addScene',id:'first',scene:s});t=D.apply(t,{op:'addScene',id:'second',scene:s});fs.writeFileSync(p.join(process.argv[2],'sample.scene'),S.serialize(s));fs.writeFileSync(p.join(process.argv[2],'sample.story'),D.serialize(t));""",str(ROOT/'.work/public-cactus-generated.trazo'),str(OUT)],cwd=ROOT,check=True)
records={}
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=EDGE)
    for kind in ('scene','story'):
        ctx=browser.new_context(viewport={'width':1366,'height':768},accept_downloads=True);p=ctx.new_page();errors=[];requests=[];responses=[]
        p.on('pageerror',lambda e:errors.append(str(e)));p.on('request',lambda r:requests.append(r.url));p.on('response',lambda r:responses.append((r.url,r.status,r.headers)) if '/timeline/gif' in r.url else None)
        p.goto(BASE+'/'+kind,wait_until='networkidle');p.locator(f'#{kind}-open-file').set_input_files(str(OUT/f'sample.{kind}'));p.wait_for_function("k=>document.querySelector('#'+k+'-banner-text').textContent.includes(k[0].toUpperCase()+k.slice(1)+' opened')",arg=kind)
        p.locator('#scene-timeline-gif-preview' if kind=='scene' else '#story-gif-preview').click();p.locator('#gif-preview-dialog').wait_for(state='visible');p.locator('#gif-preview-start').fill('0');p.locator('#gif-preview-duration').fill('0.4');assert p.locator('#gif-preview-submit').is_enabled()
        with p.expect_download(timeout=120000) as event:p.locator('#gif-preview-submit').click()
        out=OUT/f'{kind}.gif';event.value.save_as(out);raw=out.read_bytes();p.wait_for_function("k=>document.querySelector('#'+k+'-banner-text').textContent.includes('GIF preview generated')",arg=kind)
        with Image.open(out) as im:
            assert im.format=='GIF' and im.info['loop']==0 and im.size==(320,180);delays=[]
            for i in range(im.n_frames):im.seek(i);im.load();delays.append(im.info['duration'])
            assert sum(delays)==400 and all(d%100==0 for d in delays)
        [entry]=[r for r in responses if r[0].endswith('/timeline/gif')];assert entry[1]==200;h=entry[2];assert h[f'x-{kind}-sha256']==hashlib.sha256(raw).hexdigest();assert h[f'x-{kind}-frames']=='4';assert h['x-trazo-contract-mode']=='required';assert len(h[f'x-{kind}-preflight-sha256'])==64
        assert not errors and not any('/timeline/video' in r for r in requests)
        records[kind]={'durationMs':sum(delays),'sha256':hashlib.sha256(raw).hexdigest(),'noMP4Request':True,'pageErrors':errors};ctx.close()
    browser.close()
(OUT/'receipt.json').write_text(json.dumps(records,indent=2));print(json.dumps(records))
