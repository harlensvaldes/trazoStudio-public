"""Local-only bounded Scene audio import and exact sample-grid MP4 muxing."""
from __future__ import annotations

import asyncio
import base64
import binascii
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import tempfile
from time import monotonic
from urllib.parse import unquote

from fastapi import Request
from starlette.concurrency import run_in_threadpool
from studio.professional_video import binary, MAX_OUTPUT
from .api import _error

SAMPLE_RATE = 48000
CHANNELS = 2
MAX_SAMPLES = 180 * SAMPLE_RATE
MAX_START_SAMPLE = 900 * SAMPLE_RATE
MAX_INPUT_BYTES = 32 * 1024 * 1024
MAX_PAYLOAD = ((MAX_SAMPLES * 4 + 2) // 3) * 4
TIMEOUT = 60


def _run(args, *, timeout=TIMEOUT):
    try:
        return subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=timeout, check=True,
                              creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)).stdout
    except (OSError, subprocess.SubprocessError) as exc:
        raise _error(422, 'INVALID_INPUT', 'The audio file could not be decoded or verified.') from exc


def _format(raw):
    if raw[:4] == b'RIFF' and raw[8:12] == b'WAVE':
        return 'wav'
    if raw[:4] == b'fLaC':
        return 'flac'
    if raw[:4] == b'OggS':
        return 'ogg'
    if raw[4:8] == b'ftyp':
        return 'mov'
    if raw[:3] == b'ID3' or (len(raw) >= 2 and raw[0] == 255 and raw[1] & 224 == 224):
        return 'mp3'
    raise _error(422, 'INVALID_INPUT', 'Choose a WAV, MP3, FLAC, Ogg or M4A audio file.')


def validated_range(start_sample, sample_count):
    # Explicit paired integer fields only; default retains the original no-truncation
    # rule. Keep decoded source scan and output bounded independently.
    if start_sample is None and sample_count is None:
        return None
    if (type(start_sample) is not int or type(sample_count) is not int
            or not 0 <= start_sample <= MAX_START_SAMPLE
            or not 1 <= sample_count <= MAX_SAMPLES):
        raise _error(422, 'INVALID_INPUT', 'Explicit audio range requires both startSample (0..43200000) and sampleCount (1..8640000), at 48000 samples/s.')
    return start_sample, sample_count


