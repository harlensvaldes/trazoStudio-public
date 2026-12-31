"""Typed FastAPI transport for the shared JavaScript EditorDocument runtime."""

from __future__ import annotations

import asyncio
import base64
import binascii
from io import BytesIO
import json
import os
from threading import RLock
from time import monotonic
from typing import Any, Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict, Field
from PIL import Image, UnidentifiedImageError
from starlette.concurrency import run_in_threadpool

from .worker_pool import MAX_WIRE_BYTES, WorkerFault, pool


def _bounded_env(name: str, default: int, maximum: int) -> int:
    try:
        return max(1, min(maximum, int(os.environ.get(name, str(default)))))
    except ValueError:
        return default


MAX_PROJECT_BYTES = _bounded_env("TRAZO_HEADLESS_MAX_PROJECT_MIB", 128, 128) * 1024 * 1024
MAX_RUNTIME_BYTES = MAX_WIRE_BYTES
MAX_SESSIONS = _bounded_env("TRAZO_HEADLESS_MAX_SESSIONS", 4, 8)
SESSION_TTL_SECONDS = 1800


class HeadlessRoute(APIRoute):
    def __init__(self, *args, **kwargs):
        from .contract_gate import access, HEADER, DIGEST_HEADER, MODE_HEADER
        endpoint = kwargs.get("endpoint") or (args[1] if len(args) > 1 else None)
        name = kwargs.get("name") or getattr(endpoint, "__name__", "")
        if access(name) == "required":
            extra = dict(kwargs.get("openapi_extra") or {})
            params = list(extra.get("parameters", []))
            if not any(item.get("name") == HEADER for item in params):
                params.append({"name": HEADER, "in": "header", "required": True,
                               "schema": {"type": "string"}, "description": "Current engine contract receipt (explicit legacy mode only may omit it)."})
            extra["parameters"] = params
            kwargs["openapi_extra"] = extra
            responses = dict(kwargs.get("responses") or {})
            responses[428] = {"model": ErrorEnvelope, "description": "Current Headless contract receipt required"}
            success = dict(responses.get(200) or {})
            headers = dict(success.get("headers") or {})
            headers[DIGEST_HEADER] = {"schema": {"type": "string", "pattern": "^[0-9a-f]{64}$"}, "description": "Digest of acknowledged installed contract; absent in explicit legacy mode."}
            headers[MODE_HEADER] = {"schema": {"type": "string", "enum": ["required", "legacy"]}, "description": "Headless contract admission mode; never a secret receipt."}
            success["headers"] = headers
            responses[200] = success
            kwargs["responses"] = responses
        super().__init__(*args, **kwargs)

    def get_route_handler(self):
        handler = super().get_route_handler()

        async def structured_validation(request):
            try:
                from .contract_gate import require_contract
                admission = require_contract(request, self.name)
                length = request.headers.get("content-length")
                if length is not None and (not length.isdecimal() or int(length) > MAX_PROJECT_BYTES):
                    raise HTTPException(413, {"code": "PROJECT_TOO_LARGE", "message": "The request exceeds the configured limit."})
                response = await handler(request)
                for name, value in admission.items():
                    response.headers[name] = value
                return response
            except RequestValidationError as exc:
                # Expose structured field diagnostics without reflecting submitted
                # image/project bytes, HTTP headers or arbitrary input in errors.
                issues = [{"location": list(item["loc"]), "type": item["type"]}
                          for item in exc.errors()[:32]]
                raise HTTPException(422, {"code": "INVALID_REQUEST", "message": "Invalid request parameters.",
                                          "issues": issues}) from exc

        return structured_validation


router = APIRouter(prefix="/api/headless", tags=["Headless Document Runtime"], route_class=HeadlessRoute)
_sessions: dict[str, dict[str, Any]] = {}
_lock = RLock()


class ValidationIssue(BaseModel):
    location: list[str | int]
    type: str


