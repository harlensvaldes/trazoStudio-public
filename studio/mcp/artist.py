"""Optional manifest-bound artist preparation. No image generation or provider access."""
from __future__ import annotations

from contextlib import contextmanager, ExitStack
from pathlib import Path, PurePosixPath
import collections
import re
import secrets
import sys
import types

from workspace import fail, sha, json_bytes, parse_json, locked_ancestors, locked_input, check_node

LOCK_PATH = "agents/dibujante-bocetos/runtime.lock.json"
EXPECTED_RUNTIME_SHA256 = "467bec68baf9507362f0dae5aaee0f9e37b1b325aac94385111d9527b26f4b3e"
VERIFIER = "scripts/artist_runtime_manifest.py"
STYLE_RESOLVER = "scripts/resolve_style_catalogs.py"
CANDIDATE = "scripts/candidate_integration.py"
FORMAT_RESOLVER = ".agents/skills/formatos-boceto/scripts/resolve_format.py"
ILLUSTRATION_CATALOG = ".agents/skills/estilos-ilustracion/catalogo.json"
COLOR_CATALOG = ".agents/skills/estilos-coloreado/catalogo.json"
MAX_RUNTIME_FILE = 2 * 1024 * 1024
MAX_RUNTIME_BYTES = 16 * 1024 * 1024
MAX_RUNTIME_FILES = 128
MAX_RECORD_BYTES = 48 * 1024
MAX_HANDLES = 8
MAX_WIRE = 7600
PAGE_WIRE = 3600
HEX = re.compile(r"^[0-9a-f]{64}$")
KEY = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
GUIDANCE = {
    "artist-core": "agents/dibujante-bocetos/CORE.md",
    "doodle-direction": "docs/dibujante-bocetos/doodle-v2.1.md",
    "artist-modes": "docs/dibujante-bocetos/modes.md",
    "artist-quality": "docs/dibujante-bocetos/quality-policies.md",
    "artist-record": "docs/dibujante-bocetos/record.md",
    "ink-policy": "docs/politica-modalidades-tinta.md",
    "composition-contract": ".agents/skills/composicion-prompt-imagen/references/contract.md",
    "composition-professional": ".agents/skills/composicion-prompt-imagen/references/professional.md",
    "composition-conservation": ".agents/skills/composicion-prompt-imagen/references/conservation-review.md",
    "composition-strokes": ".agents/skills/composicion-prompt-imagen/references/stroke-visibility.md",
    "image-tool-guide": ".agents/skills/composicion-prompt-imagen/references/image-gen.md",
    "format-composition": ".agents/skills/formatos-boceto/references/formatos-y-composicion.md",
}
REQUIRED_FILES = {VERIFIER,STYLE_RESOLVER,CANDIDATE,FORMAT_RESOLVER,ILLUSTRATION_CATALOG,COLOR_CATALOG,*GUIDANCE.values()}


def _text(value, label, maximum=4000, *, nonempty=True):
    if not isinstance(value,str) or len(value)>maximum or (nonempty and not value.strip()) or "\x00" in value:
        fail("ARTIST_INVALID_ARGUMENT", f"Invalid bounded {label}.")
    return value


def _object(value, label, allowed, required=()):
    if not isinstance(value,dict) or set(value)-set(allowed) or set(required)-set(value):
        fail("ARTIST_INVALID_ARGUMENT", f"Unexpected or missing fields in {label}.")
    return value


def _array(value, label, maximum, *, nonempty=False):
    if not isinstance(value,list) or len(value)>maximum or (nonempty and not value):
        fail("ARTIST_INVALID_ARGUMENT", f"Invalid bounded {label}.")
    return value


def _identifier(value,label):
    if not isinstance(value,str) or not KEY.fullmatch(value):
        fail("ARTIST_INVALID_ARGUMENT", f"Invalid {label}.")
    return value


def _wire(value):
    return len(json_bytes({'content':[{'type':'text','text':json_bytes(value).decode()}],
                           'isError':False,'resultType':'complete'}))


