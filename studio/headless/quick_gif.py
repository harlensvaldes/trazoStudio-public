"""Bounded native Scene/Story quick-preview GIF; independent of the MP4 encoder."""
from __future__ import annotations

import asyncio
import base64
import binascii
import json
from hashlib import sha256
from time import monotonic
from uuid import uuid4

from fastapi import Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from studio.animation import (MAX_FRAME_BYTES, MAX_FRAME_SIDE, MAX_TOTAL_BYTES,
                              MAX_TOTAL_PIXELS, encode_gif, verify_gif)
from .api import _error, _execute
from .scene_video import preflight_digest
from .story_video import _verify_frame

SOURCE_FPS = 30
GIF_FPS = 10
MAX_SOURCE_FRAMES = 450
MAX_OUTPUT_BYTES = 32 * 1024 * 1024
DEADLINE_SECONDS = 180
WORKER_SECONDS = 60
RELEASE_SECONDS = 65
SAMPLING_RULE = 'start-plus-3k-last-end-minus-1'
_gif_slot = asyncio.Semaphore(1)


def sample_indices(start: int, end: int, total: int) -> list[int]:
    """Half-open source range, 100 ms output delays, pinned opening and final sample."""
    length = end - start
    if not (0 <= start < end <= total) or length < 6 or length > MAX_SOURCE_FRAMES or length % 3:
        raise _error(422, 'FRAME_LIMIT', 'GIF requires a valid source range of 6–450 frames in multiples of three (0.2–15 s).')
    return [*range(start, end - 3, 3), end - 1]


def _total(kind, document):
    if kind == 'scene':
        timeline = document.get('timeline')
        if not timeline:
            raise _error(422, 'INVALID_INPUT', 'Create a Scene timeline before exporting a GIF.')
        return timeline['durationFrames']
    rows = document.get('scenes') or []
    if not rows or any(not row['scene'].get('timeline') for row in rows):
        raise _error(422, 'INVALID_INPUT', 'Create a Story with timed Scenes before exporting a GIF.')
    return sum(row['scene']['timeline']['durationFrames'] for row in rows)


def _validate_native_plan(kind, document, checked, plan):
    if (plan['fingerprint'] != checked['fingerprint'] or plan['count'] != checked['frameCount']
            or plan['fps'] != SOURCE_FPS or plan['width'] != checked['output']['width']
            or plan['height'] != checked['output']['height']):
        raise _error(500, 'INVALID_RESULT', 'GIF preparation does not match the native preflight.')
    if kind == 'story':
        rows = document['scenes']
        if len(plan['segments']) != len(rows) or len(checked['scenes']) != len(rows):
            raise _error(500, 'INVALID_RESULT', 'GIF Story preparation has inconsistent Scene segments.')
        at = 0
        for i, (row, info, seg) in enumerate(zip(rows, checked['scenes'], plan['segments'])):
            duration = row['scene']['timeline']['durationFrames']
            if (seg['sceneId'] != row['id'] or info['sceneId'] != row['id'] or seg['sceneIndex'] != i
                    or info['sceneIndex'] != i or seg['startFrame'] != at or info['startFrame'] != at
                    or seg['endFrame'] != at + duration or info['endFrame'] != at + duration
                    or seg['durationFrames'] != duration or seg['sceneFingerprint'] != info['sceneFingerprint']):
                raise _error(500, 'INVALID_RESULT', 'GIF Story segment does not match its native identity or timing.')
            at += duration
        if at != plan['count']:
            raise _error(500, 'INVALID_RESULT', 'GIF Story preparation has inconsistent total duration.')


def _scene_png(value, plan, index):
    ev = value['evaluation']
    if (value['fingerprint'] != plan['fingerprint'] or value['width'] != plan['width']
            or value['height'] != plan['height'] or ev['frameIndex'] != index
            or ev['fps'] != SOURCE_FPS or ev['durationFrames'] != plan['count']):
        raise _error(500, 'INVALID_RESULT', 'GIF frame does not belong to the prepared Scene.')
    try:
        png = base64.b64decode(value['data'], validate=True)
    except (ValueError, binascii.Error) as exc:
        raise _error(500, 'INVALID_RESULT', 'Invalid native GIF PNG payload.') from exc
    if sha256(png).hexdigest() != value['sha256']:
        raise _error(500, 'INVALID_RESULT', 'Native GIF PNG SHA-256 does not match.')
    return png


async def _settle(function, *args, received=None, **kwargs):
    """A submitted worker/encoder thread must settle before its reservation is freed.

    Capture successful preparation on task cancellation too, so it can be released.
    The bounded Pillow operation cannot be interrupted mid-quantization.
    """
    task = asyncio.create_task(run_in_threadpool(function, *args, **kwargs))
    try:
        result = await asyncio.shield(task)
    except asyncio.CancelledError:
        try:
            result = await asyncio.shield(task)
            if received:
                received(result)
        except Exception:
            pass
        raise
    if received:
        received(result)
    return result


