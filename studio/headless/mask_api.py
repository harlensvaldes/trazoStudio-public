"""Typed Headless bridge to Studio's official mask detector and extraction pipeline."""

from __future__ import annotations

import base64
from hashlib import sha256
import json
import math
from time import perf_counter
from typing import Any, Literal
from xml.etree import ElementTree

from fastapi import Query, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.concurrency import run_in_threadpool

from svg_generator.models import TraceOptions
from svg_generator.ink_risk import broad_ink_risk
from .transport_contracts import HASH_HEADER, REGION_HEADERS, binary

from .api import ERRORS, Expected, Identity, _error, _run, router


class MaskConfiguration(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    threshold: int | None = Field(default=None, ge=0, le=255)
    ink_mode: Literal["all", "neutral", "magenta"] = "neutral"
    magenta_sensitivity: int = Field(default=50, ge=0, le=100)
    neutral_sensitivity: int = Field(default=50, ge=0, le=100)
    magenta_detector: Literal["classic", "v2"] = "classic"
    magenta_amplitude: float = Field(default=15.0, ge=0, le=60)
    magenta_minimum: float = Field(default=20.0, ge=0, le=255)
    magenta_luminance: float | None = Field(default=None, ge=0, le=255)
    preprocessing: Literal["none", "hysteresis", "components", "sauvola", "median", "closing", "aligned_gaps", "ridge"] = "none"
    suppress_dark_texture: bool = False
    pupils: Literal["trace", "circles"] = "trace"


class MaskEdit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["add", "remove"]
    size: float = Field(ge=1, le=256)
    points: list[tuple[float, float]] = Field(min_length=1, max_length=200000)

    @field_validator("size", mode="before")
    @classmethod
    def exact_size(cls, value):
        if type(value) not in (int, float) or not math.isfinite(value):
            raise ValueError("Brush size must be a finite number.")
        return value

    @field_validator("points", mode="before")
    @classmethod
    def exact_points(cls, value):
        if (not isinstance(value, list) or not value or len(value) > 200000 or
                any(not isinstance(point, list) or len(point) != 2 or
                    any(type(coordinate) not in (int, float) or not math.isfinite(coordinate)
                        for coordinate in point) for point in value)):
            raise ValueError("Points must be pairs of finite numeric coordinates.")
        return value


class SimulateMask(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected: Expected
    configuration: MaskConfiguration | None = None
    edits: list[MaskEdit] | None = Field(default=None, max_length=2000)


class ApplyMask(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected: Expected
    simulation_id: str = Field(min_length=1, max_length=128)
    request_id: str = Field(min_length=1, max_length=128)


class GenerateFromMask(ApplyMask):
    pass


class MaskReply(BaseModel):
    model_config = ConfigDict(extra="allow")
    identity: Identity
    configuration: dict[str, Any] | None = None
    edits: list[dict[str, Any]] | None = None
    simulation: dict[str, Any] | None = None
    accepted: dict[str, Any] | None = None
    extraction: dict[str, Any] | None = None
    reference: dict[str, Any] | None = None
    receipt: dict[str, Any] | None = None
    paths: int | None = None
    impact: dict[str, Any] | None = None
    timings: dict[str, Any] | None = None


class MaskSimulationList(BaseModel):
    identity: Identity
    simulations: list[dict[str, Any]]


class DiscardMaskSimulation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected: Expected


class DiscardResult(BaseModel):
    identity: Identity
    discarded: str
    remaining: list[str]


class MaskOptions(BaseModel):
    configuration_schema: str
    correction_schema: str
    stable: dict[str, Any]
    experimental: dict[str, Any]
    limits: dict[str, Any]


@router.get("/mask/options", response_model=MaskOptions, responses=ERRORS)
def mask_options() -> MaskOptions:
    return MaskOptions(configuration_schema="MaskConfiguration", correction_schema="MaskEdit",
                       stable={"ink_mode": ["all", "neutral", "magenta"], "threshold": [0, 255, None],
                               "sensitivity": [0, 100], "pupils": ["trace", "circles"], "preprocessing": ["none"]},
                       experimental={"magenta_detector": ["classic", "v2"], "magenta_amplitude": [0, 60],
                                     "magenta_minimum": [0, 255], "magenta_luminance": [0, 255, None],
                                     "preprocessing_methods": ["hysteresis", "components", "sauvola", "median", "closing", "aligned_gaps", "ridge"],
                                     "suppress_dark_texture": [False, True]},
                       limits={"edits": 2000, "points": 200000, "brush_px": [1, 256],
                               "simulations_per_session": 4, "visual_pixels": 16000000})


@router.get("/sessions/{session_id}/mask", response_model=MaskReply, responses=ERRORS)
async def mask_status(session_id: str) -> MaskReply:
    return MaskReply(**await _run(session_id, {"action": "mask_status"}))


def _calculate(source: bytes, config: dict[str, Any], edits: list[dict[str, Any]], ink_source: bytes | None):
    from studio.app import _available_masks, _prepare_tracing_image, _processing_image
    started = perf_counter()
    options = TraceOptions(**config)
    prepared = _processing_image(source, options, ink_source, allow_empty=True)
    prepared_ms = round((perf_counter() - started) * 1000, 3)
    tracing, _, _, _ = _prepare_tracing_image(prepared, options, edits, allow_empty=True)
    masks = _available_masks(prepared, tracing, options,
                             None if config["ink_mode"] == "magenta" else prepared.threshold, edits)
    return {"masks": masks, "dimensions": {"width": prepared.width, "height": prepared.height},
            "diagnostics": {"ink_pixels": int(tracing.mask.sum()),
                            "ink_fraction": round(float(tracing.mask.mean()), 8),
                            "threshold_used": None if config["ink_mode"] == "magenta" else prepared.threshold,
                            "artistic_validation": "NOT_VERIFIED", "ink_risk": broad_ink_risk(prepared)},
            "timings": {"detection_ms": prepared_ms, "total_ms": round((perf_counter() - started) * 1000, 3)}}


@router.post("/sessions/{session_id}/mask/simulations", response_model=MaskReply, responses=ERRORS)
async def simulate_mask(session_id: str, request: SimulateMask) -> MaskReply:
    context = await _run(session_id, {"action": "mask_context"})
    if context["identity"]["document_id"] != request.expected.document_id or context["identity"]["revision"] != request.expected.revision or context["identity"]["fingerprint"] != request.expected.fingerprint:
        raise _error(409, "STALE_REVISION", "The document identity changed before simulation.")
    config = MaskConfiguration.model_validate(context["configuration"])
    if request.configuration is not None:
        config = config.model_copy(update=request.configuration.model_dump(exclude_unset=True))
    config_dict = config.model_dump()
    edits = [edit.model_dump(mode="json") for edit in request.edits] if request.edits is not None else context["edits"]
    try:
        computed = await run_in_threadpool(_calculate, base64.b64decode(context["sourceData"]), config_dict, edits,
                                           base64.b64decode(context["inkSource"]["data"]) if context["inkSource"] else None)
    except (ValueError, OSError) as exc:
        raise _error(422, "MASK_INVALID", str(exc)) from exc
    result = await _run(session_id, {"action": "mask_register", "body": {"expected": request.expected.model_dump(),
                        "sourceSha256": sha256(base64.b64decode(context["sourceData"])).hexdigest(),
                        "configuration": config_dict, "edits": edits, **computed}})
    return MaskReply(**result)


@router.get("/sessions/{session_id}/mask/simulations", response_model=MaskSimulationList, responses=ERRORS)
async def list_mask_simulations(session_id: str) -> MaskSimulationList:
    return MaskSimulationList(**await _run(session_id, {"action": "mask_list"}))


@router.delete("/sessions/{session_id}/mask/simulations/{simulation_id}", response_model=DiscardResult, responses=ERRORS)
async def discard_mask_simulation(session_id: str, simulation_id: str, request: DiscardMaskSimulation) -> DiscardResult:
    return DiscardResult(**await _run(session_id, {"action": "mask_discard", "body": {
        "expected": request.expected.model_dump(), "simulationId": simulation_id}}))


@router.get("/sessions/{session_id}/mask/visual/{simulation_id}", response_class=Response,
            responses=binary(("image/png",), {**HASH_HEADER, **REGION_HEADERS,
                "X-Document-Revision": "Source document revision.", "X-Source-SHA256": "Master source SHA-256."}))
async def mask_visual(session_id: str, simulation_id: str,
                      view: Literal["master", "detector", "effective", "overlay", "side", "curtain", "differences", "edits-added", "edits-removed"] = "effective",
                      x: int = 0, y: int = 0, width: int | None = None, height: int | None = None,
                      scale: float = Query(default=1, ge=0.25, le=4), position: float = Query(default=0.5, ge=0, le=1),
                      compare_with: str | None = None) -> Response:
    result = await _run(session_id, {"action": "mask_visual", "body": {"simulationId": simulation_id,
                        "compareWith": compare_with, "view": view,
                        "x": x, "y": y, "width": width, "height": height,
                        "scale": scale, "position": position}})
    visual = result["visual"]
    return Response(base64.b64decode(visual["data"]), media_type=visual["mime"], headers={
        "X-Content-SHA256": visual["sha256"], "X-Document-Revision": str(result["identity"]["revision"]),
        "X-Source-SHA256": result["sourceSha256"], "X-Canvas-Backend": visual["backend"],
        "X-Simulation-Id": result["simulationId"], "X-Visual-View": visual["view"],
        "X-Visual-Region": json.dumps(visual["region"]), "X-Visual-Scale": str(visual["scale"]),
        "X-Visual-Current": str(result["current"]).lower()})


@router.post("/sessions/{session_id}/mask/apply", response_model=MaskReply, responses=ERRORS)
async def apply_mask(session_id: str, request: ApplyMask) -> MaskReply:
    return MaskReply(**await _run(session_id, {"action": "mask_apply", "body": {
        "expected": request.expected.model_dump(), "simulationId": request.simulation_id, "requestId": request.request_id}}))


def _strokes(result: dict[str, Any]) -> list[dict[str, Any]]:
    xml = base64.b64decode(result["files"]["trazos.svg"]["data"])
    root = ElementTree.fromstring(xml)
    paths = []
    for path in root.iter():
        if path.tag.rsplit("}", 1)[-1] != "path":
            continue
        paths.append({"id": path.get("id"), "d": path.get("d"), "width": path.get("stroke-width"),
                      "color": path.get("stroke"), "outer": path.get("data-outline") == "outer"})
    return paths


def _generate(context: dict[str, Any]) -> dict[str, Any]:
    from studio.app import _convert
    config = context["configuration"]
    options = context["projectOptions"]
    def numeric(key: str, fallback: float) -> float:
        value = options.get(key, fallback)
        return fallback if value in (None, "") else float(value)
    def optional(key: str) -> float | None:
        value = options.get(key)
        return None if value in (None, "") else float(value)
    processing = context.get("processingSource")
    return _convert(base64.b64decode(processing["data"] if processing else context["sourceData"]), config["threshold"], optional("stroke-width"), config["pupils"],
                    bool(options.get("shadows", False)), numeric("strength", 65) / 100, numeric("spacing", 6),
                    numeric("simplify", 3), ink_mode=config["ink_mode"], outer_width=optional("outer-width"),
                    filename=context["source"]["name"], color_format=options.get("color-format", "png"),
                    suppress_dark_texture=config["suppress_dark_texture"], preprocessing=config["preprocessing"],
                    min_path_length=numeric("min-path-length", 0), stroke_order=options.get("stroke-order", "proximity"),
                    color_fill_under_ink=bool(options.get("color-fill-under-ink", True)),
                    color_smooth=bool(options.get("color-smooth", False)), mask_edits=context["edits"],
                    ink_source=base64.b64decode(context["sourceData"]) if processing else
                    base64.b64decode(context["inkSource"]["data"]) if context["inkSource"] else None,
                    magenta_sensitivity=config["magenta_sensitivity"], neutral_sensitivity=config["neutral_sensitivity"],
                    magenta_detector=config["magenta_detector"], magenta_amplitude=config["magenta_amplitude"],
                    magenta_minimum=config["magenta_minimum"], magenta_luminance=config["magenta_luminance"],
                    vector_algorithm=options.get("vector-algorithm", "classic"), adaptive_tolerance=numeric("adaptive-tolerance", 0.6))


@router.post("/sessions/{session_id}/mask/generate", response_model=MaskReply, responses=ERRORS)
async def generate_from_mask(session_id: str, request: GenerateFromMask) -> MaskReply:
    context = await _run(session_id, {"action": "mask_context"})
    preflight = await _run(session_id, {"action": "mask_generation_preflight", "body": {
        "expected": request.expected.model_dump(), "requestId": request.request_id,
        "simulationId": request.simulation_id, "options": context["projectOptions"]}})
    if preflight["replayed"]:
        return MaskReply(**preflight["response"])
    try:
        result = await run_in_threadpool(_generate, context)
        strokes = _strokes(result)
    except (ValueError, OSError, ElementTree.ParseError) as exc:
        raise _error(422, "GENERATION_FAILED", str(exc)) from exc
    generated = await _run(session_id, {"action": "mask_generate", "body": {"expected": request.expected.model_dump(),
                           "requestId": request.request_id, "simulationId": request.simulation_id,
                           "options": context["projectOptions"], "result": result, "strokes": strokes}})
    return MaskReply(**generated)
