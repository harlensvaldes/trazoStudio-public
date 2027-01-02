"""Adversarial unit coverage for the dependency-free local bridge."""
from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

SRC = Path(__file__).resolve().parents[1] / "studio" / "mcp"
sys.path.insert(0, str(SRC))
from workspace import Workspace, BridgeError, parse_json, pointer, sha, locked_ancestors, locked_input, publish_windows, validate_local_volume
from native import Native, NoRedirect, Package, ROUTES, safe_validation_issues, schema_location_names, request_timeout, HOST_TOOL_TIMEOUT
from server import RPC, MODERN, DEFINITIONS, MAX_LINE, safe_headers, Bridge, page_text, wire_size, exact_view, request_view, operation_variants, DISCOVERY_BUDGET, TARGET_PAGE


class ValidationDiagnosticTests(unittest.TestCase):
    def test_only_known_schema_locations_and_fixed_types(self):
        names=schema_location_names({"components":{"schemas":{"Demo":{"properties":{"expected":{},"fingerprint":{}}}}}})
        details={"issues":[{"location":["body","expected"],"type":"missing","input":"PRIVATE"},
                          {"location":["body","PRIVATE",0],"type":"PRIVATE","ctx":{"secret":"PRIVATE"}}]}
        actual=safe_validation_issues(details,names)
        self.assertEqual(actual,[{"location":["body","expected"],"type":"missing"},
                                {"location":["body","<unrecognized>",0],"type":"validation_error"}])
        self.assertNotIn("PRIVATE",json.dumps(actual))
    def test_limits_and_malformed_issues(self):
        details={"issues":[{"location":["body"]*50,"type":"missing"}]*100}
        actual=safe_validation_issues(details,frozenset({"body"}))
        self.assertEqual(len(actual),32)
        self.assertEqual(len(actual[0]["location"]),16)
        self.assertEqual(safe_validation_issues({"issues":"not-list"},frozenset()),[])


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='trazo-mcp-test-', dir=Path.home())
        self.path = Path(self.temp.name)
        self.ws = Workspace(self.path)
        (self.path / "example.json").write_text('{"pieces":[1,2],"title":"OK"}', encoding="utf-8")

    def tearDown(self):
        self.temp.cleanup()

    def denied(self, name):
        with self.assertRaises(BridgeError):
            self.ws.path(name, input_file=True)

    def test_scoped_relative_valid(self):
        self.assertEqual(self.ws.expand({"project":{"$trazo_file":"example.json","pointer":"/pieces/1"}}), {"project":2})
        self.assertIn("pieces", self.ws.expand({"$trazo_file":"example.json","encoding":"utf8"}))

    def test_outside_and_windows_special_paths(self):
        for name in ("../../foo.json", "../example.json", "/foo.json", "C:/Windows/win.ini",
                     "C:foo.json", "\\\\server\\share\\x.json", "a\\b.json", "a//b.json",
                     "a/../b.json", "file.json:stream", "NUL.json", "COM1.png", "LPT2.wav",
                     "a./b.json", "a /b.json", "a/%2e%2e/b.json", "a/./b.json", "a/\0b.json", ".codex/config.json", ".vscode/mcp.json", ".env"):
            with self.subTest(name=name): self.denied(name)

    def test_hardlinked_source_denied(self):
        hard = self.path / "linked.json"
        os.link(self.path / "example.json", hard)
        with self.assertRaisesRegex(BridgeError, "Hard-linked"):
            self.ws.read("linked.json")

    def test_symlink_denied_where_supported(self):
        target = self.path / "source.json"
        target.write_text("{}", encoding="utf-8")
        try:
            (self.path/"link.json").symlink_to(target)
        except OSError:
            self.skipTest("OS does not grant symlink creation")
        with self.assertRaises(BridgeError):
            self.ws.read("link.json")

    def test_unsupported_file_extension(self):
        (self.path / ".env").write_text("private", encoding="utf-8")
        with self.assertRaises(BridgeError):
            self.ws.read('.env')

    def test_input_bound(self):
        with self.assertRaises(BridgeError):
            self.ws.read("example.json", max_bytes=1)

    def test_atomic_no_replace_and_hash(self):
        receipt = self.ws.write("new.scene", b"test")
        self.assertEqual(receipt["sha256"], sha(b"test"))
        self.assertEqual((self.path / "new.scene").read_bytes(), b"test")
        with self.assertRaisesRegex(BridgeError, "already exists"):
            self.ws.write("new.scene", b"overwrite")
        self.assertEqual((self.path / "new.scene").read_bytes(), b"test")
        self.assertEqual((self.path / "new.scene").stat().st_nlink, 1)
        self.assertEqual(list(self.path.glob(".trazo-mcp-*")), [])

    @unittest.skipUnless(os.name=='nt','Windows exclusive handle test')
    def test_locked_ancestors_block_rename(self):
        d = self.path / 'nested'; d.mkdir()
        with locked_ancestors(d):
            with self.assertRaises(OSError):
                d.rename(self.path / 'moved')
        d.rename(self.path / 'moved')
        self.assertTrue((self.path / 'moved').is_dir())

    @unittest.skipUnless(os.name=='nt','Windows exclusive handle test')
    def test_locked_input_denies_write_and_rename(self):
        p = self.path / 'example.json'
        with locked_ancestors(p.parent), locked_input(p) as inp:
            with self.assertRaises(OSError):
                p.open('wb').close()
            with self.assertRaises(OSError):
                p.rename(self.path / 'changed.json')
            self.assertIn(b'pieces',inp.read())

    @unittest.skipUnless(os.name=='nt','Windows exclusive handle test')
    def test_handle_publication_collision_and_cleanup(self):
        p = self.path / 'example.json'; original=p.read_bytes()
        with locked_ancestors(p.parent):
            with self.assertRaises(BridgeError): publish_windows(p,b'attack')
        self.assertEqual(p.read_bytes(),original)
        self.assertEqual(list(self.path.glob('.trazo-mcp-*')),[])

    @unittest.skipUnless(os.name=='nt','Windows volume test')
    def test_remote_drive_rejected_before_io(self):
        from unittest.mock import MagicMock
        fake = MagicMock(); fake.GetDriveTypeW.return_value = 4
        with patch('ctypes.WinDLL',return_value=fake), self.assertRaisesRegex(BridgeError,'mapped'):
            validate_local_volume(Path('Z:/project'))
        fake.GetDriveTypeW.return_value=3; fake.GetVolumeInformationW.return_value=False
        with patch('ctypes.WinDLL',return_value=fake), self.assertRaisesRegex(BridgeError,'NTFS'):
            validate_local_volume(Path('Z:/project'))
        with self.assertRaises(BridgeError): validate_local_volume(Path('//server/share/project'))

    def test_workspace_identity_replacement_rejected(self):
        d=self.path/'root';d.mkdir();ws=Workspace(d)
        d.rename(self.path/'old-root');d.mkdir();(d/'test.json').write_text('{}')
        with self.assertRaisesRegex(BridgeError,'replaced'): ws.read('test.json')

    def test_reject_workspace_home(self):
        with self.assertRaisesRegex(BridgeError, "dedicated"):
            Workspace(Path.home())

    def test_schema_reference_rejects_bad_pointer_or_encoding(self):
        for obj in ({"$trazo_file":"example.json","encoding":"shell"},
                    {"$trazo_file":"example.json","pointer":"bogus"},
                    {"$trazo_file":"example.json","pointer":"/missing"},
                    {"$trazo_file":"example.json","extra":"data"},
                    {"$trazo_file":"example.json","encoding":"base64","pointer":"/pieces"}):
            with self.subTest(obj=obj), self.assertRaises(BridgeError):
                self.ws.expand(obj)


