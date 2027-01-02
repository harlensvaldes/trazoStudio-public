#!/usr/bin/env python
"""Small, dependency-free TrazoStudio MCP stdio bridge; Windows RC13 candidate."""
from __future__ import annotations

import argparse
import base64
import collections
import json
import os
import queue
import re
import sys
import threading
import time
from pathlib import Path

# Embedded RC13 Python runs with -I -B; load only trusted sibling source.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from workspace import Workspace, BridgeError, fail, pointer, sha, json_bytes, parse_json
from native import Native, Package, ROUTES, canonical, request_timeout, HOST_TOOL_TIMEOUT

SERVER = {"name": "trazostudio-local", "title": "TrazoStudio — Local creative engine", "version": "0.1.0"}
MODERN = "2026-07-28"
LEGACY = ("2025-11-25", "2025-06-18")
VERSIONS = (MODERN, *LEGACY)
CAPABILITIES = {"tools": {"listChanged": False}}
INSTRUCTIONS = (
    "TrazoStudio operates on the one user-authorized project folder. Use trazo_status first. "
    "Begin the installed native contract with trazo_begin_contract, read the guide and all installed "
    "references (including operator-manual), explicitly acknowledge the exact digest, then list/describe "
    "and invoke native operations by ID. The bridge never invents geometry or artistic choices. "
    "To insert an Illustration, use scene_asset_preview then scene_apply; never guess asset identity. "
    "Use relative file references for large project input, save native editable documents and inspect "
    "actual outputs, preflight before video export, and ask the human for final review. "
    "Never overwrite, publish, access files outside the selected folder, or claim a capability that did not verify. "
    'The installed native guide describes the original HTTP service; references claiming MCP is not implemented refer to that service, not this separate local MCP bridge. '
    'No TrazoStudio account, API key, password or user-visible secret is required. The host may transmit tool contents to its model provider; use only material approved for this work.'
)
MAX_LINE = 512 * 1024
MAX_INLINE = 64 * 1024
MAX_PREVIEW = 512 * 1024
OUT_EXTS = {".json", ".trazo", ".scene", ".story", ".png", ".gif", ".mp4", ".svg", ".jpg", ".jpeg", ".wav", ".mp3", ".txt", ".srt", ".zip"}


def schema(properties, required=()):
    return {"type": "object", "properties": properties, "required": list(required), "additionalProperties": False}


def strarg(description):
    return {"type": "string", "description": description}


CTX = strarg("Temporary explicit workflow context returned by trazo_begin_contract (not a credential).")
OP = strarg("Exact operation ID from trazo_list_operations. For adding an Illustration: scene_asset_preview before scene_apply.")
SCENE_ASSET_GUIDE = {
    "purpose": "Native canonical Illustration registration before scene_apply(add), even though native preview also renders PNG.",
    "sequence": ["Describe scene_asset_preview and scene_apply.","Call scene_asset_preview with exact local UTF-8 .trazo payload and name.","Use bridge_scene_asset as body.operation.asset, or copy every field from result.resource and attach same UTF-8 payload.","Use a separate element ID and the current Scene fingerprint."],
    "preview_example": {"operation":"scene_asset_preview","body":{"name":"Illustration title","payload":{"$trazo_file":"illustration.trazo","encoding":"utf8"}},"select":{"resource":"/resource"}},
    "add_operation_example": {"op":"add","id":"element-01","asset":"<replace this entire string with returned bridge_scene_asset object, never invent id/digest>"},
    "identity": "The native resource ID a_<digest> differs from the element ID. Preserve exact metadata and original payload; never reserialize or substitute another file. If the file changed, call preview again."
}
JSON_PNG_OPERATIONS = frozenset({"scene_render","scene_asset_preview","scene_timeline_frame","story_timeline_frame"})
PNG_GUIDE = {"save":{"file":"review.png","pointer":"/data","encoding":"base64"},
             "preview":True, "explanation":"Native PNG is embedded as base64 in JSON /data. Decode and save it; a bare .png filename does not save binary PNG. For JSON metadata use .json instead."}
