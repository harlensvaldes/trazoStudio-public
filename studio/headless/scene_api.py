"""Scene A: stateless, bounded operations on the shared SceneDocument."""
from __future__ import annotations
from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator
from fastapi import APIRouter, Query, Request
from fastapi.responses import FileResponse, Response
from starlette.concurrency import run_in_threadpool
from .api import HeadlessRoute, ERRORS, _execute
from .quick_gif import response_schema as gif_schema, preflight_schema as gif_preflight_schema

router = APIRouter(prefix="/api/headless/scenes", tags=["Scene composition"], route_class=HeadlessRoute)

class StrictScene(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)

class SceneCanvas(StrictScene):
    width: int = Field(ge=64, le=4096)
    height: int = Field(ge=64, le=4096)
    background: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")

class SceneAsset(StrictScene):
    id: str
    kind: Literal["illustration"]
    title: str = Field(min_length=1, max_length=120)
    digest: str = Field(pattern=r"^[a-f0-9]{64}$")
    width: int
    height: int
    strokes: int
    payload: str = Field(max_length=32*1024*1024)

SceneEntranceMode = Literal["slide-left", "slide-right", "slide-top", "slide-bottom", "fade", "scale", "instant"]

class SceneExitConfiguration(StrictScene):
    mode: SceneEntranceMode
    holdFrames: int = Field(ge=0, le=18000, description="Whole-instance hold, starting at its final drawing clip end (exclusive).")
    durationFrames: int = Field(ge=1, le=18000, description="Exit duration; Instant exactly 1 frame, animated minimum 2.")

    @model_validator(mode="after")
    def duration_for_mode(self):
        if (self.mode == "instant" and self.durationFrames != 1) or (self.mode != "instant" and self.durationFrames < 2):
            raise ValueError("Instant requires one frame and animated exits at least two.")
        return self

class SceneHandConfiguration(StrictScene):
    assetId: Literal["A","B","C","D"]
    size: float = Field(ge=10, le=400)
    motion: Literal["CLASSIC","NATURAL-LITE"]

class SceneElement(StrictScene):
    id: str
    assetId: str
    name: str
    x: float
    y: float
    scale: float
    rotation: float
    visible: bool
    entrance: SceneEntranceMode | None = Field(default=None, description="Optional whole-Illustration entrance; omit for Draw strokes. Uses its one complete timeline clip.")

    exit: SceneExitConfiguration | None = Field(default=None, description="Optional exit after the final complete Illustration clip. Omit to stay until the Scene ends.")

    hand: SceneHandConfiguration | None = Field(default=None, description="Optional original native hand for Draw; omit for no hand. Size is relative to paper height.")

    @model_validator(mode="after")
    def explicit_entrance_not_null(self):
        if "entrance" in self.model_fields_set and self.entrance is None:
            raise ValueError("A supplied entrance cannot be null; omit it for Draw strokes.")
        if "exit" in self.model_fields_set and self.exit is None:
            raise ValueError("A supplied exit cannot be null; omit it to stay until the Scene ends.")
        if "hand" in self.model_fields_set and self.hand is None:
            raise ValueError("A supplied hand cannot be null; omit it for no hand.")
        if self.hand and self.entrance:
            raise ValueError("Remove the drawing hand before choosing a non-Draw entrance.")
        return self

class SceneClip(StrictScene):
    elementId: str
    startFrame: int = Field(ge=0, le=18000)
    durationFrames: int = Field(ge=30, le=18000)

class SceneTimelineV1(StrictScene):
    version: Literal[1]
    fps: Literal[30]
    durationFrames: int = Field(ge=30, le=18000)
    clips: list[SceneClip] = Field(max_length=64)

class SceneStrokeClip(StrictScene):
    clipId: str = Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")
    elementId: str
    strokeIds: list[str] = Field(min_length=1, max_length=100000)
    label: str = Field(min_length=1, max_length=120)
    startFrame: int = Field(ge=0, le=18000)
    durationFrames: int = Field(ge=30, le=18000)

