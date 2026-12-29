"""Typed, browser-free access to Studio's temporal model and frame renderer."""

from __future__ import annotations

import base64
from typing import Any, Literal, get_args

from fastapi import Response
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .transport_contracts import (
    OTHER_HEAVY_HEADERS, TIMELINE_HEADERS, TimelineEvaluation, TimelineSequence, VisualOptionsResponse,
    binary, documented,
)

from .api import ERRORS, Expected, Identity, _run, router


HandAsset = Literal["A", "B", "C", "D"]


class PlaybackSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    hand_asset: HandAsset | None = None
    hand_motion: Literal["CLASSIC", "NATURAL-LITE"] | None = None
    microstrokes: Literal["draw", "reveal"] | None = None
    intro_enabled: bool | None = None
    intro_duration_ms: int | None = Field(default=None, ge=100, le=3000)
    color_duration_ms: int | None = Field(default=None, ge=0, le=60000)
    final_hold_ms: int | None = Field(default=None, ge=0, le=3600000)
    hand: bool | None = None
    hand_size: float | None = Field(default=None, gt=0, le=400)


class VideoSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    width: int | None = Field(default=None, ge=2, le=4096, multiple_of=2)
    height: int | None = Field(default=None, ge=2, le=4096, multiple_of=2)
    fps: Literal[24, 25, 30, 60] | None = None
    duration: float | None = Field(default=None, ge=1, le=3600)
    crf: int | None = Field(default=None, ge=0, le=51)
    background: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    hand: bool | None = None
    hand_size: float | None = Field(default=None, gt=0, le=400)
    intro_enabled: bool | None = None
    intro_duration_ms: int | None = Field(default=None, ge=100, le=3000)
    color_duration_ms: int | None = Field(default=None, ge=0, le=60000)
    final_hold_ms: int | None = Field(default=None, ge=0, le=3600000)


