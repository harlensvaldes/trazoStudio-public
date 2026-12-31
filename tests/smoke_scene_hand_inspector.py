'''Real Edge hand inspector acceptance, actual MP4 and local Story inheritance.
Starts its own ephemeral candidate service; no existing user service touched.
'''
from pathlib import Path
import base64,hashlib,json,os,socket,subprocess,sys,time
from urllib.request import build_opener,ProxyHandler,Request
from urllib.error import URLError
from playwright.sync_api import sync_playwright
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'.work'/'artist010-hand-ui';QUICK=os.environ.get('TRAZO_HAND_UI_QUICK')=='1';OUT.mkdir(parents=True,exist_ok=True)
SRC=ROOT/'.work/public-cactus-generated.trazo'
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
BASE=f'http://127.0.0.1:{port}';env=os.environ.copy();env.pop('TRAZO_HEADLESS_CONTRACT_MODE',None)
proc=subprocess.Popen([sys.executable,'-m','uvicorn','studio.app:app','--host','127.0.0.1','--port',str(port)],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
opener=build_opener(ProxyHandler({}))
def save(page,name):
    with page.expect_download(timeout=60000) as event:page.locator('#scene-save').click()
    dest=OUT/(name+'.scene');event.value.save_as(dest)
    return json.loads(dest.read_bytes())
def seek(page,n):
    page.locator('#scene-timeline-seek').evaluate('(e,n)=>{e.value=n;e.dispatchEvent(new Event("input",{bubbles:true}));}',n)
    page.wait_for_function('n=>{const c=document.querySelector("#scene-timeline-live-canvas");return !c.hidden&&c.dataset.frameIndex===String(n)}',arg=n,timeout=60000)
    return page.locator('#scene-timeline-live-canvas').evaluate('c=>c.toDataURL("image/png")')
def select(page,index=0):
    page.locator('#scene-layers button').nth(index).click()
    page.wait_for_function('document.querySelector("#scene-context-element").getAttribute("aria-selected")==="true"')
def open_scene(page,path):
    page.locator('#scene-open-file').set_input_files(str(path))
    page.wait_for_function('document.querySelector("#scene-layer-count").textContent.trim()==="1"',timeout=60000)
    select(page)
def sha(data):return hashlib.sha256(data).hexdigest()
try:
    for _ in range(250):
        if proc.poll() is not None:raise RuntimeError('Candidate service exited')
        try:
            with opener.open(BASE+'/api/headless/discovery',timeout=5) as r:r.read()
            break
        except URLError:time.sleep(.15)
    else:raise RuntimeError('Candidate service did not start')
    fixture=r'''
const fs=require('fs'),p=require('path'),D=require('./studio/static/scene-document.js'),asset=D.resource(fs.readFileSync(process.argv[2],'utf8'));
for(const [name,w,h] of [['landscape',640,360],['portrait',360,640],['square',640,640]]){
 let s=D.create({title:'Original hand '+name,width:w,height:h});const apply=o=>s=D.apply(s,o,{expected:D.fingerprint(s)});
 apply({op:'add',asset,id:'goat'});apply({op:'update',id:'goat',changes:{x:w/2,y:h/2,scale:Math.min(w,h)*.58/asset.width,rotation:12}});
 apply({op:'enableTimeline'});
 if(name==='portrait'){apply({op:'enableStrokeTimeline'});let c=s.timeline.clips[0];apply({op:'splitTimelineClip',clipId:c.clipId,newClipId:'p2',strokeIds:c.strokeIds.slice(0,Math.floor(c.strokeIds.length/2)),label:'Part A',firstDurationFrames:30});apply({op:'reorderTimelineParts',clipIds:['p2',c.clipId]});apply({op:'setCamera',camera:{keyframes:[{id:'one',frameIndex:0,centerX:.5,centerY:.5,zoom:1,easing:'linear'},{id:'two',frameIndex:60,centerX:.5,centerY:.5,zoom:1.15,easing:'linear'}]}})}
 fs.writeFileSync(p.join(process.argv[1],name+'.scene'),D.serialize(s));
}'''
    subprocess.run(['node','-e',fixture,str(OUT),str(SRC)],cwd=ROOT,check=True)
    records={};errors=[];requests=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=EDGE,headless=True,args=['--lang=en-US'])
        for name in (('landscape',) if QUICK else ('landscape','portrait','square')):
            page=browser.new_page(viewport={'width':1500,'height':1000},locale='en-US',accept_downloads=True)
            page.add_init_script(SAVE_DOWNLOAD_DOUBLE);page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:requests.append(r.url));page.set_default_timeout(20000)
            page.goto(BASE+'/scene');original=json.loads((OUT/(name+'.scene')).read_bytes());open_scene(page,OUT/(name+'.scene'))
            hand=page.locator('#scene-element-hand');size=page.locator('#scene-hand-size');motion=page.locator('#scene-hand-motion');entrance=page.locator('#scene-element-entrance')
            assert hand.input_value()=='none' and not size.is_visible() and not motion.is_visible()
            assert hand.locator('option').count()==5
            old=seek(page,15 if name=='portrait' else 45);page.locator('#scene-timeline-edit').click()
            select(page);hand.select_option('D');assert size.input_value()=='90' and motion.input_value()=='NATURAL-LITE'
            state=save(page,name+'-enabled');assert state['elements'][0]['hand']=={'assetId':'D','size':90,'motion':'NATURAL-LITE'}
            assert state['timeline']==original['timeline'] and state['assets']==original['assets']
            assert {k:v for k,v in state['elements'][0].items() if k!='hand'}==original['elements'][0]
            if name=='landscape':
                for choice in ('A','B','C','D'):
                    hand.select_option(choice);assert size.input_value()=='90'
                size.fill('7');size.press('Tab');assert size.input_value()=='90'
                size.fill('120');size.press('Enter');assert size.input_value()=='120'
                motion.select_option('CLASSIC')
                changed=save(page,'landscape-changed');assert changed['elements'][0]['hand']=={'assetId':'D','size':120,'motion':'CLASSIC'}
                page.locator('#scene-undo').click();assert motion.input_value()=='NATURAL-LITE'
                page.locator('#scene-undo').click();assert size.input_value()=='90'
                page.locator('#scene-redo').click();assert size.input_value()=='120'
                page.locator('#scene-undo').click();assert size.input_value()=='90'
                entrance.select_option('fade');assert entrance.input_value()=='draw' and hand.input_value()=='D'
                assert 'Choose None' in page.locator('#scene-banner').inner_text()
            handsnap=save(page,name+'-approved');assert handsnap==state
            page.locator('#scene-open-file').set_input_files(str(OUT/(name+'-approved.scene')))
            page.wait_for_function('document.querySelector("#scene-layer-count").textContent.trim()==="1"');select(page)
            assert hand.input_value()=='D' and size.input_value()=='90'
            i=15 if name=='portrait' else 45;actual=seek(page,i);assert actual!=old
            page.locator('#scene-timeline-live-canvas').scroll_into_view_if_needed();page.locator('#scene-hand-controls').scroll_into_view_if_needed()
            page.screenshot(path=str(OUT/(name+'-hand-ui.png')))
            (OUT/(name+'-native-preview.png')).write_bytes(base64.b64decode(actual.split(',')[1]))
            assert seek(page,i)==actual
            page.locator('#scene-timeline-edit').click();select(page)
            page.locator('[data-theme-toggle]').click();page.locator('#scene-hand-controls').scroll_into_view_if_needed()
            if name=='landscape':page.screenshot(path=str(OUT/'landscape-dark.png'))
            if name=='landscape':
                page.locator('#scene-duplicate').click()
                duplicate=save(page,'landscape-duplicated')
                assert len(duplicate['elements'])==2 and all(e['hand']==state['elements'][0]['hand'] for e in duplicate['elements'])
                hand.select_option('none');only_original=save(page,'landscape-duplicate-off')
                assert only_original['elements'][0]['hand']==state['elements'][0]['hand'] and 'hand' not in only_original['elements'][1]
                page.locator('#scene-undo').click();page.locator('#scene-undo').click();assert save(page,'landscape-duplicate-undone')==state
                select(page)
            if name=='landscape' and not QUICK:
                # Export actual native MP4 using the visible Studio control (not an alternate renderer).
                with page.expect_download(timeout=180000) as event:page.locator('#scene-timeline-export').click()
                event.value.save_as(OUT/'native-hand-studio.mp4')
            # Clearing the hand restores the original serialized project exactly.
            hand.select_option('none');assert save(page,name+'-cleared')==original
            page.locator('#scene-undo').click();assert hand.input_value()=='D'
            page.locator('#scene-redo').click();assert hand.input_value()=='none'
            if name=='landscape':
                entrance.select_option('fade');assert hand.is_disabled() and not size.is_visible()
                assert 'Draw strokes' in page.locator('#scene-hand-note').inner_text()
                entrance.select_option('draw');assert not hand.is_disabled()
            if name=='portrait':
                assert entrance.is_disabled() and not hand.is_disabled()
                assert state['timeline']['clips'][0]['clipId']=='p2'
            records[name]={'baseline':sha(old.encode()),'hand':sha(actual.encode()),'timelineUnchanged':True,'clearExact':True}
            page.close()
        if QUICK:
            assert not errors,errors;browser.close(); print(json.dumps({'duplicateIndependence':'PASS','undoExact':True,'browserErrors':errors}));sys.exit(0)
        # Story UI uses actual saved portrait B2 Scene and the same local player.
        page=browser.new_page(viewport={'width':1400,'height':900});page.on('pageerror',lambda e:errors.append(str(e)));page.goto(BASE+'/story')
        scene=json.loads((OUT/'portrait-approved.scene').read_bytes());story={'format':'trazo-story','version':1,'title':'Hand inheritance','canvas':{k:scene['canvas'][k] for k in ('width','height')},'scenes':[{'id':'one','scene':scene}]}
        result=page.evaluate('''async story=>{const p=await StoryInteractive.prepare(story,{profile:'preview'});try{const f=await p.frame(15);return {hand:f.evaluation.scene.hand,data:f.canvas.toDataURL("image/png")}}finally{p.dispose()}}''',story)
        assert result['hand']['elementId']=='goat' and result['hand']['assetId']=='D'
        (OUT/'story-b2-hand.png').write_bytes(base64.b64decode(result['data'].split(',')[1]));browser.close()
    assert not errors,errors
    out=OUT/'native-hand-studio.mp4'
    probe=subprocess.run([env['TRAZO_FFPROBE'],'-v','error','-count_frames','-show_entries','stream=codec_type,width,height,avg_frame_rate,nb_read_frames:format=duration','-of','json',str(out)],capture_output=True,check=True)
    meta=json.loads(probe.stdout);v=meta['streams'][0];assert len(meta['streams'])==1 and v['codec_type']=='video' and (v['width'],v['height'])==(640,360) and v['avg_frame_rate']=='30/1' and v['nb_read_frames']=='150'
    subprocess.run([env['TRAZO_FFMPEG'],'-v','error','-i',str(out),'-f','null','-'],capture_output=True,check=True)
    assert sum('/timeline/video' in r for r in requests)==1 and not any('/timeline/frame' in r for r in requests)
    receipt={'formats':records,'storyHand':result['hand'],'mp4':meta,'sha256':sha(out.read_bytes()),'decoded':True,'browserErrors':errors}
    (OUT/'receipt.json').write_text(json.dumps(receipt,indent=2));print(json.dumps(receipt))
finally:
    if proc.poll() is None:
        proc.terminate()
        try:proc.wait(timeout=10)
        except subprocess.TimeoutExpired:proc.kill();proc.wait(timeout=10)