class SceneTimelineV2(StrictScene):
    version: Literal[2]
    fps: Literal[30]
    durationFrames: int = Field(ge=30, le=18000)
    clips: list[SceneStrokeClip] = Field(max_length=256)

SceneTimelineEnvelope = Annotated[SceneTimelineV1 | SceneTimelineV2, Field(discriminator="version")]

class SceneCameraKeyframe(StrictScene):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")
    frameIndex: int = Field(ge=0, lt=18000)
    centerX: float = Field(ge=0, le=1, description="Normalized paper center; viewport must remain inside paper at this zoom.")
    centerY: float = Field(ge=0, le=1, description="Normalized paper center; viewport must remain inside paper at this zoom.")
    zoom: float = Field(ge=1, le=8)
    easing: Literal["smooth", "linear", "cut"] = Field(description="Incoming segment easing; cut holds previous pose until this frame.")

class SceneCameraEnvelope(StrictScene):
    keyframes: list[SceneCameraKeyframe] = Field(min_length=1, max_length=256, description="Unique IDs and strictly increasing frame indices inside the Scene timeline.")

class SceneAudioSource(StrictScene):
    name: str = Field(min_length=1, max_length=120)
    digest: str = Field(pattern=r"^[a-f0-9]{64}$")
    format: Literal["pcm-s16le"]
    sampleRate: Literal[48000]
    channels: Literal[2]
    sampleCount: int = Field(ge=1, le=8640000)
    payload: str = Field(max_length=46080000)

class SceneAudioClip(StrictScene):
    source: SceneAudioSource
    startFrame: int = Field(ge=0, lt=18000)
    trimStartFrame: int = Field(ge=0, lt=5400)
    durationFrames: int = Field(ge=1, le=5400)
    gainPermille: int = Field(ge=0, le=1000)
    muted: bool

class SceneAudioEnvelope(StrictScene):
    version: Literal[1]
    source: SceneAudioSource
    startFrame: int = Field(ge=0, lt=18000)
    trimStartFrame: int = Field(ge=0, lt=5400)
    durationFrames: int = Field(ge=1, le=5400)
    gainPermille: int = Field(ge=0, le=1000)
    muted: bool

class SceneAudioTracks(StrictScene):
    voice: SceneAudioClip | None = None
    music: SceneAudioClip | None = None

    @model_validator(mode="after")
    def populated_roles(self):
        if not self.model_fields_set or any(getattr(self, role) is None for role in self.model_fields_set):
            raise ValueError("Voice and Music must be non-null clips; at least one role is required.")
        return self

class SceneAudioV2(StrictScene):
    version: Literal[2]
    tracks: SceneAudioTracks

SceneAudioDocument = Annotated[SceneAudioEnvelope | SceneAudioV2, Field(discriminator="version")]

class SceneSubtitleCue(StrictScene):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")
    startFrame: int = Field(ge=0, lt=18000, description="Inclusive start at 30 FPS.")
    endFrame: int = Field(ge=1, le=18000, description="Exclusive end at 30 FPS; must follow start and stay within the Scene timeline.")
    text: str = Field(min_length=1, max_length=240, description="Literal plain text, at most two nonempty lines; no HTML-like tags or controls.")


class SceneSubtitleTrack(StrictScene):
    version: Literal[1]
    cues: list[SceneSubtitleCue] = Field(min_length=1, max_length=512, description="Chronological, unique IDs; nonoverlapping, nonempty intervals.")


