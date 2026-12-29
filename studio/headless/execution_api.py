"""Bounded, snapshot-based visual jobs and reusable preparations."""

from __future__ import annotations

import asyncio
import base64
from contextlib import suppress
from hashlib import sha256
import json
import os
from threading import RLock
from time import monotonic, time
from typing import Any, Literal
from uuid import uuid4

from fastapi import Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from starlette.concurrency import run_in_threadpool

from .transport_contracts import (ArtifactManifest, ExecutionOptionsResponse, InspectionResult, PreparedEvaluation,
                                  ReleasedJob, ReleasedPreparation, TIMELINE_HEADERS, binary, documented)

from .api import MAX_PROJECT_BYTES, MAX_SESSIONS, ERRORS, Expected, _error, _execute, _get, _lock, _sessions, router
from .visual_api import VisualView, _view
from .worker_pool import MAX_WIRE_BYTES, pool


def _bounded_env(name: str, default: int, maximum: int) -> int:
    try:
        return max(1, min(maximum, int(os.environ.get(name, str(default)))))
    except ValueError:
        return default


MAX_PREPARATIONS = _bounded_env("TRAZO_HEADLESS_MAX_PREPARATIONS", 4, 8)
MAX_SESSION_PREPARATIONS = _bounded_env("TRAZO_HEADLESS_SESSION_PREPARATIONS", 2, 2)
MAX_PENDING_JOBS = _bounded_env("TRAZO_HEADLESS_MAX_PENDING_JOBS", 1, 4)
MAX_RETAINED_JOBS = _bounded_env("TRAZO_HEADLESS_MAX_RETAINED_JOBS", 16, 32)
MAX_SESSION_JOBS = _bounded_env("TRAZO_HEADLESS_SESSION_JOBS", 1, 2)
MAX_JOB_SECONDS = _bounded_env("TRAZO_HEADLESS_JOB_SECONDS", 600, 3600)
PREPARATION_TTL = _bounded_env("TRAZO_HEADLESS_PREPARATION_TTL", 300, 3600)
RESULT_TTL = _bounded_env("TRAZO_HEADLESS_RESULT_TTL", 600, 3600)
MAX_SAMPLES_BYTES = _bounded_env("TRAZO_HEADLESS_SAMPLE_MIB", 8, 8) * 1024 * 1024
_preparations: dict[str, dict[str, Any]] = {}
_jobs: dict[str, dict[str, Any]] = {}
_requests: dict[tuple[str, str], tuple[str, str]] = {}
_registry = RLock()
_slots = asyncio.Semaphore(pool.size)
_maintenance_task: asyncio.Task | None = None
TERMINAL = {"SUCCEEDED", "FAILED", "CANCELLED"}


class PreparationRequest(VisualView):
    request_id: str = Field(min_length=1, max_length=128)


