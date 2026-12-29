# Public-edition smoke test

This edition is a separate, source-only snapshot. Historical private tests are not release certificates.

On Windows x64, with Python 3.12 and Node 22:
- npm ci using the tracked Headless lockfile completed and native Canvas instantiated.
- 66/66 focused Node tests passed (animation, motion, timeline, editor document and group operations).
- Organizer installation verifier: PASS, 85 files from the pinned contract; native Codex recognition and artistic competence were not tested.
- Live local HTTP smoke: Studio landing HTML, product and Discovery endpoints; original cactus download; source creation, official mask simulation and application, extraction, save and reopen; eight actual 320x240 Headless frames (4 pointer slots x 2 motion modes) and repeated frame pixel equality.
- Headless GIF decoded at 320x240 (25 frames) and MP4 H.264 at 320x240 (60 frames). Download SHA-256 matched each manifest.

A fresh Python 3.12 virtual environment was installed from the hash-locked Windows dependencies (cached wheels, 29 packages, pip check PASS). The full local HTTP smoke was repeated using that environment, including complete FFmpeg decode. A fresh Chromium test session loaded the default image, generated layers through Studio UI, downloaded and reopened a .trazo project, opened Animate, verified the updated default pointer loaded at its expected dimensions, and reported zero page errors. This verifies a clean virtual environment on the existing Windows computer, not a clean operating-system installation. No new Mac, Linux, Docker, public SaaS, or installer validation is claimed. No original private graphical assets or rendered videos are included.

Repeat:
    npm ci --prefix studio/headless
    node --test tests/*.test.cjs
    python agents/organizador-trazos/verify_install.py --target . --module studio/herramientas/trazos-deterministas --organization-root .
    python tests/public_smoke.py

The smoke starts a temporary service on a free loopback port and requires FFmpeg/ffprobe on PATH. It writes no production project or external message. Use a disposable test checkout.
