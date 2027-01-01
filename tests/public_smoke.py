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
 assert call('GET','/story',raw=True).status_code==200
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
    # Exit/Hold lifecycle with immutable drawing/camera/audio; explicit departure intent.
    current=legacy;current=edit({'op':'setExit','id':'cactus','exit':{'mode':'fade','holdFrames':2,'durationFrames':8}});exiting=current['scene']
    stripped=json.loads(json.dumps(exiting));stripped['elements'][0].pop('exit');assert stripped==previous
    samples=[call('POST',prefix+'/timeline/frame',{'scene':exiting,'frameIndex':n,'profile':'full'}) for n in (31,32,35,39)]
    phases=[v['evaluation']['exits'][0] for v in samples];assert phases[0]['phase']=='hold' and phases[1]['phase']=='exiting' and phases[3]['opacity']==0 and 0<phases[2]['opacity']<1
    assert all(hashlib.sha256(base64.b64decode(v['data'])).hexdigest()==v['sha256'] for v in samples)
    assert call('POST',prefix+'/timeline/frame',{'scene':exiting,'frameIndex':35,'profile':'full'})['sha256']==samples[2]['sha256']
    reject={**body,'scene':exiting};assert c.request('POST',prefix+'/timeline/video',reject).status_code==422
    # SRT frame-exact import and TXT estimated explicit range, native screen-space checks.
    srt='1\n00:00:00,000 --> 00:00:00,500\nPublic cactus.\n\n2\n00:00:01,066 --> 00:00:01,333\nFinal caption.\n'
    current=edit({'op':'importSubtitles','sourceFormat':'srt','text':srt});captioned=current['scene'];track=captioned['subtitles'];assert [(v['startFrame'],v['endFrame']) for v in track['cues']]==[(0,15),(32,40)]
    frame=call('POST',prefix+'/timeline/frame',{'scene':captioned,'frameIndex':39,'profile':'full'});assert frame['evaluation']['subtitle']['text']=='Final caption.' and frame['sha256']!=samples[3]['sha256']
    current=edit({'op':'importSubtitles','sourceFormat':'txt','text':'Estimated line one\nEstimated line two','startFrame':0,'endFrame':40});assert [(v['startFrame'],v['endFrame']) for v in current['scene']['subtitles']['cues']]==[(0,20),(20,40)]
    current=edit({'op':'setSubtitles','subtitles':track});assert current['scene']==captioned
    accepted={**reject,'scene':captioned,'safeChecks':[{'elementId':'cactus','allFrames':True,'marginPercent':5.0,'strict':True,'intent':'intentionalCrop','reason':'Intentional exit; native caption remains visible'}]}
    pre=call('POST',prefix+'/timeline/preflight',accepted);assert pre['ready'] and all(q['valid'] for q in pre['subtitleChecks'])
    current=edit({'op':'setSubtitles','subtitles':{'version':1,'cues':[{'id':'overflow','startFrame':0,'endFrame':20,'text':'W'*240}]}})
    bad={**accepted,'scene':current['scene']};assert not call('POST',prefix+'/timeline/preflight',bad)['ready'] and c.request('POST',prefix+'/timeline/video',bad).status_code==422
    capvideo=call('POST',prefix+'/timeline/video',accepted,raw=True);assert capvideo.headers.get('X-Scene-Frames')=='40' and capvideo.headers.get('X-Scene-Sha256')==hashlib.sha256(capvideo.content).hexdigest();subprocess.run(['ffmpeg','-v','error','-i','pipe:0','-f','null','-'],input=capvideo.content,capture_output=True,check=True)
    # Native Story composition of three complete editable public Scenes (120f total).
    current=legacy
    for role in ('voice','music'):current=edit({'op':'setAudioTrack','role':role,'track':None})
    silent=current['scene'];assert 'audio' not in silent
    story_prefix='/api/headless/stories';st=call('POST',story_prefix+'/create',{'title':'Public Story smoke','width':320,'height':240})
    def story_edit(op):return call('POST',story_prefix+'/apply',{'story':st['story'],'expected':st['inspection']['fingerprint'],'operation':op})
    for key,source_scene in [('a',previous),('b',captioned),('c',silent)]:st=story_edit({'op':'addScene','id':key,'scene':source_scene})
    st=story_edit({'op':'setTransition','id':'b','transition':{'mode':'fade-black','durationFrames':5}});story=st['story'];story_fp=st['inspection']['fingerprint'];assert [e['scene'] for e in story['scenes']]==[previous,captioned,silent]
    assert st['inspection']['durationFrames']==120 and call('POST',story_prefix+'/inspect',{'story':story})['fingerprint']==story_fp
    invalid=c.request('POST',story_prefix+'/apply',{'story':story,'expected':story_fp,'operation':{'op':'reorderScenes','ids':['b','a','c']}});assert invalid.status_code==422
    values=[call('POST',story_prefix+'/timeline/frame',{'story':story,'profile':'full','frameIndex':n}) for n in (35,37,39,40,44,79,80,119,37)]
    assert all(hashlib.sha256(base64.b64decode(v['data'])).hexdigest()==v['sha256'] and v['fingerprint']==story_fp for v in values)
    assert values[2]['sha256']==values[3]['sha256'] and values[2]['evaluation']['fadeAlpha']==values[3]['evaluation']['fadeAlpha']==1 and values[1]['sha256']==values[-1]['sha256']
    opts={'story':story,'profile':'full','targetWidth':320,'targetHeight':240};pre=call('POST',story_prefix+'/timeline/preflight',opts);assert pre['ready'] and pre['frameCount']==120 and all(q['valid'] for q in pre['scenes'][1]['preflight']['subtitleChecks'])
    storyvideo=call('POST',story_prefix+'/timeline/video',opts,raw=True);assert storyvideo.headers.get('X-Story-Frames')=='120' and storyvideo.headers.get('X-Story-Audio-Samples')==str(120*1600) and storyvideo.headers.get('X-Story-Audio-Sample-Rate')=='48000' and storyvideo.headers.get('X-Story-Fingerprint')==story_fp and storyvideo.headers.get('X-Story-Sha256')==hashlib.sha256(storyvideo.content).hexdigest()
    subprocess.run(['ffmpeg','-v','error','-i','pipe:0','-f','null','-'],input=storyvideo.content,capture_output=True,check=True)
    print('PUBLIC EXIT + SRT/TXT + NATIVE STORY 120-FRAME MP4 PASS')
    # New explicit inserted transitions: public cactus plus original silent test PCM only.
    caps=call('GET','/api/headless/capabilities')['story_transitions']
    assert caps['between']['durationFrames']['semantics']=='totalAdded'
    assert caps['legacy']['durationFrames']['semantics']=='perSideNoAddedTime'
    assert caps==next(x['transitions'] for x in call('GET','/api/headless/discovery')['project_formats'] if x['extension']=='.story')
    api=call('GET','/openapi.json');assert hashlib.sha256(json.dumps(api,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()==offer['manifest']['openapi_sha256']
    st=story_edit({'op':'setTransition','id':'b','transition':None});cut=st['story']
    st=story_edit({'op':'setTransition','id':'b','transition':{'mode':'crossfade','durationFrames':6,'placement':'between'}})
    bridged=st['story'];bridge_fp=st['inspection']['fingerprint'];assert st['inspection']['durationFrames']==126
    assert [row['scene'] for row in bridged['scenes']]==[row['scene'] for row in cut['scenes']]
    def bf(n):
        v=call('POST',story_prefix+'/timeline/frame',{'story':bridged,'profile':'full','frameIndex':n})
        png=base64.b64decode(v['data']);assert v['sha256']==hashlib.sha256(png).hexdigest();return v,png
    for global_idx,local_idx,src in [(39,39,previous),(46,0,captioned)]:
        v,png=bf(global_idx);expected=call('POST',prefix+'/timeline/frame',{'scene':src,'profile':'full','frameIndex':local_idx})
        assert v['sha256']==expected['sha256']
    held={}
    for n in (45,40,43,42,40,45):
        v,png=bf(n);e=v['evaluation']
        assert e['kind']=='transition' and e['mode']=='crossfade' and e['offset']==n-40 and e['progress']==(n-39)/7
        assert e['fromLocalFrame']==39 and e['toLocalFrame']==0 and 'localFrame' not in e
        if n in held:assert held[n]==png
        held[n]=png
    req={'story':bridged,'profile':'preview','startFrame':40,'endFrameExclusive':46,'expected':bridge_fp}
    gpre=call('POST',story_prefix+'/timeline/gif/preflight',req,raw=True)
    assert gpre.json()['ready'] and gpre.json()['sampleIndices']==[40,45]
    gv=call('POST',story_prefix+'/timeline/gif',req,raw=True);assert gv.headers['X-Story-Sha256']==hashlib.sha256(gv.content).hexdigest()
    assert gv.headers['X-Story-Preflight-Sha256']==hashlib.sha256(gpre.content).hexdigest()
    assert gv.headers['X-Trazo-Contract-Mode']=='required'
    with Image.open(io.BytesIO(gv.content)) as im:
        delays=[]
        for i in range(im.n_frames):im.seek(i);im.load();delays.append(im.info['duration'])
        assert sum(delays)==200 and im.info['loop']==0
    opts={'story':bridged,'profile':'full','targetWidth':320,'targetHeight':240}
    bp=call('POST',story_prefix+'/timeline/preflight',opts);assert bp['ready'] and bp['frameCount']==126
    bvideo=call('POST',story_prefix+'/timeline/video',opts,raw=True)
    assert bvideo.headers['X-Story-Frames']=='126' and bvideo.headers['X-Story-Audio-Samples']==str(126*1600)
    assert bvideo.headers['X-Story-Sha256']==hashlib.sha256(bvideo.content).hexdigest() and bvideo.headers['X-Story-Fingerprint']==bridge_fp
    assert bvideo.headers['X-Trazo-Contract-Mode']=='required'
    subprocess.run(['ffmpeg','-v','error','-i','pipe:0','-f','null','-'],input=bvideo.content,capture_output=True,check=True)
    decoded=subprocess.run(['ffmpeg','-v','error','-i','pipe:0','-map','0:a:0','-f','s16le','pipe:1'],input=bvideo.content,capture_output=True,check=True).stdout
    assert len(decoded)>=126*1600*4 and not any(decoded)
    print('PUBLIC INSERTED BRIDGE PNG/GIF/126-FRAME MP4 AUDIO PASS')

    generated_path=root/'.work/public-cactus-generated.trazo';generated_path.parent.mkdir(exist_ok=True);generated_path.write_text(payload,encoding='utf-8')
    subprocess.run(['node','--test','tests/scene_entrance.test.cjs','tests/scene_exit.test.cjs','tests/scene_subtitles_render.test.cjs','tests/story_runtime.test.cjs'],env={**os.environ,'TRAZO_PUBLIC_TEST_ILLUSTRATION':str(generated_path)},check=True)
    if os.environ.get('TRAZO_PUBLIC_ENTRANCE_UI')=='1':
        subprocess.run([executable,'tests/smoke_scene_entrance.py'],env={**os.environ,'TRAZO_SCENE_TEST_URL':c.base,'TRAZO_PUBLIC_TEST_ILLUSTRATION':str(generated_path)},check=True)
    if os.environ.get('TRAZO_PUBLIC_STORY_UI')=='1':
        ui_env={**os.environ,'TRAZO_SCENE_TEST_URL':c.base,'TRAZO_STORY_TEST_URL':c.base,'TRAZO_PUBLIC_TEST_ILLUSTRATION':str(generated_path)}
        for test in ('tests/smoke_scene_exit.py','tests/smoke_scene_subtitles.py','tests/smoke_story_ui.py'):subprocess.run([executable,test],env=ui_env,check=True)
    if os.environ.get('TRAZO_PUBLIC_ARTIST_UI')=='1':
        ui_env={**os.environ,'TRAZO_INK_RISK_URL':c.base,'TRAZO_SAVE_TEST_URL':c.base,'TRAZO_SAVE_TEST_DIR':str(root/'.work/public-safe-save'),'TRAZO_ARTIST_URL':c.base,'TRAZO_SCENE_TEST_URL':c.base,'TRAZO_HAND_UI_QUICK':'1','PYTHONPATH':str(root)}
        for test in ('tests/smoke_artist_ink_risk.py','tests/smoke_safe_project_save.py','tests/smoke_project_size_ui.py','tests/smoke_scene_artist_workspace.py','tests/smoke_public_artist_gif.py','tests/smoke_title_draft.py','tests/smoke_scene_hand_inspector.py'):
            subprocess.run([executable,test],env=ui_env,check=True)
    if os.environ.get('TRAZO_PUBLIC_TRANSITION_HEADER_UI')=='1':
        ui_env={**os.environ,'TRAZO_STORY_TEST_URL':c.base,'TRAZO_HEADER_TEST_URL':c.base,'TRAZO_HEADER_TEST_DIR':str(root/'.work/public-header'),'PYTHONPATH':str(root)}
        for test in ('tests/smoke_studio_header_independent.py','tests/smoke_studio_header_routes.py','tests/smoke_story_transitions_ui.py','tests/smoke_story_ui.py'):
            subprocess.run([executable,test],env=ui_env,check=True)
    if os.environ.get('TRAZO_PUBLIC_CAMERA_UI')=='1':
        subprocess.run([executable,'tests/smoke_scene_camera_auto.py'],env={**os.environ,'TRAZO_SCENE_TEST_URL':c.base},check=True)
    if os.environ.get('TRAZO_PUBLIC_SCENE_UX_UI')=='1':
        ux=root/'.work/public-scene-ux';ux.mkdir(parents=True,exist_ok=True)
        for folder in ('camera','wheel','time-zoom','format'):(ux/folder).mkdir(exist_ok=True)
        common={**os.environ,'TRAZO_SCENE_TEST_URL':c.base,'TRAZO_CAMERA_VIEWER_EVIDENCE':str(ux/'camera')}
        subprocess.run(['node','tests/scene-camera-viewer-fixture.cjs',str(ux/'camera')],env=common,check=True)
        for test in ('tests/smoke_scene_camera_viewer_frame.py','tests/smoke_scene_camera_set_view.py','tests/smoke_scene_camera_viewer_adversarial.py','tests/smoke_scene_camera_basic_advanced.py'):
            subprocess.run([executable,test],env=common,check=True)
        subprocess.run([executable,'tests/smoke_scene_wheel_scale.py'],env={**common,'TRAZO_WHEEL_EVIDENCE':str(ux/'wheel')},check=True)
        subprocess.run(['node','tests/scene-timeline-zoom-fixture.cjs',str(ux/'camera'/'captions-exit.scene'),str(ux/'time-zoom'/'timeline-zoom.scene')],env=common,check=True)
        subprocess.run([executable,'tests/smoke_scene_timeline_zoom.py'],env={**common,'TRAZO_TIME_ZOOM_EVIDENCE':str(ux/'time-zoom')},check=True)
        subprocess.run([executable,'tests/smoke_scene_format_picker.py'],env={**common,'TRAZO_FORMAT_QA_URL':c.base,'TRAZO_FORMAT_QA_OUT':str(ux/'format')},check=True)
        print('PUBLIC SCENE UX VIEWER, WHEEL, TIMELINE ZOOM AND FORMAT PASS')
    print('PUBLIC ENTRANCE ALL MODES + STRICT PREFLIGHT MP4 PASS')
    print('PUBLIC SCENE + CONTRACT SMOKE PASS')
 finally:call('DELETE',sess)
