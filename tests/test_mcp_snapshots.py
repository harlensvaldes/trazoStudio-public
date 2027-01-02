"""Unit tests for local native snapshot retention (no native engine or files)."""
from __future__ import annotations

import sys
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

SRC = Path(__file__).resolve().parents[1] / "studio" / "mcp"
sys.path.insert(0, str(SRC))

from snapshots import SnapshotStore, MAX_SNAPSHOT_BYTES, MAX_SNAPSHOT_ITEMS
from workspace import BridgeError, json_bytes, sha


def scene(title="Scene"):
    return {"format": "trazo-scene", "version": 1, "title": title,
            "canvas": {"width": 1280, "height": 720, "background": "#ffffff"},
            "assets": [], "elements": []}


def story(title="Story"):
    return {"format": "trazo-story", "version": 1, "title": title,
            "canvas": {"width": 1280, "height": 720}, "scenes": []}


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        self.store = SnapshotStore(max_bytes=4096, max_items=2)
        self.store.begin("ctx-active")

    def denied(self, code, fn, *args, **kwargs):
        with self.assertRaises(BridgeError) as raised:
            fn(*args, **kwargs)
        self.assertEqual(raised.exception.code, code)

    def test_roundtrip_metadata_and_immutability(self):
        original = scene("Árbol")
        receipt = self.store.retain("ctx-active", "scene", original)
        handle = receipt["handle"]
        self.assertEqual(receipt["reference"], {"$trazo_snapshot": handle})
        self.assertEqual(receipt["sha256"], sha(json_bytes(original)))
        self.assertEqual(receipt["bytes"], len(json_bytes(original)))
        original["title"] = "changed"
        value, measured = self.store.resolve_with_size("ctx-active", handle, "scene")
        self.assertEqual(measured, receipt["bytes"])
        self.denied("SNAPSHOT_LIMIT", self.store.resolve_with_size, "ctx-active", handle,
                    max_bytes=receipt["bytes"] - 1)
        value["canvas"]["width"] = 1
        self.assertEqual(self.store.resolve("ctx-active", handle), scene("Árbol"))

    def test_type_and_reference_strictness(self):
        receipt = self.store.retain("ctx-active", "story", story())
        handle = receipt["handle"]
        self.denied("SNAPSHOT_TYPE_MISMATCH", self.store.resolve, "ctx-active", handle, "scene")
        self.denied("INVALID_SNAPSHOT", self.store.retain, "ctx-active", "scene", story())
        self.denied("INVALID_SNAPSHOT", self.store.retain, "ctx-active", "scene", {"format": "trazo-scene"})
        invalid = [{"$trazo_snapshot": handle, "pointer": "/scenes"},
                   {"$trazo_snapshot": handle, "$trazo_file": "forbidden.story"},
                   {"$trazo_snapshot": {}}, {"$trazo_snapshot": "x"}]
        for marker in invalid:
            self.denied("INVALID_SNAPSHOT_REFERENCE", self.store.marker, marker)
        self.assertEqual(self.store.marker(receipt["reference"]), handle)
        self.assertIsNone(self.store.marker({"handle": handle}))
        self.denied("SNAPSHOT_NOT_FOUND", self.store.resolve, "ctx-active", "snap-" + "0"*32)

    def test_context_isolation_and_clear_are_fail_closed(self):
        item = self.store.retain("ctx-active", "scene", scene())
        self.denied("SNAPSHOT_CONTEXT", self.store.resolve, "ctx-other", item["handle"])
        self.denied("SNAPSHOT_CONTEXT", self.store.retain, "ctx-other", "scene", scene())
        self.store.begin("ctx-new")
        self.denied("SNAPSHOT_CONTEXT", self.store.resolve, "ctx-active", item["handle"])
        self.denied("SNAPSHOT_NOT_FOUND", self.store.resolve, "ctx-new", item["handle"])
        self.store.clear()
        self.assertEqual(self.store.count, 0)
        self.assertEqual(self.store.retained_bytes, 0)
        self.denied("SNAPSHOT_CONTEXT", self.store.retain, "ctx-new", "scene", scene())

    def test_count_bound_release_and_no_silent_eviction(self):
        old = self.store.retain("ctx-active", "scene", scene("one"))
        other = self.store.retain("ctx-active", "story", story("two"))
        self.denied("SNAPSHOT_LIMIT", self.store.retain, "ctx-active", "scene", scene("three"))
        self.assertEqual(self.store.resolve("ctx-active", old["handle"])["title"], "one")
        self.assertEqual(self.store.resolve("ctx-active", other["handle"])["title"], "two")
        self.assertEqual(self.store.release("ctx-active", other["handle"]), other)
        self.assertEqual(self.store.count, 1)
        self.assertEqual(self.store.retained_bytes, old["bytes"])
        self.denied("SNAPSHOT_NOT_FOUND", self.store.release, "ctx-active", other["handle"])

    def test_replace_at_count_limit_and_original_on_error(self):
        old = self.store.retain("ctx-active", "scene", scene("old"))
        self.store.retain("ctx-active", "story", story())
        self.denied("SNAPSHOT_LIMIT", self.store.retain, "ctx-active", "scene", scene("x"*5000), replace=old["handle"])
        value = scene()
        value["canvas"]["width"] = float("nan")
        self.denied("INVALID_SNAPSHOT", self.store.retain, "ctx-active", "scene", value, replace=old["handle"])
        self.denied("SNAPSHOT_TYPE_MISMATCH", self.store.retain, "ctx-active", "story", story(), replace=old["handle"])
        self.assertEqual(self.store.resolve("ctx-active", old["handle"]), scene("old"))
        new = self.store.retain("ctx-active", "scene", scene("new"), replace=old["handle"])
        self.assertNotEqual(new["handle"], old["handle"])
        self.assertEqual(self.store.count, 2)
        self.assertEqual(self.store.resolve("ctx-active", new["handle"]), scene("new"))
        self.denied("SNAPSHOT_NOT_FOUND", self.store.resolve, "ctx-active", old["handle"])

    def test_total_byte_limit_charged_on_retain_replace_release(self):
        value = scene("é"*50)
        size = len(json_bytes(value))
        store = SnapshotStore(max_bytes=size, max_items=2)
        store.begin("ctx")
        old = store.retain("ctx", "scene", value)
        self.assertEqual(store.retained_bytes, size)
        self.denied("SNAPSHOT_LIMIT", store.retain, "ctx", "scene", scene())
        self.denied("SNAPSHOT_LIMIT", store.retain, "ctx", "scene", scene("é"*51), replace=old["handle"])
        new = store.retain("ctx", "scene", value, replace=old["handle"])
        self.assertEqual(store.retained_bytes, size)
        store.release("ctx", new["handle"])
        self.assertEqual(store.retained_bytes, 0)

    def test_expand_does_not_recurse_into_retained_payload(self):
        original = scene()
        original["assets"] = [{"payload": {"$trazo_snapshot": "not-a-handle"},
                               "$trazo_file": "never-open"}]
        retained = self.store.retain("ctx-active", "scene", original)
        # A retained object is resolved once. The bridge never interprets
        # marker-like keys inside that object, nor touches referenced paths.
        self.assertEqual(self.store.expand("ctx-active", {"scene": retained["reference"]}),
                         {"scene": original})

    def test_expand_byte_and_count_limits(self):
        item = self.store.retain("ctx-active", "scene", scene())
        refs = [item["reference"], item["reference"]]
        self.denied("SNAPSHOT_LIMIT", self.store.expand, "ctx-active", refs,
                    max_reference_bytes=item["bytes"])
        self.assertEqual(len(self.store.expand("ctx-active", refs, max_reference_bytes=2*item["bytes"])), 2)
        self.denied("SNAPSHOT_LIMIT", self.store.expand, "ctx-active", [item["reference"]]*17)
        deep = item["reference"]
        for _ in range(66):
            deep = [deep]
        self.denied("INPUT_LIMIT", self.store.expand, "ctx-active", deep)

    def test_clear_during_serialization_cannot_retain_late_result(self):
        old = self.store.retain("ctx-active", "scene", scene())
        entered = threading.Event()
        resume = threading.Event()
        outcome = []
        serialize = self.store._serialize

        def delayed(value, budget):
            entered.set()
            resume.wait(2)
            return serialize(value, budget)

        def worker():
            try:
                self.store.retain("ctx-active", "scene", scene("late"), replace=old["handle"])
            except BridgeError as exc:
                outcome.append(exc.code)

        with patch.object(self.store, "_serialize", side_effect=delayed):
            t = threading.Thread(target=worker)
            t.start()
            self.assertTrue(entered.wait(2))
            self.store.clear()
            self.store.begin("ctx-active")  # generation also guards ID reuse
            resume.set()
            t.join(2)
            self.assertFalse(t.is_alive())
        self.assertEqual(outcome, ["SNAPSHOT_CONTEXT"])
        self.assertEqual(self.store.count, 0)

    def test_constructor_rejects_unbounded_limits(self):
        for kwargs in ({"max_items": MAX_SNAPSHOT_ITEMS+1}, {"max_bytes": MAX_SNAPSHOT_BYTES+1},
                       {"max_items": True}, {"max_bytes": 0}):
            with self.assertRaises(ValueError):
                SnapshotStore(**kwargs)


if __name__ == "__main__":
    unittest.main()