WORKFLOW_INDEX = {
    "read_required": "Index only; cannot replace reading every verified reference/operator-manual or explicit ack.",
    "illustration": ["create_session","open_project","session_state","simulate_mask","apply_mask","generate_from_mask","close_session"],
    "scene": ["scene_create","scene_asset_preview","scene_apply","scene_inspect","scene_timeline_preflight","scene_timeline_frame","scene_timeline_video"],
    "story": ["story_create","story_apply","story_inspect","story_timeline_preflight","story_timeline_frame","story_timeline_video"]
}
FILE_REF_HELP = ("Types mirror the native schema. For local material use "
                 '{"$trazo_file":"relative/asset.trazo","encoding":"json|utf8|base64","pointer":"/optional/json/path"}. '
                 "File contents are read within the selected folder; no external URLs or absolute paths.")
DEFINITIONS = {
    "trazo_status": ("Connect or check the authorized local engine; show real format capability and workspace scope.", schema({})),
    "trazo_begin_contract": ("Read current installed native engine guide, verified manifest/reference inventory, and begin a fresh explicit workflow.", schema({})),
    "trazo_read_reference": ("Read and verify a single installed reference; also read operator-manual. Read all references before acknowledgement.", schema({"context": CTX, "reference": strarg("Installed reference ID, or operator-manual.")}, ("context", "reference"))),
    "trazo_ack_contract": ("Explicitly confirm that you have read the live guide/manual and every verified installed reference; acknowledge the exact digest. This is not artistic certification.", schema({"context": CTX, "contract_digest": strarg("Exact digest from trazo_begin_contract.")}, ("context", "contract_digest"))),
    "trazo_list_operations": ("Discover the allowlisted native operations. Filter an optional category; includes actual installed summaries.", schema({"context": CTX, "category": {"type": "string", "enum": ["project", "prepare", "strokes", "color", "animate", "deliver", "execution"]}}, ("context",))),
    "trazo_describe_operation": ("Inspect the exact live native operation schema, conditions and recovery advice before executing it.", schema({"context": CTX, "operation": OP}, ("context", "operation"))),
    "trazo_call": ("Invoke only a previously described native operation in the acknowledged context. To add an Illustration: call scene_asset_preview first and use returned bridge_scene_asset as scene_apply(add) asset, never guess its ID. " + FILE_REF_HELP + " Large native results are saved automatically in the selected folder when they cannot fit inline. Specify save.file and optional JSON pointer for editable or binary output. Select named JSON pointers to return compact metadata. Output never overwrites existing files.", schema({
        "context": CTX, "operation": OP,
        "path_parameters": {"type": "object", "description": "Exact native path parameters."},
        "query": {"type": "object", "description": "Exact discovered query parameters."},
        "body": {"type": "object", "description": FILE_REF_HELP},
        "binary_input": schema({'file': strarg('Relative WAV, MP3, FLAC, OGG or M4A file for scene_audio_import only.')}, ('file',)),
        "select": {"type": "object", "description": "Named RFC 6901 JSON pointers to selected response metadata. Example {\"fingerprint\":\"/inspection/fingerprint\"}."},
        "save": schema({"file": strarg("New relative workspace filename, allowed extension; never overwrite."),
                        "pointer": strarg("For JSON, optional response pointer, such as /scene or /story. For binary omit."),
                        "encoding": {"type": "string", "enum": ["json", "base64"], "description": "For JSON selected field only; base64 can decode an image data URL."}}, ("file",)),
        "preview": {"type": "boolean", "description": "Explicitly return an inline small PNG or JPEG preview to model (also saved)."},
    }, ("context", "operation"))),
}

TOOLS = [{"name": name, "description": description, "inputSchema": inputs,
          "annotations": {"readOnlyHint": name in ("trazo_list_operations", "trazo_describe_operation", "trazo_read_reference"),
                          "destructiveHint": False, "openWorldHint": False}}
         for name, (description, inputs) in DEFINITIONS.items()]
# trazo_call executes edits in a native document or creates artifacts, including undo/redo
# and native repair. Do not assert it is idempotent/read-only; host must maintain consent.
TOOLS[-1]["annotations"]["destructiveHint"] = True


def check_args(obj, rule):
    if not isinstance(obj, dict):
        fail("INVALID_ARGUMENTS", "Expected an object for tool arguments.")
    props = rule["properties"]
    if set(obj) - set(props) or set(rule.get("required", [])) - set(obj):
        fail("INVALID_ARGUMENTS", "Missing or unexpected argument names. Read the MCP tool schema.")
    for name, value in obj.items():
        field = props[name]
        mode = field.get("type")
        if mode == "string" and (not isinstance(value, str) or len(value) > 1024):
            fail("INVALID_ARGUMENTS", "A string argument is invalid or too long.")
        if mode == "boolean" and type(value) is not bool:
            fail("INVALID_ARGUMENTS", "Expected a Boolean argument.")
        if mode == "object" and not isinstance(value, dict):
            fail("INVALID_ARGUMENTS", "Expected an object argument.")
        if "enum" in field and value not in field["enum"]:
            fail("INVALID_ARGUMENTS", "Argument value not supported by the tool schema.")
        if mode == "object" and "properties" in field:
            check_args(value, field)


