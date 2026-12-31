"""Source checkout bootstrap and foreground Studio launcher (local only)."""
from __future__ import annotations

import argparse
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import venv
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENVIRONMENT = ROOT / ".venv"
HEADLESS = ROOT / "studio" / "headless"
LOCK = ROOT / "deploy" / "distribution" / ("windows.lock" if sys.platform == "win32" else "linux.lock")
DEFAULT_PORT = 8765
ADDRESS = f"http://127.0.0.1:{DEFAULT_PORT}/"
PYTHON_TIMEOUT = 120
INSTALL_TIMEOUT = 900
SERVER_TIMEOUT = 90


class SetupError(RuntimeError):
    """An actionable local setup failure; no productive server was started."""


def python_in(environment: Path) -> Path:
    return environment / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")


def _platform_supported() -> bool:
    return (sys.version_info[:2] == (3, 12) and platform.machine().lower() in ("amd64", "x86_64")
            and sys.maxsize > 2**32 and sys.platform in ("win32", "linux"))


def environment_supported(python: Path) -> bool:
    result = subprocess.run([str(python), "-I", "-B", "-c",
        "import sys,struct,pathlib; sys.exit(sys.version_info[:2] != (3,12) or struct.calcsize('P') != 8 or sys.prefix == sys.base_prefix or pathlib.Path(sys.prefix).resolve() != pathlib.Path(sys.argv[1]).resolve())", str(ENVIRONMENT)],
        cwd=ROOT, timeout=PYTHON_TIMEOUT, check=False)
    return result.returncode == 0


def _locked_versions() -> list[str]:
    """The source checkout uses the same hashed distribution lock as manual setup."""
    if not LOCK.is_file():
        raise SetupError(f"Missing dependency lock {LOCK.name}. Restore the complete published checkout.")
    pins = []
    for line in LOCK.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if not re.fullmatch(r"[A-Za-z0-9_.-]+==\S+\s+--hash=sha256:[0-9a-f]{64}(?:\s+--hash=sha256:[0-9a-f]{64})*", line):
            raise SetupError(f"Invalid or unhashed Python dependency in {LOCK.name}. Restore the published lock; do not bypass it.")
        pins.append(line.split()[0])
    if not pins:
        raise SetupError(f"The Python dependency lock {LOCK.name} is empty. Restore the published lock.")
    return pins


def dependencies_ready(python: Path) -> bool:
    """Check all lock versions plus consistency; not a claim of installed-byte integrity."""
    check = (
        "from importlib.metadata import version, PackageNotFoundError\n"
        "import sys\n"
        "try:\n"
        " for item in sys.argv[1:]:\n"
        "  name, expected = item.split('==', 1)\n"
        "  if version(name) != expected: sys.exit(1)\n"
        "except PackageNotFoundError: sys.exit(1)\n"
        "import fastapi, uvicorn, PIL, numpy, scipy, skimage, python_multipart\n"
    )
    result = subprocess.run([str(python), "-I", "-B", "-c", check, *_locked_versions()],
                            cwd=ROOT, timeout=PYTHON_TIMEOUT, check=False)
    if result.returncode:
        return False
    return subprocess.run([str(python), "-I", "-m", "pip", "check"], cwd=ROOT,
                          timeout=PYTHON_TIMEOUT, env=_pip_env(offline=False), check=False).returncode == 0


# Preserve legitimate package/connection and cache settings, not destination
# redirection or policy overrides. Disable pip's global/user/site config files:
# -I on Python alone does NOT ignore PIP_TARGET/PIP_PREFIX or pip config.
_PIP_SAFE = {"PIP_CACHE_DIR", "PIP_INDEX_URL", "PIP_EXTRA_INDEX_URL",
             "PIP_FIND_LINKS", "PIP_NO_INDEX", "PIP_PROXY", "PIP_CERT",
             "PIP_CLIENT_CERT", "PIP_TIMEOUT", "PIP_RETRIES", "PIP_TRUSTED_HOST"}


def _pip_env(*, offline: bool) -> dict:
    env = {key: value for key, value in os.environ.items()
           if not key.upper().startswith("PIP_") or key.upper() in _PIP_SAFE}
    env["PIP_CONFIG_FILE"] = os.devnull
    if offline:
        links = next((value for key, value in env.items() if key.upper() == "PIP_FIND_LINKS"), "")
        for link in re.findall(r"[A-Za-z][A-Za-z0-9+.-]*://[^\s]+", links):
            parsed = urllib.parse.urlsplit(link)
            if parsed.scheme.lower() != "file" or parsed.netloc not in ("", "localhost"):
                raise SetupError("Offline setup requires local wheel files; PIP_FIND_LINKS includes a remote URL.")
        if re.search(r'(?:^|[\s\x22\x27])\\\\', links):
            raise SetupError("Offline setup requires local wheel files; PIP_FIND_LINKS includes a network share.")
    return env


