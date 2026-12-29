"""Operational semantics not expressible by the generated HTTP schemas.

Keys are existing FastAPI route names, and now also stable discovery IDs. No
request types, defaults, paths or numerical validation limits are authored here.
"""
from __future__ import annotations

CATEGORIES = {
    "project": "Project and session",
    "prepare": "Prepare",
    "strokes": "Strokes",
    "color": "Color",
    "animate": "Animate",
    "deliver": "Deliver",
    "execution": "Execution infrastructure",
}

# id | effect | requirements in addition to the session | short description
# An item such as proposal is a client precondition, not inferred document state.
GROUPS = {
"project": """
create_session|resource||Open an empty, expiring session.
close_session|release||Close the session, cancel its active jobs and release preparations.
open_project|replace|project_v1|Open a saved project and replace the active document; refresh identity.
create_source_project|replace|image_source|Import a PNG or JPEG as the master image without extracting strokes.
create_blank_project|replace||Create a blank canvas without extracted strokes.
session_state|read||Read identity, counts and a page of stroke summaries without path data.
undo|edit|document,undo_available|Undo the latest reversible edit using the current identity.
redo|edit|document,redo_available|Redo the latest undone edit using the current identity.
document_readiness|read||Inspect snapshot-scoped document prerequisites without returning the document.
""",
"prepare": """
mask_options|read||Read detector modes, brush limits and experimental controls.
mask_status|read|document|Read source provenance, accepted mask, extraction freshness and current edits.
simulate_mask|proposal|document|Calculate a mask alternative without applying or extracting it.
list_mask_simulations|read|document|List the mask alternatives known to this session.
discard_mask_simulation|resource|document,mask_simulation|Discard a mask alternative; do not discard an accepted alternative needed for generation.
mask_visual|evidence|document,mask_simulation|Read PNG evidence of the master, detector, effective mask, edits or a comparison.
apply_mask|edit|document,mask_simulation|Accept an eligible mask; this is not extraction and can make layers stale.
generate_from_mask|edit|document,accepted_mask|Explicitly extract strokes and generate layers using an accepted current mask.
""",
"strokes": """
set_stroke_width|edit|document,geometry,stroke_ids|Change the physical width of known strokes, in document pixels.
inspect_organization|read|document|Read a paginated stroke inventory; request geometry data only when needed.
query_organization|read|document,geometry|Filter known strokes and obtain their IDs without editing the drawing.
select_organization|resource|document,geometry|Create an operational selection, not a document edit.
simulate_organization|proposal|document,geometry|Simulate a reordering, reversal, grouping or zoning proposal and read its integrity verdict.
apply_organization|edit|document,geometry,proposal|Apply the reviewed organization proposal to the expected revision.
organization_request_status|read|document,request_id|Look up the receipt for an organization request in this session.
diagnose_organization|proposal|document,geometry|Build a bounded geometry diagnostic; an incomplete report is not certification.
diagnostic_organization_results|read|document,diagnostic|Filter the known diagnostic results.
diagnostic_organization_evidence|evidence|document,diagnostic|Read evidence for one current geometry finding.
compare_organization_geometry|evidence|document,geometry|Compare geometry using the official diagnostic configuration.
reconcile_organization|read|document,receipt|Reconcile an organization receipt after an uncertain response.
find_merge_candidates|read|document,geometry|Identify potential merges without mutating geometry.
simulate_deletion|proposal|document,geometry|Simulate deletion of known strokes and inspect its integrity report.
apply_deletion|edit|document,geometry,proposal|Apply reviewed stroke deletion; inspect integrity and R0 before and after.
simulate_merge|proposal|document,geometry|Simulate a stroke merge; keep the original until the result is reviewed.
apply_merge|edit|document,geometry,proposal|Apply a reviewed merge without replacing the document.
compaction_status|read|document|Read active reference, calculation and historical compaction status.
calculate_compaction|proposal|document,geometry|Calculate adaptive-compaction alternatives; a successful calculation does not apply them.
list_compaction_states|read|document,compaction_calculation|List state 0 and any calculated alternatives.
get_compaction_state|read|document,compaction_calculation|Read one calculated state, its guards and metrics.
compare_compaction_states|evidence|document,compaction_calculation|Compare two states without applying either; R0 may serve as a comparison reference.
select_compaction_state|resource|document,compaction_calculation|Set the provisional selection; state 0 keeps the active drawing.
apply_compaction|edit|document,compaction_calculation|Apply a reviewed state and explicitly accept only warnings the service allows.
compaction_visual|evidence|document,compaction_calculation|Read official SVG or PNG compaction evidence and its provenance.
""",
"color": """
color_options|read||Read available color controls, modes and evidence views.
color_status|read|document|Inspect applied settings, current layers and pending regeneration.
configure_color|edit|document|Update color settings without regenerating layers.
simulate_group_color|proposal|document,current_extraction,color_layers|Simulate region recoloring or simplified color edits; no document changes yet.
simulate_transfer_color|proposal|document,magenta_ink,reference_image|Simulate transfer from a PNG or JPEG reference against magenta structural ink.
list_color_simulations|read|document|List color alternatives and their freshness without image payloads.
get_color_simulation|read|document,color_simulation|Inspect one color proposal, optional palette and region information.
select_color_simulation|resource|document,color_simulation|Select a provisional color alternative; selection does not apply color.
discard_color_simulation|resource|document,color_simulation|Discard a provisional alternative without changing layers.
apply_color|edit|document,color_simulation|Apply a reviewed color alternative. Transfer can leave generated layers pending.
color_visual|evidence|document,color_simulation_or_accepted|Read cropped color, layer, reference or comparison PNG; use accepted for generated layers.
""",
"animate": """
visual_options|read||Read timeline profiles, dimensions, timing, frame limits and render backend.
visual_status|read|document|Inspect audiovisual configuration and available prerequisites.
configure_visual|edit|document|Store explicitly chosen playback or video settings.
visual_sequence|read|document,geometry|Read a paginated animation sequence in official timeline order.
visual_evaluate|read|document,geometry|Evaluate the scene at one frame index or time in milliseconds.
visual_frame|evidence|document,geometry|Render one official timeline frame as PNG with provenance headers.
visual_samples|evidence|document,geometry|Read a bounded JSON sample set containing PNG bytes and timeline metadata.
create_preparation|resource|document,geometry|Prepare a reusable, worker-bound snapshot for visual inspection.
evaluate_prepared|read|document,preparation|Evaluate an already prepared snapshot; do not send the full document.
frame_prepared|evidence|document,preparation|Render one prepared snapshot frame as PNG.
release_preparation|release|preparation|Release an ephemeral preparation; it is not saved with the document.
""",
"deliver": """
export_project|read|document|Read a full saved project envelope; prefer session state for metadata only.
export_options|read||List delivery formats, options, effective limits and encoder availability.
export_preflight|read|document,format_prerequisites|Validate a requested format and exact identity without starting an export.
create_export|async|document,format_prerequisites|Start one export from an immutable document snapshot; poll the returned job ID.
download_export|evidence|succeeded_export_job|Download the verified binary artifact; use the manifest MIME, size and digest.
""",
"execution": """
capabilities|read||Read the legacy v1 capability catalogue. New clients should use progressive discovery.
execution_capabilities|read||Read effective resource limits and local worker-pool state.
create_job|async|document,geometry|Queue an inspection-frame batch; this is not MP4 or GIF production.
job_status|read|job|Read state, actual progress, failure and whether the result belongs to an earlier session generation.
cancel_job|resource|job|Request cancellation and poll until terminal before releasing the job.
job_result|read|succeeded_job|Read the export manifest or, for inspection jobs, the bounded frame result.
release_job|release|terminal_job|Release a terminal job and delete its ephemeral artifact when present.
discover_service|read||Identify the service and find public capability categories and contract links.
discover_operations|read||Browse paginated operations and explicitly unavailable capabilities.
discover_operation|read||Read one operational contract and, optionally, its reusable OpenAPI components.
discover_errors|read||Look up stable error semantics and safe recovery guidance.
discover_manual|read||Read the self-contained operator manual served by this service.
""",
}

