"""Capability discovery admits only observed encoder support and never replaces an export check."""
from concurrent.futures import ThreadPoolExecutor
import subprocess
import time
from threading import Barrier, Lock

import pytest
from studio import professional_video as video


@pytest.fixture
def binaries(tmp_path, monkeypatch):
    paths = {name: tmp_path / (name + '.exe') for name in ('ffmpeg', 'ffprobe')}
    for path in paths.values():
        path.write_bytes(b'fake-executable-for-stat-only')
    monkeypatch.setattr(video, 'binary', lambda name: str(paths[name]))
    monkeypatch.setattr(video, '_capability_cache', None)
    yield paths


def response(args, **kwargs):
    if args[-1] == '-encoders':
        return subprocess.CompletedProcess(args, 0, 'Encoders:\n V..... libx264 H.264\n', 'ffmpeg version mock\n')
    assert args[-1] == '-version'
    return subprocess.CompletedProcess(args, 0, 'ffprobe version mock\n', '')


def test_positive_cache_ttl_identity_and_defensive_copy(binaries, monkeypatch):
    calls = []
    def run(args, **kwargs):
        calls.append((args, kwargs))
        return response(args, **kwargs)
    monkeypatch.setattr(video.subprocess, 'run', run)
    monkeypatch.setattr(video.subprocess, 'CREATE_NO_WINDOW', 0x08000000, raising=False)
    first = video.capabilities()
    assert first['available'] and first['ffmpeg'] == 'ffmpeg version mock'
    assert [item[0][-1] for item in calls] == ['-encoders', '-version']
    assert all(item[1]['creationflags'] == 0x08000000 for item in calls)
    assert all(0 < item[1]['timeout'] <= video.CAPABILITY_PROBE_TIMEOUT for item in calls)
    first['fps'].clear()
    assert video.capabilities()['fps'] == [24, 25, 30, 60]
    assert len(calls) == 2
    binaries['ffmpeg'].write_bytes(b'changed-size')
    assert video.capabilities()['available'] and len(calls) == 4
    monkeypatch.setenv('PATH', 'a changed search path')
    assert video.capabilities()['available'] and len(calls) == 6
    monkeypatch.setattr(video, '_capability_cache', (video._capability_key(), time.monotonic() - 1, {}))
    assert video.capabilities()['available'] and len(calls) == 8
    binaries['ffprobe'].unlink()
    check = video.capabilities()
    assert not check['available'] and check['diagnostic']['code'] == 'FFPROBE_MISSING'
    assert len(calls) == 8


def test_missing_or_explicit_invalid_path_is_not_fallback(binaries, monkeypatch):
    monkeypatch.setattr(video, 'binary', lambda name: str(binaries[name]) + '.missing')
    monkeypatch.setattr(video.shutil, 'which', lambda _: pytest.fail('must not fall back'))
    monkeypatch.setattr(video.subprocess, 'run', lambda *a, **k: pytest.fail('must not probe'))
    check = video.capabilities()
    assert not check['available'] and check['diagnostic']['code'] == 'FFMPEG_MISSING'


def test_bare_override_resolves_actual_executable(binaries, monkeypatch):
    monkeypatch.setattr(video, 'binary', lambda name: name)
    monkeypatch.setattr(video.shutil, 'which', lambda name: str(binaries[name]))
    monkeypatch.setattr(video.subprocess, 'run', response)
    assert video.capabilities()['available']


def test_exact_encoder_token_and_retry_after_timeout(binaries, monkeypatch):
    calls = []
    def no_encoder(args, **kwargs):
        calls.append(args)
        return subprocess.CompletedProcess(args, 0, 'V..... libx264rgb RGB only\n', 'ffmpeg version mock\nconfiguration: --enable-libx264')
    monkeypatch.setattr(video.subprocess, 'run', no_encoder)
    missing = video.capabilities()
    assert not missing['available'] and missing['diagnostic']['code'] == 'ENCODER_MISSING'
    assert len(calls) == 1
    monkeypatch.setattr(video, 'CAPABILITY_RETRY_DELAY', 0)
    monkeypatch.setattr(video, '_capability_cache', None)
    def timeout(args, **kwargs):
        raise subprocess.TimeoutExpired(args, kwargs['timeout'])
    monkeypatch.setattr(video.subprocess, 'run', timeout)
    failed = video.capabilities()
    assert not failed['available'] and failed['diagnostic']['code'] == 'PROBE_TIMEOUT' and failed['diagnostic']['retryable']
    monkeypatch.setattr(video.subprocess, 'run', response)
    assert video.capabilities()['available']


