# TrazoStudio — The Visual Storytelling Engine

**Every great story starts with a stroke.**

![Dragon Barista — an original illustration drawn with TrazoStudio Headless](examples/public/dragon-barista.gif)

*Dragon Barista · Original Advanced Doodle with cel shading · 467 ordered strokes in seven semantic zones · 15-second native Headless GIF, rendered using the public edition with no post-production.*

TrazoStudio is a local illustration-to-whiteboard animation studio for creators and AI operators. It extracts editable centerline strokes from a raster illustration, separates ink and color, and lets you direct precisely what is drawn, when, and in what order. Studio and Headless operate on the same document, timeline and rendering logic.

This independent public source edition includes the December 2026 Illustration, Scene and Story runtime, with original, reproducible drawing-pointer assets and a new original cactus sample. It is not the historical Windows demo or an installer. Development history, private illustrations, internal work and production evidence are not included.

## Features

- **Studio:** import PNG/JPEG, inspect and correct the structural ink mask, extract editable strokes and color, inspect and select strokes, organize semantic groups and passes, edit order and direction, compare geometric alternatives, edit regions and colors.
- **Animation:** configurable drawing sequence, CLASSIC and NATURAL-LITE motion, microstroke reveal, opening and final hold, interactive preview and editable .trazo projects.
- **Scene:** compose multiple editable Illustrations in a .scene file, direct native stroke clips and zones, reorder and merge them, choose Draw strokes or seven entrance animations, set Hold/Exit, use automatic camera shots, fixed viewer framing or manual camera keyframes, zoom the timeline independently of the workspace, choose the visual canvas format, place separate Voice and Music tracks, and import/edit timed subtitles (SRT or estimated TXT). Interactive preview, timeline scrubbing, optional native drawing hand, verified MP4 and silent Quick Preview GIF export.
- **Story:** order complete editable Scenes in a `.story` file, select Cut, fade through black/white, crossfade or four directional push transitions, preview the global timeline, export a silent Quick Preview GIF or one native MP4 with embedded Scene audio and subtitles. Download and replace any Scene without losing editability.
- **Headless:** local HTTP API with discoverable operations, guarded edits, document versions, mask/geometry/color operations, timeline, rendering, and artifact download. Acknowledge the installed [engine contract](studio/headless/ENGINE-CONTRACT.md) before productive operations; see [the operator guide](studio/headless/OPERATOR.md).
- **Exports:** PNG, SVG, GIF and MP4 (FFmpeg installed separately).
- **AI operators:** project skills in .agents/skills and three agent profiles in agents and .codex/agents. See the [production procedure](docs/produccion-autonoma.md), [acceptance contract](docs/aceptacion-producciones.md) and [human Studio guide](docs/guia-studio.md).

## Quick start (Windows x64)

TrazoStudio runs locally. Install **CPython 3.12 x64** with the Windows Python launcher, **Node.js 22 x64** with npm, and a modern browser. Download the source ZIP from GitHub and extract the whole folder to a writable local directory, or clone this repository with Git. Do not start the software from inside the ZIP. Git is not needed if you choose the ZIP.

**Recommended:** double-click **Iniciar TrazoStudio.cmd**. It installs dependencies locally in the checkout (first setup needs Internet), verifies the local native runtime, and opens the actual ready address. Keep the console open and stop this instance with Ctrl+C. If port 8765 is already occupied, the updated launcher chooses another local port and reports it; an existing instance is not stopped.

The launcher also supports a non-installing runtime check and an explicit port:

    py -3.12 -m studio.launcher --check
    py -3.12 -m studio.launcher --no-browser --port 8877

Use its --offline option only when exact dependency packages or an installed verified local environment are available. If a lock or dependency check fails, restore the complete published checkout or fix the local dependency installation. Do not bypass the hash checks.

**Manual source setup (also works with the earlier source snapshot):** from the extracted repository root, run PowerShell commands:

    py -3.12 -m venv .venv
    .\.venv\Scripts\python.exe -m pip install --only-binary=:all: --require-hashes -r deploy/distribution/windows.lock
    npm ci --prefix studio/headless --ignore-scripts --no-audit --no-fund --omit=dev
    .\.venv\Scripts\python.exe -m uvicorn studio.app:app --host 127.0.0.1 --port 8765

Open http://127.0.0.1:8765 or the address printed by the launcher. Use another free port if necessary; do not expose the service to the Internet.

**Optional for native/professional MP4 and local audio:** separately install FFmpeg and ffprobe with the libx264 encoder and add both to PATH. Editing, PNG, SVG and GIF remain available without these tools. If tools are present but the capability probe cannot verify them (for example during heavy load), recheck on an idle computer; this is not proof that FFmpeg is absent.

