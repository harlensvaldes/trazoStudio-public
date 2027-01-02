"""Typed transport for Studio's progressive adaptive compaction facade."""

from __future__ import annotations

import base64
from hashlib import sha256
import json
import math
import re
from typing import Any, Literal
from urllib.parse import quote, unquote_to_bytes

from fastapi import Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from .transport_contracts import binary

from .api import ERRORS, Expected, Identity, ReferenceStatus, _error, _run, router


class CompactionReply(BaseModel):
    model_config = ConfigDict(extra="allow")
    status: str
    reason: str | None = None
    errors: list[dict[str, str]] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    expected: dict[str, Any] | None = None
    statistics: dict[str, Any] | None = None
    states: list[dict[str, Any]] | None = None
    reference: dict[str, Any] | None = None
    mask: dict[str, Any] | None = None
    calculationId: str | None = None
    historyEntries: int | None = None


class CompactionResult(BaseModel):
    session_id: str
    identity: Identity
    response: CompactionReply
    calculation_id: str | None = None
    reference: ReferenceStatus
    runtime: dict[str, Any] | None = None


class CalculateCompaction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected: Expected
    tolerance: float = Field(ge=0.1, le=2.0)
    scope: Literal["all", "selected", "lasso", "zone", "group", "pass"] = "all"
    stroke_ids: list[str] | None = Field(default=None, max_length=50000)
    zone_id: str | None = None
    group_id: str | None = None
    pass_id: str | None = None


class SelectCompaction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected: Expected
    calculation_id: str = Field(min_length=1, max_length=128)
    index: int = Field(ge=0)


class ApplyCompaction(SelectCompaction):
    request_id: str = Field(min_length=1, max_length=128)
    reference_id: str = Field(min_length=1, max_length=128)
    accept_warnings: bool = False


def _result(session_id: str, data: dict[str, Any], *, visuals: bool = False) -> CompactionResult:
    response = data["response"]
    if not visuals and isinstance(response.get("visuals"), dict):
        response = {**response, "visualKeys": list(response["visuals"]), "visuals": None}
    return CompactionResult(session_id=session_id, identity=data["identity"], response=response,
                            calculation_id=data.get("calculationId"), reference=data["reference"],
                            runtime=data.get("runtime"))


@router.get("/sessions/{session_id}/compaction/status", response_model=CompactionResult, responses=ERRORS)
async def compaction_status(session_id: str) -> CompactionResult:
    return _result(session_id, await _run(session_id, {"action": "compaction_status"}))


def _bound_port(http_request: Request) -> int | None:
    # ASGI server address comes from the listening socket, not Host or forwarded headers.
    server = http_request.scope.get("server")
    port = server[1] if server else None
    return port if isinstance(port, int) and 1 <= port <= 65535 else None


def _fitter_authorization(http_request: Request) -> str | None:
    """Forward the admitted local request credential only through the private worker pipe.

    Packaged local_boundary already rejects invalid/multiple Authorization headers.
    Never use a caller-provided URL, Host, forwarded host, query or body credential.
    A bare source/development server with no bearer preserves prior behavior.
    """
    bound = http_request.scope.get('server')
    if not bound or bound[0] != '127.0.0.1' or _bound_port(http_request) is None:
        return None
    credentials = http_request.headers.getlist('authorization')
    if len(credentials) != 1 or not re.fullmatch(r'Bearer [A-Za-z0-9_-]{1,80}', credentials[0]):
        return None
    return credentials[0]


@router.post("/sessions/{session_id}/compaction/calculate", response_model=CompactionResult, responses=ERRORS)
async def calculate_compaction(session_id: str, request: CalculateCompaction, http_request: Request) -> CompactionResult:
    body = {"expected": request.expected.model_dump(), "tolerance": request.tolerance,
            "scope": request.scope, "strokeIds": request.stroke_ids,
            "zoneId": request.zone_id, "groupId": request.group_id, "pass": request.pass_id}
    return _result(session_id, await _run(session_id, {"action": "compaction_calculate", "body": body, "selfPort": _bound_port(http_request),
                                                   "fitterAuthorization": _fitter_authorization(http_request)}))


@router.get("/sessions/{session_id}/compaction/states", response_model=CompactionResult, responses=ERRORS)
async def list_compaction_states(session_id: str) -> CompactionResult:
    return _result(session_id, await _run(session_id, {"action": "compaction_list"}))


@router.get("/sessions/{session_id}/compaction/states/{index}", response_model=CompactionResult, responses=ERRORS)
async def get_compaction_state(session_id: str, index: int, compare_with: int = Query(-1, ge=-1)) -> CompactionResult:
    return _result(session_id, await _run(session_id, {"action": "compaction_get",
                                                   "body": {"index": index, "compareWith": compare_with}}))


