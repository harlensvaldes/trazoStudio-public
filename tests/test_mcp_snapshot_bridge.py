"""Integration of context-scoped retained documents with native bridge gates."""
import json, sys, tempfile, time, unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"studio"/"mcp"))
from server import Bridge, wire_size, DISCOVERY_BUDGET
from workspace import Workspace, BridgeError, json_bytes, sha

def scene(title="A"):
    return {"format":"trazo-scene","version":1,"title":title,"canvas":{"width":320,"height":180},"assets":[],"elements":[]}

def story():
    return {"format":"trazo-story","version":1,"title":"A","canvas":{"width":320,"height":180},"scenes":[]}

def response(kind,value):
    fp=sha(json_bytes(value))
    return json_bytes({kind:value,"inspection":{"fingerprint":fp}}),{"content-type":"application/json"}

class SnapshotBridgeTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix="trazo-rc17-snap-test-",dir=Path.home())
        self.root=Path(self.temp.name);self.b=Bridge(SimpleNamespace(supervisor=None,media_state="disabled"),Workspace(self.root));self.n=self.b.native
        self.n.context="ctx-live";self.n.profile="essential";self.n.receipt="private";self.n.expires=time.monotonic()+120
        self.b.snapshots.begin("ctx-live")
        for op in ("scene_create","scene_apply","story_create","story_apply","scene_inspect"):
            self.n.descriptors[op]={"parameters":[],"contract_access":"required","request_body":None};self.b.described_operations.add(op)
    def tearDown(self): self.temp.cleanup()
    def call(self,op,body,**kwargs): return self.b.call("trazo_call",{"context":"ctx-live","operation":op,"body":body,**kwargs})
    def ctrl(self,h,action,**kw): return self.b.call("trazo_snapshot",{"context":"ctx-live","handle":h,"action":action,**kw})
    def test_create_replace_exact_native_and_save_without_intermediates(self):
        with patch.object(self.n,"call",return_value=response("scene",scene())) as fake:
            one=self.call("scene_create",{"title":"A"},retain={})["bridge_snapshot"]
        self.assertEqual(list(self.root.iterdir()),[])
        with patch.object(self.n,"call",return_value=response("scene",scene("B"))) as fake:
            result=self.call("scene_apply",{"scene":one["reference"],"expected":one["fingerprint"],"operation":{"op":"rename","title":"B"}},retain={"replace":one["handle"]})
            self.assertEqual(fake.call_args.args[4]["scene"],scene())
        two=result["bridge_snapshot"]; self.assertEqual(self.b.snapshots.count,1);self.assertLessEqual(wire_size(result),DISCOVERY_BUDGET)
        self.assertEqual(list(self.root.iterdir()),[])
        with self.assertRaises(BridgeError): self.b.snapshots.resolve("ctx-live",one["handle"])
        saved=self.ctrl(two["handle"],"save",file="B.scene")["saved"]
        self.assertEqual(saved["sha256"],two["sha256"]);self.assertEqual(json.loads((self.root/"B.scene").read_bytes()),scene("B"))
        with self.assertRaises(BridgeError): self.ctrl(two["handle"],"save",file="B.scene")
        with self.assertRaises(BridgeError): self.ctrl(two["handle"],"save",file="wrong.story")
        self.ctrl(two["handle"],"release");self.assertEqual(self.b.snapshots.count,0)
    def test_native_error_and_invalid_slot_do_not_replace(self):
        one=self.b.snapshots.retain("ctx-live","scene",scene())
        with patch.object(self.n,"call",side_effect=BridgeError("NATIVE_REJECTED","no")):
            with self.assertRaises(BridgeError): self.call("scene_apply",{"scene":one["reference"],"expected":"bad","operation":{"op":"rename","title":"B"}},retain={"replace":one["handle"]})
        self.assertEqual(self.b.snapshots.resolve("ctx-live",one["handle"]),scene())
        with patch.object(self.n,"call") as fake:
            with self.assertRaises(BridgeError): self.call("scene_apply",{"scene":scene(),"operation":{"op":"rename","title":one["reference"]}})
            with self.assertRaises(BridgeError): self.call("scene_apply",{"scene":scene(),"operation":{"op":"rename"}},retain={"replace":one["handle"]})
            fake.assert_not_called()
    def test_nested_scene_and_combined_reference_budget(self):
        a=self.b.snapshots.retain("ctx-live","scene",scene()); b=self.b.snapshots.retain("ctx-live","story",story())
        with patch.object(self.n,"call",return_value=response("story",story())) as fake:
            self.call("story_apply",{"story":b["reference"],"expected":"x","operation":{"op":"addScene","id":"a","scene":a["reference"]}},retain={"replace":b["handle"]})
            self.assertEqual(fake.call_args.args[4]["operation"]["scene"],scene())
        with patch("workspace.MAX_REFERENCE_BYTES",10),patch.object(self.n,"call") as fake:
            with self.assertRaises(BridgeError): self.call("scene_inspect",{"scene":a["reference"]})
            fake.assert_not_called()
    def test_large_selection_does_not_spill_retained_document(self):
        doc=scene();doc["title"]="X"*9000
        with patch.object(self.n,"call",return_value=response("scene",doc)):
            result=self.call("scene_create",{"title":"A"},retain={},select={"all":"/scene"})
        self.assertIn("selection_omitted",result);self.assertIn("bridge_snapshot",result);self.assertEqual(list(self.root.iterdir()),[])
    def test_retention_capacity_failure_explains_stateless_recovery(self):
        from snapshots import SnapshotStore
        self.b.snapshots=SnapshotStore(max_bytes=1024);self.b.snapshots.begin('ctx-live')
        a=self.b.snapshots.retain('ctx-live','scene',scene())
        with patch.object(self.n,'call',return_value=response('scene',scene('X'*9000))):
            result=self.call('scene_apply',{'scene':a['reference'],'expected':'x','operation':{'op':'rename'}},retain={'replace':a['handle']})
        self.assertEqual(result['after_success_error']['code'],'SNAPSHOT_LIMIT');self.assertIn('not retained or saved',result['recovery']);self.assertEqual(self.b.snapshots.resolve('ctx-live',a['handle']),scene());self.assertEqual(list(self.root.iterdir()),[])
    def test_snapshot_stale_on_cancel_and_no_unacknowledged_native(self):
        a=self.b.snapshots.retain("ctx-live","scene",scene());self.b.cancel()
        with self.assertRaises(BridgeError): self.ctrl(a["handle"],"save",file="A.scene")
        self.assertEqual(list(self.root.iterdir()),[])

if __name__=="__main__": unittest.main()