class VisualConfigurationChange(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected: Expected
    request_id: str = Field(min_length=1, max_length=128)
    playback: PlaybackSettings | None = None
    video: VideoSettings | None = None


class VisualView(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected: Expected
    hand_asset: HandAsset | None = None
    hand_motion: Literal["CLASSIC", "NATURAL-LITE"] | None = None
    profile: Literal["video", "playback"] = "video"
    rate: Literal[1, 2, 3, 5] = 1
    drawing_duration_ms: int | None = Field(default=None, ge=1000, le=3600000)
    fps: Literal[24, 25, 30, 60] | None = None
    width: int | None = Field(default=None, ge=1, le=4096)
    height: int | None = Field(default=None, ge=1, le=4096)
    background: str | None = Field(default=None, pattern=r"^(#[0-9a-fA-F]{6}|transparent)$")
    hand: bool | None = None
    hand_size: float | None = Field(default=None, gt=0, le=400)

    @model_validator(mode="after")
    def profile_parameters(self):
        if self.profile == "video" and (self.rate != 1 or self.drawing_duration_ms is not None):
            raise ValueError("El perfil de video usa la duracion persistida y velocidad 1x.")
        return self


class VisualSequenceRequest(VisualView):
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=100, ge=1, le=500)


class VisualPointRequest(VisualView):
    time_ms: float | None = Field(default=None, ge=0)
    frame_index: int | None = Field(default=None, ge=0)
    include_fractions: bool = False

    @model_validator(mode="after")
    def one_coordinate(self):
        if (self.time_ms is None) == (self.frame_index is None):
            raise ValueError("Indica exactamente time_ms o frame_index.")
        return self


class VisualFrameRequest(VisualPointRequest):
    region: list[int] | None = Field(default=None, min_length=4, max_length=4)


class VisualSamplesRequest(VisualView):
    width: int = Field(ge=1, le=640)
    height: int = Field(ge=1, le=640)
    times_ms: list[float] | None = Field(default=None, min_length=1, max_length=8)
    frame_indices: list[int] | None = Field(default=None, min_length=1, max_length=8)

    @model_validator(mode="after")
    def bounded(self):
        if (self.times_ms is None) == (self.frame_indices is None):
            raise ValueError("Indica exactamente tiempos o indices de fotograma.")
        if self.width * self.height * len(self.times_ms or self.frame_indices) > 2_000_000:
            raise ValueError("El lote supera dos millones de pixeles.")
        return self


class VisualReply(BaseModel):
    model_config = ConfigDict(extra="allow")
    identity: Identity
    configuration: dict[str, Any] | None = None
    availability: dict[str, Any] | None = None
    receipt: dict[str, Any] | None = None
    plan: dict[str, Any] | None = None
    evaluation: dict[str, Any] | None = None
    strokes: list[dict[str, Any]] | None = None


class VisualSamplesReply(BaseModel):
    identity: Identity
    configuration: dict[str, Any]
    plan: dict[str, Any]
    frames: list[dict[str, Any]]
    backend: Literal["@napi-rs/canvas"]
    runtime: dict[str, float]


def _view(request: VisualView) -> dict[str, Any]:
    values = request.model_dump(exclude_none=True)
    names = {"hand_asset": "handAsset", "hand_motion": "handMotion", "drawing_duration_ms": "drawingDurationMs", "hand_size": "handSize",
             "time_ms": "timeMs", "frame_index": "frameIndex", "include_fractions": "includeFractions"}
    return {names.get(key, key): value for key, value in values.items()}


def _video(request: VideoSettings) -> dict[str, Any]:
    names = {"hand_size": "handSize", "intro_enabled": "introEnabled",
             "intro_duration_ms": "introDuration", "color_duration_ms": "colorDuration",
             "final_hold_ms": "finalHold"}
    return {names.get(key, key): value for key, value in request.model_dump(exclude_none=True).items()}


@router.get("/visual/options", response_model=None, responses=documented(VisualOptionsResponse))
def visual_options() -> dict[str, Any]:
    return {"clock": "AnimationTimeline.evaluate/schedule", "renderer": "AnimationRenderer.createCanvas",
            "backend": "@napi-rs/canvas", "document": "EditorDocument", "profiles": ["video", "playback"],
            "fps": [24, 25, 30, 60], "rate": [1, 2, 3, 5], "microstrokes": ["draw", "reveal"],
            "coordinates": ["time_ms", "frame_index"], "output": "image/png",
            "frame_region": "[x, y, width, height] in output pixels", "max_side": 4096,
            "max_pixels": 16777216, "default_fps": 30,
            "video_presets_long_edge_px": {"HD": 1280, "Full HD": 1920, "QHD": 2560, "4K UHD": 3840},
            "custom_resolution": "width and height in output pixels",
            "samples": {"max_frames": 8, "max_side": 640, "max_total_pixels": 2_000_000},
            "new_project_timing_ms": {"intro": 500, "color": 500, "final_hold": 2000},
            "legacy_timing_ms": {"intro": 0, "color": 500, "final_hold": 0},
            "hand": {"orientation": "fixed", "orientation_by_mode": {"CLASSIC": "fixed", "NATURAL-LITE": "adaptive"}, "resource": "studio/static/drawing-hand.png"},
            "hand_asset": {"values": list(get_args(HandAsset)), "default": "D", "persist": "playback.hand_asset",
                           "override": "hand_asset", "recommended_doodle": "B", "use": "PUBLIC_SOURCE"},
            "hand_motion": {"modes": ["CLASSIC", "NATURAL-LITE"], "default": "CLASSIC",
                            "persist": "playback.hand_motion", "override": "hand_motion",
                            "states": ["HIDDEN", "DRAWING", "PEN_UP", "TRAVEL", "PEN_DOWN"]},
            "transitions": ["instant", "travel"], "experimental": [],
            "animation_export": "/api/headless/exports/options"}


@router.get("/sessions/{session_id}/visual", response_model=VisualReply, responses=ERRORS)
async def visual_status(session_id: str) -> VisualReply:
    return VisualReply(**await _run(session_id, {"action": "visual_status"}))


@router.post("/sessions/{session_id}/visual/configuration", response_model=VisualReply, responses=ERRORS)
async def configure_visual(session_id: str, request: VisualConfigurationChange) -> VisualReply:
    body = {"expected": request.expected.model_dump(), "request_id": request.request_id}
    if request.playback is not None:
        body["playback"] = request.playback.model_dump(exclude_none=True)
    if request.video is not None:
        body["video"] = _video(request.video)
    return VisualReply(**await _run(session_id, {"action": "visual_configure", "body": body}))


@router.post("/sessions/{session_id}/visual/sequence", response_model=VisualReply, responses=documented(TimelineSequence))
async def visual_sequence(session_id: str, request: VisualSequenceRequest) -> VisualReply:
    return VisualReply(**await _run(session_id, {"action": "visual_sequence", "body": _view(request)}))


@router.post("/sessions/{session_id}/visual/evaluate", response_model=VisualReply, responses=documented(TimelineEvaluation))
async def visual_evaluate(session_id: str, request: VisualPointRequest) -> VisualReply:
    return VisualReply(**await _run(session_id, {"action": "visual_evaluate", "body": _view(request)}))


@router.post("/sessions/{session_id}/visual/frame", response_class=Response,
             responses=binary(("image/png",), {**TIMELINE_HEADERS, **OTHER_HEAVY_HEADERS}))
async def visual_frame(session_id: str, request: VisualFrameRequest) -> Response:
    answer = await _run(session_id, {"action": "visual_frame", "body": _view(request)})
    evaluation = answer["evaluation"]
    return Response(base64.b64decode(answer["data"]), media_type="image/png", headers={
        "X-Document-Id": answer["identity"]["document_id"],
        "X-Document-Revision": str(answer["identity"]["revision"]),
        "X-Document-Fingerprint": answer["identity"]["fingerprint"],
        "X-Visual-Configuration-Id": evaluation["configurationId"],
        "X-Visual-Frame-Index": str(evaluation["frameIndex"]),
        "X-Visual-Time-Ms": str(evaluation["effectiveTimeMs"]),
        "X-Visual-Phase": evaluation["phase"],
        "X-Visual-Width": str(answer["width"]), "X-Visual-Height": str(answer["height"]),
        "X-Visual-Sha256": answer["sha256"], "X-Visual-Backend": answer["backend"],
        "X-Visual-Render-Ms": str(round(answer["renderMs"], 3)),
        "X-Visual-Compile-Ms": str(round(answer["runtime"]["compileMs"], 3)),
        "X-Visual-Hand-Sha256": answer["resource"]["handSha256"],
        "X-Visual-Rss-Bytes": str(answer["memory"]["rssBytes"]),
    })


@router.post("/sessions/{session_id}/visual/samples", response_model=VisualSamplesReply, responses=ERRORS)
async def visual_samples(session_id: str, request: VisualSamplesRequest) -> VisualSamplesReply:
    values = _view(request)
    if request.times_ms is not None:
        values["timesMs"] = values.pop("times_ms")
    else:
        values["frameIndices"] = values.pop("frame_indices")
    return VisualSamplesReply(**await _run(session_id, {"action": "visual_samples", "body": values}))
