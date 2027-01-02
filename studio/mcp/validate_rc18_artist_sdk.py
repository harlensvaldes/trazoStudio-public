"""RC18 installed-package SDK acceptance: no provider, no direct HTTP or external render.
Documentary artist prompt plus user-provided cactus .trazo-only route, Media Tools off.
The script does not claim model autonomy, artistic compliance or image generation.
"""
import argparse, asyncio, datetime, hashlib, json, time
from pathlib import Path
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


def digest(data): return hashlib.sha256(data).hexdigest()
def ident(value): return {k:value[k] for k in ('document_id','revision','fingerprint')}

async def run(package, workspace):
    assert (workspace/'source.png').is_file(), 'copy the published cactus.png as source.png'
    original=digest((workspace/'source.png').read_bytes())
    params=StdioServerParameters(command=str(package/'payload/runtime/python/python.exe'),args=['-I','-B',str(package/'mcp/adapter/server.py'),'--package',str(package),'--workspace',str(workspace),'--authorize-local-agent','--disable-media'])
    records=[]
    async with stdio_client(params) as (read,write), ClientSession(read,write,read_timeout_seconds=datetime.timedelta(seconds=2100)) as c:
        initial=await c.initialize(); listing=await c.list_tools(); assert len(listing.tools)==9 and any(t.name=='trazo_artist' for t in listing.tools)
        async def call(tool,args=None,*,error=None):
            at=time.monotonic();result=await c.call_tool(tool,args or {});data=json.loads(result.content[0].text);duration=round(time.monotonic()-at,3); bytes_=sum(len(b.text.encode('utf-8')) for b in result.content if b.type=='text'); records.append({'tool':tool,'action':(args or {}).get('action',(args or {}).get('operation')),'seconds':duration,'text_bytes':bytes_,'expected_error':error});print(tool,records[-1]['action'],duration,bytes_,flush=True)
            if error: assert result.isError,(tool,data)
            else: assert not result.isError,(tool,data)
            return data
        status=await call('trazo_status');assert status['connected'] and not status['mp4_capabilities']['available']
        offer=await call('trazo_begin_contract');ctx=offer['context'];assert digest(offer['essential_guide'].encode())==offer['essential_digest']
        await call('trazo_artist',{'context':ctx,'action':'discover'},error='pre-ack refusal');await call('trazo_ack_contract',{'context':ctx,'contract_digest':offer['contract_digest'],'essential_digest':offer['essential_digest']})
        # User-provided illustration: the native route has no artist-generation gate.
        async def desc(op,variant=None):
            opts={'context':ctx,'operation':op}
            if variant:opts['variant']=variant
            return await call('trazo_describe_operation',opts)
        async def native(op, **kwargs):return await call('trazo_call',{'context':ctx,'operation':op,**kwargs})
        for op in ('create_session','close_session','create_source_project','simulate_mask','mask_visual','apply_mask','generate_from_mask','inspect_organization','simulate_organization','apply_organization','export_project','open_project','visual_frame','visual_sequence'):await desc(op)
        sid=(await native('create_session'))['result']['session_id'];path={'session_id':sid}
        created=await native('create_source_project',path_parameters=path,body={'source':{'name':'source.png','type':'image/png','data':{'$trazo_file':'source.png','encoding':'base64'}}},select={'document':'/document'});identity=ident(created['selected']['document'])
        sim=await native('simulate_mask',path_parameters=path,body={'expected':identity,'configuration':{'ink_mode':'neutral','threshold':90}},save={'file':'mask-simulation.json'});sim_raw=json.loads((workspace/'mask-simulation.json').read_text(encoding='utf-8'));sm=sim_raw['simulation'];simid=sim_raw.get('simulation_id') or sm.get('simulation_id') or sm.get('simulationId') or sm.get('id');assert simid,sm
        await native('mask_visual',path_parameters={'session_id':sid,'simulation_id':simid},save={'file':'effective-mask.png'},preview=True)
        applied=await native('apply_mask',path_parameters=path,body={'expected':identity,'simulation_id':simid,'request_id':'rc18-mask-apply'},select={'identity':'/identity'});identity=ident(applied['selected']['identity'])
        generated=await native('generate_from_mask',path_parameters=path,body={'expected':identity,'simulation_id':simid,'request_id':'rc18-extract'},select={'identity':'/identity'});identity=ident(generated['selected']['identity'])
        inv=await native('inspect_organization',path_parameters=path,query={'limit':100,'include_path':True},save={'file':'before-organization.json'},select={'count':'/inventory/counts'});before=json.loads((workspace/'before-organization.json').read_text(encoding='utf-8'));strokes=before['inventory']['strokes'];assert len(strokes)==14, len(strokes)
        # Known public cactus fixture: determine a semantically readable pot/body order
        # from actual stroke bounds, with cross-region strokes retained whole.
        print('NATIVE INVENTORY',json.dumps([{'id':x['id'],'bounds':x['geometry']['bounds']} for x in strokes]),flush=True)
        def bounds(stroke):
            geom=stroke['geometry']; b=geom.get('bounds') if isinstance(geom,dict) else None
            if isinstance(b,dict):
                return (b.get('minY',b.get('y',0)),b.get('maxY',b.get('y',0)+b.get('height',0)))
            if isinstance(b,list) and len(b)==4:return (b[1],b[3])
            raise AssertionError(('geometry bounds unavailable',stroke))
        pot=[s['id'] for s in strokes if bounds(s)[0]>=398];assert pot==['stroke-0007','stroke-0008'],pot
        # Human-reviewed cactus fixture: plant silhouette first, shared junctions next, internal spine/detail last.
        plant=['stroke-0003','stroke-0004','stroke-0005','stroke-0006','stroke-0009','stroke-0010','stroke-0001','stroke-0002','stroke-0011','stroke-0014','stroke-0013','stroke-0012'];assert set(pot+plant)=={s['id'] for s in strokes}
        order=pot+plant; operations=[{'type':'createZone','as':'pot','name':'Maceta','ids':pot},{'type':'createZone','as':'plant','name':'Cactus','ids':plant},{'type':'setOrderPolicy','policy':'manual'},{'type':'permute','ids':order}];proposal={'expected':identity,'request_id':'rc18-semantic-order','operations':operations};review=await native('simulate_organization',path_parameters=path,body=proposal,save={'file':'organization-simulation.json'},select={'verdict':'/response/status','integrity':'/response/integrity'});print('ORG SIM',review['selected']['verdict'],review['selected']['integrity']['documentVerdict'],flush=True)
        assert review['selected']['verdict'] not in ('rejected','error') and review['selected']['integrity']['documentVerdict']=='PASS'
        changed=await native('apply_organization',path_parameters=path,body=proposal,save={'file':'organization-apply.json'},select={'identity':'/identity','verdict':'/response/status'});identity=ident(changed['selected']['identity']); assert changed['selected']['verdict'] not in ('rejected','error')
        saved=await native('export_project',path_parameters=path,save={'file':'Cactus-organizado.trazo','pointer':'/project'});assert (workspace/'Cactus-organizado.trazo').is_file()
        await native('close_session',path_parameters=path)
        sid2=(await native('create_session'))['result']['session_id'];q={'session_id':sid2}; reopened=await native('open_project',path_parameters=q,body={'project':{'$trazo_file':'Cactus-organizado.trazo'}},select={'document':'/document'});identity2=ident(reopened['selected']['document']);after=await native('inspect_organization',path_parameters=q,query={'limit':100,'include_path':True},save={'file':'reopened-organization.json'},select={'count':'/inventory/counts'});actual=json.loads((workspace/'reopened-organization.json').read_text(encoding='utf-8'))['inventory'];assert [s['id'] for s in actual['strokes']]==order
        invariant=lambda v:{x['id']:(x['d'],x['width'],x['color'],x['outer']) for x in v}
        assert invariant(strokes)==invariant(actual['strokes']) and all(x['d'] for x in actual['strokes'])
        view={'expected':identity2,'profile':'playback','drawing_duration_ms':4000,'width':480,'height':360,'hand':False}
        seq=await native('visual_sequence',path_parameters=q,body={**view,'offset':0,'limit':100},save={'file':'sequence.json'},select={'plan':'/plan'});native_sequence=json.loads((workspace/'sequence.json').read_text(encoding='utf-8'));assert [x['id'] for x in native_sequence['strokes']]==order
        endpoints=[0,native_sequence['strokes'][len(pot)-1]['endMs'],native_sequence['strokes'][len(pot)+5]['endMs'],native_sequence['strokes'][-1]['endMs']]
        for i,t in enumerate(endpoints):
            await native('visual_frame',path_parameters=q,body={**view,'time_ms':t},save={'file':f'reveal-{i}.png'})
        await native('visual_frame',path_parameters=q,body={**view,'frame_index':seq['selected']['plan']['count']-1},save={'file':'reveal-final-color.png'})
        await native('close_session',path_parameters=q);assert digest((workspace/'source.png').read_bytes())==original
        # Original-image request: the artist protocol provides an actual prompt, not generation.
        discovery=await call('trazo_artist',{'context':ctx,'action':'discover'});assert discovery['artist_runtime_verified'] and not discovery['image_generation']
        async def detail(handle,section):
            text='';off=0;h=None
            while off is not None:
                x=await call('trazo_artist',{'context':ctx,'action':'detail','handle':handle,'section':section,'offset':off});text+=x['text'];off=x['next_offset'];h=x['sha256']
            assert digest(text.encode())==h;return text
        for name in ('artist-core','doodle-direction','artist-quality','ink-policy','composition-contract'):
            content='';off=0;h=None
            while off is not None:
                x=await call('trazo_artist',{'context':ctx,'action':'reference','reference':name,'offset':off});content+=x['text'];off=x['next_offset'];h=x['sha256']
            assert digest(content.encode())==h
        await call('trazo_artist',{'context':ctx,'action':'reference','reference':'../../Windows/win.ini'},error='unknown reference refusal')
        await call('trazo_artist',{'context':ctx,'action':'resolve','parameters':{'illustration':'unknown-test-style'}},error='unknown style refusal')
        rr=await call('trazo_artist',{'context':ctx,'action':'resolve','parameters':{'illustration':'doodle','variant':'basic','mode':'boceto','ink':'black','format_request':'1:1'}});h=rr['handle'];resolved=rr.get('resolution') or json.loads(await detail(h,'resolution')); fmt=json.loads(await detail(h,'format_resolution'));assert resolved['styles']['variant']=='basic' and resolved['styles']['ink']['id']=='black' and resolved['technical_contract']=='black-boceto-regions' and fmt['resolution']['status'].startswith('resolved')
        for name in rr.get('required_guidance',[]):
            content='';off=0;hsh=None
            while off is not None:
                page=await call('trazo_artist',{'context':ctx,'action':'reference','reference':name,'offset':off});content+=page['text'];off=page['next_offset'];hsh=page['sha256']
            assert digest(content.encode())==hsh
        clauses_text={'user':'An original full-body astronaut crocodile, recognizable long snout, curved tail, helmet and spacesuit.','artistic-decisions':'Optimistic explorer looking inquisitively to one side, holding a simple sample jar, relaxed bent knees.','style':'A charming intentional Basic Doodle; reduced, expressive forms and readable silhouette, no ornate decoration.','variant':'Basic construction: a few primary shapes and minimal secondary detail.','format':'Square composition, fully visible character with comfortable white margins.','ink':resolved['styles']['ink']['prompt_clause'],'surfaces':'White empty interiors in every surface, including glass, suit, crocodile, and accessories, without opaque dark fills.','eyes':'Two readable outlined eye regions, pupil regions outlined and white inside; no solid black dots.','line-integrity':'Smooth continuous controlled outlines, close colorable contours; avoid doubled edges and sketch texture.','background':'Pure white background, no environment or shadows.','restrictions':'No text, lettering, branding, photo texture or extraneous marks.','artistic-quality':'Professional character drawing, expressive and deliberate, readable at a glance.','master-detail':'Keep the helmet, long snout and tail legible at thumbnail size, simplify insignia.','stroke-visibility':'High contrast clean structural ink; keep fine meaningful separations visible and do not let regions merge.'}
        required=resolved['required_obligations'];assert set(required)<=set(clauses_text),required
        record={'user_requirements':['Basic doodle of an astronaut crocodile. No color requested.'],'artistic_decisions':{'pose':'inquisitive explorer, full body','format':'square monochrome'},'clauses':[{'id':'c'+str(i),'text':clauses_text[k],'source_ids':[k]} for i,k in enumerate(required)],'obligations':[{'id':k,'text':clauses_text[k],'source_locator':'Verified artist guide and resolved contract','condition':True,'clause_ids':['c'+str(i)],'disposition':'represented'} for i,k in enumerate(required)],'semantic_review':{'status':'reviewed','notes':'Documentary SDK fixture; visual semantics described but no generated artifact or artistic certification.'},'conflicts':[],'unverified_capabilities':['Host image generator unavailable in this SDK test; no image generated; native mask for this prompt not checked.']}
        malformed={**record,'obligations':record['obligations'][:-1]};bad=await call('trazo_artist',{'context':ctx,'action':'check','handle':h,'record':malformed});assert not bad['ok']
        result=await call('trazo_artist',{'context':ctx,'action':'check','handle':h,'record':record,'save_record':'crocodile-prepared.json'});assert result['ok'] and not result['image_generated'] and not result['generation_authorized'] and not result['native_mask_verified'];prompt=await detail(h,'prompt');assert digest(prompt.encode())==result['prompt_sha256'] and 'astronaut crocodile' in prompt
        # Failed revision must not silently expose the previous checked prompt.
        bad_after=await call('trazo_artist',{'context':ctx,'action':'check','handle':h,'record':malformed});assert not bad_after['ok']
        await call('trazo_artist',{'context':ctx,'action':'detail','handle':h,'section':'prompt'},error='stale checked prompt refusal')
        assert (await call('trazo_artist',{'context':ctx,'action':'check','handle':h,'record':record}))['ok']
        await call('trazo_artist',{'context':ctx,'action':'release','handle':h});await call('trazo_artist',{'context':ctx,'action':'detail','handle':h,'section':'prompt'},error='released handle refusal')
        adv=await call('trazo_artist',{'context':ctx,'action':'resolve','parameters':{'illustration':'doodle','variant':'advanced','mode':'ilustracion-color','coloring':'cel-shading','ink':'magenta','format_request':'9:16','eye_representation':'color-pupils'}}); ah=adv['handle']; ar=adv.get('resolution') or json.loads(await detail(ah,'resolution')); af=json.loads(await detail(ah,'format_resolution')); assert ar['styles']['variant']=='advanced' and ar['styles']['coloring']['id']=='cel-shading' and ar['styles']['ink']['id']=='magenta' and af['resolution']['status'].startswith('resolved'); await call('trazo_artist',{'context':ctx,'action':'release','handle':ah})
        custom=await call('trazo_artist',{'context':ctx,'action':'resolve','parameters':{'variant':'basic','mode':'boceto','ink':'black','format_request':'1:1'}});ch=custom['handle'];cr=custom.get('resolution') or json.loads(await detail(ch,'resolution'));assert cr['styles']['illustration'] is None;await call('trazo_artist',{'context':ctx,'action':'release','handle':ch})
        report={'protocol':initial.protocolVersion,'media_disabled':True,'model_autonomy':False,'image_generation':False,'source_sha256':original,'artist':result,'trazo':saved['saved'],'semantic_zones':{'pot':pot,'plant':plant},'records':records};(workspace/'rc18-sdk-artist-receipt.json').write_text(json.dumps(report,indent=2),encoding='utf-8');print('PASS: RC18 real artist preparation and native trazo-only',flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--package',type=Path,required=True);p.add_argument('--workspace',type=Path,required=True);a=p.parse_args();asyncio.run(run(a.package,a.workspace))
