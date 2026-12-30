# Public-edition verification

This is an independently published source snapshot. It contains Illustration and Scene; private test fixtures, rendered projects and production evidence are not shipped.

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

Repeat from the repository root:

    npm ci --prefix studio/headless
    python agents/organizador-trazos/verify_install.py --target . --module studio/herramientas/trazos-deterministas --organization-root .
    python -m pytest -q tests/test_headless_contract_gate.py
    python tests/public_smoke.py
    node --test tests/*.test.cjs tests/test_scene_audio_preview.cjs

The HTTP smoke starts a temporary service on a free loopback port and requires FFmpeg/ffprobe on PATH. The contract test uses pytest and HTTPX when necessary. Use a disposable checkout. No external publication, private project modification or third-party account is performed by these tests.

The public HTTP smoke generates the cactus project locally under ignored `.work/`, then executes the native Entrance tests. To include Edge, install Playwright and a compatible browser; set `TRAZO_PUBLIC_ENTRANCE_UI=1` and optionally `TRAZO_BROWSER_EXECUTABLE` before running the HTTP smoke. The standalone browser test requires an explicit `TRAZO_SCENE_TEST_URL` for an isolated service.
