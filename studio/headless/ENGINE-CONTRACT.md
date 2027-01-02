# TrazoStudio Headless · Engine contract

**Read and acknowledge this contract before any new productive Headless run.**
It applies to any operator or AI provider, including a delegated specialist.
Studio and Headless use the same native editable documents and rendering logic;
do not substitute an unrelated vectorizer, timeline, renderer or encoder and
call the result TrazoStudio. Use only author-authorized, local input material
and operations. Image generation, writing and artistic direction are separate
creative decisions, not native Headless capabilities.

## MCP Essential v1 (progressive operator profile)

The local MCP bridge may deliver this exact manifest-bound profile instead of the full
HTTP guide at bootstrap. It verifies all installed reference bytes internally, but this
is NOT a claim that the agent read them. Read this section, explicitly acknowledge its
digest and the live manifest digest, and consult the exact relevant contract/manual,
reference and operation schema pages as needed before specialized work. Full mode
remains available. Never infer missing facts or bypass the native contract receipt.

- Understand the brief, audience, intended format and readable safety margins. For a
  whiteboard animation, Draw strokes is the default: omit an instance's optional
  entrance, never substitute Instant/Fade unless the brief warrants it. Complete
  meaningful semantic elements/zones in a coherent order, then reveal color; keep
  camera steady while drawing, prefer purposeful moves and a final overview when
  suitable. Honor a deliberate entrance/exit or camera override from the artist.
- Illustration (.trazo): preserve original bytes; calibrate/simulate the mask, inspect
  effective PNG, apply reviewed mask, then generate native strokes/layers. Check ink
  and fill contamination, color and visual evidence. Use actual IDs and reviewed
  semantic ordering simulations, not guesses. Evaluate official adaptive compaction
  for AI vector production unless Owner excepts it; state 0 is valid. Consult
  calibration, inspection, organization, geometry and validation skills as relevant
  before these specialized decisions. Reopen saved project in a fresh session.
- Scene (.scene): native exact UTF-8 Illustration payload, distinct asset and element
  IDs; preserve digest and geometry. Use expected current fingerprint for stateless
  edits. Timeline 30fps, integer frames, non-overlap, each clip >=30 frames; v2
  partitions each instance's original strokes exactly, without omissions/duplicates.
  Camera, voice/music and subtitles have native schemas; consult relevant production
  and manual sections for advanced controls. Story (.story): ordered complete Scenes,
  same canvas/30fps, 1-24 timed Scenes, <=600 frames per Scene, <=9000 total,
  <=64 MiB exact UTF-8; do not silently resize or retime.
- Use only authorized local material and native operations, never overwrite or
  publish. Describe the live request and relevant variant before invoking; exact
  schema constraints and fingerprints prevail. Use exact preflight on unchanged
  snapshot/options, then native export and validate real output, preserve editable
  files and ask for final human approval. Reconcile uncertain edits; never blindly
  retry. Verify actual capabilities; image generation and artistic judgment are not
  supplied by the motor. The host may transmit selected tool data to its provider.
- Follow the relevant installed artistic, ink, color, production and acceptance
  references for creation/extraction, semantic ordering, audio and final delivery.
  If not enough evidence, retrieve exact pages; never represent machine integrity
  checks as artistic review.

Optional MCP artist preparation: when a user requests an original image, use the
verified trazo_artist catalog, exact guidance, resolve and structurally check the
prompt/record. It does not generate images or authorize provider calls. If the
host lacks its requested image tool, deliver the prepared prompt only. A supplied
PNG/JPEG or .trazo uses the ordinary native workflow without this optional step.

MCP-ARTIST-RUNTIME-SHA256: 467bec68baf9507362f0dae5aaee0f9e37b1b325aac94385111d9527b26f4b3e

## 1. Mandatory bootstrap

Use the authorized local service; do not assume compatibility from a product
name, historical build or an earlier receipt.