def _page(value, offset, identity):
    # Exact UTF-8 bytes, character offsets (not byte offsets).
    text=value if isinstance(value,str) else json_bytes(value).decode('utf-8')
    if type(offset) is not int or not 0<=offset<=len(text):
        fail("ARTIST_INVALID_ARGUMENT","Use a returned next_offset.")
    digest=sha(text.encode('utf-8'))
    def answer(end):
        return {**identity,"sha256":digest,"offset":offset,"total_chars":len(text),
                "next_offset":end if end<len(text) else None,"text":text[offset:end]}
    lo,hi=offset,len(text)
    while lo<hi:
        mid=(lo+hi+1)//2
        if _wire(answer(mid))<=PAGE_WIRE: lo=mid
        else: hi=mid-1
    if lo==offset and offset<len(text):
        fail("ARTIST_PAGE_LIMIT","Cannot fit page metadata in transport budget.")
    return answer(lo)


def _path(root, relative):
    # Only the sealed installed runtime can name files, never MCP request fields.
    if not isinstance(relative,str) or len(relative)>300 or "\\" in relative or ":" in relative:
        fail("ARTIST_RUNTIME_INTEGRITY","Artist runtime contains an invalid relative path.")
    p=PurePosixPath(relative)
    if p.is_absolute() or not p.parts or p.as_posix()!=relative or "." in p.parts or ".." in p.parts:
        fail("ARTIST_RUNTIME_INTEGRITY","Artist runtime contains an invalid relative path.")
    return root.joinpath(*p.parts)


def _read_locked(root, relative, stack):
    path=_path(root,relative)
    check_node(path,single_link=True)
    parent=stack.enter_context(locked_ancestors(path.parent))
    file=stack.enter_context(locked_input(path,parent))
    import os
    info=os.fstat(file.fileno())
    if info.st_nlink!=1 or info.st_size>MAX_RUNTIME_FILE:
        fail("ARTIST_RUNTIME_INTEGRITY","Artist runtime file size/link is not permitted.")
    raw=file.read(MAX_RUNTIME_FILE+1)
    if len(raw)>MAX_RUNTIME_FILE or len(raw)!=info.st_size:
        fail("ARTIST_RUNTIME_INTEGRITY","Artist runtime file changed while locked.")
    return raw


def _module(root, path, source, name):
    """Execute only exact lock-verified installed script bytes, not any user code."""
    mod=types.ModuleType(name)
    mod.__file__=str(_path(root,path))
    exec(compile(source,mod.__file__,'exec'),mod.__dict__)
    return mod


