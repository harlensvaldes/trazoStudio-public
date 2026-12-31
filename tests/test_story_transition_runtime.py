"""Adversarial independent Python validation of an inserted Story bridge."""
import base64
import copy
from hashlib import sha256

import pytest
from fastapi import HTTPException
from studio.headless import story_video as V
from studio.headless.quick_gif import _validate_native_plan, _total


def fixture():
    story = {'scenes': [{'id':'a','scene':{'timeline':{'durationFrames':4}}},
                        {'id':'b','scene':{'timeline':{'durationFrames':6}},
                         'transition':{'mode':'push-left','durationFrames':3,'placement':'between'}}]}
    segments, bridges, count = V._story_layout(story)
    for i, seg in enumerate(segments):
        seg['sceneFingerprint'] = str(i)*64
    checked = {'fingerprint':'f'*64,'frameCount':count,'fps':30,'output':{'width':64,'height':64},
               'scenes':[{**s,'preflight':{'fingerprint':s['sceneFingerprint']}} for s in segments],
               'bridges':copy.deepcopy(bridges)}
    plan = {'fingerprint':'f'*64,'count':count,'fps':30,'width':64,'height':64,'segments':segments,
            'bridges':bridges,'audioPlans':[None,None]}
    png = b'fixture'
    bridge = bridges[0]
    ev = {**{k:v for k,v in bridge.items() if k != 'durationFrames'},
          'kind':'transition','frameIndex':5,'fps':30,'durationFrames':13,
          'transitionDurationFrames':3,'offset':1,'progress':.5,
          'fromSceneFingerprint':'0'*64,'toSceneFingerprint':'1'*64,
          'fromScene':{'frameIndex':3,'fps':30,'durationFrames':4},
          'toScene':{'frameIndex':0,'fps':30,'durationFrames':6}}
    value = {'fingerprint':'f'*64,'width':64,'height':64,'data':base64.b64encode(png).decode(),
             'sha256':sha256(png).hexdigest(),'evaluation':ev}
    return story, checked, plan, value


def test_native_bridge_plan_and_frame_verify_exact_identity_and_reject_tampering():
    story, checked, plan, value = fixture()
    assert V._check_plan(story,checked,plan)==(64,64,13)
    assert V._interval_at(plan,5)==plan['bridges'][0]
    assert V._verify_frame(value,plan,5,plan['bridges'][0])==b'fixture'
    for key,bad in [('progress',.25),('fromSceneFingerprint','x'*64),('toScene',None),
                    ('scene',{}),('transitionDurationFrames',2),('fromLocalFrame',0)]:
        invalid=copy.deepcopy(value);invalid['evaluation'][key]=bad
        with pytest.raises(HTTPException) as exc:V._verify_frame(invalid,plan,5,plan['bridges'][0])
        assert exc.value.detail['code']=='INVALID_RESULT'
    invalid=copy.deepcopy(plan);invalid['bridges'][0]['startFrame']=3
    with pytest.raises(HTTPException):V._check_plan(story,checked,invalid)


def test_gif_plan_accounts_for_bridge_only_range():
    story,checked,plan,_=fixture()
    assert _total('story',story)==13
    checked['frameRange']={'startFrame':4,'endFrameExclusive':7}
    checked['bridges'][0]['selected']=True
    _validate_native_plan('story',story,checked,plan)
    checked['bridges'][0]['selected']=False
    with pytest.raises(HTTPException):_validate_native_plan('story',story,checked,plan)