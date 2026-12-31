"""Snapshot-bound, bounded Headless production using Studio encoders and H3+ workers."""

from __future__ import annotations

import asyncio
import atexit
import base64
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import tempfile
from time import monotonic, time
from typing import Any, Literal, get_args
from uuid import uuid4

from fastapi import Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator
from starlette.concurrency import run_in_threadpool

from studio.animation import MAX_FRAMES as GIF_MAX_FRAMES, MAX_TOTAL_BYTES as GIF_MAX_BYTES, encode_gif
from studio.professional_video import MAX_OUTPUT, append_frame, capabilities as video_capabilities, cancel_encoder, cleanup as cleanup_encoder, finish_job, start_encoder

from .transport_contracts import ExportOptionsResponse, ExportPreflight, HASH_HEADER, binary, documented

from .api import ERRORS, ErrorEnvelope, Expected, _error, _execute, _get, _lock, router
from .execution_api import (JobStatus, _jobs, _job_status, _key, _prepare, _registry, _requests, _release,
                            MAX_PENDING_JOBS, MAX_RETAINED_JOBS, MAX_SESSION_JOBS, RESULT_TTL, TERMINAL)
from .visual_api import HandAsset, VideoSettings, _video
from .worker_pool import pool

ROOT = Path(tempfile.mkdtemp(prefix="trazostudio-headless-exports-"))
atexit.register(lambda: shutil.rmtree(ROOT, ignore_errors=True))
MAX_PRODUCTION_FRAMES = 108_000
MAX_PRODUCTION_SECONDS = 14_400
MAX_ARTIFACTS_BYTES = 4 * 1024**3
MAX_STATIC_BYTES = 128 * 1024**2


def storage_limit_message(stored: int, reserved: int, requested: int) -> str:
    return (f"Cuota de entregables: almacenados={stored} bytes, reservas activas={reserved} bytes, "
            f"reserva solicitada={requested} bytes, cuota={MAX_ARTIFACTS_BYTES} bytes. "
            "Las reservas usan el máximo por formato, no el tamaño final estimado. "
            "Espera a que terminen los trabajos activos y libera resultados terminales innecesarios.")


def _rss(pid: int | None) -> int | None:
    if pid is None:
        return None
    try:
        for line in Path(f"/proc/{pid}/status").read_text().splitlines():
            if line.startswith("VmRSS:"):
                return int(line.split()[1]) * 1024
    except (OSError, ValueError, IndexError):
        pass
    return None

STATIC_FORMATS = {"trazo", "engine_zip", "strokes_svg", "color_svg", "color_original_png", "color_simplified_png",
                  "edited_zip", "paint_zip", "flat_color_zip", "layer_color", "layer_shadows", "layer_strokes",
                  "composition_png"}


