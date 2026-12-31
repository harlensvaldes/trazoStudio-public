"""Story: explicit, bounded, stateless composition of editable Scenes."""
from __future__ import annotations

from typing import Annotated, Literal, get_args
from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, Response
from pydantic import Field, model_validator
from starlette.concurrency import run_in_threadpool

from .api import HeadlessRoute, ERRORS, _execute
from .quick_gif import response_schema as gif_schema, preflight_schema as gif_preflight_schema
from .scene_api import StrictScene, SceneEnvelope, SceneSafeCheck

router = APIRouter(prefix="/api/headless/stories", tags=["Story composition"], route_class=HeadlessRoute)
StoryId = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")]
Title = Annotated[str, Field(min_length=1, max_length=120)]


class StoryCanvas(StrictScene):
    width: int = Field(ge=64, le=4096)
    height: int = Field(ge=64, le=4096)


class LegacyStoryTransition(StrictScene):
    mode: Literal["fade-black"]
    durationFrames: int = Field(ge=2, le=300, description="Legacy frames on EACH side of the boundary. No added time, overlap, retiming or audio fade.")


StoryBridgeMode = Literal["fade-black", "fade-white", "crossfade", "push-left", "push-right", "push-up", "push-down"]


class StoryBridgeTransition(StrictScene):
    mode: StoryBridgeMode
    durationFrames: int = Field(ge=2, le=300, description="TOTAL inserted frames before the incoming Scene (15 frames is 0.5 s). Frozen native endpoints; exact silence if audio exists. No Scene frames or samples are trimmed.")
    placement: Literal["between"]


StoryTransition = LegacyStoryTransition | StoryBridgeTransition


def story_transition_capabilities() -> dict:
    return {"cut": {"default": True, "persisted": "omit", "operation": None},
            "between": {"placement": "between", "modes": list(get_args(StoryBridgeMode)),
                        "durationFrames": {"min": 2, "max": 300, "recommended": 15, "semantics": "totalAdded"},
                        "endpoints": "frozenPreviousLastAndIncomingFirst", "audio": "insertSilenceIfAudioAttached"},
            "legacy": {"mode": "fade-black", "placement": "omit",
                       "durationFrames": {"min": 2, "max": 300, "semantics": "perSideNoAddedTime"}},
            "maxStoryFramesIncludingTransitions": 9000, "fps": 30, "samplesPerFrame": 1600}


class StoryEntry(StrictScene):
    id: StoryId
    scene: SceneEnvelope
    transition: StoryTransition | None = Field(default=None, description="Incoming transition from the previous scene: explicit between adds frames; legacy fade-black omits placement. Omit for a cut; the first scene must omit it.")

    @model_validator(mode="after")
    def explicit_transition_not_null(self):
        if "transition" in self.model_fields_set and self.transition is None:
            raise ValueError("A supplied Story transition cannot be null; omit it for a cut.")
        return self


class StoryEnvelope(StrictScene):
    format: Literal["trazo-story"]
    version: Literal[1]
    title: Title
    canvas: StoryCanvas
    scenes: list[StoryEntry] = Field(max_length=24, description="Complete embedded timed Scene documents: each <=600 frames at 30 FPS with identical canvas dimensions. Total <=9000 frames including inserted transitions, and 64 MiB exact UTF-8 bytes.")


class StoryCreate(StrictScene):
    title: Title = "Untitled story"
    width: int = Field(default=1920, ge=64, le=4096)
    height: int = Field(default=1080, ge=64, le=4096)


class StoryInput(StrictScene):
    story: StoryEnvelope


class StoryRename(StrictScene):
    op: Literal["rename"]
    title: Title


class StorySetCanvas(StrictScene):
    op: Literal["setCanvas"]
    canvas: StoryCanvas = Field(description="Set format while Story is empty. Existing Scenes are never resized.")


class StoryAddScene(StrictScene):
    op: Literal["addScene"]
    id: StoryId
    scene: SceneEnvelope


class StoryReplaceScene(StoryAddScene):
    op: Literal["replaceScene"]


class StoryRemoveScene(StrictScene):
    op: Literal["removeScene"]
    id: StoryId


class StoryReorderScenes(StrictScene):
    op: Literal["reorderScenes"]
    ids: list[StoryId] = Field(max_length=24, description="Exact new permutation of existing Story scene IDs. Transitions remain attached to incoming entries; invalid first or overlapping legacy fades must be corrected explicitly.")


class StorySetTransition(StrictScene):
    op: Literal["setTransition"]
    id: StoryId
    transition: StoryTransition | None = Field(description="Incoming explicit transition, or null removes it (cut). Between adds its specified frames; legacy fade-black preserves prior time.")


StoryOperation = Annotated[StoryRename | StorySetCanvas | StoryAddScene | StoryReplaceScene | StoryRemoveScene | StoryReorderScenes | StorySetTransition, Field(discriminator="op")]


class StoryEdit(StoryInput):
    expected: str = Field(pattern=r"^[a-f0-9]{64}$")
    operation: StoryOperation