def import_source(raw: bytes, name: str, start_sample=None, sample_count=None) -> dict:
    selection = validated_range(start_sample, sample_count)
    if not raw or len(raw) > MAX_INPUT_BYTES:
        raise _error(413, 'PROJECT_TOO_LARGE', 'Audio input must be nonempty and no larger than 32 MiB.')
    if not isinstance(name, str) or not name.strip() or len(name) > 120 or any(c in name for c in ('/', '\\', '\x00')):
        raise _error(422, 'INVALID_INPUT', 'Invalid audio name.')
    fmt = _format(raw)
    ffmpeg, ffprobe = binary('ffmpeg'), binary('ffprobe')
    if not ffmpeg or not ffprobe:
        raise _error(503, 'ENCODER_UNAVAILABLE', 'FFmpeg and ffprobe are required for audio import.')
    with tempfile.TemporaryDirectory(prefix='trazostudio-audio-') as directory:
        input_path = Path(directory) / 'source.bin'
        output_path = Path(directory) / 'canonical.pcm'
        input_path.write_bytes(raw)
        opts = ['-protocol_whitelist', 'file,pipe', '-f', fmt]
        if fmt == 'mov':
            opts += ['-enable_drefs', '0', '-use_absolute_path', '0']
        try:
            streams = json.loads(_run([ffprobe, '-v', 'error', *opts, '-show_entries', 'stream=codec_type', '-of', 'json', str(input_path)])).get('streams', [])
        except (ValueError,TypeError,AttributeError) as exc:
            raise _error(422, 'INVALID_INPUT', 'The audio stream could not be inspected.') from exc
        if sum(s.get('codec_type') == 'audio' for s in streams) != 1:
            raise _error(422, 'INVALID_INPUT', 'The file must contain exactly one audio stream.')
        # Decode to the canonical 48 kHz stereo grid before trimming, so the
        # requested sample coordinates are in the same grid as persisted clips.
        # Only validated integers enter a fixed filter; no input-supplied commands.
        commands = ['-map', '0:a:0', '-vn', '-sn', '-dn']
        max_samples = MAX_SAMPLES + SAMPLE_RATE
        if selection is None:
            commands += ['-t', '181']
        else:
            start, count = selection
            commands += ['-af', f'aresample={SAMPLE_RATE},aformat=sample_fmts=s16:channel_layouts=stereo,atrim=start_sample={start}:end_sample={start+count},asetpts=PTS-STARTPTS']
            # Stop once the exact bounded range has been emitted. Round up the
            # output duration in microseconds; atrim enforces exact sample count.
            micros = (count * 1000000 + SAMPLE_RATE - 1) // SAMPLE_RATE
            commands += ['-t', f'{micros//1000000}.{micros%1000000:06d}']
            max_samples = count + SAMPLE_RATE
        _run([ffmpeg, '-hide_banner', '-loglevel', 'error', *opts, '-i', str(input_path),
              *commands, '-ar', str(SAMPLE_RATE), '-ac', str(CHANNELS),
              '-c:a', 'pcm_s16le', '-f', 's16le', '-fs', str(max_samples*4), '-y', str(output_path)])
        size = output_path.stat().st_size
        if size == 0 or size % 4:
            raise _error(422, 'INVALID_INPUT', 'The decoded audio has no complete stereo samples.')
        if selection is None and size > MAX_SAMPLES * 4:
            raise _error(422, 'INVALID_INPUT', 'Audio sources are limited to 180 seconds; no audio was truncated. Choose an explicit bounded sample range.')
        if selection is not None and size != selection[1] * 4:
            raise _error(422, 'INVALID_INPUT', 'The explicit audio sample range exceeds the decoded source or could not be decoded exactly; no partial range was accepted.')
        pcm = output_path.read_bytes()
    return {'name': name.strip(), 'digest': sha256(pcm).hexdigest(), 'format': 'pcm-s16le',
            'sampleRate': SAMPLE_RATE, 'channels': CHANNELS, 'sampleCount': len(pcm)//4,
            'payload': base64.b64encode(pcm).decode('ascii')}


async def import_request(request: Request, start_sample=None, sample_count=None) -> dict:
    selection = validated_range(start_sample, sample_count)
    if request.headers.get('content-type', '').split(';', 1)[0].strip().lower() != 'application/octet-stream':
        raise _error(422, 'INVALID_INPUT', 'Audio import requires binary application/octet-stream.')
    try:
        name = unquote(request.headers.get('x-audio-name', ''), errors='strict')
    except UnicodeError as exc:
        raise _error(422, 'INVALID_INPUT', 'Invalid audio name.') from exc
    from .execution_api import _slots
    try:
        await asyncio.wait_for(_slots.acquire(), timeout=10)
    except asyncio.TimeoutError as exc:
        raise _error(503, 'WORKER_SATURATED', 'No audio import capacity is available.') from exc
    try:
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw) + len(chunk) > MAX_INPUT_BYTES:
                raise _error(413, 'PROJECT_TOO_LARGE', 'Audio input exceeds 32 MiB.')
            raw.extend(chunk)
        source = await run_in_threadpool(import_source, bytes(raw), name, start_sample, sample_count)
        reply = {'source': source}
        if selection is not None:
            reply['importRange'] = {'originalSha256': sha256(raw).hexdigest(),
                                    'startSample': selection[0], 'sampleCount': selection[1],
                                    'sampleRate': SAMPLE_RATE}
        return reply
    finally:
        _slots.release()


