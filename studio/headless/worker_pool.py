"""Bounded local Node workers. Python sessions remain the document authority."""

from __future__ import annotations

from .resource_transport import pack, unpack, ResourceError

import atexit
import json
import os
from pathlib import Path
import subprocess
from threading import Event, Lock, Timer
from time import monotonic, sleep, time
from typing import Any


WORKER_SCRIPT = Path(__file__).with_name("worker.cjs")


class WorkerFault(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def _bounded_env(name: str, default: int, maximum: int) -> int:
    try:
        return max(1, min(maximum, int(os.environ.get(name, str(default)))))
    except ValueError:
        return default


MAX_WIRE_BYTES = _bounded_env("TRAZO_HEADLESS_MAX_WIRE_MIB", 256, 256) * 1024 * 1024


def project_request(payload: dict[str, Any]) -> dict[str, Any]:
    """Disposable read view; committed Python snapshots and all writes stay complete.

    These actions read history.present and only the lengths of past/future. Keep
    the full project (including R0/archive) for canonical project fingerprints.
    Unknown actions deliberately use the complete transport contract.
    """
    if payload.get("action") not in {"inspect", "export", "visual_status", "visual_sequence",
                                     "visual_evaluate", "visual_frame", "visual_samples", "prepare_visual", "color_status"}:
        return payload
    state = payload.get("state")
    if not state:
        return payload
    history = state["history"]
    view = {key: state[key] for key in ("documentId", "revision", "project", "referenceTransition") if key in state}
    view["history"] = {**history, "past": [None] * len(history["past"]),
                       "future": [None] * len(history["future"])}
    if payload.get("action") == "color_status":
        operational = state.get("colorOperational") or {}
        view["colorOperational"] = {**operational, "simulations": {
            key: {"id": sim["id"], "kind": sim["kind"], "expected": sim["expected"],
                  "computed": {"calculation_ms": sim["computed"].get("calculation_ms")}}
            for key, sim in operational.get("simulations", {}).items()}}
    return {**payload, "state": view}


class NodeWorker:
    def __init__(self, index: int):
        self.index = index
        self.lock = Lock()
        self.process: subprocess.Popen | None = None
        self.calls = 0
        self.restarts = 0
        self.last_rss_bytes: int | None = None
        self.last_diagnostics: dict[str, Any] | None = None
        self.last_response_bytes = 0

    def _start(self) -> None:
        self.process = subprocess.Popen(["node", str(WORKER_SCRIPT)], stdin=subprocess.PIPE,
                                        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=64 * 1024)
        self.restarts += 1

    def close(self) -> None:
        process, self.process = self.process, None
        if process is None:
            return
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=2)
        for stream in (process.stdin, process.stdout, process.stderr):
            if stream:
                try:
                    stream.close()
                except OSError:
                    pass  # A killed Windows child can invalidate its pipe handles.

    def exchange(self, raw: bytes, timeout: int) -> dict[str, Any]:
        if self.process is None or self.process.poll() is not None:
            self.close()
            try:
                self._start()
            except OSError as exc:
                raise WorkerFault("WORKER_UNAVAILABLE", "No se pudo iniciar Node.") from exc
        process = self.process
        assert process and process.stdin and process.stdout
        expired = False
        finished = Event()
        guard = Lock()

        def terminate() -> None:
            nonlocal expired
            with guard:
                if finished.is_set():
                    return
                expired = True
                if process.poll() is None:
                    process.kill()

        timer = Timer(timeout, terminate)
        timer.start()
        try:
            process.stdin.write(raw + b"\n")
            process.stdin.flush()
            line = process.stdout.readline(MAX_WIRE_BYTES + 1)
            if len(line) > MAX_WIRE_BYTES:
                process.kill()
                raise WorkerFault("RESULT_TOO_LARGE", "La respuesta del trabajador supera 256 MiB.")
            if expired:
                raise WorkerFault("WORKER_TIMEOUT", "El trabajador superó el tiempo de ejecución.")
            if not line.endswith(b"\n"):
                raise WorkerFault("WORKER_LOST", "El trabajador terminó sin respuesta completa.")
            self.calls += 1
            self.last_response_bytes = len(line)
            try:
                answer = unpack(line, max_bytes=MAX_WIRE_BYTES)
            except ResourceError as exc:
                raise WorkerFault("WORKER_LOST", "Invalid internal resource response: " + str(exc)) from exc
            if "transport_error" in answer:
                detail = answer["transport_error"]
                raise WorkerFault(detail.get("code", "WORKER_LOST"), detail["message"])
            self.last_rss_bytes = answer.get("worker_rss_bytes")
            self.last_diagnostics = answer.get("worker_diagnostics")
            return answer
        except WorkerFault:
            self.close()
            raise
        except (BrokenPipeError, OSError, ValueError, UnicodeDecodeError) as exc:
            self.close()
            raise WorkerFault("WORKER_LOST", "El trabajador no respondió correctamente.") from exc
        finally:
            with guard:
                finished.set()
                timer.cancel()


