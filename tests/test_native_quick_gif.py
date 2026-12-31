"""Pure orchestration and exact GIF decode acceptance; native proof is separate."""
import asyncio
import base64
import io
from hashlib import sha256
from threading import Event

import pytest
from fastapi import HTTPException
from PIL import Image
from studio.app import app  # official route import order
from studio.headless import quick_gif as G
from studio.headless import execution_api


def test_exact_grid_range_and_final_pin():
    assert G.sample_indices(7, 13, 30) == [7, 12]
    sample = G.sample_indices(24, 474, 900)
    assert len(sample) == 150 and sample[:3] == [24, 27, 30] and sample[-1] == 473
    for start, end, total in ((0, 5, 30), (0, 451, 900), (0, 453, 900), (-1, 5, 30), (4, 4, 30), (25, 31, 30)):
        with pytest.raises(HTTPException) as error:
            G.sample_indices(start, end, total)
        assert error.value.detail['code'] == 'FRAME_LIMIT'


def png(color=(255, 255, 255)):
    f = io.BytesIO(); Image.new('RGB', (64, 64), color).save(f, format='PNG'); return f.getvalue()


def test_exact_decoded_timing_with_coalesced_static_frames():
    frames = [png()] * 6 + [png((40, 100, 200))] * 2
    result, info = G._encode_verified(frames, 64, 64)
    assert info['duration_ms'] == 800 and info['loop'] == 0 and not info['transparency']
    assert info['source_frames'] == 8 and info['stored_frames'] < 8
    with Image.open(io.BytesIO(result)) as im:
        assert im.format == 'GIF'
        times = []
        for i in range(im.n_frames):
            im.seek(i); im.load(); times.append(im.info['duration'])
        assert sum(times) == 800 and all(t % 100 == 0 for t in times)


class Request:
    disconnected = False
    async def is_disconnected(self): return self.disconnected


@pytest.fixture
def harness(monkeypatch):
    events, request = [], Request()
    document = {'canvas': {'width': 64, 'height': 64}, 'timeline': {'durationFrames': 700}}
    fp = 'f' * 64
    monkeypatch.setattr(G, '_gif_slot', asyncio.Semaphore(1))
    monkeypatch.setattr(execution_api, '_slots', asyncio.Semaphore(1))
    opts = {'startFrame': 690, 'endFrameExclusive': 696, 'expected': fp}
    def execute(payload, **kwargs):
        action = payload['action']; events.append((action, payload.get('frameIndex')))
        if action == 'scene_preflight':
            return {'result': {'fingerprint': fp, 'frameCount': 700, 'fps': 30, 'profile': 'preview',
                              'frameRange': {'startFrame': 690, 'endFrameExclusive': 696},
                              'output': {'width': 64, 'height': 64}, 'ready': True}}
        if action == 'scene_timeline_prepare':
            return {'_worker_id': 0, 'result': {'fingerprint': fp, 'count': 700, 'fps': 30, 'width': 64, 'height': 64}}
        if action == 'scene_timeline_release':
            return {'result': {'released': True}}
        assert kwargs['worker_id'] == 0
        i = payload['frameIndex']; data = png((i % 255, 100, 200))
        return {'result': {'fingerprint': fp, 'width': 64, 'height': 64, 'sha256': sha256(data).hexdigest(),
                          'data': base64.b64encode(data).decode(), 'evaluation': {'frameIndex': i, 'durationFrames': 700, 'fps': 30}}}
    monkeypatch.setattr(G, '_execute', execute)
    return document, opts, request, events, execute


def assert_released(events):
    assert events.count(('scene_timeline_release', None)) == 1
    assert G._gif_slot._value == execution_api._slots._value == 1


def test_native_range_not_mp4_total_limit_and_single_preparation(harness):
    document, opts, request, events, _ = harness
    result = asyncio.run(G.gif_response('scene', document, opts, request))
    assert result.headers['content-type'] == 'image/gif'
    assert result.headers['x-scene-sha256'] == sha256(result.body).hexdigest()
    assert result.headers['x-scene-duration-ms'] == '200' and result.headers['x-scene-frames'] == '2'
    assert result.headers['x-scene-source-start'] == '690' and result.headers['x-scene-source-end-exclusive'] == '696'
    assert events == [('scene_preflight', None), ('scene_timeline_prepare', None), ('scene_timeline_prepared_frame', 690),
                      ('scene_timeline_prepared_frame', 695), ('scene_timeline_release', None)]
    assert_released(events)