def test_invalid_version_and_changed_executable(binaries, monkeypatch):
    monkeypatch.setattr(video, 'CAPABILITY_RETRY_DELAY', 0)
    monkeypatch.setattr(video.subprocess, 'run', lambda args, **kw: subprocess.CompletedProcess(args, 0, 'V..... libx264', 'unexpected banner'))
    assert video.capabilities()['diagnostic']['code'] == 'PROBE_INVALID'
    def changing(args, **kwargs):
        binaries['ffmpeg'].write_bytes(b'changed-during-probe')
        return response(args, **kwargs)
    monkeypatch.setattr(video.subprocess, 'run', changing)
    assert video.capabilities()['diagnostic']['code'] == 'PROBE_CHANGED'
    monkeypatch.setattr(video.subprocess, 'run', response)
    assert video.capabilities()['available']


def test_concurrent_cold_requests_share_one_probe(binaries, monkeypatch):
    calls, lock, barrier = [], Lock(), Barrier(8)
    def run(args, **kwargs):
        with lock:
            calls.append(args)
        time.sleep(0.03)
        return response(args, **kwargs)
    monkeypatch.setattr(video.subprocess, 'run', run)
    def call(_):
        barrier.wait(timeout=5)
        return video.capabilities()
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(call, range(8)))
    assert all(item['available'] for item in results)
    assert len(calls) == 2


def test_lock_wait_is_bounded_and_transient(binaries, monkeypatch):
    monkeypatch.setattr(video, 'CAPABILITY_PROBE_TIMEOUT', 0.02)
    with video._capability_lock:
        result = video.capabilities()
    assert not result['available'] and result['diagnostic']['code'] == 'PROBE_BUSY'
    assert result['diagnostic']['retryable']


def test_headless_options_expose_diagnostic_additively(binaries, monkeypatch):
    from studio.headless import api, production_api  # initialize the official route registry
    binaries['ffmpeg'].unlink()
    options = production_api.export_options()
    assert options['formats']['mp4']['available'] is False
    assert options['formats']['mp4']['diagnostic']['code'] == 'FFMPEG_MISSING'
    assert options['formats']['gif']['loop'] is True
    assert options['formats']['mp4']['codec'] == 'libx264'


def test_shared_probe_deadline_not_timeout_per_command(binaries, monkeypatch):
    start = video.time.monotonic()
    elapsed = [0.0]
    seen = []
    monkeypatch.setattr(video.time, 'monotonic', lambda: start + elapsed[0])
    def run(args, **kwargs):
        seen.append(kwargs['timeout'])
        if args[-1] == '-encoders':
            elapsed[0] += 9.0
            return response(args, **kwargs)
        raise subprocess.TimeoutExpired(args, kwargs['timeout'])
    monkeypatch.setattr(video.subprocess, 'run', run)
    assert video.capabilities()['diagnostic']['code'] == 'PROBE_TIMEOUT'
    assert seen == pytest.approx([12.0, 3.0])

def test_negative_coalescing_expires_without_manual_reset(binaries, monkeypatch):
    start = video.time.monotonic()
    elapsed = [0.0]
    calls = []
    monkeypatch.setattr(video.time, 'monotonic', lambda: start + elapsed[0])
    def run(args, **kwargs):
        calls.append(args)
        if len(calls) == 1:
            raise subprocess.TimeoutExpired(args, kwargs['timeout'])
        return response(args, **kwargs)
    monkeypatch.setattr(video.subprocess, 'run', run)
    assert video.capabilities()['diagnostic']['retryable']
    assert video.capabilities()['diagnostic']['code'] == 'PROBE_TIMEOUT' and len(calls) == 1
    elapsed[0] = video.CAPABILITY_RETRY_DELAY + 0.01
    assert video.capabilities()['available'] and len(calls) == 3