1. `GET /api/headless/discovery/contract` returns the current manifest and a
   fresh challenge. The manifest embeds the current guide and advertises the
   installed revision, operation access classifications and lifetimes. Its
   `references` inventory lists 12 allowlisted skills and 4 procedures,
   with ID, kind, repository_path, effective version (when present in skill
   frontmatter), availability, SHA-256 and a readable link when installed.
   Read the relevant installed references before acknowledging. Retrieve
   their exact UTF-8 text via the advertised
   `GET /api/headless/discovery/contract/references/{reference_id}` link and
   compare its SHA-256 against the manifest. An unknown or not-installed ID
   returns 404; never use this as a generic file reader. A distribution such
   as a minimal Docker build may advertise `not_installed` (no text or digest);
   the embedded guide is self-contained, and missing references must not be
   claimed as loaded. If a necessary tool or competence is absent, record the
   limitation. Restart/re-bootstrap when the installed contract or a reference
   changes instead of relying on an old digest.
   Acknowledge the exact returned `contract_digest`. The current challenge
   lifetime is 120 s and each challenge is single-use; if reading or
   preparation takes longer, request a fresh challenge.
2. `POST /api/headless/discovery/contract/ack` with JSON
   `{"challenge":"<returned challenge>","contract_digest":"<returned digest>"}`.
   Use the returned `receipt` in the `X-Trazo-Contract` request header on each
   productive Headless request. The current receipt lifetime is up to 1,800 s;
   each process-local challenge/receipt registry holds at most 1,024 entries,
   so an entry may be evicted earlier. Never reuse a receipt from another
   run or embed it in an artifact. If expired, invalid, stale, evicted or
   after a service restart, discover and acknowledge again. Missing receipt yields `CONTRACT_REQUIRED` (428); invalid, expired,
   stale receipts or invalid/consumed challenges yield explicit 409 codes.
   Successful protected responses in required mode carry the public
   `X-Trazo-Contract-Digest` manifest SHA-256 (not the secret receipt) and
   `X-Trazo-Contract-Mode: required`; check them against the acknowledged
   manifest. Legacy responses carry mode `legacy` with no contract digest,
   and therefore are not evidence of the required handshake.
   Reconcile any uncertain mutation before retrying.
3. `GET /api/headless/discovery` describes live operations, links and versions.
   Follow categories and pagination (`next_offset`), then the implemented
   operation descriptor with `include_schema=true`. Resolve its referenced
   schemas and read options, dependencies, effects and errors. Do not invent
   routes, parameters, capabilities or compatible limits. Inspect each
   operation's `contract_access` (public or required), including exceptions:
   `export_project` is required despite its read effect; terminal artifact
   `download_export`, `cancel_job`, `discard_mask_simulation`,
   `discard_color_simulation`, read-only discovery and release/cleanup remain
   public. Native frame rendering and Scene audio import are required. Public
   status does not make an operation externally accessible or authorize it.
4. The default contract mode is required. The explicit local setting
   `TRAZO_HEADLESS_CONTRACT_MODE=legacy` is a compatibility transition for
   diagnostic work or older scripts, not an alternative production workflow.
   Do not switch to legacy just to bypass a rejection. Studio provides the
   handshake automatically. An acknowledgement proves a handshake with the
   current contract, not that an operator understood it, complied with all
   artistic requirements or is authenticated. It is not a security boundary,
   a proof of permission, a job receipt or a validation verdict.

The live manifest and schemas govern the running version. For session-based
Illustration HTTP details see [OPERATOR.md](OPERATOR.md); for creative policy and evidence see the
[autonomous production procedure](../../docs/produccion-autonoma.md), the
[acceptance contract](../../docs/aceptacion-producciones.md) and the
[Studio/Headless operating adapter](../../docs/operacion-multimodal.md).

## 2. Choose the correct native document

