# TrazoStudio Headless · HTTP operator manual

## Start here: mandatory contract and document scope

Before any new productive Headless run, read the
[engine contract](ENGINE-CONTRACT.md). Get the installed manifest and fresh
challenge at `GET /api/headless/discovery/contract`, then acknowledge the
returned `challenge` and `contract_digest` with
`POST /api/headless/discovery/contract/ack`. Send its `receipt` as
`X-Trazo-Contract` on every operation marked `contract_access: required`.
Successful protected responses in required mode carry the non-secret
`X-Trazo-Contract-Digest` manifest SHA-256 and
`X-Trazo-Contract-Mode: required`; legacy responses carry mode `legacy`
with no digest. The current advertised challenge lifetime is 120 s
(single use) and receipt
lifetime up to 1,800 s; each process-local registry holds at most 1,024 entries,
so eviction may occur before expiry. Invalid/evicted or expired entries and
service restarts require a fresh bootstrap. Read the manifest's allowlisted
`references` inventory (12 skills, 4 procedures), follow the relevant
installed text links under `/api/headless/discovery/contract/references/`,
and check the returned text digest. Unknown or absent files return 404;
minimal distributions can advertise `not_installed`. Use the self-contained
guide and do not claim those references were loaded. Inspect the live
operation metadata. This is not authentication,
proof of artistic comprehension or an export/operation receipt. An explicit
`TRAZO_HEADLESS_CONTRACT_MODE=legacy` is temporary compatibility for older
scripts or diagnosis, not a way to bypass the production protocol.

The session and examples in this manual concern **Illustration** (`.trazo`).
**Scene** (`.scene`) uses the separate stateless
`/api/headless/scenes` family and the same underlying editable Illustration
resources; see its scope below. Native Illustration export has no embedded
audio; native Scene MP4 supports optional embedded Voice and Music tracks.
Story (`.story`) uses the separate stateless `/api/headless/stories` family to
compose ordered editable timed Scenes into native video. Studio performs
contract acknowledgement automatically.

`STORAGE_LIMIT` accounts for stored artifacts plus maximum-size reservations for
active and incoming exports. Its message reports stored, reserved, requested and
quota bytes. Two MP4 reservations consume the default 4 GiB quota even if their
eventual files are small; existing artifacts can therefore prevent the second
admission. Wait for active exports to finish and release unneeded terminal jobs.
The quota and per-format protection remain unchanged.

Read-only document queries transport a disposable projection of the committed
Python snapshot. Undo/redo payloads and unrelated operational alternatives remain
in the authority; the view preserves history counts, current document, full
project, R0, archives and canonical identities. Writes transport the full state.
RSS remains a 512 MiB soft post-operation guard, not a hard peak or service limit.
Reconcile uncertain writes before repeating; renew preparations lost on recycle.

After bootstrap, use **GET /api/headless/discovery** for the installed product,
HTTP API version and discovery contract version. Read-only discovery and
resource cleanup do not need a receipt; check the `contract_access` field
on the selected operation, including export and evidence endpoints. The service
is intended for a controlled local environment. This contract does not add
authentication, TLS, durable jobs or a public Internet deployment guarantee.

## Find only what you need

1. Read the service index for categories, links and resource discovery.
2. Follow a category link. Follow `next_offset` while more results exist;
   do not assume one page contains every operation.
3. Follow the selected operation link for method, route template, preconditions,
   effects, conditional rules and recovery codes. Request `include_schema=true`
   for just its transitive OpenAPI schema components. These are keyed by name
   in `schemas`; to resolve `#/components/schemas/X`, place them at
   `components.schemas` in your local OpenAPI/JSON Schema resolver. The full
   live OpenAPI document is also linked. Path parameters must be URL encoded.
4. Unknown fields in additive responses can be ignored. Do not invent a
   capability, substitute a guessed route, or infer compatibility from a product
   version alone. An entry without an operation link cannot be executed.
   Experimental options are flagged separately from the supported route.