def _validated_pcm(source):
    try:
        pcm=base64.b64decode(source['payload'],validate=True)
    except (binascii.Error,ValueError) as exc:
        raise _error(422,'INVALID_INPUT','Invalid canonical audio data.') from exc
    if len(pcm)!=source['sampleCount']*4 or sha256(pcm).hexdigest()!=source['digest']:
        raise _error(422,'INVALID_INPUT','Audio source integrity check failed.')
    return pcm


def write_mixed_pcm(job, audio, plan, pcm_path):
    """Two stereo roles on the same integer sample grid; fixed headroom, nearest
    integer ties away from zero. No floating gain or dynamic normalization."""
    import numpy as np
    total=plan['sceneSamples'];denominator=plan['denominator']
    if total!=job['frames']*1600 or set(plan['tracks'])!=set(audio['tracks']) or not 1000<=denominator<=2000:
        raise _error(500,'INVALID_RESULT','Invalid shared audio mix plan.')
    mix=np.zeros((total,2),dtype=np.int32)
    for role,clip in audio['tracks'].items():
        if job['cancel'].is_set():raise _error(499,'CANCELLED','Audio mixing was cancelled.')
        r=plan['tracks'][role];start,src,duration,available=(r[k] for k in ('sceneStartSample','sourceStartSample','durationSamples','availableSamples'))
        if not (0<=start<=start+duration<=total and 0<=src<=src+available<=clip['source']['sampleCount'] and 0<=available<=duration and 0<=r['gainPermille']<=1000 and r['gainPermille']==clip['gainPermille'] and r['muted']==clip['muted']):
            raise _error(500,'INVALID_RESULT','Invalid shared audio role range.')
        pcm=_validated_pcm(clip['source'])
        if not r['muted'] and r['gainPermille'] and available:
            samples=np.frombuffer(pcm,dtype='<i2').reshape(-1,2)
            mix[start:start+available]+=samples[src:src+available].astype(np.int32)*r['gainPermille']
            del samples
        del pcm
    if job['cancel'].is_set():raise _error(499,'CANCELLED','Audio mixing was cancelled.')
    rounded=np.sign(mix)*((np.abs(mix)+denominator//2)//denominator)
    np.clip(rounded,-32768,32767).astype('<i2').tofile(pcm_path)
    return total,1000


def _write_single_pcm(job, audio, plan, pcm_path):
    source = audio['source']
    pcm = _validated_pcm(source)
    total, start, src, duration, available = (plan[k] for k in ('sceneSamples', 'sceneStartSample', 'sourceStartSample', 'durationSamples', 'availableSamples'))
    if total != job['frames'] * 1600 or not 0 <= start <= start + duration <= total or not 0 <= src <= src + available <= source['sampleCount'] or not 0 <= available <= duration:
        raise _error(500, 'INVALID_RESULT', 'Invalid shared audio sample plan.')
    with pcm_path.open('wb') as out:
        out.write(bytes(start * 4))
        if plan['muted'] or plan['gainPermille'] == 0:
            out.write(bytes(duration * 4))
        else:
            out.write(pcm[src*4:(src+available)*4])
            out.write(bytes((duration-available)*4))
        out.write(bytes((total-start-duration)*4))
    return total,plan['gainPermille']


def _write_scene_pcm(job: dict, audio: dict, plan: dict, pcm_path: Path):
    """Reuse the exact Scene-local PCM writer and gain contract."""
    if audio.get('version')==2:
        if len(audio['tracks'])==1:
            role,clip=next(iter(audio['tracks'].items()))
            total,gain=_write_single_pcm(job,clip,plan['tracks'][role],pcm_path)
        else:
            total,gain=write_mixed_pcm(job,audio,plan,pcm_path)
    else:
        total,gain=_write_single_pcm(job,audio,plan,pcm_path)
    return total,gain


def mux_audio(job: dict, audio: dict, plan: dict) -> dict:
    """Use the shared JS sample plan; keep H264 untouched and verify the resulting MP4."""
    pcm_path = Path(job['dir']) / 'scene-audio.pcm'
    total,gain=_write_scene_pcm(job,audio,plan,pcm_path)
    return _mux_pcm(job,pcm_path,total,gain)


def _mux_pcm(job: dict, pcm_path: Path, total: int, gain: int, *, timeout=TIMEOUT, context='Scene') -> dict:
    """One official AAC mux with exact H264, sample-grid and duration verification."""
    target = Path(job['dir']) / 'scene-av.mp4'
    if pcm_path.stat().st_size != total*4:
        raise _error(500, 'INVALID_RESULT', f'Audio sample grid does not match {context} duration.')
    args = [binary('ffmpeg'), '-hide_banner','-loglevel','error','-i', job['output'],
            '-f','s16le','-ar',str(SAMPLE_RATE),'-ac',str(CHANNELS),'-i',str(pcm_path),
            '-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','192k',
            '-af',f"volume={gain}/1000",'-movflags','+faststart','-movie_timescale','48000','-use_editlist','1','-y',str(target)]
    proc = subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    job['verify_proc'] = proc
    try:
        if job['cancel'].is_set(): proc.kill()
        deadline=monotonic()+timeout
        while True:
            if job['cancel'].is_set() or monotonic()>=deadline:
                proc.kill();proc.wait();raise _error(503,'JOB_TIMEOUT','Audio mux cancelled or timed out.')
            try:
                rc=proc.wait(timeout=0.25);break
            except subprocess.TimeoutExpired:
                continue
        if rc or job['cancel'].is_set() or not target.is_file() or target.stat().st_size > MAX_OUTPUT:
            raise _error(500,'INVALID_RESULT','Audio mux failed.')
    finally:
        job['verify_proc']=None
    try:
        proc=subprocess.Popen([binary('ffprobe'),'-v','error','-count_frames','-show_entries',
            'stream=codec_type,codec_name,pix_fmt,width,height,avg_frame_rate,nb_read_frames,sample_rate,channels,time_base,duration_ts,start_pts:format=duration','-of','json',str(target)],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        job['probe_proc']=proc
        try:
            deadline=monotonic()+timeout
            while True:
                if job['cancel'].is_set() or monotonic()>=deadline:
                    proc.kill();proc.communicate();raise _error(503,'JOB_TIMEOUT','Audio verification cancelled or timed out.')
                try:
                    probe_raw,_=proc.communicate(timeout=0.25);break
                except subprocess.TimeoutExpired:
                    continue
            if proc.returncode: raise ValueError('Audio probe failed')
            probe=json.loads(probe_raw)
        finally:
            job['probe_proc']=None
        video,audio_info=([s for s in probe['streams'] if s['codec_type']==kind][0] for kind in ('video','audio'))
        if (len(probe['streams'])!=2 or video['codec_name']!='h264' or video['pix_fmt']!='yuv420p'
              or int(video['start_pts'])!=0 or Fraction(video['time_base'])*int(video['duration_ts'])!=Fraction(total,SAMPLE_RATE)
              or (int(video['width']),int(video['height']))!=(job['width'],job['height']) or Fraction(video['avg_frame_rate'])!=30
              or int(video['nb_read_frames'])!=job['frames'] or audio_info['codec_name']!='aac'
              or int(audio_info['sample_rate'])!=SAMPLE_RATE or int(audio_info['channels'])!=CHANNELS
              or int(audio_info['start_pts'])!=0 or Fraction(audio_info['time_base'])*int(audio_info['duration_ts'])!=Fraction(total,SAMPLE_RATE)
              or abs(float(probe['format']['duration'])-job['frames']/30)>0.001):
            raise ValueError('Audio/video timing mismatch')
    except (KeyError,ValueError,TypeError,IndexError,ZeroDivisionError) as exc:
        raise _error(500,'INVALID_RESULT',f'The muxed MP4 did not verify at exact {context} duration.') from exc
    target.replace(job['output'])
    return {'samples':total,'sampleRate':SAMPLE_RATE,'channels':CHANNELS,'codec':'aac'}
