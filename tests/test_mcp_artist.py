"""RC18 adversarial bridge tests: no image generation or host/provider calls."""
from pathlib import Path
from types import SimpleNamespace
import hashlib
import json
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

SRC=Path(__file__).resolve().parents[1]/"studio"/"mcp"
sys.path.insert(0,str(SRC))
import artist
from workspace import BridgeError, json_bytes
from server import Bridge, DEFINITIONS, TOOLS, wire_size


class RuntimeFixture(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix="rc18-artist-",dir=Path(__file__).resolve().parents[1])
        self.base=Path(self.temp.name)
        self.root=self.base/"payload"/"app"
        self.root.mkdir(parents=True)
        self.files={p:b"Exact installed guidance." for p in artist.REQUIRED_FILES}
        self.files[artist.VERIFIER]=("from hashlib import sha256\n"
            "def verify_runtime(root, expected_manifest_sha256=None):\n"
            " return {'ok':True,'manifest_sha256':sha256((root/'agents/dibujante-bocetos/runtime.lock.json').read_bytes()).hexdigest()}\n").encode()
        self.files[artist.STYLE_RESOLVER]=b"def resolve(**kwargs): return kwargs\n"
        self.files[artist.CANDIDATE]=("from resolve_style_catalogs import resolve\n"
            "def resolve_request(**kwargs):\n return {'format_request':kwargs.get('format_request','16:9'),'styles':resolve(**kwargs),'required_obligations':['ink','format']}\n"
            "def check_record(record):\n"
            " ids={x['id'] for x in record['obligations']}\n"
            " ok=({'ink','format'}<=ids and record['payload']['prompt']=='safe structural ink' and record['resolution']['format_request']=='16:9')\n"
            " return {'ok':ok,'errors':[] if ok else ['Missing required obligations or altered prompt.']}\n").encode()
        self.files[artist.FORMAT_RESOLVER]=b"def resolve(text): return {'resolution':{'status':'resolved_custom'},'composition':{'aspect_ratio':text},'compliance':{'obligations':{'status':'meets'}}}\n"
        self.files[artist.ILLUSTRATION_CATALOG]=json_bytes({'styles':[{'id':'doodle','name':'Doodle'}]})
        self.files[artist.COLOR_CATALOG]=json_bytes({'styles':[{'id':'color-plano','name':'Color plano','mode':'ilustracion-color'}]})
        for rel,raw in self.files.items():
            f=self.root/rel;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(raw)
        self.lock={'schema_version':1,'candidate':'fixture','versions':{},
                    'files_sha256':{k:hashlib.sha256(v).hexdigest() for k,v in self.files.items()},
                    'edition_overrides':{'private':{}}}
        self.reseal()
        self.pack=SimpleNamespace(root=self.base)
        self.art=artist.Artist(self.pack); self.art.begin('ctx')
        self.native=SimpleNamespace(context_check=self.context_check,cancelled=threading.Event(),
                                    manifest={'guide':self.guide},ack=True)
        self.writes=[]
        self.workspace=SimpleNamespace(write=lambda n,d:self.writes.append((n,d)) or {'file':n})

    def tearDown(self):
        self.temp.cleanup()

    def reseal(self):
        raw=json_bytes(self.lock)
        f=self.root/artist.LOCK_PATH;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(raw)
        self.digest=hashlib.sha256(raw).hexdigest()
        self.guide='MCP-ARTIST-RUNTIME-SHA256: '+self.digest

    def context_check(self,context,acknowledged=False):
        if context!='ctx' or not acknowledged or not self.native.ack:
            raise BridgeError("CONTRACT_ACK_REQUIRED","Required acknowledged context.")

    def call(self,action,**kw):
        with patch.object(artist,'EXPECTED_RUNTIME_SHA256',self.digest):
            return self.art.call(self.native,self.workspace,{'context':'ctx','action':action,**kw})

    def read_required_guides(self, resolution):
        for name in resolution['required_guidance']:
            offset=0
            while offset is not None:
                out=self.call('reference',reference=name,offset=offset);offset=out['next_offset']

    def valid_record(self):
        return {'user_requirements':'A simple drawing, fixture only.',
                'artistic_decisions':{'subject':'simple subject','pose':'still'},
                'clauses':[{'id':'one','text':'safe structural ink','source_ids':['ink','format']}],
                'obligations':[{'id':i,'text':'test obligation','source_locator':'verified guidance',
                                'condition':True,'clause_ids':['one'],'disposition':'represented'} for i in ('ink','format')],
                'semantic_review':{'status':'reviewed','notes':'Fixture comparison, not a real artistic verdict.'},
                'conflicts':[],'unverified_capabilities':['actual image tool and native mask']}

    def test_manifest_catalog_and_prompt_only(self):
        result=self.call('discover')
        self.assertTrue(result['artist_runtime_verified'])
        self.assertFalse(result['image_generation'])
        self.assertFalse(result['provider_access'])
        self.assertLessEqual(wire_size(result),artist.MAX_WIRE)
        self.assertEqual(result['catalog']['illustration'][0]['id'],'doodle')
        guide=self.call('reference',reference='artist-core')
        self.assertEqual(guide['text'],'Exact installed guidance.')
        result=self.call('resolve',parameters={'illustration':'doodle','format_request':'16:9'})
        handle=result['handle']
        with self.assertRaisesRegex(BridgeError,'applicable artist reference'):
            self.call('check',handle=handle,record=self.valid_record())
        self.read_required_guides(result)
        self.assertEqual(self.call('check',handle=handle,record=self.valid_record())['payload']['prompt'],'safe structural ink')
        proof=self.call('check',handle=handle,record=self.valid_record(),save_record='review.json')
        self.assertTrue(proof['ok']);self.assertFalse(proof['native_mask_verified'])
        self.assertFalse(proof['image_generated']);self.assertFalse(proof['generation_authorized'])
        self.assertEqual(len(self.writes),1)
        record=json.loads(self.writes[0][1])
        self.assertEqual(record['payload'],proof['payload'])
        self.assertEqual(self.call('detail',handle=handle,section='prompt')['text'],'safe structural ink')
        self.assertTrue(self.call('release',handle=handle)['released'])
        with self.assertRaises(BridgeError):self.call('detail',handle=handle,section='prompt')

    def test_format_blockers_cannot_be_overridden_by_record(self):
        handle=self.call('resolve',parameters={'format_request':'16:9'})['handle']
        item=self.art.handles[handle]
        baseline=item['format_resolution']
        for fmt in (
            {'resolution':{'status':'resolved','conflicts':[{'kind':'explicit_ratio_vs_destination'}]},'compliance':{'obligations':{'status':'meets'}}},
            {'resolution':{'status':'resolved_custom','conflicts':[]},'compliance':{'obligations':{'status':'blocked'}}},
            {'resolution':{'status':'resolved','conflicts':[]},'compliance':{'obligations':{'status':'meets','checks':[{'status':'conflict'}]}}},
            {'resolution':{'status':'resolved','conflicts':[]},'compliance':{'obligations':{'status':'meets'},'environment':{'status':'blocked'}}},
        ):
            item['format_resolution']=fmt
            with self.assertRaisesRegex(BridgeError,'no payload was approved'):
                self.call('check',handle=handle,record=self.valid_record(),save_record='must-not-exist.json')
            with self.assertRaisesRegex(BridgeError,'Check a record first'):
                self.call('detail',handle=handle,section='prompt')
        self.assertEqual(self.writes,[])
        item['format_resolution']=baseline
        baseline['compliance']['environment']={'status':'unverified'}
        self.read_required_guides({'required_guidance':item['required_guidance']})
        self.assertTrue(self.call('check',handle=handle,record=self.valid_record())['ok'])
    def test_failed_revision_invalidates_previous_checked_record(self):
        handle=self.call('resolve',parameters={'format_request':'16:9'})['handle']
        self.read_required_guides({'required_guidance':self.art.handles[handle]['required_guidance']})
        def establish():
            self.assertTrue(self.call('check',handle=handle,record=self.valid_record())['ok'])
            self.call('detail',handle=handle,section='record')
            self.assertIsNotNone(self.art.handles[handle]['checked'])
        def assert_invalidated():
            self.assertIsNone(self.art.handles[handle]['checked'])
            self.assertNotIn(('detail',handle,'record'),self.art.pages)
            with self.assertRaisesRegex(BridgeError,'Check a record first'):
                self.call('detail',handle=handle,section='prompt')
        establish()
        bad=self.valid_record();bad['clauses'][0]['text']='unsafe'
        self.assertFalse(self.call('check',handle=handle,record=bad)['ok'])
        assert_invalidated()
        establish()
        with self.assertRaises(BridgeError):self.call('check',handle=handle)
        assert_invalidated()
        establish()
        with self.assertRaises(BridgeError):self.call('check',handle=handle,record=self.valid_record(),save_record='bad.txt')
        assert_invalidated()
        establish()
        with patch.object(self.workspace,'write',side_effect=BridgeError('FILE_EXISTS','Collision')):
            with self.assertRaises(BridgeError):self.call('check',handle=handle,record=self.valid_record(),save_record='already.json')
        assert_invalidated()
    def test_context_ack_required_without_runtime_read(self):
        self.native.ack=False
        with patch.object(artist,'_runtime') as runtime:
            with self.assertRaisesRegex(BridgeError,'acknowledged'):
                self.call('discover')
            runtime.assert_not_called()
        self.native.ack=True
        self.art.begin('different')
        with self.assertRaises(BridgeError):self.call('discover')

    def test_runtime_tamper_and_wrong_guide_pin(self):
        p=self.root/artist.CANDIDATE;p.write_bytes(b"raise RuntimeError('must never execute')")
        with self.assertRaisesRegex(BridgeError,'hashes'):
            self.call('discover')
        p.write_bytes(self.files[artist.CANDIDATE])
        self.native.manifest={'guide':'MCP-ARTIST-RUNTIME-SHA256: '+'0'*64}
        with self.assertRaisesRegex(BridgeError,'reviewed bridge'):
            self.call('discover')
        self.native.manifest={'guide':self.guide}
        (self.root/artist.LOCK_PATH).write_bytes(b'{}')
        with self.assertRaisesRegex(BridgeError,'manifest digest'):
            self.call('discover')

    def test_runtime_bad_hidden_path_and_link(self):
        self.lock['files_sha256']['../unrelated.txt']='0'*64
        self.reseal();self.native.manifest={'guide':self.guide}
        with self.assertRaisesRegex(BridgeError,'invalid relative path'):
            self.call('discover')
        self.lock['files_sha256'].pop('../unrelated.txt')
        self.reseal();self.native.manifest={'guide':self.guide}
        f=self.root/artist.CANDIDATE
        hidden=self.base/'other.txt'
        import os
        os.link(f,hidden)
        try:
            with self.assertRaises(BridgeError):self.call('discover')
        finally: hidden.unlink()

    def test_action_and_record_caps_no_effect(self):
        for args in ({'parameters':{'humor_requested':'true'}},{'parameters':{'marks':['x']*17}},
                     {'parameters':{'shell':'anything'}},{'parameters':{'format_request':'x'*1001}}):
            with self.assertRaises(BridgeError):self.call('resolve',**args)
        for ref in ('../private.txt','C:/Users/User/private','agents/dibujante-bocetos/CORE.md'):
            with self.assertRaises(BridgeError):self.call('reference',reference=ref)
        with self.assertRaises(BridgeError):self.call('discover',path='secret')
        resolution=self.call('resolve',parameters={})
        handle=resolution['handle'];self.read_required_guides(resolution)
        bogus=self.valid_record();bogus['resolution']={'forged':True}
        with self.assertRaises(BridgeError):self.call('check',handle=handle,record=bogus)
        altered=self.valid_record();altered['clauses'][0]['text']='unsafe'
        self.assertFalse(self.call('check',handle=handle,record=altered)['ok'])
        with self.assertRaises(BridgeError):self.call('check',handle='other',record=self.valid_record())
        with self.assertRaises(BridgeError):self.call('check',handle=handle,record=self.valid_record(),save_record='run.cmd')
        self.assertEqual(self.writes,[])
        for _ in range(artist.MAX_HANDLES-1):self.call('resolve',parameters={})
        with self.assertRaisesRegex(BridgeError,'Release'):
            self.call('resolve',parameters={})

    def test_exact_unicode_pages_and_no_skip(self):
        text='\u00e9\U0001f333\n' * 6000
        p=self.root/artist.GUIDANCE['artist-core'];raw=text.encode()
        p.write_bytes(raw);self.lock['files_sha256'][artist.GUIDANCE['artist-core']]=hashlib.sha256(raw).hexdigest()
        self.reseal();self.native.manifest={'guide':self.guide}
        with self.assertRaises(BridgeError):self.call('reference',reference='artist-core',offset=123)
        offset=0;chunks=[]
        while offset is not None:
            out=self.call('reference',reference='artist-core',offset=offset)
            self.assertLessEqual(wire_size(out),artist.PAGE_WIRE)
            chunks.append(out['text']);offset=out['next_offset']
        self.assertEqual(''.join(chunks),text)

    def test_single_new_typed_tool(self):
        self.assertEqual(len(TOOLS),9)
        self.assertIn('trazo_artist',DEFINITIONS)
        record=DEFINITIONS['trazo_artist'][1]['properties']['record']
        self.assertIn('obligations',record['required'])
        self.assertEqual(record['additionalProperties'],False)


if __name__=="__main__":
    unittest.main()
