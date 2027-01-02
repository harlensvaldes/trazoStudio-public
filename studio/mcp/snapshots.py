"""Bounded immutable native Scene/Story snapshots for the local MCP bridge.

The caller retains only a successfully returned native snapshot, resolves only
documented typed document slots, charges the resolved byte size against its
request budget, and separately enforces all native authorization, discovery,
fingerprint and export preflight checks. Handles are transient, not credentials
or a substitute for explicitly saving an editable document.
"""
from __future__ import annotations

import io
import json
import re
import secrets
import threading
from dataclasses import dataclass

from workspace import fail, parse_json, sha


MAX_SNAPSHOT_BYTES = 64 * 1024 * 1024
MAX_SNAPSHOT_ITEMS = 8
MAX_SNAPSHOT_REFERENCE_BYTES = 96 * 1024 * 1024
MAX_SNAPSHOT_REFERENCES = 16
HANDLE_RE = re.compile(r"snap-[0-9a-f]{32}")
FORMATS = {"scene": "trazo-scene", "story": "trazo-story"}


@dataclass(frozen=True)
class _Stored:
    kind: str
    raw: bytes
    digest: str


class SnapshotStore:
    """A single active context, with strict bounds and no implicit eviction."""

    def __init__(self, *, max_bytes=MAX_SNAPSHOT_BYTES, max_items=MAX_SNAPSHOT_ITEMS):
        if type(max_bytes) is not int or not 1 <= max_bytes <= MAX_SNAPSHOT_BYTES:
            raise ValueError("Invalid snapshot byte limit.")
        if type(max_items) is not int or not 1 <= max_items <= MAX_SNAPSHOT_ITEMS:
            raise ValueError("Invalid snapshot item limit.")
        self.max_bytes = max_bytes
        self.max_items = max_items
        self._lock = threading.RLock()
        self._context = None
        self._generation = 0
        self._items: dict[str, _Stored] = {}
        self._bytes = 0

    @property
    def retained_bytes(self):
        with self._lock:
            return self._bytes

    @property
    def count(self):
        with self._lock:
            return len(self._items)

    def begin(self, context):
        if not isinstance(context, str) or not 1 <= len(context) <= 128:
            fail("SNAPSHOT_CONTEXT", "Begin an authorized native workflow context first.")
        with self._lock:
            self.clear()
            self._context = context

    def clear(self):
        with self._lock:
            self._items.clear()
            self._bytes = 0
            self._context = None
            self._generation += 1

    def _check(self, context):
        if self._context is None or context != self._context:
            fail("SNAPSHOT_CONTEXT", "Snapshot context is missing or stale; begin a new workflow.")

    @staticmethod
    def _handle(handle):
        if not isinstance(handle, str) or HANDLE_RE.fullmatch(handle) is None:
            fail("INVALID_SNAPSHOT_REFERENCE", "Expected an exact native snapshot handle.")
        return handle

    @classmethod
    def marker(cls, obj):
        """Recognize only a caller-authored exact marker, never arbitrary keys."""
        if not isinstance(obj, dict) or "$trazo_snapshot" not in obj:
            return None
        if set(obj) != {"$trazo_snapshot"}:
            fail("INVALID_SNAPSHOT_REFERENCE", "Snapshot references must contain exactly $trazo_snapshot.")
        return cls._handle(obj["$trazo_snapshot"])

    def _lookup(self, handle, kind=None):
        value = self._items.get(self._handle(handle))
        if value is None:
            fail("SNAPSHOT_NOT_FOUND", "Snapshot is not retained in the active context. Use an existing handle or reopen an explicitly saved document.")
        if kind is not None and value.kind != kind:
            fail("SNAPSHOT_TYPE_MISMATCH", "Snapshot type does not match the requested native document slot.")
        return value

    @staticmethod
    def _serialize(value, ceiling):
        # Bound retained bytes before accumulating another arbitrary-sized result.
        # Native responses have already passed the native wire/document limits.
        out = io.BytesIO()
        try:
            encoder = json.JSONEncoder(ensure_ascii=False, separators=(",", ":"), allow_nan=False)
            for part in encoder.iterencode(value):
                encoded = part.encode("utf-8")
                if out.tell() + len(encoded) > ceiling:
                    fail("SNAPSHOT_LIMIT", "Snapshot capacity exceeded. Release snapshots or save a document explicitly; existing handles remain intact.")
                out.write(encoded)
        except (ValueError, TypeError, UnicodeError, RecursionError):
            fail("INVALID_SNAPSHOT", "Native snapshot is not serializable finite UTF-8 JSON.")
        return out.getvalue()

    @staticmethod
    def _metadata(handle, item):
        return {"handle": handle, "kind": item.kind, "bytes": len(item.raw),
                "sha256": item.digest, "reference": {"$trazo_snapshot": handle}}

    def retain(self, context, kind, value, replace=None):
        """Serialize a validated native document; replace only after success."""
        if (not isinstance(kind, str) or kind not in FORMATS or not isinstance(value, dict)
                or value.get("format") != FORMATS[kind] or type(value.get("version")) is not int
                or value.get("version") != 1 or not isinstance(value.get("canvas"), dict)
                or not isinstance(value.get("title"), str)
                or (kind == "scene" and (not isinstance(value.get("assets"), list)
                                          or not isinstance(value.get("elements"), list)))
                or (kind == "story" and not isinstance(value.get("scenes"), list))):
            fail("INVALID_SNAPSHOT", "Expected a successfully validated complete native Scene or Story document.")
        with self._lock:
            self._check(context)
            old = self._lookup(replace, kind) if replace is not None else None
            generation = self._generation
            if old is None and len(self._items) >= self.max_items:
                fail("SNAPSHOT_LIMIT", "Snapshot count limit reached. Explicitly release or replace a retained snapshot.")
            budget = self.max_bytes - self._bytes + (len(old.raw) if old else 0)
        # Do not hold the lifecycle lock during potentially slow serialization.
        raw = self._serialize(value, budget)
        item = _Stored(kind, raw, sha(raw))
        with self._lock:
            self._check(context)
            if generation != self._generation:
                fail("SNAPSHOT_CONTEXT", "Snapshot context changed while retaining a result.")
            current = self._lookup(replace, kind) if replace is not None else None
            if current is not old:
                fail("SNAPSHOT_NOT_FOUND", "Original snapshot is no longer retained.")
            if ((current is None and len(self._items) >= self.max_items)
                    or self._bytes + len(raw) - (len(current.raw) if current else 0) > self.max_bytes):
                fail("SNAPSHOT_LIMIT", "Snapshot capacity changed. Existing handles remain intact.")
            handle = "snap-" + secrets.token_hex(16)
            while handle in self._items:
                handle = "snap-" + secrets.token_hex(16)
            self._items[handle] = item
            self._bytes += len(raw)
            if replace is not None:
                del self._items[replace]
                self._bytes -= len(current.raw)
            return self._metadata(handle, item)

    def resolve_with_size(self, context, handle, kind=None, *, max_bytes=None):
        """Return fresh JSON and byte charge; reject excess before decoding."""
        if max_bytes is not None and (type(max_bytes) is not int or max_bytes < 0):
            fail("SNAPSHOT_LIMIT", "Invalid remaining request byte budget.")
        with self._lock:
            self._check(context)
            item = self._lookup(handle, kind)
            if max_bytes is not None and len(item.raw) > max_bytes:
                fail("SNAPSHOT_LIMIT", "Snapshot exceeds the remaining request byte budget.")
            generation = self._generation
        value = parse_json(item.raw)
        with self._lock:
            self._check(context)
            if generation != self._generation or self._items.get(handle) is not item:
                fail("SNAPSHOT_NOT_FOUND", "Snapshot became stale while resolving.")
        return value, len(item.raw)

    def resolve(self, context, handle, kind=None):
        return self.resolve_with_size(context, handle, kind)[0]

    def release(self, context, handle):
        with self._lock:
            self._check(context)
            item = self._lookup(handle)
            del self._items[handle]
            self._bytes -= len(item.raw)
            return self._metadata(handle, item)

    def expand(self, context, obj, *, max_reference_bytes=MAX_SNAPSHOT_REFERENCE_BYTES):
        """Resolve exact markers once, only for callers with prevalidated slots.

        The production bridge should normally use resolve_with_size for its
        specific Scene/Story fields and count file and snapshot references
        together. Do not pipe this result through a recursive file resolver.
        """
        if type(max_reference_bytes) is not int or not 1 <= max_reference_bytes <= MAX_SNAPSHOT_REFERENCE_BYTES:
            fail("SNAPSHOT_LIMIT", "Invalid request reference byte limit.")
        count = used = 0

        def walk(v, depth=0):
            nonlocal count, used
            if depth > 64:
                fail("INPUT_LIMIT", "JSON exceeds bridge nesting limit.")
            handle = self.marker(v)
            if handle is not None:
                count += 1
                if count > MAX_SNAPSHOT_REFERENCES:
                    fail("SNAPSHOT_LIMIT", "Too many snapshot references in one request.")
                # Reject aggregate oversize before decoding another large object.
                with self._lock:
                    self._check(context)
                    size = len(self._lookup(handle).raw)
                    if used + size > max_reference_bytes:
                        fail("SNAPSHOT_LIMIT", "Combined snapshot reference bytes exceed the request budget.")
                    resolved, charged = self.resolve_with_size(context, handle)
                used += charged
                return resolved
            if isinstance(v, dict):
                return {k: walk(x, depth + 1) for k, x in v.items()}
            if isinstance(v, list):
                return [walk(x, depth + 1) for x in v]
            return v

        return walk(obj)