@pytest.mark.parametrize('bad', ['fingerprint', 'sha256', 'width', 'frameIndex'])
def test_bad_frame_never_publishes_and_releases(harness, monkeypatch, bad):
    document, opts, request, events, execute = harness
    def corrupt(payload, **kwargs):
        answer = execute(payload, **kwargs)
        if payload['action'] == 'scene_timeline_prepared_frame':
            if bad == 'frameIndex': answer['result']['evaluation'][bad] += 1
            else: answer['result'][bad] = 'invalid' if bad != 'width' else 32
        return answer
    monkeypatch.setattr(G, '_execute', corrupt)
    monkeypatch.setattr(G, '_encode_verified', lambda *args: pytest.fail('must not encode invalid PNG'))
    with pytest.raises(HTTPException) as error:
        asyncio.run(G.gif_response('scene', document, opts, request))
    assert error.value.detail['code'] == 'INVALID_RESULT'
    assert_released(events)


def test_cancel_between_frames_and_cancel_after_pillow_settlement(harness, monkeypatch):
    document, opts, request, events, execute = harness
    def cancel_frame(payload, **kwargs):
        answer = execute(payload, **kwargs)
        if payload['action'] == 'scene_timeline_prepared_frame': request.disconnected = True
        return answer
    monkeypatch.setattr(G, '_execute', cancel_frame)
    with pytest.raises(HTTPException) as error:
        asyncio.run(G.gif_response('scene', document, opts, request))
    assert error.value.detail['code'] == 'CANCELLED'
    assert_released(events)
    events.clear(); request.disconnected = False
    monkeypatch.setattr(G, '_execute', execute)
    real_encode = G._encode_verified
    def cancel_encode(*args):
        assert ('scene_timeline_release', None) in events
        request.disconnected = True
        return real_encode(*args)
    monkeypatch.setattr(G, '_encode_verified', cancel_encode)
    with pytest.raises(HTTPException) as error:
        asyncio.run(G.gif_response('scene', document, opts, request))
    assert error.value.detail['code'] == 'CANCELLED'
    assert_released(events)


def test_cancel_task_during_prepare_reconciles_worker_before_release(harness, monkeypatch):
    document, opts, request, events, execute = harness
    entered, finish = Event(), Event()
    def blocked(payload, **kwargs):
        if payload['action'] == 'scene_timeline_prepare':
            entered.set(); assert finish.wait(3)
        return execute(payload, **kwargs)
    monkeypatch.setattr(G, '_execute', blocked)
    async def go():
        task = asyncio.create_task(G.gif_response('scene', document, opts, request))
        assert await asyncio.to_thread(entered.wait, 3)
        task.cancel(); finish.set()
        with pytest.raises(asyncio.CancelledError): await task
    asyncio.run(go())
    assert_released(events)


def test_reject_stale_snapshot_before_prepare(harness):
    document, opts, request, events, _ = harness
    with pytest.raises(HTTPException) as error:
        asyncio.run(G.gif_response('scene', document, {**opts, 'expected': 'b'*64}, request))
    assert error.value.detail['code'] == 'STALE_REVISION'
    assert events == [('scene_preflight', None)]


def test_input_and_output_caps_no_partial_result(harness, monkeypatch):
    document, opts, request, events, _ = harness
    monkeypatch.setattr(G, 'MAX_FRAME_BYTES', 1)
    with pytest.raises(HTTPException) as error:
        asyncio.run(G.gif_response('scene', document, opts, request))
    assert error.value.detail['code'] == 'GIF_MEMORY_LIMIT'
    assert_released(events)
    monkeypatch.setattr(G, 'MAX_OUTPUT_BYTES', 10)
    with pytest.raises(HTTPException) as error:
        G._encode_verified([png(), png()], 64, 64)
    assert error.value.detail['code'] == 'RESULT_TOO_LARGE'


def test_canonical_gif_preflight_response_sha_is_exact_bytes():
    value = {'profile': 'preview', 'checks': [{'inside': True, 'left': 0.0, 'right': 1.0}], 'ready': True}
    for kind in ('scene', 'story'):
        response = G.preflight_response(kind, value)
        assert response.media_type == 'application/json'
        assert response.headers['x-'+kind+'-preflight-sha256'] == sha256(response.body).hexdigest() == G.preflight_digest(value)
        assert b'"left":0.0' in response.body and b'"right":1.0' in response.body