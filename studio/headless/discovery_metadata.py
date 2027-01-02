"""Operational semantics not expressible by the generated HTTP schemas.

Keys are existing FastAPI route names, and now also stable discovery IDs. No
request types, defaults, paths or numerical validation limits are authored here.
"""
from __future__ import annotations

CATEGORIES = {
    "project": "Project and session",
    "prepare": "Prepare",
    "strokes": "Strokes",
    "color": "Color",
    "animate": "Animate",
    "deliver": "Deliver",
    "execution": "Execution infrastructure",
}

# id | effect | requirements in addition to the session | short description
# An item such as proposal is a client precondition, not inferred document state.
GROUPS = {
"project": """
create_session|resource||Open an empty, expiring session.
close_session|release||Close the session, cancel its active jobs and release preparations.
open_project|replace|project_v1|Open a saved project and replace the active document; refresh identity.
create_source_project|replace|image_source|Import a PNG or JPEG as the master image without extracting strokes.
create_blank_project|replace||Create a blank canvas without extracted strokes.
session_state|read||Read identity, counts and a page of stroke summaries without path data.
undo|edit|document,undo_available|Undo the latest reversible edit using the current identity.
redo|edit|document,redo_available|Redo the latest undone edit using the current identity.
document_readiness|read||Inspect snapshot-scoped document prerequisites without returning the document.
scene_create|resource||Create a versioned Scene composition document with optional explicit timeline, camera, audio and timed subtitles.
story_create|resource||Create an empty, versioned Story document for complete editable Scenes.
story_inspect|read|story_document|Validate and inspect an explicit Story without returning embedded payloads.
story_apply|edit|story_document,expected_fingerprint|Apply a single reversible Story operation to a complete snapshot; return a new snapshot.
story_timeline_frame|evidence|story_document,timeline|Render one native global Story frame from a Scene or an explicit frozen-endpoint transition bridge.
story_timeline_preflight|read|story_document,timeline|Inspect Story format, scene boundaries, native Scene readiness and optional scene-keyed safe-frame checks without starting export.
story_timeline_video|evidence|story_document,timeline|Export one verified MP4 from native Scene frames and explicit inserted transitions with optional exact-grid audio; bounded Story, one encoder.
story_timeline_gif_preflight|read|story_document,timeline|Inspect a selected native Story quick-preview GIF range and exact source sampling, without rendering.
story_timeline_gif|evidence|story_document,timeline|Export a fully verified silent looping GIF from selected native Story frames.
scene_inspect|read|scene_document|Validate and inspect an explicit Scene document without changing it; sizeBudget reports exact canonical UTF-8 bytes and contributors.
scene_apply|edit|scene_document,expected_fingerprint|Apply one validated Scene operation (including whole-Illustration entrance and exit/hold modes and optional camera, audio and timed subtitle tracks, and explicit removal of an unused Illustration asset) to an explicit document; return a new snapshot.
scene_asset_preview|evidence|illustration_project|Render an editable Illustration at its settled state on a transparent background.
scene_render|evidence|scene_document|Render a Scene static composition PNG with the shared compositor.
scene_timeline_inventory|read|scene_document,element_id|Inspect the embedded Illustration native stroke IDs, groups and zones for one scene instance.
scene_timeline_zone_plan|read|scene_document,timeline,clip_id|Inspect the proposed automatic subdivision of a selected v2 clip by its real stroke zones without changing the Scene.
scene_timeline_zone_fit_plan|read|scene_document,timeline,clip_id|Inspect the explicit duration increase and downstream ripple required to split a short clip by its real zones without editing the Scene.
scene_timeline_merge_plan|read|scene_document,timeline,clip_ids|Inspect a proposed merge of two touching clips of one Illustration instance without editing the Scene.
scene_timeline_reorder_plan|read|scene_document,timeline,clip_ids|Preview a new chronological order of a contiguous segment of v2 drawing clips of one Illustration instance.
scene_timeline_frame|evidence|scene_document,timeline|Render one native Scene timeline frame with temporal activity, spatial composition, optional camera viewport and native timed subtitles.
scene_audio_import|resource||Import local audio bytes (whole source or explicit exact sample range) as bounded canonical stereo PCM, without changing a Scene.
scene_audio_waveform|read||Inspect exact signed PCM extrema by sample bins without returning audio bytes.
scene_timeline_preflight|read|scene_document,timeline|Inspect exact Scene output constraints, native asset readiness, and optional sampled camera and transient entrance/exit safe-frame geometry, and automatic subtitle layout checks. No export or render is started.
scene_timeline_video|evidence|scene_document,timeline|Preflight exact Scene snapshot and produce a verified MP4 with native frames, optional camera/audio/timed subtitles and Studio encoder; bounded to 600 frames.
scene_timeline_gif_preflight|read|scene_document,timeline|Inspect a selected native Scene quick-preview GIF range and exact source sampling, without rendering.
scene_timeline_gif|evidence|scene_document,timeline|Export a fully verified silent looping GIF from selected native Scene frames.
""",
"prepare": """
mask_options|read||Read detector modes, brush limits and experimental controls.
mask_status|read|document|Read source provenance, accepted mask, extraction freshness and current edits.
simulate_mask|proposal|document|Calculate a mask alternative without applying or extracting it; reports broad raw detected-ink areas as a nonblocking advisory.
list_mask_simulations|read|document|List the mask alternatives known to this session.
discard_mask_simulation|resource|document,mask_simulation|Discard a mask alternative; do not discard an accepted alternative needed for generation.
mask_visual|evidence|document,mask_simulation|Read PNG evidence of the master, detector, effective mask, edits or a comparison.
apply_mask|edit|document,mask_simulation|Accept an eligible mask; this is not extraction and can make layers stale.
generate_from_mask|edit|document,accepted_mask|Explicitly extract strokes and generate layers using an accepted current mask.
""",
"strokes": """
set_stroke_width|edit|document,geometry,stroke_ids|Change the physical width of known strokes, in document pixels.
inspect_organization|read|document|Read a paginated stroke inventory; request geometry data only when needed.
query_organization|read|document,geometry|Filter known strokes and obtain their IDs without editing the drawing.
select_organization|resource|document,geometry|Create an operational selection, not a document edit.
simulate_organization|proposal|document,geometry|Simulate a reordering, reversal, grouping or zoning proposal and read its integrity verdict.
apply_organization|edit|document,geometry,proposal|Apply the reviewed organization proposal to the expected revision.
organization_request_status|read|document,request_id|Look up the receipt for an organization request in this session.
diagnose_organization|proposal|document,geometry|Build a bounded geometry diagnostic; an incomplete report is not certification.
diagnostic_organization_results|read|document,diagnostic|Filter the known diagnostic results.
diagnostic_organization_evidence|evidence|document,diagnostic|Read evidence for one current geometry finding.
compare_organization_geometry|evidence|document,geometry|Compare geometry using the official diagnostic configuration.
reconcile_organization|read|document,receipt|Reconcile an organization receipt after an uncertain response.
find_merge_candidates|read|document,geometry|Identify potential merges without mutating geometry.
simulate_deletion|proposal|document,geometry|Simulate deletion of known strokes and inspect its integrity report.
apply_deletion|edit|document,geometry,proposal|Apply reviewed stroke deletion; inspect integrity and R0 before and after.
simulate_merge|proposal|document,geometry|Simulate a stroke merge; keep the original until the result is reviewed.
apply_merge|edit|document,geometry,proposal|Apply a reviewed merge without replacing the document.
compaction_status|read|document|Read active reference, calculation and historical compaction status.
calculate_compaction|proposal|document,geometry|Calculate adaptive-compaction alternatives; a successful calculation does not apply them.
list_compaction_states|read|document,compaction_calculation|List state 0 and any calculated alternatives.
get_compaction_state|read|document,compaction_calculation|Read one calculated state, its guards and metrics.
compare_compaction_states|evidence|document,compaction_calculation|Compare two states without applying either; R0 may serve as a comparison reference.
select_compaction_state|resource|document,compaction_calculation|Set the provisional selection; state 0 keeps the active drawing.
apply_compaction|edit|document,compaction_calculation|Apply a reviewed state and explicitly accept only warnings the service allows.
compaction_visual|evidence|document,compaction_calculation|Read official SVG or PNG compaction evidence and its provenance.
""",
"color": """
color_options|read||Read available color controls, modes and evidence views.
color_status|read|document|Inspect applied settings, current layers and pending regeneration.
configure_color|edit|document|Update color settings without regenerating layers.
simulate_group_color|proposal|document,current_extraction,color_layers|Simulate region recoloring or simplified color edits; no document changes yet.
simulate_transfer_color|proposal|document,magenta_ink,reference_image|Simulate transfer from a PNG or JPEG reference against magenta structural ink.
list_color_simulations|read|document|List color alternatives and their freshness without image payloads.
get_color_simulation|read|document,color_simulation|Inspect one color proposal, optional palette and region information.
select_color_simulation|resource|document,color_simulation|Select a provisional color alternative; selection does not apply color.
discard_color_simulation|resource|document,color_simulation|Discard a provisional alternative without changing layers.
apply_color|edit|document,color_simulation|Apply a reviewed color alternative. Transfer can leave generated layers pending.
color_visual|evidence|document,color_simulation_or_accepted|Read cropped color, layer, reference or comparison PNG; use accepted for generated layers.
""",
"animate": """
visual_options|read||Read timeline profiles, dimensions, timing, frame limits and render backend.
visual_status|read|document|Inspect audiovisual configuration and available prerequisites.
configure_visual|edit|document|Store explicitly chosen playback or video settings.
visual_sequence|read|document,geometry|Read a paginated animation sequence in official timeline order.
visual_evaluate|read|document,geometry|Evaluate the scene at one frame index or time in milliseconds.
visual_frame|evidence|document,geometry|Render one official timeline frame as PNG with provenance headers.
visual_samples|evidence|document,geometry|Read a bounded JSON sample set containing PNG bytes and timeline metadata.
create_preparation|resource|document,geometry|Prepare a reusable, worker-bound snapshot for visual inspection.
evaluate_prepared|read|document,preparation|Evaluate an already prepared snapshot; do not send the full document.
frame_prepared|evidence|document,preparation|Render one prepared snapshot frame as PNG.
release_preparation|release|preparation|Release an ephemeral preparation; it is not saved with the document.
""",
"deliver": """
export_project|read|document|Read a full saved project envelope; prefer session state for metadata only.
export_options|read||List delivery formats, options, effective limits and encoder availability.
export_preflight|read|document,format_prerequisites|Validate a requested format and exact identity without starting an export.
create_export|async|document,format_prerequisites|Start one export from an immutable document snapshot; poll the returned job ID.
download_export|evidence|succeeded_export_job|Download the verified binary artifact; use the manifest MIME, size and digest.
""",
"execution": """
capabilities|read||Read the legacy v1 capability catalogue. New clients should use progressive discovery.
execution_capabilities|read||Read effective resource limits and local worker-pool state.
create_job|async|document,geometry|Queue an inspection-frame batch; this is not MP4 or GIF production.
job_status|read|job|Read state, actual progress, failure and whether the result belongs to an earlier session generation.
cancel_job|resource|job|Request cancellation and poll until terminal before releasing the job.
job_result|read|succeeded_job|Read the export manifest or, for inspection jobs, the bounded frame result.
release_job|release|terminal_job|Release a terminal job and delete its ephemeral artifact when present.
discover_service|read||Identify the service and find public capability categories and contract links.
discover_operations|read||Browse paginated operations and explicitly unavailable capabilities.
discover_operation|read||Read one operational contract and, optionally, its reusable OpenAPI components.
discover_errors|read||Look up stable error semantics and safe recovery guidance.
discover_manual|read||Read the self-contained operator manual served by this service.
discover_contract|read||Read the current versioned engine contract and obtain a fresh single-use acknowledgement challenge.
discover_contract_reference|read||Read an installed allowlisted skill or production procedure referenced by the current engine contract.
acknowledge_contract|read||Acknowledge the exact current contract digest and challenge; returns a time-limited receipt, not proof of understanding.
""",
}

