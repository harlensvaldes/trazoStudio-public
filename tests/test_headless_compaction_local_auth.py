"""Regression coverage for internal same-port fitter authorization forwarding.

The actual packaged secure-boundary integration is separately exercised by
reviewed package integration tests (not included here). Synthetic credential strings here are
test markers, not persisted application credentials.
"""
from __future__ import annotations
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(os.environ.get("TRAZO_TEST_APP_ROOT", str(Path(__file__).resolve().parents[1])))
sys.path.insert(0,str(ROOT))
from starlette.requests import Request
from studio.headless import api as _api  # Initialize existing router first.
from studio.headless.compaction_api import _bound_port, _fitter_authorization


class LocalFitterAuthorizationTest(unittest.TestCase):
    def request(self, headers=(), server=("127.0.0.1",12345)):
        return Request({"type":"http","method":"POST","path":"/api/headless/sessions/test/compaction/calculate",
                        "server":server,"headers":list(headers)})

    def test_exact_local_bearer_only(self):
        marker=b"Bearer synthetic_test-A1"
        request=self.request([(b"authorization",marker),(b"host",b"ignored.example:54321"),
                              (b"x-forwarded-port",b"54322")])
        self.assertEqual(_bound_port(request),12345)
        self.assertEqual(_fitter_authorization(request),marker.decode())

    def test_invalid_missing_multiple_nonloopback(self):
        possibilities=[self.request(), self.request([(b"authorization",b"Basic test")]),
                       self.request([(b"authorization",b"Bearer bad value")]),
                       self.request([(b"authorization",b"Bearer test"),(b"authorization",b"Bearer duplicate")]),
                       self.request([(b"authorization",b"Bearer test")],("0.0.0.0",12345)),
                       self.request([(b"authorization",b"Bearer test")],("127.0.0.1",0))]
        for request in possibilities:
            with self.subTest(headers=request.scope["headers"],server=request.scope["server"]):
                self.assertIsNone(_fitter_authorization(request))

    def test_worker_exact_fitter_paths_bound_socket_and_no_redirect(self):
        path=ROOT/"studio/headless/canvas_runtime.cjs"
        js=r"""
const assert=require('node:assert/strict');
const {install}=require(process.argv[1]);
const marker='Bearer synthetic_test-A1';
const observed=[];
globalThis.fetch=async (url,options)=>{
  observed.push({url,auth:options.headers.get('Authorization'),redirect:options.redirect});
  return {ok:true};
};
(async()=>{
  process.env.TRAZOSTUDIO_SELF_URL='http://127.0.0.1:23456';
  const fetcher=install({port:12345,authorization:marker});
  const options={headers:{'Content-Type':'application/json'},method:'POST'};
  await fetcher('/api/compaction/simulate',options);
  await fetcher('/api/compaction/verify-subset',options);
  assert.deepEqual(observed,[
    {url:'http://127.0.0.1:12345/api/compaction/simulate',auth:marker,redirect:'error'},
    {url:'http://127.0.0.1:12345/api/compaction/verify-subset',auth:marker,redirect:'error'}
  ]);
  assert.equal(options.headers.Authorization,undefined);
  await assert.rejects(()=>fetcher('/api/headless/discovery',options),{code:'INVALID_FITTER_ROUTE'});
  await assert.rejects(()=>fetcher('https://outside.invalid',options),{code:'INVALID_FITTER_ROUTE'});
  assert.throws(()=>install({port:0,authorization:marker}),{code:'INVALID_SELF_URL'});
  assert.throws(()=>install({port:12345,authorization:'invalid value'}),{code:'INVALID_SELF_URL'});
  const bare=install({port:12345});
  await bare('/api/compaction/simulate',options);
  assert.deepEqual(observed.at(-1),{url:'http://127.0.0.1:23456/api/compaction/simulate',auth:null,redirect:'error'});
  console.log('Fitter transport authorization regression PASS (no credentials displayed)');
})().catch(err=>{console.error(err.message);process.exitCode=1;});
"""
        node=os.environ.get("TRAZO_TEST_NODE","node")
        result=subprocess.run([node,"-e",js,str(path)],capture_output=True,encoding="utf-8",timeout=30)
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertIn("PASS",result.stdout)


if __name__=="__main__":
    unittest.main(verbosity=2)