**Illustration** (`.trazo`): source, effective ink mask, editable centerline
strokes, native IDs, zones/groups/passes, color layers, ordering and playback.
Use Illustration for a single prepared drawing or mural and its native
drawing sequence.

**Scene** (`.scene`): arrange editable Illustration instances on one finite
paper; optionally direct their drawing blocks, camera and embedded audio.
The Scene is stateless over HTTP: send the complete current JSON envelope and
expected canonical fingerprint, receive a new snapshot, retain earlier
snapshots for undo and save/reopen. Scene resource payloads are **exact UTF-8
Illustration JSON text**, not paths, URLs, flattened SVGs or reconstructed
stroke arrays. Retain the payload and resource digest; edit instances and
schedules, not embedded Illustration geometry. A .scene is self-contained.
Scene/Story inspection includes sizeBudget: exact serialized UTF-8 used/limit/
remaining/excess bytes, contributors (embedded Illustration and audio role/
source, stored payload bytes, source/used sample counts) and metadata residual.
Story counts repeated embedded assets per Scene; no implicit deduplication.
The 64 MiB document cap is separate from frame duration. A Scene's remove
operation only removes the element instance. To explicitly reclaim an unused
embedded Illustration, use removeUnusedAsset with its assetId; any reference
from an element rejects. Keep the prior snapshot for undo. Legacy asset-only
overbudget dictionaries may still be inspected and admit strictly reducing
recovery edits, but cannot serialize above the cap. No silent media trimming.
Do not confuse it with Illustration .trazo (earlier pilot Scene envelopes
can be recognized by content).

**Story** (`.story`): compose ordered complete editable `.scene` documents,
with their local timeline, camera, Entrance/Exit, audio and subtitles intact.
Use stateless `/api/headless/stories`; save the complete `trazo-story` v1
JSON envelope, not videos or paths. Exact same canvas dimensions and 30 fps,
1–24 timed scenes for rendering, <=600 frames per scene and <=9000 total,
<=64 MiB exact UTF-8 bytes. Empty Story is editable but cannot be rendered.
Inspect and apply with the expected Story fingerprint; retain prior snapshots
for undo. Operations are discoverable; do not silently resize or retime scenes.

## 3. Illustration production discipline

- Resolve the brief, intended audience/format, composition and safe zones
  before extraction. Apply the relevant installed artistic, coloring and
  format skills. Protect structural ink, legibility, expressive details and
  placement at actual display size. Use the preferred black ink or the
  supported magenta alternative; review against the actual detector.
  Preserve the exact source bytes and identify any adapted source separately.
- Start a distinct expiring session, import PNG/JPEG as raw base64, or open
  the saved project. On new raster production: discover detector settings,
  simulate the official mask, inspect its effective PNG and comparison
  against the master (crop in document pixels), explicitly apply the reviewed
  mask, verify its freshness, then explicitly generate strokes and layers.
  Calibration is mandatory before extraction; accepting a good default is
  valid. Reject lost structural details and fill contamination; do not
  regenerate merely to hide a stale layer. Inspect color and composition
  independently, including small disconnected shapes, white interiors and
  shadows. A mask acceptance alone does not certify vector or color quality.
- Discover actual native stroke IDs, zones/groups/passes and their official
  visual evidence. Choose a coherent hierarchy and drawing direction;
  simulation precedes applying the same reviewed order on the matching
  revision. Complete semantic elements before proceeding, except a justified
  narrative interleave. Avoid guessing IDs, editing geometry directly or
  treating nearest-neighbor order as storytelling. Repair/delete/merge only
  a diagnosed defect with explicit simulation and reviewed integrity.
