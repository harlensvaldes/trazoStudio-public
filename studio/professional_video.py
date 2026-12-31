"""Bounded local PNG-to-MP4 jobs; artwork and scheduling live in the browser."""
import atexit
import copy
import io
from fractions import Fraction
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from PIL import Image, UnidentifiedImageError
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

router = APIRouter(prefix='/api/professional-video')
ROOT = Path(__file__).resolve().parent.parent
MAX_BYTES = 64 * 1024 * 1024
MAX_OUTPUT = 2 * 1024**3
MIN_FREE = 512 * 1024**2
TTL = 300
jobs = {}
jobs_lock = threading.Lock()


def binary(name):
    configured = os.environ.get('TRAZO_' + name.upper())
    local = ROOT / '.work' / 'ffmpeg-local' / (name + ('.exe' if os.name == 'nt' else ''))
    return configured or (str(local) if local.is_file() else shutil.which(name))


# Discovery is advisory: only the real encoder and decoder verify an export.
CAPABILITY_TTL = 60.0
CAPABILITY_PROBE_TIMEOUT = 12.0
CAPABILITY_RETRY_DELAY = 0.5
_capability_lock = threading.Lock()
_capability_cache = None


def _binary_identity(name):
    value = binary(name)
    if not value:
        return None
    # An explicit path is never replaced with an unrelated PATH candidate.
    candidate = value if os.path.dirname(value) else shutil.which(value)
    if not candidate:
        return None
    try:
        path = Path(candidate).resolve(strict=True)
        status = path.stat()
        if not path.is_file():
            return None
        return (str(path), status.st_dev, status.st_ino, status.st_size,
                status.st_mtime_ns, status.st_ctime_ns)
    except (OSError, RuntimeError, ValueError):
        return None


def _capability_key():
    env = tuple(os.environ.get(key) for key in ('TRAZO_FFMPEG', 'TRAZO_FFPROBE', 'PATH', 'PATHEXT', 'LD_LIBRARY_PATH', 'DYLD_LIBRARY_PATH'))
    return (_binary_identity('ffmpeg'), _binary_identity('ffprobe'), env)


def _unavailable(code, message, retryable=False, *, version=None, probe=None, encoder=None):
    return {'available': False, 'ffmpeg': version, 'ffprobe': probe, 'encoder': encoder,
            'fps': [24, 25, 30, 60], 'maxSide': 4096, 'maxPixels': 16777216,
            'diagnostic': {'code': code, 'message': message, 'retryable': retryable}}


def _probe_capabilities(key, deadline):
    ffmpeg, ffprobe, _ = key

    def run(identity, arg):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise subprocess.TimeoutExpired(identity[0], CAPABILITY_PROBE_TIMEOUT)
        return subprocess.run([identity[0], arg], capture_output=True, text=True,
                              errors='replace', timeout=remaining, check=True,
                              creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))

    def version_line(result, name):
        return next((line for line in (result.stdout + '\n' + result.stderr).splitlines()
                     if line.startswith(name + ' version ')), None)

    try:
        # FFmpeg prints its version banner on stderr and the encoder table on stdout.
        enc = run(ffmpeg, '-encoders')
        version = version_line(enc, 'ffmpeg')
        # Match an exact video encoder table token, not a build configuration flag.
        supported = any(len(parts) >= 2 and len(parts[0]) == 6 and parts[0].startswith('V')
                        and parts[1] == 'libx264'
                        for parts in (line.split() for line in enc.stdout.splitlines()))
        if not version:
            return _unavailable('PROBE_INVALID', 'Could not verify the FFmpeg version; check the configured executable.', True)
        if not supported:
            return _unavailable('ENCODER_MISSING', 'FFmpeg does not list the libx264 video encoder.', version=version)
        probe = version_line(run(ffprobe, '-version'), 'ffprobe')
        if not probe:
            return _unavailable('PROBE_INVALID', 'Could not verify the ffprobe version; check the configured executable.', True, version=version, encoder='libx264')
        return {'available': True, 'ffmpeg': version, 'ffprobe': probe, 'encoder': 'libx264',
                'fps': [24, 25, 30, 60], 'maxSide': 4096, 'maxPixels': 16777216}
    except subprocess.TimeoutExpired:
        return _unavailable('PROBE_TIMEOUT', 'Encoder capability check timed out. Retry after the system is less busy.', True)
    except (OSError, subprocess.SubprocessError):
        return _unavailable('PROBE_FAILED', 'Encoder capability check failed. Check the configured executables and retry.', True)


