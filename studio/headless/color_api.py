"""Typed Headless access to Studio's existing color engines and document runtime."""
from __future__ import annotations

import base64
from hashlib import sha256
import json
from time import perf_counter
from typing import Any, Literal

from fastapi import Query, Response
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from .transport_contracts import (ColorOptionsResponse, ColorSimulations, ColorSimulation, ColorSelection,
                                  HASH_HEADER, IDENTITY_HEADERS, REGION_HEADERS, binary, documented)

from .mask_api import DiscardResult
from .api import ERRORS, Expected, Identity, SourceImage, _error, _run, router


class ColorRegionEdit(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    original: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    x: float = Field(ge=0)
    y: float = Field(ge=0)


class GroupColorSimulation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected: Expected
    inset: int = Field(default=0, ge=0, le=3)
    smooth: bool | None = None
    fill_under_ink: bool | None = None
    colors: dict[str, str] = Field(default_factory=dict)
    regions: list[ColorRegionEdit] = Field(default_factory=list, max_length=10000)


class TransferDecision(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    region_id: str = Field(pattern=r"^r\d{6}$")
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    status: Literal["confirmed", "locked"]


class TransferColorSimulation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected: Expected
    reference: SourceImage
    palette_size: int = Field(default=12, ge=2, le=32)
    reference_to_sketch: list[list[float]] | None = None
    barriers: list[list[tuple[float, float]]] = Field(default_factory=list, max_length=4096)
    decisions: list[TransferDecision] = Field(default_factory=list, max_length=65535)


class ApplyColor(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected: Expected
    simulation_id: str = Field(min_length=1, max_length=128)
    request_id: str = Field(min_length=1, max_length=128)


class ColorConfigurationChange(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected: Expected
    request_id: str = Field(min_length=1, max_length=128)
    color_format: Literal["png", "svg", "both"] | None = None
    fill_under_ink: bool | None = None
    smooth: bool | None = None
    shadows: bool | None = None
    shadow_strength: int | None = Field(default=None, ge=0, le=100)
    shadow_spacing: float | None = Field(default=None, ge=2, le=20)


class DiscardColor(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected: Expected


class SelectColor(DiscardColor):
    pass


class ColorReply(BaseModel):
    model_config = ConfigDict(extra="allow")
    identity: Identity
    kind: str | None = None
    simulation: dict[str, Any] | None = None
    receipt: dict[str, Any] | None = None
    layers: dict[str, Any] | None = None


@router.get("/color/options", response_model=None, responses=documented(ColorOptionsResponse))
def color_options() -> dict[str, Any]:
    return {"engines": {"groups": "studio.app._color_group_variants", "transfer": "svg_generator.flat_color",
                        "generation": "studio.app._convert", "editing": "ColorEditorCore/FlatColorWorkspace"},
            "group": {"requires": ["generated layers", "current extraction", "current Flat Color source"],
                      "inset_px": {"min": 0, "max": 3, "default": 0},
                      "smooth": {"values": [False, True], "default": "applied layer setting"},
                      "fill_under_ink": {"values": [False, True], "default": "applied layer setting"},
                      "colors": "#RRGGBB -> #RRGGBB", "region_coordinates": "document px",
                      "result": "actual and simplified SVG; accepted colorEditor; PNG visual evidence"},
            "transfer": {"requires": ["magenta structural ink", "master image", "PNG/JPEG reference"],
                         "palette_size": {"min": 2, "max": 32, "default": 12},
                         "reference_to_sketch": {"default": None, "type": "2x3 similarity transform"},
                         "barriers": {"default": [], "max": 4096, "coordinates": "document px"},
                         "decisions": {"values": ["confirmed", "locked"], "default": "official proposal"},
                         "reference": ["image/png", "image/jpeg"], "max_image_bytes": 12 * 1024 * 1024,
                         "result": "official proposal, fills PNG/SVG and edited composite PNG; accepted flatColor"},
            "regeneration": {"operation": "generate_from_mask", "requires": "current accepted mask",
                             "effect": "explicitly replace generated layers and extracted geometry/organization; preserve edited Flat Color source",
                             "background_policy": "preserve-disconnected-v1: exterior border flood or explicit source alpha; no foreground area cutoff",
                             "noise_limit": "isolated high-contrast marks are retained; size alone does not establish noise",
                             "existing_projects": "opening/exporting preserves stored layers; generation is explicit",
                             "diagnostics": "project.result.color_diagnostics.background; counts and first 128 component bounds in source px; CLI reports use colors.background"},
            "configuration": {"color_format": {"values": ["png", "svg", "both"], "default": "png"},
                              "fill_under_ink": {"values": [False, True], "default": True},
                              "smooth": {"values": [False, True], "default": False},
                              "shadows": {"values": [False, True], "default": False},
                              "shadow_strength": {"min": 0, "max": 100, "default": 65},
                              "shadow_spacing": {"min": 2, "max": 20, "default": 6}},
            "visual": {"mime": "image/png", "coordinates": "document px", "scale": [0.25, 4],
                       "views": ["master", "original", "simplified", "edited", "ink", "color", "composite",
                                 "reference", "region_map", "fills", "side", "curtain", "overlay", "differences"],
                       "transparency_background": ["transparent", "checker"]},
            "simulations_per_session": 4, "visual_pixels": 16_000_000,
            "experimental": ["transfer", "region_edits"]}


@router.get("/sessions/{session_id}/color", response_model=ColorReply, responses=ERRORS)
async def color_status(session_id: str) -> ColorReply:
    return ColorReply(**await _run(session_id, {"action": "color_status"}))


@router.post("/sessions/{session_id}/color/configuration", response_model=ColorReply, responses=ERRORS)
async def configure_color(session_id: str, request: ColorConfigurationChange) -> ColorReply:
    return ColorReply(**await _run(session_id, {"action": "color_configure", "body": request.model_dump(exclude_none=True)}))


def _check_expected(context: dict[str, Any], expected: Expected) -> None:
    if any(context["identity"][key] != getattr(expected, key) for key in ("document_id", "revision", "fingerprint")):
        raise _error(409, "STALE_REVISION", "El documento cambió antes del cálculo cromático.")
    if context["extractionStale"]:
        raise _error(409, "LAYER_STALE", "La máscara o la geometría cambiaron; genera las capas explícitamente.")


def _calculate_groups(context: dict[str, Any], request: GroupColorSimulation) -> dict[str, Any]:
    from studio.app import _color_group_variants
    source = context["processingSource"] or context["source"]
    options = context["resultOptions"] or {}
    started = perf_counter()
    result = _color_group_variants(base64.b64decode(source["data"]),
                                   request.fill_under_ink if request.fill_under_ink is not None else options.get("fill_under_ink", True),
                                   request.smooth if request.smooth is not None else options.get("smooth", False),
                                   request.inset, False, options.get("ink_mode", context["configuration"]["ink_mode"]),
                                   options.get("mask_edits", context["maskApplied"]),
                                   base64.b64decode(context["source"]["data"]) if source is not context["source"] else None,
                                   options.get("magenta_sensitivity", 50), options.get("neutral_sensitivity", 50),
                                   options.get("magenta_detector", "classic"), options.get("magenta_amplitude", 15.0),
                                   options.get("magenta_minimum", 20.0), options.get("magenta_luminance"))
    result["calculation_ms"] = round((perf_counter() - started) * 1000, 3)
    return result


@router.post("/sessions/{session_id}/color/groups/simulations", response_model=ColorReply, responses=ERRORS)
async def simulate_group_color(session_id: str, request: GroupColorSimulation) -> ColorReply:
    context = await _run(session_id, {"action": "color_context"})
    _check_expected(context, request.expected)
    if not context["hasResult"]:
        raise _error(409, "NO_LAYERS", "Genera las capas antes de analizar grupos de color.")
    try:
        result = await run_in_threadpool(_calculate_groups, context, request)
    except (ValueError, OSError) as exc:
        raise _error(422, "COLOR_CALCULATION_FAILED", str(exc)) from exc
    return ColorReply(**await _run(session_id, {"action": "color_register", "body": {
        "expected": request.expected.model_dump(), "kind": "groups", "computed": result,
        "configuration": request.model_dump(exclude={"expected"}),
        "sourceSha256": sha256(base64.b64decode((context["processingSource"] or context["source"])["data"])).hexdigest()}}))


def _calculate_transfer(context: dict[str, Any], request: TransferColorSimulation) -> dict[str, Any]:
    from studio.flat_color_api import _analyze, _manifest, _render, _render_manifest
    sketch = base64.b64decode(context["source"]["data"])
    reference = base64.b64decode(request.reference.data)
    if len(reference) > 12 * 1024 * 1024:
        raise ValueError("La referencia supera 12 MiB.")
    options = {"palette_size": request.palette_size, "reference_to_sketch": request.reference_to_sketch,
               "barriers": request.barriers}
    serialized = json.dumps(options, separators=(",", ":"))
    started = perf_counter()
    proposal = _manifest(_analyze(sketch, reference, serialized))
    defaults = {assignment["region_id"]: {"region_id": assignment["region_id"],
                "color": assignment["color"], "status": "locked" if assignment["color"] is None else "confirmed"}
                for assignment in proposal["assignments"]}
    for decision in request.decisions:
        if decision.region_id not in defaults:
            raise ValueError("La decisión no pertenece a la propuesta.")
        defaults[decision.region_id] = decision.model_dump()
    decisions = list(defaults.values())
    rendered = _render_manifest(_render(sketch, reference, serialized, json.dumps(decisions), proposal["proposal_hash"]))
    return {"proposal": proposal, "render": rendered, "options": options, "decisions": decisions,
            "calculation_ms": round((perf_counter() - started) * 1000, 3)}


@router.post("/sessions/{session_id}/color/transfer/simulations", response_model=ColorReply, responses=ERRORS)
async def simulate_transfer_color(session_id: str, request: TransferColorSimulation) -> ColorReply:
    context = await _run(session_id, {"action": "color_context"})
    _check_expected(context, request.expected)
    try:
        computed = await run_in_threadpool(_calculate_transfer, context, request)
    except (ValueError, OSError) as exc:
        raise _error(422, "COLOR_CALCULATION_FAILED", str(exc)) from exc
    return ColorReply(**await _run(session_id, {"action": "color_register", "body": {
        "expected": request.expected.model_dump(), "kind": "transfer", "computed": computed,
        "reference": request.reference.model_dump(),
        "sourceSha256": sha256(base64.b64decode(context["source"]["data"])).hexdigest()}}))


@router.get("/sessions/{session_id}/color/simulations", response_model=None, responses=documented(ColorSimulations))
async def list_color_simulations(session_id: str) -> dict[str, Any]:
    return await _run(session_id, {"action": "color_list"})


@router.get("/sessions/{session_id}/color/simulations/{simulation_id}", response_model=None, responses=documented(ColorSimulation))
async def get_color_simulation(session_id: str, simulation_id: str) -> dict[str, Any]:
    return await _run(session_id, {"action": "color_get", "body": {"simulationId": simulation_id}})


@router.post("/sessions/{session_id}/color/simulations/{simulation_id}/select", response_model=None, responses=documented(ColorSelection))
async def select_color_simulation(session_id: str, simulation_id: str, request: SelectColor) -> dict[str, Any]:
    return await _run(session_id, {"action": "color_select", "body": {
        "expected": request.expected.model_dump(), "simulationId": simulation_id}})


@router.delete("/sessions/{session_id}/color/simulations/{simulation_id}", response_model=None, responses=documented(DiscardResult))
async def discard_color_simulation(session_id: str, simulation_id: str, request: DiscardColor) -> dict[str, Any]:
    return await _run(session_id, {"action": "color_discard", "body": {
        "expected": request.expected.model_dump(), "simulationId": simulation_id}})


@router.post("/sessions/{session_id}/color/apply", response_model=ColorReply, responses=ERRORS)
async def apply_color(session_id: str, request: ApplyColor) -> ColorReply:
    return ColorReply(**await _run(session_id, {"action": "color_apply", "body": {
        "expected": request.expected.model_dump(), "simulationId": request.simulation_id,
        "requestId": request.request_id}}))


@router.get("/sessions/{session_id}/color/visual/{simulation_id}", response_class=Response,
            responses=binary(("image/png",), {**HASH_HEADER, **IDENTITY_HEADERS, **REGION_HEADERS,
                "X-Color-Configuration-SHA256": "Color settings fingerprint.",
                "X-Visual-Dimensions": "Output width x height in pixels."}))
async def color_visual(session_id: str, simulation_id: str,
                       view: Literal["master", "original", "simplified", "edited", "ink", "color", "composite",
                                     "reference", "region_map", "fills", "side", "curtain", "overlay", "differences"] = "composite",
                       x: int = 0, y: int = 0, width: int | None = None, height: int | None = None,
                       scale: float = Query(default=1, ge=.25, le=4), position: float = Query(default=.5, ge=0, le=1),
                       compare_with: str | None = None, checker: bool = False) -> Response:
    result = await _run(session_id, {"action": "color_visual", "body": {"simulationId": simulation_id,
                        "compareWith": compare_with, "view": view, "x": x, "y": y, "width": width, "height": height,
                        "scale": scale, "position": position, "checker": checker}})
    visual = result["visual"]
    return Response(base64.b64decode(visual["data"]), media_type="image/png", headers={
        "X-Content-SHA256": visual["sha256"], "X-Document-Id": result["identity"]["document_id"],
        "X-Document-Revision": str(result["identity"]["revision"]),
        "X-Document-Fingerprint": result["identity"]["fingerprint"], "X-Simulation-Id": result["simulationId"],
        "X-Color-Configuration-SHA256": result["configurationSha256"],
        "X-Visual-View": visual["view"], "X-Visual-Region": json.dumps(visual["region"]),
        "X-Visual-Scale": str(visual["scale"]), "X-Visual-Dimensions": f"{visual['width']}x{visual['height']}",
        "X-Canvas-Backend": visual["backend"],
        "X-Visual-Current": str(result["current"]).lower()})