class ErrorDetail(BaseModel):
    code: str
    message: str
    issues: list[ValidationIssue] | None = None


class ErrorEnvelope(BaseModel):
    detail: ErrorDetail


ERRORS = {400: {"model": ErrorEnvelope}, 404: {"model": ErrorEnvelope}, 410: {"model": ErrorEnvelope},
          409: {"model": ErrorEnvelope}, 413: {"model": ErrorEnvelope},
          422: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}}


class Expected(BaseModel):
    document_id: str = Field(min_length=1, max_length=128)
    revision: int = Field(ge=0)
    fingerprint: str = Field(pattern=r"^[0-9a-f]{64}$")


class Identity(BaseModel):
    document_id: str
    revision: int
    fingerprint: str
    project_fingerprint: str
    can_undo: bool
    can_redo: bool


class Dimensions(BaseModel):
    width: int
    height: int


class Counts(BaseModel):
    strokes: int
    groups: int
    zones: int
    mask_edits: int
    versions: int


class StrokeSummary(BaseModel):
    id: str
    width: float
    color: str
    outer: bool
    zone: str | None
    pass_: str = Field(alias="pass")
    geometry_length: float = Field(description="Longitud geométrica del recorrido en píxeles del documento.")
    geometry_length_unit: Literal["px"]
    path_data_chars: int = Field(description="Número de caracteres del comando SVG d; no es una longitud geométrica.")


class Pagination(BaseModel):
    offset: int
    limit: int
    total: int


class DocumentState(Identity):
    title: str
    source: dict[str, str]
    dimensions: Dimensions
    editor_mode: str | None
    has_editor_document: bool
    result_path_count: int
    project_options: dict[str, Any]
    video_export: dict[str, Any] | None
    version_names: list[str]
    extension_keys: list[str]
    counts: Counts
    layers: list[str]
    has_result: bool
    has_color: bool
    has_compaction: bool
    compaction_reference_id: str | None = None
    compaction_archived_count: int = 0
    has_flat_color: bool
    has_video_settings: bool
    order_policy: str
    groups: list[dict[str, Any]]
    zones: list[dict[str, Any]]
    strokes: list[StrokeSummary]
    pagination: Pagination


class SessionStatus(BaseModel):
    session_id: str
    availability: Literal["empty", "ready"]
    pending_operations: int = 0
    document: DocumentState | None = None


class SourceImage(BaseModel):
    model_config = ConfigDict(extra="allow", strict=True)
    name: str = Field(max_length=255)
    type: Literal["image/png", "image/jpeg"]
    data: str


class ProjectEnvelope(BaseModel):
    """Known v1 fields; unknown extensions remain literal JSON members."""

    model_config = ConfigDict(extra="allow", strict=True)
    format: Literal["trazo-studio"]
    version: Literal[1]
    source: SourceImage
    options: dict[str, Any]
    result: dict[str, Any] | None
    ui: dict[str, Any]
    editor: dict[str, Any] | None = None
    colorEditor: dict[str, Any] | None = None
    flatColor: dict[str, Any] | None = None
    videoExport: dict[str, Any] | None = None


class ProjectOpen(BaseModel):
    project: ProjectEnvelope


class ProjectSource(BaseModel):
    source: SourceImage


class ProjectBlank(BaseModel):
    width: int = Field(ge=1, le=30000)
    height: int = Field(ge=1, le=30000)


class StrokeWidthChange(BaseModel):
    expected: Expected
    stroke_ids: list[str] = Field(min_length=1, max_length=50000)
    width: float = Field(gt=0, le=1000)


class HistoryChange(BaseModel):
    expected: Expected


class ReferenceStatus(BaseModel):
    active: str | None = None
    archived: int = 0
    transition: dict[str, Any] | None = None


class ReferencePlan(BaseModel):
    action: Literal["archive", "preserve"]
    reason: str | None = None
    affected: dict[str, Any] | None = None
    activeReferenceId: str | None = None