def _within(base: Path, target: Path) -> bool:
    """Check the resolved destination, including Windows junctions."""
    try:
        return target.resolve().is_relative_to(base.resolve())
    except (OSError, RuntimeError, ValueError):
        return False


def _assert_local_children(base: Path, target: Path, *, allow_python_links: bool = False) -> None:
    if not _within(base, target):
        raise SetupError(f"Local install destination {target} points outside this checkout. No shared dependency was modified.")
    if target.is_dir():
        # Common user setups redirect the whole directory or an existing package
        # through a symlink/junction. Do not repair into those shared targets.
        for child in target.iterdir():
            # Linux venvs legitimately symlink their interpreter; neither pip nor
            # npm replaces that interpreter during these locked installs.
            if allow_python_links and child.name in {"python", "python3", "python3.12"} and child.is_symlink() and child.is_file():
                continue
            if (child.is_symlink() or getattr(child, "is_junction", lambda: False)()) and not _within(base, child):
                raise SetupError(f"Local install destination {child} points outside this checkout. No shared dependency was modified.")


def _assert_python_install_paths(python: Path) -> None:
    script = ("import sysconfig,json; p=sysconfig.get_paths();"
              "print(json.dumps({k:p[k] for k in ('purelib','platlib','scripts','data')}))")
    try:
        result = subprocess.run([str(python), "-I", "-B", "-c", script], cwd=ROOT,
                                timeout=PYTHON_TIMEOUT, capture_output=True, text=True, check=True)
        paths = json.loads(result.stdout)
        if set(paths) != {"purelib", "platlib", "scripts", "data"}:
            raise ValueError("incomplete install paths")
        for key in ("purelib", "platlib", "scripts"):
            _assert_local_children(ENVIRONMENT, Path(paths[key]), allow_python_links=(key == "scripts" and sys.platform != "win32"))
        if not _within(ENVIRONMENT, Path(paths["data"])):
            raise SetupError("The Python data directory points outside the private .venv.")
        for name in ("share", "include"):
            _assert_local_children(ENVIRONMENT, Path(paths["data"]) / name)
    except (OSError, RuntimeError, ValueError, KeyError, subprocess.SubprocessError) as exc:
        if isinstance(exc, SetupError):
            raise
        raise SetupError("Could not verify local Python installation paths. No packages were installed.") from exc

def _unredirected(path: Path) -> bool:
    try:
        return path.resolve() == path.absolute()
    except (OSError, RuntimeError, ValueError):
        return False


def prepare_python(*, install: bool, offline: bool) -> Path:
    python = python_in(ENVIRONMENT)
    # Never install through a redirected/shared environment.
    if not _unredirected(ENVIRONMENT):
        raise SetupError("The .venv folder points elsewhere. Use a private local environment; no shared environment was modified.")
    # Inspect the lock even for a missing environment before making changes.
    _locked_versions()
    if not python.is_file():
        if ENVIRONMENT.exists():
            raise SetupError("The local .venv folder exists but has no Python. Move that incomplete folder aside and retry; it was not overwritten.")
        if not install:
            raise SetupError("Local Python environment not installed. Run Iniciar TrazoStudio.cmd to prepare it.")
        print("Preparing the local TrazoStudio Python environment...", flush=True)
        venv.create(ENVIRONMENT, with_pip=True)
    if not environment_supported(python):
        raise SetupError("The local .venv is not 64-bit Python 3.12. Move it aside and retry; it was not overwritten.")
    if not dependencies_ready(python):
        if not install:
            raise SetupError("Python dependencies are missing or inconsistent with the lock. Run Iniciar TrazoStudio.cmd to repair the local environment.")
        _assert_python_install_paths(python)
        env = _pip_env(offline=offline)
        print("Installing locked Python dependencies locally. First setup normally requires Internet.", flush=True)
        command = [str(python), "-I", "-m", "pip", "install", "--disable-pip-version-check",
                   "--only-binary=:all:", "--require-hashes", "--no-user", "--prefix", str(ENVIRONMENT)]
        if offline:
            command.append("--no-index")
        subprocess.run([*command, "-r", str(LOCK)], cwd=ROOT, env=env, timeout=INSTALL_TIMEOUT, check=True)
        if not dependencies_ready(python):
            raise SetupError("Python dependencies remain inconsistent after installation. Review the pip output and use a fresh checkout or local environment.")
    return python


def _node_env() -> dict:
    """Never allow a global NODE_PATH to satisfy the native dependency check."""
    return {k: v for k, v in os.environ.items() if k.upper() != "NODE_PATH"}