- After organization and optional microstroke repair, **evaluate adaptive
  vector compaction in every AI vector production** (unless the Owner
  explicitly excepts it). Calculate official alternatives without mutating,
  list/read states, compare R0 (reference only), initial/intermediate states,
  nodes, mask, differences, color and visual comparison. Keep REJECTED and
  unchanged paths; an eligible candidate or INDETERMINATE does not certify
  art or topology. Select and apply only the reviewed state with any allowed
  warnings explicitly accepted. State 0 is a valid outcome. Do not invent a
  required percentage, universal tolerance or arbitrary pass count.
  Do not regenerate after compaction; if re-extraction is unavoidable,
  reconstruct required organization and repeat evaluation. These obligations
  are for AI productions, not automatically imposed on human Studio users.
- Use current `expected = {document_id, revision, fingerprint}` for guarded
  Illustration writes (not the persistent project fingerprint); refresh
  after success and reconcile after uncertain outcomes. Simulations,
  preparations, job IDs and receipts are session-local, not document
  contents. Open the saved .trazo in a fresh session to prove persistence.

## 4. Native Scene production discipline

- Use native assets, instance transforms and canvas geometry; visual Z order
  is separate from chronology. Read inventory before splitting, merging,
  reordering or fitting drawing blocks. Review plans before applying;
  expected fingerprint guards the whole explicit snapshot. Preserve exact
  source asset payloads and native stroke identities.
- Timeline absent = static Scene; enable explicitly. The current timeline is
  fixed at 30 fps, integer frames, `[startFrame,endFrame)` intervals, no
  overlapping drawing blocks, gaps allowed. Each drawing clip is at least
  30 frames (1 s). The document timeline accepts 30–18,000 frames (1–600 s);
  v1 schedules one whole block per instance (up to 64), v2 up to 256 blocks
  and a complete disjoint ordered partition of each instance's original
  strokes (up to 100,000 IDs per block). No generated/missing/duplicated IDs.
  Native zone split preserves the interval; an explicit fit-and-split may
  extend the block and ripple later drawing clips. Inspect its plan before
  committing. Reordering a contiguous same-instance segment preserves
  durations, IDs, internal drawing order and ordinal gaps. Completed ink
  persists across later blocks; color/shadows settle only in the final part
  of an instance. A visual layer reorder is not a temporal reorder.
- Illustration instances may use an optional entrance instead of Draw strokes.
  Apply `setEntrance` with `id` and `entrance` set to `slide-left`,
  `slide-right`, `slide-top`, `slide-bottom`, `fade`, `scale` or `instant`;
  null restores Draw strokes (the field is omitted). The saved instance pose,
  asset, clip duration and camera/audio schedule are unchanged. Version 2
  requires one complete native stroke partition clip for a non-Draw entrance;
  merge parts explicitly before changing mode, switch back to Draw before
  splitting. Entry uses the fully settled native Illustration (no hand,
  stroke reveal or progressive color). Slide starts outside the paper edge
  and moves to the exact saved pose with smoothstep frame easing; fade/scale
  start hidden, instant appears at the first active frame. The camera and Z
  composition remain native, and the final clip frame matches the saved pose.
  Frame diagnostics include active entrance mode, progress, pose and opacity.
- Optional whole-instance Exit/Hold: `setExit` with `id` and `exit`
  `{mode,holdFrames,durationFrames}` or null (stay until Scene end). The
  same seven entrance mode identifiers are available; slide moves out toward
  the named paper edge. Omitted field preserves earlier Scene behavior.
  Independent integer hold begins after the final complete clip (all B2
  parts), then exit interval, then hidden. Instant requires one frame and
  animated exits at least two. Animated first frame is identical to settled
  art, last invisible. Exit can overlap other draws/exits without permitting
  simultaneous native Drawing clips. The saved pose, Illustration, camera,
  audio and other clips do not change. Existing edit overflow is rejected;
  extend Scene explicitly or shorten hold/exit. First timeline seed or
  duplicate may extend only for newly seeded clip and its own exit.
  Frame diagnostics include derived exit timing/phase and effective pose/opacity.
