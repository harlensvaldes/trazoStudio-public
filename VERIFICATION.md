# Public-edition verification

This is an independently published source snapshot. It contains Illustration, Scene and a bounded first Story implementation; private test fixtures, rendered projects and production evidence are not shipped.

The December 2026 public update was tested on Windows x64 with Python 3.12 and Node 22:

- npm ci from the locked Headless dependencies completed in an isolated checkout; native Canvas was exercised.
- 81/81 public Node tests passed (animation, motion, timeline, editor document, grouping and synthetic audio mixing).
- 8/8 independent Headless contract gate tests passed. A missing, invalid or expired receipt is rejected; the receipt is not a user authentication mechanism.
- Organizer installation verifier: PASS, 85 files from the pinned contract; original source pins are reconciled to public bytes.
- Live HTTP smoke (required contract mode): Studio and Scene pages, contract acknowledgement, original public cactus source, native mask simulation/application, editable stroke extraction, reopening, eight real preview images (four public drawing-pointer slots × two motion modes), repeated-frame pixel equality, decoded GIF and MP4 with manifest hashes.
- Scene smoke used the newly generated public cactus Illustration: native composition, stroke timeline, camera keyframes, two synthetic silent audio tracks, strict all-frame preflight, actual 40-frame MP4 with audio sample and fingerprint headers, and complete FFmpeg decode.
- An isolated Edge browser opened Scene, imported that generated Illustration, created its timeline and requested an interactive frame. The browser automatically acknowledged the contract, completed a protected native asset-preview request, and emitted no page or console errors. The test did not require a privately archived project.

No clean operating-system installation, new macOS, Linux, Docker, hosted infrastructure, installer or artistic quality certification is claimed. The original public README GIF is retained, not a new verification artifact. There are no new production videos, original private artwork, or generated test evidence in this repository.

## Entrance update

The public source now includes seven alternative entrances (four directional slides, fade, scale and instant), in addition to the default native Draw strokes. The existing public cactus was extracted by the live runtime anew; no private fixture was copied.

- 86/86 Node tests passed with that generated fixture, including five new native Entrance tests (B1/B2 timing, deterministic random access, final image equality, persistence and split/preflight guards).
- Public HTTP smoke verified all seven alternatives, unchanged asset/timeline/camera/audio after changing and restoring the entrance, frame hashes and repeated seeks. Strict containment blocked the intentional off-paper slide at export; the explicitly documented intentionalCrop check was NOT_APPLICABLE, and native 40-frame MP4 exported and decoded successfully.
- Optional isolated Edge smoke exercised all eight choices, local native preview, no frame/video HTTP rendering during preview, timeline guards, undo/redo and exact save/reopen, with zero page or console errors. The test uses a newly generated public cactus, not a private illustration.
- Updated organizer installation verification passed all 85 pinned files. No third-party artwork or production media was added.

## Exit, subtitles and Story update

The public source now includes native Hold/Exit, timed SRT/TXT subtitles and an initial editable Story workspace. The public test used the original public cactus generated anew by the installed runtime, no private projects or evidence.

- Locked Headless dependencies installed with `npm ci --offline` (12 packages). 111/111 Node tests passed with the generated public fixture, including all new Exit, subtitle, Story timing, native render, preparation-bound and preflight tests. Public installation verifier passed 85 pinned files.
- 17/17 Python contract, Story audio sample-grid/mux and native export orchestration tests passed. The separate required-contract public HTTP smoke performed the native handshake, verified Illustration preview/extraction/reopening/GIF/MP4, all seven entrances, Hold/Exit, SRT and estimated TXT import, strict hidden/overflow rejection and successful native captioned Scene export. Three complete editable Scenes were then exported as a 120-frame native Story MP4 (4 s), with 192,000 global audio samples per channel, transition endpoint equality, manifest hashes and full FFmpeg decode.
- Real isolated Edge smoke passed for Entrance, Hold/Exit, SRT/TXT captions, and a three-Scene Story: editable import/reorder/replace/export selected Scene, exact save/reopen, Undo/Redo, preflight guard, deterministic cross-boundary seek, native/browser frame comparison (maximum mean absolute channel error 0.660/255 on the tested frames), and no browser page/console errors or preview frame HTTP requests. Two actual WebAudio starts used the original synthetic pulse clips in separate scenes; the middle scene was silent. Preview can buffer at boundaries, and seamless real-time AV playback is not claimed. The actual UI exported a 135-frame (4.5 s), 320x180, 30 fps H.264 MP4 with AAC stereo 48 kHz, and exact SHA and 216,000 audio samples per channel in the response. Full FFmpeg decode completed.
- These are bounded technical tests, not demonstration or artistic-quality certification. Story permits a maximum of 9000 total frames (300 s) and 24 editable Scenes, each limited to 600 frames, but this public run did not export a five-minute production. No global soundtrack, audio crossfade, overlapping Scene dissolve or clean-OS/macOS installation is claimed.