OPERATIONS: dict[str, dict] = {}
for category, lines in GROUPS.items():
    for line in lines.strip().splitlines():
        name, effect, requires, summary = line.split("|")
        if name in OPERATIONS:
            raise RuntimeError(f"Duplicate discovery operation {name}")
        OPERATIONS[name] = {"category": category, "effect": effect,
                            "prerequisites": requires.split(",") if requires else [], "summary": summary}

# Conditional or experimental subsets remain explicit even when the route exists.
EXPERIMENTAL = {
    "mask_options": "/api/headless/mask/options#experimental",
    "simulate_mask": "/api/headless/mask/options#experimental",
    "color_options": "/api/headless/color/options#experimental",
    "simulate_group_color": "region edits",
    "simulate_transfer_color": "reference color transfer",
    "export_options": "paint_zip",
    "export_preflight": "paint_zip",
    "create_export": "paint_zip",
}

UNAVAILABLE = {
    "audio_export": ("deliver", "Embedded audio export is not implemented."),
    "scene_story": ("animate", "Scene and story orchestration are not implemented."),
    "mcp": ("execution", "MCP is not implemented; this is the HTTP contract."),
    "image_gateway": ("prepare", "Automatic master-image generation is not part of this API."),
    "durable_jobs": ("execution", "Jobs and artifacts do not have durable restart recovery."),
    "native_gui_parity": ("project", "Some Studio workflows are only partially exposed; do not infer availability from Studio."),
    "separate_ink_import": ("prepare", "A saved project may carry an ink source; direct second-image upload is not exposed here."),
    "color_fidelity_certification": ("color", "Manual visual comparison is exposed; automatic artistic fidelity certification is not."),
}

