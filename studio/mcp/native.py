from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import ExitStack
from pathlib import Path

from workspace import BridgeError, fail, json_bytes, parse_json, sha, check_ancestors, check_node, validate_local_volume, locked_ancestors, locked_input

PREFIX = "/api/headless"
DISCOVERY = PREFIX + "/discovery"
ROUTES = json.loads(Path(__file__).with_name("routes.json").read_text(encoding="utf-8"))
PINNED_COMPONENTS = {
    'secure_launcher.py': 'd03f6c39d5f468b66bf86912e8e3a289504c76c7a0c4d19fff4441af72ac6d48',
    'managed_server.py': 'cdabb448d6b870fc54f4bc37601fb77379d951d46cc36ab790b8e4cea5ec0db0',
    'local_boundary.py': 'd801b104c6df3dc8fe139bd4175003301e8c4f2a971d25fa7b010ae579437cdd',
    'payload/runtime/python/python.exe': 'fc50e7da042c5afdf66de615ddeb8aeea12bbfe098edd81b82340dbd9d8d0da6',
}
MEDIA = {
    "TRAZO_FFMPEG": ("ffmpeg.exe", "ed8f66cb877087a96f5bbb40a2944f0e764f2ad8870d5cb647360d912e62bc07"),
    "TRAZO_FFPROBE": ("ffprobe.exe", "df0199f606faa88e9ad192732a7c3987acfb647663534c297772e17730611a08"),
}
MAX_REQUEST = 96 * 1024 * 1024
MAX_REPLY = 128 * 1024 * 1024
TIMEOUT = 180
# Native Story deadline is 1800 s, including preflight and encoder checks.
# Add only bounded slack for final worker/release and local response transfer.
# Scene native 600 s frame loop excludes preflight, encoder finish/probe,
# audio mux and decoded verification (each has its own bounds).
VIDEO_TIMEOUTS = {"/api/headless/stories/timeline/video": 1980,
                  "/api/headless/scenes/timeline/video": 1500}
HOST_TOOL_TIMEOUT = 2100

def request_timeout(method, path):
    return VIDEO_TIMEOUTS.get(path, TIMEOUT) if method == "POST" else TIMEOUT
HEX = re.compile(r"^[0-9a-f]{64}$")
ID = re.compile(r"^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,159}$")


