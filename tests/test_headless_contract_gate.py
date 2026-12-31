"""Independent black-box acceptance for the mandatory Headless contract handshake.

Uses fresh loopback HTTP services only; never probes a running Studio instance.
The receipt is a capability-discovery acknowledgement, not authentication.
"""
from __future__ import annotations

from contextlib import contextmanager
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener

import pytest

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "/api/headless"
BOOT = PREFIX + "/discovery"
CONTRACT = BOOT + "/contract"
ACK = CONTRACT + "/ack"
HEADER = "X-Trazo-Contract"
DIGEST_HEADER = "x-trazo-contract-digest"
MODE_HEADER = "x-trazo-contract-mode"
MODE_ENV = "TRAZO_HEADLESS_CONTRACT_MODE"
INVALID_RECEIPT = "a" * 43

# Independently stated scope: exhaustive existing productive operations, not a
# list inferred from responses or the gate implementation under test. New
# operations must be deliberately classified rather than accidentally public.
PROTECTED = frozenset("""
create_session open_project create_source_project create_blank_project undo redo
scene_create scene_apply scene_asset_preview scene_render scene_timeline_frame scene_timeline_video scene_timeline_gif scene_audio_import
story_create story_apply story_timeline_frame story_timeline_video story_timeline_gif
simulate_mask mask_visual apply_mask generate_from_mask
set_stroke_width select_organization simulate_organization apply_organization
diagnose_organization diagnostic_organization_evidence compare_organization_geometry
simulate_deletion apply_deletion simulate_merge apply_merge calculate_compaction
compare_compaction_states select_compaction_state apply_compaction compaction_visual
configure_color simulate_group_color simulate_transfer_color select_color_simulation apply_color color_visual
configure_visual visual_frame visual_samples create_preparation frame_prepared
export_project create_export create_job
""".split())
PUBLIC = frozenset("""
close_session session_state document_readiness scene_inspect scene_timeline_inventory
story_inspect story_timeline_preflight story_timeline_gif_preflight
scene_timeline_zone_plan scene_timeline_zone_fit_plan scene_timeline_merge_plan scene_timeline_reorder_plan scene_audio_waveform scene_timeline_preflight scene_timeline_gif_preflight
mask_options mask_status list_mask_simulations discard_mask_simulation
inspect_organization query_organization organization_request_status diagnostic_organization_results
reconcile_organization find_merge_candidates compaction_status list_compaction_states get_compaction_state
color_options color_status list_color_simulations get_color_simulation discard_color_simulation
visual_options visual_status visual_sequence visual_evaluate evaluate_prepared release_preparation
export_options export_preflight download_export capabilities execution_capabilities job_status
cancel_job job_result release_job discover_service discover_operations discover_operation discover_errors discover_manual discover_contract_reference
""".split())
METHODS = frozenset({"get", "post", "put", "patch", "delete", "head", "options"})


def _get_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


@contextmanager
def live_server(mode=None):
    port = _get_port()
    endpoint = f"http://127.0.0.1:{port}"
    env = os.environ.copy()
    env.pop(MODE_ENV, None)
    if mode is not None:
        env[MODE_ENV] = mode
    # Own candidate process and port; never attach to an existing service.
    process = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "studio.app:app", "--host", "127.0.0.1", "--port", str(port)],
        cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    opener = build_opener(ProxyHandler({}))

    def call(method, route, body=None, *, receipt=None, raw=None, with_headers=False):
        assert body is None or raw is None
        data = json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode() if body is not None else raw
        headers = {"Content-Type": "application/json"} if data is not None else {}
        if receipt is not None:
            headers[HEADER] = receipt
        req = Request(endpoint + route, method=method, data=data, headers=headers)
        try:
            with opener.open(req, timeout=60) as response:
                content, status, content_type = response.read(), response.status, response.headers.get("content-type", "")
                response_headers = {k.lower(): v for k, v in response.headers.items()}
        except HTTPError as error:
            content, status, content_type = error.read(), error.code, error.headers.get("content-type", "")
            response_headers = {k.lower(): v for k, v in error.headers.items()}
        result = json.loads(content) if content_type.startswith("application/json") else content
        return (status, result, response_headers) if with_headers else (status, result)

    try:
        for _ in range(200):
            if process.poll() is not None:
                raise AssertionError(f"Candidate server exited before ready: {process.returncode}")
            try:
                status, _ = call("GET", BOOT)
                if status == 200:
                    break
            except URLError:
                sleep(0.1)
        else:
            raise AssertionError("Candidate server did not become ready")
        yield call
    finally:
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=10)