class NativeTests(unittest.TestCase):
    def setUp(self):
        self.n = Native(SimpleNamespace())
        self.n.context = "ctx-live"
        self.n.manifest = {"references":[{"id":"a"}],"operations":{}}
        self.n.digest = "test"

    def test_only_exact_video_routes_have_long_deadlines(self):
        story="/api/headless/stories/timeline/video"
        scene="/api/headless/scenes/timeline/video"
        self.assertEqual(request_timeout("POST",story),1980)
        self.assertEqual(request_timeout("POST",scene),1500)
        for method,path in (("GET",story),("POST",story+"?x=1"),("POST",story+"/more"),("POST","/api/headless/stories/timeline/preflight"),("POST","/api/headless/scenes/asset-preview")):
            self.assertEqual(request_timeout(method,path),180)
        self.assertGreater(HOST_TOOL_TIMEOUT,request_timeout("POST",story))
    def test_absolute_watchdog_stops_own_engine_when_header_read_stalls(self):
        stopped=threading.Event()
        self.n.package.supervisor=SimpleNamespace(config={"headless":"fake"},origin="http://127.0.0.1:1234",job=SimpleNamespace(kill=stopped.set))
        def stalled(request,timeout):
            self.assertEqual(timeout,.03)
            self.assertTrue(stopped.wait(1))
            raise OSError("fake disconnected")
        with patch("native.request_timeout",return_value=.03),patch.object(self.n.opener,"open",side_effect=stalled):
            with self.assertRaises(BridgeError) as err:
                self.n.request("POST","/api/headless/stories/timeline/video",{})
        self.assertEqual(err.exception.code,"NATIVE_TIMEOUT")
        self.assertTrue(stopped.is_set() and self.n.cancelled.is_set())
    def test_successful_response_disarms_watchdog(self):
        stopped=threading.Event()
        self.n.package.supervisor=SimpleNamespace(config={"headless":"fake"},origin="http://127.0.0.1:1234",job=SimpleNamespace(kill=stopped.set))
        class Reply(io.BytesIO):
            headers={"content-length":"2"}
        with patch("native.request_timeout",return_value=.1),patch.object(self.n.opener,"open",return_value=Reply(b"{}")) as mock:
            self.assertEqual(self.n.request("POST","/api/headless/stories/timeline/video",{})[0],b"{}")
            self.assertEqual(mock.call_args.kwargs["timeout"],.1)
        self.assertFalse(stopped.wait(.15))
        self.assertFalse(self.n.cancelled.is_set())

    def test_no_ack_no_production(self):
        with self.assertRaisesRegex(BridgeError, "acknowledgement"):
            self.n.prepare_call("ctx-live","scene_create",{},{})

    def test_stale_context_rejected(self):
        with self.assertRaises(BridgeError):
            self.n.context_check("ctx-old", acknowledged=False)

    def test_ack_requires_all_and_exact_digest(self):
        with self.assertRaisesRegex(BridgeError, "all installed"):
            self.n.ack("ctx-live", "test")
        self.n.references_read.update(("a","operator-manual"))
        with self.assertRaises(BridgeError):
            self.n.ack("ctx-live", "wrong")

    def test_descriptor_and_restrict_path(self):
        self.n.receipt = "private"; self.n.expires = time.monotonic()+60
        self.n.sessions.add("owned")
        self.n.descriptors["session_state"] = {"parameters":[],"contract_access":"public"}
        self.assertEqual(self.n.prepare_call("ctx-live","session_state",{"session_id":"owned"},{} )[:2],
                         ("GET","/api/headless/sessions/owned/state"))
        for value in ("../project","%2fother","owned/state","owned?hello","owned#x","foreign"):
            with self.subTest(value=value), self.assertRaises(BridgeError):
                self.n.prepare_call("ctx-live","session_state",{"session_id":value},{})
        with self.assertRaises(BridgeError):
            self.n.prepare_call("ctx-live","session_state",{"session_id":"owned"},{"redirect":"http://evil"})
        with self.assertRaises(BridgeError):
            self.n.prepare_call("ctx-live","discover_contract",{}, {})

    def test_expired_ack(self):
        self.n.receipt = "private";self.n.expires = time.monotonic()-1
        with self.assertRaises(BridgeError):
            self.n.context_check("ctx-live", acknowledged=True)

    def test_no_redirect(self):
        with self.assertRaisesRegex(BridgeError, "redirect"):
            NoRedirect().redirect_request(None,None,302,None,None,"http://127.0.0.1:1234")

    def test_media_disabled_blocks_before_request(self):
        self.n.package.media_state = "disabled"
        self.n.receipt = "private"; self.n.expires = time.monotonic()+60
        self.n.descriptors["story_timeline_video"] = {"parameters":[],"request_body":{},"contract_access":"required"}
        with patch.object(self.n, "request") as mocked:
            with self.assertRaisesRegex(BridgeError, "Media Tools"):
                self.n.call("ctx-live","story_timeline_video",{}, {}, {"story":{}})
            mocked.assert_not_called()

    def test_allowlist_excludes_secrets_and_arbitrary_discovery(self):
        self.assertTrue(len(ROUTES) > 90)
        self.assertTrue(all(path.startswith("/api/headless/") and not path.startswith("/api/headless/discovery")
                            for method,path in ROUTES.values()))
        self.assertNotIn("acknowledge_contract", ROUTES)

    def test_safe_header_filter(self):
        h = safe_headers({"authorization":"Bearer PRIVATE","x-trazo-contract":"RECEIPT","x-story-sha256":"f"*64,
                          "x-story-frames":"330","content-disposition":"foo","x-story-misc":"sneaky-token"})
        self.assertEqual(h,{"x-story-sha256":"f"*64,"x-story-frames":"330"})



