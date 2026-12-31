"""Versioned, process-local operational contract receipt for the Headless transport.

This is a protocol/freshness gate, NOT authentication or proof of comprehension.
No documents, input bytes or credentials are stored in the contract registry.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
from pathlib import Path
from threading import RLock
from time import monotonic

from fastapi import HTTPException

from .discovery_metadata import OPERATIONS

CONTRACT_VERSION = "1.0"
HEADER = "X-Trazo-Contract"
DIGEST_HEADER = "X-Trazo-Contract-Digest"
MODE_HEADER = "X-Trazo-Contract-Mode"
CHALLENGE_TTL = 120
RECEIPT_TTL = 1800
REGISTRY_LIMIT = 1024
BOOTSTRAP = "/api/headless/discovery/contract"
PUBLIC_OVERRIDES = frozenset({"cancel_job", "discard_mask_simulation", "discard_color_simulation", "download_export", "discover_contract", "acknowledge_contract"})
PROTECTED_OVERRIDES = frozenset({"export_project"})
_lock = RLock()

REFERENCE_ROOT = Path(__file__).resolve().parents[2]
SKILLS = ("formatos-boceto", "estilos-ilustracion", "estilos-coloreado", "composicion-prompt-imagen", "validacion-boceto",
          "calibracion-mascaras", "inspeccion-trazos", "organizador-estudio", "optimizacion-geometrica", "validacion-secuencia",
          "produccion-audiovisual", "validacion-entregables")
REFERENCES = {name: f".agents/skills/{name}/SKILL.md" for name in SKILLS}
REFERENCES.update({"production-procedure": "docs/produccion-autonoma.md", "acceptance": "docs/aceptacion-producciones.md",
                   "ink-policy": "docs/politica-modalidades-tinta.md", "multimodal-operation": "docs/operacion-multimodal.md"})


def _reference_path(reference_id: str):
    relative = REFERENCES.get(reference_id)
    if relative is None:
        return None
    path = REFERENCE_ROOT / relative
    # Fixed allowlist and resolved path containment; no arbitrary filesystem access.
    if not path.is_file() or not path.resolve().is_relative_to(REFERENCE_ROOT.resolve()):
        return None
    return path


def reference_text(app, reference_id: str) -> str:
    # Serve exactly the installed-process snapshot bound into the manifest digest.
    manifest_for(app)
    content = app.state.headless_contract_reference_texts.get(reference_id)
    if content is None:
        raise HTTPException(404, {"code": "CONTRACT_REFERENCE_UNAVAILABLE", "message": "This reference is not available in the installed distribution. Read the self-contained contract guide and discovery."})
    return content


def installed_references(texts: dict[str, str]) -> list[dict]:
    entries = []
    for key, relative in REFERENCES.items():
        path = _reference_path(key)
        content = path.read_text(encoding="utf-8") if path else None
        if content is not None:
            texts[key] = content
        match = re.search(r'^\s+version:\s*["\']?([^"\'\s]+)', content or "", flags=re.MULTILINE) if key in SKILLS else None
        entries.append({"id": key, "kind": "skill" if key in SKILLS else "procedure", "repository_path": relative,
                        "availability": "installed" if content is not None else "not_installed",
                        "version": match.group(1) if match else None,
                        "sha256": hashlib.sha256(content.encode("utf-8")).hexdigest() if content is not None else None,
                        "link": BOOTSTRAP + "/references/" + key if content is not None else None})
    return entries





def access(operation: str) -> str:
    # New/unknown routes fail closed. Every registered route must have metadata.
    if operation in PUBLIC_OVERRIDES:
        return "public"
    if operation in PROTECTED_OVERRIDES:
        return "required"
    meta = OPERATIONS.get(operation)
    return "public" if meta and meta["effect"] in {"read", "release"} else "required"


def mode() -> str:
    value = os.environ.get("TRAZO_HEADLESS_CONTRACT_MODE", "required")
    if value not in {"required", "legacy"}:
        raise RuntimeError("Invalid TRAZO_HEADLESS_CONTRACT_MODE; use required or explicit legacy.")
    return value


def _canonical(value) -> bytes:
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def _error(status: int, code: str, message: str):
    return HTTPException(status, {"code": code, "message": message + " Read " + BOOTSTRAP + " and acknowledge the current contract."})


def _revision() -> str:
    """Digest actual shipped source, not a possibly absent or stale Git identifier."""
    root = Path(__file__).resolve().parents[2]
    files = set()
    for pattern in ("studio/*.py", "studio/headless/*.py", "studio/headless/*.cjs", "studio/headless/package*.json",
                    "studio/static/*.js", "studio/herramientas/trazos-deterministas/src/**/*.js", "svg_generator/**/*.py"):
        files.update(p for p in root.glob(pattern) if p.is_file())
    entries = {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(files)}
    return hashlib.sha256(_canonical(entries)).hexdigest()


def manifest_for(app):
    """Immutable installed-process contract; reload the service after source changes."""
    with _lock:
        current = getattr(app.state, "headless_contract_manifest", None)
        if current is not None:
            return current
        from .discovery_api import _index
        spec = app.openapi()
        index = _index(spec)
        if set(index) != set(OPERATIONS):
            raise RuntimeError("Incomplete Headless operation metadata: " + str(sorted(set(index) ^ set(OPERATIONS))))
        guide = Path(__file__).with_name("ENGINE-CONTRACT.md").read_text(encoding="utf-8")
        manual = Path(__file__).with_name("OPERATOR.md").read_text(encoding="utf-8")
        texts = {}
        references = installed_references(texts)
        manifest = {"contract_version": CONTRACT_VERSION, "product_version": app.version,
                    "engine_revision": _revision(), "openapi_sha256": hashlib.sha256(_canonical(spec)).hexdigest(),
                    "mode": mode(), "guide": guide, "references": references, "manual_sha256": hashlib.sha256(manual.encode("utf-8")).hexdigest(),
                    "operations": {name: access(name) for name in sorted(index)},
                    "links": {"discovery": "/api/headless/discovery", "manual": "/api/headless/discovery/manual",
                              "openapi": "/openapi.json", "errors": "/api/headless/discovery/errors", "ack": BOOTSTRAP + "/ack"},
                    "receipt_header": HEADER, "response_digest_header": DIGEST_HEADER, "response_mode_header": MODE_HEADER, "receipt_ttl_seconds": RECEIPT_TTL, "challenge_ttl_seconds": CHALLENGE_TTL,
                    "scope": "Receipt acknowledges a current installed contract; it does not certify understanding, artistic quality or authorization."}
        current = (manifest, hashlib.sha256(_canonical(manifest)).hexdigest())
        app.state.headless_contract_reference_texts = texts
        app.state.headless_contract_manifest = current
        return current


def _registry(app, key):
    registry = getattr(app.state, key, None)
    if registry is None:
        registry = {}
        setattr(app.state, key, registry)
    return registry


def _prune(registry, now, grace=0):
    for token, (expires, _) in list(registry.items()):
        if expires + grace <= now:
            del registry[token]
    while len(registry) >= REGISTRY_LIMIT:
        del registry[next(iter(registry))]


def issue_challenge(app):
    manifest, digest = manifest_for(app)
    with _lock:
        now = monotonic()
        registry = _registry(app, "headless_contract_challenges")
        _prune(registry, now)
        challenge = secrets.token_urlsafe(32)
        registry[challenge] = (now + CHALLENGE_TTL, digest)
    return {"manifest": manifest, "contract_digest": digest, "challenge": challenge,
            "expires_in_seconds": CHALLENGE_TTL}


def acknowledge(app, challenge: str, digest: str):
    _, current = manifest_for(app)
    if digest != current:
        raise _error(409, "CONTRACT_STALE", "The acknowledged digest does not match the installed contract.")
    with _lock:
        now = monotonic()
        original = _registry(app, "headless_contract_challenges").pop(challenge, None)
        if original is None or original[0] <= now or original[1] != current:
            raise _error(409, "CONTRACT_CHALLENGE_INVALID", "The challenge is unknown, consumed, expired or stale.")
        registry = _registry(app, "headless_contract_receipts")
        _prune(registry, now, grace=RECEIPT_TTL)
        receipt = secrets.token_urlsafe(32)
        registry[receipt] = (now + RECEIPT_TTL, current)
    return {"receipt": receipt, "contract_digest": current, "expires_in_seconds": RECEIPT_TTL}


def require_contract(request, operation: str):
    if access(operation) == "public":
        return {}
    if mode() == "legacy":
        return {MODE_HEADER: "legacy"}
    receipt = request.headers.get(HEADER)
    if not receipt:
        raise _error(428, "CONTRACT_REQUIRED", "A current Headless contract receipt is required before this operation.")
    if len(receipt) > 160:
        raise _error(409, "CONTRACT_INVALID", "The contract receipt is invalid for this service process.")
    _, digest = manifest_for(request.app)
    with _lock:
        entry = _registry(request.app, "headless_contract_receipts").get(receipt)
        if entry is None:
            raise _error(409, "CONTRACT_INVALID", "The contract receipt is unknown or belongs to another service process.")
        if entry[0] <= monotonic():
            raise _error(409, "CONTRACT_EXPIRED", "The contract receipt has expired.")
        if entry[1] != digest:
            raise _error(409, "CONTRACT_STALE", "The contract receipt no longer matches the installed contract.")
    return {DIGEST_HEADER: digest, MODE_HEADER: "required"}
