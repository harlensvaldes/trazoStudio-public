"""Bounded native Scene video with optional embedded audio and official Studio encoder."""
from __future__ import annotations

import asyncio
import json
from hashlib import sha256
from pathlib import Path
from time import monotonic
from uuid import uuid4

from fastapi import Request
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool
from studio.professional_video import (append_frame, capabilities, cleanup, finish_job,
                                       start_encoder, verify_decoding)
from .api import _error, _execute
from .video_frame_png import VIDEO_FAST_PNG, verify_video_png

MAX_B1_FRAMES = 600
MAX_FULL_PIXELS = 1920 * 1080
MAX_B1_SECONDS = 600

def _digest(path: str) -> str:
    h = sha256()
    with Path(path).open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

async def _audio_job_step(request, encoder, function, *args):
    """Keep cancellation observable during the bounded native mux/probe/decode."""
    task=asyncio.create_task(run_in_threadpool(function,encoder,*args))
    try:
        while not task.done():
            if await request.is_disconnected():
                encoder['cancel'].set()
                try: await task
                except Exception: pass
                raise _error(499,'CANCELLED','The request was cancelled.')
            await asyncio.wait({task},timeout=0.25)
        return await task
    except BaseException:
        if not task.done():
            encoder['cancel'].set()
            try: await asyncio.shield(task)
            except BaseException: pass
        raise

def video_constraints(scene: dict, profile: str) -> int:
    """Shared export/preflight boundaries; no job is created."""
    timeline = scene.get("timeline")
    if not timeline:
        raise _error(422, "INVALID_INPUT", "Create a timeline before exporting a scene.")
    count = timeline["durationFrames"]
    if count > MAX_B1_FRAMES:
        raise _error(422, "FRAME_LIMIT", "Scene supports up to 600 frames (20 s) per export.")
    width, height = scene["canvas"]["width"], scene["canvas"]["height"]
    if profile == "full" and (width % 2 or height % 2 or width * height > MAX_FULL_PIXELS or max(width,height) > 1920):
        raise _error(422, "INVALID_INPUT", "Scene MP4 requires even dimensions up to Full HD. Use preview for other formats.")
    return count


async def preflight(scene: dict, options: dict) -> dict:
    """Native snapshot checks, shared by explicit preflight and actual export."""
    video_constraints(scene, options["profile"])
    answer = await run_in_threadpool(_execute, {"action": "scene_preflight", "scene": scene, "options": options})
    result = answer["result"]
    caps = await run_in_threadpool(capabilities)
    result['encoderAvailable'] = caps['available']
    if not caps['available'] and 'diagnostic' in caps:
        result['encoderDiagnostic'] = caps['diagnostic']
    result["ready"] = result["ready"] and result["encoderAvailable"]
    return result