- Optional timed subtitles are one version 1 track:
  {version:1,cues:[{id,startFrame,endFrame,text}]}, absent when unused.
  Use setSubtitles to replace the track or null to remove it; importSubtitles
  accepts supplied local UTF-8 plain text and sourceFormat srt or txt
  (128 KiB input). At most 512 cues; unique stable IDs, increasing,
  nonoverlapping half-open frame intervals, within an enabled timeline at
  30 FPS. SRT numbered blocks convert both millisecond boundaries with
  ceil(ms*30/1000), so sub-frame timestamp precision is not claimed.
  TXT needs explicit inclusive startFrame/exclusive endFrame; each nonempty
  line receives estimated evenly distributed contiguous timing. This is
  not speech recognition or automatic voice alignment. Cues contain at most
  240 code points and two nonempty lines, no HTML-like tags or controls
  except line break; comparison symbols remain literal. Invalid or overlapping
  imports/edits reject atomically. Edits do not retime other tracks; shrinking
  across subtitle end rejects.
  Timed native frames/MP4 burn the shared screen-space subtitle after
  composition and camera. At most two rendered lines, white text on a dark
  plate, conservative fixed safe margins, common installed Arial Bold
  (tested in Windows; no external font or universal raster equivalence).
  Preflight automatically measures each cue for actual profile/output size;
  subtitleChecks reports layout bounds and validity. An overflow or unsupported
  layout makes ready false and cannot be waived by intentionalCrop. Shorten or
  split the cue and check decoded frames; geometry is not artistic legibility
  certification. Frame evaluation.subtitle is the active cue or null only
  when a track exists. Static settled composition PNG has no timed text.
- A camera track requires an enabled timeline. Keyframes have unique IDs and
  increasing zero-based frame indices inside the timeline (up to 256), paper
  normalized centers, zoom 1–8 and incoming `smooth`, `linear` or `cut`
  easing. The viewport stays within the paper; identity is the whole canvas.
  Camera/viewport timing is independent of drawing order and visual layers.
  Explicitly verify the framing at cues, cuts and the final hold. Editor zoom
  is not an animated camera. Static Scene PNG is a settled composition,
  not a substitute for rendering a camera/timeline frame.
- Optional audio uses authorized local bytes (WAV, MP3, FLAC, Ogg or M4A with
  one audio stream), no remote URL. Import limit is 32 MiB input and 180 s
  decoded audio per source; import produces stereo PCM s16le at 48,000 Hz,
  canonical payload, exact per-channel sample count and SHA-256. The audio
  v2 document has at most one Voice and one Music clip; legacy v1 remains
  supported with explicit migration. Set starts, trims, duration, mute and
  gain (0–1000 permille) independently of camera and drawing schedule; clips
  remain inside the source and Scene bounds. One Scene frame = 1,600 samples
  per channel; partial final source frame is zero-padded. No implicit scene
  stretching, ducking or dynamic gain: the native mixer uses a fixed
  denominator for overlapping positive unmuted clips. Read effective
  `audioMix` and sample ranges; prove sync in exported decoded media.
- Current Scene limits: 12 resources, 64 instances, 32 MiB per Illustration
  resource; combined serialized Scene ceiling 64 MiB (including embedded
  audio and subtitles). Canvas accepts 64–4096 px per side, at most 16,777,216 pixels.
  Timeline preview PNG has a 640-pixel long-edge cap; full timeline PNG uses
  exact canvas dimensions. Both preview and full MP4 currently cap at
  **600 frames (20 s)**, not the longer editable timeline limit. Full MP4
  requires even dimensions, longest side ≤1920 px, area ≤2,073,600 px; the
  preview has a 640-pixel long-edge cap. A native drawing hand is optional per
  Draw element via setHand; omission preserves hand-free legacy scenes. Select
  original catalog A–D, size 10–400 percent of paper reference, CLASSIC or
  NATURAL-LITE. B1/B2 local contact drives the sheet-space sprite, above art
  and below caption. No inter-clip travel, hand-assisted entrances or exits.
  Do not present invented hand overlays, regional color, simultaneous
  drawing or arbitrary audio tracks as native Scene features. Scene MP4 remains
  capped at 600 frames per export. Discover the live version before asserting
  a changed limit.