OPERATIONS: dict[str, dict] = {}
for category, lines in GROUPS.items():
    for line in lines.strip().splitlines():
        name, effect, requires, summary = line.split("|")
        if name in OPERATIONS:
            raise RuntimeError(f"Duplicate discovery operation {name}")
        OPERATIONS[name] = {"category": category, "effect": effect,
                            "prerequisites": requires.split(",") if requires else [], "summary": summary}

# Conditional or experimental subsets remain explicit even when the route exists.
EXPERIMENTAL = {
    "mask_options": "/api/headless/mask/options#experimental",
    "simulate_mask": "/api/headless/mask/options#experimental",
    "color_options": "/api/headless/color/options#experimental",
    "simulate_group_color": "region edits",
    "simulate_transfer_color": "reference color transfer",
    "export_options": "paint_zip",
    "export_preflight": "paint_zip",
    "create_export": "paint_zip",
}

UNAVAILABLE = {
    "audio_export": ("deliver", "Embedded audio export is not implemented for Illustration; Scene supports native Voice and Music tracks."),
    "mcp": ("execution", "MCP is not implemented; this is the HTTP contract."),
    "image_gateway": ("prepare", "Automatic master-image generation is not part of this API."),
    "durable_jobs": ("execution", "Jobs and artifacts do not have durable restart recovery."),
    "native_gui_parity": ("project", "Some Studio workflows are only partially exposed; do not infer availability from Studio."),
    "separate_ink_import": ("prepare", "A saved project may carry an ink source; direct second-image upload is not exposed here."),
    "color_fidelity_certification": ("color", "Manual visual comparison is exposed; automatic artistic fidelity certification is not."),
}