async def _check_request(request, deadline):
    if await request.is_disconnected():
        raise _error(499, 'CANCELLED', 'GIF preview was cancelled.')
    if monotonic() >= deadline:
        raise _error(503, 'JOB_TIMEOUT', 'GIF preview exceeded its bounded rendering time.')


async def _release(kind, worker_id, preparation_id):
    deadline = monotonic() + RELEASE_SECONDS
    while True:
        try:
            await _settle(_execute, {'action': f'{kind}_timeline_release', 'preparation_id': preparation_id},
                          worker_id=worker_id, timeout=10)
            return
        except Exception as exc:
            detail = getattr(exc, 'detail', None)
            code = detail.get('code') if isinstance(detail, dict) else None
            if code in {'WORKER_LOST', 'WORKER_TIMEOUT', 'WORKER_MEMORY_PRESSURE', 'WORKER_SHUTDOWN'}:
                return  # the worker-local state is already gone
            if code != 'WORKER_SATURATED' or monotonic() >= deadline:
                raise _error(503, 'EXPORT_CLEANUP_FAILED', 'Could not reconcile GIF native preparation release.') from exc
            await asyncio.sleep(.1)


async def preflight(kind, document, options):
    total = _total(kind, document)
    samples = sample_indices(options['startFrame'], options['endFrameExclusive'], total)
    frame_range = {'startFrame': options['startFrame'], 'endFrameExclusive': options['endFrameExclusive']}
    native_options = {'profile': 'preview', 'targetWidth': options.get('targetWidth'),
                      'targetHeight': options.get('targetHeight'), 'frameRange': frame_range,
                      ('sceneChecks' if kind == 'story' else 'safeChecks'): options.get('sceneChecks' if kind == 'story' else 'safeChecks', [])}
    native = (await _settle(_execute, {'action': f'{kind}_preflight', kind: document,
                                     'options': native_options}, timeout=WORKER_SECONDS))['result']
    output = native['output']
    if (native['frameCount'] != total or native['fps'] != SOURCE_FPS or native['frameRange'] != frame_range
            or native['profile'] != 'preview' or min(output['width'], output['height']) < 1
            or max(output['width'], output['height']) > MAX_FRAME_SIDE
            or output['width'] * output['height'] * len(samples) > MAX_TOTAL_PIXELS):
        raise _error(500, 'INVALID_RESULT', 'Native GIF preflight returned inconsistent range or output.')
    expected = options.get('expected')
    if expected is not None and expected != native['fingerprint']:
        raise _error(409, 'STALE_REVISION', 'GIF source fingerprint does not match the submitted snapshot.')
    return {**native, 'format': 'gif', 'sourceFrames': total, 'sourceFps': SOURCE_FPS,
            'sampleIndices': samples, 'sampleCount': len(samples), 'outputFps': GIF_FPS,
            'durationMs': len(samples) * 100, 'samplingRule': SAMPLING_RULE, 'audio': False,
            'loop': 0, 'maxOutputBytes': MAX_OUTPUT_BYTES}


def _encode_verified(frames, width, height):
    try:
        result = encode_gif(frames, GIF_FPS)
        if len(result) > MAX_OUTPUT_BYTES:
            raise _error(413, 'RESULT_TOO_LARGE', 'GIF exceeds the preview output limit; select a shorter range.')
        info = verify_gif(result, width, height, len(frames), GIF_FPS, exact_timing=True)
        if info['transparency'] or info['duration_ms'] != len(frames) * 100:
            raise ValueError('GIF opacity or decoded duration does not match the preview.')
        return result, info
    except (OSError, ValueError) as exc:
        raise _error(500, 'EXPORT_FAILED', 'Could not encode and verify the native GIF preview.') from exc


def response_schema(kind):
    prefix = 'X-Scene-' if kind == 'scene' else 'X-Story-'
    fields = {'Fingerprint': 'Canonical source identity', 'Sha256': 'GIF SHA-256',
              'Preflight-Sha256': 'Canonical selected native preflight SHA-256',
              'Width': 'GIF width in pixels', 'Height': 'GIF height in pixels',
              'Frames': 'Native PNG sample count, before identical-frame coalescing',
              'Stored-Frames': 'Decoded stored GIF frames', 'Fps': 'Output sample rate (10)',
              'Source-Start': 'First 30-fps source frame', 'Source-End-Exclusive': 'Exclusive 30-fps source end',
              'Sampling-Rule': 'Source sampling rule, including pinned end frame',
              'Duration-Ms': 'Exact summed decoded duration', 'Loop': 'GIF loop (0 = infinite)'}
    return {'content': {'image/gif': {'schema': {'type': 'string', 'format': 'binary'}}},
            'description': 'Fully decoded, silent native quick-preview GIF of the selected range',
            'headers': {prefix + k: {'schema': {'type': 'string'}, 'description': v} for k, v in fields.items()}}




