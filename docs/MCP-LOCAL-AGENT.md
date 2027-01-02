# Local MCP adapter — source preview

TrazoStudio exposes its native work through an additive MCP stdio bridge, with seven discovery-driven tools for the 101 non-discovery native operation IDs. A reviewed compatible secure Windows application package is required: the bridge pins the supported embedded runtime and secure local launcher/boundary, and Media Tools if used. The required package, its secure launcher, installer and media binaries are not included in this public source edition. Running the ordinary development server from this checkout is **not** a substitute. Do not remove the pins or expose the ordinary local HTTP service to a network. No specific desktop AI client is certified by this source preview.

## Artist workflow

1. With an independently obtained compatible reviewed package and trusted adapter, select an existing dedicated project folder on local NTFS. Copy only authorized input artwork, script and audio into it. Never authorize a drive root, home directory, package folder or untrusted shared folder.
2. The optional [onboarding helper source](../studio/mcp/onboarding/README-ONBOARDING.md) prepares a configuration for a local stdio-capable host. Review the selected workspace and explicit consent; the helper does not edit client settings. The adapter starts only with explicit `--authorize-local-agent` and host permissions remain applicable. The adapter's `--check` validates setup without starting the engine.
3. Restart the host after configuration. Have the assistant call `trazo_status`, read and acknowledge the active native contract, and discover the exact operations for the brief. Provide your own illustrations if the host cannot generate images. This engine is not an image-generation service.
4. Require editable project files, native preflight, actual rendered image/video review and final human approval. A geometric preflight is not artistic approval. The bridge has no publishing tool.
5. Revoke permission by stopping/disabling this MCP server in the AI host and verifying the process stopped; removing configuration alone does not stop an already running process. Existing files are retained.

No TrazoStudio account, API key, password or user-visible secret is needed by this bridge. The host/model provider may independently require an account and may receive tool responses, selected document data, paths and visual previews. The bridge itself starts a dedicated authenticated numeric loopback process, not a public listener, and does not upload data. Its workspace policy refuses traversal, reparse points, remote volumes and overwrite; it is not an OS sandbox for unrelated host shell/filesystem tools or other programs running under your account.

## Agent workflow

- `trazo_status`: real engine and capability state; use it to identify available formats.
- `trazo_begin_contract`: installed manifest digest, guide, references and context.
- `trazo_read_reference(context, reference)`: read every advertised reference and `operator-manual`; bytes are checked against the installed digest.
- `trazo_ack_contract(context, contract_digest)`: acknowledge those verified references before productive use. Renew explicitly if the receipt expires; bootstrap again when the native contract changes or process restarts. Acknowledgment is not proof of comprehension.
- `trazo_list_operations(context, category?)`: discover native IDs, intents and categories.
- `trazo_describe_operation(context, operation)`: inspect exact native input schema, identity, prerequisites and replay guidance before calling.
- `trazo_call`: use the exact described contract; there is no arbitrary HTTP or custom-header tool. Follow the described workspace file references and output limits; never guess endpoints or bypass the workflow.

Use the native [engine contract](../studio/headless/ENGINE-CONTRACT.md) and [operator manual](../studio/headless/OPERATOR.md). The native guide describes the existing native HTTP engine, not this additive bridge. If Media Tools are unavailable or fail verification, audio import and MP4 are refused; editable work and supported PNG/GIF remain available. Optional `--disable-media` explicitly disables the encoder. No executable override or automatic dependency download.

Normal tool deadlines are bounded at 180 seconds; native Scene/Story MP4 deadlines are 1500/1980 seconds respectively. Host tool timeouts must allow those operations; the helper proposes 2100 seconds. A timeout is not proof of success: inspect actual state before any retry, never automatically retry an uncertain mutation.

The native Scene audio import can request an exact slice via both `startSample` (0..43,200,000) and `sampleCount` (1..8,640,000), in the canonical 48 kHz stereo grid. Partial slices are rejected. Whole-file import retains its 180-second bound without silent truncation.

## Evidence and limits

Behavioral proof on a separately packaged reviewed Windows runtime exercised 101 discovered operations: 98 successful calls, one expected safety rejection and two apply operations not exercised because no safe candidate existed. It produced a native 60-second 960×540, 30 fps Story (1,800 frames), including camera, transitions and stereo 48 kHz audio; a transient render stall required cancellation and retry. This is not a guarantee of all operations, long-render reliability or launch readiness. The public source unit/regression suites and ordinary native smoke are independent of this packaged proof. The official MCP Python SDK was used as the independent client; Codex and Claude host-specific setup and runtime remain separate verification gates. See the [MCP local-server documentation](https://modelcontextprotocol.io/docs/develop/connect-local-servers) and [Codex MCP documentation](https://developers.openai.com/codex/mcp).
