from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import stat
import tempfile
from contextlib import contextmanager
from pathlib import Path


class BridgeError(Exception):
    """Safe, intentionally phrased tool error."""
    def __init__(self, code: str, message: str, *, issues=None):
        super().__init__(message)
        self.code = code
        self.issues = issues or []


def fail(code, message, *, issues=None):
    raise BridgeError(code, message, issues=issues)


MAX_INPUT = 64 * 1024 * 1024
MAX_OUTPUT = 128 * 1024 * 1024
MAX_TOTAL_OUTPUT = 512 * 1024 * 1024
MAX_REFERENCE_BYTES = 96 * 1024 * 1024
INPUT_EXTS = {'.json', '.trazo', '.scene', '.story', '.png', '.jpeg', '.jpg', '.gif', '.wav', '.mp3', '.aac', '.m4a', '.flac', '.ogg', '.txt', '.srt', '.svg'}
RESERVED = re.compile(r"^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\$|CONOUT\$)(?:\.|$)", re.I)


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def parse_json(raw):
    def pairs(items):
        result = {}
        for k, v in items:
            if k in result:
                fail("INVALID_JSON", "Duplicate JSON object key.")
            result[k] = v
        return result
    try:
        return json.loads(raw, object_pairs_hook=pairs, parse_constant=lambda _: fail("INVALID_JSON", "Non-finite JSON number."))
    except (ValueError, UnicodeError, RecursionError):
        fail("INVALID_JSON", "Invalid UTF-8 JSON; check syntax and nesting.")


def pointer(obj, path):
    if path == "":
        return obj
    if not isinstance(path, str) or not path.startswith("/") or len(path) > 1024:
        fail("INVALID_POINTER", "Use an RFC 6901 JSON Pointer, e.g. /scene.")
    for raw in path[1:].split("/"):
        if re.search(r"~(?![01])", raw):
            fail("INVALID_POINTER", "Invalid JSON Pointer escape.")
        key = raw.replace("~1", "/").replace("~0", "~")
        try:
            if isinstance(obj, list):
                if not re.fullmatch(r"0|[1-9][0-9]{0,8}", key):
                    fail("INVALID_POINTER", "Invalid array index.")
                obj = obj[int(key)]
            elif isinstance(obj, dict):
                obj = obj[key]
            else:
                fail("INVALID_POINTER", "Pointer crosses a scalar.")
        except (KeyError, IndexError):
            fail("INVALID_POINTER", "JSON Pointer does not exist in this document.")
    return obj


def check_node(p: Path, *, directory=False, single_link=False):
    try:
        s = p.lstat()
    except OSError:
        fail("PATH_UNAVAILABLE", "Requested workspace entry does not exist or cannot be accessed.")
    if stat.S_ISLNK(s.st_mode) or getattr(s, "st_file_attributes", 0) & 0x400:
        fail("REPARSE_POINT", "Links, junctions and reparse points are not allowed.")
    if directory and not stat.S_ISDIR(s.st_mode):
        fail("INVALID_DIRECTORY", "Expected an ordinary directory.")
    if not directory and not stat.S_ISREG(s.st_mode):
        fail("INVALID_FILE", "Expected an ordinary regular file.")
    if single_link and s.st_nlink != 1:
        fail("HARDLINK", "Hard-linked input files are not allowed.")
    return s


def check_ancestors(path: Path):
    # No symlink/reparse point anywhere from filesystem root to the selected root.
    for p in reversed((path, *path.parents)):
        check_node(p, directory=True)