def preflight_digest(result: dict) -> str:
    return sha256(json.dumps(result, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")).hexdigest()


async def video_response(scene: dict, profile: str, request: Request, *, preflight_options: dict | None = None):
    """One bounded request; no private job state is visible to the client."""
    from .execution_api import _slots
    from .production_api import ROOT as EXPORT_ROOT

    if await request.is_disconnected():
        raise _error(499, "CANCELLED", "The request was cancelled.")
    options = preflight_options or {"profile": profile, "targetWidth": None, "targetHeight": None, "safeChecks": []}
    checked = await preflight(scene, options)
    count = checked["frameCount"]
    if not checked["encoderAvailable"]:
        raise _error(503, "ENCODER_UNAVAILABLE", checked.get("encoderDiagnostic", {}).get("message", "FFmpeg, ffprobe or libx264 are not available."))
    if not checked["ready"]:
        if any(not cue.get("valid", False) for cue in checked.get("subtitleChecks", [])):
            raise _error(422, "SCENE_PREFLIGHT_FAILED", "Subtitle text exceeds the native safe layout. Inspect timeline/preflight and edit the cue text or split it into smaller cues; subtitle overflow cannot be waived.")
        raise _error(422, "SCENE_PREFLIGHT_FAILED", "The exact target format or a strict safe-frame requirement failed. Inspect timeline/preflight for details. Correct the Scene or explicitly justify intentional cropping.")
    checked_digest = preflight_digest(checked)
    preparation_id = str(uuid4())
    worker_id = None
    encoder = None
    published = False
    acquired = False
    started = monotonic()
    try:
        try:
            await asyncio.wait_for(_slots.acquire(), timeout=10)
        except asyncio.TimeoutError as exc:
            raise _error(503, "WORKER_SATURATED", "No hay capacidad de render disponible.") from exc
        acquired = True
        if await request.is_disconnected():
            raise _error(499, "CANCELLED", "The request was cancelled.")
        answer = await run_in_threadpool(_execute, {"action":"scene_timeline_prepare","scene":scene,
                 "profile":profile,"preparation_id":preparation_id})
        worker_id = answer["_worker_id"]
        plan = answer["result"]
        if (plan["fingerprint"] != checked["fingerprint"] or plan["count"] != count or plan["fps"] != 30
                or plan["width"] != checked["output"]["width"] or plan["height"] != checked["output"]["height"]
                or plan["width"] % 2 or plan["height"] % 2):
            raise _error(422, "INVALID_INPUT", "The Scene plan does not match the required frames or dimensions.")
        width, height = plan["width"], plan["height"]
        encoder = await run_in_threadpool(start_encoder,width,height,30,count,20,parent=str(EXPORT_ROOT))
        for index in range(count):
            if await request.is_disconnected():
                raise _error(499, "CANCELLED", "The request was cancelled.")
            if monotonic() - started > MAX_B1_SECONDS:
                raise _error(503,"JOB_TIMEOUT","Scene rendering timed out.")
            answer=await run_in_threadpool(_execute, {"action":"scene_timeline_prepared_frame",
                "preparation_id":preparation_id,"frameIndex":index,"frameEncoding":VIDEO_FAST_PNG},worker_id=worker_id)
            value=answer["result"]
            if (value["fingerprint"] != plan["fingerprint"] or value["width"]!=width or value["height"]!=height
                    or value["evaluation"]["frameIndex"]!=index or value["evaluation"]["fps"]!=30):
                raise _error(500,"INVALID_RESULT","The frame does not belong to the prepared Scene.")
            png=verify_video_png(value)
            await run_in_threadpool(append_frame,encoder,index,png)
            await asyncio.sleep(0)
        if await request.is_disconnected():
            raise _error(499, "CANCELLED", "The request was cancelled.")
        await run_in_threadpool(finish_job,encoder)
        audio_info=None
        if scene.get("audio") is not None:
            from .scene_audio import mux_audio
            audio_info=await _audio_job_step(request,encoder,mux_audio,scene["audio"],plan["audioPlan"])
            await _audio_job_step(request,encoder,verify_decoding)
        else:
            await run_in_threadpool(verify_decoding,encoder)
        if await request.is_disconnected():
            raise _error(499, "CANCELLED", "The request was cancelled.")
        digest=await run_in_threadpool(_digest,encoder["output"])
        response=FileResponse(encoder["output"],media_type="video/mp4",filename="scene.mp4",
            headers={"X-Scene-Fingerprint":plan["fingerprint"],"X-Scene-Sha256":digest,
                     "X-Scene-Frames":str(count),"X-Scene-Fps":"30",
                     "X-Scene-Preflight-Sha256":checked_digest,
                     "X-Scene-Width":str(width),"X-Scene-Height":str(height),
                     **({"X-Scene-Audio-Samples":str(audio_info["samples"]),"X-Scene-Audio-Sample-Rate":str(audio_info["sampleRate"])} if audio_info else {})},
            background=BackgroundTask(cleanup,encoder))
        published=True
        return response
    finally:
        try:
            if worker_id is not None:
                try:
                    await run_in_threadpool(_execute, {"action":"scene_timeline_release","preparation_id":preparation_id},worker_id=worker_id)
                except Exception:
                    # A lost/recycled worker already lost its local preparation.
                    pass
            if encoder is not None and not published:
                await run_in_threadpool(cleanup,encoder)
        finally:
            if acquired:
                _slots.release()
