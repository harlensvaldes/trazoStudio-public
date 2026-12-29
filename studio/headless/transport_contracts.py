"""Schemas for existing wire payloads, used for OpenAPI documentation only.

Do not coerce/re-serialize legacy responses to these models. The runtime
remains the authority, and HTTP contract tests validate observed payloads.
"""
from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field

from .api import ERRORS, Identity


class OpenPayload(BaseModel):
    # The supported fields below are an interoperable envelope. Project
    # extensions and engine diagnostics can have more fields.
    model_config = ConfigDict(extra="allow")


class ColorSimulationSummary(OpenPayload):
    id: str
    kind: Literal["groups", "transfer"]
    current: bool
    calculationMs: float


class ColorSimulationDetail(ColorSimulationSummary):
    expected: dict[str, Any]
    configuration: dict[str, Any]
    palette: list[Any] | dict[str, Any] | None = None
    proposal: dict[str, Any] | None = None


class ColorSimulations(OpenPayload):
    identity: Identity
    simulations: list[ColorSimulationSummary]


class ColorSimulation(OpenPayload):
    identity: Identity
    simulation: ColorSimulationDetail


class ColorSelection(OpenPayload):
    identity: Identity
    selected: str


class ColorOptionsResponse(OpenPayload):
    engines: dict[str, str]
    group: dict[str, Any]
    transfer: dict[str, Any]
    regeneration: dict[str, Any] = Field(description="Explicit generation replaces layers and extracted geometry/organization. Exterior background detection preserves disconnected foreground regardless of area; stored projects are not regenerated on open. See color/options for policy and noise limits.")
    configuration: dict[str, Any]
    visual: dict[str, Any]
    simulations_per_session: int
    visual_pixels: int
    experimental: list[str]


class VisualOptionsResponse(OpenPayload):
    hand_asset: dict[str, Any]
    hand_motion: dict[str, Any]
    clock: str
    renderer: str
    backend: str
    document: str
    profiles: list[str]
    fps: list[int]
    rate: list[int]
    coordinates: list[str]
    output: str
    max_side: int
    max_pixels: int
    default_fps: int
    samples: dict[str, int]


class ExecutionOptionsResponse(OpenPayload):
    worker_pool: dict[str, Any]
    authority: str
    limits: dict[str, int]
    states: list[str]
    jobs: list[str]
    restart_persistence: bool
    cancellation: str


class ExportOptionsResponse(OpenPayload):
    formats: dict[str, Any]
    document_mutation: bool
    snapshot: bool
    restart_persistence: bool
    result_ttl_seconds: int
    max_production_frames: int
    max_production_seconds: int
    max_output_bytes: int
    max_artifact_storage_bytes: int
    download: str
    experimental: list[str]


class TimelinePlan(OpenPayload):
    fps: int
    count: int
    requestedDurationMs: float
    encodedDurationMs: float
    quantizationErrorMs: float


class FrameEvaluation(OpenPayload):
    handAsset: str
    handMotion: str
    motion: dict[str, Any] | None = None
    inkProgress: float | None = None
    configurationId: str
    requestedTimeMs: float | None
    effectiveTimeMs: float
    frameIndex: int
    ptsMs: float | None
    phase: str
    elapsedMs: float
    totalDurationMs: float
    progress: float
    drawingProgress: float
    colorProgress: float
    completed: list[str]
    revealedMicrostrokes: list[str]
    active: dict[str, Any] | None
    hand: dict[str, Any] | None
    transition: dict[str, Any]
    fractions: dict[str, float] | None = None


class SequenceStroke(OpenPayload):
    index: int
    id: str
    zone: str | None
    group: str | None
    pass_: str = Field(alias="pass")
    lengthPx: float
    weightPx: float
    microReveal: bool
    startMs: float
    endMs: float
    drawingProgressStart: float
    drawingProgressEnd: float
    transition: dict[str, Any]


