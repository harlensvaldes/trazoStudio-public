"""Bounded native Story export: one native Scene preparation, one encoder/mux."""
from __future__ import annotations

import asyncio
from time import monotonic
from uuid import uuid4

from fastapi import Request
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool
from studio.professional_video import (append_frame, capabilities, cancel_encoder,
                                       cleanup, finish_job, start_encoder, verify_decoding)
from .api import _error, _execute
from .video_frame_png import VIDEO_FAST_PNG, verify_frame_png
from .scene_video import _digest, preflight_digest, video_constraints as scene_constraints
from .story_audio import mux_story_audio

MAX_STORY_FRAMES = 9000
MAX_STORY_SCENES = 24
MAX_STORY_SECONDS = 1800
PREFLIGHT_SECONDS = 180
WORKER_FRAME_SECONDS = 60
RELEASE_SECONDS = 65


def _bridge_frames(row):
    transition = row.get('transition') or {}
    return transition['durationFrames'] if transition.get('placement') == 'between' else 0


def _story_layout(story):
    """Independent expected global schedule from submitted Scene lengths and explicit bridges."""
    segments, bridges, at = [], [], 0
    rows = story['scenes']
    for i, row in enumerate(rows):
        duration = row['scene']['timeline']['durationFrames']
        n = _bridge_frames(row)
        if n:
            if i == 0:
                raise _error(422, 'INVALID_INPUT', 'The first Story Scene cannot have an entering transition.')
            prev = rows[i-1]
            bridges.append({'mode': row['transition']['mode'], 'startFrame': at, 'endFrame': at+n,
                            'durationFrames': n, 'fromSceneId': prev['id'], 'fromSceneIndex': i-1,
                            'fromLocalFrame': prev['scene']['timeline']['durationFrames']-1,
                            'toSceneId': row['id'], 'toSceneIndex': i, 'toLocalFrame': 0})
            at += n
        segments.append({'sceneId': row['id'], 'sceneIndex': i, 'startFrame': at,
                         'endFrame': at+duration, 'durationFrames': duration})
        at += duration
    return segments, bridges, at


def _validate_story_timing(story, checked, plan, *, gif=False):
    expected_segments, expected_bridges, expected_count = _story_layout(story)
    if (len(plan['segments']) != len(expected_segments) or len(checked['scenes']) != len(expected_segments)
            or plan['count'] != expected_count or plan.get('bridges', []) != expected_bridges):
        raise _error(500, 'INVALID_RESULT', 'Native Story plan has inconsistent Scene or transition intervals.')
    expected_preflight_bridges = expected_bridges
    if gif:
        selected = checked['frameRange']
        expected_preflight_bridges = [{**b, 'selected': b['startFrame'] < selected['endFrameExclusive']
                                       and b['endFrame'] > selected['startFrame']} for b in expected_bridges]
    if checked.get('bridges', []) != expected_preflight_bridges:
        raise _error(500, 'INVALID_RESULT', 'Story transition preflight differs from its submitted timing.')
    for expected, info, seg in zip(expected_segments, checked['scenes'], plan['segments']):
        identity = info.get('sceneFingerprint') if gif else info['preflight']['fingerprint']
        if (any(seg.get(k) != v for k,v in expected.items())
                or any(info.get(k) != v for k,v in expected.items() if k != 'durationFrames' and (gif or k != 'sceneIndex'))
                or seg['sceneFingerprint'] != identity):
            raise _error(500, 'INVALID_RESULT', 'Native Story segment differs from its Scene preflight.')


def _interval_at(plan, index):
    interval = next((s for s in [*plan['segments'], *plan.get('bridges', [])]
                     if s['startFrame'] <= index < s['endFrame']), None)
    if interval is None:
        raise _error(500, 'INVALID_RESULT', 'Story preparation has a missing global interval.')
    return interval


def video_constraints(story: dict, profile: str) -> int:
    """The native Scene export constraints remain active for every segment."""
    rows = story.get('scenes') or []
    if not 1 <= len(rows) <= MAX_STORY_SCENES:
        raise _error(422, 'INVALID_INPUT', 'A Story video requires 1–24 Scenes.')
    count = sum(scene_constraints(row['scene'], profile) for row in rows) + sum(_bridge_frames(row) for row in rows)
    if count > MAX_STORY_FRAMES:
        raise _error(422, 'FRAME_LIMIT', 'Story supports up to 9,000 frames per export.')
    return count


async def preflight(story: dict, options: dict) -> dict:
    count = video_constraints(story, options['profile'])
    answer = await run_in_threadpool(_execute, {'action':'story_preflight', 'story':story, 'options':options}, timeout=PREFLIGHT_SECONDS)
    result = answer['result']
    if result['frameCount'] != count or result['fps'] != 30 or len(result['scenes']) != len(story['scenes']):
        raise _error(500, 'INVALID_RESULT', 'Native Story preflight timing does not match the document.')
    caps = await run_in_threadpool(capabilities)
    result['encoderAvailable'] = caps['available']
    if not caps['available'] and 'diagnostic' in caps:
        result['encoderDiagnostic'] = caps['diagnostic']
    result['ready'] = result['ready'] and result['encoderAvailable']
    return result


