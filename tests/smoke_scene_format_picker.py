"""Scene visual format picker UI/Headless acceptance. Run only on isolated candidate.
The repository, service URL and evidence directory are explicit environment values.
"""
import base64, json, os, copy, sys, subprocess
from pathlib import Path
from io import BytesIO

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
OUT=Path(os.environ['TRAZO_FORMAT_QA_OUT']).resolve()
OUT.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(ROOT/'tests'))
from project_save_browser_fixture import SAVE_DOWNLOAD_DOUBLE
from scene_smoke_http_fixture import scene_post
BASE=os.environ['TRAZO_FORMAT_QA_URL']
assert BASE.startswith('http://127.0.0.1:')
EDGE=os.environ.get('TRAZO_BROWSER_EXECUTABLE',r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe')
ASSET=ROOT/'.work/public-cactus-generated.trazo'
REAR=ASSET
SOURCE=OUT/'format-fixture.scene'
subprocess.run(['node','-e',"""const fs=require('fs'),D=require('./studio/static/scene-document'),S=require('./studio/static/scene-camera-shots');
let s=D.create({title:'Scene format acceptance',width:1920,height:1080});
for(const [id,x,y,rotation,arg] of [['one',430,460,0,1],['two',1500,650,0,2]]){
const a=D.resource(fs.readFileSync(process.argv[arg],'utf8'));const scale=500/Math.max(a.width,a.height);
s=D.apply(s,{op:'add',asset:a,id});s=D.apply(s,{op:'update',id,changes:{x,y,scale,rotation}});}
s=D.apply(s,{op:'setTimeline',timeline:{version:1,fps:30,durationFrames:300,clips:[{elementId:'one',startFrame:0,durationFrames:90},{elementId:'two',startFrame:105,durationFrames:90}]}});
s=D.apply(s,{op:'setCamera',camera:S.build(s,s,{clip:s.timeline.clips[0],mode:'fixed',pose:{centerX:.3,centerY:.45,zoom:1.75}},true)});
fs.writeFileSync(process.argv[3],D.serialize(s));""",str(ASSET),str(REAR),str(SOURCE)],cwd=ROOT,check=True)
original=SOURCE.read_bytes();doc=json.loads(original)
assert doc['canvas']['width']==1920
report={'sourceBytes':len(original),'runs':[]}
def dimensions(p):
    return p.locator('#scene-workspace-meta').inner_text().strip().replace(chr(215),'x')
def dirty(p):
    return p.locator('#scene-save-state').get_attribute('data-dirty')
def verify_same_content(a,b):
    for k in ['assets','elements','timeline','audio','subtitles']:
        assert a.get(k)==b.get(k),k
with sync_playwright() as pw:
 br=pw.chromium.launch(headless=True,executable_path=EDGE,args=['--lang=en-US'])
 for w,h in [(1920,1080),(1366,768),(900,720)]:
    ctx=br.new_context(viewport={'width':w,'height':h},accept_downloads=True)
    ctx.add_init_script(SAVE_DOWNLOAD_DOUBLE)
    p=ctx.new_page();errors=[];p.on('pageerror',lambda e: errors.append(str(e)))
    p.goto(BASE+'/scene',wait_until='networkidle')
    def open(path):
        p.locator('#scene-open-file').set_input_files(str(path));expect(p.locator('#scene-banner-text')).to_contain_text('Scene opened',timeout=60000)
    def save(name):
        with p.expect_download(timeout=60000) as ev:p.locator('#scene-save').click()
        target=OUT/(str(w)+'-'+name+'.scene');ev.value.save_as(target);expect(p.locator('#scene-save-state')).to_have_attribute('data-dirty','false')
        return json.loads(target.read_bytes()),target
    def tile(f):
        return p.locator('[data-scene-format="'+f+'"]')
    def selected(f):
        expect(tile(f)).to_have_attribute('aria-pressed','true')
        assert p.locator('[data-scene-format][aria-pressed=true]').count()==1
    def png(name):
        with p.expect_download(timeout=90000) as ev:p.locator('#scene-preview').click()
        dest=OUT/(str(w)+'-'+name+'.png');ev.value.save_as(dest);return dest
    open(SOURCE);p.locator('#scene-context-format').click()
    expect(p.locator('[data-scene-format]')).to_have_count(4);selected('landscape')
    assert dimensions(p).startswith('1920 x 1080'),dimensions(p)
    # No-op should not create a dirty state or an undo entry.
    tile('landscape').click();assert dirty(p)=='false';assert p.locator('#scene-undo').is_disabled()
    p.screenshot(path=str(OUT/(str(w)+'-landscape.png')))
    # One click changes native dimensions, not artwork transforms or timing.
    tile('portrait').click();selected('portrait');assert dimensions(p).startswith('1080 x 1920'),dimensions(p)
    assert dirty(p)=='true'
    expect(p.locator('#scene-format-outside-note')).to_be_visible()
    p.screenshot(path=str(OUT/(str(w)+'-portrait.png')))
    portrait,portrait_path=save('portrait');assert portrait['canvas']['width']==1080 and portrait['canvas']['height']==1920
    verify_same_content(doc,portrait)
    assert [k for k in portrait['camera']['keyframes'] if k['id'].startswith('auto_fixed_')]==[k for k in doc['camera']['keyframes'] if k['id'].startswith('auto_fixed_')]
    assert len([k for k in portrait['camera']['keyframes'] if k['id'].startswith('auto_fixed_')])==2
    # One Undo restores the whole canonical document, not only dimensions.
    p.locator('#scene-undo').click();selected('landscape');before,_=save('undo');assert before==doc
    p.locator('#scene-redo').click();selected('portrait');again,_=save('redo');assert again==portrait
    # Native export uses exact canvas dimensions/fingerprint.
    if w==1366:
        raw=png('composition')
        native=scene_post(BASE,'render',{'scene':portrait},timeout=120)
        assert Image.open(raw).size==(1080,1920) and raw.read_bytes()==base64.b64decode(native['data'])
    # Reopen saved portrait still selects its exact preset.
    open(portrait_path);p.locator('#scene-context-format').click();selected('portrait')
    # Keyboard accessibility + square.
    tile('square').focus();p.keyboard.press('Space');selected('square');square,_=save('square')
    assert square['canvas']['width']==square['canvas']['height']==1080
    verify_same_content(doc,square)
    # A preset is not permission to apply a pending background edit.
    p.locator('#scene-background').fill('#ff3344')
    tile('landscape').click();selected('landscape')
    assert p.locator('#scene-background').input_value()=='#ff3344'
    background,_=save('preset-background');assert background['canvas']['background']==square['canvas']['background']
    assert background['canvas']['width']==1920
    p.locator('#scene-undo').click();selected('square');square_again,_=save('preset-background-undo');assert square_again==square
    # Custom draft keeps document clean and opens/focuses dimension editing.
    tile('custom').click();selected('custom');assert dirty(p)=='false'
    p.locator('#scene-format-width').fill('640');p.locator('#scene-format-height').fill('360')
    selected('custom');assert dirty(p)=='false'
    p.locator('#scene-format-form button[type=submit]').click()
    custom,_=save('custom-640x360');assert custom['canvas']['width']==640 and custom['canvas']['height']==360
    verify_same_content(doc,custom)
    # Existing delivery caveat survives the picker, before mutation.
    p.locator('#scene-format-width').fill('321')
    expect(p.locator('#scene-format-delivery-limit')).to_contain_text('even')
    p.locator('#scene-format-width').fill('3840');p.locator('#scene-format-height').fill('2160')
    expect(p.locator('#scene-format-delivery-limit')).to_contain_text('Full HD')
    assert dirty(p)=='false'
    p.locator('#scene-format-width').fill('63')
    p.locator('#scene-format-form button[type=submit]').click();assert dirty(p)=='false'
    assert dimensions(p).startswith('640 x 360')
    if w==1366:
        # Valid odd canvas is still a Scene/PNG format, but not a native MP4.
        p.locator('#scene-format-width').fill('321');p.locator('#scene-format-height').fill('360')
        p.locator('#scene-format-form button[type=submit]').click()
        odd,_=save('odd');assert (odd['canvas']['width'],odd['canvas']['height'])==(321,360)
        assert p.locator('#scene-timeline-export').is_disabled()
        expect(p.locator('#scene-video-delivery-limit')).to_contain_text('even')
        # Legacy manual keyframes remain untouched by the same paper mutation.
        manual=copy.deepcopy(doc)
        for i,k in enumerate(manual['camera']['keyframes']):k['id']='manual_'+str(i)
        manual_file=OUT/'manual-source.scene';manual_file.write_text(json.dumps(manual,ensure_ascii=False),encoding='utf-8')
        open(manual_file);p.locator('#scene-context-format').click();tile('portrait').click()
        manual_changed,_=save('manual-portrait');assert manual_changed['camera']==manual['camera'];verify_same_content(manual,manual_changed)
    # Responsive layout fits within inspector (tiles only, not stale dropdown).
    assert p.locator('[data-scene-format]').evaluate_all('(xs)=>xs.every(x=>x.scrollWidth<=x.clientWidth+1)')
    assert not errors,errors
    report['runs'].append({'viewport':[w,h],'selectedSquare':True,'exactNative':w==1366,'noOp':True,'outsideWarning':True,'undoRedo':True,'customDraft':True,'fixedUnchanged':True,'backgroundPreserved':True,'manualKeysAndMp4Guard':w==1366,'errors':errors})
    ctx.close()
 br.close()
assert SOURCE.read_bytes()==original
(OUT/'receipt.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report,indent=2))
