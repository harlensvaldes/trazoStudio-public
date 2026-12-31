"""Progressive HTTP discovery for the existing Headless service.

The generated FastAPI OpenAPI document owns route and schema facts. The
semantic supplement describes intent, freshness and safe client behavior.
No command handlers, document storage or engine implementations live here.
"""
from __future__ import annotations

import os
import re
from collections import Counter
from pathlib import Path
from shutil import which
from typing import Any, Literal

from fastapi import APIRouter, Query, Request, Response
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from . import execution_api, production_api
from .api import ERRORS, HeadlessRoute, MAX_PROJECT_BYTES, SESSION_TTL_SECONDS, _error, _execute, _get, _lock
from .discovery_errors import ERRORS_BY_CODE, FAMILIES
from .contract_gate import issue_challenge, acknowledge, access, mode, reference_text
from .discovery_metadata import CATEGORIES, EXPERIMENTAL, OPERATIONS, OPTIONS, REPLAY, RULES, UNAVAILABLE

PREFIX = "/api/headless"
URL = f"{PREFIX}/discovery"
CONTRACT_VERSION = "1.0"
router = APIRouter(prefix=PREFIX, tags=["Headless Discovery"], route_class=HeadlessRoute)
Category = Literal["project", "prepare", "strokes", "color", "animate", "deliver", "execution"]
METHODS = {"get", "post", "put", "patch", "delete", "head", "options"}
COMPONENT = "#/components/schemas/"


class Entry(BaseModel):
    id: str
    category: Category
    summary: str
    link: str | None = None
    availability: Literal["implemented", "partial", "not_implemented"] = "implemented"
    experimental: str | None = None


class Page(BaseModel):
    offset: int
    limit: int
    total: int
    next_offset: int | None
    items: list[Entry]


class ServiceInfo(BaseModel):
    name: str
    product_version: str
    api_version: str
    discovery_contract_version: str
    build_id: str | None
    project_formats: list[dict[str, Any]]
    categories: list[dict[str, Any]]
    links: dict[str, str]
    resources: dict[str, Any]
    persistence: dict[str, bool]
    compatibility: str
    contract_mode: str


class OperationDetail(BaseModel):
    id: str
    summary: str
    category: Category
    method: str
    path: str
    openapi_operation_id: str
    openapi_pointer: str
    availability: Literal["implemented", "partial"]
    experimental: str | None = None
    parameters: list[dict[str, Any]]
    request_body: dict[str, Any] | None
    responses: dict[str, Any]
    schemas: dict[str, Any] | None = None
    prerequisites: list[str]
    options_links: list[str]
    effect: str
    writes_document: bool
    undoable: bool
    asynchronous: bool
    identity_fields: list[str]
    replay: str
    conditions: list[str]
    units: dict[str, str]
    relevant_errors: list[str]
    contract_access: Literal["public", "required"]


class ErrorAdvice(BaseModel):
    code: str
    family: str
    recoverability: str
    retry: str
    description: str
    recovery: str
    context: str
    document_state: str
    uncertain_write: str
    renew: list[str] | None = None


class ErrorPage(BaseModel):
    items: list[ErrorAdvice]
    total: int
    next_offset: int | None
    channels: list[str]


class Readiness(BaseModel):
    session_id: str
    document_identity: dict[str, Any] | None
    requirements: dict[str, Literal["available", "pending", "obsolete", "unavailable", "blocked", "not_verified"]]
    pending_jobs: int
    next_checks: dict[str, str]
    scope: Literal["advisory_snapshot"] = "advisory_snapshot"


def _index(document: dict) -> dict[str, tuple[str, str, dict]]:
    entries = {}
    for path, methods in document["paths"].items():
        if not path.startswith(PREFIX + "/"):
            continue
        for method, operation in methods.items():
            if method not in METHODS:
                continue
            # FastAPI route names are already public IDs in the v1 catalogue.
            name = operation["operationId"].split("_api_headless_", 1)[0]
            if name in entries:
                raise RuntimeError(f"Duplicate headless operation: {name}")
            entries[name] = (path, method, operation)
    return entries


def _entry(name: str) -> Entry:
    meta = OPERATIONS[name]
    return Entry(id=name, category=meta["category"], summary=meta["summary"], link=f"{URL}/operations/{name}",
                 experimental=EXPERIMENTAL.get(name))


def _unknown_subsystem(name: str) -> Entry:
    cat, description = UNAVAILABLE[name]
    return Entry(id=name, category=cat, summary=description,
                 availability="partial" if name in {"native_gui_parity", "separate_ink_import", "color_fidelity_certification"} else "not_implemented")