def preflight_response(kind, checked):
    """Return the exact canonical bytes hashed by the native GIF export receipt."""
    payload = json.dumps(checked, sort_keys=True, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')
    digest = sha256(payload).hexdigest()
    prefix = 'X-Scene-' if kind == 'scene' else 'X-Story-'
    return Response(payload, media_type='application/json', headers={prefix + 'Preflight-Sha256': digest})


def preflight_schema(kind):
    prefix = 'X-Scene-' if kind == 'scene' else 'X-Story-'
    return {'description': 'Canonical JSON selected GIF preflight, exact bytes bound to export receipt',
            'headers': {prefix + 'Preflight-Sha256': {'schema': {'type': 'string'}, 'description': 'SHA-256 of exact response bytes'}}}

async def gif_response(kind, document, options, request: Request):
    from .execution_api import _slots
    deadline = monotonic() + DEADLINE_SECONDS
    await _check_request(request, deadline)
    checked = await preflight(kind, document, options)
    if not checked['ready']:
        raise _error(422, 'SCENE_PREFLIGHT_FAILED' if kind == 'scene' else 'STORY_PREFLIGHT_FAILED',
                     'Selected GIF preflight failed. Inspect timeline/gif/preflight for format, strict safe geometry or subtitle layout.')
    await _check_request(request, deadline)
    acquired_gif = acquired_worker = False
    worker_id = None
    prep_id = str(uuid4())
    frames = []

    def got_preparation(answer):
        nonlocal worker_id
        worker_id = answer['_worker_id']

    try:
        try:
            await asyncio.wait_for(_gif_slot.acquire(), timeout=10)
            acquired_gif = True
            await asyncio.wait_for(_slots.acquire(), timeout=10)
            acquired_worker = True
        except asyncio.TimeoutError as exc:
            raise _error(503, 'WORKER_SATURATED', 'GIF preview rendering is busy; retry shortly.') from exc
        await _check_request(request, deadline)
        answer = await _settle(_execute, {'action': f'{kind}_timeline_prepare', kind: document,
                                          'profile': 'preview', 'preparation_id': prep_id},
                               timeout=WORKER_SECONDS, received=got_preparation)
        plan = answer['result']
        _validate_native_plan(kind, document, checked, plan)
        width, height = plan['width'], plan['height']
        compressed = 0
        for index in checked['sampleIndices']:
            await _check_request(request, deadline)
            value = (await _settle(_execute, {'action': f'{kind}_timeline_prepared_frame',
                                            'preparation_id': prep_id, 'frameIndex': index},
                                   worker_id=worker_id, timeout=WORKER_SECONDS))['result']
            if not isinstance(value.get('data'), str) or len(value['data']) > 4 * ((MAX_FRAME_BYTES + 2) // 3):
                raise _error(413, 'GIF_MEMORY_LIMIT', 'Native GIF PNG exceeds the bounded preview size.')
            if kind == 'story':
                segment = next(seg for seg in plan['segments'] if seg['startFrame'] <= index < seg['endFrame'])
                png = _verify_frame(value, plan, index, segment)
            else:
                png = _scene_png(value, plan, index)
            compressed += len(png)
            if not png or len(png) > MAX_FRAME_BYTES or compressed > MAX_TOTAL_BYTES:
                raise _error(413, 'GIF_MEMORY_LIMIT', 'GIF PNG input exceeds the bounded preview size; select a shorter range.')
            frames.append(png)
        # Release native raster preparation before Pillow allocates its RGB frames.
        await _release(kind, worker_id, prep_id)
        worker_id = None
        await _check_request(request, deadline)
        result, info = await _settle(_encode_verified, frames, width, height)
        await _check_request(request, deadline)
        prefix = 'X-Scene-' if kind == 'scene' else 'X-Story-'
        headers = {'Fingerprint': plan['fingerprint'], 'Sha256': sha256(result).hexdigest(),
                   'Preflight-Sha256': preflight_digest(checked), 'Width': str(width), 'Height': str(height),
                   'Frames': str(len(frames)), 'Stored-Frames': str(info['stored_frames']), 'Fps': str(GIF_FPS),
                   'Source-Start': str(options['startFrame']), 'Source-End-Exclusive': str(options['endFrameExclusive']),
                   'Sampling-Rule': SAMPLING_RULE, 'Duration-Ms': str(info['duration_ms']), 'Loop': '0'}
        return Response(result, media_type='image/gif', headers={**{prefix + k: v for k, v in headers.items()},
                        'Content-Disposition': f'attachment; filename="{kind}-preview.gif"'})
    finally:
        try:
            if worker_id is not None:
                await _release(kind, worker_id, prep_id)
        finally:
            frames.clear()
            if acquired_worker:
                _slots.release()
            if acquired_gif:
                _gif_slot.release()