class StoryFrameRequest(StoryInput):
    frameIndex: int = Field(ge=0, lt=9000, description="Zero-based GLOBAL Story frame; reports a local Scene frame or explicit between-Scene transition and both frozen endpoints.")
    profile: Literal["preview", "full"] = "preview"


class StorySceneChecks(StrictScene):
    sceneId: StoryId
    safeChecks: list[SceneSafeCheck] = Field(max_length=12, description="Local Scene element IDs and local frame indices. Subtitle checks are always native and automatic.")


class StoryVideoRequest(StoryInput):
    profile: Literal["preview", "full"] = "preview"
    targetWidth: int | None = Field(default=None, ge=2, le=4096)
    targetHeight: int | None = Field(default=None, ge=2, le=4096)
    sceneChecks: list[StorySceneChecks] = Field(default_factory=list, max_length=24)

    @model_validator(mode="after")
    def exact_target_and_unique_checks(self):
        if (self.targetWidth is None) != (self.targetHeight is None):
            raise ValueError("Supply both target dimensions or neither.")
        ids = [row.sceneId for row in self.sceneChecks]
        if len(set(ids)) != len(ids):
            raise ValueError("Story scene checks must use distinct scene IDs.")
        if not set(ids).issubset({entry.id for entry in self.story.scenes}):
            raise ValueError("Story scene checks refer to an unknown scene ID.")
        return self


async def _run(action: str, **payload):
    answer = await run_in_threadpool(_execute, {"action": action, **payload})
    return answer["result"]


@router.post("/create", responses=ERRORS)
async def story_create(body: StoryCreate) -> dict:
    return await _run("story_create", configuration=body.model_dump())


@router.post("/inspect", responses=ERRORS)
async def story_inspect(body: StoryInput) -> dict:
    return await _run("story_inspect", story=body.story.model_dump(exclude_none=True))


@router.post("/apply", responses=ERRORS)
async def story_apply(body: StoryEdit) -> dict:
    return await _run("story_apply", story=body.story.model_dump(exclude_none=True), expected=body.expected,
                      operation=body.operation.model_dump(exclude_unset=True))


@router.post("/timeline/frame", responses=ERRORS)
async def story_timeline_frame(body: StoryFrameRequest) -> dict:
    return await _run("story_timeline_frame", story=body.story.model_dump(exclude_none=True),
                      frameIndex=body.frameIndex, profile=body.profile)


@router.post("/timeline/preflight", responses=ERRORS)
async def story_timeline_preflight(body: StoryVideoRequest) -> dict:
    from .story_video import preflight
    return await preflight(body.story.model_dump(exclude_none=True), body.model_dump(exclude={"story"}))


@router.post("/timeline/video", response_class=FileResponse, responses={**ERRORS, 200: {
    "content": {"video/mp4": {"schema": {"type": "string", "format": "binary"}}},
    "description": "Verified native Story MP4 with optional continuous embedded audio and exact Scene boundaries",
    "headers": {name: {"schema": {"type": "string"}, "description": description} for name, description in {
        "X-Story-Fingerprint": "Canonical Story identity", "X-Story-Sha256": "MP4 SHA-256",
        "X-Story-Frames": "Decoded video frame count", "X-Story-Fps": "Frames per second",
        "X-Story-Audio-Samples": "Exact audio samples per channel, if any scene has audio",
        "X-Story-Audio-Sample-Rate": "Audio sample rate, if present",
        "X-Story-Preflight-Sha256": "SHA-256 of exact native preflight result", "X-Story-Width": "Video width in pixels", "X-Story-Height": "Video height in pixels"}.items()}}})
async def story_timeline_video(body: StoryVideoRequest, request: Request):
    from .story_video import video_response
    return await video_response(body.story.model_dump(exclude_none=True), body.profile, request,
                                preflight_options=body.model_dump(exclude={"story"}))

class StoryGifRequest(StoryVideoRequest):
    profile: Literal['preview'] = 'preview'
    startFrame: int = Field(ge=0, lt=9000, description='Inclusive global Story source frame (including inserted transitions), 30 fps.')
    endFrameExclusive: int = Field(ge=1, le=9000, description='Exclusive global source frame; range length 6–450, divisible by 3.')
    expected: str | None = Field(default=None, pattern=r'^[a-f0-9]{64}$', description='Optional exact snapshot fingerprint.')


@router.post('/timeline/gif/preflight', responses={**ERRORS, 200: gif_preflight_schema('story')})
async def story_timeline_gif_preflight(body: StoryGifRequest) -> dict:
    from .quick_gif import preflight, preflight_response
    return preflight_response('story', await preflight('story', body.story.model_dump(exclude_none=True), body.model_dump(exclude={'story'})))


@router.post('/timeline/gif', response_class=Response, responses={**ERRORS, 200: gif_schema('story')})
async def story_timeline_gif(body: StoryGifRequest, request: Request):
    from .quick_gif import gif_response
    return await gif_response('story', body.story.model_dump(exclude_none=True), body.model_dump(exclude={'story'}), request)