@contextmanager
def _runtime(root, guide):
    markers=re.findall(r"^MCP-ARTIST-RUNTIME-SHA256: ([0-9a-f]{64})$",guide or "",re.MULTILINE)
    if len(markers)!=1:
        fail("ARTIST_RUNTIME_UNAVAILABLE","This installed engine does not advertise an artist runtime.")
    expected=markers[0]
    if expected!=EXPECTED_RUNTIME_SHA256:
        fail("ARTIST_RUNTIME_INTEGRITY","Artist runtime digest differs from the reviewed bridge build.")
    try:
        with ExitStack() as stack:
            lock_raw=_read_locked(root,LOCK_PATH,stack)
            if sha(lock_raw)!=expected:
                fail("ARTIST_RUNTIME_INTEGRITY","Artist runtime manifest digest did not match the live native contract.")
            lock=parse_json(lock_raw)
            files=lock.get('files_sha256') if isinstance(lock,dict) else None
            if (not isinstance(lock,dict) or lock.get('schema_version')!=1 or
                not isinstance(files,dict) or not REQUIRED_FILES<=set(files) or
                not 1<=len(files)<=MAX_RUNTIME_FILES or
                any(not isinstance(h,str) or not HEX.fullmatch(h) for h in files.values())):
                fail("ARTIST_RUNTIME_INTEGRITY","Artist runtime manifest structure is unsupported.")
            overrides=lock.get('edition_overrides',{})
            if (not isinstance(overrides,dict) or not overrides or
                any(not isinstance(ed,dict) or not set(ed)<=set(files) or
                    any(not isinstance(h,str) or not HEX.fullmatch(h) for h in ed.values()) for ed in overrides.values())):
                fail("ARTIST_RUNTIME_INTEGRITY","Artist runtime edition pins are invalid.")
            data={}; total=0
            for rel in files:
                data[rel]=_read_locked(root,rel,stack)
                total+=len(data[rel])
                if total>MAX_RUNTIME_BYTES:
                    fail("ARTIST_RUNTIME_INTEGRITY","Artist runtime exceeds verification budget.")
            actual={rel:sha(raw) for rel,raw in data.items()}
            editions=[name for name,ed in overrides.items() if {**files,**ed}==actual]
            if not editions:
                fail("ARTIST_RUNTIME_INTEGRITY","Artist runtime file hashes or edition coherence did not verify.")
            # Verification and reads use the same locked package files. Never import
            # anything from the project folder or a tool-supplied path.
            verifier=_module(root,VERIFIER,data[VERIFIER],"_trazo_artist_verify")
            proof=verifier.verify_runtime(root, expected_manifest_sha256=expected)
            if not proof.get('ok') or proof.get('manifest_sha256')!=expected:
                fail("ARTIST_RUNTIME_INTEGRITY","Installed artist runtime verifier rejected the package.")
            style=_module(root,STYLE_RESOLVER,data[STYLE_RESOLVER],"resolve_style_catalogs")
            old=sys.modules.get('resolve_style_catalogs')
            sys.modules['resolve_style_catalogs']=style
            try:
                candidate=_module(root,CANDIDATE,data[CANDIDATE],"_trazo_artist_candidate")
                formats=_module(root,FORMAT_RESOLVER,data[FORMAT_RESOLVER],"_trazo_artist_formats")
                # The verified candidate deliberately imports its style resolver
                # lazily inside resolve_request. Keep the exact verified module
                # alias for this serialized, locked operation only.
                yield lock, data, candidate, formats, expected, editions
            finally:
                if old is None: sys.modules.pop('resolve_style_catalogs',None)
                else: sys.modules['resolve_style_catalogs']=old
    except OSError:
        fail("ARTIST_RUNTIME_INTEGRITY","Installed artist runtime is unavailable or cannot be verified.")


PARAMS = {
    "illustration":{"type":"string","description":"Exact advertised illustration catalog ID; omit for uncataloged/custom direction."},
    "variant":{"type":"string","enum":["basic","advanced"]},
    "mode":{"type":"string","enum":["boceto","ilustracion-color"]},
    "coloring":{"type":"string","description":"Exact advertised coloring ID; explicit finish for color."},
    "ink":{"type":"string","enum":["black","magenta"]},
    "format_request":{"type":"string","description":"Resolved format text or media destination, not a path."},
    "humor_requested":{"type":"boolean"},
    "eye_representation":{"type":"string","enum":["regions","none","color-pupils","compact-pupils","dot-eyes"]},
    "marks":{"type":"array","items":{"type":"string"},"maxItems":16},
    "mark_authorization":{"type":"string","description":"Actual literal commission-scoped user request for compact marks; never invent."},
}


def _properties(fields, required):
    return {"type":"object","properties":fields,"required":required,"additionalProperties":False}


def _string(cap):
    return {"type":"string","maxLength":cap}


def _items(item, count):
    return {"type":"array","items":item,"maxItems":count}