def validate_local_volume(path: Path):
    """Require a resolved local fixed NTFS volume on Windows (never UNC/mapped SMB)."""
    if str(path).startswith(("\\\\", "//")):
        fail("REMOTE_VOLUME", "Network/UNC locations are not permitted.")
    if os.name != "nt":
        return  # Test helpers only; native server start is Windows-only.
    import ctypes
    from ctypes import wintypes
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    drive = k.GetDriveTypeW
    drive.argtypes = [wintypes.LPCWSTR]
    drive.restype = wintypes.UINT
    root = str(Path(path.anchor))
    if drive(root) != 3:  # DRIVE_FIXED; reject remote/removable/unknown.
        fail("REMOTE_VOLUME", "Choose a local fixed NTFS volume, not a mapped or removable drive.")
    info = k.GetVolumeInformationW
    info.argtypes = [wintypes.LPCWSTR, wintypes.LPWSTR, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD),
                     ctypes.POINTER(wintypes.DWORD), ctypes.POINTER(wintypes.DWORD), wintypes.LPWSTR, wintypes.DWORD]
    info.restype = wintypes.BOOL
    name = ctypes.create_unicode_buffer(256)
    if not info(root, None, 0, None, None, None, name, len(name)) or name.value.upper() != "NTFS":
        fail("INVALID_VOLUME", "Local NTFS is required for safe file identity and atomic publication.")


def _windows_api():
    import ctypes
    from ctypes import wintypes
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    open_file = k.CreateFileW
    open_file.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD,
                          ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    open_file.restype = wintypes.HANDLE
    close = k.CloseHandle
    close.argtypes = [wintypes.HANDLE]
    close.restype = wintypes.BOOL
    getpath = k.GetFinalPathNameByHandleW
    getpath.argtypes = [wintypes.HANDLE, wintypes.LPWSTR, wintypes.DWORD, wintypes.DWORD]
    getpath.restype = wintypes.DWORD
    tag = k.GetFileInformationByHandleEx
    tag.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    tag.restype = wintypes.BOOL
    setinfo = k.SetFileInformationByHandle
    setinfo.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    setinfo.restype = wintypes.BOOL
    return k, open_file, close, getpath, tag, setinfo


def _handle_path(handle, api):
    import ctypes
    buffer = ctypes.create_unicode_buffer(32768)
    length = api[3](handle, buffer, len(buffer), 0)
    if not length or length >= len(buffer):
        fail("PATH_IDENTITY", "Could not verify the actual opened handle path.")
    name = buffer.value
    if name.startswith("\\\\?\\UNC\\"):
        fail("REMOTE_VOLUME", "Network paths are not permitted.")
    if name.startswith("\\\\?\\"):
        name = name[4:]
    return Path(name)


def _verify_handle(handle, path, api, *, directory=False):
    import ctypes
    from ctypes import wintypes
    class TagInfo(ctypes.Structure):
        _fields_ = [("FileAttributes", wintypes.DWORD), ("ReparseTag", wintypes.DWORD)]
    info = TagInfo()
    if not api[4](handle, 9, ctypes.byref(info), ctypes.sizeof(info)):
        fail("PATH_IDENTITY", "Could not verify actual handle attributes.")
    if info.FileAttributes & 0x400:
        fail("REPARSE_POINT", "Links, junctions and reparse points are not allowed.")
    if bool(info.FileAttributes & 0x10) != directory:
        fail("PATH_IDENTITY", "Opened handle type did not match the ordinary file/directory.")
    if not same_path(_handle_path(handle, api), path):
        fail("PATH_IDENTITY", "Opened handle resolved to another path; refused.")



def _nt_api():
    import ctypes
    from ctypes import wintypes
    ntdll = ctypes.WinDLL("ntdll", use_last_error=True)
    class UnicodeString(ctypes.Structure):
        _fields_ = [("Length", wintypes.USHORT), ("MaximumLength", wintypes.USHORT), ("Buffer", wintypes.LPWSTR)]
    class ObjectAttributes(ctypes.Structure):
        _fields_ = [("Length", wintypes.ULONG), ("RootDirectory", wintypes.HANDLE),
                    ("ObjectName", ctypes.POINTER(UnicodeString)), ("Attributes", wintypes.ULONG),
                    ("SecurityDescriptor", ctypes.c_void_p), ("SecurityQualityOfService", ctypes.c_void_p)]
    class IoStatusBlock(ctypes.Structure):
        _fields_ = [("Status", ctypes.c_void_p), ("Information", ctypes.c_size_t)]
    create = ntdll.NtCreateFile
    create.argtypes = [ctypes.POINTER(wintypes.HANDLE), wintypes.ULONG, ctypes.POINTER(ObjectAttributes),
                       ctypes.POINTER(IoStatusBlock), ctypes.c_void_p, wintypes.ULONG, wintypes.ULONG,
                       wintypes.ULONG, wintypes.ULONG, ctypes.c_void_p, wintypes.ULONG]
    create.restype = wintypes.LONG
    setfile = ntdll.NtSetInformationFile
    setfile.argtypes = [wintypes.HANDLE, ctypes.POINTER(IoStatusBlock), ctypes.c_void_p, wintypes.ULONG, wintypes.ULONG]
    setfile.restype = wintypes.LONG
    error = ntdll.RtlNtStatusToDosError
    error.argtypes = [wintypes.LONG]
    error.restype = wintypes.ULONG
    return create, setfile, error, UnicodeString, ObjectAttributes, IoStatusBlock