Docker source recipe: deploy/portainer/Dockerfile. Build locally. No prebuilt container, Python wheels, Canvas binary, FFmpeg or codecs are distributed here. Windows is the primary tested development platform; macOS self-service is not verified. See [SECURITY.md](SECURITY.md) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Your first editable visual story

The Studio interface is in English. Start with the original cactus included in the repository, inspect its ink mask, generate and organize its strokes, preview the animation, and save an editable .trazo. Import it into Scene, compose and time a shot, save a .scene, then order complete Scenes in Story and save a .story. Reopen each downloaded project before relying on it; keep the editable files outside the program folder.

Follow the **[beginner Studio guide](docs/guia-studio.md)** and the shorter [hands-on strokes exercise](docs/tutorial-trazos.md). They use the actual included PNG, not missing screenshots or private example projects. Illustration offers professional PNG and MP4 up to 4K presets (actual aspect-dependent dimensions, maximum 4096 px per side and 16,777,216 pixels). Native Scene and Story MP4 are separate Full HD workflows, not 4K exporters.

## AI / Headless operators

Read the [engine contract](studio/headless/ENGINE-CONTRACT.md) before every new productive Headless run. At the actual local service, use **GET /api/headless/discovery/contract**, read the relevant manifest references and verify their digests, acknowledge the active challenge, and send the returned receipt on required operations. Discover exact route and schema details through **GET /api/headless/discovery**. Studio performs the handshake automatically; an AI client must follow this documented procedure and should not rely on every provider automatically loading a repository instruction file. The handshake is not evidence that the AI understood the contract or passed artistic acceptance.

Use the [operator guide](studio/headless/OPERATOR.md), the [autonomous production procedure](docs/produccion-autonoma.md), [acceptance contract](docs/aceptacion-producciones.md), and installed relevant skills before producing or delivering work.

### Local MCP adapter (source preview)

The [local MCP bridge guide](docs/MCP-LOCAL-AGENT.md) describes the nine discovery-driven tools, including verified optional artistic preparation and reversible, owner-authorized workflow. The bridge source and setup-helper source are included in this repository. A compatible reviewed secure Windows package/launcher is required and is not included in this source edition. An ordinary source checkout cannot be used as that package. No installer is offered here; do not bypass the runtime verification.

## Scope and limitations

Illustration, Scene and a bounded first Story implementation are included. Story accepts up to 24 editable Scenes of identical dimensions at 30 fps, with 600 frames per Scene, 9000 total frames and 64 MiB exact serialized Story bytes. The 9000-frame (five-minute) admission bound is not a measured five-minute production guarantee; no global audio track, audio crossfade or overlapping dissolve. Browser preview may buffer at Scene boundaries. Scene supports a 30 fps editable timeline up to 18,000 frames; native MP4 currently exports at most 600 frames (20 seconds), up to a 1920-pixel long edge and 2,073,600 pixels. Scene audio and native drawing hand are optional; no regional color in Scene yet. Individual artwork needs visual review. Thin marks may be lost, near-black fills may contaminate black ink, color reconstruction is approximate and geometric topology is not universally certified. The NATURAL-LITE model preserves deterministic motion logic; the four public pointer images are new and intentionally differ from historical private images. Historical examples and verification campaigns are not bundled, and their results are not a certification of this snapshot. No hosted service or public Internet deployment is supported.

## License

MIT for TrazoStudio source and the original sample/pointer artwork; retain third-party notices. The name and logo identify the project and do not imply trademark rights. Independently installed dependencies retain their own licenses. TrazoStudio is independent of VideoScribe and Sparkol.

See [verification scope and repeatable checks](VERIFICATION.md).

### Current artist workflow and production features

Illustration, Scene and Story now share safer Save / Save As behavior, exact project-size accounting, contextual editing and native delivery controls. Illustration detects broad neutral/magenta ink occupancy as a non-blocking advisory (it is not semantic fill detection). The current audiovisual [production skill](.agents/skills/produccion-audiovisual/SKILL.md), [deliverable validation skill](.agents/skills/validacion-entregables/SKILL.md) and optional [director profile](agents/director-audiovisual/CORE.md) can guide native productions. Scene and Story Quick Preview GIF is silent, 10 fps, at most 640 pixels and 15 seconds. The MP4 transport uses an internal lossless PNG path; public PNG frames and their canonical hashes remain unchanged. See [the engine contract](studio/headless/ENGINE-CONTRACT.md) for precise limits.

The shared Studio header keeps project controls, workspace switching, Undo/Redo and the title consistent. New Story transitions insert an explicit interval (default 0.5 s), preserving every original Scene frame and audio sample; previously saved fade-through-black transitions retain their original per-side behavior.
