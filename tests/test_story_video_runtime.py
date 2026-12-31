"""Story orchestration failure tests; actual native MP4 is independent QA."""
import asyncio
import base64
from hashlib import sha256
from pathlib import Path
from threading import Event
from time import monotonic

import pytest
from fastapi import HTTPException
from studio.headless import story_video as V
from studio.headless import execution_api


class Request:
    async def is_disconnected(self):return False


class Slots:
    def __init__(self):self.active=0;self.releases=0
    async def acquire(self):self.active+=1
    def release(self):self.active-=1;self.releases+=1


def fixture():
    fp='f'*64;rows=[];segments=[];checks=[];plans=[];start=0
    for i,duration in enumerate([2,1]):
        sid=f'scene{i}';localfp=str(i)*64;scene={'timeline':{'durationFrames':duration},'canvas':{'width':320,'height':240}}
        if i==1:scene['audio']={'version':1}
        rows.append({'id':sid,'scene':scene})
        segments.append({'sceneId':sid,'sceneIndex':i,'startFrame':start,'endFrame':start+duration,'durationFrames':duration,'sceneFingerprint':localfp})
        checks.append({'sceneId':sid,'startFrame':start,'endFrame':start+duration,'preflight':{'fingerprint':localfp,'ready':True}})
        plans.append({'sceneSamples':duration*1600} if 'audio' in scene else None);start+=duration
    story={'scenes':rows}
    checked={'fingerprint':fp,'profile':'preview','output':{'width':320,'height':240},'frameCount':start,'fps':30,'scenes':checks,'ready':True,'encoderAvailable':True}
    plan={'fingerprint':fp,'width':320,'height':240,'count':start,'fps':30,'segments':segments,'audioPlans':plans}
    return story,checked,plan


def frame(plan,index,bad=False):
    seg=next(s for s in plan['segments'] if s['startFrame']<=index<s['endFrame']);local=index-seg['startFrame'];png=f'fixture bytes {index}'.encode()
    return {'pngEncoding':V.VIDEO_FAST_PNG,'data':base64.b64encode(png).decode(),'sha256':('x'*64 if bad else sha256(png).hexdigest()),'fingerprint':plan['fingerprint'],'width':plan['width'],'height':plan['height'],
        'evaluation':{'frameIndex':index,'fps':30,'durationFrames':plan['count'],'sceneId':seg['sceneId'],'sceneIndex':seg['sceneIndex'],
          'sceneFingerprint':seg['sceneFingerprint'],'sceneStartFrame':seg['startFrame'],'sceneDurationFrames':seg['durationFrames'],
          'localFrame':local,'scene':{'frameIndex':local,'fps':30,'durationFrames':seg['durationFrames']}}}


def test_verification_rejects_mismatched_segment_and_frame():
    story,checked,plan=fixture();assert V._check_plan(story,checked,plan)==(320,240,3)
    value=frame(plan,2);assert V._verify_frame(value,plan,2,plan['segments'][1],expected_encoding=V.VIDEO_FAST_PNG)==b'fixture bytes 2'
    value['evaluation']['sceneFingerprint']='x'*64
    with pytest.raises(HTTPException) as error:V._verify_frame(value,plan,2,plan['segments'][1],expected_encoding=V.VIDEO_FAST_PNG)
    assert error.value.detail['code']=='INVALID_RESULT';plan['audioPlans'][1]['sceneSamples']=1601
    with pytest.raises(HTTPException) as error:V._check_plan(story,checked,plan)
    assert error.value.detail['code']=='INVALID_RESULT'


def test_encoder_step_cancels_blocked_write_and_joins_worker(monkeypatch):
    entered=Event();cancelled=Event();settled=Event();encoder={'cancel':cancelled}
    class Disconnect:
        async def is_disconnected(self):return entered.is_set()
    def blocked(job):entered.set();assert cancelled.wait(3);settled.set()
    monkeypatch.setattr(V,'cancel_encoder',lambda job:job['cancel'].set())
    with pytest.raises(HTTPException) as error:asyncio.run(V._encoder_step(Disconnect(),encoder,monotonic()+5,blocked))
    assert error.value.detail['code']=='CANCELLED' and cancelled.is_set() and settled.is_set()