@pytest.fixture(scope="module")
def http():
    with live_server() as call:
        yield call


def ok(reply):
    status, body = reply
    assert status == 200, (status, body)
    return body


def reject(reply, code, status):
    actual, body = reply
    assert actual == status, (code, actual, body)
    assert body["detail"]["code"] == code, body
    return body["detail"]


def manifest_digest(manifest):
    canonical = json.dumps(manifest, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return sha256(canonical).hexdigest()


def bootstrap(call):
    offered = ok(call("GET", CONTRACT))
    assert isinstance(offered["manifest"], dict) and offered["manifest"]
    assert offered["contract_digest"] == manifest_digest(offered["manifest"])
    assert isinstance(offered["challenge"], str) and len(offered["challenge"]) >= 22
    confirmed = ok(call("POST", ACK, {"challenge": offered["challenge"], "contract_digest": offered["contract_digest"]}))
    assert confirmed["contract_digest"] == offered["contract_digest"]
    assert isinstance(confirmed["receipt"], str) and len(confirmed["receipt"]) >= 22
    assert confirmed["receipt"] != offered["challenge"]
    assert 0 < confirmed["expires_in_seconds"] <= 1800
    return offered, confirmed["receipt"]


def test_contract_digest_challenge_uniqueness_ack_replay_and_unknown(http):
    first = ok(http("GET", CONTRACT))
    second = ok(http("GET", CONTRACT))
    assert first["manifest"]["mode"] == "required"
    assert first["manifest"] == second["manifest"]
    manifest = first["manifest"]
    assert re.fullmatch(r"[0-9a-f]{64}", manifest["engine_revision"])
    assert manifest["receipt_header"] == HEADER
    assert manifest["receipt_ttl_seconds"] == 1800 and manifest["challenge_ttl_seconds"] == 120
    assert manifest["openapi_sha256"] == manifest_digest(ok(http("GET", "/openapi.json")))
    assert manifest["manual_sha256"] == sha256(ok(http("GET", BOOT+"/manual"))).hexdigest()
    assert len(manifest["guide"]) > 100
    assert manifest["links"]["ack"] == ACK
    assert first["contract_digest"] == second["contract_digest"] == manifest_digest(first["manifest"])
    assert first["challenge"] != second["challenge"]
    old = "0" * 64 if first["contract_digest"] != "0" * 64 else "1" * 64
    reject(http("POST", ACK, {"challenge": first["challenge"], "contract_digest": old}), "CONTRACT_STALE", 409)
    challenge = second["challenge"]
    body = {"challenge": challenge, "contract_digest": second["contract_digest"]}
    accepted = ok(http("POST", ACK, body))
    assert accepted["contract_digest"] == second["contract_digest"]
    assert accepted["receipt"] != challenge
    reject(http("POST", ACK, body), "CONTRACT_CHALLENGE_INVALID", 409)
    unknown = "u" * 43
    error = reject(http("POST", ACK, {"challenge": unknown, "contract_digest": second["contract_digest"]}), "CONTRACT_CHALLENGE_INVALID", 409)
    assert unknown not in json.dumps(error)
    # Possessing a challenge or digest is not a receipt.
    for wrong in (challenge, second["contract_digest"], INVALID_RECEIPT):
        detail = reject(http("POST", PREFIX+"/sessions", receipt=wrong), "CONTRACT_INVALID", 409)
        assert wrong not in json.dumps(detail)


def test_route_policy_is_exhaustive_and_guard_precedes_body_validation(http):
    spec = ok(http("GET", "/openapi.json"))
    registered = {}
    for template, operations in spec["paths"].items():
        if not template.startswith(PREFIX + "/"):
            continue
        for method, operation in operations.items():
            if method not in METHODS:
                continue
            name = operation["operationId"].split("_api_headless_", 1)[0]
            # The two new handshake routes are public, with semantic names
            # not assumed by this baseline operation classification.
            if template in (CONTRACT, ACK):
                continue
            assert name not in registered, name
            registered[name] = (method.upper(), template, operation)
    offered = ok(http("GET", CONTRACT))
    policy = offered["manifest"]["operations"]
    assert {name: policy[name] for name in registered} == {
        **{name: "required" for name in PROTECTED}, **{name: "public" for name in PUBLIC},
    }
    assert policy["discover_contract"] == policy["acknowledge_contract"] == "public"
    assert set(policy) == set(registered) | {"discover_contract", "acknowledge_contract"}
    assert not PROTECTED & PUBLIC
    assert set(registered) == PROTECTED | PUBLIC, {
        "unclassified": sorted(set(registered) - PROTECTED - PUBLIC),
        "missing": sorted((PROTECTED | PUBLIC) - set(registered)),
    }
    for name in sorted(PROTECTED):
        method, template, operation = registered[name]
        assert {"409", "428"} <= set(operation["responses"]), (name, operation["responses"])
        output_headers = {k.lower(): v for k, v in operation["responses"]["200"].get("headers", {}).items()}
        assert {DIGEST_HEADER, MODE_HEADER} <= set(output_headers), (name, output_headers)
        assert HEADER.lower() not in output_headers, (name, output_headers)
        header = [p for p in operation.get("parameters", []) if p.get("name", "").lower() == HEADER.lower()]
        assert len(header) == 1 and header[0]["in"] == "header" and header[0]["required"] is True, (name, header)
        # Omitted required bodies prove the gate is earlier than body validation.
        # A separate actual malformed-body probe and instrumented route test
        # exercise early rejection without flooding Windows loopback sockets.
        target = re.sub(r"\{([^}]+)\}", lambda m: "0" if m.group(1) == "index" else "unknown-id", template)
        raw = None
        status, body, response_headers = http(method, target, raw=raw, with_headers=True)
        assert status == 428, (name, status, body)
        reject((status, body), "CONTRACT_REQUIRED", 428)
        assert DIGEST_HEADER not in response_headers and MODE_HEADER not in response_headers, (name, response_headers)
        status, body, response_headers = http(method, target, raw=raw, receipt=INVALID_RECEIPT, with_headers=True)
        assert status == 409, (name, status, body)
        reject((status, body), "CONTRACT_INVALID", 409)
        assert DIGEST_HEADER not in response_headers and MODE_HEADER not in response_headers, (name, response_headers)
        sleep(0.02)
    # Read-only and release routes must not require a receipt, even if a
    # nonexistent session, missing path parameter, or malformed body fails later.
    for name in sorted(PUBLIC):
        method, template, operation = registered[name]
        assert not any(p.get("name", "").lower() == HEADER.lower() and p.get("required") for p in operation.get("parameters", [])), name
        target = re.sub(r"\{([^}]+)\}", lambda m: "0" if m.group(1) == "index" else "unknown-id", template)
        raw = None
        status, body = http(method, target, raw=raw)
        assert status not in (428,), (name, status, body)
        if isinstance(body, dict) and isinstance(body.get("detail"), dict):
            code = body["detail"].get("code", "")
            if name == "discover_contract_reference":
                assert status == 404 and code == "CONTRACT_REFERENCE_UNAVAILABLE", (name, body)
            else:
                assert not str(code).startswith("CONTRACT_"), (name, body)
        assert status < 500, (name, status, body)
        sleep(0.02)


def test_valid_receipt_reusable_guarded_replacement_leaves_identity_unchanged(http):
    # No resources may exist before the contract barrier is satisfied.
    reject(http("POST", PREFIX+"/sessions"), "CONTRACT_REQUIRED", 428)
    reject(http("POST", PREFIX+"/scenes/render", raw=b"{"), "CONTRACT_REQUIRED", 428)
    reject(http("POST", PREFIX+"/scenes/render", raw=b"{", receipt=INVALID_RECEIPT), "CONTRACT_INVALID", 409)
    offered, receipt = bootstrap(http)
    status, session, response_headers = http("POST", PREFIX+"/sessions", receipt=receipt, with_headers=True)
    assert status == 200 and response_headers[DIGEST_HEADER] == offered["contract_digest"]
    assert response_headers[MODE_HEADER] == "required" and HEADER.lower() not in response_headers
    assert receipt not in json.dumps([session, response_headers])
    path = PREFIX+"/sessions/"+session["session_id"]
    try:
        for supplied in (None, receipt):
            status, state, response_headers = http("GET", path+"/state", receipt=supplied, with_headers=True)
            assert status == 200 and state["availability"] == "empty"
            assert DIGEST_HEADER not in response_headers and MODE_HEADER not in response_headers
        reject(http("POST", path+"/projects/create-blank", {"width": 64, "height": 64}), "CONTRACT_REQUIRED", 428)
        assert ok(http("GET", path+"/state"))["availability"] == "empty"
        ready = ok(http("POST", path+"/projects/create-blank", {"width": 64, "height": 64}, receipt=receipt))
        identity = {key: ready["document"][key] for key in ("document_id", "revision", "fingerprint")}
        # Attempt a different valid replacement without acknowledgement.
        for bad, code, status in ((None, "CONTRACT_REQUIRED", 428), (INVALID_RECEIPT, "CONTRACT_INVALID", 409)):
            reject(http("POST", path+"/projects/create-blank", {"width": 96, "height": 96}, receipt=bad), code, status)
            observed = ok(http("GET", path+"/state"))["document"]
            assert {key: observed[key] for key in identity} == identity
        reject(http("GET", path+"/project"), "CONTRACT_REQUIRED", 428)
        status, exported, response_headers = http("GET", path+"/project", receipt=receipt, with_headers=True)
        assert status == 200 and response_headers[DIGEST_HEADER] == offered["contract_digest"]
        assert response_headers[MODE_HEADER] == "required" and HEADER.lower() not in response_headers
        assert receipt not in json.dumps([exported, response_headers])
        assert {key: exported["identity"][key] for key in identity} == identity
        # A valid acknowledgement must not bypass normal input validation.
        status, _, response_headers = http("POST", path+"/projects/create-blank", raw=b"{", receipt=receipt, with_headers=True)
        assert status == 422 and DIGEST_HEADER not in response_headers and MODE_HEADER not in response_headers
        assert ok(http("GET", path+"/state"))["document"]["fingerprint"] == identity["fingerprint"]
    finally:
        assert http("DELETE", path)[0] == 200  # cleanup without acknowledgement


def test_receipt_is_not_valid_in_a_fresh_service_process():
    with live_server() as first:
        offered, receipt = bootstrap(first)
    with live_server() as second:
        current = ok(second("GET", CONTRACT))
        # A restart is not a contract revision, but receipts are process-local.
        assert current["contract_digest"] == offered["contract_digest"]
        reject(second("POST", PREFIX+"/scenes/create", receipt=receipt, body={"width": 64, "height": 64}), "CONTRACT_INVALID", 409)
        _, renewed = bootstrap(second)
        ok(second("POST", PREFIX+"/scenes/create", receipt=renewed, body={"width": 64, "height": 64}))


def test_legacy_override_is_explicit_and_does_not_require_receipt():
    with live_server("legacy") as legacy:
        offered = ok(legacy("GET", CONTRACT))
        assert offered["manifest"]["mode"] == "legacy"
        assert offered["contract_digest"] == manifest_digest(offered["manifest"])
        # Same productive route that is denied in strict default mode.
        status, session, response_headers = legacy("POST", PREFIX+"/sessions", with_headers=True)
        assert status == 200 and response_headers[MODE_HEADER] == "legacy"
        assert DIGEST_HEADER not in response_headers and HEADER.lower() not in response_headers
        path = PREFIX+"/sessions/"+session["session_id"]
        assert ok(legacy("GET", path+"/state"))["availability"] == "empty"
        assert legacy("DELETE", path)[0] == 200


def test_exact_expiry_single_use_and_stale_digest_without_sleep(monkeypatch):
    """Use a controlled clock, not a 30-minute sleep or production TTL change."""
    from concurrent.futures import ThreadPoolExecutor
    from types import SimpleNamespace
    from fastapi import HTTPException
    from studio.headless import contract_gate as gate

    tick = [1_000.0]
    monkeypatch.setattr(gate, "monotonic", lambda: tick[0])
    monkeypatch.delenv(MODE_ENV, raising=False)
    manifest = {"test": "deterministic isolated clock"}
    digest = manifest_digest(manifest)
    app = SimpleNamespace(state=SimpleNamespace(headless_contract_manifest=(manifest, digest)))

    def exception(action, code, status):
        with pytest.raises(HTTPException) as raised:
            action()
        assert raised.value.status_code == status
        assert raised.value.detail["code"] == code

    expired = gate.issue_challenge(app)
    tick[0] += gate.CHALLENGE_TTL
    exception(lambda: gate.acknowledge(app, expired["challenge"], digest), "CONTRACT_CHALLENGE_INVALID", 409)
    challenge = gate.issue_challenge(app)
    tick[0] += gate.CHALLENGE_TTL - 1

    def redeem():
        try:
            return gate.acknowledge(app, challenge["challenge"], digest)
        except HTTPException as error:
            assert error.status_code == 409 and error.detail["code"] == "CONTRACT_CHALLENGE_INVALID"
            return None

    with ThreadPoolExecutor(max_workers=8) as pool:
        redeemed = list(pool.map(lambda _: redeem(), range(8)))
    valid = [item for item in redeemed if item is not None]
    assert len(valid) == 1, redeemed
    receipt = valid[0]["receipt"]
    request = SimpleNamespace(app=app, headers={HEADER: receipt})
    gate.require_contract(request, "create_session")
    tick[0] += gate.RECEIPT_TTL - 1
    gate.require_contract(request, "create_session")
    gate.require_contract(request, "scene_render")  # acknowledgement is reusable
    tick[0] += 1
    exception(lambda: gate.require_contract(request, "scene_render"), "CONTRACT_EXPIRED", 409)
    gate.require_contract(request, "close_session")  # expiry cannot block cleanup
    fresh = gate.issue_challenge(app)
    receipt2 = gate.acknowledge(app, fresh["challenge"], digest)["receipt"]
    new_manifest = {"test": "updated installed contract"}
    app.state.headless_contract_manifest = (new_manifest, manifest_digest(new_manifest))
    exception(lambda: gate.require_contract(SimpleNamespace(app=app, headers={HEADER: receipt2}), "create_session"), "CONTRACT_STALE", 409)
    assert gate.access("new_unclassified_operation") == "required"
    monkeypatch.setenv(MODE_ENV, "invalid-mode")
    with pytest.raises(RuntimeError):
        gate.mode()


def test_guard_does_not_read_body_allocate_session_or_enter_engine(monkeypatch):
    """Instrument real registered route handlers before body reading/allocation.

    This complements HTTP status checks with direct side-effect assertions. No
    engine or worker is mocked for the successful black-box workflow above.
    """
    import asyncio
    from unittest.mock import AsyncMock
    from fastapi import HTTPException, Request
    from studio.app import app
    from studio.headless import api, scene_api

    monkeypatch.delenv(MODE_ENV, raising=False)
    session_engine = AsyncMock(side_effect=AssertionError("denied call reached session engine"))
    scene_engine = AsyncMock(side_effect=AssertionError("denied call reached scene engine"))
    monkeypatch.setattr(api, "_run", session_engine)
    monkeypatch.setattr(scene_api, "_run", scene_engine)
    before = dict(api._sessions)

    async def forbidden_receive():
        raise AssertionError("a denied call attempted to read its request body")

    for name, path, params in (
        ("create_session", PREFIX+"/sessions", {}),
        ("create_blank_project", PREFIX+"/sessions/unknown/projects/create-blank", {"session_id": "unknown"}),
        ("scene_render", PREFIX+"/scenes/render", {}),
        ("scene_timeline_video", PREFIX+"/scenes/timeline/video", {}),
    ):
        routes = [*api.router.routes, *scene_api.router.routes]
        route = next(route for route in routes if getattr(route, "name", None) == name)
        request = Request({"type": "http", "app": app, "method": "POST", "path": path,
                           "root_path": "", "path_params": params, "query_string": b"", "scheme": "http",
                           "headers": [(b"content-type", b"application/json"), (b"content-length", b"12345")]},
                          receive=forbidden_receive)
        with pytest.raises(HTTPException) as raised:
            asyncio.run(route.get_route_handler()(request))
        assert raised.value.status_code == 428, (name, raised.value.detail)
        assert raised.value.detail["code"] == "CONTRACT_REQUIRED"
    assert api._sessions == before
    session_engine.assert_not_awaited()
    scene_engine.assert_not_awaited()


def test_exact_installed_reference_versions_hashes_fixed_links_and_no_cache(http):
    """The guide exposes the installed allowlist, not a generic or arbitrary filesystem."""
    status, offered, headers = http("GET", CONTRACT, with_headers=True)
    assert status == 200 and headers["cache-control"] == "no-store"
    manifest = offered["manifest"]
    assert offered["contract_digest"] == manifest_digest(manifest)
    status, ack, headers = http("POST", ACK, {"challenge": offered["challenge"], "contract_digest": offered["contract_digest"]}, with_headers=True)
    assert status == 200 and headers["cache-control"] == "no-store"
    assert ack["contract_digest"] == offered["contract_digest"]
    skills = {
        "formatos-boceto", "estilos-ilustracion", "estilos-coloreado", "composicion-prompt-imagen",
        "validacion-boceto", "calibracion-mascaras", "inspeccion-trazos", "organizador-estudio",
        "optimizacion-geometrica", "validacion-secuencia",
        "produccion-audiovisual", "validacion-entregables",
    }
    expected_paths = {name: f".agents/skills/{name}/SKILL.md" for name in skills}
    expected_paths.update({"production-procedure": "docs/produccion-autonoma.md", "acceptance": "docs/aceptacion-producciones.md",
                           "ink-policy": "docs/politica-modalidades-tinta.md", "multimodal-operation": "docs/operacion-multimodal.md"})
    entries = manifest["references"]
    assert len(entries) == len(expected_paths)
    references = {entry["id"]: entry for entry in entries}
    assert set(references) == set(expected_paths)
    for key, path in expected_paths.items():
        entry = references[key]
        assert entry["repository_path"] == path
        assert entry["kind"] == ("skill" if key in skills else "procedure")
        target = ROOT / path
        if not target.is_file():
            assert entry["availability"] == "not_installed" and entry["sha256"] is None and entry["link"] is None
            continue
        text = target.read_text(encoding="utf-8")
        assert entry["availability"] == "installed"
        assert entry["link"] == CONTRACT + "/references/" + key
        status, content, headers = http("GET", entry["link"], with_headers=True)
        assert status == 200 and headers["cache-control"] == "no-store"
        assert content == text.encode("utf-8")
        assert sha256(content).hexdigest() == entry["sha256"]
        if key in skills:
            # Version is derived from the exact installed front matter, not a remote name.
            frontmatter = text.split("---", 2)[1]
            match = re.search(r"^\s*version:\s*[\"']?([^\"'\s]+)", frontmatter, flags=re.MULTILINE)
            assert entry["version"] == (match.group(1) if match else None)
        else:
            assert entry["version"] is None
    assert references["optimizacion-geometrica"]["version"] == "0.2.1"
    assert references["organizador-estudio"]["version"] == "2.1.0"
    assert references["produccion-audiovisual"]["version"] == "0.1.0"
    assert references["validacion-entregables"]["version"] == "0.1.0"
    unknown = CONTRACT + "/references/README.md"
    reject(http("GET", unknown), "CONTRACT_REFERENCE_UNAVAILABLE", 404)
    for attempt in ("..%2FREADME.md", "%2e%2e%5cREADME.md", "%2Fetc%2Fpasswd", "C%3A%5CWindows%5Cwin.ini", "unknown-id"):
        status, body = http("GET", CONTRACT + "/references/" + attempt)
        assert status == 404, (attempt, status, body)
        assert b"[fonts]" not in (body if isinstance(body, bytes) else json.dumps(body).encode())