def canonical(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


# Only schema-defined field names and fixed validation types are eligible for
# reporting. Native Pydantic locations can contain arbitrary submitted keys.
VALIDATION_TYPES = frozenset({
    "missing","extra_forbidden","string_type","string_too_short","string_too_long",
    "string_pattern_mismatch","int_type","int_parsing","int_from_float","float_type",
    "float_parsing","bool_type","bool_parsing","list_type","dict_type","model_type",
    "model_attributes_type","literal_error","enum","greater_than","greater_than_equal",
    "less_than","less_than_equal","multiple_of","too_short","too_long","value_error",
    "json_invalid","json_type","union_tag_invalid","union_tag_not_found","finite_number",
    "none_required","is_instance_of","decimal_parsing","decimal_type","assertion_error",
})
def schema_location_names(api):
    names = {"body", "query", "path", "header", "cookie"}
    def visit(value):
        if isinstance(value, dict):
            for key, child in value.items():
                if key == "properties" and isinstance(child, dict):
                    names.update(child)
                if key == "parameters" and isinstance(child, list):
                    names.update(x["name"] for x in child if isinstance(x,dict)
                                 and isinstance(x.get("name"),str))
                visit(child)
        elif isinstance(value,list):
            for item in value: visit(item)
    visit(api)
    return frozenset(names)

def safe_validation_issues(detail, allowed):
    if not isinstance(detail,dict) or not isinstance(detail.get("issues"),list): return []
    issues = []
    for item in detail["issues"][:32]:
        if not isinstance(item,dict) or not isinstance(item.get("location"),list): continue
        kind = item.get("type")
        kind = kind if isinstance(kind,str) and kind in VALIDATION_TYPES else "validation_error"
        location = []
        for segment in item["location"][:16]:
            if isinstance(segment,str) and segment in allowed:
                location.append(segment)
            elif type(segment) is int and 0 <= segment <= 10000000:
                location.append(segment)
            else:
                location.append("<unrecognized>")
        issues.append({"location":location,"type":kind})
    return issues

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        fail("NATIVE_REDIRECT", "Native service returned an unexpected redirect; refused.")


class Package:
    """Trusted local RC13 package chosen by the user; no executable path from tools."""
    def __init__(self, path, *, media=True):
        self.root = Path(path)
        if not self.root.is_absolute() or str(self.root).startswith(("\\\\", "//")):
            fail("INVALID_INSTALLATION", "Choose the existing local RC13 candidate folder.")
        validate_local_volume(self.root)
        check_ancestors(self.root)
        self.root = self.root.resolve(strict=True)
        validate_local_volume(self.root)
        self.root_identity = self.root.stat()
        for rel, expected in PINNED_COMPONENTS.items():
            file = self.root / rel
            check_ancestors(file.parent)
            check_node(file, single_link=True)
            with locked_ancestors(file.parent), locked_input(file) as binary:
                if hashlib.file_digest(binary, 'sha256').hexdigest() != expected:
                    fail('PACKAGE_INTEGRITY', 'RC13 launcher/runtime component does not match the reviewed candidate.')
        self.media_requested = media
        self.media_state = "not_requested"
        self.supervisor = None
        self.lease = None
        self.module = None
        self.resources = None

    def start(self):
        # RC13's trusted supervisor holds credentials in memory, passes stdin config
        # through a private pipe, and contains its own process tree in a Windows Job.
        if os.name != "nt":
            fail("PLATFORM", "This first bridge candidate requires the Windows RC13 package.")
        # Keep reviewed executable/script identities locked until the native Job
        # stops; prevents replacing pinned components after hash validation.
        self.resources = ExitStack()
        try:
            self.resources.enter_context(locked_ancestors(self.root))
            if not os.path.samestat(self.root.stat(), self.root_identity):
                fail('PACKAGE_INTEGRITY','The selected RC13 package was replaced. Reconfigure it before connecting.')
            for rel, expected in PINNED_COMPONENTS.items():
                file = self.root / rel
                parent = self.resources.enter_context(locked_ancestors(file.parent))
                binary = self.resources.enter_context(locked_input(file, parent))
                if os.fstat(binary.fileno()).st_nlink != 1 or hashlib.file_digest(binary,'sha256').hexdigest() != expected:
                    fail('PACKAGE_INTEGRITY','The selected RC13 component changed before startup.')
        except BaseException:
            self.resources.close(); self.resources = None
            raise
        media_paths = {}
        self.media_state = 'disabled' if not self.media_requested else 'missing_or_unverified'
        if self.media_requested:
            try:
                with ExitStack() as media_locks:
                    for key, (name, expected) in MEDIA.items():
                        p = self.root / 'MediaTools' / 'bin' / name
                        parent = media_locks.enter_context(locked_ancestors(p.parent))
                        f = media_locks.enter_context(locked_input(p, parent))
                        if os.fstat(f.fileno()).st_nlink != 1 or hashlib.file_digest(f,'sha256').hexdigest() != expected:
                            fail('ENCODER_HASH','Bundled Media Tools hash differs from the pinned pair.')
                        media_paths[key] = str(p)
                    self.resources.enter_context(media_locks.pop_all())
                self.media_state = 'verified_rc13_pair'
            except (OSError, BridgeError):
                media_paths = {}
        # Remove inherited overrides; the packaged supervisor itself also removes
        # TRAZO_ / Python and Node injection variables before launching the child.
        for key in list(os.environ):
            if key.upper().startswith("TRAZO_"):
                os.environ.pop(key, None)
        os.environ.update(media_paths)
        try:
            spec = importlib.util.spec_from_file_location("trazo_rc13_secure_launcher", self.root / "secure_launcher.py")
            self.module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.module)
            self.lease = self.module.installed_session_lease()
            self.supervisor = self.module.Managed(port=0, headless=True, test=False)
            # Discard future stdout-derived readiness queue messages and bound retained
            # diagnostic logs. The launcher owns the native process and no logs leak.
            from collections import deque
            class Sink:
                def put(self, _): pass
            self.supervisor.logs = deque(self.supervisor.logs, maxlen=32)
            self.supervisor.queue = Sink()
            if not re.fullmatch(r"http://127\.0\.0\.1:[1-9][0-9]{0,4}", self.supervisor.origin):
                fail("NATIVE_ORIGIN", "Expected a dedicated numeric loopback origin.")
        except BridgeError:
            self.stop()
            raise
        except Exception:
            self.stop()
            fail("NATIVE_START", "Could not safely start RC13. Check the package, local permissions and installation maintenance.")
        finally:
            for key in media_paths:
                os.environ.pop(key, None)

    def stop(self):
        try:
            if self.supervisor:
                self.supervisor.stop()
        finally:
            self.supervisor = None
            if self.lease and self.module:
                self.module.K.CloseHandle(self.lease)
            self.lease = None
            if self.resources:
                self.resources.close()
                self.resources = None