5. The options endpoints describe effective capabilities and resource policy;
   use them with the request schema. Conditions across fields may be enforced
   at runtime, even when individual field values are valid.

## Hand motion and drawing resource

Read `GET /api/headless/visual/options` and `GET /api/headless/exports/options`.
A legacy project uses CLASSIC and pointer slot D. NATURAL-LITE is opt-in.
The public edition uses original pointer artwork in slots A, B, C and D. A is a compact pen, B an illustrated hand, C a marker and D a classic illustrated hand. They intentionally differ from the historical private assets.

Use the existing session visual configuration operation with `expected`,
`request_id` and `playback` containing `hand_motion` and/or `hand_asset`.
Save the resulting project to retain the choice. Undo and redo use session
history. A top-level `hand_motion` or `hand_asset` on a visual request,
preparation or MP4/GIF export overrides that request only. Static exports
reject these fields. Inspect `evaluation.handAsset`, `handMotion`, `hand.tip`,
`motion.contact` and `inkProgress` when available. Verify the selected PNG
against `X-Visual-Hand-Sha256`. A timed transfer advances the clock with
constant ink. Dense sequences may still have instantaneous changes.

## Document, selection and versions

- A session is an expiring operational container, not a document file. Create a
  session, then create from a PNG/JPEG master, create a blank project, or open
  a saved `.trazo` JSON envelope. The import operation requires raw base64
  without a data-URL prefix. Keep image bytes out of status and error logs.
- The authoritative optimistic concurrency key is the **current** object
  `expected = {document_id, revision, fingerprint}`, not `project_fingerprint`.
  Once an edit succeeds, read the returned identity or refresh session state.
  A stale expected value never authorizes a second mutation. Request-scoped
  replays, where advertised, require an identical body and original ID.
- Use `document_readiness` for a small advisory snapshot. It does not evaluate
  feasibility, allocate a worker/job, renew a preparation or preflight a format.
  Geometry may exist while the extraction is stale. Use the linked mask,
  color and audiovisual status, and exact export preflight when necessary.
- Use `session_state`, paginated `inspect_organization` and
  `color_status` instead of downloading the whole document for metadata.
  Path data is opt-in in the organization inventory.
- Save by exporting the `.trazo` artifact or reading the full project envelope.
  Saved document state, content, applied configuration and provenance are
  distinct from session-local simulations, request receipts, worker preparations,
  jobs and server artifacts. On reopen use the identity the new session
  returns. Do not transplant transient simulation IDs; where an accepted mask
  is persisted, discover its status and freshness on the reopened project.
- Close an unused session explicitly. Closing the session affects its jobs and
  preparations; a process restart does not recover them. Local copies already
  downloaded survive outside the service.

## Operational route

| Stage | Required or conditional work | Optional review or edit |
|---|---|---|
| Project | Start a session and import/open the project. | Inspect readiness and source digest. |
| Prepare | For a new raster, simulate the mask, inspect the effective PNG, explicitly apply the chosen mask, then explicitly generate the traces/layers. | Try another detector, correct the mask in document pixels, or compare alternatives. |
| Strokes | Inspect IDs; if changing order, simulate a proposal, review the receipt and apply on the matching identity. | Diagnostic evidence, repair, reversal, grouping or compaction. Verify integrity; the artistic sequence is the operator's decision. |
| Color | Inspect current generated layers before delivery. | Configure or simulate color groups; review and apply explicitly. Reference transfer uses magenta structural ink and may require separate extraction. |
| Animate | For a video, inspect and configure timing/hand where needed. | Evaluate by exactly one of time in ms or frame index; inspect an official PNG, bounded samples, or reuse a visual preparation. |
| Deliver | Preflight the exact format and identity, start one export, poll status, download a successful result, verify bytes and digest. | Save the editable project separately; release terminal jobs after verification. |

