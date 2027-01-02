# Local MCP adapter — source preview

TrazoStudio exposes its native work through an additive MCP stdio bridge, with eight discovery-driven tools for the 101 non-discovery native operation IDs. A reviewed compatible secure Windows application package is required: the bridge pins the supported embedded runtime and secure local launcher/boundary, and Media Tools if used. The required package, its secure launcher, installer and media binaries are not included in this public source edition. Running the ordinary development server from this checkout is **not** a substitute. Do not remove the pins or expose the ordinary local HTTP service to a network. No specific desktop AI client is certified by this source preview.

## Artist workflow

1. With an independently obtained compatible reviewed package and trusted adapter, select an existing dedicated project folder on local NTFS. Copy only authorized input artwork, script and audio into it. Never authorize a drive root, home directory, package folder or untrusted shared folder.
2. The optional [onboarding helper source](../studio/mcp/onboarding/README-ONBOARDING.md) prepares a configuration for a local stdio-capable host. Review the selected workspace and explicit consent; the helper does not edit client settings. The adapter starts only with explicit `--authorize-local-agent` and host permissions remain applicable. The adapter's `--check` validates setup without starting the engine.
3. Restart the host after configuration. Have the assistant call `trazo_status`, read and acknowledge the active native contract, and discover the exact operations for the brief. Provide your own illustrations if the host cannot generate images. This engine is not an image-generation service.
4. Require editable project files, native preflight, actual rendered image/video review and final human approval. A geometric preflight is not artistic approval. The bridge has no publishing tool.
5. Revoke permission by stopping/disabling this MCP server in the AI host and verifying the process stopped; removing configuration alone does not stop an already running process. Existing files are retained.

No TrazoStudio account, API key, password or user-visible secret is needed by this bridge. The host/model provider may independently require an account and may receive tool responses, selected document data, paths and visual previews. The bridge itself starts a dedicated authenticated numeric loopback process, not a public listener, and does not upload data. Its workspace policy refuses traversal, reparse points, remote volumes and overwrite; it is not an OS sandbox for unrelated host shell/filesystem tools or other programs running under your account.

## Agent workflow

The default `essential-v1` discovery profile is defined by the manifest-bound native [engine contract](../studio/headless/ENGINE-CONTRACT.md). The bridge internally verifies all installed references and the operator manual; this does not prove that the assistant read unrequested material. Native protections are unchanged.

- `trazo_status`: real engine, workspace and capability state.
- `trazo_begin_contract`: read `essential_guide`, context, `contract_digest` and `essential_digest`. Explicit `profile: "full"` retains the legacy complete guide/inventory.
- `trazo_read_reference(context, reference, offset?)`: exact, hash-verified reference, manual or engine guide; essential mode pages by character offset. Follow `next_offset` until null when reading the whole reference.
- `trazo_ack_contract(context, contract_digest, essential_digest?)`: acknowledge both digests in essential mode. Full mode requires delivery of the complete references/manual before ack. Rebootstrap if the installed contract changes or the process restarts. Acknowledgment is not proof of comprehension.
- `trazo_list_operations(context, category?, prefix?, offset?)`: bounded operation summaries, follow `next_offset`.
- `trazo_describe_operation(context, operation, variant?, section?, schema_name?, condition_index?, offset?)`: discover the exact request, applicable variant, named component schemas and conditions. Discover the selected variant before executing it. Full mode without section/offset retains the full descriptor.
- `trazo_call`: use exact described native operations, request shapes and fingerprints. There is no arbitrary HTTP or custom-header tool. Native operations are serialized; never guess endpoints or bypass the workflow.
- `trazo_snapshot`: explicitly save or release a temporary retained native Scene/Story. For native create/apply operations, `retain:{}` returns a session-scoped immutable reference, fingerprint and digest; use the reference in the next native body. `retain:{"replace":"<previous handle>"}` replaces only after successful native edit and retention. Save exact JSON via `trazo_snapshot` action `save` to a new relative file; never overwrite. Eight handles and 64 MiB retained bytes, combined request budget enforced. Cancellation, new context or close clears unsaved snapshots. On capacity failure the original input remains unchanged; a late cancellation can race with complete atomic publication, so reconcile before retrying. Exact native preflight remains mandatory.

See the [operator manual](../studio/headless/OPERATOR.md). If Media Tools are unavailable or fail verification, audio import and MP4 are refused; editable work and supported PNG/GIF remain available. Optional `--disable-media` explicitly disables the encoder. No executable override or automatic dependency download.

Normal tool deadlines are bounded at 180 seconds; native Scene/Story MP4 deadlines are 1500/1980 seconds respectively. Host tool timeouts must allow those operations; the helper proposes 2100 seconds. A timeout is not proof of success: inspect actual state before any retry, never automatically retry an uncertain mutation.

The native Scene audio import can request an exact slice via both `startSample` (0..43,200,000) and `sampleCount` (1..8,640,000), in the canonical 48 kHz stereo grid. Partial slices are rejected. Whole-file import retains its 180-second bound without silent truncation.

## Evidence and limits

Behavioral proof on a separately packaged reviewed Windows runtime exercised 101 discovered operations: 98 successful calls, one expected safety rejection and two apply operations not exercised because no safe candidate existed. It produced a native 60-second 960×540, 30 fps Story (1,800 frames), including camera, transitions and stereo 48 kHz audio; a transient render stall required cancellation and retry. This is not a guarantee of all operations, long-render reliability or launch readiness. The public source unit/regression suites and ordinary native smoke are independent of this packaged proof. The official MCP Python SDK was used as the independent client; Codex and Claude host-specific setup and runtime remain separate verification gates. See the [MCP local-server documentation](https://modelcontextprotocol.io/docs/develop/connect-local-servers) and [Codex MCP documentation](https://developers.openai.com/codex/mcp).

A separately reviewed RC17 owner-local package was exercised on the real GitHub Copilot host using the same two-image brief in two distinct sessions: both produced editable native 10-second Stories and decoded MP4s, with independent model choices. This is bounded evidence, not certification of every host, model or public source installation. The public source checkout does not include that package.