@pytest.mark.parametrize('bad_frame',[False,True])
def test_one_encoder_single_mux_and_cleanup_on_native_frame_failure(monkeypatch,tmp_path,bad_frame):
    story,checked,plan=fixture();events=[];slots=Slots();output=tmp_path/'video.mp4'
    async def preflight(*args):return checked
    def execute(payload,**kw):
        action=payload['action'];events.append(action)
        if action=='story_timeline_prepare':return {'_worker_id':0,'result':plan}
        if action=='story_timeline_prepared_frame':
            assert payload['frameEncoding']==V.VIDEO_FAST_PNG
            return {'result':frame(plan,payload['frameIndex'],bad_frame and payload['frameIndex']==1)}
        if action=='story_timeline_release':return {'result':{'released':True}}
        raise AssertionError(action)
    def start(width,height,fps,count,crf,**kw):events.append('encoder');assert (width,height,fps,count)==(320,240,30,3);output.write_bytes(b'complete fixture');return {'output':str(output),'cancel':Event()}
    def append(job,index,png):events.append(f'append{index}');assert png==f'fixture bytes {index}'.encode()
    def finish(job):events.append('finish')
    def mux(job,s,plans):events.append('mux');assert s is story and plans==[None,{'sceneSamples':1600}];return {'samples':4800,'sampleRate':48000,'channels':2,'codec':'aac'}
    def verify(job):events.append('decode')
    def cleanup(job):events.append('cleanup');Path(job['output']).unlink(missing_ok=True)
    for key,value in {'preflight':preflight,'_execute':execute,'start_encoder':start,'append_frame':append,'finish_job':finish,'mux_story_audio':mux,'verify_decoding':verify,'cleanup':cleanup}.items():monkeypatch.setattr(V,key,value)
    monkeypatch.setattr(execution_api,'_slots',slots)
    if bad_frame:
        with pytest.raises(HTTPException) as error:asyncio.run(V.video_response(story,'preview',Request()))
        assert error.value.detail['code']=='INVALID_RESULT' and not any(x in events for x in ('finish','mux','decode'))
    else:
        async def run():
            response=await V.video_response(story,'preview',Request());assert response.headers['x-story-frames']=='3';assert response.headers['x-story-audio-samples']=='4800';assert response.headers['x-story-sha256']==sha256(b'complete fixture').hexdigest();await response.background()
        asyncio.run(run());assert events.count('mux')==events.count('finish')==events.count('decode')==1
        assert [x for x in events if x.startswith('append')]==['append0','append1','append2'];assert events.index('story_timeline_release')<events.index('mux')
    assert events.count('encoder')==events.count('story_timeline_release')==events.count('cleanup')==1
    assert slots.active==0 and slots.releases==1 and not output.exists()


def test_release_retry_only_shared_worker_saturation(monkeypatch):
    calls=[]
    def execute(payload,**kw):
        calls.append(payload)
        if len(calls)==1:raise V._error(503,'WORKER_SATURATED','busy')
        return {'result':{'released':True}}
    monkeypatch.setattr(V,'_execute',execute);assert asyncio.run(V._release(0,'fixture')) is True;assert len(calls)==2
    monkeypatch.setattr(V,'_execute',lambda *a,**k:(_ for _ in ()).throw(V._error(503,'WORKER_LOST','recycled')))
    assert asyncio.run(V._release(0,'fixture')) is True
    monkeypatch.setattr(V,'_execute',lambda *a,**k:(_ for _ in ()).throw(V._error(500,'INVALID_RESULT','bad release')))
    assert asyncio.run(V._release(0,'fixture')) is False


@pytest.mark.parametrize('bad', ['encoding', 'payload', 'digest', 'missing'])
def test_private_video_png_receipt_rejects_bad_encoding_payload_or_digest(bad):
    _, _, plan = fixture()
    value = frame(plan, 1)
    if bad == 'encoding': value['pngEncoding'] = 'canonical'
    elif bad == 'payload': value['data'] = '%%%'
    elif bad == 'digest': value['sha256'] = '0'*64
    else: del value['pngEncoding']
    with pytest.raises(HTTPException) as error:
        V._verify_frame(value, plan, 1, plan['segments'][0],expected_encoding=V.VIDEO_FAST_PNG)
    assert error.value.detail['code'] == 'INVALID_RESULT'



def test_story_shared_verifier_keeps_gif_canonical_and_rejects_mode_crossover():
    _, _, plan = fixture(); value = frame(plan, 1); segment = plan['segments'][0]
    with pytest.raises(HTTPException) as error:
        V._verify_frame(value,plan,1,segment)
    assert error.value.detail['code']=='INVALID_RESULT'
    assert V._verify_frame(value,plan,1,segment,expected_encoding=V.VIDEO_FAST_PNG)==b'fixture bytes 1'
    del value['pngEncoding']
    assert V._verify_frame(value,plan,1,segment)==b'fixture bytes 1'
    with pytest.raises(HTTPException) as error:
        V._verify_frame(value,plan,1,segment,expected_encoding=V.VIDEO_FAST_PNG)
    assert error.value.detail['code']=='INVALID_RESULT'