class ProgressiveDiscoveryTests(unittest.TestCase):
    def manifest_fixture(self):
        from native import canonical
        source=Path(__file__).resolve().parents[1]
        guide=(source/'studio/headless/ENGINE-CONTRACT.md').read_text(encoding='utf-8')
        manual='operator manual '+('\n"\\\u00e9\U0001f333' * 3000)
        ref='reference body'
        api={'paths':{}, 'components':{'schemas':{}}}
        ops={}
        for op,(method,route) in ROUTES.items():
            api['paths'].setdefault(route,{})[method.lower()]={'operationId':op}
            ops[op]='required'
        manifest={'mode':'required','guide':guide,'manual_sha256':sha(manual.encode()),
                  'openapi_sha256':sha(canonical(api)), 'operations':ops,
                  'references':[{'id':'ink-policy','availability':'installed','sha256':sha(ref.encode()),
                                 'link':'/api/headless/discovery/contract/references/ink-policy'}]}
        return manifest,api,manual,ref,sha(canonical(manifest))

    def test_exact_unicode_pages_and_wire_limit(self):
        body='\u00e9\U0001f333\n"\\' * 9000
        offset=0; parts=[]
        while offset is not None:
            page=page_text(body,offset,{'reference':'guide'})
            self.assertLessEqual(wire_size(page),TARGET_PAGE)
            self.assertEqual(page['sha256'],sha(body.encode()))
            parts.append(page['text']); offset=page['next_offset']
        self.assertEqual(''.join(parts),body)

    def test_essential_bootstrap_verifies_but_does_not_claim_read(self):
        manifest,api,manual,ref,digest=self.manifest_fixture()
        n=Native(SimpleNamespace(supervisor=None,media_state='disabled'))
        b=Bridge(SimpleNamespace(supervisor=None,media_state='disabled'),SimpleNamespace(root='unused'))
        b.native=n
        bootstrap={'manifest':manifest,'contract_digest':digest,'challenge':'private'}
        def answer(method,path,*args,**kwargs):
            if path.endswith('/manual'): return manual.encode(),{}
            if path.endswith('/references/ink-policy'): return ref.encode(),{}
            if path.endswith('/contract/ack'):
                return json.dumps({'contract_digest':digest,'receipt':'private','expires_in_seconds':1800}).encode(),{}
            raise AssertionError(path)
        with patch.object(n,'get_json',side_effect=lambda path:api if path=='/openapi.json' else bootstrap), patch.object(n,'request',side_effect=answer):
            begin=b.call('trazo_begin_contract',{})
            self.assertEqual(begin['profile'],'essential-v1')
            self.assertEqual(begin['references_integrity_verified'],2)
            self.assertEqual(n.references_read,set())
            self.assertLessEqual(wire_size(begin),DISCOVERY_BUDGET)
            self.assertNotIn('private',json.dumps(begin))
            ctx=begin['context']
            with self.assertRaisesRegex(BridgeError,'essential guide'):
                b.call('trazo_ack_contract',{'context':ctx,'contract_digest':digest})
            with self.assertRaises(BridgeError):
                b.call('trazo_ack_contract',{'context':ctx,'contract_digest':digest,'essential_digest':'wrong'})
            ack=b.call('trazo_ack_contract',{'context':ctx,'contract_digest':digest,'essential_digest':begin['essential_digest']})
            self.assertTrue(ack['acknowledged'])
            self.assertEqual(ack['agent_reference_texts_delivered'],[])
            offset=0; chunks=[]
            while offset is not None:
                page=b.call('trazo_read_reference',{'context':ctx,'reference':'operator-manual','offset':offset})
                self.assertLessEqual(wire_size(page),TARGET_PAGE)
                chunks.append(page['text']); offset=page['next_offset']
                if offset is not None: self.assertNotIn('operator-manual',n.references_read)
            self.assertEqual(''.join(chunks),manual)
            self.assertIn('operator-manual',n.references_read)

    def test_corrupted_reference_fails_before_context_or_receipt(self):
        manifest,api,manual,ref,digest=self.manifest_fixture()
        n=Native(SimpleNamespace(supervisor=None,media_state='disabled'))
        with patch.object(n,'get_json',side_effect=lambda path:api if path=='/openapi.json' else {'manifest':manifest,'contract_digest':digest}), patch.object(n,'request',return_value=(b'corrupted',{})):
            with self.assertRaisesRegex(BridgeError,'Reference hash'):
                n.begin('essential')
            self.assertIsNone(n.context)
            self.assertIsNone(n.receipt)

    def test_variant_gate_before_native_mutation(self):
        from unittest.mock import Mock
        n=Native(SimpleNamespace(supervisor=None,media_state='disabled'))
        n.context='ctx-live'; n.profile='essential'; n.receipt='private'
        n.expires=time.monotonic()+60
        n.descriptors['scene_apply']=self.descriptor()
        workspace=SimpleNamespace(expand=lambda body,**kwargs:body)
        b=Bridge(SimpleNamespace(supervisor=None,media_state='disabled'),workspace)
        b.native=n
        b.described_operations.add('scene_apply')
        with patch.object(n,'call') as command:
            with self.assertRaisesRegex(BridgeError,'exact operation variant'):
                b.native_call({'context':'ctx-live','operation':'scene_apply',
                               'body':{'operation':{'op':'add'}}})
            command.assert_not_called()
        view=b.call('trazo_describe_operation',{'context':'ctx-live','operation':'scene_apply','variant':'add'})
        self.assertIn(('scene_apply','add'),b.described_variants)
        self.assertIn('Add',view['schemas'])

    def test_essential_oversize_selection_saved_without_claiming_delivery(self):
        class FakeWorkspace:
            def __init__(self): self.root=Path.cwd(); self.written=[]
            def write(self,name,data):
                self.written.append((name,data)); return {'file':name,'sha256':sha(data)}
        ws=FakeWorkspace()
        b=Bridge(SimpleNamespace(supervisor=None,media_state='disabled'),ws)
        n=b.native; n.context='ctx-live'; n.profile='essential'; n.receipt='private'
        n.expires=time.monotonic()+60
        n.sessions.add('owned')
        n.descriptors['session_state']={'parameters':[],'contract_access':'public','request_body':None}
        b.described_operations.add('session_state')
        value={'too_wide':'X'*9000,'small':'ok'}
        raw=json.dumps(value).encode()
        with patch.object(n,'call',return_value=(raw,{'content-type':'application/json'})):
            answer=b.native_call({'context':'ctx-live','operation':'session_state',
                                  'path_parameters':{'session_id':'owned'},'select':{'all':'/too_wide'}})
            self.assertNotIn('selected',answer)
            self.assertIn('selection_omitted',answer)
            self.assertEqual(ws.written[-1][1],raw)
            self.assertEqual(answer['native_response_sha256'],sha(raw))
            self.assertLessEqual(wire_size(answer),DISCOVERY_BUDGET)
            answer=b.native_call({'context':'ctx-live','operation':'session_state',
                                  'path_parameters':{'session_id':'owned'},'select':{'small':'/small'}})
            self.assertEqual(answer['selected'],{'small':'ok'})
            # Full mode explicitly preserves the legacy inline behavior.
            n.profile='full'
            answer=b.native_call({'context':'ctx-live','operation':'session_state',
                                  'path_parameters':{'session_id':'owned'},'select':{'all':'/too_wide'}})
            self.assertEqual(answer['selected']['all'],value['too_wide'])

    def descriptor(self):
        ref=lambda name:{'$ref':'#/components/schemas/'+name}
        return {'id':'scene_apply','category':'animate','summary':'Edit scene',
                'contract_access':'required','parameters':[],'request_body':{'content':{'application/json':{'schema':ref('Edit')}}},
                'schemas':{'Edit':{'properties':{'scene':ref('Scene'),'expected':{'type':'string'},'operation':{'discriminator':{'propertyName':'op','mapping':{'add':'#/components/schemas/Add','other':'#/components/schemas/Other'}},'oneOf':[ref('Add'),ref('Other')]}},'required':['scene','expected','operation']},
                           'Add':{'properties':{'op':{'const':'add'},'id':{'type':'string'}},'required':['op','id']},
                           'Other':{'description':'unused '*1500},'Scene':{'description':'large '*1500}}}
    def test_full_partial_descriptor_is_not_complete_discovery(self):
        n=Native(SimpleNamespace(supervisor=None,media_state='disabled'))
        n.context='ctx-live'; n.profile='full'; n.receipt='private'; n.expires=time.monotonic()+60
        n.descriptors['scene_apply']={**self.descriptor(),'parameters':[]}
        b=Bridge(SimpleNamespace(supervisor=None,media_state='disabled'),SimpleNamespace(expand=lambda body,**kwargs:body))
        b.native=n; ctx={'context':'ctx-live','operation':'scene_apply'}
        b.call('trazo_describe_operation',{**ctx,'section':'metadata'})
        req={**ctx,'body':{'operation':{'op':'add'}}}
        with patch.object(n,'call') as command:
            with self.assertRaisesRegex(BridgeError,'live request view'): b.native_call(req)
            b.call('trazo_describe_operation',{**ctx,'section':'request'})
            with self.assertRaisesRegex(BridgeError,'exact operation variant'): b.native_call(req)
            command.assert_not_called()
        b.call('trazo_describe_operation',ctx)
        self.assertIn('scene_apply',b.described_operations)
        self.assertIn(('scene_apply','add'),b.described_variants)
        with patch.object(n,'call',return_value=(b'{}',{'content-type':'application/json'})) as command:
            self.assertTrue(b.native_call(req)['native_http_succeeded']);command.assert_called_once()

    def test_request_variant_exact_and_bounded(self):
        d=self.descriptor(); base=request_view(d)
        self.assertEqual(operation_variants(d),{'add':'Add','other':'Other'})
        self.assertEqual(base['required_fields'],['scene','expected','operation'])
        self.assertEqual(base['request_fields']['expected'],{'type':'string'})
        self.assertLessEqual(wire_size(base),DISCOVERY_BUDGET)
        selected=request_view(d,'add')
        self.assertEqual(selected['schemas']['Add'],d['schemas']['Add'])
        self.assertNotIn('Other',selected['schemas'])
        self.assertLessEqual(wire_size(selected),DISCOVERY_BUDGET)
        with self.assertRaises(BridgeError): request_view(d,'invented')
        paged=exact_view(d,{'operation':'scene_apply','section':'full'})
        self.assertLessEqual(wire_size(paged),TARGET_PAGE)
        parts=[paged['text']]; offset=paged['next_offset']
        while offset is not None:
            paged=exact_view(d,{'operation':'scene_apply','section':'full'},offset)
            self.assertLessEqual(wire_size(paged),TARGET_PAGE)
            parts.append(paged['text']); offset=paged['next_offset']
        self.assertEqual(json.loads(''.join(parts)),d)

