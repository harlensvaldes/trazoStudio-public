"""Public recovery semantics. Codes and their existing wire channel stay unchanged."""
from __future__ import annotations

# codes | family | recoverability | retry policy | explanation | recommended action
_ROWS = """
INVALID_REQUEST,INVALID_INPUT,INVALID_REGION,MASK_INVALID|validation|after_correction|correct_first|The HTTP body, parameter or operation did not validate.|Read the operation schema and conditional rules, correct the request, and use current identity.
INVALID_SOURCE,SOURCE_MISMATCH|validation|after_correction|correct_first|The master image is invalid or does not match the operation source.|Check declared MIME, image bytes, size and source digest; import or choose the correct source explicitly.
INVALID_PROJECT,INVALID_RESULT|validation|case_dependent|do_not_repeat|The project or generated result failed validation.|Inspect the actual error and retain the prior saved project; do not retry an identical invalid payload.
STALE_REVISION,STALE_DOCUMENT,STATE_MISMATCH,DEPENDENCY_MISMATCH|identity|after_refresh|refresh_first|The request does not match the current document or calculation dependencies.|Read session state and the operation status, reconcile an uncertain write, and simulate again on the current identity.
STALE_SOURCE|identity|after_refresh|refresh_first|The source changed after the input snapshot was taken.|Read current source and its digest; recalculate on the correct source.
REQUEST_CONFLICT|idempotency|after_correction|do_not_repeat|The key is already associated with a different operation body.|Inspect the previous result. Use a new request_id only for a new intentional operation.
NO_DOCUMENT,NO_STROKES,NO_LAYERS,UNAVAILABLE|prerequisite|after_correction|correct_first|A required project, geometry, layer or editor capability is missing.|Read readiness and domain status; prepare explicitly. Do not silently regenerate.
MASK_NOT_CURRENT,MASK_UNAVAILABLE,LAYER_STALE|prerequisite|after_refresh|refresh_first|An accepted mask or generated layer is missing or not current.|Inspect mask and color status, review the correct simulation, explicitly accept or regenerate as appropriate.
SIMULATION_REQUIRED,SIMULATION_NOT_FOUND,STALE_SIMULATION,CALCULATION_MISMATCH,FINDING_NOT_CURRENT|simulation|after_refresh|refresh_first|An operational alternative or finding is absent, belongs to another identity or is obsolete.|List the alternatives, recalculate in the current session, then review before applying.
SIMULATION_LIMIT,PREPARATION_LIMIT,SESSION_LIMIT,SESSION_JOB_LIMIT,JOB_LIMIT|capacity|after_release|bounded_after_capacity|A configured quota has been reached.|Inspect execution limits and known resources; wait or release only resources you own and no longer need.
COMPACTION_REFERENCE_CONFLICT,REFERENCE_CONFLICT|reference|after_refresh|refresh_first|The R0 or accepted reference does not match the proposed edit.|Inspect reference status and re-evaluate; never apply by substituting an unrelated reference.
FITTER_UNREACHABLE,COMPACTION_FAILED,INVALID_FITTER_ROUTE,INVALID_SELF_URL|compaction|case_dependent|do_not_repeat|The adaptive fitter or its local transport could not complete the calculation.|Inspect its operation-specific diagnostic and deployment configuration. No candidate has thereby been applied.
WORKER_SATURATED|capacity|transient|bounded_read_only|No eligible worker became available within the queue wait.|Check load, back off, and retry reads with a bounded policy. For writes, reconcile or use only a documented exact replay.
WORKER_MEMORY_PRESSURE|worker|transient|bounded_read_only|The Node worker exceeded the configured soft RSS limit and was recycled.|Read document identity; the rejected worker result was not adopted. Renew worker-bound preparations if lost. Retry a read at most once after recycling, or use documented exact replay after reconciliation. Do not raise the limit automatically.
WORKER_LOST,WORKER_TIMEOUT,WORKER_SHUTDOWN,WORKER_UNAVAILABLE|worker|case_dependent|reconcile_first|The worker did not return a usable result; worker-local preparations may be gone.|Check service health and refresh state or relevant receipts before repeating any write. Renew lost preparations.
PREPARATION_EXPIRED,PREPARATION_NOT_FOUND|preparation|after_refresh|renew_resource|A prepared snapshot is absent, stale, expired or no longer present on its worker.|Refresh document identity and create a new preparation explicitly.
SESSION_NOT_FOUND,SESSION_EXPIRED|session|after_refresh|renew_resource|The session does not exist or expired.|Open a new session and reopen a saved project if available; previous transient IDs are not valid there.
PROJECT_TOO_LARGE,SESSION_TOO_LARGE,RESULT_TOO_LARGE,MASK_TOO_LARGE,FRAME_LIMIT,GIF_MEMORY_LIMIT|limits|after_correction|correct_first|An input, output or requested workload exceeds an effective limit.|Read option/limit endpoints and reduce the requested scope or dimensions. Do not assume a production cap applies to inspection or vice versa.
SCENE_PREFLIGHT_FAILED,STORY_PREFLIGHT_FAILED,EXPORT_UNAVAILABLE,FLAT_COLOR_UNAVAILABLE,FLAT_COLOR_INCOMPLETE,VISUAL_UNAVAILABLE|prerequisite|after_correction|correct_first|Requested delivery or visual evidence lacks a prerequisite.|Inspect exact preflight and domain status; choose another supported format or explicitly prepare the missing data.
ENCODER_UNAVAILABLE|encoder|after_correction|correct_first|The required FFmpeg, ffprobe or libx264 capability is unavailable.|Check exports/options and configure the required resource, or choose another supported format.
STORAGE_LIMIT|capacity|after_release|bounded_after_capacity|Stored artifacts plus active and incoming maximum-format reservations would exceed the artifact quota; the error message reports each byte count.|Wait for active jobs to finish and release unneeded terminal jobs; inspect reservations even when existing files are small. Retry only after checking capacity and current identity.
JOB_NOT_FOUND,JOB_EXPIRED,ARTIFACT_MISSING|artifact|after_refresh|renew_resource|The job or artifact is absent, expired or no longer retained.|Do not try alternate paths. If delivery is still needed, preflight the intended snapshot and create a new job.
JOB_NOT_COMPLETE,JOB_RUNNING|job|transient|poll_job|The job has no successful result, or is not terminal for release.|Poll state. Read failure at terminal state, or cancel and wait before releasing.
JOB_TIMEOUT,JOB_FAILURE,EXPORT_FAILED,EXPORT_CLEANUP_FAILED|job|case_dependent|reconcile_first|A job failed during execution, rendering, verification, publication or cleanup.|Read terminal error and phase; release the terminal job. Diagnose before starting a replacement.
ORGANIZATION_REJECTED,COLOR_CALCULATION_FAILED,GENERATION_FAILED,UNCHANGED_RESULT|operation|case_dependent|do_not_repeat|A proposal failed, was rejected or did not change the result.|Inspect the operation verdict and prior document; consider changing inputs or keeping the original.
CONTRACT_REFERENCE_UNAVAILABLE|discovery|after_refresh|refresh_first|A requested allowlisted reference is not installed or available.|Consult the current manifest references and self-contained guide; do not assume unavailable skills are installed.
CONTRACT_REQUIRED|discovery|after_refresh|refresh_first|A productive operation requires acknowledgment of the current installed engine contract.|Read discovery/contract and POST its current digest with its challenge; send the returned receipt in X-Trazo-Contract.
CONTRACT_INVALID,CONTRACT_EXPIRED,CONTRACT_STALE,CONTRACT_CHALLENGE_INVALID|discovery|after_refresh|refresh_first|The previous acknowledgement or challenge is invalid, obsolete, consumed or expired.|Obtain a fresh challenge from discovery/contract and acknowledge its digest. An observed contract rejection occurs before operation admission; other transport failures still require reconciliation.
UNKNOWN_OPERATION,UNKNOWN_CAPABILITY,UNKNOWN_ERROR_CODE|discovery|after_refresh|do_not_repeat|This identifier is not available in the advertised contract version.|Refresh discovery; never guess a method, route or retry guarantee.
CANCELLED|job_state|after_refresh|do_not_repeat|The job was cancelled and has no successful artifact.|Wait until terminal, release it and only start again if explicitly desired.
"""
ERRORS_BY_CODE = {}
for line in _ROWS.strip().splitlines():
    codes, family, recoverability, retry, description, recovery = line.split("|")
    for code in codes.split(","):
        ERRORS_BY_CODE[code] = {"code": code, "family": family, "recoverability": recoverability,
                               "retry": retry, "description": description, "recovery": recovery,
                               "context": "Use the route, current identity and existing receipt or job ID. Do not infer identity from the error text.",
                               "document_state": "Inspect session state if the operation could write; a failed artifact job does not edit the document.",
                               "uncertain_write": "If only the transport failed, the client cannot infer whether a write happened. Refresh state or reconcile before retrying."}