# Only audited replay tables, never guess from the presence of a request_id.
REPLAY = {
    "scene_apply": "Pure snapshot operation: same document, explicit operation IDs and expected fingerprint produce the same next snapshot; no server state is changed.",
    "story_apply": "Pure snapshot operation: same Story, explicit operation IDs and expected fingerprint produce the same next snapshot; no server state is changed.",
    "apply_organization": "Replay is scoped to the current session and exact proposal; inspect the request receipt first if uncertain.",
    "apply_mask": "Replay a retained request only with the same request_id, expected identity and body.",
    "generate_from_mask": "A retained identical request can replay; inspect mask status before deciding to regenerate.",
    "configure_color": "Exact-body replay uses the retained session receipt for request_id.",
    "apply_color": "Exact-body replay uses the retained session receipt for request_id.",
    "configure_visual": "Exact-body replay uses the retained session receipt for request_id.",
    "create_preparation": "Matching request_id can reuse a current retained preparation; if it is gone, creation may allocate another.",
    "create_job": "Matching request_id reuses a retained job in the same session. Once released/expired, no durable replay is promised.",
    "create_export": "Matching request_id reuses a retained job in the same session. Once released/expired, no durable replay is promised.",
}

OPTIONS = {"prepare": ("mask_options",), "color": ("color_options",),
           "animate": ("visual_options", "execution_capabilities"),
           "deliver": ("export_options",), "execution": ("execution_capabilities",)}