def _check_plan(story, checked, plan):
    """Verify native preparation against the actual preflight snapshot, not UI claims."""
    count, width, height = checked['frameCount'], checked['output']['width'], checked['output']['height']
    if (plan['fingerprint'] != checked['fingerprint'] or plan['count'] != count or plan['fps'] != 30
            or plan['width'] != width or plan['height'] != height or width % 2 or height % 2
            or len(plan['segments']) != len(story['scenes']) or len(plan['audioPlans']) != len(story['scenes'])):
        raise _error(500, 'INVALID_RESULT', 'Native Story preparation differs from the preflight.')
    _validate_story_timing(story, checked, plan)
    for row, audio_plan in zip(story['scenes'], plan['audioPlans']):
        duration = row['scene']['timeline']['durationFrames']
        if ((audio_plan is None) != (row['scene'].get('audio') is None)
                or (audio_plan is not None and audio_plan.get('sceneSamples') != duration*1600)):
            raise _error(500, 'INVALID_RESULT', 'The native audio plan differs from its Scene frame grid.')
    return width, height, count


def _verify_frame(value, plan, index, segment, *, expected_encoding=None):
    ev = value['evaluation']
    if 'fromSceneIndex' in segment:
        a, b = plan['segments'][segment['fromSceneIndex']], plan['segments'][segment['toSceneIndex']]
        mapping = {k:v for k,v in segment.items() if k != 'durationFrames'}
        offset = index - segment['startFrame']
        if (value['fingerprint'] != plan['fingerprint'] or value['width'] != plan['width'] or value['height'] != plan['height']
                or ev.get('kind') != 'transition' or ev.get('frameIndex') != index or ev.get('fps') != 30
                or ev.get('durationFrames') != plan['count'] or ev.get('transitionDurationFrames') != segment['durationFrames']
                or ev.get('offset') != offset or ev.get('progress') != (offset+1)/(segment['durationFrames']+1)
                or any(ev.get(k) != v for k,v in mapping.items()) or any(k in ev for k in ('sceneId','localFrame','scene'))
                or ev.get('fromSceneFingerprint') != a['sceneFingerprint'] or ev.get('toSceneFingerprint') != b['sceneFingerprint']
                or any(not isinstance(ev.get(name), dict) or ev[name].get('frameIndex') != segment[frame_key]
                       or ev[name].get('fps') != 30 or ev[name].get('durationFrames') != source['durationFrames']
                       for name,frame_key,source in [('fromScene','fromLocalFrame',a),('toScene','toLocalFrame',b)])):
            raise _error(500, 'INVALID_RESULT', 'A Story transition does not match its prepared endpoint snapshots.')
        return verify_frame_png(value, expected_encoding=expected_encoding)
    if (value['fingerprint'] != plan['fingerprint'] or value['width'] != plan['width'] or value['height'] != plan['height']
            or ev['frameIndex'] != index or ev['fps'] != 30 or ev['durationFrames'] != plan['count']
            or ev['sceneId'] != segment['sceneId'] or ev['sceneIndex'] != segment['sceneIndex']
            or ev['sceneFingerprint'] != segment['sceneFingerprint'] or ev['sceneStartFrame'] != segment['startFrame']
            or ev['sceneDurationFrames'] != segment['durationFrames'] or ev['localFrame'] != index-segment['startFrame']
            or ev['scene']['frameIndex'] != ev['localFrame'] or ev['scene']['fps'] != 30
            or ev['scene']['durationFrames'] != segment['durationFrames']):
        raise _error(500, 'INVALID_RESULT', 'A frame does not belong to its prepared Story segment.')
    return verify_frame_png(value, expected_encoding=expected_encoding)


async def _check_request(request, deadline):
    if await request.is_disconnected():
        raise _error(499, 'CANCELLED', 'The request was cancelled.')
    if monotonic() >= deadline:
        raise _error(503, 'JOB_TIMEOUT', 'Story rendering timed out.')


async def _encoder_step(request, encoder, deadline, function, *args):
    """Kill only our encoder/probe/decoder on cancellation; drain before cleanup.

    This also covers a blocked image2pipe write and bounded PCM mux, rather
    than checking disconnection only between frames.
    """
    await _check_request(request, deadline)
    task = asyncio.create_task(run_in_threadpool(function, encoder, *args))
    try:
        while not task.done():
            await _check_request(request, deadline)
            await asyncio.wait({task}, timeout=.25)
        result = await task
        await _check_request(request, deadline)
        return result
    except BaseException:
        cancel_encoder(encoder)
        if not task.done():
            try:
                await asyncio.shield(task)
            except BaseException:
                pass
        raise