def _open_relative(parent, name, *, writing):
    """NT directory-handle-relative open/create of one final filename.

    OBJ_DONT_REPARSE + FILE_OPEN_REPARSE_POINT means no path traversal through
    substituted metadata; no path-based temporary creation, even under a
    concurrent same-directory reparse attempt.
    """
    import ctypes
    from ctypes import wintypes
    if not parent or not name or any(c in name for c in "/\\:") or name in (".", ".."):
        fail("PATH_IDENTITY", "An ordinary relative filename is required.")
    create, _, error, US, OA, IOS = _nt_api()
    buffer = ctypes.create_unicode_buffer(name)
    size = len(name.encode("utf-16-le"))
    text = US(size, size + 2, ctypes.cast(buffer, wintypes.LPWSTR))
    attrs = OA(ctypes.sizeof(OA), parent, ctypes.pointer(text), 0x40 | 0x1000, None, None)
    handle, ios = wintypes.HANDLE(), IOS()
    # GENERIC_READ / GENERIC_WRITE / DELETE / SYNCHRONIZE; refuse write/delete
    # sharing for inputs and all sharing for new output temps.
    access = 0x80000000 | 0x00100000 | (0x40000000 | 0x00010000 if writing else 0)
    status = create(ctypes.byref(handle), access, ctypes.byref(attrs), ctypes.byref(ios),
                    None, 0x80, 0 if writing else 0x1, 2 if writing else 1,
                    0x40 | 0x20 | 0x00200000, None, 0)
    if status < 0:
        code = error(status)
        if writing and code in (80,183):
            fail("OUTPUT_EXISTS", "Temporary filename collision; no existing file was opened.")
        fail("FILE_WRITE" if writing else "FILE_READ", "Windows refused the handle-relative file operation.")
    return handle.value


def _rename_relative(handle, parent, basename):
    """Same-directory, no-replace rename of the opened file to a name under parent handle."""
    import ctypes
    from ctypes import wintypes
    _, setfile, error, _, _, IOS = _nt_api()
    encoded = basename.encode("utf-16-le")
    class RenameInfo(ctypes.Structure):
        _fields_ = [("ReplaceIfExists", ctypes.c_ubyte), ("RootDirectory", wintypes.HANDLE),
                    ("FileNameLength", wintypes.ULONG), ("FileName", ctypes.c_byte * len(encoded))]
    info = RenameInfo()
    info.ReplaceIfExists = 0
    info.RootDirectory = parent
    info.FileNameLength = len(encoded)
    ctypes.memmove(ctypes.addressof(info) + RenameInfo.FileName.offset, encoded, len(encoded))
    ios = IOS()
    status = setfile(handle, ctypes.byref(ios), ctypes.byref(info), ctypes.sizeof(info), 10)
    if status < 0:
        code = error(status)
        if code in (80,183):
            fail("OUTPUT_EXISTS", "Output already exists. Choose a new filename.")
        fail("FILE_WRITE", "Windows refused atomic handle-relative no-replace publication.")