class CompositionLayers(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    ink: bool = True
    color: bool = True
    shadows: bool = False


class CompositionOptions(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    width: int = Field(ge=1, le=4096)
    height: int = Field(ge=1, le=4096)
    background: str = Field(default="white", pattern=r"^(transparent|white|#[0-9a-fA-F]{6})$")
    layers: CompositionLayers = Field(default_factory=CompositionLayers)


class ExportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected: Expected
    request_id: str = Field(min_length=1, max_length=128)
    format: Literal["mp4", "gif", "trazo", "engine_zip", "strokes_svg", "color_svg", "color_original_png",
                    "color_simplified_png", "edited_zip", "paint_zip", "flat_color_zip",
                    "layer_color", "layer_shadows", "layer_strokes", "composition_png"]
    video: VideoSettings | None = None
    composition: CompositionOptions | None = None
    hand_asset: HandAsset | None = None
    hand_motion: Literal["CLASSIC", "NATURAL-LITE"] | None = None
    microstrokes: Literal["draw", "reveal"] | None = None
    gif_seconds: int = Field(default=5, ge=2, le=20)
    gif_resolution: Literal[320, 640] = 640
    gif_hand: bool | None = None
    gif_hand_size: float | None = Field(default=None, gt=0, le=400)
    brush_width: int = Field(default=24, ge=1, le=512)

    @model_validator(mode="after")
    def format_options(self):
        used = self.model_fields_set
        if self.format != "mp4" and self.video is not None:
            raise ValueError("Los ajustes de vídeo solo corresponden a MP4.")
        if self.format != "composition_png" and self.composition is not None:
            raise ValueError("Los ajustes de composición solo corresponden al PNG profesional.")
        if self.format != "gif" and used.intersection({"gif_seconds", "gif_resolution", "gif_hand", "gif_hand_size"}):
            raise ValueError("Los ajustes GIF solo corresponden a GIF.")
        if self.format != "paint_zip" and "brush_width" in used:
            raise ValueError("El ancho de pincel solo corresponde al pintado por capas.")
        if self.format in STATIC_FORMATS and (self.microstrokes is not None or self.hand_motion is not None or self.hand_asset is not None):
            raise ValueError("El movimiento y los microtrazos solo corresponden a animación.")
        return self


def _failure(exc: Exception) -> dict[str, str]:
    detail = getattr(exc, "detail", None)
    return detail if isinstance(detail, dict) else {"code": "EXPORT_FAILED", "message": str(exc)}


def _decode(value: str | None) -> bytes | None:
    return base64.b64decode(value) if value else None


def _identity(snapshot: dict[str, Any]) -> dict[str, Any]:
    return _execute({"action": "inspect", "state": snapshot, "offset": 0, "limit": 1})["result"]


def _view(request: ExportRequest, snapshot: dict[str, Any]) -> dict[str, Any]:
    motion = {"handMotion": request.hand_motion} if request.hand_motion else {}
    if request.hand_asset:
        motion["handAsset"] = request.hand_asset
    if request.format == "mp4":
        options = _video(request.video) if request.video else {}
        return {**motion, "profile": "video", "production": options,
                **({"microstrokes": request.microstrokes} if request.microstrokes else {})}
    # Studio's GIF contract reserves eight color frames and five final frames at 10 FPS.
    # The shared H3 timeline expresses the same phases without a browser renderer.
    return {**motion, "profile": "video", "gifReview": True, "production": {"duration": request.gif_seconds - .5,
            "introEnabled": False, "finalHold": 500, "colorDuration": 800},
            "fps": 10, "gifLongEdge": request.gif_resolution,
            **({"hand": request.gif_hand} if request.gif_hand is not None else {}),
            **({"handSize": request.gif_hand_size} if request.gif_hand_size is not None else {}),
            **({"microstrokes": request.microstrokes} if request.microstrokes else {})}


def _preflight(snapshot: dict[str, Any], request: ExportRequest, view: dict[str, Any] | None) -> dict[str, Any]:
    if view is None:
        project = snapshot["project"]
        result = project.get("result") or {}
        files = result.get("files") or {}
        if request.format == "trazo":
            _execute({"action": "export", "state": snapshot})
            return {"ready": True, "warnings": [], "format": request.format}
        if request.format == "engine_zip":
            if not result.get("zip"):
                raise _error(409, "EXPORT_UNAVAILABLE", "El proyecto no dispone del ZIP original del motor.")
            return {"ready": True, "format": request.format,
                    "warnings": ["El ZIP original conserva el orden generado inicialmente; usa edited_zip para entregar el orden actual."]}
        if request.format == "flat_color_zip":
            flat = snapshot["project"].get("flatColor") or {}
            record = (flat.get("records") or {}).get(flat.get("current")) or {}
            state = record.get("state") or {}
            if not (flat.get("assets") or {}).get(record.get("referenceId")) or not (flat.get("proposals") or {}).get(state.get("proposalId")):
                raise _error(409, "FLAT_COLOR_UNAVAILABLE", "Faltan referencia y propuesta cromática aplicable.")
            proposal = flat["proposals"][state["proposalId"]]
            if any(not (state.get("decisions") or {}).get(region["id"]) for region in proposal["regions"]):
                raise _error(409, "FLAT_COLOR_INCOMPLETE", "Falta una decisión cromática.")
            return {"ready": True, "warnings": [], "format": request.format,
                    "layers_pending": record.get("sourceKey") != record.get("generatedKey")}
        if request.format == "composition_png":
            spec = request.composition
            if not spec or spec.width * spec.height > 16_777_216 or not any(spec.layers.model_dump().values()):
                raise _error(422, "INVALID_INPUT", "Indica dimensiones y al menos una capa de composición.")
            if spec.layers.shadows and not files.get("sombras.png"):
                raise _error(409, "EXPORT_UNAVAILABLE", "El proyecto no dispone de capa de sombras.")
        assets = _execute({"action": "export_assets", "state": snapshot,
                           "expected": request.expected.model_dump()})["result"]
        available = {
            "color_svg": bool(assets["color_svg"]),
            "color_simplified_png": bool(assets["color_png"]),
            "color_original_png": bool(result.get("color_export_png") or files.get("color.png", {}).get("data")),
            "layer_color": bool(result.get("color_export_png") or files.get("color.png", {}).get("data")),
            "layer_shadows": bool(files.get("sombras.png")),
            "paint_zip": bool(result.get("mask_preview_png")),
            "composition_png": request.format != "composition_png" or not request.composition.layers.color
                               or bool(files.get("color.png") or files.get("color.svg") or project.get("colorEditor")),
        }
        if request.format in available and not available[request.format]:
            raise _error(409, "EXPORT_UNAVAILABLE", "El proyecto no dispone de esta capa o formato.")
        return {"ready": True, "warnings": [], "format": request.format}
    result = _execute({"action": "visual_evaluate", "state": snapshot,
                       "body": {"expected": request.expected.model_dump(), **view, "frameIndex": 0}})["result"]
    count = result["plan"]["count"]
    if count > MAX_PRODUCTION_FRAMES or request.format == "gif" and count > GIF_MAX_FRAMES:
        raise _error(422, "FRAME_LIMIT", "La producción supera el límite de fotogramas del formato.")
    if request.format == "mp4":
        caps = video_capabilities()
        if not caps['available']:
            raise _error(503, "ENCODER_UNAVAILABLE", caps.get("diagnostic", {}).get("message", "FFmpeg, FFprobe o libx264 no están disponibles."))
    return {"ready": True, "format": request.format, "plan": result["plan"], "warnings": [],
            "configuration_id": result["evaluation"]["configurationId"]}


def _artifact(job: dict[str, Any], path: Path, mime: str, suffix: str, verification: dict[str, Any]) -> dict[str, Any]:
    size = path.stat().st_size
    if size < 1 or size > MAX_OUTPUT:
        raise ValueError("El entregable no supera el límite de tamaño.")
    digest = sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    name = f"trazostudio-{job['input']['document_id'][:8]}-{job['format']}.{suffix}"
    manifest = {"artifact_id": job["job_id"], "format": job["format"], "mime": mime,
                "suggested_filename": name, "bytes": size, "sha256": digest.hexdigest(),
                "document": job["input"]["document_id"], "revision": job["input"]["revision"],
                "fingerprint": job["input"]["fingerprint"], "snapshot_id": job["snapshot_id"],
                "configuration": job["parameters"], "verification": verification,
                "download_path": f"/api/headless/sessions/{job['session_id']}/jobs/{job['job_id']}/download"}
    return manifest


def _publish(job: dict[str, Any], payload: bytes | Path, mime: str, suffix: str,
             verification: dict[str, Any]) -> dict[str, Any]:
    target = ROOT / f"{job['job_id']}.{suffix}"
    if isinstance(payload, Path):
        os.replace(payload, target)
    else:
        if len(payload) > MAX_STATIC_BYTES:
            raise ValueError("El entregable estático supera 128 MiB.")
        temporary = ROOT / f"{job['job_id']}.partial"
        temporary.write_bytes(payload)
        os.replace(temporary, target)
    if job["cancel"]:
        target.unlink(missing_ok=True)
        raise asyncio.CancelledError()
    job["artifact_path"] = target
    return _artifact(job, target, mime, suffix, verification)


def _static(snapshot: dict[str, Any], request: ExportRequest) -> tuple[bytes, str, str, dict[str, Any]]:
    project = snapshot["project"]
    if request.format == "trazo":
        exported = _execute({"action": "export", "state": snapshot})["result"]["project"]
        return json.dumps(exported, ensure_ascii=False, separators=(",", ":")).encode(), "application/vnd.trazostudio.project+json", "trazo", {"project_validated": True}
    if request.format == "engine_zip":
        return _decode(project["result"]["zip"]), "application/zip", "zip", {"package": "original_engine", "current_order": False}
    if request.format == "composition_png":
        spec = request.composition.model_dump()
        rendered = _execute({"action": "export_composition", "state": snapshot,
                             "expected": request.expected.model_dump(), "spec": spec})["result"]
        return _decode(rendered["data"]), "image/png", "png", {"placement": rendered["placement"],
            "backend": rendered["backend"], "layers": spec["layers"], "width": spec["width"], "height": spec["height"]}
    if request.format == "flat_color_zip":
        from studio.flat_color_api import _archive, _render
        flat = project["flatColor"]
        record = flat["records"][flat["current"]]
        state = record["state"]
        reference = flat["assets"][record["referenceId"]]
        proposal = flat["proposals"][state["proposalId"]]
        decisions = []
        for region in proposal["regions"]:
            decision = state.get("decisions", {}).get(region["id"])
            if not decision:
                raise _error(409, "FLAT_COLOR_INCOMPLETE", "Falta una decisión cromática.")
            decisions.append(decision)
        options = {**record["options"], "barriers": state.get("barriers", [])}
        rendered = _render(_decode(project["source"]["data"]), _decode(reference["base64"]),
                           json.dumps(options), json.dumps(decisions), proposal["proposal_hash"])
        return _archive(rendered), "application/zip", "zip", {"package": "flat_color", "result_hash": rendered.result_hash}
    from studio.app import _export_edited, _paint_package, _replace_archive_strokes
    assets = _execute({"action": "export_assets", "state": snapshot,
                       "expected": request.expected.model_dump()})["result"]
    result = project["result"]
    files = result["files"]
    strokes = _decode(assets["strokes"])
    color_svg = _decode(assets["color_svg"])
    color_png = _decode(assets["color_png"])
    original_png = _decode(result.get("color_export_png") or files.get("color.png", {}).get("data"))
    fmt = request.format
    if fmt in {"strokes_svg", "layer_strokes"}:
        return strokes, "image/svg+xml", "svg", {"paths": len(snapshot["history"]["present"]["strokes"])}
    if fmt == "color_svg" and color_svg:
        return color_svg, "image/svg+xml", "svg", {"color_edited": bool(project.get("colorEditor"))}
    if fmt == "color_simplified_png" and color_png:
        return color_png, "image/png", "png", {"color_edited": bool(project.get("colorEditor")), "raster_backend": "@napi-rs/canvas"}
    if fmt in {"color_original_png", "layer_color"} and original_png:
        return original_png, "image/png", "png", {"source": "result.color_export_png"}
    if fmt == "layer_shadows" and files.get("sombras.png"):
        return _decode(files["sombras.png"]["data"]), "image/png", "png", {"source": "result.files"}
    archive = _decode(result["zip"])
    if fmt == "edited_zip":
        output = _export_edited(archive, color_svg, color_png, strokes) if color_svg and color_png else _replace_archive_strokes(archive, strokes)
        return output, "application/zip", "zip", {"package": "edited", "color_edited": bool(project.get("colorEditor"))}
    if fmt == "paint_zip":
        mask = _decode(result.get("mask_preview_png"))
        if not mask:
            raise _error(409, "MASK_UNAVAILABLE", "Falta la máscara efectiva guardada.")
        source = project["source"]
        flat = project.get("flatColor") or {}
        record = flat.get("records", {}).get(flat.get("current")) or {}
        applied = flat.get("assets", {}).get(record.get("appliedId"))
        data = _decode(applied["base64"]) if applied and record.get("sourceKey") == record.get("appliedId") else _decode(source["data"])
        ink_source = _decode(source["data"]) if applied else None
        output = _paint_package(data, mask, strokes, request.brush_width,
                                (result.get("color_group_options") or {}).get("ink_mode", "all"),
                                source["name"], color_png, ink_source)
        return output, "application/zip", "zip", {"package": "paint_layers", "brush_width": request.brush_width}
    raise _error(409, "EXPORT_UNAVAILABLE", "El proyecto no dispone de esta capa o formato.")


async def _run_export(job: dict[str, Any], snapshot: dict[str, Any], request: ExportRequest) -> None:
    entry = None
    encoder = None
    started = monotonic()
    render_ms = 0.0
    pipe_write_ms = 0.0
    preparation_ms = 0.0
    finalization_ms = 0.0
    verification_ms = 0.0
    transfer_bytes = 0
    wire_bytes = 0
    python_rss_peak = _rss(os.getpid())
    node_rss_peak = None
    ffmpeg_rss_peak = None
    temp_disk_peak = 0
    terminal = "FAILED"
    failure = None
    from .execution_api import _slots  # Current application lifespan semaphore.
    acquired = False
    try:
        await _slots.acquire()
        acquired = True
        if job["cancel"]:
            raise asyncio.CancelledError()
        job.update(state="RUNNING", started_at=time(), progress={"phase": "preparing"})
        if request.format in STATIC_FORMATS:
            payload, mime, suffix, verification = await run_in_threadpool(_static, snapshot, request)
            if job["cancel"]:
                raise asyncio.CancelledError()
            job["progress"] = {"phase": "publishing"}
            job["result"] = _publish(job, payload, mime, suffix, verification)
        else:
            preparation_started = monotonic()
            entry = await _prepare(job["session_id"], job["input"], job["view"], snapshot,
                                   job["generation"], ephemeral=True)
            preparation_ms = (monotonic() - preparation_started) * 1000
            job["worker_id"] = entry["worker_id"]
            plan = entry["plan"]
            count, fps = plan["count"], plan["fps"]
            width, height = entry["dimensions"]["width"], entry["dimensions"]["height"]
            job["snapshot_id"] = entry["snapshot_id"]
            if request.format == "mp4":
                options = {**(snapshot["project"].get("videoExport") or {}),
                           **(_video(request.video) if request.video else {})}
                crf = options.get("crf", 18)
                encoder = await run_in_threadpool(start_encoder, width, height, fps, count, crf, parent=str(ROOT))
                job["encoder"] = encoder
                job["on_cancel"] = lambda: cancel_encoder(encoder)
            else:
                frames = []
                if count > GIF_MAX_FRAMES:
                    raise _error(422, "FRAME_LIMIT", "El GIF supera el límite oficial de 200 fotogramas.")
            phases: dict[str, int] = {}
            for index in range(count):
                if job["cancel"]:
                    raise asyncio.CancelledError()
                if monotonic() - started > MAX_PRODUCTION_SECONDS:
                    raise _error(503, "JOB_TIMEOUT", "La producción superó el tiempo máximo.")
                answer = await run_in_threadpool(_execute, {"action": "prepared_frame",
                    "preparation_id": entry["preparation_id"], "body": {"frameIndex": index}},
                    worker_id=entry["worker_id"])
                frame = answer["result"]
                wire_bytes += len(json.dumps(answer, separators=(",", ":")).encode())
                png = base64.b64decode(frame["data"])
                if sha256(png).hexdigest() != frame["sha256"]:
                    raise ValueError("Huella de fotograma incorrecta.")
                transfer_bytes += len(png)
                render_ms += frame["renderMs"]
                if value := frame.get("memory", {}).get("rssBytes"):
                    node_rss_peak = max(node_rss_peak or 0, value)
                if value := _rss(os.getpid()):
                    python_rss_peak = max(python_rss_peak or 0, value)
                phase = frame["evaluation"]["phase"]
                phases[phase] = phases.get(phase, 0) + 1
                if request.format == "mp4":
                    job["progress"] = {"phase": "encoding", "completed": index, "total": count,
                                       "rendered": index + 1, "accepted": index,
                                       "fraction": .85 * index / count, "elapsed_seconds": monotonic() - started}
                    pipe_started = monotonic()
                    await run_in_threadpool(append_frame, encoder, index, png)
                    pipe_write_ms += (monotonic() - pipe_started) * 1000
                    if value := _rss(encoder["proc"].pid):
                        ffmpeg_rss_peak = max(ffmpeg_rss_peak or 0, value)
                    temp_disk_peak = max(temp_disk_peak, Path(encoder["output"]).stat().st_size
                                         if Path(encoder["output"]).exists() else 0)
                else:
                    frames.append(png)
                    if sum(map(len, frames)) > GIF_MAX_BYTES:
                        raise _error(413, "GIF_MEMORY_LIMIT", "Los fotogramas superan el límite oficial del GIF.")
                job["progress"] = {"phase": "rendering", "completed": index + 1, "total": count,
                                   "rendered": index + 1,
                                   "accepted": encoder["index"] if encoder else 0,
                                   "fraction": .85 * (index + 1) / count,
                                   "elapsed_seconds": monotonic() - started}
                await asyncio.sleep(0)
            if job["cancel"]:
                raise asyncio.CancelledError()
            job["progress"] = {"phase": "encoding", "completed": count, "total": count,
                               "rendered": count, "accepted": encoder["index"] if encoder else 0,
                               "fraction": .9, "elapsed_seconds": monotonic() - started}
            if request.format == "mp4":
                finalization_started = monotonic()
                verified = await run_in_threadpool(finish_job, encoder)
                finalization_ms = (monotonic() - finalization_started) * 1000
                temp_disk_peak = max(temp_disk_peak, Path(encoder["output"]).stat().st_size)
                job["progress"] = {"phase": "verifying", "completed": count, "total": count,
                                   "rendered": count, "accepted": count, "fraction": .96,
                                   "elapsed_seconds": monotonic() - started}
                from studio.professional_video import verify_decoding
                verification_started = monotonic()
                decode = await run_in_threadpool(verify_decoding, encoder)
                verification_ms = (monotonic() - verification_started) * 1000
                metadata = {"ffprobe": verified["metadata"], "decode": decode, "phases": phases}
                path: bytes | Path = Path(encoder["output"])
                mime, suffix = "video/mp4", "mp4"
            else:
                finalization_started = monotonic()
                payload = await run_in_threadpool(encode_gif, frames, fps)
                finalization_ms = (monotonic() - finalization_started) * 1000
                frames.clear()
                from studio.animation import verify_gif
                verification_started = monotonic()
                verified = await run_in_threadpool(verify_gif, payload, width, height, count, fps)
                verification_ms = (monotonic() - verification_started) * 1000
                metadata = {"gif": verified, "phases": phases}
                path = payload
                mime, suffix = "image/gif", "gif"
            if job["cancel"]:
                raise asyncio.CancelledError()
            job["progress"] = {"phase": "publishing", "completed": count, "total": count,
                               "rendered": count, "accepted": count, "fraction": .99,
                               "elapsed_seconds": monotonic() - started}
            publication_started = monotonic()
            job["result"] = _publish(job, path, mime, suffix,
                {**metadata, "metrics": {"preparation_ms": round(preparation_ms, 3),
                 "renderer_ms_sum": round(render_ms, 3), "pipe_write_ms_sum": round(pipe_write_ms, 3),
                 "encode_finish_and_probe_ms": round(finalization_ms, 3),
                 "decode_verification_ms": round(verification_ms, 3),
                 "elapsed_seconds_before_publication": round(monotonic() - started, 3),
                 "png_bytes_transferred": transfer_bytes, "node_response_wire_bytes": wire_bytes,
                 "python_rss_peak_observed_bytes": python_rss_peak,
                 "node_rss_peak_observed_bytes": node_rss_peak,
                 "ffmpeg_rss_peak_observed_bytes": ffmpeg_rss_peak,
                 "temp_disk_peak_observed_bytes": temp_disk_peak}})
            job["result"]["verification"]["metrics"]["publication_ms"] = round((monotonic() - publication_started) * 1000, 3)
            job["result"]["verification"]["metrics"]["total_seconds"] = round(monotonic() - started, 3)
            job["result"]["verification"]["metrics"]["effective_fps"] = round(count / (monotonic() - started), 3)
        terminal = "SUCCEEDED"
    except asyncio.CancelledError:
        terminal = "CANCELLED"
    except Exception as exc:
        terminal = "CANCELLED" if job["cancel"] else "FAILED"
        failure = None if job["cancel"] else _failure(exc)
    finally:
        # A terminal state is a promise that cleanup is already complete.
        # Keep both the slot and preparation reservation while waiting for it.
        cleanup_error = None
        try:
            job["progress"] = {**job["progress"], "phase": "cleaning"}
            if encoder:
                try:
                    await run_in_threadpool(cleanup_encoder, encoder)
                    if Path(encoder["dir"]).exists() or any(
                        child and child.poll() is None
                        for child in (encoder.get(key) for key in ("proc", "probe_proc", "verify_proc"))
                    ):
                        raise RuntimeError("No se pudieron liberar los recursos de FFmpeg.")
                except Exception as exc:
                    cleanup_error = exc
                finally:
                    job.pop("encoder", None)
                    job.pop("on_cancel", None)
            if entry:
                from .execution_api import _preparations
                try:
                    await _release(entry, strict=True)
                except Exception as exc:
                    cleanup_error = cleanup_error or exc
                finally:
                    with _registry:
                        _preparations.pop(entry["preparation_id"], None)
            with _registry:
                if job["cancel"]:
                    terminal, failure = "CANCELLED", None
                if cleanup_error:
                    terminal, failure = "FAILED", {"code": "EXPORT_CLEANUP_FAILED", "message": str(cleanup_error)}
                if terminal != "SUCCEEDED":
                    job.pop("result", None)
                    job.pop("artifact_path", None)
                    for suffix in ("partial", "mp4", "gif", "zip", "png", "svg", "trazo"):
                        try:
                            (ROOT / f"{job['job_id']}.{suffix}").unlink(missing_ok=True)
                        except OSError as exc:
                            terminal = "FAILED"
                            failure = {"code": "EXPORT_CLEANUP_FAILED", "message": str(exc)}
                progress = {**job["progress"], "phase": "finished", "elapsed_seconds": monotonic() - started}
                if terminal == "SUCCEEDED":
                    progress["fraction"] = 1
                job.update(state=terminal, completed_at=time(), progress=progress, error=failure)
        finally:
            if acquired:
                _slots.release()


@router.get("/exports/options", response_model=None, responses=documented(ExportOptionsResponse))
def export_options() -> dict[str, Any]:
    caps = video_capabilities()
    return {"formats": {"mp4": {"encoder": "studio.professional_video", "fps": [24, 25, 30, 60],
                              "crf": [0, 51], "max_side": 4096, "max_pixels": 16777216,
                              "codec": "libx264", "pixel_format": "yuv420p", "available": caps["available"], **({"diagnostic": caps["diagnostic"]} if "diagnostic" in caps else {})},
                        "gif": {"encoder": "studio.animation.encode_gif", "fps": [10], "seconds": [2, 20],
                                "resolution_long_edge": [320, 640], "upscales_source": False, "max_frames": GIF_MAX_FRAMES,
                                "transparent": False, "loop": True},
                        "quick_preview_gif": {"scopes": ["scene", "story"], "available": True, "source_fps": 30, "fps": 10, "source_frames": [6, 450], "source_frame_step": 3, "max_samples": 150, "resolution_long_edge_max": 640, "upscales_source": False, "audio": False, "transparent": False, "loop": True, "ffmpeg_required": False},
                        "static": sorted(STATIC_FORMATS),
                        "composition_png": {"max_side": 4096, "max_pixels": 16777216,
                            "backgrounds": ["transparent", "white", "#RRGGBB"],
                            "layers": ["ink", "color", "shadows"],
                            "presets_long_edge_px": {"HD": 1280, "Full HD": 1920, "QHD": 2560, "4K UHD": 3840}}},
            "document_mutation": False, "snapshot": True, "restart_persistence": False,
            "result_ttl_seconds": RESULT_TTL, "max_production_frames": MAX_PRODUCTION_FRAMES,
            "max_production_seconds": MAX_PRODUCTION_SECONDS, "max_output_bytes": MAX_OUTPUT,
            "max_artifact_storage_bytes": MAX_ARTIFACTS_BYTES, "download": "binary",
            "hand_asset": list(get_args(HandAsset)),
            "hand_motion": ["CLASSIC", "NATURAL-LITE"], "microstrokes": ["draw", "reveal"], "hand_size_percent": {"min_exclusive": 0, "max": 400},
            "intro_duration_ms": [100, 3000], "color_duration_ms": [0, 60000],
            "final_hold_ms": [0, 3600000], "production_preset": "persisted video settings unless overridden",
            "experimental": ["paint_zip"]}


@router.post("/sessions/{session_id}/exports/preflight", response_model=None, responses=documented(ExportPreflight))
async def export_preflight(session_id: str, request: ExportRequest) -> dict[str, Any]:
    with _lock:
        session = _get(session_id)
    async with session["lock"]:
        snapshot = session["state"]
        if snapshot is None:
            raise _error(400, "NO_DOCUMENT", "La sesión no contiene un proyecto.")
        current = await run_in_threadpool(_identity, snapshot)
        if request.expected.model_dump() != {key: current[key] for key in ("document_id", "revision", "fingerprint")}:
            raise _error(409, "STALE_REVISION", "La identidad esperada no coincide.")
        view = _view(request, snapshot) if request.format in {"mp4", "gif"} else None
        return await run_in_threadpool(_preflight, snapshot, request, view)


@router.post("/sessions/{session_id}/exports", response_model=None,
             responses=documented(JobStatus, errors={**ERRORS, 507: {"model": ErrorEnvelope,
                 "description": "STORAGE_LIMIT: message reports stored artifact bytes, active maximum-format reservations, incoming reservation and quota. Wait for active jobs and release unneeded terminal results."}}))
async def create_export(session_id: str, request: ExportRequest) -> dict[str, Any]:
    with _lock:
        session = _get(session_id)
    async with session["lock"]:
        snapshot, generation = session["state"], session["generation"]
        if snapshot is None:
            raise _error(400, "NO_DOCUMENT", "La sesión no contiene un proyecto.")
        key = _key(request)
        with _registry:
            prior = _requests.get((session_id, request.request_id))
            if prior:
                if prior[0] != key:
                    raise _error(409, "REQUEST_CONFLICT", "Identificador usado con otros parámetros.")
                if prior[1] in _jobs:
                    return _job_status(_jobs[prior[1]]).model_dump()
        current = await run_in_threadpool(_identity, snapshot)
        if request.expected.model_dump() != {name: current[name] for name in ("document_id", "revision", "fingerprint")}:
            raise _error(409, "STALE_REVISION", "La identidad esperada no coincide.")
        view = _view(request, snapshot) if request.format in {"mp4", "gif"} else None
        preflight = await run_in_threadpool(_preflight, snapshot, request, view)
        with _registry:
            active = [job for job in _jobs.values() if job["state"] not in TERMINAL]
            if sum(job["session_id"] == session_id for job in active) >= MAX_SESSION_JOBS:
                raise _error(409, "SESSION_JOB_LIMIT", "La sesión ya tiene un trabajo activo.")
            if len(active) >= pool.size + MAX_PENDING_JOBS or len(_jobs) >= MAX_RETAINED_JOBS:
                raise _error(409, "JOB_LIMIT", "La capacidad de trabajos está agotada.")
            stored = sum(path.stat().st_size for path in ROOT.iterdir() if path.is_file())
            reserved = sum(MAX_OUTPUT if item.get("format") == "mp4" else MAX_STATIC_BYTES
                           for item in active if item.get("operation", "").startswith("export_"))
            requested = MAX_OUTPUT if request.format == "mp4" else MAX_STATIC_BYTES
            if stored + reserved + requested > MAX_ARTIFACTS_BYTES:
                raise _error(507, "STORAGE_LIMIT", storage_limit_message(stored, reserved, requested))
            job_id = str(uuid4())
            snapshot_id = sha256(json.dumps({"identity": request.expected.model_dump(),
                                           "project_fingerprint": current["project_fingerprint"],
                                           "options": request.model_dump(exclude={"expected", "request_id"})},
                                           sort_keys=True).encode()).hexdigest()
            job = {"job_id": job_id, "operation": "export_" + (request.format if view else "static"),
                   "session_id": session_id, "input": request.expected.model_dump(), "generation": generation,
                   "format": request.format, "parameters": request.model_dump(exclude={"expected", "request_id"}),
                   "view": view, "snapshot_id": snapshot_id, "preflight": preflight,
                   "state": "QUEUED", "progress": {"phase": "queued"}, "created_at": time(), "cancel": False,
                   "on_release": lambda: job.get("artifact_path", ROOT / f"{job_id}.missing").unlink(missing_ok=True)}
            _jobs[job_id] = job
            _requests[(session_id, request.request_id)] = (key, job_id)
        job["task"] = asyncio.create_task(_run_export(job, snapshot, request))
        return _job_status(job).model_dump()


@router.get("/sessions/{session_id}/jobs/{job_id}/download", response_class=Response,
            responses=binary(("video/mp4", "image/gif", "image/png", "image/svg+xml", "application/zip", "application/vnd.trazostudio.project+json"),
                {**HASH_HEADER, "Content-Disposition": "Suggested safe download filename."},
                "Download an already published artifact. Its media type is advertised by the manifest."))
def download_export(session_id: str, job_id: str) -> FileResponse:
    with _registry:
        job = _jobs.get(job_id)
        if not job or job["session_id"] != session_id or not job["operation"].startswith("export_"):
            raise _error(404, "JOB_NOT_FOUND", "El trabajo no existe.")
        if job["state"] != "SUCCEEDED" or "artifact_path" not in job:
            raise _error(409, "JOB_NOT_COMPLETE", "No existe un entregable completo.")
        if time() - job.get("completed_at", time()) > RESULT_TTL:
            raise _error(410, "JOB_EXPIRED", "El entregable ha caducado.")
        path, manifest = job["artifact_path"], job["result"]
    if not path.is_file() or path.parent != ROOT:
        raise _error(410, "ARTIFACT_MISSING", "El entregable ya no está disponible.")
    return FileResponse(path, media_type=manifest["mime"], filename=manifest["suggested_filename"],
                        headers={"X-Content-SHA256": manifest["sha256"]})