async def _release(worker_id, preparation_id):
    """A busy shared worker may transiently refuse release. Retry only that
    bounded condition; a lost/recycled worker already lost its local state."""
    deadline = monotonic()+RELEASE_SECONDS
    while True:
        try:
            await run_in_threadpool(_execute, {'action':'story_timeline_release','preparation_id':preparation_id}, worker_id=worker_id, timeout=10)
            return True
        except Exception as exc:
            detail = getattr(exc,'detail',None)
            code = detail.get('code') if isinstance(detail,dict) else None
            if code in {'WORKER_LOST','WORKER_TIMEOUT','WORKER_MEMORY_PRESSURE','WORKER_SHUTDOWN'}:
                return True  # the worker-local state is already gone
            if code != 'WORKER_SATURATED' or monotonic() >= deadline:
                return False
            await asyncio.sleep(.1)


async def video_response(story: dict, profile: str, request: Request, *, preflight_options: dict | None = None):
    from .execution_api import _slots
    from .production_api import ROOT as EXPORT_ROOT

    started = monotonic(); deadline = started + MAX_STORY_SECONDS
    await _check_request(request,deadline)
    options = preflight_options or {'profile':profile,'targetWidth':None,'targetHeight':None,'sceneChecks':[]}
    if options['profile'] != profile:
        raise _error(422,'INVALID_INPUT','Story preflight and export profiles must match.')
    checked = await preflight(story, options)
    await _check_request(request,deadline)
    if not checked['encoderAvailable']:
        raise _error(503,'ENCODER_UNAVAILABLE',checked.get('encoderDiagnostic', {}).get('message', 'FFmpeg, ffprobe or libx264 are not available.'))
    if not checked['ready']:
        raise _error(422,'STORY_PREFLIGHT_FAILED','The Story target or at least one Scene failed native preflight. Inspect timeline/preflight and fix the failing Scene; subtitle overflow cannot be waived.')
    checked_digest=preflight_digest(checked)
    preparation_id=str(uuid4()); worker_id=None; encoder=None; published=False; acquired=False
    try:
        try:
            await asyncio.wait_for(_slots.acquire(),timeout=10)
        except asyncio.TimeoutError as exc:
            raise _error(503,'WORKER_SATURATED','No native Story render capacity is available.') from exc
        acquired=True
        await _check_request(request,deadline)
        answer=await run_in_threadpool(_execute,{'action':'story_timeline_prepare','story':story,
                'profile':profile,'preparation_id':preparation_id},timeout=WORKER_FRAME_SECONDS)
        worker_id=answer['_worker_id']; plan=answer['result']
        width,height,count=_check_plan(story,checked,plan)
        await _check_request(request,deadline)
        encoder=await run_in_threadpool(start_encoder,width,height,30,count,20,parent=str(EXPORT_ROOT))
        for index in range(count):
            await _check_request(request,deadline)
            answer=await run_in_threadpool(_execute,{'action':'story_timeline_prepared_frame','preparation_id':preparation_id,
                    'frameIndex':index,'frameEncoding':VIDEO_FAST_PNG},worker_id=worker_id,timeout=WORKER_FRAME_SECONDS)
            png=_verify_frame(answer['result'],plan,index,_interval_at(plan,index),expected_encoding=VIDEO_FAST_PNG)
            await _encoder_step(request,encoder,deadline,append_frame,index,png)
            await asyncio.sleep(0)
        # Release native raster and snapshot before potentially expensive mux/decode.
        if not await _release(worker_id,preparation_id):
            raise _error(503,'WORKER_SATURATED','The native Story preparation could not be released safely.')
        worker_id=None
        await _encoder_step(request,encoder,deadline,finish_job)
        audio_info=None
        if any(a is not None for a in plan['audioPlans']):
            audio_info=await _encoder_step(request,encoder,deadline,mux_story_audio,story,plan['audioPlans'])
            if (not audio_info or audio_info['samples']!=count*1600 or audio_info['sampleRate']!=48000 or audio_info['channels']!=2):
                raise _error(500,'INVALID_RESULT','The final Story audio grid does not match its frames.')
        await _encoder_step(request,encoder,deadline,verify_decoding)
        digest=await run_in_threadpool(_digest,encoder['output']);await _check_request(request,deadline)
        response=FileResponse(encoder['output'],media_type='video/mp4',filename='story.mp4',
            headers={'X-Story-Fingerprint':plan['fingerprint'],'X-Story-Sha256':digest,'X-Story-Frames':str(count),
                     'X-Story-Fps':'30','X-Story-Width':str(width),'X-Story-Height':str(height),
                     'X-Story-Preflight-Sha256':checked_digest,
                     **({'X-Story-Audio-Samples':str(audio_info['samples']),'X-Story-Audio-Sample-Rate':str(audio_info['sampleRate'])} if audio_info else {})},
            background=BackgroundTask(cleanup,encoder))
        published=True
        return response
    finally:
        try:
            if worker_id is not None:
                await _release(worker_id,preparation_id)
            if encoder is not None and not published:
                await run_in_threadpool(cleanup,encoder)
        finally:
            if acquired:
                _slots.release()