class Receipt(BaseModel):
    operation: str
    status: Literal["applied", "unchanged"]
    changed: bool
    before: Identity
    after: Identity
    reference: ReferenceStatus | None = None


class MutationResult(BaseModel):
    session_id: str
    receipt: Receipt
    document: DocumentState


class ProjectExport(BaseModel):
    session_id: str
    identity: Identity
    bytes: int
    project: ProjectEnvelope


class Capability(BaseModel):
    operation: str
    method: str
    path: str
    request_schema: str | None
    response_schema: str | None
    path_parameters: list[str]
    query_parameters: list[str]
    modifies_document: bool
    requires_expected: bool


class CapabilityCatalog(BaseModel):
    name: str
    version: int
    operations: list[Capability]
    unavailable: list[str]
    story_transitions: dict[str, Any]


def _error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status, {"code": code, "message": message})


def _validate_source(source: dict[str, Any]) -> None:
    try:
        data = base64.b64decode(source["data"], validate=True)
        if not 0 < len(data) <= 12 * 1024 * 1024:
            raise ValueError("Invalid size")
        with Image.open(BytesIO(data)) as image:
            if image.format != {"image/png": "PNG", "image/jpeg": "JPEG"}.get(source["type"]):
                raise ValueError("Incorrect image type")
            if image.width * image.height > 64_000_000:
                raise ValueError("Invalid dimensions")
            image.verify()
    except (KeyError, TypeError, ValueError, SyntaxError, binascii.Error, OSError,
            UnidentifiedImageError, Image.DecompressionBombError) as exc:
        raise _error(422, "INVALID_SOURCE", "The source image is invalid.") from exc


def _execute(payload: dict[str, Any], *, worker_id: int | None = None, timeout: int | None = None) -> dict[str, Any]:
    from .worker_pool import project_request
    payload = project_request(payload)
    from .resource_transport import json_size
    serialized_size = json_size(payload)
    if payload.get("action") in {"open", "create_source"} and serialized_size > MAX_PROJECT_BYTES:
        raise _error(413, "PROJECT_TOO_LARGE", "The project exceeds the configured limit.")
    if serialized_size > MAX_RUNTIME_BYTES:
        raise _error(413, "SESSION_TOO_LARGE", "The serialized session exceeds the transport limit.")
    try:
        used = pool.call(payload, worker_id=worker_id,
                         timeout=timeout or (600 if payload.get("action") == "compaction_calculate" else 60))
    except WorkerFault as exc:
        status = 413 if exc.code in {"SESSION_TOO_LARGE", "RESULT_TOO_LARGE"} else 503
        raise _error(status, exc.code, str(exc)) from exc
    answer = used["answer"]
    if not answer.get("ok"):
        detail = answer.get("error") or {}
        code = str(detail.get("code", "INVALID_PROJECT"))
        conflicts = {"STALE_REVISION", "STALE_SOURCE", "STALE_SIMULATION", "MASK_NOT_CURRENT", "SOURCE_MISMATCH", "LAYER_STALE",
                     "PREPARATION_LIMIT", "REQUEST_CONFLICT", "SIMULATION_LIMIT", "SIMULATION_NOT_FOUND"}
        status = 404 if code == "PREPARATION_NOT_FOUND" else 409 if code in conflicts else 422 if code in {"INVALID_INPUT", "INVALID_PROJECT", "INVALID_RESULT", "MASK_TOO_LARGE"} else 400
        if str(payload.get("action", "")).startswith("story_"):
            if code == "FRAME_LIMIT": status = 422
            elif code == "PROJECT_TOO_LARGE": status = 413
        raise _error(status, code, str(detail.get("message", "Invalid operation.")))
    return {**answer, "_worker_id": used["worker_id"]}