A simulation creates a proposal, not acceptance. It is scoped to the current
session and dependencies. Read its status, agreement with current identity,
warnings and image/metric evidence before selection/application. A rejected
proposal is not a request to apply a different one. Color and compaction expose
provisional selection; organization simulation can be followed by application
of the same reviewed proposal. Some families report a verdict in a successful
HTTP envelope. Inspect the returned status, not just HTTP 200.

Compaction: distinguish transport failure, completed calculation with only state
0, candidates with warnings, rejected apply and an applied edit. R0 is a
reference, not an applicable candidate. Keeping state 0 is valid. Do not auto-
accept warnings or treat numerical eligibility as artistic certification. In a
comparison with non-consecutive states, the new-difference overlay may still
represent the preceding pass; pairwise equivalence is not certified.

## Visual evidence and color

- Mask views have different meanings: master, detector, effective, correction,
  or comparison. Check provenance headers and current status. Color evidence can
  render accepted or provisional layers, e.g. `view=master`, `view=color`,
  `view=composite`. Crop in document pixels; timeline crops are in output
  pixels. See each operation for the exact headers and available evidence.
- Check document/revision, simulation/configuration, view, scale, image
  dimensions and SHA-256 where the operation supplies them. A digest verifies
  bytes, not artistic fidelity. Dimensional and configuration metadata are not
  present on all old evidence formats; do not infer missing metadata.
- Inspect small intentional colored shapes before production. An earlier
  valid video lost blue puddle color upstream, during layer extraction; camera,
  renderer and encoder success could not recover it. The comparison tools
  require interpretation and do not automatically flag all lost objects.
- TS-088 candidate generation preserves disconnected foreground without the
  former 16-pixel / 15%-of-largest cutoff. Exterior removal still uses the
  border-color flood (tolerance unchanged) or explicit source alpha; enclosed
  white interiors remain. Paper variations within that flood are removed;
  isolated high-contrast specks remain because area cannot prove artistic intent.
  Pale unoutlined colors within the exterior tolerance remain a limitation.
  `color/options.regeneration` describes the policy. Generation reports reuse
  `project.result.color_diagnostics.background` (`colors.background` in CLI
  reports): detected/kept/discarded counts, source-pixel bounds and
  reasons for the first 128 components, plus the omitted-detail count.
- Opening or exporting a saved project preserves its stored layers. To use
  corrected generation explicitly, work on a copy: Studio **Update strokes**,
  or Headless accepted mask followed by `generate_from_mask`. This also replaces
  extracted geometry and organization; it is not a color-only document repair.
- Use binary PNG or SVG endpoints when needed. Inspection sample JSON can
  include small base64 images; it is not the final MP4 or GIF artifact.

## Audiovisual operator

For a short or long production, discover and use the installed
`produccion-audiovisual` and `validacion-entregables` references. The first
connects brief, artistic shot decisions and native execution; the second
reviews exact editable files and decoded deliverables separately from
preflight. The optional director profile coordinates complex work, not a
new engine. Use direct operation discovery for the simple case. No contract
receipt, result status or third-party client recognition certifies art.

## Jobs and recovery

- The visual batch limit is **120 inspection frames**. Production MP4/GIF has
  a separate set of effective limits. Read execution and export options; prefer
  exact preflight for the intended profile and document. Check real encoder
  availability before requesting MP4. Export does not change or regenerate layers.
- Poll job status. A cancellation request is not terminal; wait for CANCELLED,
  FAILED or SUCCEEDED before releasing. If a job succeeded, get its result,
  distinguish manifest from inspection JSON, and follow the manifest download
  path only for exports. Check MIME, byte size and SHA-256 against the manifest
  and digest header. Jobs can become stale relative to the current session generation while
  retaining a valid artifact for their immutable starting snapshot. The marker
  can also change after an operational update: compare the manifest's
  document ID, revision and fingerprint before calling it a geometry change. Decide
  explicitly whether that revision is the one you want.