RECORD_SCHEMA = _properties({
    "user_requirements":{"oneOf":[_string(5000),_items(_string(1000),32)]},
    "artistic_decisions":{"type":"object","additionalProperties":{"oneOf":[_string(2500),{"type":"null"}]},"maxProperties":24},
    "clauses":_items(_properties({"id":_string(80),"text":_string(5000),"source_ids":_items(_string(80),64)},["id","text","source_ids"]),48),
    "obligations":_items(_properties({
        "id":_string(80),"text":_string(2500),"source_locator":_string(500),"condition":{"type":"boolean"},
        "clause_ids":_items(_string(80),48),
        "disposition":{"type":"string","enum":["represented","merged","agent_only","inapplicable","unresolved"]},
        "reason":{"oneOf":[_string(1000),{"type":"null"}]},
    },["id","text","source_locator","condition","clause_ids","disposition"]),96),
    "semantic_review":_properties({"status":{"type":"string","enum":["reviewed"]},"notes":_string(1024)},["status","notes"]),
    "conflicts":_items(_string(1000),24),
    "unverified_capabilities":_items(_string(1000),24),
},["user_requirements","artistic_decisions","clauses","obligations","semantic_review","conflicts","unverified_capabilities"])


def _params(value):
    p=_object(value,'parameters',PARAMS)
    for k,v in p.items():
        if k=='humor_requested':
            if type(v) is not bool: fail("ARTIST_INVALID_ARGUMENT","humor_requested must be Boolean.")
        elif k=='marks':
            for m in _array(v,'marks',16): _text(m,'mark',120)
        else:
            _text(v,k,1000 if k in ('format_request','mark_authorization') else 120)
            if 'enum' in PARAMS[k] and v not in PARAMS[k]['enum']:
                fail("ARTIST_INVALID_ARGUMENT","Unsupported artistic parameter selection.")
    return p


def _validate_record(record):
    keys={'user_requirements','artistic_decisions','clauses','obligations','semantic_review','conflicts','unverified_capabilities'}
    _object(record,'record',keys,keys)
    if len(json_bytes(record))>MAX_RECORD_BYTES:
        fail("ARTIST_INVALID_ARGUMENT","Artist record exceeds the preparation budget.")
    # Brief and decisions are explicit text/typed collections; no filenames are read.
    req=record['user_requirements']
    if isinstance(req,str): _text(req,'actual user requirements',5000)
    else:
        for v in _array(req,'user_requirements',32,nonempty=True): _text(v,'user requirement',1000)
    decisions=record['artistic_decisions']
    if not isinstance(decisions,dict) or not decisions or len(decisions)>24:
        fail("ARTIST_INVALID_ARGUMENT","Provide bounded named artistic decisions.")
    for name,value in decisions.items():
        _identifier(name,'decision name')
        if value is not None:
            _text(value,'artistic decision',2500)
    for c in _array(record['clauses'],'clauses',48,nonempty=True):
        _object(c,'clause',{'id','text','source_ids'},{'id','text','source_ids'})
        _identifier(c['id'],'clause ID');_text(c['text'],'clause text',5000)
        for oid in _array(c['source_ids'],'source_ids',64,nonempty=True): _identifier(oid,'obligation ID')
    for o in _array(record['obligations'],'obligations',96,nonempty=True):
        _object(o,'obligation',{'id','text','source_locator','condition','clause_ids','disposition','reason'},
                {'id','text','source_locator','condition','clause_ids','disposition'})
        _identifier(o['id'],'obligation ID');_text(o['text'],'obligation text',2500)
        _text(o['source_locator'],'source locator (text only)',500)
        if type(o['condition']) is not bool: fail("ARTIST_INVALID_ARGUMENT","condition must be Boolean.")
        for cid in _array(o['clause_ids'],'clause_ids',48): _identifier(cid,'clause ID')
        if o['disposition'] not in ('represented','merged','agent_only','inapplicable','unresolved'):
            fail("ARTIST_INVALID_ARGUMENT","Invalid obligation disposition.")
        if 'reason' in o and o['reason'] is not None: _text(o['reason'],'reason',1000)
    _object(record['semantic_review'],'semantic_review',{'status','notes'},{'status','notes'})
    if record['semantic_review']['status']!='reviewed':
        fail("ARTIST_INVALID_ARGUMENT","Agent semantic review must be explicitly declared.")
    _text(record['semantic_review']['notes'],'semantic review notes',1024)
    for text in _array(record['conflicts'],'conflicts',24): _text(text,'conflict',1000)
    for text in _array(record['unverified_capabilities'],'unverified_capabilities',24,nonempty=True): _text(text,'unverified capability',1000)
    return record