### Story timeline and delivery

- Story positions are zero-based global frames at 30 fps. Half-open intervals
  `[startFrame,endFrame)` map to an original Scene local frame or an explicit
  between-Scene bridge. `cut` is default (omit transition; setTransition null
  removes one). For new transitions use `{mode:"fade-black",durationFrames:15,
  placement:"between"}` or fade-white, crossfade, push-left, push-right,
  push-up, push-down. N is TOTAL inserted frames (integer 2..300), default UI
  15 = 0.5 s. Adds N frames to Story duration and 9000-frame limit; no local
  Scene frame, caption, or audio sample is trimmed/retimed. A bridge holds the
  previous exact last and incoming exact first Scene raster, including captions.
  Progress `(offset+1)/(N+1)` links the original endpoints at 0 and 1. Push
  movement is intentional boundary crop in the transition, not an exemption
  from Scene safe checks. First entry cannot have any incoming transition.
  Existing `fade-black` **without placement** remains exact legacy: N frames
  on EACH side of the existing boundary, no added time, two exact black
  boundary frames. Adjacent legacy fades must fit without overlap. Reorder or
  edit invalidity rejects atomically. No silent migration or resizing.
- Story native MP4 uses one sequential native Scene preparation, one official
  encoder and one mux if any scene has audio. Local trims, mute and gains are
  applied on the common 48 kHz stereo grid (1600 samples/frame), with silence for
  scenes without audio and inserted bridge frames (N×1600 exact silence per
  channel if any Scene has attached audio), with no audio crossfade,
  normalization across scenes, global soundtrack, or per-scene MP4 concatenation.
  No audio stream if all Scenes are unattached/silent. Bridge composition keeps
  one active native Scene preparation, releases it before composing two bounded
  frozen endpoints; existing worker RSS guard still applies. Single-role gain may introduce
  one PCM quantization before global AAC encoding; visual fade alone does not
  alter audio timing. The 9000-frame limit is an admission bound, not a measured
  multi-minute throughput guarantee. Export is bounded/cancellable; full MP4
  exact even dimensions <=1920 long edge and <=Full HD pixel count.
- Use `story_timeline_preflight` with optional exact target dimensions and
  `sceneChecks: [{sceneId,safeChecks: [...]}]`. Local Scene safety indices and
  element IDs apply only to that scene. Subtitle layout checks are automatic and
  cannot be waived with intentionalCrop. Read the actual nested/native and global
  frame evidence. Strict failure blocks export (`STORY_PREFLIGHT_FAILED`); a
  successful check is not artistic, visual legibility or capacity certification.
  `story_timeline_frame` returns Story and Scene fingerprints and a global/local
  evaluation, or explicit bridge `kind:transition` with global interval, endpoint
  IDs/indices/local frames, from/to Scene fingerprints/evaluations and progress.
  No fabricated Scene-local index during bridge. Native cut preserves original
  Scene PNG bytes. Selected GIF ranges intersecting a bridge include both
  endpoints in native preflight, even if no original local frame is selected.
  Verify MP4
  `X-Story-Fingerprint`, `X-Story-Preflight-Sha256`, `X-Story-Sha256`, dimensions,
  decoded frames/FPS and optional exact audio sample count/rate.

## 5. Evidence, preflight and delivery

- For audiovisual briefs, use the installed `produccion-audiovisual` skill to
  resolve artistic decisions and native document scope, and `validacion-entregables`
  before final human approval. A director/producer profile and independent
  reviewer are optional; simple tasks do not require delegation.
