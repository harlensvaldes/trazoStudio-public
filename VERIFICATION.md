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

Repeat from the repository root:

    npm ci --prefix studio/headless
    node --test tests/*.test.cjs tests/test_scene_audio_preview.cjs
    python agents/organizador-trazos/verify_install.py --target . --module studio/herramientas/trazos-deterministas --organization-root .
    python -m pytest -q tests/test_headless_contract_gate.py
    python tests/public_smoke.py

The HTTP smoke starts a temporary service on a free loopback port and requires FFmpeg/ffprobe on PATH. The contract test uses pytest and HTTPX when necessary. Use a disposable checkout. No external publication, private project modification or third-party account is performed by these tests.