def _frozen(value):
    return parse_json(json_bytes(value))


def _format_blocked(fmt):
    """Use the verified format resolver, never the caller's claimed conflicts."""
    resolution=fmt.get('resolution',{})
    compliance=fmt.get('compliance',{})
    obligations=compliance.get('obligations',{})
    environment=compliance.get('environment',{})
    status=resolution.get('status','')
    if not isinstance(status,str) or not status.startswith('resolved'):
        return 'unresolved_format'
    if resolution.get('conflicts'):
        return 'resolver_conflict'
    if obligations.get('status')!='meets' or any(c.get('status') in ('blocked','conflict') for c in obligations.get('checks',[])):
        return 'format_obligation_not_met'
    if environment.get('status') in ('blocked','conflict') or any(c.get('status') in ('blocked','conflict') for c in environment.get('checks',[])):
        return 'known_export_limitation'
    return None

class Artist:
    def __init__(self, package):
        self.package=package
        self.context=None
        self.handles=collections.OrderedDict()
        self.pages={}
        self.references_delivered=set()

    def clear(self):
        self.context=None
        self.handles.clear()
        self.pages.clear()
        self.references_delivered.clear()

    def begin(self, context):
        self.clear()
        self.context=context

    def _handle(self, hand, digest):
        item=self.handles.get(hand)
        if item is None or item['manifest_sha256']!=digest:
            fail("ARTIST_HANDLE_REQUIRED","Use a live resolution handle from this workflow context.")
        return item

    def call(self, native, workspace, args):
        # The same acknowledged native context gate as productive operations.
        native.context_check(args['context'],acknowledged=True)
        if native.cancelled.is_set() or args['context']!=self.context:
            fail("CONTEXT_REQUIRED","Begin and acknowledge a fresh local workflow.")
        action=args.get('action')
        allowed={
            'discover':{'context','action'},
            'reference':{'context','action','reference','offset'},
            'resolve':{'context','action','parameters'},
            'check':{'context','action','handle','record','save_record'},
            'detail':{'context','action','handle','section','offset'},
            'release':{'context','action','handle'},
        }
        required={
            'discover':(), 'reference':('reference',),
            'resolve':('parameters',), 'check':('handle','record'),
            'detail':('handle','section'), 'release':('handle',),
        }
        if not isinstance(action,str) or action not in allowed: fail("ARTIST_INVALID_ARGUMENT","Unknown artist action.")
        # A revised check invalidates the previous deliverable, even when malformed.
        # Only an exact live handle in this acknowledged context can be invalidated.
        if action=='check' and isinstance(args.get('handle'),str):
            prior=self.handles.get(args['handle'])
            if prior is not None:
                prior['checked']=None
                for sec in ('record','prompt'): self.pages.pop(('detail',args['handle'],sec),None)
        _object(args,'artist action',allowed[action],required[action])
        root=Path(self.package.root)/'payload'/'app'
        with _runtime(root,native.manifest.get('guide')) as (lock,data,candidate,formats,digest,editions):
            if native.cancelled.is_set():
                fail("CONNECTION_CLOSED","Local workflow was cancelled.")
            if action=='discover':
                def ids(path):
                    return [{'id':p['id'],'name':p['name'],**({'mode':p['mode']} if 'mode' in p else {})}
                            for p in parse_json(data[path])['styles']]
                return {'artist_runtime_verified':True,'manifest_sha256':digest,'candidate':lock.get('candidate'),
                        'editions_verified':editions,'catalog':{'illustration':ids(ILLUSTRATION_CATALOG),'coloring':ids(COLOR_CATALOG),
                        'variant':['basic','advanced'],'ink':['black','magenta'],'mode':['boceto','ilustracion-color']},
                        'guidance_ids':list(GUIDANCE),
                        'native_references':['produccion-audiovisual','organizador-estudio','validacion-entregables','calibracion-mascaras','validacion-boceto'],
                        'workflow':'Only for a brief requiring an original artwork prompt. Read relevant artist guidance; resolve explicit decisions, compose clauses/obligations, check structural record. Supplied PNG/JPEG and .trazo may go directly to existing native operations.',
                        'source_only_instructions':'Developer registration, repository, .venv and terminal commands found in artist guidance are source-only. Portable MCP uses these verified actions; do not seek a private repository or run those source commands.',
                        'image_generation':False,'provider_access':False,'generation_authorized':False,
                        'external_host':'Only when intended by the user, use the actual image tool available in the host, with its documented parameters and no provider substitution. Save the original in the authorized project folder. Before extraction, import and inspect official native effective mask; visual/artistic and native validation remain mandatory. If no image tool, deliver the verified prompt/record only.'}
            if action=='reference':
                name=args['reference']
                if name not in GUIDANCE: fail("ARTIST_UNKNOWN_REFERENCE","Choose an advertised artist guidance ID, never a file path.")
                offset=args.get('offset',0); key=('reference',name)
                if offset and self.pages.get(key)!=offset:
                    fail("ARTIST_INVALID_ARGUMENT","Read guidance pages in order from offset 0.")
                output=_page(data[GUIDANCE[name]].decode('utf-8'),offset,{'reference':name,'manifest_sha256':digest})
                self.pages[key]=output['next_offset']
                if output['next_offset'] is None:
                    self.references_delivered.add(name)
                return output
            if action=='resolve':
                p=_params(args['parameters'])
                if len(self.handles)>=MAX_HANDLES:
                    fail("ARTIST_HANDLE_LIMIT","Release an unused artist handle before resolving another.")
                try:
                    resolution=candidate.resolve_request(**p)
                    fmt=formats.resolve(resolution['format_request'])
                except (ValueError,TypeError):
                    fail("ARTIST_RESOLUTION_REJECTED","Existing artist resolver rejected conflicting or unsupported decisions; review the catalog, eye/ink/mark contract and explicit format.")
                hand='artist-'+secrets.token_hex(12)
                if native.cancelled.is_set(): fail("CONNECTION_CLOSED","Local workflow was cancelled.")
                # Require delivery of only the relevant minimum exact artist guides;
                # no assertion that a tool delivery proves comprehension. This optional
                # scope is never imposed on supplied-image/native-Illustration work.
                guidance=['artist-record','artist-quality','ink-policy']
                styles=resolution.get('styles',{})
                illustration=styles.get('illustration')
                if isinstance(illustration,dict) and illustration.get('id')=='doodle':
                    guidance.append('doodle-direction')
                if styles.get('ink',{}).get('id')=='magenta':
                    guidance.append('artist-modes')
                item={'manifest_sha256':digest,'resolution':_frozen(resolution),'format_resolution':_frozen(fmt),
                      'required_guidance':guidance,'checked':None}
                self.handles[hand]=item
                compact_fmt={k:fmt[k] for k in ('resolution','composition','destination','generator','export') if k in fmt}
                answer={'handle':hand,'manifest_sha256':digest,
                        'resolution_sha256':sha(json_bytes(resolution)),
                        'resolution':resolution,'format_resolution':compact_fmt,
                        'required_guidance':guidance,'guidance_already_delivered':sorted(set(guidance)&self.references_delivered),
                        'format_view':'Selected exact fields; detail(format_resolution) provides full exact pages.',
                        'format_blocker':_format_blocked(fmt),
                        'next':'Compose the artistic clauses and atomic obligation links from the exact resolution and relevant guidance; explicitly review semantics, then call check. No generation authorized.'}
                if answer['format_blocker']:
                    answer['next']='Resolve the known format blocker; inspect detail(format_resolution), release this handle and resolve a compatible request. No prompt can PASS while blocked.'
                if _wire(answer)>MAX_WIRE:
                    answer['format_resolution']={k:fmt[k] for k in ('resolution','destination') if k in fmt}
                    answer['format_view']='Read detail(format_resolution) for complete exact canvas and format data.'
                if _wire(answer)>MAX_WIRE:
                    del answer['resolution']
                    answer['resolution_notice']='Read detail(resolution) for complete exact artistic resolution.'
                return answer
            item=self._handle(args['handle'],digest)
            if action=='release':
                del self.handles[args['handle']]
                for key in list(self.pages):
                    if len(key)>1 and key[0]=='detail' and key[1]==args['handle']:
                        del self.pages[key]
                return {'released':True}
            if action=='detail':
                sec=args['section']
                if sec not in ('resolution','format_resolution','record','prompt'):
                    fail("ARTIST_INVALID_ARGUMENT","Choose an advertised artist detail section.")
                if sec in ('record','prompt'):
                    if item['checked'] is None: fail("ARTIST_CHECK_REQUIRED","Check a record first.")
                    value=item['checked'] if sec=='record' else item['checked']['payload']['prompt']
                else: value=item[sec]
                offset=args.get('offset',0); key=('detail',args['handle'],sec)
                if offset and self.pages.get(key)!=offset:
                    fail("ARTIST_INVALID_ARGUMENT","Read detail pages in order from offset 0.")
                result=_page(value,offset,{'handle':args['handle'],'section':sec,'manifest_sha256':digest})
                self.pages[key]=result['next_offset']
                return result
            if _format_blocked(item['format_resolution']):
                fail('ARTIST_FORMAT_UNRESOLVED','The verified format resolver found an unresolved requirement, binding conflict or known export limitation. Inspect detail(format_resolution) and resolve a compatible request; no payload was approved.')
            missing=set(item['required_guidance'])-self.references_delivered
            if missing:
                fail('ARTIST_GUIDANCE_REQUIRED','Retrieve all pages of the applicable artist reference IDs: '+', '.join(sorted(missing))+'. Delivery is not proof of comprehension.')
            record=_validate_record(args['record'])
            record={**_frozen(record),'resolution':_frozen(item['resolution']),
                    'format_resolution':_frozen(item['format_resolution']),
                    'payload':{'prompt':'\n\n'.join(c['text'] for c in record['clauses']),'transparent_background':False}}
            verdict=candidate.check_record(record)
            if not verdict.get('ok'):
                # Existing checker yields structural diagnostics. Avoid returning
                # arbitrary user-controlled error strings or unbounded malformed data.
                errors=[str(e)[:250] for e in verdict.get('errors',[])[:20]]
                output={'ok':False,'scope':'structural record only; no image generated','diagnostics':errors}
                if _wire(output)>MAX_WIRE: output['diagnostics']=errors[:6]
                return output

            if native.cancelled.is_set():
                fail("CONNECTION_CLOSED","Local workflow was cancelled.")
            result={'ok':True,'handle':args['handle'],'manifest_sha256':digest,
                    'scope':'Structural integration PASS; semantic review is agent testimony, not automated certification.',
                    'record_sha256':sha(json_bytes(record)),
                    'prompt_sha256':sha(record['payload']['prompt'].encode('utf-8')),
                    'image_generated':False,'generation_authorized':False,'native_mask_verified':False,
                    'next':'Use only an authorized available host image tool as documented; if unavailable deliver the prompt. Any produced image requires actual native import and official mask review before extraction.'}
            if 'save_record' in args:
                name=args['save_record']
                if Path(name).suffix.lower()!='.json':
                    fail("ARTIST_INVALID_ARGUMENT","Save the checked record only as a new relative .json file.")
                if native.cancelled.is_set(): fail('CONNECTION_CLOSED','Local workflow was cancelled.')
                result['saved']=workspace.write(name,json_bytes(record))
            if _wire({**result,'payload':record['payload']})<=MAX_WIRE:
                result['payload']=record['payload']
            else: result['payload_notice']='Read detail(prompt) exact pages before using the payload; transparent_background=false.'
            item['checked']=record
            return result