def _get(session_id: str) -> dict[str, Any]:
    session = _sessions.get(session_id)
    if session is None:
        raise _error(404, "SESSION_NOT_FOUND", "The session does not exist or has expired.")
    if monotonic() - session["touched"] > SESSION_TTL_SECONDS:
        del _sessions[session_id]
        execution_api.cancel_session_jobs(session_id)
        raise _error(404, "SESSION_EXPIRED", "The session has expired.")
    session["touched"] = monotonic()
    return session


async def _run(session_id: str, payload: dict[str, Any], *, replace: bool = False) -> dict[str, Any]:
    with _lock:
        session = _get(session_id)
    async with session["lock"]:
        with _lock:
            session = _get(session_id)
            if not replace and session["state"] is None:
                raise _error(400, "NO_DOCUMENT", "The session does not contain a project.")
            if session["state"] is not None and not replace:
                payload["state"] = session["state"]
        answer = await run_in_threadpool(_execute, payload)
        with _lock:
            session = _get(session_id)
            if "state" in answer:
                session["state"] = answer["state"]
                session["generation"] += 1
        return answer["result"]


@router.get("/capabilities", response_model=CapabilityCatalog, responses=ERRORS)
def capabilities() -> CapabilityCatalog:
    operations = []
    modifiers = {"set_stroke_width", "undo", "redo", "configure_visual", "apply_organization", "apply_deletion", "apply_merge",
                 "apply_compaction", "apply_mask", "generate_from_mask", "apply_color", "configure_color"}
    replacements = {"open_project", "create_source_project", "create_blank_project", "close_session"}
    for route in router.routes:
        if not isinstance(route, APIRoute) or route.name == "capabilities":
            continue
        name = route.name
        request = route.body_field.field_info.annotation if route.body_field else None
        operations.append(Capability(operation=name, method=sorted(route.methods)[0], path=route.path,
                                     request_schema=getattr(request, "__name__", None),
                                     response_schema=getattr(route.response_model, "__name__", None)
                                         or ("dict" if str(route.endpoint.__annotations__.get("return", "")).startswith("dict[")
                                             else None),
                                     path_parameters=[p.name for p in route.dependant.path_params],
                                     query_parameters=[p.name for p in route.dependant.query_params],
                                     modifies_document=name in modifiers or name in replacements,
                                     requires_expected=name in modifiers or name in {"simulate_mask", "select_organization", "simulate_organization",
                                                                                      "simulate_deletion", "simulate_merge",
                                                                                      "calculate_compaction", "select_compaction_state",
                                                                                      "simulate_group_color", "simulate_transfer_color", "discard_color_simulation",
                                                                                      "select_color_simulation", "create_preparation", "evaluate_prepared",
                                                                                      "frame_prepared", "create_job", "export_preflight",
                                                                                      "create_export"}))
    from .story_api import story_transition_capabilities
    return CapabilityCatalog(name="trazostudio-document-runtime", version=1, operations=operations,
                             unavailable=["audio_export"], story_transitions=story_transition_capabilities())


@router.post("/sessions", response_model=SessionStatus, responses=ERRORS)
def create_session() -> SessionStatus:
    with _lock:
        now = monotonic()
        for key in list(_sessions):
            if now - _sessions[key]["touched"] > SESSION_TTL_SECONDS:
                del _sessions[key]
                execution_api.cancel_session_jobs(key)
        if len(_sessions) >= MAX_SESSIONS:
            raise _error(409, "SESSION_LIMIT", "The active session limit has been reached.")
        session_id = str(uuid4())
        _sessions[session_id] = {"touched": now, "state": None, "lock": asyncio.Lock(), "generation": 0}
        return SessionStatus(session_id=session_id, availability="empty")


@router.delete("/sessions/{session_id}", response_model=SessionStatus, responses=ERRORS)
async def close_session(session_id: str) -> SessionStatus:
    with _lock:
        _get(session_id)
        del _sessions[session_id]
    execution_api.cancel_session_jobs(session_id)
    await execution_api.release_session_preparations(session_id)
    return SessionStatus(session_id=session_id, availability="empty")