def find_node() -> Path:
    executable = shutil.which("node")
    if not executable:
        raise SetupError("Node.js is required for Scene, Story and Headless. Install the tested Node.js 22 x64 distribution with npm, then open a new console.")
    node = Path(executable)
    try:
        info = subprocess.run([str(node), "-p", "JSON.stringify({version:process.versions.node,arch:process.arch})"],
                              cwd=HEADLESS, env=_node_env(), capture_output=True, text=True,
                              timeout=15, check=True)
        value = json.loads(info.stdout)
        major = int(value["version"].split(".")[0])
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as exc:
        raise SetupError("Node.js could not run. Reinstall the tested Node.js 22 x64 distribution with npm and reopen the console.") from exc
    # Source documentation allows Node >=20; the legacy Linux distribution
    # additionally validated Debian Node 18. Do not silently downgrade.
    minimum = 20 if sys.platform == "win32" else 18
    if value["arch"] != "x64" or major < minimum:
        raise SetupError(f"Use 64-bit Node.js {minimum}+ (22 tested). Current Node.js: {value['version']} {value['arch']}.")
    print(f"Node.js {value['version']} ({value['arch']})", flush=True)
    return node


def canvas_ready(node: Path) -> bool:
    """A local exact-version package must actually produce a PNG."""
    try:
        pin = json.loads((HEADLESS / "package-lock.json").read_text(encoding="utf-8"))["packages"]["node_modules/@napi-rs/canvas"]["version"]
        installed = HEADLESS / "node_modules" / "@napi-rs" / "canvas" / "package.json"
        if not installed.is_file() or json.loads(installed.read_text(encoding="utf-8"))["version"] != pin:
            return False
        probe = ("const p=require('path');"
                 "const c=require(p.join(process.cwd(),'node_modules','@napi-rs','canvas'));"
                 "const b=c.createCanvas(4,4).toBuffer('image/png');"
                 "if(b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')process.exit(1)")
        return subprocess.run([str(node), "-e", probe], cwd=HEADLESS, env=_node_env(),
                              timeout=30, check=False).returncode == 0
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        return False


def find_npm(node: Path) -> list[str]:
    """Prefer npm bundled with the actual Node executable on Windows."""
    bundled = node.parent / "node_modules" / "npm" / "bin" / "npm-cli.js"
    candidates = []
    if bundled.is_file():
        candidates.append([str(node), str(bundled)])
    executable = shutil.which("npm.cmd" if sys.platform == "win32" else "npm")
    if executable:
        candidates.append([executable])
    for command in candidates:
        try:
            if subprocess.run([*command, "--version"], cwd=HEADLESS, env=_node_env(),
                              timeout=15, check=False).returncode == 0:
                return command
        except (OSError, subprocess.SubprocessError):
            continue
    raise SetupError("npm could not run. Install Node.js with npm, reopen the console, and retry. No global dependencies were installed.")


def prepare_node(node: Path, *, install: bool, offline: bool) -> None:
    if canvas_ready(node):
        print("Native Canvas ready.", flush=True)
        return
    if not install:
        raise SetupError("The locked local native Canvas dependency is missing or invalid. Run Iniciar TrazoStudio.cmd to install it.")
    modules = HEADLESS / "node_modules"
    if not _unredirected(modules):
        raise SetupError("node_modules points elsewhere. Use a private local dependency folder; no shared dependency was modified.")
    if not _unredirected(HEADLESS):
        raise SetupError("The Headless directory points elsewhere. Use a private local checkout.")
    _assert_local_children(HEADLESS, modules)
    npm = find_npm(node)
    print("Installing locked native Canvas dependencies locally...", flush=True)
    command = [*npm, "ci", "--global=false", "--prefix", str(HEADLESS),
               "--ignore-scripts", "--no-audit", "--no-fund", "--omit=dev"]
    if offline:
        command.append("--offline")
    env = {key: value for key, value in _node_env().items()
           if key.upper() not in {"NPM_CONFIG_GLOBAL", "NPM_CONFIG_PREFIX", "NPM_CONFIG_LOCAL_PREFIX", "NPM_CONFIG_LOCATION"}}
    subprocess.run(command, cwd=HEADLESS, env=env, timeout=INSTALL_TIMEOUT, check=True)
    if not canvas_ready(node):
        raise SetupError("Native Canvas did not pass its PNG self-test. Check Node.js architecture and npm output; use a fresh checkout if needed.")
    print("Native Canvas ready.", flush=True)