RULES = {
    "story_create": ["Create an empty Story with a finite output format. Save the version 1 trazo-story JSON snapshot as .story; a populated Story embeds the complete editable Scenes. No external file paths."],
    "story_inspect": ["Pass the complete trazo-story v1 envelope. Inspection reports nested Scene fingerprints, order, local durations and Story identity without asset payload bytes. Story is limited to 24 scenes, each with a 30 FPS timeline of <=600 frames, same exact canvas width/height, <=9000 total frames including inserted transitions and <=64 MiB exact serialized UTF-8 bytes."],
    "story_apply": ["Pass the complete Story and current inspection fingerprint. Operations rename, setCanvas (empty only), addScene, replaceScene, removeScene, reorderScenes and setTransition. Imported Scenes are not flattened, resized or retimed; replacing requires a complete valid Scene. Reorder exact permutation. Omit transition for cut; setTransition null removes an incoming transition. For new transitions use explicit placement:between and mode fade-black, fade-white, crossfade, push-left, push-right, push-up or push-down; durationFrames is the TOTAL added bridge length, integer 2..300 (15 frames = 0.5 s). Existing fade-black without placement remains legacy, durationFrames on EACH side of existing Scene boundary, no added time. First Scene cannot have an incoming transition. Adjacent legacy fades must fit without overlapping; invalid edits, reorder and limits reject atomically. No local Scene frames, captions or audio are trimmed. Retain prior snapshots for undo."],
    "story_timeline_frame": ["Zero-based global frame maps to one native Scene local frame or one explicit between-Scene interval. CUT returns original Scene PNG; legacy fade-black unchanged. Bridge composites frozen exact previous last / next first native Scene rasters including captions using shared native/browser compositor. Bridge evaluation kind:transition includes both endpoint identities, global start/end, transitionDurationFrames, offset/progress and endpoint fingerprints/evaluations; no fake Scene-local index. Progress=(offset+1)/(N+1), pushes move in named direction with intentional edge crop. Bridges add frames and silence, no audio crossfade or local retime."],
    "story_timeline_preflight": ["Checks exact target format and each embedded Scene via native preflight, including automatic subtitle checks. Optional sceneChecks group existing SceneSafeCheck by unique sceneId; use scene-local element IDs and local frame indices. Result includes actual Scene/global intervals, explicit bridge intervals and native evidence. Geometry/subtitle checks apply to Scene frames/endpoints; push transitional crop is intentional by design, not an exemption from strict Scene checks. Does not certify art, aesthetic transition placement or audio continuity. Strict contain or invalid subtitle/format blocks export; justified intentionalCrop remains an exemption."],
    "story_timeline_gif_preflight": ["Use a global half-open source frame range at 30 fps, length 6–450 and divisible by 3. Preview dimensions <=640 long edge, no upscale; output 10 fps, 0.2–15 s, infinite loop and silent. Native safe checks and subtitles apply to selected intersecting Scenes plus both frozen endpoints if the range intersects a bridge; local frame indices. Exact snapshot and optional expected fingerprint. No encoder availability requirement, no render."],
    "story_timeline_gif": ["Re-runs selected native preflight, prepares native Story once and renders only sampleIndices: start+3*k except last=endFrameExclusive-1. Fixed 100 ms output delays; actual GIF decoded entirely, identical holds may coalesce. No MP4, external renderer, FFmpeg or audio mux. Response headers identify source range, sample count, stored count, exact duration, SHA and preflight SHA."],
    "story_timeline_video": ["Re-runs exact Story native preflight and encodes the native global Scene/bridge frame grid once; no external compositor, no per-scene MP4 concatenation. Maximum 24 scenes, 600 frames per scene, 9000 total frames including bridges at 30 FPS, <=64 MiB document. Full dimensions exact, even, <=1920 long edge and <=Full HD pixel count. Preview <=640 long edge. Limits are admission bounds, not proven throughput for any 5 minute job. Bounded timeout and cancellation. Scene-local audio cuts with exact silence for missing tracks and inserted bridge frames; 1600 samples/frame at 48 kHz stereo, one AAC mux, no audio crossfade or global soundtrack. No added audio stream on entirely unattached silent Story. Validate native response X-Story hashes, dimensions, fps, decoded frames, optional exact audio samples and preflight SHA."],
    "scene_timeline_inventory": ["Use actual stroke IDs, named groups and zones from the embedded Illustration. The inventory is read-only and lists strokes in original native order. Select a proper subset to split a block; no invented IDs."],
    "scene_timeline_zone_plan": ["Read-only proposal, selected v2 clip ID. Each nonempty zone intersection and unassigned strokes is retained exactly once. Order is by first original stroke; duration and other clips are preserved. If the clip is too short for the minimum duration per part, the plan explains what is needed and cannot be applied."],
    "scene_timeline_zone_fit_plan": ["Read-only proposal for a selected v2 clip that is too short to split by zones. The minimum extension preserves each gap and the final hold; later clips shift by the same increment. The plan reports exact before/after durations and affected clip starts. Confirm explicitly with fitAndSplitTimelineZones; this is one reversible edit. If the clip already fits or the scene limit prohibits extension, the plan is blocked."],
    "scene_timeline_reorder_plan": ["Read-only explicit permutation of at least two contiguous v2 drawing clips of one Illustration instance. The plan reports exact old/new starts and ends, original clip lengths and ordinal gaps, unchanged segment interval; no other clip, camera or audio shift. No omitted/intervening/foreign clips or duplicate IDs. Apply reorderTimelineParts with that permutation and current expected fingerprint."],
    "scene_timeline_merge_plan": ["Read-only proposal for two distinct version-2 clips of the same Illustration instance that touch with no intervening gap. Combined interval and all strokes are preserved; original stroke order within the merged clip may change the former in-time order. Preview changesStrokeOrder and the proposed label, then apply mergeTimelineClips with the explicit label."],
    "scene_timeline_frame": ["Explicit timeline required. Frame index is zero-based; optional camera and audio diagnostics, one active clip (whole Illustration B1 or part B2), optional explicit native drawing hand evaluation.hand or null when configured. Whole-Illustration entrances use the same settled native resource and return an entrance pose/opacity diagnostic during the active clip; no stroke reveal during an entrance. Configured exits report derived timing and actual per-instance pose/opacity after the final complete clip, including hold and hidden phases; exits may overlap other draws/exits. B2 retains completed ink while waiting and settles color only on the last part. For a Scene with subtitles, evaluation.subtitle is the active cue or null; the shared screen-space layout is burned into the timed frame after the composition. Preview <=640 long edge; full canvas PNG."],
    "scene_timeline_gif_preflight": ["Select half-open source frame range at 30 fps, length 6–450 and divisible by 3, not limited by whole-Scene MP4 cap. Preview dimensions <=640 long edge (no upscale, even rounding), 10 fps, 0.2–15 s, infinite loop and silent. Native safe geometry allFrames checks selected source range; subtitle checks intersect selected cues at preview size. Exact optional expected fingerprint. No render."],
    "scene_timeline_gif": ["Re-runs selected native preflight, prepares native Scene once (including any configured drawing hand, camera and subtitles) and renders only sampleIndices: start+3*k except last=endFrameExclusive-1. Fixed 100 ms delays, exact decoded duration; identical holds may coalesce. Bounded GIF PNG inputs and output, no FFmpeg requirement or MP4/audio mux. Response headers identify source range, count, stored count, duration, SHA and preflight SHA."],
    "scene_timeline_video": ["Automatically checks the exact Scene snapshot, format and supplied strict safe-frame policy before preparing the native frames; use explicit preflight for details. Returns the preflight SHA-256. Uses native Scene frame preparation and official Studio encoder; whole-Illustration entrance and exit/hold modes, optional camera, independent embedded Voice and Music tracks and native burned-in subtitles; invalid subtitle layout blocks export and cannot be waived with intentionalCrop; optional native per-element drawing hand. Max 600 frames at 30 FPS. Preview <=640 long edge; full exact even Scene size up to Full HD. Response headers identify fingerprint, SHA-256, frame count, FPS and dimensions."],
    "scene_audio_import": ["POST supplied local audio bytes (WAV, MP3, FLAC, Ogg or M4A; 32 MiB input, 180 s decoded), application/octet-stream and URL-encoded X-Audio-Name basename. Returns canonical stereo PCM s16le at 48000 Hz with exact per-channel sample count and SHA-256. Optional paired query startSample (0..43200000) and sampleCount (1..8640000) select the half-open range on the decoded canonical grid. Both must be supplied, the original is unchanged, and partial or out-of-range imports are refused. importRange reports the original bytes SHA-256 and exact sample range. Omit both to retain default complete-source import (rejects sources over 180 s). No remote URL or path accepted."],
    "scene_audio_waveform": ["Pass canonical embedded audio source. Optional sample range is half-open and per channel; 1..1024 bins, exact signed min/max on each channel; no audio payload in result."],
    "scene_create": ["Starts with a static composition; explicitly enable timeline, camera, audio and subtitles as needed. Save the returned versioned trazo-scene JSON snapshot as .scene; .trazo is reserved for Illustration."],
    "scene_inspect": ["Pass the complete trazo-scene envelope saved as .scene. Earlier pilot .trazo Scene envelopes remain readable by content; ordinary .trazo Illustration files are not Scene. Resources are embedded editable Illustration JSON and optional canonical PCM audio; inspection omits all resource payload bytes and includes optional subtitle metadata/cues. No file path is accepted."],
    "scene_apply": ["Pass the exact current scene plus its inspection fingerprint. The operation returns a new document; no server session or hidden undo history. Retain the prior snapshot for undo. remove only removes an element instance, preserving the embedded Illustration library. removeUnusedAsset requires an exact assetId and rejects any asset referenced by an element; it is an explicit reversible snapshot edit. Inspect sizeBudget for exact used/remaining bytes, contributor names and audio source/used samples. The 64 MiB Scene cap is independent of timeline duration; legacy asset-only oversized dictionaries remain inspectable and admit only strictly reducing recovery edits.", "x and y are scene pixels at the element center; scale is a uniform ratio; rotation is degrees clockwise. Layer order is independent of future drawing order. reorderLayers.ids is the exact permutation of all element IDs, from bottom/back to top/front. This is one reversible visual edit; it does not change temporal or Illustration stroke order. enableTimeline explicitly seeds the initial schedule from current visual order; setTimeline edits the whole timeline atomically. Clips are integer frames at 30 fps, mutually exclusive with gaps allowed. enableStrokeTimeline explicitly upgrades a B1 timeline to v2, preserving times; splitTimelineClip divides a block into a proper ordered stroke selection and complement, preserving total interval. splitTimelineZones divides a selected version-2 clip by its real zones atomically; inspect scene_timeline_zone_plan first. It preserves the clip interval, all strokes and other clips, with no silent shifting. fitAndSplitTimelineZones explicitly extends an insufficient clip to the zone minimum, shifts following clips by that increment and extends total scene duration to preserve gaps and final hold, then splits atomically; inspect scene_timeline_zone_fit_plan first. mergeTimelineClips combines two touching clips of the same instance, keeping the first identity and exact combined interval. Read scene_timeline_merge_plan first and confirm the explicit label; stroke order becomes original Illustration order. setTimeline v2 requires a complete disjoint partition per instance; Z remains independent. reorderTimelineParts applies an exact permutation of a contiguous same-instance v2 segment; inspect scene_timeline_reorder_plan first. Preserves each clip duration, internal stroke order, IDs, segment interval and ordinal gaps; camera/audio absolute timing and all outside clips unchanged. Legacy audio v1 remains unchanged. setAudio/updateAudio only edit v1 or install legacy v1. migrateAudioToTrack explicitly assigns legacy audio to Voice or Music. Audio v2 supports setAudioTrack(role,track), null removes the selected role; last removal returns a silent Scene. updateAudioTrack patches only startFrame, trimStartFrame, durationFrames, gainPermille (0..1000), muted. Timing is integer frames, 1600 samples per frame, no implicit extension/stretching; last partial frame is zero-padded. Independent unmuted positive gains are normalized by a fixed denominator for the whole Scene only when clip ranges overlap: max(1000,sum of gains). There is no ducking or dynamic gain. Inspect audioMix for effective gains and shared sample ranges. Per-source max 180 s and combined Scene limit 64 MiB.", "Use setEntrance with an element ID and entrance slide-left, slide-right, slide-top, slide-bottom, fade, scale, instant or null. Absent entrance is Draw strokes. The existing clip duration and native resource are unchanged; B2 requires exactly one complete Illustration clip. Switch to Draw strokes before splitting; no implicit merge, shift, regional color or geometry edit; remove a configured hand before choosing a non-Draw entrance. Slides enter from the paper edge; the camera still applies. Read scene_timeline_frame and preflight for actual entrance pose.", "Use setHand with id and hand {assetId,size,motion} or null. A-D original catalog, size 10–400 percent of paper reference, CLASSIC or NATURAL-LITE; absent is off. Draw only, including B2 selected-clip motion; no clip shift, regional color or inter-clip travel. The sprite follows native local contact mapped through element and camera; drawn above artwork and under captions. Hidden during color/hold/non-Draw/own exit or when tip is outside viewport.", "Use setExit with element id and exit {mode,holdFrames,durationFrames} or null (stay to scene end). Same seven mode identifiers as entrance; slide moves out toward the named paper edge. Integers at 30 fps; Instant exactly one frame, animated duration at least two. Hold starts after the final complete drawing clip, then exit, then invisible. No implicit shift or extension for an existing edit; extend the Scene or shorten hold/exit if required end exceeds timeline. Separate entrance/exit and other drawings, camera/audio unaffected. Preflight reports actual exit pose and effective visibility; strict contain fails for hidden or off-edge frames; intentionalCrop is explicit exemption, not a hold/exit-start certificate.", "Use setSubtitles with a version 1 track {cues:[{id,startFrame,endFrame,text}]} or null to remove. Requires timeline; one track, at most 512 cues, unique IDs, ordered nonoverlapping half-open integer frame intervals. Plain text, at most 240 code points and two nonempty lines, no HTML-like tags. importSubtitles accepts supplied local text, sourceFormat srt or txt, <=128 KiB UTF-8. SRT standard numbered blocks use ceil(ms*30/1000) at both bounds; omit range. TXT each nonempty line gets estimated contiguous evenly distributed integer timing in the required explicit [startFrame,endFrame) range; no speech recognition. Cue timing remains absolute when camera/drawing/audio changes; edits cannot shrink timeline across subtitle end. Preflight measures all cues for the target profile and rejects any overflow; screen-space Arial Bold on a dark plate, at most two displayed lines. No universal cross-platform glyph/raster equivalence asserted."],
    "scene_asset_preview": ["Payload is the UTF-8 Illustration project JSON text, not its filename or base64. Native settled preview preserves transparency and does not change the source."],
    "scene_render": ["Returns a static PNG preview using the common compositor. Not a video or a Scene timeline export. The asset previews share the same 1024-pixel long-edge cap as Studio."],
    "create_source_project": ["The source is base64 without a data-URL prefix; declared MIME and decoded image must match."],
    "open_project": ["Pass the project JSON envelope as project, not its filename, ZIP, or base64 .trazo.", "Use the returned identity; old transient handles do not carry over."],
    "session_state": ["Do not use the project fingerprint in the expected.fingerprint field."],
    "simulate_mask": ["Parameters omitted from configuration use the official model/defaults. Mask evidence does not certify artistic quality. diagnostics.ink_risk reports approximate broad-area boxes from the actual detector selection, not a fill classification or quality verdict. Magenta uses hue selection, not the luminance threshold."],
    "apply_mask": ["Acceptance and generation are separate writes. Read the resulting identity before generating."],
    "generate_from_mask": ["Use accepted mask id and the post-acceptance expected identity. Generation explicitly replaces layers and extracted geometry/organization; save a copy before updating an organized project.", "Disconnected foreground is preserved without an area cutoff; color/options describes exterior-background policy and noise limits. Opening an existing project does not regenerate its stored color."],
    "calculate_compaction": ["Use the returned calculation_id and reference. Complete can mean no candidate; inspect states, diagnostics and warnings."],
    "compare_compaction_states": ["An overlay may be relative to the preceding pass even when comparing a different pair. Do not treat it as certified pairwise equality."],
    "apply_compaction": ["State 0 is an intentional no-change decision. R0 is not an applicable state. Warning acknowledgement is not proof of fidelity."],
    "color_visual": ["Use view=color for the existing color layer and view=composite for composition. Compare to view=master; no guarantee of automatic lost-color detection."],
    "simulate_transfer_color": ["Active magenta ink and PNG/JPEG reference are required. Transfer is experimental; applied source and generated layers have separate freshness."],
    "create_export": ["Use export_preflight with the same identity and format. No regeneration is triggered by export.", "video is MP4-only; GIF fields are GIF-only; brush_width is paint_zip only; composition is required for composition_png."],
    "export_preflight": ["A successful preflight describes this snapshot, not future job capacity or artistic fidelity."],
    "visual_evaluate": ["Provide exactly one of time_ms or frame_index. The video profile uses persisted timing; rate and drawing override belong to playback."],
    "visual_frame": ["Provide exactly one of time_ms or frame_index. Any crop is [x,y,width,height] in output pixels."],
    "evaluate_prepared": ["Provide exactly one of time_ms or frame_index. Renew a lost preparation on the current identity."],
    "frame_prepared": ["Provide exactly one of time_ms or frame_index; do not reuse a handle from another session."],
    "create_job": ["Inspection only. Frame indices must be distinct; inspect execution limits. Use create_export for MP4/GIF."],
    "job_result": ["Check result_available and stale_against_session; a stale result belongs to its original immutable snapshot, not necessarily the current document. Operational state can also advance the session generation."],
    "download_export": ["Wait for SUCCEEDED, read the manifest, check SHA-256, then release. Inspection batches return JSON at job_result, not a binary download."],
}
