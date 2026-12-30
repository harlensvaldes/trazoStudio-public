# TrazoStudio — The Visual Storytelling Engine

**Every great story starts with a stroke.**

![Dragon Barista — an original illustration drawn with TrazoStudio Headless](examples/public/dragon-barista.gif)

*Dragon Barista · Original Advanced Doodle with cel shading · 467 ordered strokes in seven semantic zones · 15-second native Headless GIF, rendered using the public edition with no post-production.*

TrazoStudio is a local illustration-to-whiteboard animation studio for creators and AI operators. It extracts editable centerline strokes from a raster illustration, separates ink and color, and lets you direct precisely what is drawn, when, and in what order. Studio and Headless operate on the same document, timeline and rendering logic.

This independent public source edition includes the December 2026 Illustration, Scene and Story runtime, with original, reproducible drawing-pointer assets and a new original cactus sample. It is not the historical Windows demo or an installer. Development history, private illustrations, internal work and production evidence are not included.

## Features

- **Studio:** import PNG/JPEG, inspect and correct the structural ink mask, extract editable strokes and color, inspect and select strokes, organize semantic groups and passes, edit order and direction, compare geometric alternatives, edit regions and colors.
- **Animation:** configurable drawing sequence, CLASSIC and NATURAL-LITE motion, microstroke reveal, opening and final hold, interactive preview and editable .trazo projects.
- **Scene:** compose multiple editable Illustrations in a .scene file, direct native stroke clips and zones, reorder and merge them, choose Draw strokes or seven entrance animations, set Hold/Exit, edit camera keyframes, place separate Voice and Music tracks, and import/edit timed subtitles (SRT or estimated TXT). Interactive preview, timeline scrubbing and native MP4 export.
- **Story:** order complete editable Scenes in a `.story` file, select Cut or fade through black transitions, preview the global timeline and export one native MP4 with embedded Scene audio and subtitles. Download and replace any Scene without losing editability.
- **Headless:** local HTTP API with discoverable operations, guarded edits, document versions, mask/geometry/color operations, timeline, rendering, and artifact download. Acknowledge the installed [engine contract](studio/headless/ENGINE-CONTRACT.md) before productive operations; see [the operator guide](studio/headless/OPERATOR.md).
- **Exports:** PNG, SVG, GIF and MP4 (FFmpeg installed separately).
- **AI operators:** eleven project skills in .agents/skills and two agent profiles in agents and .codex/agents. See the [production procedure](docs/produccion-autonoma.md), [acceptance contract](docs/aceptacion-producciones.md) and [Studio guide](docs/guia-studio.md).

## Quick start (Windows x64)

Install CPython 3.12 x64, Node.js 22 x64 with npm, Git, and a modern browser. Install FFmpeg/ffprobe with libx264 separately if exporting MP4. Run in PowerShell:

    git clone https://github.com/harlensvaldes/trazoStudio-public.git
    cd trazoStudio-public
    py -3.12 -m venv .venv
    .\.venv\Scripts\python.exe -m pip install --only-binary=:all: --require-hashes -r deploy/distribution/windows.lock
    npm ci --prefix studio/headless
    .\.venv\Scripts\python.exe -m uvicorn studio.app:app --host 127.0.0.1 --port 8765

Open http://127.0.0.1:8765 and import your own image or use the included original cactus. The initial download requires Internet access. Open Scene or Story from the Studio header (http://127.0.0.1:8765/scene or http://127.0.0.1:8765/story). For Headless capabilities open http://127.0.0.1:8765/api/headless/discovery; the contract bootstrap is at /api/headless/discovery/contract. Stop the local service with Ctrl+C.

Docker source recipe: deploy/portainer/Dockerfile. Build locally. No prebuilt container, Python wheels, Canvas binary, FFmpeg or codecs are distributed here. Windows is the primary tested development platform; macOS self-service is not verified. See SECURITY.md and THIRD_PARTY_NOTICES.md.

## Scope and limitations

Illustration, Scene and a bounded first Story implementation are included. Story accepts up to 24 editable Scenes of identical dimensions at 30 fps, with 600 frames per Scene, 9000 total frames and 64 MiB exact serialized Story bytes. The 9000-frame (five-minute) admission bound is not a measured five-minute production guarantee; no global audio track, audio crossfade or overlapping dissolve. Browser preview may buffer at Scene boundaries. Scene supports a 30 fps editable timeline up to 18,000 frames; native MP4 currently exports at most 600 frames (20 seconds), up to a 1920-pixel long edge and 2,073,600 pixels. Scene audio is optional; no hand animation or regional color in Scene yet. Individual artwork needs visual review. Thin marks may be lost, near-black fills may contaminate black ink, color reconstruction is approximate and geometric topology is not universally certified. The NATURAL-LITE model preserves deterministic motion logic; the four public pointer images are new and intentionally differ from historical private images. Historical examples and verification campaigns are not bundled, and their results are not a certification of this snapshot. No hosted service or public Internet deployment is supported.

## License

MIT for TrazoStudio source and the original sample/pointer artwork; retain third-party notices. The name and logo identify the project and do not imply trademark rights. Independently installed dependencies retain their own licenses. TrazoStudio is independent of VideoScribe and Sparkol.

See [verification scope and repeatable checks](VERIFICATION.md).