ERRORS_BY_CODE["WORKER_MEMORY_PRESSURE"].update(
    document_state="Python keeps the last authoritative session snapshot; this over-budget worker reply is discarded before adoption.",
    renew=["worker-bound preparations"],
    uncertain_write="An observed WORKER_MEMORY_PRESSURE rejects adoption of that worker reply. If no HTTP response was observed, reconcile first.")
ERRORS_BY_CODE["PREPARATION_NOT_FOUND"].update(renew=["visual preparation"])
ERRORS_BY_CODE["PREPARATION_EXPIRED"].update(renew=["visual preparation"])
for c in ("SESSION_NOT_FOUND", "SESSION_EXPIRED"):
    ERRORS_BY_CODE[c].update(renew=["session", "operational handles"], document_state="Reopen the saved project if available; do not assume recovery of unsaved state.")

# General route-level hints; not exclusive of engine-level codes or in-band
# diagnostic verdicts. HTTP statuses are obtained from OpenAPI, not guessed here.
FAMILIES = {
    "project": ("validation", "identity", "session", "worker", "limits"),
    "prepare": ("validation", "identity", "simulation", "prerequisite", "worker", "limits"),
    "strokes": ("identity", "idempotency", "simulation", "reference", "compaction", "worker", "prerequisite"),
    "color": ("identity", "idempotency", "simulation", "prerequisite", "operation", "worker"),
    "animate": ("identity", "prerequisite", "preparation", "worker", "limits"),
    "deliver": ("identity", "idempotency", "artifact", "encoder", "job", "prerequisite", "limits", "capacity"),
    "execution": ("worker", "capacity", "artifact", "job", "job_state", "discovery"),
}