- An HTTP disconnect does not authorize another job. Inspect the request/job
  receipt and current identity after uncertain outcomes. For a known identical
  request on an operation that advertises bounded replay, use the same request
  ID and body while the receipt is retained. A different body needs a new key.
- HTTP errors provide `detail.code` and `detail.message`; request validation
  can also supply `issues` with field locations and types, not raw input.
  Some engine errors are in operation verdicts and job errors are in terminal
  status. Look up known codes in the error catalogue. If unknown, preserve
  the returned code/message and operation ID and stop automatic retries.
- For `STALE_REVISION`, refresh and simulate again; for a missing preparation,
  renew it explicitly; for temporary saturation, use bounded backoff on reads.
  On `WORKER_MEMORY_PRESSURE` the worker was recycled and that reply was not
  adopted: inspect authoritative state and recreate lost preparations. Do
  not raise the RSS limit automatically. Where transport failed without a
  response, reconcile before retrying a write. Release stale or terminal
  resources you own; do not retry an artistic rejection automatically.

## Scene: the separate native composition and timeline family

Discover Scene operations in the live project category and inspect their
schemas, rather than reusing Illustration session/job requests. Create an
explicit `trazo-scene` JSON document, embed the exact UTF-8 Illustration
`.trazo` payloads through native asset preparation, and save the complete
snapshot as `.scene`. Use the current inspection fingerprint for an edit;
save the returned scene and keep prior snapshots for undo. Scene inspection is
read-only and omits payload bytes; it is not delivery preflight.

The visual layer order, drawing chronology, camera and audio timing are
separate. Whole-Illustration clips (v1), disjoint native stroke parts (v2),
zone/merge/reorder plans and camera keyframes are supported. Drawing clips
are non-overlapping integer frame intervals at 30 fps, minimum 30 frames;
camera interpolates or cuts independently. Completed ink persists, while
color and shadows settle only on an instance's final drawing part.

Studio automatic camera framing is an editing convenience, not a new
Headless authoring operation. Fresh Scene workspaces create ordinary
drawing clips and camera shots when illustrations are placed. Camera
poses remain fixed during each drawing; moves use existing gaps, and
adjacent drawings cut. The optional Final overview uses trailing time
only and never extends drawing/audio timing implicitly. Studio saves
the resulting standard native camera keyframes, which Headless renders
unchanged. Headless authors must explicitly send valid setCamera
keyframes after changing geometry or timing when camera framing should
follow those edits. Do not invent automatic operations or rewrite
Studio-owned key IDs. A valid populated legacy Scene without automatic
ownership is opened in Manual mode. Existing native schema and renderer
are unchanged.

Studio selects the viewer frame by drawing-clip identity. Set camera captures
the current bounded output-aspect view in a normalized fixed canvas pose,
using standard native auto_fixed_* key IDs (Studio owns them). Such fixed
shots stay on the canvas when the illustration moves or is scaled; Auto fit
tracks illustration placement. Legacy Custom retains its relative behavior.
Adjust shot on Fixed retains that policy; Auto fit restores tracking.
Earlier Studio builds render valid keyframes unchanged, but may open Fixed
ownership as Manual if they do not recognize its IDs. Basic/Advanced and
timeline time zoom are view state only, not saved camera or timing changes.
Headless authors must not manufacture Studio-owned identifiers.
The Scene format picker changes only paper dimensions and reconciles
automatic framing; it does not transform artwork or change drawing/audio
timings. Use ordinary native document operations and explicit camera
keyframes when authoring from Headless; do not infer Studio view gestures as
new API operations. For fixed canvas framing and safe layout, inspect the
actual native rendered frame and preflight checks.