class SceneEnvelope(StrictScene):
    format: Literal["trazo-scene"]
    version: Literal[1]
    title: str = Field(min_length=1, max_length=120)
    canvas: SceneCanvas
    assets: list[SceneAsset] = Field(max_length=12)
    elements: list[SceneElement] = Field(max_length=64)
    timeline: SceneTimelineEnvelope | None = None
    camera: SceneCameraEnvelope | None = None
    audio: SceneAudioDocument | None = None
    subtitles: SceneSubtitleTrack | None = Field(default=None, description="Optional v1 timed subtitle track. Omit for no subtitles.")

    @model_validator(mode="after")
    def explicit_timeline_not_null(self):
        if "timeline" in self.model_fields_set and self.timeline is None:
            raise ValueError("A supplied timeline cannot be null.")
        if "camera" in self.model_fields_set and self.camera is None:
            raise ValueError("A supplied camera cannot be null; omit it for the identity view.")
        if "audio" in self.model_fields_set and self.audio is None:
            raise ValueError("A supplied audio track cannot be null; omit it for silent Scenes.")
        if "subtitles" in self.model_fields_set and self.subtitles is None:
            raise ValueError("A supplied subtitle track cannot be null; omit it for no subtitles.")
        return self

class SceneCreate(StrictScene):
    title: str = Field(default="Untitled scene", min_length=1, max_length=120)
    width: int = Field(default=1920, ge=64, le=4096)
    height: int = Field(default=1080, ge=64, le=4096)
    background: str = Field(default="#ffffff", pattern=r"^#[0-9a-fA-F]{6}$")

class SceneInput(StrictScene):
    scene: SceneEnvelope

class SceneResourceInput(StrictScene):
    payload: str = Field(max_length=32*1024*1024)
    name: str | None = Field(default=None, max_length=120)

class SceneSetCanvas(StrictScene):
    op: Literal["setCanvas"]
    canvas: SceneCanvas

class SceneSetCamera(StrictScene):
    op: Literal["setCamera"]
    camera: SceneCameraEnvelope | None = Field(description="Replace the camera track, or null to remove it. Requires an enabled timeline for non-null camera.")

class SceneSetAudio(StrictScene):
    op: Literal["setAudio"]
    audio: SceneAudioEnvelope | None = Field(description="Install/replace one embedded track, or null to remove it.")

class SceneAudioChanges(StrictScene):
    startFrame: int | None = Field(default=None, ge=0, lt=18000)
    trimStartFrame: int | None = Field(default=None, ge=0, lt=5400)
    durationFrames: int | None = Field(default=None, ge=1, le=5400)
    gainPermille: int | None = Field(default=None, ge=0, le=1000)
    muted: bool | None = None

    @model_validator(mode="after")
    def patch_not_null(self):
        if not self.model_fields_set or any(getattr(self, name) is None for name in self.model_fields_set):
            raise ValueError("An audio patch requires non-null metadata changes.")
        return self

class SceneUpdateAudio(StrictScene):
    op: Literal["updateAudio"]
    changes: SceneAudioChanges

class SceneMigrateAudioToTrack(StrictScene):
    op: Literal["migrateAudioToTrack"]
    role: Literal["voice", "music"]

class SceneSetAudioTrack(StrictScene):
    op: Literal["setAudioTrack"]
    role: Literal["voice", "music"]
    track: SceneAudioClip | None = Field(description="Install/replace one role, or null removes it. Last removal returns a silent Scene.")

class SceneUpdateAudioTrack(StrictScene):
    op: Literal["updateAudioTrack"]
    role: Literal["voice", "music"]
    changes: SceneAudioChanges

class SceneSetSubtitles(StrictScene):
    op: Literal["setSubtitles"]
    subtitles: SceneSubtitleTrack | None = Field(description="Replace the complete subtitle track, or null removes it. Requires an enabled timeline for non-null subtitles.")


class SceneImportSubtitles(StrictScene):
    op: Literal["importSubtitles"]
    sourceFormat: Literal["srt", "txt"]
    text: str = Field(min_length=1, max_length=128*1024, description="Supplied local UTF-8 plain subtitle text; 128 KiB UTF-8 limit verified by shared core.")
    startFrame: int | None = Field(default=None, ge=0, lt=18000, description="TXT only: inclusive start frame of estimated timing range.")
    endFrame: int | None = Field(default=None, ge=1, le=18000, description="TXT only: exclusive end frame of estimated timing range.")

    @model_validator(mode="after")
    def explicit_txt_range(self):
        timing = {"startFrame", "endFrame"} & self.model_fields_set
        if self.sourceFormat == "srt" and timing:
            raise ValueError("SRT contains its own timing; omit the TXT frame range.")
        if self.sourceFormat == "txt" and (timing != {"startFrame", "endFrame"} or self.startFrame is None or self.endFrame is None):
            raise ValueError("TXT requires an explicit start/end frame range.")
        return self