# Only audited replay tables, never guess from the presence of a request_id.
REPLAY = {
    "apply_organization": "Replay is scoped to the current session and exact proposal; inspect the request receipt first if uncertain.",
    "apply_mask": "Replay a retained request only with the same request_id, expected identity and body.",
    "generate_from_mask": "A retained identical request can replay; inspect mask status before deciding to regenerate.",
    "configure_color": "Exact-body replay uses the retained session receipt for request_id.",
    "apply_color": "Exact-body replay uses the retained session receipt for request_id.",
    "configure_visual": "Exact-body replay uses the retained session receipt for request_id.",
    "create_preparation": "Matching request_id can reuse a current retained preparation; if it is gone, creation may allocate another.",
    "create_job": "Matching request_id reuses a retained job in the same session. Once released/expired, no durable replay is promised.",
    "create_export": "Matching request_id reuses a retained job in the same session. Once released/expired, no durable replay is promised.",
}

OPTIONS = {"prepare": ("mask_options",), "color": ("color_options",),
           "animate": ("visual_options", "execution_capabilities"),
           "deliver": ("export_options",), "execution": ("execution_capabilities",)}

RULES = {
    "create_source_project": ["The source is base64 without a data-URL prefix; declared MIME and decoded image must match."],
    "open_project": ["Pass the project JSON envelope as project, not its filename, ZIP, or base64 .trazo.", "Use the returned identity; old transient handles do not carry over."],
    "session_state": ["Do not use the project fingerprint in the expected.fingerprint field."],
    "simulate_mask": ["Parameters omitted from configuration use the official model/defaults. Mask evidence does not certify artistic quality."],
    "apply_mask": ["Acceptance and generation are separate writes. Read the resulting identity before generating."],
    "generate_from_mask": ["Use accepted mask id and the post-acceptance expected identity. Generation explicitly replaces layers and extracted geometry/organization; save a copy before updating an organized project.", "Disconnected foreground is preserved without an area cutoff; color/options describes exterior-background policy and noise limits. Opening an existing project does not regenerate its stored color."],
    "calculate_compaction": ["Use the returned calculation_id and reference. Complete can mean no candidate; inspect states, diagnostics and warnings."],
    "compare_compaction_states": ["An overlay may be relative to the preceding pass even when comparing a different pair. Do not treat it as certified pairwise equality."],
    "apply_compaction": ["State 0 is an intentional no-change decision. R0 is not an applicable state. Warning acknowledgement is not proof of fidelity."],
    "color_visual": ["Use view=color for the existing color layer and view=composite for composition. Compare to view=master; no guarantee of automatic lost-color detection."],
    "simulate_transfer_color": ["Active magenta ink and PNG/JPEG reference are required. Transfer is experimental; applied source and generated layers have separate freshness."],
    "create_export": ["Use export_preflight with the same identity and format. No regeneration is triggered by export.", "video is MP4-only; GIF fields are GIF-only; brush_width is paint_zip only; composition is required for composition_png."],
    "export_preflight": ["A successful preflight describes this snapshot, not future job capacity or artistic fidelity."],
    "visual_evaluate": ["Provide exactly one of time_ms or frame_index. The video profile uses persisted timing; rate and drawing override belong to playback."],
    "visual_frame": ["Provide exactly one of time_ms or frame_index. Any crop is [x,y,width,height] in output pixels."],
    "evaluate_prepared": ["Provide exactly one of time_ms or frame_index. Renew a lost preparation on the current identity."],
    "frame_prepared": ["Provide exactly one of time_ms or frame_index; do not reuse a handle from another session."],
    "create_job": ["Inspection only. Frame indices must be distinct; inspect execution limits. Use create_export for MP4/GIF."],
    "job_result": ["Check result_available and stale_against_session; a stale result belongs to its original immutable snapshot, not necessarily the current document. Operational state can also advance the session generation."],
    "download_export": ["Wait for SUCCEEDED, read the manifest, check SHA-256, then release. Inspection batches return JSON at job_result, not a binary download."],
}