Use setHand with element id and hand {assetId,size,motion} or null to remove.
Original A–D catalog; size 10–400 percent of paper reference; CLASSIC or
NATURAL-LITE. Off by absence, no automatic enable from imported Illustration.
Only Draw allows hand, including B2 parts. Tip follows the native local
stroke/travel, projected through placement and camera; sprite above artwork,
below subtitle. No hand during color, final hold, non-Draw, own exit or when
tip leaves viewport. No inter-clip travel or regional color. Inspect actual
timed frames and hand resource digests, not just static previews. In Studio, select an element, open Element properties and choose Drawing hand. None disables it; size and motion are editable only while a hand is selected. Use Play or View frame to see the actual native hand; static composition remains hand-free.

Use `setEntrance` with `id` and `entrance`: `slide-left`, `slide-right`,
`slide-top`, `slide-bottom`, `fade`, `scale`, `instant` or null (Draw strokes).
It changes only that instance's entrance, not its saved placement or clip
duration, camera/audio cues or native Illustration. B2 non-Draw instances
require one complete clip; merge multiple parts explicitly, and switch to
Draw before splitting. The entrance reveals the fully settled native art,
then interpolates the transient pose/opacity into the saved target; slide
starts off the specified paper edge, with the camera applied afterwards.
Frame and preflight samples report the actual active entrance pose. A strict
containment check through a slide will fail during intentional off-paper
frames; document that intent rather than silently relaxing the check.

Use `setExit` with `id` and `exit:{mode,holdFrames,durationFrames}`, or null
(stay until Scene end). Same mode identifiers as entrance; slide exits toward
the named paper edge. Hold starts at the exclusive end of the last drawing
clip, followed by the exit interval and hidden remainder. Use one frame for
Instant, at least two for animated modes. Exit is whole settled art, not
additional strokes; it may overlap other drawing or exit clips. Existing
exit edits cannot extend or shift the Scene, camera/audio or other clips;
if required end exceeds duration, explicitly extend or shorten settings.
The initial timeline seed and a new duplicate may extend only to include the
new clip and its own exit. Frame/preflight use actual exit pose and effective
visibility. Strict contain rejects hidden/off-edge frames; explicitly justify
intentionalCrop for departure, and check visible hold/exit start separately.

### Document size and explicit unused asset cleanup

Inspect sizeBudget for Scene or Story before importing additional resources.
It reports exact canonical UTF-8 size and resource contributors; 64 MiB is
independent from duration. Audio payload includes the whole canonical source,
even if only part plays. Repeated Story occurrences are counted as stored.
Remove an element instance with remove as before; an unused Illustration
remains in the library. To reclaim that specific resource, apply
{op:"removeUnusedAsset",assetId:"a_..."} with the current fingerprint. It
rejects referenced assets, leaves other content unchanged, and returns a new
snapshot; retain the old one for Undo. Do not silently drop media or crop
audio. An asset-only legacy overbudget dictionary remains inspectable for
recovery: strictly reduce it, then save at or below 64 MiB.

### Timed subtitles

Use the existing Scene apply request with the exact current fingerprint:
operation setSubtitles, subtitles {version:1,cues:[{id,startFrame,endFrame,text}]},
or subtitles null to remove the track. Time is 30 FPS, half-open [start,end);
a missing track is unchanged legacy behavior. To replace the track from user
provided local text, operation importSubtitles with sourceFormat srt or txt
and text (UTF-8, max 128 KiB). Standard numbered SRT blocks convert both
millisecond endpoints with ceil(ms*30/1000); no TXT range for SRT. TXT needs
explicit startFrame and endFrame and assigns estimated evenly distributed
contiguous time to every nonempty line. That estimate is not speech
recognition and needs editorial synchronization with actual narration.
Maximum 512 nonoverlapping cues, 240 code points and two nonempty lines each;
plain text only (no HTML-like tags; comparison symbols remain literal).
Invalid data rejects without mutation. Cue edits do not move or stretch other
tracks. Shrinking a Scene across the last cue requires an explicit edit first.