class SceneRename(StrictScene):
    op: Literal["rename"]
    title: str

class SceneAdd(StrictScene):
    op: Literal["add"]
    asset: SceneAsset
    id: str

class SceneAddExisting(StrictScene):
    op: Literal["addExisting"]
    assetId: str
    id: str

class SceneChanges(StrictScene):
    name: str | None = None
    x: float | None = None
    y: float | None = None
    scale: float | None = None
    rotation: float | None = None
    visible: bool | None = None

class SceneUpdate(StrictScene):
    op: Literal["update"]
    id: str
    changes: SceneChanges

class SceneSetEntrance(StrictScene):
    op: Literal["setEntrance"]
    id: str
    entrance: SceneEntranceMode | None = Field(description="Whole settled Illustration entrance mode; null restores Draw strokes. B2 requires one complete clip; no timing changes.")

class SceneSetHand(StrictScene):
    op: Literal["setHand"]
    id: str
    hand: SceneHandConfiguration | None = Field(description="Drawing hand settings, or null to remove. Does not move timeline clips.")

class SceneSetExit(StrictScene):
    op: Literal["setExit"]
    id: str
    exit: SceneExitConfiguration | None = Field(description="Configure a whole-instance exit and independent hold; null stays to Scene end. Cannot shift or extend the existing timeline.")

class SceneRemove(StrictScene):
    op: Literal["remove"]
    id: str

class SceneRemoveUnusedAsset(StrictScene):
    op: Literal["removeUnusedAsset"]
    assetId: str = Field(description="Exact Illustration asset ID; rejects if any element references it. Explicitly reclaim only an unused embedded resource.")

class SceneDuplicate(StrictScene):
    op: Literal["duplicate"]
    id: str
    newId: str

class SceneLayer(StrictScene):
    op: Literal["layer"]
    id: str
    direction: Literal["front","back","forward","backward"]

class SceneReorderLayers(StrictScene):
    op: Literal["reorderLayers"]
    ids: list[str] = Field(max_length=64, description="Exact permutation of Scene element IDs, bottom (back) to top (front); visual order only.")

class SceneEnableTimeline(StrictScene):
    op: Literal["enableTimeline"]

class SceneSetTimeline(StrictScene):
    op: Literal["setTimeline"]
    timeline: SceneTimelineEnvelope

class SceneEnableStrokeTimeline(StrictScene):
    op: Literal["enableStrokeTimeline"]

class SceneSplitTimelineClip(StrictScene):
    op: Literal["splitTimelineClip"]
    clipId: str
    newClipId: str = Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")
    strokeIds: list[str] = Field(min_length=1, max_length=100000)
    label: str = Field(min_length=1, max_length=120)
    firstDurationFrames: int = Field(ge=30, le=18000)

class SceneSplitTimelineZones(StrictScene):
    op: Literal["splitTimelineZones"]
    clipId: str = Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")

class SceneMergeTimelineClips(StrictScene):
    op: Literal["mergeTimelineClips"]
    clipId: str = Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")
    otherClipId: str = Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")
    label: str = Field(min_length=1, max_length=120)