class FakeBridge:
    def __init__(self): self.cancelled=False;self.closed=False;self.called=False
    def call(self, name, args):
        self.called=True
        return {"ok": True}
    def cancel(self): self.cancelled=True
    def close(self): self.closed=True


class RPCTests(unittest.TestCase):
    def setUp(self):
        self.b = FakeBridge()
        self.out = io.BytesIO()
        self.rpc = RPC(self.b, inp=io.BytesIO(), out=self.out)

    def request(self, method, params=None, id=1):
        m={"jsonrpc":"2.0","method":method,"params":params or {}}
        if id is not None:m["id"]=id
        self.rpc.handle(m)
        if self.rpc.worker: self.rpc.worker.join(timeout=2)
        return self.last()

    def last(self):
        lines=self.out.getvalue().splitlines()
        return json.loads(lines[-1]) if lines else None

    def modern(self, **kwargs):
        return {"_meta":{"io.modelcontextprotocol/protocolVersion":MODERN,
                         "io.modelcontextprotocol/clientCapabilities":{}}, **kwargs}

    def test_modern_discovery_and_tool_list(self):
        result=self.request("server/discover",self.modern())["result"]
        self.assertIn(MODERN,result["supportedVersions"])
        self.assertEqual(result["cacheScope"],"private")
        tools=self.request("tools/list",self.modern())["result"]
        self.assertEqual(tools["resultType"],"complete")
        self.assertEqual(len(tools["tools"]),len(DEFINITIONS))

    def test_modern_missing_metadata(self):
        self.assertEqual(self.request("tools/list")["error"]["code"],-32602)
        self.assertEqual(self.request("tools/list",{"_meta":{"io.modelcontextprotocol/protocolVersion":MODERN}})["error"]["code"],-32602)

    def test_modern_unknown_version(self):
        meta=self.modern();meta["_meta"]["io.modelcontextprotocol/protocolVersion"]="1900-01-01"
        self.assertEqual(self.request("tools/list",meta)["error"]["code"],-32022)

    def test_legacy_requires_init_completed(self):
        r=self.request("initialize",{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"x","version":"1"}})
        self.assertEqual(r["result"]["protocolVersion"],"2025-11-25")
        self.assertEqual(self.request("tools/list")["error"]["code"],-32602)
        self.request("notifications/initialized",id=None)
        self.assertEqual(len(self.request("tools/list")["result"]["tools"]),len(DEFINITIONS))
        c=self.request("tools/call",{"name":"trazo_status","arguments":{}})["result"]
        self.assertFalse(c["isError"])

    def test_json_duplicate_nonfinite(self):
        for raw in (b'{"x":1,"x":2}',b'{"x":NaN}',b'{"x":Infinity}',b'\xff'):
            with self.subTest(raw=raw),self.assertRaises(BridgeError): parse_json(raw)

    def test_overlong_line_fail_closed_and_close(self):
        self.rpc.inp=io.BytesIO(b"x"*(MAX_LINE+1)+b"\n")
        self.rpc.serve()
        self.assertEqual(self.last()["error"]["code"],-32700)
        self.assertTrue(self.b.closed)

    def test_malformed_json_recovery_then_ping(self):
        self.rpc.inp=io.BytesIO(b"malformed\n"+b'{"jsonrpc":"2.0","id":9,"method":"ping"}\n')
        self.rpc.serve()
        results=[json.loads(line) for line in self.out.getvalue().splitlines()]
        self.assertEqual(results[0]["error"]["code"],-32700)
        self.assertEqual(results[1]["result"],{})
        self.assertTrue(self.b.closed)

    def test_cancellation_only_active_request(self):
        began=threading.Event(); release=threading.Event()
        def slow(*args):
            began.set();release.wait(2)
            return {"ok":True}
        self.b.call=slow
        self.rpc.handle({"jsonrpc":"2.0","id":7,"method":"tools/call","params":self.modern(name="trazo_status")})
        self.assertTrue(began.wait(2))
        self.rpc.handle({"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":8}})
        self.assertFalse(self.b.cancelled)
        self.rpc.handle({"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":7}})
        self.assertTrue(self.b.cancelled)
        release.set();self.rpc.worker.join(2)
        self.assertEqual(self.out.getvalue(),b"")


if __name__=="__main__":
    unittest.main(verbosity=2)