class TimelineEvaluation(OpenPayload):
    identity: Identity
    plan: TimelinePlan
    evaluation: FrameEvaluation


class TimelineSequence(OpenPayload):
    identity: Identity
    configurationId: str
    plan: TimelinePlan
    timing: dict[str, Any]
    orderPolicy: str
    events: list[dict[str, Any]]
    pagination: dict[str, int]
    strokes: list[SequenceStroke]


class ExportPreflight(OpenPayload):
    ready: Literal[True]
    format: str
    warnings: list[str]
    plan: TimelinePlan | None = None
    configuration_id: str | None = None
    layers_pending: bool | None = None


class ArtifactManifest(OpenPayload):
    job_id: str
    artifact_id: str
    format: str
    mime: str
    suggested_filename: str
    bytes: int = Field(ge=1)
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    document: str
    revision: int
    fingerprint: str
    snapshot_id: str
    configuration: dict[str, Any]
    verification: dict[str, Any]
    download_path: str
    stale_against_session: bool


class InspectionResult(OpenPayload):
    job_id: str
    identity: dict[str, Any]
    configuration_id: str
    snapshot_id: str
    plan: TimelinePlan
    dimensions: dict[str, int]
    frames: list[dict[str, Any]]
    sample_png_base64: dict[str, str]
    stale_against_session: bool


class PreparedEvaluation(OpenPayload):
    identity: dict[str, Any]
    evaluation: FrameEvaluation
    plan: TimelinePlan


class ReleasedPreparation(OpenPayload):
    preparation_id: str
    released: Literal[True]


class ReleasedJob(OpenPayload):
    job_id: str
    released: Literal[True]


def documented(model, *, errors=None):
    return {200: {"model": model}, **(ERRORS if errors is None else errors)}


def binary(mimes: tuple[str, ...], headers: dict[str, str], description="Binary evidence.", *, errors=None):
    return {200: {"description": description,
                  "content": {mime: {"schema": {"type": "string", "format": "binary"}} for mime in mimes},
                  "headers": {key: {"schema": {"type": "string"}, "description": text}
                              for key, text in headers.items()}},
            **(ERRORS if errors is None else errors)}


IDENTITY_HEADERS = {
    "X-Document-Id": "Document ID in the owning session.",
    "X-Document-Revision": "Source document revision.",
    "X-Document-Fingerprint": "Source document fingerprint (not the project fingerprint).",
}
HASH_HEADER = {"X-Content-SHA256": "SHA-256 of exact response bytes."}
REGION_HEADERS = {
    "X-Visual-View": "View or comparison represented by the result.",
    "X-Visual-Region": "JSON region in document coordinates (pixels).",
    "X-Visual-Scale": "Scale applied to the region.",
    "X-Visual-Current": "Whether the evidence was current against the active document when produced.",
    "X-Canvas-Backend": "Evidence rendering backend.",
    "X-Simulation-Id": "Session-scoped simulation ID or accepted marker.",
}
TIMELINE_HEADERS = {
    **IDENTITY_HEADERS,
    "X-Visual-Sha256": "SHA-256 of exact PNG bytes.",
    "X-Visual-Configuration-Id": "Effective audiovisual configuration identifier.",
    "X-Visual-Frame-Index": "Zero-based frame index.",
    "X-Visual-Time-Ms": "Effective timeline time in milliseconds.",
    "X-Visual-Phase": "Official timeline phase.",
    "X-Visual-Width": "Output width in pixels.",
    "X-Visual-Height": "Output height in pixels.",
    "X-Visual-Render-Ms": "Render time in milliseconds.",
    "X-Visual-Backend": "Rendering backend.",
}
OTHER_HEAVY_HEADERS = {
    "X-Visual-Compile-Ms": "Compilation time in milliseconds.",
    "X-Visual-Hand-Sha256": "Digest of the hand asset.",
    "X-Visual-Rss-Bytes": "Observed worker RSS in bytes.",
}