class PreparedPoint(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected: Expected
    time_ms: float | None = Field(default=None, ge=0)
    frame_index: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def coordinate(self):
        if (self.time_ms is None) == (self.frame_index is None):
            raise ValueError("Indica exactamente time_ms o frame_index.")
        return self


class VisualBatchRequest(VisualView):
    request_id: str = Field(min_length=1, max_length=128)
    frame_indices: list[int] = Field(min_length=1, max_length=120)


class PreparationStatus(BaseModel):
    preparation_id: str
    session_id: str
    worker_id: int
    identity: dict[str, Any]
    configuration_id: str
    snapshot_id: str
    plan: dict[str, Any]
    dimensions: dict[str, int]
    expires_in_seconds: float


class Progress(BaseModel):
    phase: Literal["queued", "preparing", "rendering", "encoding", "verifying", "publishing", "cleaning", "finished"]
    completed: int | None = None
    total: int | None = None
    fraction: float | None = None
    rendered: int | None = None
    accepted: int | None = None
    elapsed_seconds: float | None = None


class JobStatus(BaseModel):
    job_id: str
    operation: Literal["visual_frame_batch", "export_mp4", "export_gif", "export_static"]
    session_id: str
    input: Expected
    parameters: dict[str, Any]
    state: Literal["QUEUED", "RUNNING", "SUCCEEDED", "FAILED", "CANCEL_REQUESTED", "CANCELLED"]
    progress: Progress
    created_at: float
    started_at: float | None = None
    completed_at: float | None = None
    stale_against_session: bool
    error: dict[str, str] | None = None
    result_available: bool
    worker_id: int | None = None


def _key(request: BaseModel) -> str:
    return sha256(json.dumps(request.model_dump(exclude_none=True), sort_keys=True,
                             separators=(",", ":")).encode()).hexdigest()


def _point(request: PreparedPoint) -> dict[str, Any]:
    return {"timeMs": request.time_ms} if request.time_ms is not None else {"frameIndex": request.frame_index}


def _current(entry: dict[str, Any]) -> bool:
    with _lock:
        session = _get(entry["session_id"])
        return session["generation"] == entry["generation"]


def _choose_worker() -> int:
    with _registry:
        counts = {worker.index: 0 for worker in pool.workers}
        for item in _preparations.values():
            if item.get("worker_id") is not None:
                counts[item["worker_id"]] += 1
        return min(counts, key=lambda index: (counts[index], index))


def _forget_lost_preparations() -> None:
    """A worker owns only cached visuals; its replacement cannot serve old handles."""
    with _registry:
        for key, entry in list(_preparations.items()):
            if "pid" not in entry:
                continue  # Preparation still in progress.
            worker = pool.workers[entry["worker_id"]]
            if (worker.process is None or worker.process.poll() is not None
                    or worker.process.pid != entry["pid"]
                    or worker.restarts != entry["worker_starts"]):
                del _preparations[key]


async def _release(entry: dict[str, Any], *, strict: bool = False) -> None:
    worker = entry.get("worker_id")
    if worker is not None:
        try:
            await run_in_threadpool(_execute, {"action": "release_preparation",
                                               "preparation_id": entry["preparation_id"]}, worker_id=worker)
        except Exception:
            # After a dead worker or replacement there is no native preparation to free.
            live = pool.workers[worker]
            if strict and live.process is not None and live.process.poll() is None \
                    and live.restarts == entry.get("worker_starts"):
                raise


async def _prepare(session_id: str, expected: dict[str, Any], view: dict[str, Any],
                   state: dict[str, Any], generation: int, *, ephemeral: bool = False) -> dict[str, Any]:
    _forget_lost_preparations()
    with _registry:
        if len(_preparations) >= MAX_PREPARATIONS:
            raise _error(409, "PREPARATION_LIMIT", "Se alcanzó el límite de preparaciones activas.")
        if sum(item["session_id"] == session_id for item in _preparations.values()) >= MAX_SESSION_PREPARATIONS:
            raise _error(409, "PREPARATION_LIMIT", "La sesión alcanzó el límite de preparaciones.")
        worker_id = _choose_worker()
        preparation_id = str(uuid4())
        entry = {"preparation_id": preparation_id, "session_id": session_id, "generation": generation,
                 "created": monotonic(), "worker_id": worker_id, "ephemeral": ephemeral}
        _preparations[preparation_id] = entry
    try:
        answer = await run_in_threadpool(_execute, {"action": "prepare_visual", "preparation_id": preparation_id,
                                                    "state": state, "expected": expected, "view": view}, worker_id=worker_id)
        entry.update(answer["result"])
        entry["worker_starts"] = pool.workers[worker_id].restarts
        return entry
    except Exception:
        with _registry:
            _preparations.pop(preparation_id, None)
        raise


def _preparation_status(entry: dict[str, Any]) -> PreparationStatus:
    return PreparationStatus(preparation_id=entry["preparation_id"], session_id=entry["session_id"],
                             worker_id=entry["worker_id"],
                             identity=entry["identity"], configuration_id=entry["configuration_id"],
                             snapshot_id=entry["snapshot_id"],
                             plan=entry["plan"], dimensions=entry["dimensions"],
                             expires_in_seconds=max(0, PREPARATION_TTL - (monotonic() - entry["created"])))


def _lookup_preparation(session_id: str, preparation_id: str, expected: Expected) -> dict[str, Any]:
    _forget_lost_preparations()
    with _registry:
        entry = _preparations.get(preparation_id)
    if not entry or entry["session_id"] != session_id or entry["ephemeral"]:
        raise _error(404, "PREPARATION_NOT_FOUND", "La preparación no existe.")
    if monotonic() - entry["created"] > PREPARATION_TTL:
        raise _error(410, "PREPARATION_EXPIRED", "La preparación ha caducado.")
    if expected.model_dump() != {key: entry["identity"][key] for key in ("document_id", "revision", "fingerprint")}:
        raise _error(409, "STALE_REVISION", "La identidad esperada no coincide con la preparación.")
    if not _current(entry):
        raise _error(409, "STALE_REVISION", "La sesión cambió desde la preparación.")
    return entry


def _job_status(job: dict[str, Any]) -> JobStatus:
    session = _sessions.get(job["session_id"])
    if session and monotonic() - session["touched"] > 1800:
        session = None
    return JobStatus(job_id=job["job_id"], operation=job.get("operation", "visual_frame_batch"), session_id=job["session_id"],
                     input=job["input"], parameters=job["parameters"], state=job["state"],
                     progress=job["progress"], created_at=job["created_at"], started_at=job.get("started_at"),
                     completed_at=job.get("completed_at"), error=job.get("error"),
                     stale_against_session=session is None or session["generation"] != job["generation"],
                     result_available=job["state"] == "SUCCEEDED", worker_id=job.get("worker_id"))


async def _batch(job: dict[str, Any], snapshot: dict[str, Any]) -> None:
    entry = None
    try:
        async with _slots:
            if job["cancel"]:
                job.update(state="CANCELLED", completed_at=time(), progress={"phase": "finished"})
                return
            job.update(state="RUNNING", started_at=time(), progress={"phase": "preparing"})
            entry = await _prepare(job["session_id"], job["input"], job["view"], snapshot,
                                   job["generation"], ephemeral=True)
            job["worker_id"] = entry["worker_id"]
            frames, samples = [], {}
            indices = job["parameters"]["frame_indices"]
            selected = {0, len(indices)//2, len(indices)-1}
            for position, index in enumerate(indices):
                if time() - job["started_at"] > MAX_JOB_SECONDS:
                    raise _error(503, "JOB_TIMEOUT", "El trabajo superó el tiempo configurado.")
                if job["cancel"]:
                    job.update(state="CANCELLED", completed_at=time(), progress={"phase": "finished",
                               "completed": len(frames), "total": len(indices), "fraction": len(frames)/len(indices)})
                    return
                answer = await run_in_threadpool(_execute, {"action": "prepared_frame",
                    "preparation_id": entry["preparation_id"], "body": {"frameIndex": index}},
                    worker_id=entry["worker_id"])
                result = answer["result"]
                png = base64.b64decode(result["data"])
                if sha256(png).hexdigest() != result["sha256"]:
                    raise ValueError("La huella del fotograma no coincide.")
                frames.append({"frame_index": index, "time_ms": result["evaluation"]["effectiveTimeMs"],
                               "phase": result["evaluation"]["phase"], "sha256": result["sha256"],
                               "png_bytes": len(png)})
                if position in selected and sum(len(value) for value in samples.values()) + len(result["data"]) < MAX_SAMPLES_BYTES:
                    samples[str(position)] = result["data"]
                job["progress"] = {"phase": "rendering", "completed": len(frames), "total": len(indices),
                                   "fraction": len(frames)/len(indices)}
                await asyncio.sleep(0)
            if job["cancel"]:
                job.update(state="CANCELLED", completed_at=time(), progress={"phase": "finished",
                           "completed": len(frames), "total": len(indices), "fraction": 1})
                return
            job["result"] = {"identity": entry["identity"], "configuration_id": entry["configuration_id"],
                             "snapshot_id": entry["snapshot_id"],
                             "plan": entry["plan"], "dimensions": entry["dimensions"],
                             "frames": frames, "sample_png_base64": samples}
            job.update(state="SUCCEEDED", completed_at=time(), progress={"phase": "finished",
                       "completed": len(frames), "total": len(indices), "fraction": 1})
    except Exception as exc:
        detail = getattr(exc, "detail", None)
        job.update(state="FAILED", completed_at=time(), progress={"phase": "finished"},
                   error=detail if isinstance(detail, dict) else {"code": "JOB_FAILURE", "message": str(exc)})
    finally:
        if entry:
            with _registry:
                _preparations.pop(entry["preparation_id"], None)
            await _release(entry)


def cancel_session_jobs(session_id: str) -> None:
    with _registry:
        for job in _jobs.values():
            if job["session_id"] == session_id and job["state"] not in TERMINAL:
                job["cancel"] = True
                job["state"] = "CANCEL_REQUESTED"
                if callback := job.get("on_cancel"):
                    callback()


def count_session_jobs(session_id: str) -> int:
    with _registry:
        return sum(job["session_id"] == session_id and job["state"] not in TERMINAL for job in _jobs.values())


async def release_session_preparations(session_id: str) -> None:
    with _registry:
        entries = [item for item in _preparations.values() if item["session_id"] == session_id and not item["ephemeral"]]
        for item in entries:
            _preparations.pop(item["preparation_id"], None)
    for item in entries:
        await _release(item)


async def _reap() -> None:
    _forget_lost_preparations()
    now = monotonic()
    with _registry:
        expired = [item for item in _preparations.values() if not item["ephemeral"] and now - item["created"] > PREPARATION_TTL]
        for item in expired:
            _preparations.pop(item["preparation_id"], None)
        for key, job in list(_jobs.items()):
            if job["state"] in TERMINAL and time() - job.get("completed_at", time()) > RESULT_TTL:
                del _jobs[key]
                if callback := job.get("on_release"):
                    callback()
        for key, (_, item_id) in list(_requests.items()):
            if item_id not in _jobs and item_id not in _preparations:
                del _requests[key]
    for item in expired:
        await _release(item)


async def _maintenance() -> None:
    while True:
        await asyncio.sleep(min(30, PREPARATION_TTL, RESULT_TTL))
        await _reap()


def start_maintenance() -> None:
    global _maintenance_task, _slots
    _slots = asyncio.Semaphore(pool.size)
    _maintenance_task = asyncio.create_task(_maintenance())


async def stop_maintenance() -> None:
    global _maintenance_task
    if _maintenance_task:
        _maintenance_task.cancel()
        with suppress(asyncio.CancelledError):
            await _maintenance_task
        _maintenance_task = None
    # Cooperatively stop at the existing safe frame boundary, then await the
    # encoder/preparation cleanup before shutting down the shared worker pool.
    for session_id in list(_sessions):
        cancel_session_jobs(session_id)
    tasks = [job["task"] for job in _jobs.values() if "task" in job]
    if tasks:
        await asyncio.gather(*tasks, return_exceptions=True)
    for entry in list(_preparations.values()):
        await _release(entry)
    cleanup_errors = []
    with _registry:
        for job in _jobs.values():
            if callback := job.get("on_release"):
                try:
                    callback()
                except OSError as exc:
                    cleanup_errors.append(exc)
        _jobs.clear()
        _preparations.clear()
        _requests.clear()
    if cleanup_errors:
        raise ExceptionGroup("Headless artifact cleanup failed", cleanup_errors)


@router.get("/execution", response_model=None, responses=documented(ExecutionOptionsResponse))
def execution_capabilities() -> dict[str, Any]:
    return {"worker_pool": pool.stats(), "authority": "Python session state; Node preparations are immutable snapshots",
            "limits": {"sessions": MAX_SESSIONS, "preparations": MAX_PREPARATIONS, "prepared_per_worker": 2,
                       "prepared_per_session": MAX_SESSION_PREPARATIONS,
                       "active_jobs": pool.size, "pending_jobs": MAX_PENDING_JOBS, "retained_jobs": MAX_RETAINED_JOBS,
                       "jobs_per_session": MAX_SESSION_JOBS, "batch_frames": 120,
                       "job_timeout_seconds": MAX_JOB_SECONDS, "temporary_storage_bytes": 0,
                       "preparation_ttl_seconds": PREPARATION_TTL, "result_ttl_seconds": RESULT_TTL,
                       "project_bytes": MAX_PROJECT_BYTES, "wire_bytes": MAX_WIRE_BYTES,
                       "sample_result_bytes": MAX_SAMPLES_BYTES,
                       "rss_soft_bytes": pool.rss_soft_bytes},
            "states": ["QUEUED", "RUNNING", "SUCCEEDED", "FAILED", "CANCEL_REQUESTED", "CANCELLED"],
            "jobs": ["visual_frame_batch", "export_mp4", "export_gif", "export_static"], "restart_persistence": False,
            "cancellation": "between frames; current native render completes or worker fails"}


@router.post("/sessions/{session_id}/visual/preparations", response_model=PreparationStatus, responses=ERRORS)
async def create_preparation(session_id: str, request: PreparationRequest) -> PreparationStatus:
    await _reap()
    with _lock:
        session = _get(session_id)
    async with session["lock"]:
        with _lock:
            session = _get(session_id)
            if session["state"] is None:
                raise _error(400, "NO_DOCUMENT", "La sesión no contiene un proyecto.")
            snapshot, generation = session["state"], session["generation"]
        key = _key(request)
        with _registry:
            prior = _requests.get((session_id, request.request_id))
            if prior:
                if prior[0] != key:
                    raise _error(409, "REQUEST_CONFLICT", "Identificador usado con otros parámetros.")
                entry = _preparations.get(prior[1])
            else:
                entry = None
        if entry and entry.get("identity") and _current(entry):
            return _preparation_status(entry)
        view = _view(request)
        view.pop("expected", None)
        view.pop("request_id", None)
        entry = await _prepare(session_id, request.expected.model_dump(), view, snapshot, generation)
        with _registry:
            _requests[(session_id, request.request_id)] = (key, entry["preparation_id"])
        return _preparation_status(entry)


@router.post("/sessions/{session_id}/visual/preparations/{preparation_id}/evaluate", response_model=None, responses=documented(PreparedEvaluation))
async def evaluate_prepared(session_id: str, preparation_id: str, request: PreparedPoint) -> dict[str, Any]:
    entry = _lookup_preparation(session_id, preparation_id, request.expected)
    result = await run_in_threadpool(_execute, {"action": "prepared_evaluate", "preparation_id": preparation_id,
                                                "body": _point(request)}, worker_id=entry["worker_id"])
    return result["result"]


@router.post("/sessions/{session_id}/visual/preparations/{preparation_id}/frame", response_class=Response,
             responses=binary(("image/png",), TIMELINE_HEADERS))
async def frame_prepared(session_id: str, preparation_id: str, request: PreparedPoint) -> Response:
    entry = _lookup_preparation(session_id, preparation_id, request.expected)
    answer = await run_in_threadpool(_execute, {"action": "prepared_frame", "preparation_id": preparation_id,
                                                "body": _point(request)}, worker_id=entry["worker_id"])
    result = answer["result"]
    return Response(base64.b64decode(result["data"]), media_type="image/png", headers={
        "X-Document-Id": entry["identity"]["document_id"],
        "X-Document-Revision": str(entry["identity"]["revision"]),
        "X-Document-Fingerprint": entry["identity"]["fingerprint"],
        "X-Visual-Configuration-Id": entry["configuration_id"],
        "X-Visual-Sha256": result["sha256"],
        "X-Visual-Frame-Index": str(result["evaluation"]["frameIndex"]),
        "X-Visual-Time-Ms": str(result["evaluation"]["effectiveTimeMs"]),
        "X-Visual-Phase": result["evaluation"]["phase"],
        "X-Visual-Width": str(result["width"]), "X-Visual-Height": str(result["height"]),
        "X-Visual-Render-Ms": str(round(result["renderMs"], 3)),
        "X-Visual-Backend": result["backend"]})


@router.delete("/sessions/{session_id}/visual/preparations/{preparation_id}", response_model=None, responses=documented(ReleasedPreparation))
async def release_preparation(session_id: str, preparation_id: str) -> dict[str, Any]:
    with _registry:
        entry = _preparations.get(preparation_id)
        if not entry or entry["session_id"] != session_id or entry["ephemeral"]:
            raise _error(404, "PREPARATION_NOT_FOUND", "La preparación no existe.")
        _preparations.pop(preparation_id)
    await _release(entry)
    return {"preparation_id": preparation_id, "released": True}


@router.post("/sessions/{session_id}/jobs", response_model=JobStatus, responses=ERRORS)
async def create_job(session_id: str, request: VisualBatchRequest) -> JobStatus:
    await _reap()
    if len(set(request.frame_indices)) != len(request.frame_indices):
        raise _error(422, "INVALID_INPUT", "Los índices deben ser distintos.")
    if request.width is None or request.height is None or request.width*request.height > 2_073_600:
        raise _error(422, "INVALID_INPUT", "Indica una resolución de hasta 1920×1080.")
    with _lock:
        session = _get(session_id)
    async with session["lock"]:
        with _lock:
            session = _get(session_id)
            if session["state"] is None:
                raise _error(400, "NO_DOCUMENT", "La sesión no contiene un proyecto.")
            snapshot, generation = session["state"], session["generation"]
        key = _key(request)
        with _registry:
            prior = _requests.get((session_id, request.request_id))
            if prior:
                if prior[0] != key:
                    raise _error(409, "REQUEST_CONFLICT", "Identificador usado con otros parámetros.")
                if prior[1] in _jobs:
                    return _job_status(_jobs[prior[1]])
            active = [job for job in _jobs.values() if job["state"] not in TERMINAL]
            if sum(job["session_id"] == session_id for job in active) >= MAX_SESSION_JOBS:
                raise _error(409, "SESSION_JOB_LIMIT", "La sesión ya tiene un trabajo activo.")
            if len(active) >= pool.size + MAX_PENDING_JOBS or len(_jobs) >= MAX_RETAINED_JOBS:
                raise _error(409, "JOB_LIMIT", "La capacidad de trabajos está agotada.")
            job_id = str(uuid4())
            view = _view(request)
            view.pop("expected", None)
            view.pop("request_id", None)
            view.pop("frame_indices", None)
            job = {"job_id": job_id, "session_id": session_id, "input": request.expected.model_dump(),
                   "parameters": {"frame_indices": request.frame_indices, "view": view}, "view": view,
                   "generation": generation, "state": "QUEUED", "progress": {"phase": "queued"},
                   "created_at": time(), "cancel": False}
            _jobs[job_id] = job
            _requests[(session_id, request.request_id)] = (key, job_id)
        job["task"] = asyncio.create_task(_batch(job, snapshot))
        return _job_status(job)


@router.get("/sessions/{session_id}/jobs/{job_id}", response_model=JobStatus, responses=ERRORS)
def job_status(session_id: str, job_id: str) -> JobStatus:
    with _registry:
        job = _jobs.get(job_id)
        if not job or job["session_id"] != session_id:
            raise _error(404, "JOB_NOT_FOUND", "El trabajo no existe.")
        if job["state"] in TERMINAL and time() - job.get("completed_at", time()) > RESULT_TTL:
            raise _error(410, "JOB_EXPIRED", "El resultado ha caducado.")
        return _job_status(job)


@router.post("/sessions/{session_id}/jobs/{job_id}/cancel", response_model=JobStatus, responses=ERRORS)
def cancel_job(session_id: str, job_id: str) -> JobStatus:
    with _registry:
        job = _jobs.get(job_id)
        if not job or job["session_id"] != session_id:
            raise _error(404, "JOB_NOT_FOUND", "El trabajo no existe.")
        if job["state"] not in TERMINAL:
            job["cancel"] = True
            job["state"] = "CANCEL_REQUESTED"
            if callback := job.get("on_cancel"):
                callback()
        return _job_status(job)


@router.get("/sessions/{session_id}/jobs/{job_id}/result", response_model=None, responses=documented(ArtifactManifest | InspectionResult))
def job_result(session_id: str, job_id: str) -> dict[str, Any]:
    with _registry:
        job = _jobs.get(job_id)
        if not job or job["session_id"] != session_id:
            raise _error(404, "JOB_NOT_FOUND", "El trabajo no existe.")
        if job["state"] in TERMINAL and time() - job.get("completed_at", time()) > RESULT_TTL:
            raise _error(410, "JOB_EXPIRED", "El resultado ha caducado.")
        if job["state"] != "SUCCEEDED":
            raise _error(409, "JOB_NOT_COMPLETE", "No existe un resultado completo.")
        return {"job_id": job_id, **job["result"], "stale_against_session": _job_status(job).stale_against_session}


@router.delete("/sessions/{session_id}/jobs/{job_id}", response_model=None, responses=documented(ReleasedJob))
def release_job(session_id: str, job_id: str) -> dict[str, Any]:
    with _registry:
        job = _jobs.get(job_id)
        if not job or job["session_id"] != session_id:
            raise _error(404, "JOB_NOT_FOUND", "El trabajo no existe.")
        if job["state"] not in TERMINAL:
            raise _error(409, "JOB_RUNNING", "Cancela y espera el trabajo antes de liberarlo.")
        del _jobs[job_id]
        if callback := job.get("on_release"):
            callback()
        return {"job_id": job_id, "released": True}