def capabilities():
    global _capability_cache
    deadline = time.monotonic() + CAPABILITY_PROBE_TIMEOUT
    key = _capability_key()
    if not key[0]:
        return _unavailable('FFMPEG_MISSING', 'FFmpeg executable was not found. Check the configured path or PATH.')
    if not key[1]:
        return _unavailable('FFPROBE_MISSING', 'ffprobe executable was not found. Check the configured path or PATH.')
    # One cold probe per process; concurrent callers have a bounded wait, too.
    if not _capability_lock.acquire(timeout=max(0.0, deadline - time.monotonic())):
        return _unavailable('PROBE_BUSY', 'Encoder capability check is still running. Retry shortly.', True)
    try:
        if key != _capability_key():
            return _unavailable('PROBE_CHANGED', 'Encoder configuration changed during the check. Retry.', True)
        now = time.monotonic()
        cached = _capability_cache
        if cached and cached[0] == key and now < cached[1]:
            return copy.deepcopy(cached[2])
        result = _probe_capabilities(key, deadline)
        if key != _capability_key():
            _capability_cache = None
            return _unavailable('PROBE_CHANGED', 'Encoder configuration changed during the check. Retry.', True)
        # Only positive evidence is kept for the TTL; brief negative coalescing
        # avoids a stampede but never permanently hides a transient failure.
        ttl = CAPABILITY_TTL if result['available'] else CAPABILITY_RETRY_DELAY
        _capability_cache = (key, time.monotonic() + ttl, result)
        return copy.deepcopy(result)
    finally:
        _capability_lock.release()

def cleanup(job):
    job['cancel'].set()
    probe = job.get('probe_proc')
    if probe and probe.poll() is None:
        probe.kill()
        try: probe.wait(timeout=10)
        except subprocess.TimeoutExpired: pass
    verifier = job.get('verify_proc')
    if verifier and verifier.poll() is None:
        verifier.kill()
        try: verifier.wait(timeout=10)
        except subprocess.TimeoutExpired: pass
    proc = job.get('proc')
    if proc and proc.poll() is None:
        proc.kill()
        try: proc.wait(timeout=10)
        except subprocess.TimeoutExpired: pass
    if proc and proc.stdin:
        try: proc.stdin.close()
        except (OSError, ValueError): pass
    shutil.rmtree(job['dir'], ignore_errors=True)


def expire():
    while True:
        time.sleep(30)
        with jobs_lock:
            old = [key for key, job in jobs.items() if time.monotonic() - job['touched'] > TTL]
            removed = [jobs.pop(key) for key in old]
        for job in removed: cleanup(job)


threading.Thread(target=expire, daemon=True).start()
atexit.register(lambda: [cleanup(job) for job in list(jobs.values())])


def lookup(key):
    with jobs_lock:
        job = jobs.get(key)
        if not job: raise HTTPException(404, 'Job not found or expired.')
        job['touched'] = time.monotonic()
        return job


def check_origin(request):
    origin=request.headers.get('origin')
    if origin:
        candidate=urlsplit(origin); actual=request.url
        if candidate.scheme != actual.scheme or candidate.netloc.lower() != actual.netloc.lower():
            raise HTTPException(403,'Origin is not authorized.')


@router.get('/capabilities')
def get_capabilities(): return capabilities()


@router.post('/jobs')
async def create(request: Request):
    check_origin(request)
    if request.headers.get('content-type','').split(';')[0].strip().lower()!='application/json': raise HTTPException(415,'JSON is required.')
    payload=bytearray()
    async for chunk in request.stream():
        payload.extend(chunk)
        if len(payload)>4096: raise HTTPException(413,'Configuration is too large.')
    try:
        import json
        body=json.loads(payload)
    except (ValueError,UnicodeDecodeError): raise HTTPException(422,'Invalid JSON.')
    if not isinstance(body, dict) or set(body) != {'width','height','fps','frames','crf'}:
        raise HTTPException(422, 'Invalid configuration.')
    w,h,fps,n,crf = (body[k] for k in ('width','height','fps','frames','crf'))
    if any(type(x) is not int for x in (w,h,fps,n,crf)) or min(w,h)<2 or max(w,h)>4096 or w*h>16777216 or w%2 or h%2 or fps not in (24,25,30,60) or not 1<=n<=216000 or not 0<=crf<=51:
        raise HTTPException(422, 'Invalid dimensions, frame rate, frame count or quality.')
    caps = await run_in_threadpool(capabilities)
    if not caps['available']: raise HTTPException(503, caps.get('diagnostic', {}).get('message', 'FFmpeg, ffprobe or libx264 are not available.'))
    with jobs_lock:
        if jobs: raise HTTPException(409, 'An export is already running or awaiting download.')
        key = uuid.uuid4().hex
        jobs[key] = start_encoder(w, h, fps, n, crf)
    return {'jobId':key,'frames':n}