@router.get("/sessions/{session_id}/compaction/compare", response_model=CompactionResult, responses=ERRORS)
async def compare_compaction_states(session_id: str, from_index: int = Query(-1, ge=-1),
                                    to_index: int = Query(ge=0)) -> CompactionResult:
    return _result(session_id, await _run(session_id, {"action": "compaction_compare",
                                                   "body": {"fromIndex": from_index, "toIndex": to_index}}))


@router.post("/sessions/{session_id}/compaction/select", response_model=CompactionResult, responses=ERRORS)
async def select_compaction_state(session_id: str, request: SelectCompaction) -> CompactionResult:
    return _result(session_id, await _run(session_id, {"action": "compaction_select",
                                                   "body": {"expected": request.expected.model_dump(),
                                                            "calculationId": request.calculation_id,
                                                            "index": request.index}}))


@router.post("/sessions/{session_id}/compaction/apply", response_model=CompactionResult, responses=ERRORS)
async def apply_compaction(session_id: str, request: ApplyCompaction, http_request: Request) -> CompactionResult:
    return _result(session_id, await _run(session_id, {"action": "compaction_apply",
                                                   "selfPort": _bound_port(http_request),
                                                   "fitterAuthorization": _fitter_authorization(http_request),
                                                   "body": {"expected": request.expected.model_dump(),
                                                            "calculationId": request.calculation_id,
                                                            "index": request.index,
                                                            "referenceId": request.reference_id,
                                                            "requestId": request.request_id,
                                                            "acceptWarnings": request.accept_warnings}}))


VISUAL_VIEWS = Literal["original", "actual", "current", "proposal", "overlay", "nodes-original",
                       "nodes-current", "nodes-proposal", "mask", "differences", "newDifferences",
                       "color", "side", "curtain"]


def _asset(url: str) -> tuple[bytes, str]:
    if url.startswith("data:image/png;base64,"):
        return base64.b64decode(url.split(",", 1)[1], validate=True), "image/png"
    if url.startswith("data:image/svg+xml;charset=utf-8,"):
        return unquote_to_bytes(url.split(",", 1)[1]), "image/svg+xml"
    raise _error(422, "VISUAL_UNAVAILABLE", "The requested visual evidence is not available.")


def _svg_body(url: str) -> str:
    raw, mime = _asset(url)
    if mime != "image/svg+xml":
        raise _error(422, "VISUAL_UNAVAILABLE", "La capa oficial no es SVG.")
    svg = raw.decode("utf-8")
    start, end = svg.find(">"), svg.rfind("</svg>")
    if not svg.startswith("<svg ") or start < 0 or end <= start:
        raise _error(422, "VISUAL_UNAVAILABLE", "The official SVG layer is invalid.")
    return svg[start + 1:end]


@router.get("/sessions/{session_id}/compaction/visual",
            responses=binary(("image/svg+xml", "image/png"), {
                "X-Trazo-SHA256": "SHA-256 of exact response bytes.",
                "X-Trazo-Metadata": "Base64url JSON: document identity, calculation/reference, state, comparison, view, region, scale, dimensions, backend and digest."}),
            response_class=Response)