class SceneReorderTimelineParts(StrictScene):
    op: Literal["reorderTimelineParts"]
    clipIds: list[Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")]] = Field(min_length=2, max_length=256, description="Exact new order of a contiguous v2 segment of one Illustration instance.")

class SceneFitAndSplitTimelineZones(StrictScene):
    op: Literal["fitAndSplitTimelineZones"]
    clipId: str = Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")

SceneOperation = Annotated[SceneSetCanvas | SceneSetCamera | SceneSetAudio | SceneUpdateAudio | SceneMigrateAudioToTrack | SceneSetAudioTrack | SceneUpdateAudioTrack | SceneSetSubtitles | SceneImportSubtitles | SceneRename | SceneAdd | SceneAddExisting | SceneUpdate | SceneSetEntrance | SceneSetHand | SceneSetExit | SceneRemove | SceneRemoveUnusedAsset | SceneDuplicate | SceneLayer | SceneReorderLayers | SceneEnableTimeline | SceneSetTimeline | SceneEnableStrokeTimeline | SceneSplitTimelineClip | SceneSplitTimelineZones | SceneMergeTimelineClips | SceneReorderTimelineParts | SceneFitAndSplitTimelineZones, Field(discriminator="op")]

class SceneEdit(SceneInput):
    expected: str = Field(pattern=r"^[a-f0-9]{64}$")
    operation: SceneOperation

async def _run(action: str, **payload):
    answer = await run_in_threadpool(_execute, {"action": action, **payload})
    return answer["result"]

@router.post("/create", responses=ERRORS)
async def scene_create(body: SceneCreate) -> dict:
    return await _run("scene_create", configuration=body.model_dump())

@router.post("/inspect", responses=ERRORS)
async def scene_inspect(body: SceneInput) -> dict:
    return await _run("scene_inspect", scene=body.scene.model_dump(exclude_none=True))

@router.post("/apply", responses=ERRORS)
async def scene_apply(body: SceneEdit) -> dict:
    return await _run("scene_apply", scene=body.scene.model_dump(exclude_none=True), expected=body.expected,
                      operation=body.operation.model_dump(exclude_unset=True))

@router.post("/asset-preview", responses=ERRORS)
async def scene_asset_preview(body: SceneResourceInput) -> dict:
    return await _run("scene_asset_preview", **body.model_dump())

@router.post("/render", responses=ERRORS)
async def scene_render(body: SceneInput) -> dict:
    return await _run("scene_render", scene=body.scene.model_dump(exclude_none=True))

class SceneAudioImportRange(StrictScene):
    originalSha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    startSample: int = Field(ge=0, le=43200000)
    sampleCount: int = Field(ge=1, le=8640000)
    sampleRate: Literal[48000]

class SceneAudioImportResult(StrictScene):
    source: SceneAudioSource
    importRange: SceneAudioImportRange | None = None

@router.post("/audio/import", responses=ERRORS, response_model=SceneAudioImportResult, response_model_exclude_none=True, openapi_extra={"requestBody":{"required":True,"content":{"application/octet-stream":{"schema":{"type":"string","format":"binary"}}}},"parameters":[{"name":"X-Audio-Name","in":"header","required":True,"schema":{"type":"string"},"description":"URL-encoded basename"}]})
async def scene_audio_import(request: Request,
        startSample: Annotated[int | None, Query(ge=0, le=43200000, description="Optional decoded canonical start sample at 48 kHz; must accompany sampleCount.")] = None,
        sampleCount: Annotated[int | None, Query(ge=1, le=8640000, description="Optional exact per-channel sample count; must accompany startSample, no partial range.")] = None) -> dict:
    from .scene_audio import import_request
    return await import_request(request, startSample, sampleCount)

class SceneAudioWaveform(StrictScene):
    source: SceneAudioSource
    bins: int = Field(default=512, ge=1, le=1024)
    startSample: int = Field(default=0, ge=0, lt=8640000)
    endSample: int | None = Field(default=None, ge=1, le=8640000)

class SceneAudioWaveformBin(StrictScene):
    startSample: int
    endSample: int
    minL: int
    maxL: int
    minR: int
    maxR: int

class SceneAudioWaveformResult(StrictScene):
    digest: str
    sampleRate: Literal[48000]
    channels: Literal[2]
    startSample: int
    endSample: int
    bins: list[SceneAudioWaveformBin]

@router.post("/audio/waveform", responses=ERRORS, response_model=SceneAudioWaveformResult)
async def scene_audio_waveform(body: SceneAudioWaveform) -> dict:
    return await _run("scene_audio_waveform", source=body.source.model_dump(),
                      options=body.model_dump(exclude={"source"}, exclude_none=True))

class SceneFrameRequest(SceneInput):
    frameIndex: int = Field(ge=0, lt=18000)
    profile: Literal["preview", "full"] = "preview"

class SceneSafeRect(StrictScene):
    left: float = Field(ge=0, le=1)
    top: float = Field(ge=0, le=1)
    right: float = Field(ge=0, le=1)
    bottom: float = Field(ge=0, le=1)

    @model_validator(mode="after")
    def ordered_edges(self):
        if self.left >= self.right or self.top >= self.bottom:
            raise ValueError("Safe rectangle must have left < right and top < bottom.")
        return self


class SceneSafeCheck(StrictScene):
    elementId: str = Field(min_length=1, max_length=80)
    frameIndices: list[Annotated[int, Field(ge=0, lt=18000)]] = Field(default_factory=list, max_length=60)
    allFrames: bool = False
    marginPercent: float = Field(default=6, ge=0, le=25)
    safeRect: SceneSafeRect | None = None
    intent: Literal["contain", "intentionalCrop"] = "contain"
    strict: bool = False
    reason: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def crop_requires_reason(self):
        if self.intent == "intentionalCrop" and not (self.reason and self.reason.strip()):
            raise ValueError("An intentional crop requires a reason.")
        if len(set(self.frameIndices)) != len(self.frameIndices):
            raise ValueError("Safe-frame indices must be distinct.")
        if not self.allFrames and not self.frameIndices:
            raise ValueError("Supply frameIndices or select allFrames.")
        if self.safeRect is not None and "marginPercent" in self.model_fields_set:
            raise ValueError("Use either safeRect or marginPercent, not both.")
        return self


class SceneVideoRequest(SceneInput):
    profile: Literal["preview", "full"] = "preview"
    targetWidth: int | None = Field(default=None, ge=2, le=4096)
    targetHeight: int | None = Field(default=None, ge=2, le=4096)
    safeChecks: list[SceneSafeCheck] = Field(default_factory=list, max_length=12)

    @model_validator(mode="after")
    def target_pair(self):
        if (self.targetWidth is None) != (self.targetHeight is None):
            raise ValueError("Supply both target dimensions or neither.")
        return self


@router.post("/timeline/preflight", responses=ERRORS)
async def scene_timeline_preflight(body: SceneVideoRequest) -> dict:
    from .scene_video import preflight
    return await preflight(body.scene.model_dump(exclude_none=True), body.model_dump(exclude={"scene"}))


@router.post("/timeline/frame", responses=ERRORS)
async def scene_timeline_frame(body: SceneFrameRequest) -> dict:
    return await _run("scene_timeline_frame", scene=body.scene.model_dump(exclude_none=True),
                      frameIndex=body.frameIndex, profile=body.profile)

@router.post("/timeline/video", response_class=FileResponse, responses={**ERRORS, 200: {
    "content": {"video/mp4": {"schema": {"type": "string", "format": "binary"}}},
    "description": "Verified native Scene MP4 with optional embedded audio",
    "headers": {name: {"schema": {"type": "string"}, "description": description} for name, description in {
        "X-Scene-Fingerprint": "Canonical scene identity", "X-Scene-Sha256": "MP4 SHA-256",
        "X-Scene-Frames": "Decoded video frame count", "X-Scene-Fps": "Frames per second",
        "X-Scene-Audio-Samples": "Exact audio samples per channel, if audio is present",
        "X-Scene-Audio-Sample-Rate": "Audio sample rate, if present",
        "X-Scene-Preflight-Sha256": "SHA-256 of exact native preflight result", "X-Scene-Width": "Video width in pixels", "X-Scene-Height": "Video height in pixels"}.items()}}})
async def scene_timeline_video(body: SceneVideoRequest, request: Request):
    from .scene_video import video_response
    return await video_response(body.scene.model_dump(exclude_none=True), body.profile, request, preflight_options=body.model_dump(exclude={"scene"}))

class SceneGifRequest(SceneVideoRequest):
    profile: Literal['preview'] = 'preview'
    startFrame: int = Field(ge=0, lt=18000, description='Inclusive source frame, 30 fps.')
    endFrameExclusive: int = Field(ge=1, le=18000, description='Exclusive source frame; range length 6–450, divisible by 3.')
    expected: str | None = Field(default=None, pattern=r'^[a-f0-9]{64}$', description='Optional exact snapshot fingerprint.')


@router.post('/timeline/gif/preflight', responses={**ERRORS, 200: gif_preflight_schema('scene')})
async def scene_timeline_gif_preflight(body: SceneGifRequest) -> dict:
    from .quick_gif import preflight, preflight_response
    return preflight_response('scene', await preflight('scene', body.scene.model_dump(exclude_none=True), body.model_dump(exclude={'scene'})))


@router.post('/timeline/gif', response_class=Response, responses={**ERRORS, 200: gif_schema('scene')})
async def scene_timeline_gif(body: SceneGifRequest, request: Request):
    from .quick_gif import gif_response
    return await gif_response('scene', body.scene.model_dump(exclude_none=True), body.model_dump(exclude={'scene'}), request)

class SceneTimelineInventory(SceneInput):
    elementId: str

@router.post("/timeline/inventory", responses=ERRORS)
async def scene_timeline_inventory(body: SceneTimelineInventory) -> dict:
    return await _run("scene_timeline_inventory", scene=body.scene.model_dump(exclude_none=True),elementId=body.elementId)
class SceneZoneSplitPlan(SceneInput):
    clipId: str = Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")

@router.post("/timeline/zone-plan", responses=ERRORS)
async def scene_timeline_zone_plan(body: SceneZoneSplitPlan) -> dict:
    return await _run("scene_timeline_zone_plan", scene=body.scene.model_dump(exclude_none=True), clipId=body.clipId)

class SceneMergePlan(SceneInput):
    clipId: str = Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")
    otherClipId: str = Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")
    label: str | None = Field(default=None, min_length=1, max_length=120)

@router.post("/timeline/merge-plan", responses=ERRORS)
async def scene_timeline_merge_plan(body: SceneMergePlan) -> dict:
    return await _run("scene_timeline_merge_plan", scene=body.scene.model_dump(exclude_none=True),
                      clipId=body.clipId, otherClipId=body.otherClipId,
                      **({"label": body.label} if body.label is not None else {}))

@router.post("/timeline/zone-fit-plan", responses=ERRORS)
async def scene_timeline_zone_fit_plan(body: SceneZoneSplitPlan) -> dict:
    return await _run("scene_timeline_zone_fit_plan", scene=body.scene.model_dump(exclude_none=True), clipId=body.clipId)

class SceneReorderPlan(SceneInput):
    clipIds: list[Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")]] = Field(min_length=2, max_length=256)

class SceneReorderPlanPart(StrictScene):
    clipId: str
    label: str
    oldStartFrame: int
    oldEndFrame: int
    newStartFrame: int
    newEndFrame: int
    durationFrames: int
    gapAfterFrames: int

class SceneReorderPlanResult(StrictScene):
    canReorder: bool
    reason: str | None
    elementId: str
    clipIds: list[str]
    oldClipIds: list[str]
    startFrame: int
    endFrame: int
    gaps: list[int]
    parts: list[SceneReorderPlanPart]
    changesOrder: bool

@router.post("/timeline/reorder-plan", responses=ERRORS, response_model=SceneReorderPlanResult)
async def scene_timeline_reorder_plan(body: SceneReorderPlan) -> dict:
    return await _run("scene_timeline_reorder_plan", scene=body.scene.model_dump(exclude_none=True), clipIds=body.clipIds)