@router.post("/sessions/{session_id}/projects/open", response_model=SessionStatus, responses=ERRORS)
async def open_project(session_id: str, request: ProjectOpen) -> SessionStatus:
    project = request.project.model_dump(exclude_unset=True)
    _validate_source(project.get("source") or {})
    result = await _run(session_id, {"action": "open", "project": project}, replace=True)
    return SessionStatus(session_id=session_id, availability="ready", document=result)


@router.post("/sessions/{session_id}/projects/create-source", response_model=SessionStatus, responses=ERRORS)
async def create_source_project(session_id: str, request: ProjectSource) -> SessionStatus:
    _validate_source(request.source.model_dump())
    result = await _run(session_id, {"action": "create_source", "source": request.source.model_dump()}, replace=True)
    return SessionStatus(session_id=session_id, availability="ready", document=result)


@router.post("/sessions/{session_id}/projects/create-blank", response_model=SessionStatus, responses=ERRORS)
async def create_blank_project(session_id: str, request: ProjectBlank) -> SessionStatus:
    result = await _run(session_id, {"action": "create_blank", **request.model_dump()}, replace=True)
    return SessionStatus(session_id=session_id, availability="ready", document=result)


@router.get("/sessions/{session_id}/state", response_model=SessionStatus, responses=ERRORS)
async def session_state(session_id: str, offset: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=500)) -> SessionStatus:
    with _lock:
        session = _get(session_id)
        if session["state"] is None:
            return SessionStatus(session_id=session_id, availability="empty",
                                 pending_operations=execution_api.count_session_jobs(session_id))
    result = await _run(session_id, {"action": "inspect", "offset": offset, "limit": limit})
    return SessionStatus(session_id=session_id, availability="ready", document=result,
                         pending_operations=execution_api.count_session_jobs(session_id))


@router.get("/sessions/{session_id}/project", response_model=ProjectExport, response_model_exclude_unset=True, responses=ERRORS)
async def export_project(session_id: str) -> ProjectExport:
    result = await _run(session_id, {"action": "export"})
    return ProjectExport(session_id=session_id, **result)


@router.post("/sessions/{session_id}/strokes/width", response_model=MutationResult, responses=ERRORS)
async def set_stroke_width(session_id: str, request: StrokeWidthChange) -> MutationResult:
    result = await _run(session_id, {"action": "set_stroke_width", "expected": request.expected.model_dump(),
                                     "stroke_ids": request.stroke_ids, "width": request.width})
    return MutationResult(session_id=session_id, receipt=result["receipt"], document=result["summary"])


@router.post("/sessions/{session_id}/undo", response_model=MutationResult, responses=ERRORS)
async def undo(session_id: str, request: HistoryChange) -> MutationResult:
    result = await _run(session_id, {"action": "undo", "expected": request.expected.model_dump()})
    return MutationResult(session_id=session_id, receipt=result["receipt"], document=result["summary"])


@router.post("/sessions/{session_id}/redo", response_model=MutationResult, responses=ERRORS)
async def redo(session_id: str, request: HistoryChange) -> MutationResult:
    result = await _run(session_id, {"action": "redo", "expected": request.expected.model_dump()})
    return MutationResult(session_id=session_id, receipt=result["receipt"], document=result["summary"])


# Add H2.1 routes to the same router so /capabilities discovers their real schemas.
from . import organization_api, repair_api, compaction_api, mask_api, color_api, visual_api, execution_api, production_api  # noqa: E402,F401


@router.on_event("startup")
async def start_execution_maintenance() -> None:
    pool.start()
    execution_api.start_maintenance()


@router.on_event("shutdown")
async def close_workers() -> None:
    try:
        await execution_api.stop_maintenance()
    finally:
        try:
            await run_in_threadpool(pool.close)
        finally:
            with _lock:
                _sessions.clear()