- Follow exact destination format, ratio, dimensions and safe zones. For new
  Illustration video the accepted preferences are 0.5 s finished art at
  opening, 30 fps and 2 s final hold, hand hidden in opening/hold; preserve
  explicit saved settings and honor requested exact timings. Opening and
  final hold add to animation duration; inspect actual quantized frame plan.
  Scene timeline total already includes its gaps/hold: do not automatically
  add Illustration opening/hold to each clip. If requested, design an explicit
  native Scene schedule only within supported semantics; report any limitation.
- Inspect official visuals near each transition, the first and last frame,
  color timing, camera and hand when applicable; compare settled final output
  with the final drawing. For Illustration use exact export preflight on the
  selected identity before starting the job; verify codec/FFmpeg availability.
  Distinguish readiness from format preflight, successful calculation from
  applied edit, and successful HTTP transport from operation verdict. For
  Scene use the exact current snapshot with read-only
  `POST /api/headless/scenes/timeline/preflight` (`scene_timeline_preflight`).
  Supply `scene`, `profile` ("preview" or "full"), optional
  `targetWidth` and `targetHeight` together, and up to 12 optional
  `safeChecks` (see example below). It validates the native document, asset
  readiness of visible referenced Illustration assets, actual output/frame
  count, format match, encoder availability and optional camera safe-frame
  geometry without creating an export or rendering. It does not certify
  unused or hidden assets as render-ready.
  A `ready: true` without visual inspection is not artistic acceptance.
  Example safe-frame request fields (use actual element ID and frames inside
  the current timeline; `scene` is the complete snapshot, omitted here):

  ```json
  {
    "profile": "full", "targetWidth": 1920, "targetHeight": 1080,
    "safeChecks": [
      {"elementId": "A", "frameIndices": [0, 29, 59],
       "marginPercent": 6, "intent": "contain", "strict": true}
    ]
  }
  ```

  Each check permits 1–60 distinct zero-based `frameIndices` inside the
  Scene; with `allFrames: true`, it checks every output frame (up to 600)
  and frameIndices is optional, used only to return detailed samples.
  `allFrames` defaults false. Specify either symmetric `marginPercent`
  0–25% (default 6) or `safeRect` with normalized coordinates
  `{left,top,right,bottom}` in [0,1], with left < right and top < bottom;
  do not explicitly supply both. An asymmetric safe rectangle is an
  operator-selected destination requirement, not a universal or official
  YouTube Shorts safe margin. For a 1080×1920 vertical short, an illustrative
  TrazoStudio working preset is `{"left":0.06,"top":0.10,"right":0.82,"bottom":0.80}`
  for essential elements only (more clearance for right-side and bottom UI).
  Treat this as a conservative starting recommendation, verify the actual
  destination overlay and adjust to the brief; decorative art may extend beyond it.
  Choose intent `contain` (default) or
  `intentionalCrop` (requires a nonblank reason, ≤500 characters);
  `strict` defaults false.
  The response includes fingerprint, profile, actual output, frameCount,
  fps, formatMatch, encoderAvailable, nativeAssets, camera,
  validatedVisibleAssets, checks and ready. Each check reports
  checkedFrameCount, failedFrameCount, firstFailure and samples (only the
  explicitly requested indices). Samples include camera/viewport,
  conservative projected asset bounds, containment, visibility flag and
  drawingState. During a non-Draw entrance, bounds reflect its actual
  transient pose (not the settled target) and samples include entrance
  diagnostics. A slide deliberately begins outside the paper: strict
  containment over those frames will fail; explicitly justify the existing
  intentionalCrop intent when that is the desired entrance. After the final
  complete clip, Exit/Hold bounds likewise reflect the actual exit pose, and
  samples expose exit diagnostics and effectiveVisible. A strict contain
  check rejects hidden or off-edge frames. Check the visible hold/first exit
  frame separately when intentionally cropping or hiding during departure.
  An intentionalCrop exemption never certifies that visible target. Containment and visible flag at every checked frame is
  `PASS`; otherwise strict is `FAIL` and non-strict is `REVIEW`. Intentional
  crop is `NOT_APPLICABLE`, not a passed containment check. Inspect
  `REVIEW` and reconcile a requested strict failure before export.
  Even all-frame checking establishes conservative full asset-rectangle
  geometry only, not actual visible ink/alpha, text, occlusion, or artistic
  certification. A pending drawing can be geometrically contained without
  any visible ink.
  Request actual native PNG/sha/evaluation at chosen cue frames through
  `POST /api/headless/scenes/timeline/frame`. Submit the complete same Scene,
  profile, target dimension pair and safeChecks in the body of
  `POST /api/headless/scenes/timeline/video`. Every actual Scene video runs
  the same native preflight before starting rendering/encoder preparation;
  an exact target mismatch or strict failure returns
  `SCENE_PREFLIGHT_FAILED` (422). Encoder-unavailable returns its own error.
  Advisory REVIEW does not block; intentional crop requires the reason and
  records it in the preflight result. Keep the explicit preflight result and
  compare `X-Scene-Preflight-Sha256` returned by successful MP4 to its exact
  canonical result digest (sorted keys, compact JSON, UTF-8, no nonfinite
  numbers). This should match for the same unchanged snapshot and options.
  The hash identifies the checks actually used, not passing artistic review.
  Verify the decoded MP4 afterward.