class Native:
    def __init__(self, package):
        self.package = package
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
        self.context = None
        self.manifest = None
        self.digest = None
        self.receipt = None
        self.expires = 0
        self.references_read = set()
        self.reference_cache = {}
        self.profile = 'full'
        self.essential_digest = None
        self.descriptors = {}
        self.validation_names = frozenset({"body","query","path"})
        self.sessions = set()
        self.cancelled = threading.Event()
        self.lock = threading.RLock()

    def cancel(self):
        # Any synchronous native mutation might already have run. Never replay it.
        self.cancelled.set()
        if self.package.supervisor:
            try:
                self.package.supervisor.job.kill()
            except Exception:
                pass

    def _ensure(self):
        if self.cancelled.is_set():
            fail("CONNECTION_CLOSED", "The connection was cancelled. Restart the MCP server to work again.")
        if self.package.supervisor is None:
            self.package.start()
        if self.cancelled.is_set():
            self.package.stop()
            fail('CONNECTION_CLOSED', 'The connection was cancelled during startup. Restart the MCP server.')

    def request(self, method, path, body=None, *, required=False, audio=None):
        self._ensure()
        if not (path.startswith(PREFIX + "/") or path in ("/openapi.json", "/api/product")):
            fail("NATIVE_ROUTE", "Request is outside the bridge's internal native scope.")
        headers = {"Authorization": "Bearer " + self.package.supervisor.config["headless"], "Accept": "*/*"}
        if required:
            if not self.receipt or time.monotonic() >= self.expires:
                fail("CONTRACT_ACK_REQUIRED", "Read the current contract and explicitly acknowledge it before this operation.")
            headers["X-Trazo-Contract"] = self.receipt
        data = None
        if audio is not None:
            if path.partition('?')[0] != PREFIX + '/scenes/audio/import' or method != 'POST' or body is not None:
                fail('INVALID_BODY', 'Binary source is only permitted for native Scene audio import.')
            data, name = audio
            if not isinstance(data, bytes) or len(data) > 32*1024*1024:
                fail('INPUT_LIMIT', 'Native audio source must be bounded binary, at most 32 MiB.')
            headers['Content-Type'] = 'application/octet-stream'
            headers['X-Audio-Name'] = urllib.parse.quote(name, safe='')
        elif body is not None:
            data = json_bytes(body)
            if len(data) > MAX_REQUEST:
                fail("INPUT_LIMIT", "Expanded native input exceeds the bridge's request limit.")
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(self.package.supervisor.origin + path, data=data, headers=headers, method=method)
        timeout = request_timeout(method, path)
        deadline = time.monotonic() + timeout
        # A socket timeout alone is per blocking I/O, not an absolute deadline.
        # The watchdog stops only our dedicated engine Job, including blocked
        # header reads/transfer; no native retry and no uncertain artifact saved.
        expired = threading.Event()
        guard = threading.Lock()
        finished = False
        def expire():
            with guard:
                if finished:
                    return
                expired.set()
            self.cancel()
        def timeout_error():
            self.cancel()
            fail('NATIVE_TIMEOUT', f'The native request exceeded its bounded {timeout:g}s wait. Owned engine stopped; reconnect and reconcile saved state. No automatic retry.')
        watchdog = threading.Timer(timeout, expire)
        watchdog.daemon = True
        watchdog.start()
        try:
            with self.opener.open(request, timeout=timeout) as response:
                h = {k.lower(): v for k, v in response.headers.items()}
                if required and (h.get("x-trazo-contract-mode") != "required" or h.get("x-trazo-contract-digest") != self.digest):
                    self.receipt = None
                    fail("CONTRACT_MISMATCH", "Native protected response was not bound to the acknowledged contract.")
                limit = h.get("content-length")
                if limit and (not limit.isdecimal() or int(limit) > MAX_REPLY):
                    fail("OUTPUT_LIMIT", "Native response exceeds the bridge reply limit.")
                chunks = []
                size = 0
                while True:
                    if expired.is_set() or time.monotonic() >= deadline:
                        timeout_error()
                    if self.cancelled.is_set():
                        fail('NATIVE_CANCELLED', 'Operation cancelled; owned engine stopped. Reconnect and reconcile saved state before repeating.')
                    block = response.read(1024 * 1024)
                    if not block:
                        break
                    size += len(block)
                    if size > MAX_REPLY:
                        fail("OUTPUT_LIMIT", "Native response exceeded the bridge reply limit.")
                    chunks.append(block)
                raw = b''.join(chunks)
                # Bootstrap/ack intentionally contain secrets and are only consumed
                # internally; all other responses must never echo credentials.
                if path not in (DISCOVERY + '/contract', DISCOVERY + '/contract/ack'):
                    private = [self.package.supervisor.config.get(k) for k in ('pair', 'browser', 'headless')]
                    private.append(self.receipt)
                    if any(x and x.encode('utf-8') in raw for x in private):
                        fail('NATIVE_SECRET_ECHO', 'The native response unexpectedly included internal credentials; response withheld.')
                with guard:
                    completed_in_time = not expired.is_set() and time.monotonic() < deadline
                    finished = True
                if not completed_in_time: timeout_error()
                if self.cancelled.is_set():
                    fail('NATIVE_CANCELLED', 'Operation cancelled; response withheld. Reconnect and reconcile saved state.')
                return raw, h
        except urllib.error.HTTPError as error:
            code = "NATIVE_HTTP_" + str(error.code)
            issues = []
            try:
                parsed = parse_json(error.read(65536))
                detail = parsed.get("detail", {}) if isinstance(parsed, dict) else {}
                native_code = detail.get("code", "") if isinstance(detail, dict) else ""
                if isinstance(native_code, str) and re.fullmatch(r"[A-Z0-9_]{2,80}", native_code):
                    code = native_code
                if code == "INVALID_REQUEST" and error.code == 422:
                    issues = safe_validation_issues(detail, self.validation_names)
            except Exception:
                pass
            finally:
                error.close()
            if expired.is_set() or time.monotonic() >= deadline: timeout_error()
            if code.startswith("CONTRACT_"):
                self.receipt = None
            if code == "INVALID_REQUEST":
                fail(code, "Native request validation failed. Correct the listed fields using the live operation schema; missing means required, extra_forbidden means remove the field. Read current identity for expected fields; do not retry an identical body.", issues=issues)
            fail(code, "Native request rejected. Consult operation metadata and current document identity before retrying.")
        except (OSError, urllib.error.URLError, TimeoutError) as error:
            if expired.is_set() or time.monotonic() >= deadline or isinstance(error, TimeoutError) or isinstance(getattr(error, 'reason', None), TimeoutError):
                timeout_error()
            if self.cancelled.is_set():
                fail('NATIVE_CANCELLED', 'Operation cancelled; owned engine stopped. Reconnect and reconcile saved state before repeating.')
            self.cancel()
            fail('NATIVE_UNCERTAIN', 'Connection failure. The owned engine was stopped to avoid abandoned work. Reconnect and reconcile saved state before retrying.')
        finally:
            with guard:
                finished = True
            watchdog.cancel()
            watchdog.join()

    def get_json(self, path):
        return parse_json(self.request("GET", path)[0])

    def status(self):
        info = self.get_json(DISCOVERY)
        if info.get("contract_mode") != "required":
            fail("CONTRACT_MODE", "Native service did not start in required contract mode.")
        exports = self.get_json(PREFIX + "/exports/options")
        formats = exports.get("formats", {})
        # No diagnostic path strings: only format availability/reason-free capability.
        mp4 = formats.get("mp4", {})
        return {"connected": True, "scope": "Dedicated local engine, no public listener",
                "product_version": info.get("product_version"), "api_version": info.get("api_version"),
                "contract_mode": info.get("contract_mode"), "media_tools": self.package.media_state,
                "mp4_capabilities": {**{k: v for k, v in mp4.items() if isinstance(v, (bool, int, float))},
                    'available': bool(self.package.media_state == 'verified_rc13_pair' and mp4.get('available'))},
                "bridge_wait_limits_seconds": {"ordinary":TIMEOUT,"scene_timeline_video":VIDEO_TIMEOUTS[PREFIX+"/scenes/timeline/video"],"story_timeline_video":VIDEO_TIMEOUTS[PREFIX+"/stories/timeline/video"],"recommended_host_tool_timeout":HOST_TOOL_TIMEOUT},
                "mp4_capabilities_scope": "Illustration export options only; Scene and Story have independent full-video limits (even dimensions, at most 1920 long edge and Full HD pixel count). Consult each timeline's native preflight.",
                "formats": sorted(formats), "contract_acknowledged": bool(self.receipt and time.monotonic() < self.expires)}

    def begin(self, profile='full'):
        import secrets
        if profile not in ('essential', 'full'):
            fail('INVALID_PROFILE', 'Choose essential or full.')
        if self.sessions:
            fail('OPEN_SESSIONS', 'Close the previous context’s illustration sessions before beginning a new context, or disconnect.')
        bootstrap = self.get_json(DISCOVERY + "/contract")
        manifest = bootstrap.get("manifest")
        digest = bootstrap.get("contract_digest")
        if not isinstance(manifest, dict) or manifest.get("mode") != "required" or not isinstance(digest, str) or sha(canonical(manifest)) != digest:
            fail("CONTRACT_INTEGRITY", "Installed contract digest or required mode did not verify.")
        refs = manifest.get("references")
        if not isinstance(refs, list) or not refs:
            fail("CONTRACT_INTEGRITY", "Installed reference inventory is missing.")
        names = set()
        for ref in refs:
            name = ref.get("id")
            if not isinstance(name, str) or not ID.fullmatch(name) or name in names or ref.get("availability") != "installed" or not HEX.fullmatch(ref.get("sha256") or "") or ref.get("link") != DISCOVERY + "/contract/references/" + name:
                fail("CONTRACT_REFERENCE_UNAVAILABLE", "Installed reference inventory is incomplete or invalid; production is disabled.")
            names.add(name)
        api = self.get_json("/openapi.json")
        if sha(canonical(api)) != manifest.get("openapi_sha256"):
            fail("CONTRACT_INTEGRITY", "Live API schema does not match the installed contract.")
        for op, (method, route) in ROUTES.items():
            entry = api.get("paths", {}).get(route, {}).get(method.lower(), {})
            if entry.get("operationId", "").split("_api_headless_")[0] != op or manifest.get("operations", {}).get(op) not in ("required", "public"):
                fail("NATIVE_VERSION_MISMATCH", "An allowlisted operation changed. Use a matching bridge version.")
        # Native guide is included in the live canonical manifest digest. Compile no
        # detached summary: only the installed contract's explicit normative profile
        # is eligible. Verify all allowlisted texts before *essential* acknowledgement,
        # without marking them read by the agent.
        reference_cache = {}
        essential = None
        if profile == 'essential':
            guide = manifest.get('guide')
            marker = '## MCP Essential v1 (progressive operator profile)\n'
            end_marker = '\n## 1. Mandatory bootstrap'
            if not isinstance(guide, str) or guide.count(marker) != 1 or end_marker not in guide.split(marker,1)[1]:
                fail('CONTRACT_PROFILE_UNAVAILABLE', 'Installed native contract lacks MCP Essential v1; use explicit full profile.')
            essential = marker + guide.split(marker,1)[1].split(end_marker,1)[0].rstrip()
            if len(essential.encode('utf-8')) > 3800:
                fail('CONTRACT_PROFILE_SIZE', 'Installed essential guide exceeds its bounded transport budget.')
            for ref in refs:
                reference_cache[ref['id']] = self._fetch_reference_text(ref['link'], ref['sha256'])
            reference_cache['operator-manual'] = self._fetch_reference_text(DISCOVERY + '/manual', manifest.get('manual_sha256'))
        self.validation_names = schema_location_names(api)
        self.context = "ctx-" + secrets.token_hex(16)  # App-level context ID, NOT engine authorization.
        self.manifest, self.digest = manifest, digest
        self.receipt, self.expires = None, 0
        self.references_read.clear()
        self.reference_cache = reference_cache
        self.profile = profile
        self.essential_digest = sha(essential.encode('utf-8')) if essential is not None else None
        self.descriptors.clear()
        if profile == 'essential':
            return {'context':self.context, 'contract_digest':digest,
                    'profile':'essential-v1','essential_digest':self.essential_digest,
                    'essential_guide':essential,
                    'references_integrity_verified':len(reference_cache),
                    'reference_ids':[r['id'] for r in refs]+['operator-manual','engine-guide'],
                    'next':'Read essential_guide; call trazo_ack_contract with context, contract_digest and essential_digest. Consult exact reference or schema pages before specialized work; integrity verification is not a reading claim.'}
        return {"context": self.context, "contract_digest": digest, "manifest": manifest,
                "next": "Read the guide and every installed reference via trazo_read_reference (including operator-manual), then explicitly acknowledge the same digest. The context ID is a temporary workflow identifier, not a user credential."}

    def context_check(self, context, *, acknowledged=False):
        if not self.context or context != self.context:
            fail("CONTEXT_REQUIRED", "Begin the contract and use the exact returned context ID.")
        if acknowledged and (not self.receipt or time.monotonic() >= self.expires):
            fail("CONTRACT_ACK_REQUIRED", "Explicit contract acknowledgement required or expired.")

    def _fetch_reference_text(self, route, expected):
        if not isinstance(expected,str) or not HEX.fullmatch(expected):
            fail('CONTRACT_INTEGRITY', 'Reference lacks a valid SHA-256.')
        raw, _ = self.request("GET", route)
        if sha(raw) != expected or len(raw) > 65536:
            fail("CONTRACT_INTEGRITY", "Reference hash or size did not verify.")
        try:
            return raw.decode("utf-8")
        except UnicodeDecodeError:
            fail('CONTRACT_INTEGRITY', 'Reference text is not UTF-8.')

    def reference(self, context, name, *, mark=True):
        self.context_check(context)
        if name == 'engine-guide':
            text = self.manifest['guide']
            expected = sha(text.encode('utf-8'))
        elif name == "operator-manual":
            route = DISCOVERY + "/manual"
            expected = self.manifest["manual_sha256"]
            text = self.reference_cache.get(name)
            if text is None:
                text = self._fetch_reference_text(route,expected)
        else:
            ref = next((r for r in self.manifest["references"] if r["id"] == name), None)
            if ref is None:
                fail("UNKNOWN_REFERENCE", "Choose an ID from the installed manifest.")
            route, expected = ref["link"], ref["sha256"]
            text = self.reference_cache.get(name)
            if text is None:
                text = self._fetch_reference_text(route,expected)
        if mark:
            self.references_read.add(name)
        return {"reference": name, "sha256": expected, "text": text}

    def ack(self, context, digest, essential_digest=None):
        self.context_check(context)
        if digest != self.digest:
            fail('CONTRACT_NOT_READ', 'Acknowledge the exact returned manifest digest.')
        missing = {r["id"] for r in self.manifest["references"]} | {"operator-manual"}
        if self.profile == 'essential':
            if essential_digest != self.essential_digest or missing - set(self.reference_cache):
                fail('CONTRACT_NOT_READ', 'Read the essential guide and acknowledge its exact digest and manifest digest.')
        elif essential_digest is not None or missing - self.references_read:
            fail("CONTRACT_NOT_READ", "Read all installed reference IDs and the operator manual, then acknowledge the exact manifest digest.")
        latest = self.get_json(DISCOVERY + "/contract")
        if latest.get("contract_digest") != self.digest or sha(canonical(latest.get("manifest"))) != self.digest:
            self.receipt = None
            fail("CONTRACT_STALE", "Installed contract changed; begin again.")
        data, _ = self.request("POST", DISCOVERY + "/contract/ack",
                               {"challenge": latest["challenge"], "contract_digest": self.digest})
        result = parse_json(data)
        if result.get("contract_digest") != self.digest or not isinstance(result.get("receipt"), str):
            fail("CONTRACT_INTEGRITY", "Native acknowledgement did not verify.")
        self.receipt = result["receipt"]
        self.expires = time.monotonic() + min(int(result["expires_in_seconds"]), 1800) - 5
        return {"context": context, "contract_digest": digest, "acknowledged": True,
                "expires_in_seconds": int(self.expires - time.monotonic()),
                "profile": "essential-v1" if self.profile == "essential" else "full",
                "agent_reference_texts_delivered": sorted(self.references_read),
                "next": "Discover the required operation's live descriptor, then invoke its documented operation ID."}

    def list_operations(self, context, category=None):
        self.context_check(context)
        if category not in (None, "project", "prepare", "strokes", "color", "animate", "deliver", "execution"):
            fail("INVALID_CATEGORY", "Choose a native discovery category.")
        items = []
        offset = 0
        for _ in range(10):
            params = {"offset": offset, "limit": 50}
            if category: params["category"] = category
            page = self.get_json(DISCOVERY + "/operations?" + urllib.parse.urlencode(params))
            items += [{"id": x["id"], "summary": x["summary"], "category": x["category"],
                       "contract_access": self.manifest["operations"][x["id"]]}
                      for x in page["items"] if x.get("id") in ROUTES]
            offset = page.get("next_offset")
            if offset is None:
                break
        return {"operations": items}

    def detail(self, context, operation):
        self.context_check(context)
        if operation not in ROUTES:
            fail("OPERATION_NOT_ALLOWED", "Choose an operation ID from trazo_list_operations; no arbitrary HTTP routes.")
        obj = self.get_json(DISCOVERY + "/operations/" + operation + "?include_schema=true")
        method, route = ROUTES[operation]
        if (obj.get("method").upper(), obj.get("path"), obj.get("id")) != (method, route, operation) or obj.get("contract_access") != self.manifest["operations"][operation]:
            fail("NATIVE_VERSION_MISMATCH", "Live operation descriptor differs from the allowlist or manifest.")
        self.descriptors[operation] = obj
        return obj

    def prepare_call(self, context, operation, path_parameters, query):
        self.context_check(context, acknowledged=True)
        if operation not in ROUTES or operation not in self.descriptors:
            fail("DISCOVERY_REQUIRED", "Read the exact operation descriptor before invoking it.")
        method, route = ROUTES[operation]
        desc = self.descriptors[operation]
        path_names = set(re.findall(r"\{([a-zA-Z0-9_]+)\}", route))
        if set(path_parameters) != path_names:
            fail("INVALID_PARAMETERS", "Path parameter names must match the discovered operation.")
        for key, value in path_parameters.items():
            value = str(value) if type(value) is int else value
            if not isinstance(value, str) or not ID.fullmatch(value) or value in (".", "..") or ".." in value or "%" in value:
                fail("INVALID_PARAMETERS", "Path parameter contains disallowed syntax.")
            if key == 'session_id' and value not in self.sessions:
                fail('SESSION_SCOPE', 'That native illustration session was not created in this workflow context.')
            route = route.replace("{" + key + "}", value)
        query_names = {x["name"] for x in desc.get("parameters", []) if x.get("in") == "query"}
        if set(query) - query_names:
            fail("INVALID_QUERY", "Query names must match the native descriptor.")
        qs = []
        for k, v in query.items():
            if type(v) not in (str, bool, int, float) or len(str(v)) > 1024:
                fail("INVALID_QUERY", "Only bounded scalar query parameters are supported.")
            qs.append((k, str(v).lower() if isinstance(v, bool) else str(v)))
        if qs:
            route += "?" + urllib.parse.urlencode(qs)
        return method, route, desc

    def call(self, context, operation, path_parameters, query, body, audio=None):
        method, route, desc = self.prepare_call(context, operation, path_parameters, query)
        if operation == 'scene_audio_import':
            if body is not None or audio is None:
                fail('INVALID_BODY', 'Specify a scoped binary_input file for native audio import, not a JSON body.')
        elif audio is not None or (desc.get('request_body') is None) != (body is None):
            fail('INVALID_BODY', 'Supply exactly the request body specified by the native descriptor.')
        if self.package.media_state != 'verified_rc13_pair' and (operation in ('scene_timeline_video', 'story_timeline_video', 'scene_audio_import') or (operation == 'create_export' and isinstance(body, dict) and body.get('format') == 'mp4')):
            fail('MEDIA_TOOLS_UNAVAILABLE', 'The reviewed RC13 Media Tools pair is not enabled. Editing, PNG and GIF remain available.')
        try:
            raw, headers = self.request(method, route, body, required=desc['contract_access'] == 'required', audio=audio)
        except BridgeError as error:
            if operation == 'scene_audio_import' and error.code == 'INVALID_INPUT':
                if query:
                    fail('INVALID_INPUT','Native audio segment rejected. Verify supported audio format and one audio stream, and that the entire requested canonical sample range exists. No partial import accepted.')
                fail('INVALID_INPUT','Native whole-source audio import rejected. Check supported format, one audio stream and decoded duration <=180s. If a longer source is intentional, use the exact sample-range query only when the live operation descriptor advertises it.')
            raise
        if operation == 'create_session':
            sid = parse_json(raw).get('session_id')
            if not isinstance(sid, str) or not ID.fullmatch(sid):
                fail('NATIVE_INTEGRITY', 'Native session identity is invalid.')
            self.sessions.add(sid)
        elif operation == 'close_session':
            self.sessions.discard(path_parameters['session_id'])
        return raw, headers