def safe_headers(headers):
    # Only documented evidence headers, never Authorization, receipt, URLs, paths,
    # arbitrary strings or response logs. Native evidence values are hashes/numbers.
    result = {}
    for key, value in headers.items():
        if key in ("x-trazo-contract-mode", "x-trazo-contract-digest", "x-content-sha256"):
            if re.fullmatch(r"required|[0-9a-f]{64}", value): result[key] = value
        elif key.startswith(("x-scene-", "x-story-", "x-visual-", "x-export-")) and re.fullmatch(r"[a-z0-9-]{1,100}", key):
            if re.fullmatch(r"[a-fA-F0-9]{64}|[0-9]{1,14}(?:\.[0-9]{1,8})?", value):
                result[key] = value
    return result


class Bridge:
    def __init__(self, package, workspace):
        self.native = Native(package)
        self.workspace = workspace
        self.preflights = collections.OrderedDict()

    def close(self):
        self.native.package.stop()

    def cancel(self):
        self.native.cancel()

    def call(self, tool, args):
        if tool not in DEFINITIONS:
            fail("UNKNOWN_TOOL", "Unknown TrazoStudio MCP tool.")
        check_args(args, DEFINITIONS[tool][1])
        n = self.native
        if tool == "trazo_status":
            return {**n.status(), "workspace": str(self.workspace.root),
                    "security": "Read selected folder only, create new artifacts only, no overwrite or publish. Close this MCP process to disconnect.",
                    "bridge_output_limit_bytes": 128 * 1024 * 1024,
                    'trazostudio_account_or_api_key_required': False}
        if tool == 'trazo_begin_contract':
            result = n.begin()
            self.preflights.clear()
            return {**result, "bridge_workflow_index": {k: [op for op in v if op in ROUTES] if isinstance(v,list) else v for k,v in WORKFLOW_INDEX.items()}}
        if tool == "trazo_read_reference":
            return n.reference(args["context"], args["reference"])
        if tool == "trazo_ack_contract":
            return n.ack(args["context"], args["contract_digest"])
        if tool == "trazo_list_operations":
            catalog = n.list_operations(args["context"], args.get("category"))
            for entry in catalog["operations"]:
                if entry["id"] == "scene_asset_preview":
                    entry["bridge_hint"] = "First step to add an Illustration: returns canonical /resource metadata."
                elif entry["id"] == "scene_apply":
                    entry["bridge_hint"] = "For op add, first obtain canonical asset via scene_asset_preview; separate element ID."
            return catalog
        if tool == 'trazo_describe_operation':
            result = n.detail(args['context'], args['operation'])
            # This describes bridge ergonomics, not invented native schema fields.
            if args['operation'] in ('scene_asset_preview','scene_apply'):
                result = {'bridge_guidance': SCENE_ASSET_GUIDE, **result}
            if args['operation'] == "create_job":
                result = {"bridge_job_recipe":{"purpose":"Visual frame batch requires dimensions even though reused visual schema marks them optional.","body_example":{"expected":"<replace with exact current identity object>","request_id":"new-distinct-frame-job","frame_indices":[0,15],"width":640,"height":360},"constraints":"Distinct frame indices within current sequence; explicit width and height, pixel count <=2073600. Inspect current sequence and operation schema, then poll job state and retrieve/release only its artifact."},**result}
            if args['operation'] == "scene_audio_import" and {"startSample","sampleCount"} <= {p.get("name") for p in result.get("parameters",[]) if p.get("in")=="query"}:
                result = {"bridge_audio_range": {"example":{"binary_input":{"file":"music.mp3"},"query":{"startSample":0,"sampleCount":720000},"save":{"file":"music-15s.json","pointer":"/source"},"select":{"range":"/importRange","digest":"/source/digest","samples":"/source/sampleCount"}},"explanation":"15-second optional native segment (48000 samples/s). Both query fields required together; original untouched. Whole-source default rejects over 180 seconds."}, **result}
            if args['operation'] in JSON_PNG_OPERATIONS:
                result = {'bridge_png_save': PNG_GUIDE, **result}
            if args['operation'] in ('scene_timeline_video','story_timeline_video'):
                method,route=ROUTES[args['operation']]
                result={"bridge_render_wait":{"max_seconds":request_timeout(method,route),"recommended_host_tool_timeout_seconds":HOST_TOOL_TIMEOUT,"explanation":"Synchronous native export returns only after encode, decode verification and cleanup. This is a maximum wait, not an ETA. Do not retry while active. Cancel via host to stop the owned engine; reconnect and reconcile after cancellation or uncertain failure."},**result}
            if args['operation'] in ('scene_timeline_preflight','story_timeline_preflight','scene_timeline_video','story_timeline_video'):
                result = {**result, 'bridge_guidance': 'MP4 export binds the canonical sorted-key JSON digest of the parsed native preflight, not raw HTTP response SHA. Submit exact identical snapshot/options; bridge_preflight_receipt compares native export evidence.'}
            return result
        return self.native_call(args)

    def native_call(self, args):
        n = self.native
        ctx, op = args["context"], args["operation"]
        paths, query = args.get("path_parameters", {}), args.get("query", {})
        # Verify the contract/operation before reading any inputs or touching output.
        method, route, detail = n.prepare_call(ctx, op, paths, query)
        body = self.workspace.expand(args['body']) if 'body' in args else None
        audio = None
        if 'binary_input' in args:
            if op != 'scene_audio_import' or body is not None:
                fail('INVALID_BODY', 'Binary input is only for native Scene audio import.')
            if query and (set(query) != {"startSample","sampleCount"} or any(type(v) is not int for v in query.values()) or not 0 <= query["startSample"] <= 43200000 or not 1 <= query["sampleCount"] <= 8640000):
                fail("INVALID_QUERY","Optional audio range must use both integer startSample (0..43200000) and sampleCount (1..8640000) at 48000 samples/s; omit both for whole-source import.")
            name = args['binary_input']['file']
            local = self.workspace.path(name, input_file=True)
            if local.suffix.lower() not in {'.wav','.mp3','.flac','.ogg','.m4a'} or len(local.name) > 120:
                fail('INPUT_EXTENSION', 'Choose a supported local audio file.')
            audio = (self.workspace.read(name, max_bytes=32*1024*1024), local.name)
        save = args.get("save")
        select = args.get("select", {})
        if len(select) > 32 or any(not isinstance(k, str) or len(k) > 100 or not isinstance(v, str) or len(v) > 1024 or (v != "" and not v.startswith("/")) for k, v in select.items()):
            fail("INVALID_POINTER", "Select up to 32 named JSON pointers.")
        if save is not None:
            if "pointer" in save and save["pointer"] and not save["pointer"].startswith("/"):
                fail("INVALID_POINTER", "Use a JSON Pointer for a response field.")
            if Path(save["file"]).suffix.lower() not in OUT_EXTS:
                fail("OUTPUT_EXTENSION", "Use a native editable, image, audio, text or video filename, not executable/configuration types.")
            if op in JSON_PNG_OPERATIONS and Path(save["file"]).suffix.lower()==".png" and (save.get("pointer")!="/data" or save.get("encoding")!="base64"):
                fail("INVALID_SAVE", 'This native operation returns PNG as JSON /data. Use save: {"file":"review.png","pointer":"/data","encoding":"base64"} (choose a new filename), optionally preview:true.')
            self.workspace.path(save["file"])

        # Exact source and options identity from the expanded native request.
        preflight_ops = {'scene_timeline_preflight':'scene_timeline_video', 'story_timeline_preflight':'story_timeline_video',
                         'scene_timeline_gif_preflight':'scene_timeline_gif','story_timeline_gif_preflight':'story_timeline_gif'}
        output_ops = set(preflight_ops.values())
        request_digest = sha(canonical(body)) if op in preflight_ops or op in output_ops else None
        prior = None
        if op in output_ops:
            if op.endswith('_video') and n.package.media_state != 'verified_rc13_pair':
                fail('MEDIA_TOOLS_UNAVAILABLE', 'The reviewed RC13 Media Tools pair is not enabled. Editing, PNG and GIF remain available.')
            prior = self.preflights.get((op,request_digest))
            if not prior or not prior['ready']:
                fail('PREFLIGHT_REQUIRED', 'Run the matching native timeline preflight on exactly the same snapshot and options, with ready=true, before exporting.')
        raw, headers = n.call(ctx, op, paths, query, body, audio)
        mime = headers.get("content-type", "").split(";")[0].lower()
        answer = {"operation": op, "native_http_succeeded": True, "content_type": mime,
                  "native_response_sha256": sha(raw), "native_response_bytes": len(raw), "evidence": safe_headers(headers)}
        for key in ('x-story-sha256', 'x-scene-sha256', 'x-content-sha256'):
            if key in headers and headers[key].lower() != answer['native_response_sha256']:
                fail('NATIVE_ARTIFACT_HASH', 'Native artifact bytes do not match the renderer evidence digest.')
        is_json = mime == 'application/json' or mime.endswith('+json')
        if prior is not None:
            kind = 'story' if op.startswith('story_') else 'scene'
            actual = headers.get('x-'+kind+'-preflight-sha256')
            if actual != prior['sha256']:
                fail('NATIVE_PREFLIGHT_MISMATCH', 'The native export preflight digest did not match the previously verified snapshot/options; artifact withheld.')
            answer['bridge_preflight_receipt'] = {**prior,'matches_native_export_header':True}
        image = None
        try:
            if is_json:
                value = parse_json(raw)
                if op == "scene_asset_preview":
                    original = args.get("body",{}).get("payload")
                    resource = value.get("resource") if isinstance(value,dict) else None
                    fields = {"id","kind","title","digest","width","height","strokes"}
                    if (isinstance(original,dict) and set(original)=={"$trazo_file","encoding"}
                            and original.get("encoding")=="utf8"
                            and isinstance(resource,dict) and set(resource)==fields
                            and resource.get("kind")=="illustration"
                            and isinstance(resource.get("digest"),str)
                            and re.fullmatch(r"[0-9a-f]{64}",resource["digest"])
                            and resource.get("id")=="a_"+resource["digest"]):
                        answer["bridge_scene_asset"] = {**resource,"payload":original}
                        answer["bridge_next"] = "Use bridge_scene_asset as scene_apply body.operation.asset for op add. Source must remain unchanged; use a distinct element ID and current Scene fingerprint."
                if op in preflight_ops:
                    mode = 'exact_native_response_bytes' if '_gif_' in op else 'canonical_sorted_key_json_utf8'
                    digest = sha(raw) if '_gif_' in op else sha(canonical(value))
                    if '_gif_' in op:
                        kind='story' if op.startswith('story_') else 'scene'
                        claimed = headers.get('x-'+kind+'-preflight-sha256')
                        if claimed != digest:
                            fail('NATIVE_PREFLIGHT_MISMATCH','Native GIF preflight exact response digest did not verify.')
                    receipt = {'sha256':digest,'algorithm':mode,'ready':value.get('ready') is True,
                               'request_sha256':request_digest,'fingerprint':value.get('fingerprint')}
                    self.preflights[(preflight_ops[op],request_digest)] = receipt
                    while len(self.preflights)>64: self.preflights.popitem(last=False)
                    answer['bridge_preflight_receipt'] = receipt
                if save is not None:
                    field = pointer(value, save.get("pointer", ""))
                    if save.get("encoding", "json") == "base64":
                        if not isinstance(field, str): fail("INVALID_SAVE", "Selected encoded output is not text.")
                        if field.startswith("data:"):
                            if not re.match(r"^data:(image/(?:png|jpeg|gif)|audio/(?:wav|mpeg));base64,", field):
                                fail("INVALID_SAVE", "Data URL format not permitted.")
                            field = field.split(",", 1)[1]
                        try: data = base64.b64decode(field, validate=True)
                        except ValueError: fail('INVALID_SAVE', 'Selected field is not valid base64.')
                        ext = Path(save['file']).suffix.lower()
                        magic_ok = (ext == '.png' and data.startswith(b'\x89PNG\r\n\x1a\n')) or (ext == '.gif' and data.startswith((b'GIF87a',b'GIF89a'))) or (ext in ('.jpg','.jpeg') and data.startswith(b'\xff\xd8\xff')) or (ext == '.wav' and data[:4] == b'RIFF' and data[8:12] == b'WAVE')
                        if not magic_ok:
                            fail('INVALID_SAVE', 'Decoded image/audio signature must match the selected supported extension.')
                        if isinstance(value, dict) and isinstance(value.get('sha256'),str) and re.fullmatch(r'[0-9a-f]{64}', value['sha256']) and sha(data) != value['sha256']:
                            fail('NATIVE_ARTIFACT_HASH','Decoded artifact hash differs from native evidence.')
                    else:
                        if Path(save["file"]).suffix.lower() not in {".trazo", ".scene", ".story", ".json"}:
                            fail("INVALID_SAVE", "A JSON result must use .trazo, .scene, .story or .json.")
                        data = raw if save.get('pointer','') == '' else json_bytes(field)
                    if save.get('encoding') == 'base64' and args.get('preview') and len(data) <= MAX_PREVIEW:
                        if data.startswith(b'\x89PNG\r\n\x1a\n'):
                            image = {'type':'image', 'data':base64.b64encode(data).decode('ascii'), 'mimeType':'image/png'}
                        elif data.startswith(b'\xff\xd8\xff'):
                            image = {'type':'image', 'data':base64.b64encode(data).decode('ascii'), 'mimeType':'image/jpeg'}
                    answer["saved"] = self.workspace.write(save["file"], data)
                if select:
                    chosen = {name: pointer(value, p) for name, p in select.items()}
                    if len(json_bytes(chosen)) <= MAX_INLINE:
                        answer["selected"] = chosen
                    else:
                        answer["selection_omitted"] = "Selection too large; use a narrower pointer."
                elif save and save.get('encoding') == 'base64':
                    answer['result_notice'] = 'Decoded native artifact saved; use select for specific metadata.'
                elif len(raw) <= MAX_INLINE and not (isinstance(value, dict) and isinstance(value.get('data'), str) and value['data'].startswith('data:')):
                    answer['result'] = value
                elif not save:
                    stem = "trazo-result-" + sha(raw)[:16]
                    name = stem + ".json"
                    # Unique name if already exists; preserve existing file.
                    if (self.workspace.root / name).exists():
                        import secrets
                        name = stem + "-" + secrets.token_hex(4) + ".json"
                    answer["saved"] = self.workspace.write(name, raw)
                    answer["result_notice"] = "Large native JSON saved; use a local JSON file reference or select a smaller response field next time."
                elif save:
                    answer["result_notice"] = "Large native response omitted; requested field saved."
            else:
                if select or (save and ("pointer" in save or "encoding" in save)):
                    fail("INVALID_SAVE", "Binary native output does not support JSON pointers or encoding.")
                ext = {"image/png": ".png", "image/gif": ".gif", "image/jpeg": ".jpg",
                       "image/svg+xml": ".svg", "video/mp4": ".mp4", "audio/wav": ".wav",
                       "application/octet-stream": ".bin", "application/zip": ".zip"}.get(mime)
                if not ext or ext == '.bin':
                    fail("NATIVE_MEDIA_UNSUPPORTED", "Unexpected native binary type; artifact not written.")
                if save:
                    name = save["file"]
                    if Path(name).suffix.lower() != ext and not (ext == ".jpg" and Path(name).suffix.lower() == ".jpeg"):
                        fail("OUTPUT_EXTENSION", "Filename must match actual native media type.")
                else:
                    import secrets
                    name = "trazo-result-" + sha(raw)[:16] + "-" + secrets.token_hex(4) + ext
                answer["saved"] = self.workspace.write(name, raw)
                if args.get("preview") and mime in ("image/png", "image/jpeg") and len(raw) <= MAX_PREVIEW:
                    image = {"type": "image", "data": base64.b64encode(raw).decode("ascii"), "mimeType": mime}
                elif args.get("preview"):
                    answer["preview_notice"] = "Only small PNG/JPEG outputs can be returned inline; artifact was saved."
        except BridgeError as e:
            # Distinguish native operation accepted from artifact/selection failure.
            return {**answer, "after_success_error": {"code": e.code, "message": str(e)},
                    "recovery": "Native operation succeeded. Do not repeat a mutation blindly; inspect current native identity and save/recover separately."}
        if image:
            answer["_preview_image"] = image
        return answer