def report_video_capabilities(python: Path) -> bool:
    """Ask the existing native encoder capability helper, not an unrelated detector."""
    script = ("import sys,json,shutil; sys.path.insert(0,sys.argv[1]);"
              "from studio.professional_video import capabilities,binary;"
              "p={n:bool(binary(n) and shutil.which(binary(n))) for n in ('ffmpeg','ffprobe')};"
              "print(json.dumps({'capabilities':capabilities(),'present':p}))")
    try:
        result = subprocess.run([str(python), "-I", "-B", "-c", script, str(ROOT)], cwd=ROOT,
                                timeout=50, capture_output=True, text=True, check=True)
        status = json.loads(result.stdout)
        available = status["capabilities"]["available"] is True
        present = status["present"]
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        available = False
        present = None
    if available:
        print("Professional MP4: FFmpeg, ffprobe and libx264 available.", flush=True)
    elif present is not None and not all(present.values()):
        print("Optional MP4/audio tools missing: install FFmpeg with ffprobe and libx264, add both to PATH, then restart. PNG, SVG, GIF and editing remain available.", flush=True)
    else:
        print("Optional MP4/audio capability could not be verified (encoder support or probe failure/timeout). Retry --check when the computer is idle; check ffmpeg -encoders for libx264 and ffprobe -version. PNG, SVG, GIF and editing remain available.", flush=True)
    return available


def port_available(port: int = DEFAULT_PORT) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        try:
            probe.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def select_port(requested: int | None) -> int:
    if requested is not None:
        if not port_available(requested):
            raise SetupError(f"Port {requested} is in use. Choose another --port; the existing service was not stopped.")
        return requested
    if port_available(DEFAULT_PORT):
        return DEFAULT_PORT
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    print(f"Port {DEFAULT_PORT} is in use. Starting this checkout on local port {port}; the existing service will remain untouched.", flush=True)
    return port


def _relay_output(process: subprocess.Popen, ready: threading.Event, address: str) -> None:
    """Only our child may announce readiness; never trust a different server's 200."""
    if process.stdout is None:
        return
    for line in process.stdout:
        print(line.rstrip(), flush=True)
        if f"Uvicorn running on {address.rstrip('/')} " in line:
            ready.set()


def wait_for_server(process: subprocess.Popen, address: str, ready: threading.Event,
                    timeout: float = SERVER_TIMEOUT) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if process.poll() is not None:
            return False
        if ready.is_set():
            try:
                # The child has bound the port; now verify its product health endpoint.
                with urllib.request.urlopen(address + "api/product", timeout=1) as response:
                    if response.status == 200 and process.poll() is None:
                        return True
            except (OSError, urllib.error.URLError):
                pass
        time.sleep(0.2)
    return False


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Start this TrazoStudio source checkout locally.")
    parser.add_argument("--no-browser", action="store_true", help="Do not open a browser automatically.")
    parser.add_argument("--port", type=int, help="Choose a free loopback port (1024-65535).")
    parser.add_argument("--check", action="store_true", help="Check an installed checkout without installing or starting a server.")
    parser.add_argument("--offline", action="store_true", help="Use only locally available dependency packages.")
    args = parser.parse_args(argv)
    if args.port is not None and not 1024 <= args.port <= 65535:
        parser.error("--port must be between 1024 and 65535")
    if not _platform_supported():
        print("Install 64-bit CPython 3.12. This source launcher supports Windows x64 and Linux x86-64; macOS is not verified.", flush=True)
        return 1
    try:
        # Validate an explicit busy port and required Node executable without installing anything.
        if not args.check and args.port is not None and not port_available(args.port):
            raise SetupError(f"Port {args.port} is in use. Choose another --port; the existing service was not stopped.")
        node = find_node()
        python = prepare_python(install=not args.check, offline=args.offline)
        prepare_node(node, install=not args.check, offline=args.offline)
        report_video_capabilities(python)
        if args.check:
            print("Ready. Use Iniciar TrazoStudio.cmd to start the local Studio.", flush=True)
            return 0
        port = select_port(args.port)
        address = f"http://127.0.0.1:{port}/"
        print(f"Starting TrazoStudio at {address} Keep this console open while working.", flush=True)
        ready = threading.Event()
        process = subprocess.Popen([str(python), "-I", "-B", "-m", "uvicorn", "studio.app:app",
                                    "--host", "127.0.0.1", "--port", str(port),
                                    "--workers", "1", "--app-dir", str(ROOT), "--no-use-colors"],
                                   cwd=ROOT, env=_node_env(), stdout=subprocess.PIPE,
                                   stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
        relay = threading.Thread(target=_relay_output, args=(process, ready, address), daemon=True)
        relay.start()
        try:
            if not wait_for_server(process, address, ready):
                print("TrazoStudio could not start on the selected port. Review the server messages above and retry.", flush=True)
                return 1
            print(f"TrazoStudio is ready: {address}", flush=True)
            if not args.no_browser and not webbrowser.open(address):
                print("Open that address in your browser.", flush=True)
            return process.wait()
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
            relay.join(timeout=2)
    except KeyboardInterrupt:
        print("\nTrazoStudio stopped.", flush=True)
        return 0
    except (SetupError, OSError, subprocess.SubprocessError) as error:
        print(f"TrazoStudio setup/start failed: {error}", flush=True)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