In Studio select/import/edit subtitles in the timeline and use the same
undo/redo and Scene persistence. The SRT export is generated from integer
frame timestamps via floor(frame*1000/30); re-import recovers the frame
interval, not exact original SRT bytes. Native timeline frames and MP4 burn
the same two-line, high-contrast screen-space caption after the camera;
static composition remains untimed. Fixed installed Arial Bold is tested on
Windows; other platforms/glyph coverage and exact browser/native pixel
identity are not claimed. Native preflight automatically includes subtitleChecks
for actual output dimensions; overflow makes ready false and blocks export.
Shorten or split overflowing cues; intentionalCrop cannot override subtitles.
Verify final captions on decoded frames, especially accents and readability.

Use authorized local binary audio import (WAV, MP3, FLAC, Ogg or M4A,
32 MiB input, up to 180 seconds decoded per source); the result is canonical
stereo PCM s16le at 48 kHz, with sample count and SHA-256. Audio v2 has one
Voice and one Music clip at most. Legacy v1 can be migrated explicitly.
Each track has independent start, trim, duration, mute and gain; no implicit
stretching, ducking or dynamic gain. Edit audio with the documented Scene
operations and inspect effective mix/sample ranges. Illustration audio export
remains unavailable.

The editable Scene timeline supports up to 18,000 frames, but both preview
and full Scene MP4 currently support **600 frames at 30 fps (20 s)**.
Full MP4 requires even dimensions, longest side ≤1920 px, area ≤2,073,600 px;
preview is capped at a 640-pixel long edge. Combined serialized .scene
is limited to 64 MiB, including embedded audio and subtitles. Before exporting, use the
same snapshot and profile with read-only
`POST /api/headless/scenes/timeline/preflight`; supply paired target dimensions
when the destination requires an exact size, and optional safe-frame checks
for important elements under the intended camera. Use explicit sampled indices
or `allFrames: true` (up to 600 output frames, with optional sample indices);
each check reports checkedFrameCount, failedFrameCount and firstFailure,
with detailed samples only for explicit indices. Specify a symmetric
`marginPercent` or an asymmetric normalized `safeRect` rectangle in [0,1]
(left < right, top < bottom), never both explicitly. This is the operator's
destination-specific requirement, not an official universal Shorts margin.
Preflight checks visible referenced asset readiness, encoder, format and
conservative asset rectangles, not pixel content, occlusion, text legibility
or art, even when allFrames is used. Every actual Scene MP4
also runs this native preflight before preparation/encoding; submit the same
snapshot, profile, target pair and safeChecks in its typed request. Strict
FAIL or format mismatch returns 422 `SCENE_PREFLIGHT_FAILED`; advisory
REVIEW does not block, and intentionalCrop records its required justification.
See the [engine contract](ENGINE-CONTRACT.md) for the request example and
verdicts. Compare the returned `X-Scene-Preflight-Sha256` with the canonical
preflight result digest for the identical snapshot/options. Verify official
frame evidence, other MP4 headers/digest/decoded frames and audio samples
when present. Static
`scene_render` produces the settled composition PNG, not a timeline frame.
See [ENGINE-CONTRACT.md](ENGINE-CONTRACT.md) for production discipline and
all current limits; live capabilities and schema remain authoritative.

## Story composition (native, stateless)

Create through `story_create` and retain the returned Story/inspection. Import
complete timed editable Scenes with `story_apply` operation `addScene` and
an explicit unique Story ID. Save the canonical JSON as `.story`; download or
extract embedded `scene` JSON to edit in native Scene, then replace via
`replaceScene`. No file paths or MP4 substitutes. Other operations: `rename`,
`setCanvas` on an empty Story, `removeScene`, `reorderScenes` exact permutation,
`setTransition` (null removes incoming transition, cut). Every edit has current expected Story
fingerprint; retain snapshots for undo. Changes do not mutate Scene documents.

All timed Scenes must have identical canvas dimensions/30 fps, <=600 frames
per scene; max 24 scenes, <=9000 total frames including inserted transitions, <=64 MiB exact serialized Story
UTF-8 bytes. Empty Story is legal for editing. Native video additionally rejects
empty, invalid/unsupported formats, and full dimensions above Full HD or odd.
The 9000-frame maximum is a bound, not a proven 5-minute export throughput.
Read the live schema/capabilities and handle resource/timeout failures.