def result_content(value, *, modern=False):
    im = value.pop("_preview_image", None)
    data = {"content": [{"type": "text", "text": json_bytes(value).decode("utf-8")}],
            "isError": "after_success_error" in value or "error" in value}
    if im:
        data["content"].append(im)
    if modern: data["resultType"] = "complete"
    return data


class RPC:
    """Bounded newline-delimited UTF-8 JSON-RPC, stdio only; no framework dependency."""
    def __init__(self, bridge, inp=None, out=None):
        self.bridge = bridge
        self.inp = inp if inp is not None else sys.stdin.buffer
        self.out = out if out is not None else sys.stdout.buffer
        self.write_lock = threading.Lock()
        self.state_lock = threading.Lock()
        self.legacy = None
        self.initialized = False
        self.active = None
        self.worker = None
        self.cancelled_ids = set()
        self.stopping = False
        self.real_pipe = inp is None and out is None
        self.output_queue = queue.Queue(maxsize=4) if self.real_pipe else None
        self.writer = None
        if self.real_pipe:
            self.writer = threading.Thread(target=self.write_frames, daemon=True)
            self.writer.start()

    def write_frames(self):
        try:
            while True:
                raw = self.output_queue.get()
                if raw is None: return
                self.out.write(raw)
                self.out.flush()
        except (OSError, ValueError):
            self.stopping = True
            self.bridge.cancel()

    def emit(self, payload):
        if self.stopping:
            return
        raw = json_bytes(payload) + b"\n"
        if self.real_pipe:
            try:
                self.output_queue.put_nowait(raw)
            except queue.Full:
                # A non-reading client may not block the native shutdown path.
                self.stopping = True
                self.bridge.cancel()
            return
        with self.write_lock:
            self.out.write(raw)
            self.out.flush()

    def error(self, rid, code, message, data=None):
        err = {"code": code, "message": message}
        if data is not None: err["data"] = data
        self.emit({"jsonrpc": "2.0", "id": rid, "error": err})

    def result(self, rid, data, modern=False):
        if modern and isinstance(data, dict):
            data.setdefault('resultType','complete')
            data.setdefault("_meta", {})["io.modelcontextprotocol/serverInfo"] = SERVER
        self.emit({"jsonrpc": "2.0", "id": rid, "result": data})

    def handle(self, msg):
        if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0" or not isinstance(msg.get("method"), str):
            self.error(None, -32600, "Invalid Request"); return
        rid, method, params = msg.get("id"), msg["method"], msg.get("params", {})
        has_id = "id" in msg
        if has_id and type(rid) not in (str, int):
            self.error(None, -32600, "Invalid Request ID"); return
        if not isinstance(params, dict):
            if has_id: self.error(rid, -32602, "Invalid params")
            return
        if not has_id:
            if method == "notifications/initialized" and self.legacy is not None:
                self.initialized = True
            elif method == "notifications/cancelled":
                target = params.get("requestId")
                with self.state_lock:
                    if self.active is not None and type(target) in (str, int) and target == self.active:
                        self.cancelled_ids.add(target)
                        self.bridge.cancel()
            return

        if method == "initialize":
            if self.legacy is not None or not isinstance(params.get("protocolVersion"), str) or not isinstance(params.get("capabilities"), dict) or not isinstance(params.get("clientInfo"), dict):
                self.error(rid, -32602, "Invalid or repeated initialize."); return
            requested = params["protocolVersion"]
            self.legacy = requested if requested in LEGACY else LEGACY[0]
            self.result(rid, {"protocolVersion": self.legacy, "capabilities": CAPABILITIES, "serverInfo": SERVER, "instructions": INSTRUCTIONS})
            return
        meta = params.get("_meta")
        modern = isinstance(meta, dict) and "io.modelcontextprotocol/protocolVersion" in meta
        if modern:
            version = meta["io.modelcontextprotocol/protocolVersion"]
            if not isinstance(version, str):
                self.error(rid, -32602, 'Invalid protocol version metadata.'); return
            if version != MODERN:
                self.error(rid, -32022, "Unsupported protocol version", {"supported": list(VERSIONS), "requested": version}); return
            if not isinstance(meta.get("io.modelcontextprotocol/clientCapabilities"), dict):
                self.error(rid, -32602, "Missing modern client capabilities."); return
        elif self.legacy is None or not self.initialized:
            if method != "ping":
                self.error(rid, -32602, "Use modern request metadata or a completed legacy initialize handshake."); return
        if method == "server/discover":
            if not modern:
                self.error(rid, -32601, "Method not found"); return
            self.result(rid, {"supportedVersions": list(VERSIONS), "capabilities": CAPABILITIES,
                              "instructions": INSTRUCTIONS, "ttlMs": 0, "cacheScope": "private"}, True)
        elif method == "ping":
            self.result(rid, {}, modern)
        elif method == "tools/list":
            if params.get("cursor") not in (None, ""):
                self.error(rid, -32602, "No further pages."); return
            value = {"tools": TOOLS}
            if modern: value.update({"resultType": "complete", "ttlMs": 0, "cacheScope": "private"})
            self.result(rid, value, modern)
        elif method == "tools/call":
            if not isinstance(params.get("name"), str) or not isinstance(params.get("arguments", {}), dict):
                self.error(rid, -32602, "Invalid tools/call params."); return
            with self.state_lock:
                busy = self.active is not None
                if not busy: self.active = rid
            if busy:
                self.result(rid, result_content({'error': {'code':'BUSY','message':'One native operation is allowed at a time.'}}, modern=modern), modern)
                return
            def work():
                try:
                    value = self.bridge.call(params["name"], params.get("arguments", {}))
                except BridgeError as err:
                    value = {"error": {"code": err.code, "message": str(err)}}
                    if err.issues: value["error"]["issues"] = err.issues
                except Exception:
                    # No tracebacks/arguments/native auth/user files emitted.
                    value = {"error": {"code": "BRIDGE_ERROR", "message": "The bridge refused or could not complete this operation. Inspect current state before retrying."}}
                with self.state_lock:
                    send = rid not in self.cancelled_ids and not self.stopping
                    self.cancelled_ids.discard(rid)
                    self.active = None
                # Never hold the workflow state lock while emitting to a pipe.
                if send:
                    try:
                        self.result(rid, result_content(value, modern=modern), modern)
                    except (OSError, ValueError):
                        pass
            self.worker = threading.Thread(target=work, daemon=True)
            self.worker.start()
        else:
            self.error(rid, -32601, "Method not found")

    def serve(self):
        try:
            while not self.stopping:
                line = self.inp.readline(MAX_LINE + 1)
                if not line:
                    break
                if len(line) > MAX_LINE or not line.endswith(b"\n"):
                    self.error(None, -32700, "Message exceeds the bridge's line limit or is not newline terminated.")
                    break  # Don't buffer or drain arbitrary input indefinitely.
                try:
                    msg = parse_json(line)
                    self.handle(msg)
                except BridgeError:
                    self.error(None, -32700, "Parse error")
                except Exception:
                    self.error(None, -32600, "Invalid Request")
        finally:
            self.stopping = True
            with self.state_lock:
                running = self.active is not None
            if running:
                self.bridge.cancel()
                if self.worker:
                    self.worker.join(timeout=3)
                # If startup or HTTP is still blocked, exit closes native Windows Job handles.
                if self.worker and self.worker.is_alive():
                    os._exit(0)
            self.bridge.close()
            if self.real_pipe:
                try: self.output_queue.put_nowait(None)
                except queue.Full: pass
                self.writer.join(timeout=1)
                if self.writer.is_alive():
                    # No blocked buffered stdout thread should survive shutdown.
                    # The owned engine/Job was already closed above.
                    os._exit(0)