def start_encoder(w, h, fps, n, crf, *, parent=None):
    """The official FFmpeg command and bounded pipe, shared by Studio and Headless."""
    directory = tempfile.mkdtemp(prefix='trazostudio-video-', dir=parent)
    if shutil.disk_usage(directory).free < MIN_FREE:
        shutil.rmtree(directory, ignore_errors=True)
        raise HTTPException(507, 'Not enough free storage space.')
    output = str(Path(directory) / 'complete.mp4')
    args = [binary('ffmpeg'),'-hide_banner','-loglevel','error','-f','image2pipe','-framerate',str(fps),'-vcodec','png','-i','pipe:0','-an','-c:v','libx264','-preset','medium','-crf',str(crf),'-pix_fmt','yuv420p','-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,setparams=range=limited:color_primaries=bt709:color_trc=iec61966-2-1:colorspace=bt709','-color_primaries','bt709','-color_trc','iec61966-2-1','-colorspace','bt709','-color_range','tv','-movflags','+faststart','-y',output]
    try:
        proc = subprocess.Popen(args,stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,bufsize=0,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    except OSError as exc:
        shutil.rmtree(directory,ignore_errors=True)
        raise HTTPException(503, 'Could not start FFmpeg.') from exc
    return {'dir':directory,'output':output,'proc':proc,'width':w,'height':h,'fps':fps,'frames':n,'index':0,'status':'rendering','lock':threading.Lock(),'ingress':threading.Lock(),'cancel':threading.Event(),'touched':time.monotonic()}


def append_frame(job,index,data):
    with job['lock']:
        if job['cancel'].is_set() or job['status']!='rendering': raise HTTPException(409,'Job is not available.')
        if index != job['index'] or index >= job['frames']: raise HTTPException(409,'Frame index is out of order.')
        try:
            with Image.open(io.BytesIO(data)) as im:
                if im.format!='PNG' or im.size!=(job['width'],job['height']): raise ValueError('Incorrect dimensions or format.')
                im.verify()
        except (ValueError, OSError, UnidentifiedImageError, Image.DecompressionBombError) as exc: raise HTTPException(422,'Invalid PNG frame or incorrect dimensions.') from exc
        if shutil.disk_usage(job['dir']).free < MIN_FREE or (os.path.exists(job['output']) and os.path.getsize(job['output']) > MAX_OUTPUT): raise HTTPException(507,'Storage limit reached.')
        try:
            view=memoryview(data)
            while view:
                written=job['proc'].stdin.write(view)
                if not written: raise BrokenPipeError()
                view=view[written:]
        except (OSError, ValueError) as exc: raise HTTPException(500,'FFmpeg interrupted encoding.') from exc
        job['index']+=1;job['touched']=time.monotonic()
        return {'accepted':job['index'],'frames':job['frames']}


@router.put('/jobs/{key}/frames/{index}')
async def frame(key: str,index: int,request: Request):
    check_origin(request);job=lookup(key)
    if not job['ingress'].acquire(blocking=False): raise HTTPException(409,'Another frame is being processed.')
    try:
        data=bytearray()
        async for chunk in request.stream():
            data.extend(chunk)
            if len(data)>MAX_BYTES: raise HTTPException(413,'Frame is too large.')
        return await run_in_threadpool(append_frame,job,index,data)
    except ClientDisconnect:
        with jobs_lock: jobs.pop(key,None)
        await run_in_threadpool(cleanup,job)
        raise
    finally: job['ingress'].release()


def finish_job(job):
    with job['lock']:
        if job['status']!='rendering' or job['index']!=job['frames']: raise HTTPException(409,'Frames are missing.')
        job['status']='finalizing'; job['proc'].stdin.close()
        try: code=job['proc'].wait(timeout=300)
        except subprocess.TimeoutExpired: job['proc'].kill(); job['proc'].wait(); raise HTTPException(500,'FFmpeg did not finish in time.')
        if job['cancel'].is_set() or code!=0 or not os.path.isfile(job['output']) or not os.path.getsize(job['output']): raise HTTPException(500,'FFmpeg did not produce a valid MP4.')
        try:
            probe=subprocess.Popen([binary('ffprobe'),'-v','error','-select_streams','v:0','-count_frames','-show_entries','stream=codec_name,pix_fmt,width,height,avg_frame_rate,nb_read_frames:format=duration','-of','json',job['output']],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
            job['probe_proc']=probe
            if job['cancel'].is_set(): probe.kill()
            try: output,_=probe.communicate(timeout=60)
            except subprocess.TimeoutExpired:
                probe.kill();probe.communicate();raise
            finally: job['probe_proc']=None
            if probe.returncode!=0 or job['cancel'].is_set(): raise ValueError('ffprobe was interrupted')
            import json
            metadata=json.loads(output); stream=metadata['streams'][0]
            if stream['codec_name']!='h264' or stream['pix_fmt']!='yuv420p' or int(stream['width'])!=job['width'] or int(stream['height'])!=job['height'] or int(stream['nb_read_frames'])!=job['frames'] or Fraction(stream['avg_frame_rate'])!=job['fps'] or abs(float(metadata['format']['duration'])-job['frames']/job['fps'])>0.001: raise ValueError('Metadata does not match')
        except (OSError,subprocess.SubprocessError,ValueError,ZeroDivisionError,KeyError,IndexError) as exc: raise HTTPException(500,'Could not verify the finished MP4.') from exc
        job['metadata']=metadata;job['status']='completed';job['touched']=time.monotonic()
        return {'status':'completed','metadata':metadata,'bytes':os.path.getsize(job['output'])}


def verify_decoding(job):
    """Decode the completed MP4 fully; cancellation can terminate this process."""
    proc = subprocess.Popen([binary('ffmpeg'), '-v', 'error', '-i', job['output'],
                             '-f', 'null', '-'], stdout=subprocess.DEVNULL,
                            stderr=subprocess.PIPE, creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    job['verify_proc'] = proc
    try:
        # Cancellation may have run between Popen and publication of this handle.
        if job['cancel'].is_set() and proc.poll() is None:
            proc.kill()
        _, error = proc.communicate(timeout=300)
        if proc.returncode or job['cancel'].is_set():
            raise HTTPException(500, 'The MP4 could not be decoded completely.')
        return {'decoded': True, 'stderr_bytes': len(error)}
    except subprocess.TimeoutExpired as exc:
        proc.kill();proc.communicate()
        raise HTTPException(500, 'MP4 verification timed out.') from exc
    finally:
        job['verify_proc'] = None


def cancel_encoder(job):
    """Stop active encoder, probe or full decoder after a Headless cancellation."""
    job['cancel'].set()
    for key in ('proc', 'probe_proc', 'verify_proc'):
        process = job.get(key)
        if process and process.poll() is None:
            try:
                process.kill()
            except ProcessLookupError:
                pass  # The child exited between poll and kill.


@router.post('/jobs/{key}/finish')
async def finish(key: str,request: Request):
    check_origin(request);return await run_in_threadpool(finish_job,lookup(key))


@router.get('/jobs/{key}')
def status(key: str):
    job=lookup(key);return {'status':job['status'],'accepted':job['index'],'frames':job['frames'],'metadata':job.get('metadata')}


@router.delete('/jobs/{key}')
def cancel(key: str,request: Request):
    check_origin(request)
    with jobs_lock: job=jobs.pop(key,None)
    if job: cleanup(job)
    return {'status':'cancelled'}


@router.get('/jobs/{key}/result')
def result(key: str):
    job=lookup(key)
    if job['status']!='completed': raise HTTPException(409,'The video is not finished yet.')
    def remove():
        with jobs_lock: jobs.pop(key,None)
        cleanup(job)
    return FileResponse(job['output'],media_type='video/mp4',filename='animacion.mp4',background=BackgroundTask(remove))
