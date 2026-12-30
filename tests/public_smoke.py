from pathlib import Path
import base64,hashlib,io,time,os,subprocess,json
from PIL import Image,ImageChops
from sys import executable
import socket,urllib.request,urllib.error,contextlib
class Reply:
 def __init__(self,status,headers,payload):self.status_code=status;self.headers=headers;self.content=payload;self.text=payload[:900].decode('utf8','replace')
 def json(self):return json.loads(self.content)
class Client:
 def __init__(self,port):self.base=f'http://127.0.0.1:{port}';self.opener=urllib.request.build_opener(urllib.request.ProxyHandler({}));self.receipt=None
 def request(self,m,p,json=None):
  import json as j
  req=urllib.request.Request(self.base+p,data=j.dumps(json).encode() if json is not None else None,headers={'Content-Type':'application/json',**({'X-Trazo-Contract':self.receipt} if self.receipt else {})},method=m)
  try:
   with self.opener.open(req,timeout=120) as a:return Reply(a.status,a.headers,a.read())
  except urllib.error.HTTPError as e:return Reply(e.code,e.headers,e.read())
@contextlib.contextmanager
def live():
 with socket.socket() as sock:
  sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 proc=subprocess.Popen([executable,'-m','uvicorn','studio.app:app','--host','127.0.0.1','--port',str(port)],creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
 try:
  c=Client(port)
  deadline=time.monotonic()+35
  while True:
   try:
    if c.request('GET','/api/product').status_code==200:break
   except OSError:pass
   if proc.poll() is not None or time.monotonic()>deadline:raise RuntimeError('service unavailable')
   time.sleep(.5)
  yield c
 finally:
  proc.terminate();proc.wait(timeout=15)
root=Path.cwd()
def ident(obj):
    return {k:obj[k] for k in ('document_id','revision','fingerprint')}
with live() as c:
 def call(m,p,data=None,raw=False):
    r=c.request(m,p,json=data) if data is not None else c.request(m,p)
    if r.status_code>=400:raise RuntimeError(m,p,r.status_code,r.text[:900])
    return r if raw else r.json()
 assert call('GET','/',raw=True).status_code==200
 assert call('GET','/scene',raw=True).status_code==200
 assert c.request('POST','/api/headless/sessions',{}).status_code in (428,403)
 offer=call('GET','/api/headless/discovery/contract'); manifest=offer['manifest']; assert offer['contract_digest']==hashlib.sha256(json.dumps(manifest,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()
 ack=call('POST','/api/headless/discovery/contract/ack',{'challenge':offer['challenge'],'contract_digest':offer['contract_digest']});c.receipt=ack['receipt']
 print('Studio HTML, product and discovery',call('GET','/api/product'),call('GET','/api/headless/discovery')['links']['catalog'])
 p=root/'examples/public/cactus.png'
 assert call('GET','/api/demo',raw=True).content==p.read_bytes()
 sess='/api/headless/sessions/'+call('POST','/api/headless/sessions',{})['session_id']
 try:
    doc=call('POST',sess+'/projects/create-source',{'source':{'name':'cactus.png','type':'image/png','data':base64.b64encode(p.read_bytes()).decode()}})['document']
    print('Created source project')
    sim=call('POST',sess+'/mask/simulations',{'expected':ident(doc),'configuration':{'ink_mode':'neutral','threshold':90}})
    print('mask pixels',sim['simulation']['diagnostics']['ink_pixels'])
    sid=sim.get('simulation_id') or sim.get('simulationId') or sim.get('simulation',{}).get('id') or sim.get('simulation',{}).get('simulationId')
    assert sid,sid
    mask=call('GET',sess+'/mask/visual/'+sid,raw=True)
    assert Image.open(io.BytesIO(mask.content)).size==(800,600)
    applied=call('POST',sess+'/mask/apply',{'expected':ident(doc),'simulation_id':sid,'request_id':'public-mask-1'})
    generated=call('POST',sess+'/mask/generate',{'expected':ident(applied['identity']),'simulation_id':sid,'request_id':'public-extract-1'})
    print('Generated editable strokes')
    expected=ident(generated['identity'])
    saved=call('GET',sess+'/project')
    project=saved.get('project',saved)
    print('saved project keys',list(project.keys()))
    # Both motion modes and the four fresh resources must render actual images.
    opt=call('GET','/api/headless/visual/options')
    print('pointer options',opt['hand_asset'])
    hashes=[]
    for mode in ('CLASSIC','NATURAL-LITE'):
      for asset in ('A','B','C','D'):
        args={'expected':expected,'profile':'playback','drawing_duration_ms':2000,'width':320,'height':240,'hand':True,'hand_asset':asset,'hand_motion':mode,'time_ms':1400}
        a=call('POST',sess+'/visual/frame',args,raw=True)
        im=Image.open(io.BytesIO(a.content));assert im.size==(320,240)
        b=call('POST',sess+'/visual/frame',args,raw=True)
        assert ImageChops.difference(im.convert('RGBA'),Image.open(io.BytesIO(b.content)).convert('RGBA')).getbbox(alpha_only=False) is None
        print('frame',mode,asset,a.headers.get('x-visual-hand-sha256'),hashlib.sha256(a.content).hexdigest()[:12])
        hashes.append(hashlib.sha256(a.content).hexdigest())
    print('unique frame images',len(set(hashes)))
    sess2='/api/headless/sessions/'+call('POST','/api/headless/sessions',{})['session_id']
    try: reopened=call('POST',sess2+'/projects/open',{'project':project});assert reopened['document']['fingerprint']==expected['fingerprint'];print('Reopened identical document')
    finally:call('DELETE',sess2)
    for fmt in ('gif','mp4'):
      opts={'gif_seconds':3,'gif_resolution':320,'gif_hand':True} if fmt=='gif' else {'video':{'width':320,'height':240,'fps':24,'duration':2,'hand':True,'intro_enabled':False,'color_duration_ms':500,'final_hold_ms':500}}
      job=call('POST',sess+'/exports',{'expected':expected,'request_id':'public-'+fmt,'format':fmt,'hand_asset':'B','hand_motion':'NATURAL-LITE',**opts})
      route=sess+'/jobs/'+job['job_id']
      deadline=time.monotonic()+120
      while job['state'] not in ('SUCCEEDED','FAILED','CANCELLED'):
        if time.monotonic()>deadline:raise TimeoutError(fmt)
        time.sleep(.25);job=call('GET',route)
      assert job['state']=='SUCCEEDED',job
      manifest=call('GET',route+'/result')
      payload=call('GET',route+'/download',raw=True).content
      assert hashlib.sha256(payload).hexdigest()==manifest['sha256']
      if fmt=='gif':
        im=Image.open(io.BytesIO(payload));print('GIF',im.size,im.n_frames,len(payload))
      else:
        probe=subprocess.run(['ffprobe','-v','error','-select_streams','v:0','-count_frames','-show_entries','stream=codec_name,width,height,nb_read_frames','-of','json','-i','pipe:0'],input=payload,capture_output=True,check=True)
        print('MP4',probe.stdout.decode()); subprocess.run(['ffmpeg','-v','error','-i','pipe:0','-f','null','-'],input=payload,capture_output=True,check=True)
    # Build Scene only from this run's public cactus Illustration, never private fixtures.
    prefix='/api/headless/scenes'; payload=json.dumps(project,ensure_ascii=False,separators=(',',':'))
    asset={**call('POST',prefix+'/asset-preview',{'payload':payload})['resource'],'payload':payload}
    current=call('POST',prefix+'/create',{'title':'Public Scene smoke','width':320,'height':240})
    def edit(op):
        nonlocal_unused=None
        return call('POST',prefix+'/apply',{'scene':current['scene'],'expected':current['inspection']['fingerprint'],'operation':op})
    current=edit({'op':'add','asset':asset,'id':'cactus'})
    current=edit({'op':'update','id':'cactus','changes':{'x':160,'y':120,'scale':.2}})
    current=edit({'op':'enableStrokeTimeline'})
    timeline=json.loads(json.dumps(current['scene']['timeline']));timeline['durationFrames']=40;timeline['clips'][0].update(startFrame=0,durationFrames=30)
    current=edit({'op':'setTimeline','timeline':timeline})
    current=edit({'op':'setCamera','camera':{'keyframes':[{'id':'start','frameIndex':0,'centerX':.5,'centerY':.5,'zoom':1.0,'easing':'linear'},{'id':'end','frameIndex':39,'centerX':.5,'centerY':.5,'zoom':1.1,'easing':'smooth'}]}})
    pcm=b'\0'*(40*1600*4);source={'name':'test-silence.wav','digest':hashlib.sha256(pcm).hexdigest(),'format':'pcm-s16le','sampleRate':48000,'channels':2,'sampleCount':40*1600,'payload':base64.b64encode(pcm).decode()}
    for role,gain in [('voice',800),('music',200)]:
        current=edit({'op':'setAudioTrack','role':role,'track':{'source':source,'startFrame':0,'trimStartFrame':0,'durationFrames':40,'gainPermille':gain,'muted':False}})
    scene=current['scene'];fingerprint=current['inspection']['fingerprint'];snap=call('POST',prefix+'/inspect',{'scene':scene});assert snap['fingerprint']==fingerprint
    frame=call('POST',prefix+'/timeline/frame',{'scene':scene,'frameIndex':39,'profile':'full'});assert frame['fingerprint']==fingerprint and hashlib.sha256(base64.b64decode(frame['data'])).hexdigest()==frame['sha256']
    body={'scene':scene,'profile':'full','targetWidth':320,'targetHeight':240,'safeChecks':[{'elementId':'cactus','allFrames':True,'marginPercent':5.0,'strict':True}]}
    pre=call('POST',prefix+'/timeline/preflight',body);assert pre['fingerprint']==fingerprint
    video=call('POST',prefix+'/timeline/video',body,raw=True)
    assert video.headers.get('X-Scene-Frames')=='40' and video.headers.get('X-Scene-Audio-Samples')==str(40*1600)
    assert video.headers.get('X-Scene-Sha256')==hashlib.sha256(video.content).hexdigest() and video.headers.get('X-Scene-Fingerprint')==fingerprint
    subprocess.run(['ffmpeg','-v','error','-i','pipe:0','-f','null','-'],input=video.content,capture_output=True,check=True)
    # Entrance modes: same public native Illustration, immutable asset / timeline / audio / camera.
    legacy=current; previous=scene; final=frame['sha256']; mode_frames={}
    for mode in ('slide-left','slide-right','slide-top','slide-bottom','fade','scale','instant'):
        current=legacy; current=edit({'op':'setEntrance','id':'cactus','entrance':mode}); entered=current['scene']
        stripped=json.loads(json.dumps(entered));stripped['elements'][0].pop('entrance');assert stripped==previous
        samples=[call('POST',prefix+'/timeline/frame',{'scene':entered,'frameIndex':n,'profile':'full'}) for n in (0,15,29,39)]
        assert all(hashlib.sha256(base64.b64decode(v['data'])).hexdigest()==v['sha256'] for v in samples)
        assert samples[1]['evaluation']['entrance']['mode']==mode and samples[2]['evaluation']['entrance']['progress']==1
        assert samples[3]['sha256']==final and samples[1]['evaluation']['native'] is None
        assert call('POST',prefix+'/timeline/frame',{'scene':entered,'frameIndex':15,'profile':'full'})['sha256']==samples[1]['sha256']
        mode_frames[mode]=samples[1]['sha256']
        restored=edit({'op':'setEntrance','id':'cactus','entrance':None});assert restored['scene']==previous and restored['inspection']['fingerprint']==fingerprint
    assert len(set(mode_frames.values()))==7, mode_frames
    current=legacy;current=edit({'op':'setEntrance','id':'cactus','entrance':'slide-left'});entered=current['scene']
    strict={**body,'scene':entered};failed=c.request('POST',prefix+'/timeline/video',strict);assert failed.status_code==422 and failed.json()['detail']['code']=='SCENE_PREFLIGHT_FAILED'
    intent={**strict,'safeChecks':[{'elementId':'cactus','allFrames':True,'marginPercent':5.0,'strict':True,'intent':'intentionalCrop','reason':'Intentional slide entrance from paper edge'}]}
    pre=call('POST',prefix+'/timeline/preflight',intent);assert pre['ready'] and pre['checks'][0]['verdict']=='NOT_APPLICABLE'
    actual=call('POST',prefix+'/timeline/video',intent,raw=True);assert actual.headers.get('X-Scene-Frames')=='40' and actual.headers.get('X-Scene-Sha256')==hashlib.sha256(actual.content).hexdigest()
    subprocess.run(['ffmpeg','-v','error','-i','pipe:0','-f','null','-'],input=actual.content,capture_output=True,check=True)
    generated_path=root/'.work/public-cactus-generated.trazo';generated_path.parent.mkdir(exist_ok=True);generated_path.write_text(payload,encoding='utf-8')
    subprocess.run(['node','--test','tests/scene_entrance.test.cjs'],env={**os.environ,'TRAZO_PUBLIC_TEST_ILLUSTRATION':str(generated_path)},check=True)
    if os.environ.get('TRAZO_PUBLIC_ENTRANCE_UI')=='1':
        subprocess.run([executable,'tests/smoke_scene_entrance.py'],env={**os.environ,'TRAZO_SCENE_TEST_URL':c.base,'TRAZO_PUBLIC_TEST_ILLUSTRATION':str(generated_path)},check=True)
    print('PUBLIC ENTRANCE ALL MODES + STRICT PREFLIGHT MP4 PASS')
    print('PUBLIC SCENE + CONTRACT SMOKE PASS')
 finally:call('DELETE',sess)