- Save/reopen the exact editable project; export the requested artifact(s)
  through the native renderer and official encoder. Verify MIME, bytes,
  digest and metadata; decode the actual video, verify first/last and cue
  frames, frame count, dimensions, FPS, duration, and optional audio sample
  timing. For Scene use the returned X-Scene headers, including optional
  audio sample count/rate. Record source/target identities and authentic
  receipts. Preserve provenance and distinguish any external editorial
  processing from native work. Release verified terminal jobs/preparations
  and close sessions you own. Never retry a write after a lost response
  without reconciling its identity/receipt.
- Apply the [acceptance contract](../../docs/aceptacion-producciones.md):
  `PASS`, `FAIL`, `NOT_APPLICABLE`, `NOT_VERIFIED` with actual evidence.
  Geometry, hashes, deterministic guards and decoders establish bounded
  facts, not artistic merit or completeness. The operator judges expression,
  composition, perceptual continuity and safe-zone usability. Do not present
  missing proof as success. Acknowledge and report any relevant limitation,
  rather than silently switching engines or changing the deliverable.


### Native Scene and Story Quick Preview GIF

Use `scene_timeline_gif_preflight` / `story_timeline_gif_preflight` for a selected source timeline range and `scene_timeline_gif` / `story_timeline_gif` for the verified GIF. The export operations require the current contract receipt. Input source range is half-open [startFrame, endFrameExclusive) at source 30 fps, length 6–450 frames and divisible by 3. Preview dimensions are at most 640 pixels on the long edge without upscale. Output is silent, opaque, looped, sampled at 10 fps: start+3*k except the final sampled frame is end−1. Every sample lasts 100 ms; identical held frames may coalesce. No FFmpeg dependency, MP4 render, audio mux or external compositor. Preview does not bypass editable size limits or certify all source-frame pixels. Native safe geometry allFrames checks selected source interval, subtitle layout checks cues intersecting it; Story uses global range with local sceneChecks. Inspect exact sampleIndices and decoded GIF duration, dimensions, stored frames, loop, SHA-256, native preflight SHA and source fingerprint. GIF preflight returns canonical JSON bytes and the corresponding X-Scene-Preflight-Sha256 or X-Story-Preflight-Sha256 header. Hash those exact response bytes; never reserialize parsed JSON to reconstruct the digest. The GIF response binds the same preflight SHA. This is a lightweight preview, not a high-resolution or audio-preserving production substitute.
