"""Bounded global Story PCM; reuse Scene mix semantics, never concatenate AAC."""
from __future__ import annotations

from pathlib import Path
import subprocess
from time import monotonic

from studio.professional_video import binary
from .api import _error
from .scene_audio import _write_scene_pcm, _mux_pcm, TIMEOUT

SAMPLES_PER_FRAME = 1600
MAX_SCENE_FRAMES = 600
MAX_STORY_FRAMES = 9000
MAX_SCENES = 24
CHUNK_BYTES = 1024 * 1024
STORY_MUX_TIMEOUT = 300
BRIDGE_MODES = frozenset(('fade-black', 'fade-white', 'crossfade', 'push-left', 'push-right', 'push-up', 'push-down'))


def _cancelled(job):
    if job['cancel'].is_set():
        raise _error(499, 'CANCELLED', 'Story audio assembly was cancelled.')


def _gain_pcm(job, source: Path, target: Path, gain: int):
    """Same FFmpeg volume filter as a single-role Scene, applied to PCM only.

    The output is canonical s16le stereo; quantization here is explicit. No AAC
    is encoded at this stage and no samples are added, removed or retimed.
    """
    _cancelled(job)
    try:
        proc = subprocess.Popen(
            [binary('ffmpeg'), '-hide_banner', '-loglevel', 'error',
             '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', str(source),
             '-af', f'volume={gain}/1000', '-c:a', 'pcm_s16le', '-f', 's16le',
             '-y', str(target)],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except (OSError, TypeError) as exc:
        raise _error(503, 'ENCODER_UNAVAILABLE', 'FFmpeg is required for Story audio gain.') from exc
    job['verify_proc'] = proc
    try:
        deadline = monotonic() + TIMEOUT
        while True:
            _cancelled(job)
            if monotonic() >= deadline:
                raise _error(503, 'JOB_TIMEOUT', 'Story PCM gain conversion timed out.')
            try:
                rc = proc.wait(timeout=0.25)
                break
            except subprocess.TimeoutExpired:
                continue
        _cancelled(job)
        if rc or not target.is_file() or source.stat().st_size != target.stat().st_size:
            raise _error(500, 'INVALID_RESULT', 'Story PCM gain conversion failed.')
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
        job['verify_proc'] = None


def _bridge_frames(row: dict, index: int) -> int:
    # The audio writer independently checks the submitted transition grid.
    # Legacy fade-black remains within local Scene time and adds no samples.
    if 'transition' not in row:
        return 0
    transition = row['transition']
    if (index == 0 or not isinstance(transition, dict)
            or type(transition.get('durationFrames')) is not int
            or not 2 <= transition['durationFrames'] <= 300):
        raise _error(500, 'INVALID_RESULT', 'Story audio transition grid is invalid.')
    if 'placement' not in transition:
        if set(transition) != {'mode', 'durationFrames'} or transition.get('mode') != 'fade-black':
            raise _error(500, 'INVALID_RESULT', 'Invalid legacy Story audio transition.')
        return 0
    mode = transition.get('mode')
    if (set(transition) != {'mode', 'durationFrames', 'placement'}
            or transition.get('placement') != 'between' or not isinstance(mode, str) or mode not in BRIDGE_MODES):
        raise _error(500, 'INVALID_RESULT', 'Invalid between-Scene audio transition.')
    return transition['durationFrames']


def _append_silence(job, aggregate, frames):
    remaining = frames * SAMPLES_PER_FRAME * 4
    while remaining:
        _cancelled(job)
        count = min(CHUNK_BYTES, remaining)
        aggregate.write(bytes(count))
        remaining -= count


def write_story_pcm(job: dict, story: dict, audioPlans: list, pcm_path: Path) -> int | None:
    """Append exact local Scene PCM blocks + explicit bridge silence; no attached audio means no stream.

    Only one Scene's audio mix is resident at a time; the aggregate stays on
    disk. An attached muted/zero-gain track still creates a silent audio stream,
    as in Scene. Invalid plans or cancellation never leave a partial aggregate.
    """
    rows = story['scenes']
    if (not isinstance(audioPlans, list) or not 1 <= len(rows) <= MAX_SCENES
            or len(audioPlans) != len(rows)):
        raise _error(500, 'INVALID_RESULT', 'Story audio plans do not match its scenes.')
    frames = [row['scene']['timeline']['durationFrames'] for row in rows]
    gaps = [_bridge_frames(row, i) for i, row in enumerate(rows)]
    if (any(type(n) is not int or not 1 <= n <= MAX_SCENE_FRAMES for n in frames)
            or type(job['frames']) is not int or sum(frames) + sum(gaps) != job['frames']
            or job['frames'] > MAX_STORY_FRAMES):
        raise _error(500, 'INVALID_RESULT', 'Story audio frame grid does not match.')
    for row, n, plan in zip(rows, frames, audioPlans):
        audio = row['scene'].get('audio')
        if ((audio is None) != (plan is None) or
                (plan is not None and (not isinstance(plan, dict)
                 or plan.get('sceneSamples') != n * SAMPLES_PER_FRAME))):
            raise _error(500, 'INVALID_RESULT', 'Story audio plan does not match its Scene.')
    _cancelled(job)
    if all(plan is None for plan in audioPlans):
        return None

    raw = Path(job['dir']) / 'story-local.pcm'
    adjusted = Path(job['dir']) / 'story-local-gain.pcm'
    pcm_path = Path(pcm_path)
    total = job['frames'] * SAMPLES_PER_FRAME
    created = False
    try:
        with pcm_path.open('xb') as aggregate:
            created = True
            for row, n, gap, plan in zip(rows, frames, gaps, audioPlans):
                _cancelled(job)
                # Insert exactly the explicit bridge silence before incoming local frame 0.
                _append_silence(job, aggregate, gap)
                local_samples = n * SAMPLES_PER_FRAME
                expected_bytes = local_samples * 4
                if plan is None:
                    _append_silence(job, aggregate, n)
                    continue
                audio = row['scene']['audio']
                segment_job = {**job, 'frames': n}
                local_count, gain = _write_scene_pcm(segment_job, audio, plan, raw)
                if (local_count != local_samples or raw.stat().st_size != expected_bytes
                        or type(gain) is not int or not 0 <= gain <= 1000):
                    raise _error(500, 'INVALID_RESULT', 'Local Scene PCM grid does not match Story.')
                selected = raw
                if gain != 1000:
                    _gain_pcm(job, raw, adjusted, gain)
                    selected = adjusted
                with selected.open('rb') as segment:
                    remaining = expected_bytes
                    while remaining:
                        _cancelled(job)
                        data = segment.read(min(CHUNK_BYTES, remaining))
                        if not data:
                            raise _error(500, 'INVALID_RESULT', 'Incomplete Story audio segment.')
                        aggregate.write(data)
                        remaining -= len(data)
                    if segment.read(1):
                        raise _error(500, 'INVALID_RESULT', 'Excess Story audio samples.')
                raw.unlink()
                adjusted.unlink(missing_ok=True)
        _cancelled(job)
        if pcm_path.stat().st_size != total * 4:
            raise _error(500, 'INVALID_RESULT', 'Global PCM grid does not match Story.')
        return total
    except BaseException:
        if created:
            pcm_path.unlink(missing_ok=True)
        raise
    finally:
        raw.unlink(missing_ok=True)
        adjusted.unlink(missing_ok=True)


def mux_story_audio(job: dict, story: dict, audioPlans: list) -> dict | None:
    """Mux once with the official shared Scene audio encoder/probe."""
    pcm_path = Path(job['dir']) / 'story-audio.pcm'
    total = write_story_pcm(job, story, audioPlans, pcm_path)
    if total is None:
        return None
    return _mux_pcm(job, pcm_path, total, 1000, timeout=STORY_MUX_TIMEOUT, context='Story')