def main():
    parser = argparse.ArgumentParser(description="TrazoStudio local MCP bridge (Windows RC13 candidate)")
    parser.add_argument("--package", required=True, help="Trusted, existing RC13 package folder")
    parser.add_argument("--workspace", required=True, help="Existing dedicated local project folder")
    parser.add_argument("--authorize-local-agent", action="store_true", help="Explicit consent to use the selected folder and local native engine")
    parser.add_argument("--disable-media", action="store_true", help="Disable the optional pinned RC13 Media Tools pair")
    parser.add_argument("--check", action="store_true", help="Validate local package/folder paths, do not start native engine")
    args = parser.parse_args()
    try:
        if not args.authorize_local_agent and not args.check:
            fail("AUTHORIZATION_REQUIRED", "User must explicitly authorize the local agent and select its project folder.")
        package = Package(args.package, media=not args.disable_media)
        workspace = Workspace(args.workspace, forbidden=(package.root, Path(__file__).resolve().parent))
        if args.check:
            print(json.dumps({"ready_for_configuration": True, "package": str(package.root), "workspace": str(workspace.root),
                              "native_runtime_started": False, "media_note": "Media availability is verified by trazo_status when connected.",
                              "scope": "Dedicated authorized workspace; create new files only; close MCP process to revoke."}, ensure_ascii=False))
            return 0
        RPC(Bridge(package, workspace)).serve()
        return 0
    except BridgeError as err:
        print(f"TrazoStudio MCP: {err.code}: {err}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        return 0
    except Exception:
        print("TrazoStudio MCP: Startup failed. Check the trusted package and selected project directory.", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