class WorkerPool:
    def __init__(self):
        self.size = _bounded_env("TRAZO_HEADLESS_WORKERS", 2, 4)
        self.workers = [NodeWorker(index) for index in range(self.size)]
        self.wait_seconds = _bounded_env("TRAZO_HEADLESS_QUEUE_WAIT_SECONDS", 5, 60)
        self.rss_soft_bytes = max(128, _bounded_env("TRAZO_HEADLESS_RSS_SOFT_MIB", 512, 1024)) * 1024 * 1024
        self.closed = False

    def start(self) -> None:
        # Preserve the shared pool identity imported by all API modules. close()
        # has already joined workers; NodeWorker.exchange starts new processes.
        self.closed = False

    def call(self, payload: dict[str, Any], *, worker_id: int | None = None, timeout: int = 60,
             raw: bytes | None = None) -> dict[str, Any]:
        transport = None
        if raw is None:
            payload = project_request(payload)
            try:
                raw, transport = pack(payload, max_bytes=MAX_WIRE_BYTES)
            except ResourceError as exc:
                raise WorkerFault("SESSION_TOO_LARGE", str(exc)) from exc
        if len(raw) > MAX_WIRE_BYTES:
            raise WorkerFault("SESSION_TOO_LARGE", "La solicitud supera 256 MiB serializados.")
        if self.closed:
            raise WorkerFault("WORKER_SHUTDOWN", "El servicio está cerrando.")
        worker = None
        if worker_id is not None:
            if worker_id < 0 or worker_id >= self.size:
                raise WorkerFault("WORKER_LOST", "El trabajador solicitado no existe.")
            worker = self.workers[worker_id]
            if not worker.lock.acquire(timeout=self.wait_seconds):
                raise WorkerFault("WORKER_SATURATED", "El trabajador solicitado está ocupado.")
        else:
            deadline = monotonic() + self.wait_seconds
            while monotonic() < deadline:
                for candidate in self.workers:
                    if candidate.lock.acquire(blocking=False):
                        worker = candidate
                        break
                if worker:
                    break
                sleep(.005)
            if worker is None:
                raise WorkerFault("WORKER_SATURATED", "No hay trabajador libre.")
        try:
            started = time()
            outcome = "OK"
            answer = None
            answer = worker.exchange(raw, timeout)
            if not answer.get("ok"):
                outcome = (answer.get("error") or {}).get("code", "WORKER_REJECTED")
            if worker.last_rss_bytes and worker.last_rss_bytes > self.rss_soft_bytes:
                worker.close()
                raise WorkerFault("WORKER_MEMORY_PRESSURE", "El trabajador superó el umbral RSS configurado.")
            return {"worker_id": worker.index, "answer": answer}
        except WorkerFault as exc:
            outcome = exc.code
            raise
        finally:
            target = os.environ.get("TRAZO_HEADLESS_TRACE")
            if target:
                # Opt-in diagnostics never serialize or retain the document itself.
                state = payload.get("state") or {}
                history = state.get("history") or {}
                editor = (state.get("project") or payload.get("project") or {}).get("editor") or {}
                record = {"action": payload.get("action"), "started": started, "ended": time(),
                          "outcome": outcome, "worker": worker.index, "calls": worker.calls,
                          "input_bytes": len(raw), "resource_transport": transport, "rss_bytes": answer.get("worker_rss_bytes") if answer else None,
                          "response_bytes": worker.last_response_bytes if answer else None,
                          "diagnostics": answer.get("worker_diagnostics") if answer else None,
                          "strokes": len((history.get("present") or editor.get("document") or {}).get("strokes", [])),
                          "past": len(history.get("past", [])), "future": len(history.get("future", [])),
                          "reference": (editor.get("compaction") or {}).get("id"),
                          "archive": len(editor.get("compactionArchive", []))}
                try:
                    with open(target, "a", encoding="utf-8") as stream:
                        stream.write(json.dumps(record, separators=(",", ":")) + "\n")
                except OSError:
                    pass  # Diagnostics must not change transaction semantics.
            worker.lock.release()

    def stats(self) -> dict[str, Any]:
        return {"configured_workers": self.size, "rss_soft_bytes": self.rss_soft_bytes,
                "max_wire_bytes": MAX_WIRE_BYTES, "workers": [
            {"id": worker.index, "pid": worker.process.pid if worker.process and worker.process.poll() is None else None,
             "calls": worker.calls, "starts": worker.restarts,
             "last_rss_bytes": worker.last_rss_bytes} for worker in self.workers]}

    def close(self) -> None:
        self.closed = True
        for worker in self.workers:
            with worker.lock:
                worker.close()


pool = WorkerPool()
atexit.register(pool.close)