By default boundaries are cuts. For a new half-second transition before an
entry after the first:
`setTransition` `{id,transition:{mode:"fade-black",durationFrames:15,placement:"between"}}`.
Same explicit shape for fade-white, crossfade and push-left/right/up/down.
N integer 2..300 is TOTAL added frames, not per-side. The Story duration increases
by N; all original local frames/captions and exact local audio remain unchanged.
The bridge freezes the previous last and incoming first exact native Scene rasters
including captions. A first drawing frame may be mostly blank by design; do not
invent finished art. Progress `(offset+1)/(N+1)` with original endpoint frames
retained. Push direction names outgoing movement; transitional edge crop is
intentional, not approval of any strict Scene crop failure.
Existing `fade-black` without `placement` remains the legacy form: N frames per
side, 2..300; exact black on both boundary frames, no added duration. No silent
migration. Adjacent legacy fades must fit; first entry must omit transition.
Reorder/edit invalidity rejects without changing authored content. Audio stays
Scene local, trim/mute/gain/headroom retained. Insert N×1600 exact silent samples
per channel for a bridge if any Scene has audio. No audio stream for entirely
unattached Story. No global soundtrack, audio crossfade, overlapping dissolve or
duplicate editor. Native audio writes exact per-Scene 48k stereo PCM and silence,
then one AAC mux, not MP4 concatenation. Only one active Scene preparation; bridge
raster endpoints bounded, existing worker RSS guard does not change.

Use `story_timeline_frame` with a global `frameIndex`, actual target profile.
Inspect global/local Scene timing, or bridge kind:transition mapped to both
frozen endpoint identities with global bounds, frame offset/progress and actual
fingerprints/evaluations. Do not treat bridge as a fake local frame. Verify PNG
SHA and geometry. Use
`story_timeline_preflight` with `sceneChecks:[{sceneId,safeChecks:[...]}]` and
optional exact target dimensions. Safe-check indices are local within that
Scene. Automatic subtitle layout preflight is inherited. Review strict checks
and crop intent; original Scene checks apply to Scene frames, push bridge
crop is an intentional transition effect. Selected GIF range overlapping a bridge
must check its two frozen endpoints even without any local frame in range. Export re-runs
native preflight, rejects strict/format/subtitle failure and returns one native
MP4. Inspect the response `X-Story-Fingerprint`, `X-Story-Sha256`,
`X-Story-Preflight-Sha256`, `X-Story-Frames`, `X-Story-Fps`, `X-Story-Width`,
`X-Story-Height` and optional `X-Story-Audio-Samples`/`X-Story-Audio-Sample-Rate`
(1600 samples per frame, 48000 samples/s), and decode the media fully. No durable
server artifact or restart guarantee. This is native scene composition, not
artistic or audiovisual-quality certification.

## Boundaries

HTTP discovery does not imply universal Studio raster/UX equivalence or
artistic autonomy. A future MCP adapter can discover a bounded set of these
operations and forward their exact HTTP schemas, separate Illustration job
start/poll/download, preserve Scene snapshot identities, and carry binary
evidence as resources with provenance. It must not reimplement engines,
share session handles across clients or claim durable execution. No MCP,
image generation or unattended artistic acceptance is implemented here.

## Observed HTTP exchanges

These excerpts were recorded by the independent client running against a local
service and a repository test image. PNG input bytes are omitted intentionally.
The session/document identities and digest below are observations, not reusable
credentials or defaults. Obtain a fresh identity for your own request.

### Source import

```json
{
  "request": {
    "source": {
      "name": "reference.png",
      "type": "image/png",
      "data": "<omitted: original PNG base64>"
    }
  },
  "response_excerpt": {
    "dimensions": {
      "width": 1024,
      "height": 1536
    }
  }
}
```

