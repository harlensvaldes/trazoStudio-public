"""Private per-message resource transport, never a project format or cache."""
from __future__ import annotations

import hashlib
import json
import re
from time import perf_counter
from typing import Any

VERSION = "resources-v1"
REF = "$trazo_ref"
OBJECT = "$trazo_object"
MIN_STRING = 4096
MAX_BYTES = 256 * 1024 * 1024


class ResourceError(ValueError):
    pass


def digest(value: str) -> str:
    # Hash code units identically to Node, without Unicode normalization.
    return hashlib.sha256(value.encode("utf-16le", errors="surrogatepass")).hexdigest()


def json_size(value: Any) -> int:
    """Expanded compact UTF-8 size without joining a complete JSON document."""
    strings: dict[str, int] = {}

    def size(item):
        if isinstance(item, str):
            if item not in strings:
                text = item
                if re.search(r"[\ud800-\udfff]", text):
                    # JSON pairs denote the same UTF-16 code units as an astral
                    # scalar. Isolated surrogates must remain JSON escapes.
                    text = text.encode("utf-16le", errors="surrogatepass").decode("utf-16le", errors="surrogatepass")
                strings[item] = len(json.dumps(text, ensure_ascii=False).encode("utf-8", errors="backslashreplace"))
            return strings[item]
        if isinstance(item, list):
            return 2 + max(0, len(item) - 1) + sum(size(v) for v in item)
        if isinstance(item, dict):
            return 2 + max(0, len(item) - 1) + sum(size(k) + 1 + size(v) for k, v in item.items())
        return len(json.dumps(item, separators=(",", ":")).encode())

    return size(value)


def pack(value: Any, *, max_bytes: int = MAX_BYTES) -> tuple[bytes, dict]:
    started = perf_counter()
    logical = json_size(value)
    if logical > max_bytes:
        raise ResourceError("Expanded resource message exceeds the configured limit")
    resources: dict[str, str] = {}
    identities: dict[str, str] = {}
    references = 0

    def encode(item):
        nonlocal references
        if isinstance(item, str) and len(item) >= MIN_STRING:
            key = identities.get(item)
            if key is None:
                key = digest(item)
                if key in resources and resources[key] != item:
                    raise ResourceError("Resource digest collision")
                identities[item] = key
                resources[key] = item
            references += 1
            return {REF: key}
        if isinstance(item, list):
            return [encode(v) for v in item]
        if isinstance(item, dict):
            if any(not isinstance(k, str) for k in item):
                raise ResourceError("Resource message object keys must be strings")
            entries = [(k, encode(v)) for k, v in item.items()]
            if len(item) == 1 and (REF in item or OBJECT in item):
                return {OBJECT: entries}
            return dict(entries)
        return item

    payload = encode(value)
    raw = json.dumps({"__trazo_transport__": VERSION, "resources": resources, "payload": payload},
                     ensure_ascii=True, separators=(",", ":")).encode("utf-8")
    fallback = len(raw) > max_bytes
    if fallback:
        raw = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8", errors="backslashreplace")
        if len(raw) > max_bytes:
            raise ResourceError("Encoded resource message exceeds the configured limit")
    return raw, {"expanded_bytes": logical, "wire_bytes": len(raw), "resources": 0 if fallback else len(resources),
                 "references": 0 if fallback else references, "legacy_fallback": fallback, "pack_ms": (perf_counter() - started) * 1000}


def unpack(raw: bytes, *, max_bytes: int = MAX_BYTES) -> Any:
    if len(raw) > max_bytes:
        raise ResourceError("Encoded resource response exceeds the configured limit")
    value = json.loads(raw)
    if not isinstance(value, dict) or "__trazo_transport__" not in value:
        if json_size(value) > max_bytes:
            raise ResourceError("Expanded legacy response exceeds the configured limit")
        return value
    if value.get("__trazo_transport__") != VERSION or set(value) != {"__trazo_transport__", "resources", "payload"}:
        raise ResourceError("Unsupported or malformed resource envelope")
    resources = value["resources"]
    if not isinstance(resources, dict):
        raise ResourceError("Malformed resource table")
    for key, text in resources.items():
        if not isinstance(text, str) or digest(text) != key:
            raise ResourceError("Resource digest mismatch")

    def decode(item):
        if isinstance(item, list):
            return [decode(v) for v in item]
        if isinstance(item, dict):
            if set(item) == {REF}:
                key = item[REF]
                if not isinstance(key, str) or key not in resources:
                    raise ResourceError("Missing resource reference")
                return resources[key]  # Only immutable strings are shared.
            if set(item) == {OBJECT}:
                entries = item[OBJECT]
                if not isinstance(entries, list) or any(not isinstance(e, list) or len(e) != 2 or not isinstance(e[0], str) for e in entries):
                    raise ResourceError("Malformed escaped resource object")
                return {k: decode(v) for k, v in entries}
            return {k: decode(v) for k, v in item.items()}
        return item

    result = decode(value["payload"])
    if json_size(result) > max_bytes:
        raise ResourceError("Expanded resource response exceeds the configured limit")
    return result