async def compaction_visual(session_id: str, view: VISUAL_VIEWS, calculation_id: str = Query(min_length=1, max_length=128),
                            index: int = Query(ge=0),
                            compare_with: int = Query(-1, ge=-1), position: float = Query(0.5, ge=0, le=1),
                            x: float | None = None, y: float | None = None,
                            width: float | None = None, height: float | None = None,
                            scale: float = Query(1, gt=0, le=4), show_color: bool = False,
                            show_nodes: bool = False,
                            diagnostic: Literal["none", "mask", "differences", "newDifferences"] = "none") -> Response:
    values = (x, y, width, height)
    if any(v is not None for v in values) and (any(v is None or not math.isfinite(v) for v in values)
                                              or width <= 0 or height <= 0):
        raise _error(422, "INVALID_REGION", "Specify a complete region with finite coordinates.")
    region = dict(zip(("x", "y", "width", "height"), values)) if all(v is not None for v in values) else None
    body = {"view": view, "calculationId": calculation_id, "index": index, "compareWith": compare_with,
            "fromIndex": compare_with, "toIndex": index, "position": position,
            "region": region, "showColor": show_color, "showNodes": show_nodes, "diagnostic": diagnostic}
    data = await _run(session_id, {"action": "compaction_visual", "body": body})
    result = data["response"]
    if result.get("status") != "ok":
        detail = (result.get("errors") or [{}])[0]
        raise _error(409, detail.get("code", "VISUAL_UNAVAILABLE"), detail.get("message", "No hay evidencia visual vigente."))
    visuals = result.get("visuals") or {}
    if view.startswith("nodes-"):
        url = (visuals.get("nodeLayers") or {}).get(view.split("-", 1)[1])
    elif view == "color":
        background, drawing = visuals.get("colorBackground"), visuals.get("proposal")
        if not background or not drawing:
            raise _error(422, "VISUAL_UNAVAILABLE", "The official color composition is missing.")
        dimensions = (await _run(session_id, {"action": "inspect", "offset": 0, "limit": 1}))["dimensions"]
        w, h = dimensions["width"], dimensions["height"]
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
               f'viewBox="0 0 {w} {h}">{_svg_body(background)}{_svg_body(drawing)}</svg>')
        url = "data:image/svg+xml;charset=utf-8," + quote(svg)
    elif view == "curtain":
        url = visuals.get("curtain")
    elif view == "side":
        left, right = visuals.get("current"), visuals.get("proposal")
        if not left or not right:
            raise _error(422, "VISUAL_UNAVAILABLE", "Faltan las dos vistas oficiales.")
        document = (await _run(session_id, {"action": "inspect", "offset": 0, "limit": 1}))["dimensions"]
        w, h = document["width"], document["height"]
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w*2}" height="{h}" '
               f'viewBox="0 0 {w*2} {h}"><g>{_svg_body(left)}</g>'
               f'<g transform="translate({w} 0)">{_svg_body(right)}</g></svg>')
        url = "data:image/svg+xml;charset=utf-8," + quote(svg)
    else:
        url = visuals.get(view)
    if not url:
        raise _error(422, "VISUAL_UNAVAILABLE", "The requested visual evidence is not available.")
    blob, mime = _asset(url)
    document = (await _run(session_id, {"action": "inspect", "offset": 0, "limit": 1}))["dimensions"]
    source_width = document["width"] * (2 if view == "side" else 1)
    source_height = document["height"]
    if region is not None and (x < 0 or y < 0 or x + width > source_width or y + height > source_height):
        raise _error(422, "INVALID_REGION", "The region extends beyond the canvas.")
    if region is None:
        region = {"x": 0, "y": 0, "width": source_width, "height": source_height}
    if view == "curtain":
        source_width, source_height = region["width"], region["height"]
    if (view != "curtain" and (x is not None or scale != 1)) or (view == "curtain" and scale != 1):
        # Crop and scale the official image without refitting or raster comparison.
        rx, ry = (0, 0) if view == "curtain" else (region["x"], region["y"])
        rw, rh = region["width"], region["height"]
        if mime == "image/svg+xml":
            layer = _svg_body(url)
            if view == "curtain":
                layer = f'<g transform="translate({-region["x"]:g} {-region["y"]:g})">{layer}</g>'
        else:
            layer = (f'<image href="{url}" x="0" y="0" '
                     f'width="{source_width:g}" height="{source_height:g}"/>')
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{rw*scale:g}" height="{rh*scale:g}" '
               f'viewBox="{rx:g} {ry:g} {rw:g} {rh:g}">{layer}</svg>')
        blob, mime = svg.encode(), "image/svg+xml"
    metadata = {"document_id": data["identity"]["document_id"], "revision": data["identity"]["revision"],
                "document_fingerprint": data["identity"]["fingerprint"], "calculation_id": data.get("calculationId"),
                "reference_id": data["reference"]["active"], "state": index,
                "compare_with": compare_with, "view": view, "region": region, "scale": scale,
                "source_dimensions": {"width": document["width"], "height": document["height"]},
                "output_dimensions": {"width": region["width"] * scale, "height": region["height"] * scale},
                "parameters": {"position": position if view == "curtain" else None,
                               "show_color": show_color, "show_nodes": show_nodes, "diagnostic": diagnostic},
                "layers": [view, *([diagnostic] if diagnostic != "none" else []),
                           *(["color"] if show_color else []), *(["nodes"] if show_nodes else [])],
                "backend": "Studio structured-compaction; Canvas 2D via @napi-rs/canvas", "sha256": sha256(blob).hexdigest()}
    headers = {"X-Trazo-SHA256": metadata["sha256"],
               "X-Trazo-Metadata": base64.urlsafe_b64encode(json.dumps(metadata, separators=(",", ":")).encode()).decode()}
    return Response(content=blob, media_type=mime, headers=headers)
