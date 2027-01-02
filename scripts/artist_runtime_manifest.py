"""Verify the explicit portable Dibujante runtime, without the development lock.

Hashes cover raw bytes, not normalized text. The same lock supports two reviewed
editions, but one installation must match a single complete edition. In a trusted
MCP installation the caller also pins the lock's own raw SHA-256 before use.
The CLI checks consistency with the installed lock; supply --expected-manifest-sha256
to bind that check to a trusted receipt. No image generation or external services.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import stat

LOCK = "agents/dibujante-bocetos/runtime.lock.json"
SCHEMA_VERSION = 1
MAX_LOCK_BYTES = 64 * 1024
MAX_RESOURCE_BYTES = 2 * 1024 * 1024
SHA = re.compile(r"[0-9a-f]{64}\Z")
SKILLS = frozenset({
    "estilos-ilustracion", "estilos-coloreado", "formatos-boceto",
    "trazostudio-magenta", "validacion-boceto", "composicion-prompt-imagen",
    "calibracion-mascaras",
})

# Reviewed operational subset. Do not infer this list by scanning directories:
# evidence, archival prompt examples, source tests, build tools and agent host
# registration do not belong in the portable runtime. records.json is the
# one example record explicitly required by the composition skill.
RUNTIME_PATHS = (
    ".agents/skills/calibracion-mascaras/SKILL.md",
    ".agents/skills/calibracion-mascaras/references/controles-y-acceso.md",
    ".agents/skills/composicion-prompt-imagen/SKILL.md",
    ".agents/skills/composicion-prompt-imagen/examples/records.json",
    ".agents/skills/composicion-prompt-imagen/references/conservation-review.md",
    ".agents/skills/composicion-prompt-imagen/references/contract.md",
    ".agents/skills/composicion-prompt-imagen/references/image-gen.md",
    ".agents/skills/composicion-prompt-imagen/references/professional.md",
    ".agents/skills/composicion-prompt-imagen/references/stroke-visibility.md",
    ".agents/skills/estilos-coloreado/SKILL.md",
    ".agents/skills/estilos-coloreado/catalogo.json",
    ".agents/skills/estilos-ilustracion/SKILL.md",
    ".agents/skills/estilos-ilustracion/catalogo.json",
    ".agents/skills/formatos-boceto/SKILL.md",
    ".agents/skills/formatos-boceto/assets/exporter-capabilities.json",
    ".agents/skills/formatos-boceto/assets/platform-sources.json",
    ".agents/skills/formatos-boceto/assets/publication-presets.json",
    ".agents/skills/formatos-boceto/assets/safe-zones/linkedin-vertical-video-9x16.svg",
    ".agents/skills/formatos-boceto/assets/safe-zones/meta-ads-vertical-9x16.svg",
    ".agents/skills/formatos-boceto/assets/safe-zones/pinterest-pin-fullscreen-9x16.svg",
    ".agents/skills/formatos-boceto/assets/safe-zones/snap-ads-9x16.svg",
    ".agents/skills/formatos-boceto/assets/safe-zones/tiktok-ads-infeed-9x16.svg",
    ".agents/skills/formatos-boceto/assets/safe-zones/trazo-margin-5pct.svg",
    ".agents/skills/formatos-boceto/assets/safe-zones/trazo-vertical-9x16-conservative.svg",
    ".agents/skills/formatos-boceto/assets/safe-zones/youtube-ads-horizontal-16x9.svg",
    ".agents/skills/formatos-boceto/assets/safe-zones/youtube-ads-vertical-9x16.svg",
    ".agents/skills/formatos-boceto/assets/safe-zones/youtube-banner-text-safe.svg",
    ".agents/skills/formatos-boceto/references/adaptacion-lienzo.md",
    ".agents/skills/formatos-boceto/references/formatos-y-composicion.md",
    ".agents/skills/formatos-boceto/references/output-contract.md",
    ".agents/skills/formatos-boceto/references/publication-formats.md",
    ".agents/skills/formatos-boceto/references/safe-zones.md",
    ".agents/skills/formatos-boceto/scripts/canvas_adapter.py",
    ".agents/skills/formatos-boceto/scripts/render_safe_zones.py",
    ".agents/skills/formatos-boceto/scripts/resolve_format.py",
    ".agents/skills/trazostudio-magenta/SKILL.md",
    ".agents/skills/trazostudio-magenta/references/advanced-variant.md",
    ".agents/skills/trazostudio-magenta/references/basic-variant.md",
    ".agents/skills/trazostudio-magenta/references/common-prompt.md",
    ".agents/skills/trazostudio-magenta/references/graphic-planning.md",
    ".agents/skills/trazostudio-magenta/references/renderizado-opcional.md",
    ".agents/skills/trazostudio-magenta/references/validation.md",
    ".agents/skills/validacion-boceto/SKILL.md",
    ".agents/skills/validacion-boceto/references/adaptive-visual-inspection.md",
    ".agents/skills/validacion-boceto/references/defect-classification.md",
    ".agents/skills/validacion-boceto/references/quality-contract.md",
    ".agents/skills/validacion-boceto/references/renderizado-opcional.md",
    ".agents/skills/validacion-boceto/references/stroke-visibility-policy.md",
    ".agents/skills/validacion-boceto/references/technical-validation.md",
    "agents/dibujante-bocetos/CORE.md",
    "docs/aceptacion-producciones.md",
    "docs/closures/ADVANCED-DOODLE-STROKE-HIERARCHY-001/DECISION.md",
    "docs/closures/TS-002-INTELLIGENT-INK-MASK-CALIBRATION/AUDIT-CONTROLS.md",
    "docs/closures/TS-003-PROFESSIONAL-VECTOR-SMOOTHING/COMPACTION-GUIDE.md",
    "docs/closures/TS-074-COMPACTION-INTERFACE-001/ADDENDUM-CALCULO-PROGRESIVO.md",
    "docs/closures/TS-OPERATIONAL-SKILLS-CONSOLIDATION-001/RESULTS.md",
    "docs/detector-magenta-v2.md",
    "docs/dibujante-bocetos/doodle-v2.1.md",
    "docs/dibujante-bocetos/marks-v2.1-experimental.md",
    "docs/dibujante-bocetos/modes.md",
    "docs/dibujante-bocetos/quality-policies.md",
    "docs/dibujante-bocetos/record.md",
    "docs/exportacion-mascaras.md",
    "docs/hito-3-catalogos-estilos.md",
    "docs/operacion-multimodal.md",
    "docs/politica-modalidades-tinta.md",
    "docs/produccion-autonoma.md",
    "docs/templates/TRAZOSTUDIO-PRODUCTION-LOG.md",
    "scripts/artist_runtime_manifest.py",
    "scripts/candidate_integration.py",
    "scripts/resolve_style_catalogs.py",
    "studio/headless/OPERATOR.md",
)
EDITION_DIFFERENCES = frozenset({
    "docs/produccion-autonoma.md", "studio/headless/OPERATOR.md",
})


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate manifest key: {key}")
        result[key] = value
    return result


def _check_path_kind(path: Path, *, directory: bool):
    info = path.lstat()
    kind = stat.S_ISDIR if directory else stat.S_ISREG
    if not kind(info.st_mode) or (getattr(info, "st_file_attributes", 0) &
                                  getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)):
        raise ValueError("Non-ordinary runtime path")


def read_file(root: Path, relative: str, *, limit=MAX_RESOURCE_BYTES) -> bytes:
    """Read an exact relative regular file, rejecting traversal and reparse points."""
    rel = PurePosixPath(relative)
    if (not rel.parts or rel.is_absolute() or rel.as_posix() != relative or
            ".." in rel.parts or "\\" in relative or ":" in relative):
        raise ValueError(f"Unsafe runtime path: {relative}")
    root = Path(root).absolute()
    _check_path_kind(root, directory=True)
    file = root
    for part in rel.parts[:-1]:
        file = file / part
        _check_path_kind(file, directory=True)
    file = file / rel.parts[-1]
    _check_path_kind(file, directory=False)
    if not file.resolve(strict=True).is_relative_to(root.resolve(strict=True)):
        raise ValueError("Runtime file escapes root")
    with file.open("rb") as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"Runtime file exceeds size limit: {relative}")
    return data


def _hash_map(obj):
    return isinstance(obj, dict) and all(
        isinstance(key, str) and isinstance(value, str) and SHA.fullmatch(value)
        for key, value in obj.items()
    )


def parse_manifest(raw: bytes) -> dict:
    if len(raw) > MAX_LOCK_BYTES:
        raise ValueError("Runtime lock exceeds size limit")
    obj = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object)
    if not isinstance(obj, dict) or set(obj) != {
        "schema_version", "candidate", "versions", "files_sha256", "edition_overrides",
    } or type(obj["schema_version"]) is not int or obj["schema_version"] != SCHEMA_VERSION:
        raise ValueError("Unsupported runtime lock schema")
    if not isinstance(obj["candidate"], str) or not obj["candidate"].startswith("dibujante-bocetos "):
        raise ValueError("Invalid runtime candidate")
    versions = obj["versions"]
    if (not isinstance(versions, dict) or set(versions) != SKILLS or
            not all(isinstance(value, str) and 0 < len(value) <= 100 for value in versions.values())):
        raise ValueError("Invalid runtime skill inventory")
    hashes = obj["files_sha256"]
    if not _hash_map(hashes) or set(hashes) != set(RUNTIME_PATHS):
        raise ValueError("Runtime lock differs from the reviewed allowlist")
    overrides = obj["edition_overrides"]
    if not isinstance(overrides, dict) or set(overrides) != {"private", "public"}:
        raise ValueError("Invalid runtime editions")
    if overrides["private"] != {} or not _hash_map(overrides["public"]) or set(overrides["public"]) != EDITION_DIFFERENCES:
        raise ValueError("Unreviewed edition differences")
    if any(hashes[path] == overrides["public"][path] for path in EDITION_DIFFERENCES):
        raise ValueError("Edition override must have distinct reviewed bytes")
    return obj


def expected_files(manifest: dict, edition: str) -> dict[str, str]:
    if edition not in ("private", "public"):
        raise ValueError("Unknown runtime edition")
    return {**manifest["files_sha256"], **manifest["edition_overrides"][edition]}


def verify_runtime(root: Path, expected_manifest_sha256: str | None = None) -> dict:
    """Check all portable resources against one coherent edition, not source tests.

    If an external pin is supplied, any change to the lock itself is a failure.
    Without the pin this is a consistency check against the local lock only.
    """
    result = {"ok": False, "mismatches": [], "candidate": None, "versions": {},
              "manifest_sha256": None, "edition": None, "verified_files": 0}
    try:
        raw = read_file(root, LOCK, limit=MAX_LOCK_BYTES)
        digest = sha(raw)
        result["manifest_sha256"] = digest
        if expected_manifest_sha256 is not None and (
                not isinstance(expected_manifest_sha256, str) or
                not SHA.fullmatch(expected_manifest_sha256) or digest != expected_manifest_sha256):
            raise ValueError("Runtime lock differs from trusted manifest SHA-256")
        manifest = parse_manifest(raw)
    except (OSError, ValueError, UnicodeError) as exc:
        result.update(mismatches=[LOCK], error=str(exc))
        return result

    result.update(candidate=manifest["candidate"], versions=manifest["versions"])
    actual = {}
    for relative in RUNTIME_PATHS:
        try:
            actual[relative] = sha(read_file(root, relative))
        except (OSError, ValueError):
            actual[relative] = None

    per_edition = {
        edition: [relative for relative, expected in expected_files(manifest, edition).items()
                  if actual[relative] != expected]
        for edition in ("private", "public")
    }
    complete = [edition for edition, mismatches in per_edition.items() if not mismatches]
    if len(complete) == 1:
        result.update(ok=True, edition=complete[0], verified_files=len(RUNTIME_PATHS))
    else:
        closest = min(per_edition, key=lambda edition: len(per_edition[edition]))
        result.update(mismatches=sorted(per_edition[closest]),
                      verified_files=len(RUNTIME_PATHS) - len(per_edition[closest]),
                      error="No single reviewed runtime edition matches all resources",
                      mismatches_by_edition={key: sorted(value) for key, value in per_edition.items()})
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["verify"])
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--expected-manifest-sha256")
    args = parser.parse_args()
    result = verify_runtime(args.root, args.expected_manifest_sha256)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
