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