## Human onboarding check (public baseline)

The published d9696700 source was exercised in a disposable local archive, with the existing verified Python runtime, locked local Node dependencies installed from cache, and a fresh Edge profile. No private art or projects were used. The included cactus generated 14 strokes and three suggested geometric zones; the operator selected By object, used the visible Animate Playback control, downloaded and reopened an editable Illustration, created and saved two matching 150-frame Scenes, reopened one and saved a second copy, then imported both in Story. A 0.2-second fade-through-black per side (6 frames) was applied, and the 300-frame Story was downloaded and reopened. No page errors or HTTP failures were observed. These observations verify the beginner steps on that baseline, not a clean-OS installation, independent novice usability, full accessibility, all export formats, or future launcher/runtime changes. The test did not require a privately archived project or create a new public production video.

Repeat from the repository root:

    npm ci --prefix studio/headless
    python agents/organizador-trazos/verify_install.py --target . --module studio/herramientas/trazos-deterministas --organization-root .
    python -m pytest -q tests/test_headless_contract_gate.py tests/test_story_audio_core.py tests/test_story_video_runtime.py
    python tests/public_smoke.py
    node --test tests/*.test.cjs tests/test_scene_audio_preview.cjs

The HTTP smoke starts a temporary service on a free loopback port and requires FFmpeg/ffprobe on PATH. The contract test uses pytest and HTTPX when necessary. Use a disposable checkout. No external publication, private project modification or third-party account is performed by these tests.

The public HTTP smoke generates the cactus project locally under ignored `.work/`, then executes the native Entrance tests. To include Edge, install Playwright and a compatible browser; set `TRAZO_PUBLIC_ENTRANCE_UI=1` and optionally `TRAZO_BROWSER_EXECUTABLE` before running the HTTP smoke. The standalone browser test requires an explicit `TRAZO_SCENE_TEST_URL` for an isolated service.

To run the additional real browser tests, also set `TRAZO_PUBLIC_STORY_UI=1` before the public HTTP smoke. It creates and uses only locally generated public `.trazo`, `.scene` and `.story` test data under ignored `.work/`; no project fixture or production media is distributed.

## Artist workflow, native hand/GIF and lossless rendering update

The independent public source was exercised using the same original public cactus generated anew by the actual installed runtime, plus synthetic test geometry/audio only. No private diagnostic media, production project, performance traces or private history was copied.

- Locked Headless dependencies installed with npm ci --offline (12 packages; zero reported vulnerabilities). The public organizer installation verifier passed against the actual public source pins. The full public Node suite completed 149/149 tests in one final run. The focused Python suite completed 87 tests with seven subtests (including native mask advisory, required-mode contract, launcher, encoder capabilities, exact native hand/camera/caption Story GIF sample proof and native video orchestration).
- Real required-mode HTTP smoke verified extraction, reopened Illustration fingerprint, eight distinct public hand/motion preview images, repeated-frame equality, native GIF and 60-frame Illustration MP4; strict native Scene MP4, all seven entrances, Hold/Exit, SRT/TXT and a native 120-frame Story MP4 with exact embedded audio and full FFmpeg decode.
- Browser tests in isolated Edge exercised all eight drawing/entrance choices, Exit/Hold, SRT/TXT editing/import/export and exact inactive caption frames, Scene and Story save/reopen, title draft protection, failure/cancellation/blocked-download behavior (picker/stream double where documented, actual browser fallback), exact capacity and unused-asset removal/undo, 1366x768 and 1920x1080 portrait/landscape Scene layouts with all tracks, native hand inspector, and a real native GIF download for Scene and Story. GIFs each had four 100 ms samples, exact response SHA and preflight receipt, no MP4 request. Real ink advisory UI tested threshold changes, neutral/magenta, unchanged source and native extraction. The Story UI exported 135 frames with two separate native WebAudio starts and 216,000 audio samples per channel; bounded native/browser frame MAE was 0.660/255. No page errors were reported by these completed smoke cases. Prior small fixture count and context-selection wait expectations were adapted to the public cactus/current workspace, not production behavior.
- Native optimization proof used 21 forward/backward B2 frame samples with duplicate instances, partial/settled ink, exit, camera, caption and hand. Warm public canonical PNG SHA/bytes and evaluation equaled cold public native renders; private MP4 PNG bytes carried their own SHA and decoded RGBA pixels/evaluation were exactly equal to canonical. The 16 MiB static decode cache admitted four entries, 18 hits, four misses, peak 3,840,000 decoded bytes, zero bytes retained at disposal. Story native tests also exercised canonical vs private transport and mixed-mode gap caching. These bounded public cases do not establish a general render speed, RSS improvement, five-minute production guarantee or artistic certification.

Repeat the documented required-mode public smoke. Set TRAZO_PUBLIC_ARTIST_UI=1 in addition to the prior optional UI flags to run the public ink, save, size, viewport, GIF, title and hand smoke cases. Run the Python suite after the public smoke generates the ignored cactus .trazo as documented; no private fixture is needed.


## Story transitions and shared Studio header

The public edition was exercised with the included cactus extracted anew by the actual local runtime, synthetic test geometry and PCM only. No private artwork, roadmap, receipts or source history was imported.

- Required-mode HTTP regression passed Illustration and Scene extraction, previews, GIF/MP4, all seven entrances, Hold/Exit, captions and the existing 120-frame native Story export. The new inserted crossfade preserved both original native endpoint PNG hashes and the exact Scene documents, and deterministic reverse seeks matched. A bridge-only six-source-frame GIF passed sample-index, canonical preflight digest, file SHA and full decoded duration checks. The new 126-frame H.264 Story MP4 carried 201,600 audio samples per channel, and FFmpeg fully decoded its silent test audio and video. Live transition capabilities and OpenAPI digest matched the required contract.
- The two header Edge tests covered the three workspaces at 900, 1366 and 1920 px in two themes (18 combinations), actual browser file chooser, workspace navigation, title/Undo/Redo, cancel/failed write and missing/blocked file save. The File System Access write stream is an explicit test double; no claim about operating-system save-dialog interaction is made.
- The new Story Edge test verified all seven effects, native/browser maximum mean channel error below 1.003/255 for those samples, portrait framing, exact save/reopen and Undo/Redo, native PNG delivery, and two WebAudio starts only outside the added silent interval. The legacy Story Edge regression retained exact black endpoints, maximum sampled mean channel error below 0.660/255, and successful native 135-frame MP4 with 216,000 audio samples per channel. No page errors or interactive preview-frame HTTP requests occurred.
- The independent cross-version Node oracle compared against an archive of the preceding PUBLIC commit 8afc15ff, including exact legacy canonical JSON, fingerprints, mapping and native PNG SHA. The full public HTTP smoke includes 21 existing native tests; the additional focused Node run passed 21/21 (transition logic, renderer, legacy oracle, document and delivery). Focused Python contract, native orchestration and exact PCM tests passed 38/38; organizer installation verifier passed 85/85. These bounded tests do not certify every production, clean OS installation, actual five-minute rendering or audio crossfade.

Run python tests/public_smoke.py in required contract mode, with FFmpeg on PATH, and set TRAZO_PUBLIC_TRANSITION_HEADER_UI=1 to exercise the four additional Edge tests. The cross-version oracle in tests/story-transitions-independent.test.cjs requires an extracted Git archive of the public baseline 8afc15ff2b781ac18f8832d5d962b346d70df6b1; set TRAZO_BASELINE_NATIVE_ROOT to that directory, and NODE_PATH to the current checkout's studio/headless/node_modules. This is a public baseline, not a private project fixture. All generated artifacts remain under ignored .work/.


## Automatic Scene camera framing and Final overview

The current public update was exercised with two placements of the included public cactus, extracted anew by the public runtime. The independent camera logic and affected native regression completed 44/44 tests (nine specific automatic camera tests), including existing Scene entrance/exit, subtitles, Story preparation, project delivery and native drawing-hand coverage. The complete required-mode public HTTP regression passed, including Illustration and Scene export, legacy and chained Story transitions and native GIF/MP4 delivery.

The new isolated Edge test exercised fresh empty save/reopen with automatic camera placement, ordinary native camera keys, a saved Final overview, seven native/browser frame comparisons, deterministic repeated seeking and exact editable reopen. The maximum measured mean channel error was 0.084/255, the final overview arrival/held PNG hashes matched, and zero page errors were recorded. The missing-receipt negative case rejected. The exact saved native Scene exported a 300-frame, 960 x 540 H.264 MP4 (10 seconds, 30 fps) and decoded in full without errors. Public organizer integrity verification passed 85/85.

Automatic camera authoring is a Studio editing convenience, not a Headless planning API. Scene timing and audio are not extended automatically. The tests use a bounded public fixture; they do not prove visual quality for every source or establish five-minute production throughput. To repeat the actual camera browser and MP4 checks, set TRAZO_PUBLIC_CAMERA_UI=1, use the required-mode public_smoke.py as documented above, and provide FFmpeg/ffprobe on PATH. The test extracts and uses the published cactus rather than a private archived project.

## Scene framing, scaling, timeline zoom and format controls

The independent public source update was verified with the included public cactus extracted anew by the public runtime, two placements and synthetic test PCM. No private source history, artwork, projects, production media or receipts were imported. Locked Headless dependencies installed offline. Organizer integrity passed 85/85. The full public Node suite passed 181/181 (including the independent preceding public source oracle); full Python suite passed 103 tests and seven subtests, with two existing FastAPI lifecycle deprecation warnings.

- Required-mode public native HTTP smoke passed Illustration, Scene and Story export (PNG, GIF and MP4), exact reopening, all entrance modes, strict MP4 preflight, contract and transition audio boundaries. The native camera viewer smoke exported an editable 300-frame H.264 MP4 at 960 x 540 (10 seconds, 30 fps), which decoded in full. Fixed and automatic shot ownership, split clips for one instance, manual legacy keys, clamping, Set camera, preview return, undo and Basic/Advanced lane alignment passed isolated Edge tests. No page errors were reported.
- Browser wheel scaling preserved placement timing, source and camera ownership; undo, cancelled gesture and Ctrl-wheel left the expected document state. Timeline Fit and time zoom aligned all six lanes at 900, 1366 and 1920 px, worst observed lane error 0.013 px; exact frame-101 scrub and view-only save byte identity passed at all three sizes. Native preview comparison also passed at 1366 px. Format selector verified square, no-op selection, boundary warning, undo/redo, custom draft, fixed framing and background preservation at all three tested widths; extended exact native comparison and manual keys/MP4 guards ran at 1366 px. No page errors in those tests.

To repeat the browser cases, set TRAZO_PUBLIC_CAMERA_UI=1 and TRAZO_PUBLIC_SCENE_UX_UI=1, use the public required-mode smoke (`python tests/public_smoke.py`), FFmpeg/ffprobe on PATH and Node dependency resolution from this checkout's `studio/headless/node_modules` (NODE_PATH). The generated public fixture and test outputs remain under ignored `.work/`. This bounded verification does not certify every artwork, clean OS installation, packaged application, macOS or production render throughput.


## Local MCP adapter source and native fixes

The public source branch includes only the reviewed bridge source, optional setup-helper source, seven affected native modules and portable synthetic regressions; no secure launcher/package, private source history, media, receipts or binaries. The ordinary source edition remains separate from the secure packaged runtime.

- Public locked Node dependencies installed offline. Full Node regression: 190/190 (188 standard test cases plus 2 audio-preview cases). Public Python regression: 142 tests and 49 subtests, plus 8 new synthetic exact sample-range tests, all passed. Two existing FastAPI lifecycle warnings.
- Organizer integrity: 85/85, with active source pins and nested manifest/SHA256SUMS recomputed from actual public bytes.
- Required-mode native HTTP smoke: public cactus extraction, exact editable reopen, GIF/MP4, all seven entrance modes and strict preflight; SRT/TXT, native Story and inserted bridge PNG/GIF/MP4 with audio passed. The independent public baseline oracle was included. No new browser UI claim is made for this bridge source update.
- A separate reviewed Windows package exercised the MCP protocol with 98 successful operations of 101, one expected safety reject, two apply operations not exercised for lack of safe candidates; a native 60-second Story was decoded after an initial transient render stall and retry. This is separate evidence, not proof that the public source checkout can launch that secure runtime. Individual AI desktop hosts and public package distribution remain unverified.

See [MCP guide](docs/MCP-LOCAL-AGENT.md) for limitations and the operator sequence. All generated public regression artifacts remain outside tracked source.

## RC17 progressive MCP and retained documents

The public source now includes the eight-tool bridge with manifest-bound essential discovery, explicit full compatibility, paged operation schemas and bounded transient editable snapshots. Nine allowlisted source/test files are identical to the validated private source; the public guide and onboarding notes retain the independent source-edition scope. No installer, runtime binaries, private project, user media or internal audit fixture is included.

- Focused public MCP regression: 59 tests and 36 subtests passed; organizer integrity 85/85. A separate verified test runner supplied pytest; the public runtime itself was used for the required-contract HTTP smoke. Illustration extraction and exact reopening, PNG/GIF/MP4, all seven entrances, strict preflight, SRT/TXT, native Story and inserted bridge audio passed, as did 21 native Node tests.
- Three native Scene hand tests passed. Real isolated Edge preview in landscape, portrait and square verified optional hand toggling, unchanged timelines, exact clear/undo and Story inheritance. The native UI export of the included public cactus at 640x360, 30 fps, 150 frames (5 s) decoded completely; zero browser errors. Public README limitation corrected to retain regional color limitation while accurately describing the optional native hand.
- Real GitHub Copilot sessions on a separate owner-local RC17 package independently completed the same 10-second brief with two fixed models and different artistic choices. This is not a public package installation test, a universal host/model certification, or a quality-equivalent billing comparison. The native API remains version 1 and the product 0.1.0.
