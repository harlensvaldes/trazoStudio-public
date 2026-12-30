"""Global Story audio sample-grid and single AAC tests using synthetic PCM."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from fractions import Fraction
import base64
import json
import struct
import subprocess
import threading

from PIL import Image
import pytest
from studio.headless.story_audio import write_story_pcm, mux_story_audio
from studio.professional_video import (binary, capabilities, start_encoder,
                                       append_frame, finish_job, verify_decoding, cleanup)


def clip(left, right, *, count=1601, start=0, trim=0, duration=2, gain=1000, muted=False):
    pcm = struct.pack('<hh', left, right) * count
    return dict(source=dict(name='fixture.wav', digest=sha256(pcm).hexdigest(),
                            format='pcm-s16le', sampleRate=48000, channels=2,
                            sampleCount=count, payload=base64.b64encode(pcm).decode()),
                startFrame=start, trimStartFrame=trim, durationFrames=duration,
                gainPermille=gain, muted=muted)


def range_for(clip, n):
    src = clip['trimStartFrame'] * 1600
    return dict(sceneStartSample=clip['startFrame'] * 1600, sourceStartSample=src,
                durationSamples=clip['durationFrames'] * 1600,
                availableSamples=min(clip['durationFrames'] * 1600,
                                     clip['source']['sampleCount'] - src),
                sceneSamples=n * 1600, gainPermille=clip['gainPermille'], muted=clip['muted'])


def row(n, audio=None):
    scene = {'timeline': {'durationFrames': n}}
    if audio is not None:
        scene['audio'] = audio
    return {'scene': scene}


def fixture():
    single = dict(version=1, **clip(24000, -16000, count=3201, start=1, trim=1, gain=500))
    two = dict(version=2, tracks={'voice': clip(30000, -30000),
                                  'music': clip(30000, 30000, start=1, gain=500)})
    music_only = dict(version=2, tracks={'music': clip(4000, -6000, gain=500, muted=True)})
    story = {'scenes': [row(4, single), row(2), row(4, two), row(3, music_only)]}
    plans = [range_for(single, 4), None,
             {'version': 2, 'sceneSamples': 6400, 'denominator': 1500, 'overlap': True,
              'tracks': {role: range_for(value, 4) for role, value in two['tracks'].items()}},
             {'version': 2, 'sceneSamples': 4800, 'denominator': 1000, 'overlap': False,
              'tracks': {'music': range_for(music_only['tracks']['music'], 3)}}]
    # Explicit independent oracle: scene-local gain, trim, padding, overlap, silence.
    stereo = lambda left, right, n: struct.pack('<hh', left, right) * n
    expected = (bytes(1600*4) + stereo(12000, -8000, 1601) + bytes(3199*4)
                + bytes(3200*4) + stereo(20000, -20000, 1600)
                + stereo(30000, -10000, 1) + stereo(10000, 10000, 1600)
                + bytes(3199*4) + bytes(4800*4))
    return story, plans, expected


def job_for(tmp_path, n):
    return dict(dir=str(tmp_path), frames=n, cancel=threading.Event())


def test_story_pcm_exact_mixed_trim_gaps_and_muted(tmp_path):
    if not binary('ffmpeg'):
        pytest.skip('Local FFmpeg unavailable')
    story, plans, expected = fixture()
    job = job_for(tmp_path, 13)
    path = tmp_path / 'global.pcm'
    assert write_story_pcm(job, story, plans, path) == 20800
    assert path.read_bytes() == expected
    assert not list(tmp_path.glob('story-local*.pcm'))


def test_silent_story_has_no_pcm_and_attached_muted_has_pcm(tmp_path):
    path = tmp_path / 'global.pcm'
    job = job_for(tmp_path, 5)
    assert write_story_pcm(job, {'scenes': [row(2), row(3)]}, [None, None], path) is None
    assert not path.exists()
    muted = dict(version=1, **clip(100, 100, muted=True))
    assert write_story_pcm(job, {'scenes': [row(2, muted), row(3)]},
                          [range_for(muted, 2), None], path) == 8000
    assert path.read_bytes() == bytes(8000*4)


def test_invalid_or_cancelled_job_leaves_no_partial_pcm(tmp_path):
    story, plans, _ = fixture()
    path = tmp_path / 'global.pcm'
    job = job_for(tmp_path, 13)
    with pytest.raises(Exception):
        write_story_pcm(job, story, [None] * 4, path)
    assert not path.exists()
    job['cancel'].set()
    with pytest.raises(Exception):
        write_story_pcm(job, story, plans, path)
    assert not path.exists()
    job['cancel'].clear()
    if not binary('ffmpeg'):
        pytest.skip('Local FFmpeg unavailable')
    story['scenes'][2]['scene']['audio']['tracks']['voice']['source']['digest'] = '0'*64
    with pytest.raises(Exception):
        write_story_pcm(job, story, plans, path)
    assert not list(tmp_path.glob('*.pcm'))


def test_story_single_real_mux_exact_sample_grid():
    if not capabilities()['available']:
        pytest.skip('Local FFmpeg/ffprobe unavailable')
    story, plans, expected = fixture()
    job = start_encoder(64, 64, 30, 13, 20)
    try:
        png = BytesIO()
        Image.new('RGB', (64, 64), 'white').save(png, format='PNG')
        for index in range(13):
            append_frame(job, index, png.getvalue())
        finish_job(job)
        assert mux_story_audio(job, story, plans) == {
            'samples': 20800, 'sampleRate': 48000, 'channels': 2, 'codec': 'aac'}
        assert Path(job['dir'], 'story-audio.pcm').read_bytes() == expected
        assert verify_decoding(job)['decoded']
        probe = json.loads(subprocess.check_output([binary('ffprobe'), '-v', 'error',
            '-show_entries', 'stream=codec_type,codec_name,time_base,duration_ts,start_pts',
            '-of', 'json', job['output']]))
        assert [(stream['codec_type'], stream['codec_name']) for stream in probe['streams']] == [
            ('video', 'h264'), ('audio', 'aac')]
        assert all(stream['start_pts'] == 0 and
                   Fraction(stream['time_base']) * stream['duration_ts'] == Fraction(13, 30)
                   for stream in probe['streams'])
    finally:
        cleanup(job)
