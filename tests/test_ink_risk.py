"""Native raw detector advisory is bounded and non-mutating."""
from io import BytesIO
import base64
from PIL import Image, ImageDraw
import numpy as np
import pytest
from studio.app import _preview_mask, _mask_png
from svg_generator.image import prepare_image, PreparedImage
from svg_generator.models import TraceOptions
from svg_generator.ink_risk import broad_ink_risk, MAX_EDGE, MAX_REGIONS
from tests.test_headless_contract_gate import http, bootstrap


def fixture(kind, ink='black', size=(480, 320)):
    im = Image.new('RGBA', size, 'white')
    d = ImageDraw.Draw(im)
    d.rectangle((15, 15, 180, 95), outline=ink, width=3)
    d.line((25, 240, 200, 200), fill=ink, width=4)
    if kind == 'hatch':
        for x in range(250, 400, 7):
            d.line((x, 40, x, 150), fill=ink, width=2)
    elif kind == 'transparent':
        d.rectangle((250, 40, 400, 150), fill=(0, 0, 0, 0))
    elif kind != 'line':
        d.rectangle((250, 40, 400, 150), fill=kind)
    b = BytesIO(); im.save(b, format='PNG'); return b.getvalue()


@pytest.mark.parametrize('kind,ink,mode,threshold,status',[
    ('line','black','neutral',90,'clear'),
    ('hatch','black','all',150,'clear'),
    ('transparent','black','all',150,'clear'),
    ('#646464','black','neutral',70,'clear'),
    ('#646464','black','neutral',150,'review'),
    ('black','black','neutral',90,'review'),
    ('#302010','black','all',90,'review'),
    ('black','magenta','magenta',150,'clear'),
    ('magenta','magenta','magenta',0,'review'),
])
def test_actual_detector_selection(kind,ink,mode,threshold,status):
    source=fixture(kind,ink);p=prepare_image(source,TraceOptions(ink_mode=mode,threshold=threshold));before=p.mask.copy()
    r=broad_ink_risk(p);assert r==broad_ink_risk(p) and r['status']==status
    assert r['threshold_used']==(None if mode=='magenta' else threshold)
    assert r['scope']=='detector_original' and r['artistic_validation']=='NOT_VERIFIED' and np.array_equal(before,p.mask)
    if status=='review':
        assert r['region_count']==1;box=r['regions'][0]
        assert box['x']<=250 and box['x']+box['width']>=400 and box['y']<=40 and box['y']+box['height']>=150
    else: assert r['regions']==[]


def test_preview_diagnostics_only_is_same_and_does_not_change_effective_mask():
    source=fixture('#646464');p=prepare_image(source,TraceOptions(ink_mode='neutral',threshold=150))
    full=_preview_mask(source,150,'neutral','none',False,'trace');only=_preview_mask(source,150,'neutral','none',False,'trace',diagnostics_only=True)
    assert full['ink_risk']==only['ink_risk']==broad_ink_risk(p) and 'mask_preview_png' not in only
    assert np.array_equal(np.asarray(Image.open(BytesIO(base64.b64decode(full['mask_preview_png']))))==0,p.mask)
    assert full['ink_risk']['region_count']==1
    assert _preview_mask(source,70,'neutral','none',False,'trace')['ink_risk']['status']=='clear'
    # The advisory is intentionally raw; later suppression/edits retain separate semantics.
    edited=_preview_mask(source,150,'neutral','none',False,'trace',mask_edits=[{'mode':'remove','size':80,'points':[[300,95]]}])
    assert edited['ink_risk']==full['ink_risk'] and edited['mask_preview_png']!=full['mask_preview_png']


def test_large_bounded_sorted_and_narrow_source():
    mask=np.zeros((2048,3072),dtype=bool)
    for y in range(100,2000,350):
        for x in range(100,3000,350):mask[y:y+170,x:x+170]=True
    p=PreparedImage(3072,2048,mask,None,'#000000',0.,(),None,None,None,90,'neutral')
    r=broad_ink_risk(p);assert max(r['sample_width'],r['sample_height'])==MAX_EDGE and r['region_count']>MAX_REGIONS and len(r['regions'])==MAX_REGIONS
    assert r['regions']==sorted(r['regions'],key=lambda x:(-x['core_pixels'],x['y'],x['x'],x['width'],x['height']))
    p=PreparedImage(1000,1,np.ones((1,1000),dtype=bool),None,'#000000',0.,(),None,None,None,90,'neutral')
    assert broad_ink_risk(p)['status']=='insufficient_scale'


def test_headless_simulation_matches_studio_and_keeps_revision(http):
    _, receipt=bootstrap(http)
    def call(method,path,body=None,guarded=True):
        status,result=http(method,path,body,receipt=receipt if guarded else None);assert status==200,result;return result
    source=fixture('#646464');prefix='/api/headless/sessions';session=call('POST',prefix,{})['session_id'];url=f'{prefix}/{session}'
    created=call('POST',url+'/projects/create-source',{'source':{'name':'risk-synthetic.png','type':'image/png','data':base64.b64encode(source).decode()}})
    identity={k:created['document'][k] for k in ('document_id','revision','fingerprint')}
    for threshold,status in [(70,'clear'),(150,'review')]:
        native=call('POST',url+'/mask/simulations',{'expected':identity,'configuration':{'ink_mode':'neutral','threshold':threshold}})['simulation']
        risk=native['diagnostics']['ink_risk'];assert risk['status']==status
        assert risk==_preview_mask(source,threshold,'neutral','none',False,'trace',diagnostics_only=True)['ink_risk']
        assert call('GET',url+'/state',guarded=False)['document']['revision']==identity['revision']