def _schema_roots(nodes: list, schemas: dict[str, Any]) -> dict[str, Any]:
    """Collect only transitive component dependencies for one operation."""
    selected = {}
    todo = list(nodes)
    while todo:
        node = todo.pop()
        if isinstance(node, dict):
            ref = node.get("$ref")
            if isinstance(ref, str) and ref.startswith(COMPONENT):
                name = ref.removeprefix(COMPONENT)
                if name not in selected:
                    selected[name] = schemas[name]
                    todo.append(schemas[name])
            todo.extend(node.values())
        elif isinstance(node, list):
            todo.extend(node)
    return dict(sorted(selected.items()))


def _properties(body: dict | None, schemas: dict[str, Any]) -> dict:
    item = (body or {}).get("content", {}).get("application/json", {}).get("schema", {})
    if "$ref" in item:
        item = schemas[item["$ref"].removeprefix(COMPONENT)]
    return item.get("properties", {})


def _pointer(path: str, method: str) -> str:
    return "/openapi.json#/paths/" + path.replace("~", "~0").replace("/", "~1") + "/" + method


@router.get("/discovery", response_model=ServiceInfo, responses=ERRORS)
async def discover_service(request: Request) -> ServiceInfo:
    document = request.app.openapi()
    counts = Counter(OPERATIONS[name]["category"] for name in _index(document))
    properties = document["components"]["schemas"]["ProjectEnvelope"]["properties"]
    build = os.getenv("TRAZO_HEADLESS_BUILD_ID")
    from .story_api import story_transition_capabilities
    return ServiceInfo(name="TrazoStudio Headless", product_version=request.app.version, api_version="1",
                       discovery_contract_version=CONTRACT_VERSION,
                       build_id=build if build and re.fullmatch(r"[a-zA-Z0-9._-]{1,80}", build) else None,
                       project_formats=[{"extension": ".trazo", "format": properties["format"]["const"],
                                         "version": properties["version"]["const"]},
                                        {"extension": ".scene", "format": "trazo-scene", "version": 1, "scope": "composition, timeline, camera, audio and subtitles"},
                                        {"extension": ".story", "format": "trazo-story", "version": 1, "scope": "ordered editable Scenes, cuts, legacy fade-black and explicit between-Scene transitions; native video", "transitions": story_transition_capabilities()}],
                       categories=[{"id": key, "name": label, "operations": counts[key],
                                    "link": f"{URL}/operations?category={key}"} for key, label in CATEGORIES.items()],
                       links={"catalog": f"{URL}/operations", "openapi": "/openapi.json",
                              "manual": f"{URL}/manual", "errors": f"{URL}/errors",
                              "contract": f"{URL}/contract",
                              "legacy_catalog": f"{PREFIX}/capabilities",
                              "resources": f"{PREFIX}/execution", "export_options": f"{PREFIX}/exports/options",
                              "readiness": f"{PREFIX}/sessions/{{session_id}}/readiness"},
                       resources={"node_executable_found": which("node") is not None, "render_backend": "@napi-rs/canvas",
                                  "mp4_status": f"{PREFIX}/exports/options",
                                  "runtime_availability": "Read the linked options; a found executable does not prove a healthy worker.",
                                  "execution_limits": f"{PREFIX}/execution",
                                  "effective_project_request_bytes": MAX_PROJECT_BYTES,
                                  "idle_session_ttl_seconds": SESSION_TTL_SECONDS},
                       persistence={"sessions": False, "simulations": False, "preparations": False,
                                    "jobs": False, "server_artifacts": False, "downloaded_projects": True},
                       contract_mode=mode(), compatibility="Existing v1 operation schemas retained; productive operations require an acknowledged current contract by default. Explicit legacy mode is transitional. Ignore unknown additive fields; "
                                     "do not invent unsupported operations; exact format constraints are in OpenAPI and options.")


class MarkdownResponse(PlainTextResponse):
    media_type = "text/markdown"


