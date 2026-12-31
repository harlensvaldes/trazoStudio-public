"""Cross-capability native proof: GIF sampling with original drawing hand, camera,
caption and Story fade. Uses only a saved authorized Illustration; GIF is silent.
Actual strict HTTP native frames independently reconstructed as expected GIF.
"""
from io import BytesIO
import base64
from hashlib import sha256
from PIL import Image, ImageChops
from studio.animation import encode_gif
from tests.test_headless_contract_gate import ROOT, http, bootstrap

SCENE='/api/headless/scenes'
STORY='/api/headless/stories'


def test_native_hand_camera_caption_story_gif_same_samples_and_legacy(http):
    offered,receipt=bootstrap(http)
    def post(path,body,guarded=True):
        status,result,headers=http('POST',path,body,receipt=receipt if guarded else None,with_headers=True)
        assert status==200,(path,status,result if isinstance(result,dict) else 'binary error')
        if guarded:
            assert headers['x-trazo-contract-digest']==offered['contract_digest']
            assert headers['x-trazo-contract-mode']=='required'
        return result,headers
    def inspect(kind,doc):
        route=SCENE if kind=='scene' else STORY
        return post(route+'/inspect',{kind:doc},False)[0]
    def apply(kind,doc,operation):
        route=SCENE if kind=='scene' else STORY
        fp=inspect(kind,doc)['fingerprint']
        return post(route+'/apply',{kind:doc,'expected':fp,'operation':operation})[0][kind]
    def native_frame(kind,doc,index):
        route=SCENE if kind=='scene' else STORY
        result,_=post(route+'/timeline/frame',{kind:doc,'profile':'preview','frameIndex':index})
        raw=base64.b64decode(result['data'],validate=True)
        assert sha256(raw).hexdigest()==result['sha256']
        assert result['evaluation']['frameIndex']==index
        return result,raw
    def gif_proof(kind,doc,start,end,samples):
        route=SCENE if kind=='scene' else STORY
        fp=inspect(kind,doc)['fingerprint']
        body={kind:doc,'profile':'preview','startFrame':start,'endFrameExclusive':end,'expected':fp,'targetWidth':320,'targetHeight':180}
        pre,hp=post(route+'/timeline/gif/preflight',body,False)
        prefix='x-'+kind+'-'
        assert pre['ready'] and pre['sampleIndices']==samples and pre['sampleCount']==len(samples)
        assert pre['durationMs']==100*len(samples) and pre['audio'] is False
        actual,h=post(route+'/timeline/gif',body)
        assert h[prefix+'sha256']==sha256(actual).hexdigest()
        assert h[prefix+'preflight-sha256']==hp[prefix+'preflight-sha256']
        assert h[prefix+'fingerprint']==fp and int(h[prefix+'frames'])==len(samples)
        refs=[native_frame(kind,doc,i) for i in samples]
        # Independent stateless native frame endpoint must match the one prepared
        # sampling path, not merely the GIF's self-reported frame count.
        expected=encode_gif([png for _,png in refs],10)
        assert actual==expected
        with Image.open(BytesIO(actual)) as gif:
            assert gif.format=='GIF' and gif.size==(320,180) and gif.info['loop']==0
            durations=[]
            for i in range(gif.n_frames):
                gif.seek(i);gif.load();durations.append(gif.info['duration'])
            assert sum(durations)==100*len(samples) and all(t>0 and t%100==0 for t in durations)
        assert inspect(kind,doc)['fingerprint']==fp # non-mutating delivery
        return pre,refs

    source=(ROOT/'.work/public-cactus-generated.trazo').read_text(encoding='utf-8-sig')
    resource={**post(SCENE+'/asset-preview',{'payload':source,'name':'QA public cactus'})[0]['resource'],'payload':source}
    scene=post(SCENE+'/create',{'title':'Hand and camera QA','width':320,'height':180})[0]['scene']
    scene=apply('scene',scene,{'op':'add','asset':resource,'id':'subject'})
    scene=apply('scene',scene,{'op':'update','id':'subject','changes':{'x':160,'y':90,'scale':180*.58/resource['width'],'rotation':17}})
    scene=apply('scene',scene,{'op':'setTimeline','timeline':{'version':1,'fps':30,'durationFrames':90,'clips':[{'elementId':'subject','startFrame':0,'durationFrames':60}]}})
    scene=apply('scene',scene,{'op':'setCamera','camera':{'keyframes':[{'id':'one','frameIndex':0,'centerX':.5,'centerY':.5,'zoom':1,'easing':'linear'},{'id':'two','frameIndex':59,'centerX':.5,'centerY':.5,'zoom':1.2,'easing':'linear'}]}})
    scene=apply('scene',scene,{'op':'setSubtitles','subtitles':{'version':1,'cues':[{'id':'cue','startFrame':0,'endFrame':60,'text':'Native hand'}]}})
    baseline=scene
    scene=apply('scene',scene,{'op':'setHand','id':'subject','hand':{'assetId':'D','size':90,'motion':'NATURAL-LITE'}})
    restored=apply('scene',scene,{'op':'setHand','id':'subject','hand':None})
    assert restored==baseline and inspect('scene',restored)['fingerprint']==inspect('scene',baseline)['fingerprint']
    pre,refs=gif_proof('scene',scene,9,27,[9,12,15,18,21,26])
    assert len(pre['nativeHandAssets'])==1 and pre['nativeHandAssets'][0]['id']=='D'
    hand_samples=[(result,png) for result,png in refs if result['evaluation'].get('hand')]
    assert hand_samples
    hand,png=hand_samples[0];ev=hand['evaluation']
    assert ev['hand']['assetSha256']==pre['nativeHandAssets'][0]['sha256']
    assert ev['subtitle']['text']=='Native hand' and ev['camera']['zoom']>1
    _,off=native_frame('scene',baseline,ev['frameIndex'])
    assert ImageChops.difference(Image.open(BytesIO(png)).convert('RGB'),Image.open(BytesIO(off)).convert('RGB')).getbbox()
    # No-hand restored Scene is exactly the original native frame.
    _,again=native_frame('scene',restored,ev['frameIndex'])
    assert again==off
    story=post(STORY+'/create',{'title':'Hand story QA','width':320,'height':180})[0]['story']
    story=apply('story',story,{'op':'addScene','id':'one','scene':scene})
    story=apply('story',story,{'op':'addScene','id':'two','scene':scene})
    story=apply('story',story,{'op':'setTransition','id':'two','transition':{'mode':'fade-black','durationFrames':6}})
    pre,refs=gif_proof('story',story,81,99,[81,84,87,90,93,98])
    assert len(pre['scenes'])==2 and all(r['preflight']['nativeHandAssets'][0]['id']=='D' for r in pre['scenes'])
    at={r['evaluation']['frameIndex']:(r,png) for r,png in refs}
    assert at[90][0]['evaluation']['fadeAlpha']==1 and Image.open(BytesIO(at[90][1])).convert('RGB').getextrema()==((0,0),(0,0),(0,0))
    assert at[98][0]['evaluation']['sceneId']=='two' and at[98][0]['evaluation']['localFrame']==8
    assert at[98][0]['evaluation']['scene']['subtitle']['text']=='Native hand'
    assert at[98][0]['evaluation']['scene'].get('hand') is not None
    local,local_png=native_frame('scene',scene,8)
    assert at[98][0]['evaluation']['fadeAlpha']==0 and at[98][1]==local_png