@contextmanager
def locked_ancestors(path: Path):
    """Keep verified directory handles open without FILE_SHARE_DELETE across I/O.

    On Windows, ancestry cannot be renamed or replaced while these locks are held.
    Always open top-down with OPEN_REPARSE_POINT; reject reparse before descending.
    """
    if os.name != "nt":
        check_ancestors(path)
        yield
        return
    import ctypes
    api = _windows_api()
    invalid = ctypes.c_void_p(-1).value
    handles = []
    try:
        for directory in reversed((path, *path.parents)):
            handle = api[1](str(directory), 0xA1, 0x1 | 0x2, None, 3,
                            0x02000000 | 0x00200000, None)
            if handle in (None, invalid):
                fail("PATH_LOCK", "Could not hold the project directory safely. Close conflicting file operations.")
            handles.append(handle)
            _verify_handle(handle, directory, api, directory=True)
        yield handles[-1]
    finally:
        for handle in reversed(handles):
            api[2](handle)


@contextmanager
def locked_input(path: Path, parent_handle=None):
    """Read from an ordinary Windows handle denying simultaneous writes/deletion."""
    if os.name != "nt":
        with path.open("rb") as file:
            yield file
        return
    if parent_handle is None:
        with locked_ancestors(path.parent) as parent:
            with locked_input(path, parent) as inp:
                yield inp
        return
    import msvcrt
    api = _windows_api()
    handle = _open_relative(parent_handle, path.name, writing=False)
    fd = None
    try:
        _verify_handle(handle, path, api)
        fd = msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
        handle = None  # Ownership transfers to the Python descriptor.
        with os.fdopen(fd, "rb") as f:
            fd = None
            yield f
    finally:
        if fd is not None:
            os.close(fd)
        if handle:
            api[2](handle)


def publish_windows(path: Path, data: bytes, parent_handle=None):
    """Create-new, handle-bound atomic no-replace rename and handle-bound cleanup.

    Caller holds all ancestor directory locks. No path-based link/unlink of
    temporary output is used. A malicious writer cannot rename/replace the
    open temporary file because its sharing mode is zero.
    """
    import ctypes
    import msvcrt
    import secrets
    from ctypes import wintypes
    if parent_handle is None:
        with locked_ancestors(path.parent) as parent:
            return publish_windows(path, data, parent)
    api = _windows_api()
    temp = path.parent / ('.trazo-mcp-' + secrets.token_hex(16) + '.tmp')
    handle = _open_relative(parent_handle, temp.name, writing=True)
    fd = None
    published = False
    try:
        _verify_handle(handle, temp, api)
        fd = msvcrt.open_osfhandle(handle, os.O_RDWR | os.O_BINARY)
        handle = None
        with os.fdopen(fd, "wb") as file:
            fd = None
            owned = msvcrt.get_osfhandle(file.fileno())
            try:
                file.write(data)
                file.flush()
                os.fsync(file.fileno())
                _rename_relative(owned, parent_handle, path.name)
                published = True
                _verify_handle(owned, path, api)
            finally:
                if not published:
                    delete = wintypes.BOOL(True)
                    # Mark only our opened temp handle for deletion, never unlink
                    # the pathname. If this fails, leave a harmless partial temp.
                    api[5](owned, 4, ctypes.byref(delete), ctypes.sizeof(delete))
    finally:
        if fd is not None:
            os.close(fd)
        if handle:
            if not published:
                delete = wintypes.BOOL(True)
                api[5](handle, 4, ctypes.byref(delete), ctypes.sizeof(delete))
            api[2](handle)


def final_path(file):
    if os.name != "nt":
        return None
    import ctypes
    from ctypes import wintypes
    import msvcrt
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    getpath = kernel.GetFinalPathNameByHandleW
    getpath.argtypes = [wintypes.HANDLE, wintypes.LPWSTR, wintypes.DWORD, wintypes.DWORD]
    getpath.restype = wintypes.DWORD
    buffer = ctypes.create_unicode_buffer(32768)
    length = getpath(msvcrt.get_osfhandle(file.fileno()), buffer, len(buffer), 0)
    if not length or length >= len(buffer):
        fail("PATH_IDENTITY", "Could not verify the actual opened file path.")
    s = buffer.value
    if s.startswith("\\\\?\\UNC\\"):
        fail("PATH_IDENTITY", "Network paths are not supported.")
    if s.startswith("\\\\?\\"):
        s = s[4:]
    return Path(s)