### Mask simulation input and evidence headers

```json
{
  "request": {
    "configuration": {
      "ink_mode": "neutral",
      "threshold": 90
    },
    "expected": {
      "document_id": "4ebe4b51-36cf-4868-a93e-b87d8b68bed4",
      "revision": 0,
      "fingerprint": "f8d9d9cb8370525afdfbee768b77e6860872f439100a7c7a79c004b500180105"
    }
  },
  "response_headers_excerpt": {
    "X-Visual-View": "effective",
    "X-Content-SHA256": "0260fa528082ebad8d0a2e181c517c97359514770e78acb80d740fd7b268105f"
  }
}
```

### Validation failure

```json
{
  "detail": {
    "code": "INVALID_REQUEST",
    "message": "Parámetros fuera de contrato.",
    "issues": [
      {
        "location": [
          "body",
          "format"
        ],
        "type": "literal_error"
      }
    ]
  }
}
```

### 144-frame MP4 preflight

```json
{
  "request": {
    "expected": {
      "document_id": "4ebe4b51-36cf-4868-a93e-b87d8b68bed4",
      "revision": 4,
      "fingerprint": "fc072d6bb2c0a5f1dafa89f27d084910776c89a3090f10f3d908d581b4a8ae57"
    },
    "request_id": "ts086-mp4",
    "format": "mp4"
  },
  "response_excerpt": {
    "ready": true,
    "format": "mp4",
    "frame_count": 144
  }
}
```

### Observed binary export

```json
{
  "mime": "video/mp4",
  "bytes": 85136,
  "sha256": "0af025d4a37930d07f851a834402b2fad02cecfcad40ba6d549fcd493d3d839b",
  "observed_job_state_phases": [
    [
      "RUNNING",
      "preparing"
    ],
    [
      "RUNNING",
      "rendering"
    ],
    [
      "RUNNING",
      "encoding"
    ],
    [
      "SUCCEEDED",
      "finished"
    ]
  ]
}
```


### Native Scene and Story Quick Preview GIF

Use `scene_timeline_gif_preflight` / `story_timeline_gif_preflight` for a selected source timeline range and `scene_timeline_gif` / `story_timeline_gif` for the verified GIF. The export operations require the current contract receipt. Input source range is half-open [startFrame, endFrameExclusive) at source 30 fps, length 6–450 frames and divisible by 3. Preview dimensions are at most 640 pixels on the long edge without upscale. Output is silent, opaque, looped, sampled at 10 fps: start+3*k except the final sampled frame is end−1. Every sample lasts 100 ms; identical held frames may coalesce. No FFmpeg dependency, MP4 render, audio mux or external compositor. Preview does not bypass editable size limits or certify all source-frame pixels. Native safe geometry allFrames checks selected source interval, subtitle layout checks cues intersecting it; Story uses global range with local sceneChecks. Inspect exact sampleIndices and decoded GIF duration, dimensions, stored frames, loop, SHA-256, native preflight SHA and source fingerprint. GIF preflight returns canonical JSON bytes and the corresponding X-Scene-Preflight-Sha256 or X-Story-Preflight-Sha256 header. Hash those exact response bytes; never reserialize parsed JSON to reconstruct the digest. The GIF response binds the same preflight SHA. This is a lightweight preview, not a high-resolution or audio-preserving production substitute.

### Broad detected ink advisory

Mask simulation diagnostics include `ink_risk` from the native original detector selection, before preprocessing, pupil handling, texture suppression or edits. Regions are approximate source-pixel bounds from a bounded 640-edge geometry check, not an artistic description of fills. Broad intentional ink can be flagged; clear does not certify quality. Inspect the actual source and native mask before any adjustment. In magenta mode only actual selected magenta-like pixels count, so ordinary dark fills outside that selection do not trigger this advisory. No settings or mask are changed. Studio uses the same diagnostic on imported images, including an optional diagnostics-only call to the existing mask preview service.
