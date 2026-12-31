"""Independent exact bridge PCM grid using tiny synthetic non-musical fixtures."""
from copy import deepcopy
from pathlib import Path
import pytest
from fastapi import HTTPException
from studio.headless.story_audio import write_story_pcm
from tests.test_story_audio_core import fixture, row, clip, range_for, job_for


def bridge(mode, n):
    return {'mode': mode, 'durationFrames': n, 'placement': 'between'}


def test_bridge_pcm_exact_old_scene_segments_and_silence(tmp_path):
    old, plans, expected = fixture()
    p = tmp_path / 'old.pcm'
    assert write_story_pcm(job_for(tmp_path, 13), old, plans, p) == 20800
    assert p.read_bytes() == expected
    mixed = deepcopy(old)
    mixed['scenes'][1]['transition'] = bridge('crossfade', 2)
    mixed['scenes'][2]['transition'] = bridge('push-left', 15)
    mixed['scenes'][3]['transition'] = {'mode':'fade-black','durationFrames':2}
    q = tmp_path / 'new.pcm'; assert write_story_pcm(job_for(tmp_path, 30), mixed, plans, q) == 48000
    stride = 1600*4
    # Old local blocks retained byte-for-byte; silence occupies only added grids.
    oracle = expected[:4*stride] + bytes(2*stride) + expected[4*stride:6*stride] + bytes(15*stride) + expected[6*stride:]
    actual = q.read_bytes(); assert actual == oracle
    assert actual[4*stride:6*stride] == bytes(2*stride)
    assert actual[8*stride:23*stride] == bytes(15*stride)
    assert not list(tmp_path.glob('story-local*.pcm'))
    assert old['scenes'] == fixture()[0]['scenes']


def test_bridge_all_unattached_no_stream_attached_mute_exact(tmp_path):
    a,b=row(2),row(3);b['transition']=bridge('fade-white',15)
    p=tmp_path/'silent.pcm';assert write_story_pcm(job_for(tmp_path,20),{'scenes':[a,b]},[None,None],p) is None
    assert not p.exists()
    muted=dict(version=1,**clip(10,-20,muted=True));a=row(2,muted)
    assert write_story_pcm(job_for(tmp_path,20),{'scenes':[a,b]},[range_for(muted,2),None],p)==32000
    assert p.read_bytes()==bytes(32000*4)


@pytest.mark.parametrize('which,transition,frames', [
 (0,bridge('crossfade',2),7), (1,bridge('push-left',1),6), (1,bridge('push-left',301),306),
 (1,{'mode':'fade-white','durationFrames':2},5), (1,{'mode':'fade-black','durationFrames':2,'placement':None},5),
 (1,{'mode':'bad','durationFrames':2,'placement':'between'},7), (1,bridge('crossfade',2),5),
 (1,bridge('crossfade',True),6), (1,bridge('crossfade',2.5),7), (1,None,5),
])
def test_bridge_invalid_or_mismatched_grid_never_leaves_pcm(tmp_path, which, transition, frames):
    rows=[row(2),row(3)];rows[which]['transition']=transition;p=tmp_path/'bad.pcm'
    with pytest.raises(HTTPException) as error: write_story_pcm(job_for(tmp_path,frames),{'scenes':rows},[None,None],p)
    assert error.value.detail['code']=='INVALID_RESULT';assert not p.exists()


def test_bridge_cap_and_cancellation_during_silence_cleanup(tmp_path):
    rows=[row(600) for _ in range(15)];rows[1]['transition']=bridge('crossfade',2);p=tmp_path/'cap.pcm'
    with pytest.raises(HTTPException):write_story_pcm(job_for(tmp_path,9002),{'scenes':rows},[None]*15,p)
    a=row(1);b=row(2,dict(version=1,**clip(10,-20)));b['transition']=bridge('fade-black',300)
    class CancelInBridge:
        calls=0
        def is_set(self):
            self.calls+=1
            return self.calls>=6
    job=job_for(tmp_path,303);job['cancel']=CancelInBridge();q=tmp_path/'cancel.pcm'
    with pytest.raises(HTTPException) as error:write_story_pcm(job,{'scenes':[a,b]},[None,range_for(b['scene']['audio'],2)],q)
    assert error.value.detail['code']=='CANCELLED';assert not q.exists();assert not list(tmp_path.glob('*.pcm'))