def same_path(a, b):
    return os.path.normcase(os.path.abspath(a)) == os.path.normcase(os.path.abspath(b))


class Workspace:
    """Explicit local directory; no new directories, overwrite, links or outside paths."""
    def __init__(self, root, *, forbidden=()):
        p = Path(root)
        if not p.is_absolute() or str(p).startswith(("\\\\", "//")):
            fail("INVALID_WORKSPACE", "Choose an absolute existing local project folder.")
        validate_local_volume(p)
        check_ancestors(p)
        p = p.resolve(strict=True)
        validate_local_volume(p)
        home = Path.home()
        broad = [home / x for x in ('Documents','Desktop','Downloads','Pictures','Videos','Music')]
        forbidden = [home, *map(Path, forbidden)]
        protected = [home / x for x in ('AppData','.ssh','.config','.codex','.claude')]
        for env in ('SystemRoot','ProgramFiles','ProgramFiles(x86)','ProgramData'):
            if os.environ.get(env): protected.append(Path(os.environ[env]))
        if p == Path(p.anchor) or any(p == q or q.is_relative_to(p) for q in forbidden + broad):
            fail("WORKSPACE_TOO_BROAD", "Choose a dedicated project subfolder, not your whole home, installation or disk.")
        for q in forbidden[1:] + protected:
            if p.is_relative_to(q):
                fail("WORKSPACE_IN_INSTALLATION", "Choose a project folder outside TrazoStudio, system and private settings directories.")
        self.root = p
        self.identity = p.stat()
        self.total_written = 0

    def verify_root(self):
        if not os.path.samestat(self.root.stat(), self.identity):
            fail('WORKSPACE_CHANGED','The authorized project folder was replaced. Disconnect and select it again.')

    def path(self, name, *, input_file=False):
        if not isinstance(name, str) or not 1 <= len(name) <= 220 or name.startswith("/") or "\\" in name:
            fail("INVALID_PATH", "Use a relative workspace filename with / separators.")
        parts = name.split("/")
        for part in parts:
            if not part or part in (".", "..") or part[-1] in (".", " ") or part != part.strip():
                fail("INVALID_PATH", "Empty, dot and space-ended path parts are forbidden.")
            if part.startswith('.') or any(ord(c) < 32 or c in '<>:"|?*%' for c in part) or RESERVED.match(part):
                fail("INVALID_PATH", "Drive, device, alternate stream and reserved filename syntax is forbidden.")
        p = self.root.joinpath(*parts)
        check_ancestors(p.parent)
        if input_file:
            check_node(p, single_link=True)
        elif p.exists() or p.is_symlink():
            fail("OUTPUT_EXISTS", "Output already exists. Choose a new filename; originals are never overwritten.")
        return p

    def read(self, name, max_bytes=MAX_INPUT):
        p = self.path(name, input_file=True)
        if p.suffix.lower() not in INPUT_EXTS:
            fail('INPUT_EXTENSION', 'Use a supported native project, illustration, subtitle, text or audio source file.')
        before = check_node(p, single_link=True)
        try:
            with locked_ancestors(p.parent) as parent, locked_input(p, parent) as f:
                self.verify_root()
                s = os.fstat(f.fileno())
                actual = final_path(f)
                if (actual is not None and not same_path(actual, p)) or not os.path.samestat(s, before) or s.st_nlink != 1:
                    fail("PATH_IDENTITY", "File identity changed; no bytes read.")
                if s.st_size > max_bytes:
                    fail("INPUT_LIMIT", "Requested local file exceeds the input limit.")
                data = f.read(max_bytes + 1)
                after = os.fstat(f.fileno())
                if len(data) > max_bytes or after.st_size != s.st_size or after.st_mtime_ns != s.st_mtime_ns:
                    fail("INPUT_CHANGED", "Input changed or exceeded its limit during reading.")
                return data
        except OSError:
            fail("FILE_READ", "Could not read the selected workspace file.")

    def write(self, name, data):
        p = self.path(name)
        if len(data) > MAX_OUTPUT or self.total_written + len(data) > MAX_TOTAL_OUTPUT:
            fail("OUTPUT_LIMIT", "Output exceeds the bridge's per-file or session storage limit.")
        if os.name == 'nt':
            try:
                with locked_ancestors(p.parent) as parent:
                    self.verify_root()
                    publish_windows(p, data, parent)
            except OSError:
                fail('FILE_WRITE', 'Could not atomically save the result in the authorized project folder.')
            self.total_written += len(data)
            return {'file':name,'bytes':len(data),'sha256':sha(data)}
        # Portable test fallback only; product runtime is Windows/NTFS.
        tmp = None
        try:
            # Write a private incomplete file in the same checked directory, then
            # publish atomically using hardlink no-replace semantics. Final nlink=1.
            fd, temp = tempfile.mkstemp(prefix=".trazo-mcp-", suffix=".tmp", dir=p.parent)
            tmp = Path(temp)
            with os.fdopen(fd, "wb") as file:
                real = final_path(file)
                if real is not None and not same_path(real, tmp):
                    fail("PATH_IDENTITY", "Output directory changed; no bytes written.")
                file.write(data)
                file.flush()
                os.fsync(file.fileno())
            check_ancestors(p.parent)
            check_node(tmp, single_link=True)
            os.link(tmp, p)  # Atomic no-overwrite; NTFS/local filesystems only.
            tmp.unlink()
            tmp = None
            self.total_written += len(data)
        except FileExistsError:
            fail("OUTPUT_EXISTS", "Output already exists. Choose a new filename.")
        except OSError:
            fail("FILE_WRITE", "Cannot save output securely. Use a writable local NTFS project folder.")
        finally:
            if tmp is not None:
                # The temp file was created by this request; never remove arbitrary files.
                try:
                    check_ancestors(tmp.parent)
                    check_node(tmp, single_link=True)
                    tmp.unlink()
                except (OSError, BridgeError):
                    pass
        return {"file": name, "bytes": len(data), "sha256": sha(data)}

    def expand(self, obj, *, snapshot_resolver=None):
        count = 0
        def walk(v, depth=0, path=()):
            nonlocal count
            if depth > 64:
                fail("INPUT_LIMIT", "JSON exceeds bridge nesting limit.")
            if isinstance(v, dict):
                if "$trazo_snapshot" in v:
                    if snapshot_resolver is None:
                        fail("INVALID_SNAPSHOT_REFERENCE", "Snapshot reference unavailable in this operation.")
                    # Expand caller-authored references exactly once. Never traverse a
                    # retained native snapshot or data returned by a file reference.
                    result, size = snapshot_resolver(v, path, MAX_REFERENCE_BYTES-count)
                    count += size
                    if count > MAX_REFERENCE_BYTES:
                        fail("INPUT_LIMIT", "Combined file/snapshot inputs exceed the bridge limit.")
                    return result
                if "$trazo_file" in v:
                    if set(v) - {"$trazo_file", "encoding", "pointer"}:
                        fail("INVALID_REFERENCE", "File reference has unsupported fields.")
                    encoding = v.get("encoding", "json")
                    allowed = {"json", "utf8", "base64"}
                    if not isinstance(encoding, str) or encoding not in allowed:
                        fail("INVALID_REFERENCE", "File encoding must be json, utf8 or base64.")
                    data = self.read(v["$trazo_file"])
                    count += len(data)
                    if count > MAX_REFERENCE_BYTES:
                        fail("INPUT_LIMIT", "Combined file reference input exceeds the bridge limit.")
                    if encoding != "json" and "pointer" in v:
                        fail("INVALID_REFERENCE", "A pointer is allowed only for JSON references.")
                    if encoding == "base64":
                        return base64.b64encode(data).decode("ascii")
                    if encoding == "utf8":
                        try:
                            return data.decode("utf-8-sig")
                        except UnicodeError:
                            fail("INVALID_REFERENCE", "The requested file is not UTF-8.")
                    return pointer(parse_json(data), v.get("pointer", ""))
                return {k: walk(x, depth+1, path+(k,)) for k, x in v.items()}
            if isinstance(v, list):
                return [walk(x, depth+1, path+(i,)) for i,x in enumerate(v)]
            return v
        return walk(obj)