class ContractAck(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    challenge: str = Field(min_length=1, max_length=160)
    contract_digest: str = Field(pattern=r"^[0-9a-f]{64}$")


class ContractBootstrap(BaseModel):
    manifest: dict[str, Any]
    contract_digest: str
    challenge: str
    expires_in_seconds: int


class ContractReceipt(BaseModel):
    receipt: str
    contract_digest: str
    expires_in_seconds: int


@router.get("/discovery/contract", response_model=ContractBootstrap, responses=ERRORS)
def discover_contract(request: Request, response: Response) -> dict:
    response.headers["Cache-Control"] = "no-store"
    return issue_challenge(request.app)


@router.post("/discovery/contract/ack", response_model=ContractReceipt, responses=ERRORS)
def acknowledge_contract(body: ContractAck, request: Request, response: Response) -> dict:
    response.headers["Cache-Control"] = "no-store"
    return acknowledge(request.app, body.challenge, body.contract_digest)


@router.get("/discovery/contract/references/{reference_id}", response_class=MarkdownResponse, responses=ERRORS)
def discover_contract_reference(reference_id: str, request: Request):
    return MarkdownResponse(reference_text(request.app, reference_id), headers={"Cache-Control": "no-store"})


@router.get("/discovery/operations", response_model=Page, responses=ERRORS)
async def discover_operations(request: Request, category: Category | None = None,
                              offset: int = Query(0, ge=0), limit: int = Query(12, ge=1, le=50)) -> Page:
    index = _index(request.app.openapi())
    entries = [_entry(name) for name in index]
    entries.extend(_unknown_subsystem(name) for name in UNAVAILABLE)
    matches = sorted((x for x in entries if category is None or x.category == category), key=lambda x: x.id)
    nxt = offset + limit
    return Page(offset=offset, limit=limit, total=len(matches), next_offset=nxt if nxt < len(matches) else None,
                items=matches[offset:nxt])


@router.get("/discovery/operations/{operation_id}", response_model=OperationDetail | Entry,
            response_model_exclude_none=True, responses=ERRORS)
async def discover_operation(request: Request, operation_id: str, include_schema: bool = False):
    if operation_id in UNAVAILABLE:
        return _unknown_subsystem(operation_id)
    document = request.app.openapi()
    index = _index(document)
    if operation_id not in index:
        raise _error(404, "UNKNOWN_CAPABILITY", "Unknown operation. Refresh the service catalogue.")
    path, method, operation = index[operation_id]
    meta = OPERATIONS[operation_id]
    schema_source = document["components"]["schemas"]
    params = operation.get("parameters", [])
    body = operation.get("requestBody")
    replies = operation["responses"]
    props = _properties(body, schema_source)
    fields = set(props) | {p["name"] for p in params}
    units = {name: "milliseconds" for name in fields if name.endswith("_ms")}
    units.update({name: "pixels (see operation coordinate space)" for name in fields
                  if name in {"x", "y", "width", "height", "tolerance", "brush_width", "region"}})
    units.update({name: "zero-based frame index" for name in fields if name in {"frame_index", "frame_indices"}})
    if operation_id in {"scene_timeline_gif", "scene_timeline_gif_preflight", "story_timeline_gif", "story_timeline_gif_preflight"}:
        units.update({"startFrame": "30 fps source frame, inclusive", "endFrameExclusive": "30 fps source frame, exclusive"})
    if operation_id in {"create_export", "export_preflight", "configure_visual"}:
        units.update({"video.duration": "seconds", "video.width": "output pixels", "video.height": "output pixels",
                      "video.hand_size": "percent", "video.intro_duration_ms": "milliseconds",
                      "video.final_hold_ms": "milliseconds", "video.color_duration_ms": "milliseconds"})
    if operation_id in {"create_export", "export_preflight"}:
        units.update({"gif_seconds": "seconds", "gif_resolution": "long edge in pixels", "gif_hand_size": "percent"})
    if "hand_asset" in fields:
        units["hand_asset"] = "asset ID override (see visual/options)"
    if "hand_motion" in fields:
        units["hand_motion"] = "profile override (see visual/options)"
    if operation_id == "configure_visual":
        units["playback.hand_asset"] = "persisted asset ID (see visual/options)"
        units["playback.hand_motion"] = "persisted project profile (see visual/options)"
    options = [index[n][0] for n in OPTIONS.get(meta["category"], ()) if n != operation_id]
    effect = meta["effect"]
    replay = REPLAY.get(operation_id, "Read is repeatable; contents may have changed." if method == "get"
                        else "No exact replay guarantee is advertised. Reconcile or refresh before repeating.")
    requires = meta["prerequisites"]
    if "{session_id}" in path:
        requires = ["live_session", *requires]
    families = FAMILIES[meta["category"]]
    codes = sorted(k for k, v in ERRORS_BY_CODE.items() if v["family"] in families)
    if access(operation_id) == "required":
        codes = sorted(set(codes) | {"CONTRACT_REQUIRED", "CONTRACT_INVALID", "CONTRACT_EXPIRED", "CONTRACT_STALE"})
    return OperationDetail(contract_access=access(operation_id), id=operation_id, category=meta["category"], summary=meta["summary"],
                           method=method.upper(), path=path, openapi_operation_id=operation["operationId"],
                           openapi_pointer=_pointer(path, method), availability="implemented",
                           experimental=EXPERIMENTAL.get(operation_id), parameters=params, request_body=body,
                           responses=replies, schemas=_schema_roots([params, body, replies], schema_source) if include_schema else None,
                           prerequisites=requires, options_links=options, effect=effect, writes_document=effect in {"edit", "replace"},
                           undoable=effect == "edit" and operation_id not in {"undo", "redo"}, asynchronous=effect == "async",
                           identity_fields=(["fingerprint"] if operation_id in {"scene_apply", "story_apply", "scene_timeline_gif", "scene_timeline_gif_preflight", "story_timeline_gif", "story_timeline_gif_preflight"} else ["document_id", "revision", "fingerprint"]) if "expected" in props else [],
                           replay=replay, units=units, conditions=RULES.get(operation_id, []), relevant_errors=codes)


@router.get("/discovery/errors", response_model=ErrorPage, responses=ERRORS)
async def discover_errors(code: str | None = Query(None, max_length=80), offset: int = Query(0, ge=0),
                          limit: int = Query(12, ge=1, le=50)) -> ErrorPage:
    if code is not None and code not in ERRORS_BY_CODE:
        raise _error(404, "UNKNOWN_ERROR_CODE", "Unknown code. Keep the actual operation, HTTP status and error payload.")
    rows = [ERRORS_BY_CODE[code]] if code else [ERRORS_BY_CODE[k] for k in sorted(ERRORS_BY_CODE)]
    return ErrorPage(total=len(rows), items=rows[offset:offset+limit],
                     next_offset=offset+limit if offset+limit < len(rows) else None,
                     channels=["HTTP detail.code", "terminal job error.code", "operation-specific receipt or diagnostics"])




@router.get("/discovery/manual", response_class=MarkdownResponse, responses=ERRORS)
async def discover_manual() -> MarkdownResponse:
    return MarkdownResponse(Path(__file__).with_name("OPERATOR.md").read_text(encoding="utf-8"))


def _readiness(snapshot: dict) -> tuple[dict, dict]:
    summary = _execute({"action": "inspect", "state": snapshot, "offset": 0, "limit": 1})["result"]
    mask = _execute({"action": "mask_status", "state": snapshot})["result"]
    layers = _execute({"action": "color_status", "state": snapshot})["result"] if summary["has_result"] else None
    accepted, extraction = mask["accepted"], mask["extraction"]
    status = {
        "document": "available",
        "master_image": "available",
        "accepted_mask": "available" if accepted["current"] else "obsolete" if accepted["available"] else "pending",
        "current_extraction": "obsolete" if extraction["stale"] else "available" if extraction["available"] else "pending",
        "geometry": "available" if summary["counts"]["strokes"] else "pending",
        "color_layers": "pending" if not summary["has_color"] else
            "obsolete" if layers["extractionStale"] or layers["colorLayersStale"] is True or (layers.get("flatColor") or {}).get("pending")
            else "not_verified" if layers["colorLayersStale"] is None else "available",
        "video_settings": "available" if summary["has_video_settings"] else "pending",
        "mp4_encoder": "available" if production_api.video_capabilities()["available"] else "blocked",
        "format_preflight": "not_verified",
    }
    return {key: summary[key] for key in ("document_id", "revision", "fingerprint", "project_fingerprint")}, status


@router.get("/sessions/{session_id}/readiness", response_model=Readiness, responses=ERRORS)
async def document_readiness(session_id: str) -> Readiness:
    with _lock:
        snapshot = _get(session_id)["state"]
    identity, state = (None, {"document": "pending", "master_image": "pending"}) if snapshot is None else (
        await run_in_threadpool(_readiness, snapshot))
    return Readiness(session_id=session_id, document_identity=identity, requirements=state,
                     pending_jobs=execution_api.count_session_jobs(session_id),
                     next_checks={"mask": f"{PREFIX}/sessions/{session_id}/mask", "color": f"{PREFIX}/sessions/{session_id}/color",
                                  "visual": f"{PREFIX}/sessions/{session_id}/visual", "format_preflight": f"{PREFIX}/sessions/{session_id}/exports/preflight"})
