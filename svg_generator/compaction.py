"""One-pass post-extraction compaction using the existing adaptive fitter.

This module handles geometry only. Studio's Canvas renderer owns ink/mask
rasterization; a geometric proposal remains INDETERMINATE until that separate
evidence is evaluated. A call never mutates an SVG or starts another pass.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from math import ceil, isfinite
import re
from time import perf_counter
from typing import Any, Mapping

import numpy as np

from .adaptive_fit import FitConfig, fit_polyline, segments_path_data
from .adaptive_integration import _candidate_polyline, _self_crosses
from .adaptive_verify import verify_geometry


_TOKEN = re.compile(r"[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?")
_COMMAND = set("MmLlHhVvCcSsQqTtAaZz")
_ARITY = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "S": 4,
          "Q": 4, "T": 2, "A": 7, "Z": 0}


class UnsupportedPath(ValueError):
    """The SVG path is valid in principle but cannot be compacted safely."""


@dataclass(frozen=True)
class ParsedPath:
    segments: tuple
    closed: bool
    explicit_close: bool
    counts: dict[str, int]


def _tokens(d: str) -> list[str]:
    if not isinstance(d, str) or not d.strip():
        raise ValueError("empty_path")
    tokens = []
    end = 0
    for match in _TOKEN.finditer(d):
        if d[end:match.start()].strip(" \t\r\n,"):
            raise ValueError("invalid_svg_token")
        tokens.append(match.group())
        end = match.end()
    if d[end:].strip(" \t\r\n,") or not tokens:
        raise ValueError("invalid_svg_token")
    return tokens


def parse_path(d: str) -> ParsedPath:
    """Parse one SVG subpath to L/C; preserve true closure and flag arcs.

    Relative commands and shorthand are supported. Arcs are explicitly left
    unchanged: flattening an arc without its native semantics is not a safe
    geometric compaction.
    """
    tokens = _tokens(d)
    segments: list[tuple] = []
    counts: Counter[str] = Counter()
    p = start = None
    previous_cubic = previous_quad = None
    command = None
    closed = explicit_close = False
    i = 0
    while i < len(tokens):
        if tokens[i] in _COMMAND:
            command = tokens[i]
            i += 1
        elif command is None:
            raise ValueError("missing_svg_command")
        op = command.upper()
        relative = command.islower()
        if op == "Z":
            if p is None or start is None:
                raise ValueError("close_without_move")
            if not np.array_equal(p, start):
                segments.append(("L", p.copy(), start.copy()))
            p = start.copy()
            closed = explicit_close = True
            counts["Z"] += 1
            previous_cubic = previous_quad = None
            command = None
            if i < len(tokens):
                raise UnsupportedPath("multiple_subpaths")
            continue
        arity = _ARITY[op]
        if i + arity > len(tokens) or any(t in _COMMAND for t in tokens[i:i + arity]):
            raise ValueError("incomplete_svg_command")
        values = [float(t) for t in tokens[i:i + arity]]
        if not all(isfinite(v) for v in values):
            raise ValueError("non_finite_coordinate")
        i += arity
        if op == "M":
            if p is not None:
                raise UnsupportedPath("multiple_subpaths")
            p = np.array(values, dtype=float)
            start = p.copy()
            counts["M"] += 1
            command = "l" if relative else "L"
            continue
        if p is None:
            raise ValueError("drawing_without_move")
        if op == "A":
            raise UnsupportedPath("arc_preserved")
        def xy(x: float, y: float) -> np.ndarray:
            return p + (x, y) if relative else np.array((x, y), dtype=float)
        if op == "L":
            q = xy(*values)
            segment = ("L", p.copy(), q)
        elif op == "H":
            q = p + (values[0], 0) if relative else np.array((values[0], p[1]))
            segment = ("L", p.copy(), q)
        elif op == "V":
            q = p + (0, values[0]) if relative else np.array((p[0], values[0]))
            segment = ("L", p.copy(), q)
        elif op == "C":
            a, b, q = xy(*values[:2]), xy(*values[2:4]), xy(*values[4:6])
            segment = ("C", p.copy(), a, b, q)
        elif op == "S":
            a = 2 * p - previous_cubic if previous_cubic is not None else p.copy()
            b, q = xy(*values[:2]), xy(*values[2:4])
            segment = ("C", p.copy(), a, b, q)
        elif op == "Q":
            control, q = xy(*values[:2]), xy(*values[2:4])
            segment = ("C", p.copy(), p + 2 * (control - p) / 3,
                       q + 2 * (control - q) / 3, q)
        else:  # T
            control = 2 * p - previous_quad if previous_quad is not None else p.copy()
            q = xy(*values)
            segment = ("C", p.copy(), p + 2 * (control - p) / 3,
                       q + 2 * (control - q) / 3, q)
        previous_cubic = segment[3].copy() if op in ("C", "S") else None
        previous_quad = control.copy() if op in ("Q", "T") else None
        segments.append(segment)
        counts[op] += 1
        p = segment[-1].copy()
    if not segments:
        raise ValueError("path_has_no_segments")
    if np.array_equal(segments[0][1], segments[-1][-1]):
        closed = True
    return ParsedPath(tuple(segments), closed, explicit_close, dict(counts))


def _sample_path(segments: tuple, *, spacing: float = .35, max_points: int = 20000):
    chunks = []
    joints = []
    count = 0
    for segment in segments:
        if segment[0] == "L":
            a, b = segment[1:]
            n = max(1, ceil(float(np.linalg.norm(b - a)) / spacing))
            t = np.linspace(0, 1, n + 1)[:, None]
            chunk = a + t * (b - a)
        else:
            _, a, b, c, d = segment
            polygon = sum(float(np.linalg.norm(v - u)) for u, v in ((a, b), (b, c), (c, d)))
            n = max(8, ceil(polygon / spacing))
            t = np.linspace(0, 1, n + 1)[:, None]
            s = 1 - t
            chunk = s ** 3 * a + 3 * s ** 2 * t * b + 3 * s * t ** 2 * c + t ** 3 * d
        if chunks:
            chunk = chunk[1:]
        count += len(chunk)
        if count > max_points:
            raise UnsupportedPath("sampling_budget_exceeded")
        chunks.append(chunk)
        joints.append(count - 1)
    points = np.concatenate(chunks)
    return points, joints


def _angle(a: np.ndarray, b: np.ndarray) -> float:
    na, nb = float(np.linalg.norm(a)), float(np.linalg.norm(b))
    if min(na, nb) < 1e-10:
        return 0.
    return float(np.degrees(np.arccos(np.clip(a @ b / (na * nb), -1, 1))))


def _protected_joints(segments: tuple, joints: list[int], closed: bool) -> tuple[int, ...]:
    # Preserve genuine cusps and corners at historic SVG command boundaries.
    protected = set()
    for index, (left, right) in enumerate(zip(segments, segments[1:])):
        incoming = left[-1] - (left[-2] if left[0] == "C" else left[1])
        outgoing = (right[2] if right[0] == "C" else right[-1]) - right[1]
        if _angle(incoming, outgoing) >= 35:
            protected.add(joints[index])
    if closed and len(segments) > 1:
        incoming = segments[-1][-1] - (segments[-1][-2] if segments[-1][0] == "C" else segments[-1][1])
        outgoing = (segments[0][2] if segments[0][0] == "C" else segments[0][-1]) - segments[0][1]
        if _angle(incoming, outgoing) >= 35:
            protected.add(0)
    return tuple(sorted(protected))


def _segment_count(d: str) -> int:
    return len(parse_path(d).segments)


def _json_geometry(verification: dict) -> dict:
    return {key: (int(value) if isinstance(value, np.integer) else value)
            for key, value in verification.items()}


def _line_crossings(first: ParsedPath, second: ParsedPath, *, include_contacts: bool = False) -> list[tuple[float, float]] | None:
    """Exact intersections of *line-only* SVG paths, or unknown.

    A sampled cubic is deliberately not treated as an exact topological proof.
    """
    if any(segment[0] != "L" for segment in (*first.segments, *second.segments)):
        return None
    found = []
    for left in first.segments:
        a, b = left[1:]
        for right in second.segments:
            c, d = right[1:]
            separation = -1e-9 if include_contacts else 0.
            if (max(a[0], b[0]) <= min(c[0], d[0]) + separation
                    or max(c[0], d[0]) <= min(a[0], b[0]) + separation
                    or max(a[1], b[1]) <= min(c[1], d[1]) + separation
                    or max(c[1], d[1]) <= min(a[1], b[1]) + separation):
                continue
            r, s = b - a, d - c
            denominator = float(r[0] * s[1] - r[1] * s[0])
            if abs(denominator) < 1e-12:
                continue
            delta = c - a
            t = float((delta[0] * s[1] - delta[1] * s[0]) / denominator)
            u = float((delta[0] * r[1] - delta[1] * r[0]) / denominator)
            intersects = (-1e-9 <= t <= 1 + 1e-9 and -1e-9 <= u <= 1 + 1e-9
                          if include_contacts else
                          1e-9 < t < 1 - 1e-9 and 1e-9 < u < 1 - 1e-9)
            if intersects:
                location = a + t * r
                if not any(np.linalg.norm(location - previous) < 1e-7 for previous in found):
                    found.append(location)
    return [tuple(float(v) for v in location) for location in found]


def _new_crossings(old: list, new: list) -> list:
    return [location for location in new
            if not any(np.linalg.norm(np.asarray(location) - previous) <= .25
                       for previous in old)]


def _line_overlaps(first: ParsedPath, second: ParsedPath) -> list[tuple[tuple[float, float], tuple[float, float]]] | None:
    """Positive-length collinear overlaps of line-only paths, or unknown."""
    if any(segment[0] != "L" for segment in (*first.segments, *second.segments)):
        return None
    found = []
    same_path = first is second
    for left_index, left in enumerate(first.segments):
        a, b = left[1:]
        r = b - a
        r2 = float(r @ r)
        if r2 <= 1e-14:
            continue
        for right_index, right in enumerate(second.segments):
            if same_path and right_index <= left_index:
                continue
            c, d = right[1:]
            s = d - c
            if float(s @ s) <= 1e-14:
                continue
            cross_rs = float(r[0] * s[1] - r[1] * s[0])
            cross_ca = float(r[0] * (c[1] - a[1]) - r[1] * (c[0] - a[0]))
            scale = max(1., float(np.linalg.norm(r) * np.linalg.norm(s)))
            if abs(cross_rs) > 1e-10 * scale or abs(cross_ca) > 1e-10 * max(1., r2):
                continue
            t0, t1 = float((c - a) @ r / r2), float((d - a) @ r / r2)
            lo, hi = max(0., min(t0, t1)), min(1., max(t0, t1))
            if hi - lo <= 1e-9:
                continue
            start, end = a + lo * r, a + hi * r
            found.append((tuple(float(v) for v in start), tuple(float(v) for v in end)))
    return found


def _new_overlaps(old: list, new: list) -> list:
    """Return portions not continuously covered by historical overlaps."""
    fresh = []
    for start, end in new:
        a, b = np.asarray(start), np.asarray(end)
        direction = b - a
        length = float(np.linalg.norm(direction))
        if length <= 1e-9:
            continue
        unit = direction / length
        covered = []
        for old_start, old_end in old:
            c, d = np.asarray(old_start), np.asarray(old_end)
            cross_c = float(unit[0] * (c[1] - a[1]) - unit[1] * (c[0] - a[0]))
            cross_d = float(unit[0] * (d[1] - a[1]) - unit[1] * (d[0] - a[0]))
            if max(abs(cross_c), abs(cross_d)) > 1e-7:
                continue
            lo, hi = sorted((float((c - a) @ unit), float((d - a) @ unit)))
            lo, hi = max(0., lo), min(length, hi)
            if hi > lo:
                covered.append((lo, hi))
        reach = 0.
        for lo, hi in sorted(covered):
            if lo > reach + 1e-7:
                break
            reach = max(reach, hi)
        if reach < length - 1e-7:
            fresh.append((start, end))
    return fresh


def _bounds(path: ParsedPath | None) -> tuple[float, float, float, float] | None:
    if path is None:
        return None
    points = np.array([point for segment in path.segments for point in segment[1:]])
    return (float(points[:, 0].min()), float(points[:, 1].min()),
            float(points[:, 0].max()), float(points[:, 1].max()))


def _overlap(first: tuple | None, second: tuple | None) -> bool:
    return bool(first is not None and second is not None
                and first[0] <= second[2] + 1e-9 and second[0] <= first[2] + 1e-9
                and first[1] <= second[3] + 1e-9 and second[1] <= first[3] + 1e-9)


def _unchanged(identifier: str, d: str, status: str, reason: str,
               before: int | None = None, extra: dict | None = None) -> dict:
    return {"id": identifier, "status": status, "original_d": d, "candidate_d": d,
            "reasons": [reason], "warnings": [],
            "metrics": {"segments_before": before, "segments_after": before, **(extra or {})}}


def compact_path(path_d: str, reference_d: str, *, tolerance: float,
                 canvas_size: tuple[int, int], stroke_width: float,
                 identifier: str = "") -> dict:
    """Propose exactly one adaptive reduction of an existing SVG path.

    Returns only JSON-compatible data. `INDETERMINATE` is a candidate awaiting
    Studio's mask/Canvas evidence, not a certified accepted result.
    """
    if not isfinite(float(tolerance)) or not .05 <= tolerance <= 2.0:
        raise ValueError("tolerance must be between 0.05 and 2.0 image pixels")
    width, height = (int(canvas_size[0]), int(canvas_size[1]))
    if width <= 0 or height <= 0 or not isfinite(float(stroke_width)) or stroke_width <= 0:
        raise ValueError("invalid_canvas_or_width")
    try:
        current = parse_path(path_d)
        reference = parse_path(reference_d)
    except UnsupportedPath as error:
        return _unchanged(identifier, path_d, "INDETERMINATE", str(error))
    except (ValueError, TypeError, IndexError, OverflowError) as error:
        return _unchanged(identifier, path_d, "REJECTED", str(error))
    before = len(current.segments)
    if before < 2:
        return _unchanged(identifier, path_d, "UNCHANGED", "already_compact", before)
    if current.closed != reference.closed:
        return _unchanged(identifier, path_d, "REJECTED", "reference_closure_mismatch", before)
    try:
        points, joints = _sample_path(current.segments)
        reference_points, _ = _sample_path(reference.segments)
    except UnsupportedPath as error:
        return _unchanged(identifier, path_d, "INDETERMINATE", str(error), before)
    if (float(np.linalg.norm(points[0] - reference_points[0])) > 1e-8
            or float(np.linalg.norm(points[-1] - reference_points[-1])) > 1e-8):
        return _unchanged(identifier, path_d, "REJECTED", "reference_endpoint_mismatch", before)
    if float(np.linalg.norm(np.diff(points, axis=0), axis=1).sum()) < .15:
        return _unchanged(identifier, path_d, "UNCHANGED", "degenerate_or_tiny", before)
    protected = _protected_joints(current.segments, joints, current.closed)
    try:
        fit = fit_polyline(points, FitConfig(tolerance=tolerance), protected=protected,
                           closed=current.closed, bounds=(0, 0, width, height))
        if not fit.segments:
            return _unchanged(identifier, path_d, "REJECTED", "empty_candidate", before)
        if len(fit.segments) >= before:
            return _unchanged(identifier, path_d, "UNCHANGED", "no_segment_reduction", before,
                              {"fitted_segments": len(fit.segments)})
        candidate_d = segments_path_data(fit.segments)
        if current.explicit_close:
            candidate_d += " Z"
        candidate = parse_path(candidate_d)
        if len(candidate.segments) >= before:
            return _unchanged(identifier, path_d, "UNCHANGED", "no_segment_reduction_after_serialization", before)
        if (float(np.linalg.norm(candidate.segments[0][1] - points[0])) > 1e-8
                or float(np.linalg.norm(candidate.segments[-1][-1] - points[-1])) > 1e-8):
            return _unchanged(identifier, path_d, "REJECTED", "serialized_endpoint_changed", before)
        if candidate.closed != current.closed:
            return _unchanged(identifier, path_d, "REJECTED", "closure_changed", before)
        anchor_set = set(fit.anchors[1:-1])
        if 0 in protected:
            anchor_set.add(0)
        step = verify_geometry(points, fit.segments, tolerance=tolerance,
                               protected=sorted(anchor_set), closed=current.closed)
        cumulative = verify_geometry(reference_points, fit.segments, tolerance=tolerance,
                                     protected=([0] if 0 in protected else []), closed=current.closed)
        hard = {"endpoint", "closed_seam", "protected_anchor", "degenerate_control",
                "degenerate_tangent", "direction_reversal"}
        found_hard = sorted(hard.intersection(step.get("reasons", ())) |
                            {reason for reason in cumulative.get("reasons", ())
                             if reason in ("endpoint", "closed_seam")})
        candidate_points = _candidate_polyline(fit.segments)
        if candidate_points is not None and len(points) <= 250:
            if _self_crosses(candidate_points) and not _self_crosses(points):
                found_hard.append("new_self_crossing")
        if found_hard:
            return _unchanged(identifier, path_d, "REJECTED", ",".join(found_hard), before,
                              {"step": _json_geometry(step), "cumulative": _json_geometry(cumulative)})
        # A new pass cannot reset cumulative displacement. The fitter's
        # tolerance is the same bound for Rn and R0; overruns remain visible.
        warnings = sorted(set(step.get("reasons", ())) | set(cumulative.get("reasons", ())))
        if fit.status != "candidate":
            warnings.append(fit.reason)
        if candidate_points is None or len(points) > 250:
            warnings.append("self_topology_not_certified")
        if step.get("max_smooth_tangent_break_deg", 0) > 90:
            return _unchanged(identifier, path_d, "REJECTED", "severe_tangent_break", before,
                              {"step": _json_geometry(step), "cumulative": _json_geometry(cumulative)})
        if cumulative.get("hausdorff_upper_px", float("inf")) > tolerance:
            warnings.append("cumulative_deviation_exceeds_fit_tolerance")
        warnings.append("mask_and_neighbor_topology_not_certified")
        return {"id": identifier, "status": "INDETERMINATE", "original_d": path_d,
                "candidate_d": candidate_d, "reasons": ["awaiting_mask_evidence"],
                "warnings": sorted(set(warnings)),
                "metrics": {"segments_before": before, "segments_after": len(candidate.segments),
                            "nodes_before": before + 1, "nodes_after": len(candidate.segments) + 1,
                            "L_before": sum(s[0] == "L" for s in current.segments),
                            "C_before": sum(s[0] == "C" for s in current.segments),
                            "L_after": sum(s[0] == "L" for s in candidate.segments),
                            "C_after": sum(s[0] == "C" for s in candidate.segments),
                            "sample_count_current": len(points),
                            "sample_count_reference": len(reference_points),
                            "protected_joints": len(protected),
                            "step": _json_geometry(step), "cumulative": _json_geometry(cumulative)}}
    except (ValueError, TypeError, ArithmeticError, FloatingPointError, OverflowError) as error:
        return _unchanged(identifier, path_d, "REJECTED", f"fit_error:{type(error).__name__}", before)


def compact_paths(request: Mapping[str, Any]) -> dict:
    """Batch one pass over selected paths; no mutation or recursive passes.

    JSON input: {paths:[{id,d,reference_d,stroke_width}], tolerance,
    canvas_size:[width,height], context_paths:[{id,d}], context_complete:bool}.
    Exact line-line neighbor crossings are blocked; curves remain uncertified.
    The mask is deliberately handled by Studio's
    official Canvas renderer after these candidates have been proposed.
    """
    started = perf_counter()
    paths = request.get("paths")
    if not isinstance(paths, list):
        raise ValueError("paths must be a list")
    tolerance = float(request.get("tolerance", .6))
    canvas_size = request.get("canvas_size")
    if not isinstance(canvas_size, (list, tuple)) or len(canvas_size) != 2:
        raise ValueError("canvas_size must contain width and height")
    ids = [row.get("id") for row in paths]
    if any(not isinstance(identifier, str) or not identifier for identifier in ids) or len(set(ids)) != len(ids):
        raise ValueError("path IDs must be unique nonempty strings")
    rows = []
    for row in paths:
        if not isinstance(row.get("d"), str) or not isinstance(row.get("reference_d"), str):
            raise ValueError("each path needs d and reference_d strings")
        rows.append(compact_path(row["d"], row["reference_d"], tolerance=tolerance,
                                 canvas_size=canvas_size, stroke_width=float(row["stroke_width"]),
                                 identifier=row["id"]))
    context = request.get("context_paths", [])
    if not isinstance(context, list):
        raise ValueError("context_paths must be a list")
    context_ids = [item.get("id") for item in context]
    if (any(not isinstance(item, str) or not item for item in context_ids)
            or len(set(context_ids)) != len(context_ids)
            or set(context_ids).intersection(ids)):
        raise ValueError("context IDs must be unique and separate from selected paths")
    for item in context:
        if not isinstance(item.get("d"), str):
            raise ValueError("each context path needs d")
    by_id = {row["id"]: row for row in rows}
    all_current = {row["id"]: row["d"] for row in paths}
    all_current.update({item["id"]: item["d"] for item in context})
    selected = set(ids)
    cached: dict[str, ParsedPath | None] = {}
    cached_bounds: dict[str, tuple | None] = {}
    def parsed(d: str) -> ParsedPath | None:
        if d not in cached:
            try:
                cached[d] = parse_path(d)
            except (ValueError, TypeError, IndexError, OverflowError):
                cached[d] = None
        return cached[d]
    def bounds(d: str) -> tuple | None:
        if d not in cached_bounds:
            cached_bounds[d] = _bounds(parsed(d))
        return cached_bounds[d]
    fully_known = bool(request.get("context_complete", False))
    all_ids = list(all_current)
    order = {identifier: index for index, identifier in enumerate(all_ids)}
    for left_id in ids:
        for right_id in all_ids:
            if right_id == left_id or (right_id in selected and order[right_id] < order[left_id]):
                continue
            left_row, right_row = by_id.get(left_id), by_id.get(right_id)
            if not any(row is not None and row["candidate_d"] != row["original_d"]
                       for row in (left_row, right_row)):
                continue
            left_new_d = left_row["candidate_d"] if left_row is not None else all_current[left_id]
            right_new_d = right_row["candidate_d"] if right_row is not None else all_current[right_id]
            affected = [row for row in (left_row, right_row)
                        if row is not None and row["candidate_d"] != row["original_d"]]
            left_bounds, right_bounds = bounds(left_new_d), bounds(right_new_d)
            if left_bounds is None or right_bounds is None:
                for row in affected:
                    row["warnings"].append("neighbor_geometry_unparseable")
                fully_known = False
                continue
            if not _overlap(left_bounds, right_bounds):
                continue
            left_old, right_old = parsed(all_current[left_id]), parsed(all_current[right_id])
            left_new, right_new = parsed(left_new_d), parsed(right_new_d)
            old_cross = _line_crossings(left_old, right_old, include_contacts=True) if left_old and right_old else None
            new_cross = _line_crossings(left_new, right_new) if left_new and right_new else None
            old_overlap = _line_overlaps(left_old, right_old) if left_old and right_old else None
            new_overlap = _line_overlaps(left_new, right_new) if left_new and right_new else None
            if old_cross is None or new_cross is None or old_overlap is None or new_overlap is None:
                for row in affected:
                    if "neighbor_topology_not_certified" not in row["warnings"]:
                        row["warnings"].append("neighbor_topology_not_certified")
                fully_known = False
                continue
            fresh = _new_crossings(old_cross, new_cross)
            fresh_overlap = _new_overlaps(old_overlap, new_overlap)
            for row in affected:
                row["metrics"]["neighbor_exact_pairs_checked"] = row["metrics"].get("neighbor_exact_pairs_checked", 0) + 1
                row["metrics"]["new_neighbor_crossings_exact"] = row["metrics"].get("new_neighbor_crossings_exact", 0) + len(fresh)
                row["metrics"]["new_neighbor_overlaps_exact"] = row["metrics"].get("new_neighbor_overlaps_exact", 0) + len(fresh_overlap)
                if fresh or fresh_overlap:
                    row["status"] = "REJECTED"
                    row["candidate_d"] = row["original_d"]
                    row["reasons"] = (["new_neighbor_intersection"] if fresh else []) + (["new_neighbor_overlap"] if fresh_overlap else [])
                    row["metrics"]["segments_after"] = row["metrics"]["segments_before"]
                    row["metrics"]["nodes_after"] = row["metrics"]["nodes_before"]
                    row["metrics"]["new_neighbor_intersection_locations"] = [list(v) for v in fresh]
                    row["metrics"]["new_neighbor_overlap_spans"] = [[list(a), list(b)] for a, b in fresh_overlap]
    for row in rows:
        if row["status"] == "INDETERMINATE" and row["candidate_d"] != row["original_d"]:
            if fully_known and "neighbor_topology_not_certified" not in row["warnings"]:
                row["warnings"] = [warning for warning in row["warnings"]
                                   if warning != "mask_and_neighbor_topology_not_certified"]
                row["warnings"].append("mask_raster_pending")
            else:
                row["warnings"] = [warning for warning in row["warnings"]
                                   if warning != "mask_and_neighbor_topology_not_certified"]
                row["warnings"].extend(("mask_raster_pending", "neighbor_topology_not_certified"))
            row["warnings"] = sorted(set(row["warnings"]))
    statuses = Counter(row["status"] for row in rows)
    before = sum(row["metrics"].get("segments_before") or 0 for row in rows)
    proposed = sum(row["metrics"].get("segments_after") or 0 for row in rows)
    return {"paths": rows, "stats": {"selected_paths": len(rows),
                                      "statuses": dict(statuses),
                                      "segments_before": before,
                                      "segments_proposed": proposed,
                                      "segment_reduction_proposed": before - proposed,
                                      "tolerance_px": tolerance,
                                      "elapsed_ms": round((perf_counter() - started) * 1000, 3),
                                      "raster_validation": "pending_studio_canvas"}}


def verify_compaction_subset(request: Mapping[str, Any]) -> dict:
    """Recheck a proposed subset against the current document before commit.

    This is deliberately separate from fitting: it never changes the proposed
    geometry, starts another pass, or treats a sampled curve crossing as proof.
    PASS covers structural checks only; Studio still owns mask/color evidence.
    """
    current_rows = request.get("current_paths")
    candidate_rows = request.get("candidate_paths")
    canvas_size = request.get("canvas_size")
    if not isinstance(current_rows, list) or not isinstance(candidate_rows, list):
        raise ValueError("current_paths and candidate_paths must be lists")
    if not isinstance(canvas_size, (list, tuple)) or len(canvas_size) != 2:
        raise ValueError("canvas_size must contain width and height")
    width, height = (int(canvas_size[0]), int(canvas_size[1]))
    if width <= 0 or height <= 0:
        raise ValueError("invalid_canvas_size")
    current = {row.get("id"): row.get("d") for row in current_rows}
    candidate = {row.get("id"): row.get("d") for row in candidate_rows}
    if (len(current) != len(current_rows) or len(candidate) != len(candidate_rows)
            or any(not isinstance(identifier, str) or not identifier for identifier in (*current, *candidate))
            or any(not isinstance(d, str) for d in (*current.values(), *candidate.values()))):
        raise ValueError("invalid_or_duplicate_path_records")
    if not set(candidate).issubset(current):
        raise ValueError("candidate IDs must be a subset of current IDs")
    changed = {identifier for identifier, d in candidate.items() if d != current[identifier]}
    blocked: list[str] = []
    uncertain: list[str] = []
    new_intersections: list[dict] = []
    cache: dict[str, ParsedPath | None] = {}
    def parsed(d: str) -> ParsedPath | None:
        if d not in cache:
            try:
                cache[d] = parse_path(d)
            except (ValueError, TypeError, IndexError, OverflowError):
                cache[d] = None
        return cache[d]
    for identifier in changed:
        before, after = parsed(current[identifier]), parsed(candidate[identifier])
        if after is None:
            blocked.append(f"{identifier}:invalid_candidate_path")
            continue
        if before is None:
            uncertain.append(f"{identifier}:current_geometry_unparseable")
            continue
        if len(after.segments) > len(before.segments):
            blocked.append(f"{identifier}:segment_increase")
        if before.closed != after.closed or before.explicit_close != after.explicit_close:
            blocked.append(f"{identifier}:closure_changed")
        if (np.linalg.norm(before.segments[0][1] - after.segments[0][1]) > 1e-8
                or np.linalg.norm(before.segments[-1][-1] - after.segments[-1][-1]) > 1e-8):
            blocked.append(f"{identifier}:endpoint_changed")
        bbox = _bounds(after)
        if bbox is None or bbox[0] < -1e-8 or bbox[1] < -1e-8 or bbox[2] > width + 1e-8 or bbox[3] > height + 1e-8:
            blocked.append(f"{identifier}:outside_canvas")
        old_self = _line_crossings(before, before, include_contacts=True)
        new_self = _line_crossings(after, after)
        old_self_overlap = _line_overlaps(before, before)
        new_self_overlap = _line_overlaps(after, after)
        if new_self is None or new_self_overlap is None:
            uncertain.append(f"{identifier}:self_topology_not_certified")
        elif old_self is None or old_self_overlap is None:
            if new_self or new_self_overlap:
                uncertain.append(f"{identifier}:self_topology_reference_unknown")
        else:
            fresh = _new_crossings(old_self, new_self)
            fresh_overlap = _new_overlaps(old_self_overlap, new_self_overlap)
            if fresh:
                blocked.append(f"{identifier}:new_self_intersection")
                new_intersections.extend({"a": identifier, "b": identifier, "at": list(point)}
                                         for point in fresh)
            if fresh_overlap:
                blocked.append(f"{identifier}:new_self_overlap")
                new_intersections.extend({"a": identifier, "b": identifier,
                                          "kind": "overlap", "span": [list(a), list(b)],
                                          "at": list((np.asarray(a) + b) / 2)}
                                         for a, b in fresh_overlap)
    identifiers = list(current)
    order = {identifier: index for index, identifier in enumerate(identifiers)}
    exact_pairs = 0
    for left_id in changed:
        left_old = parsed(current[left_id])
        left_new = parsed(candidate[left_id])
        if left_new is None:
            continue
        for right_id in identifiers:
            if right_id == left_id or (right_id in changed and order[right_id] < order[left_id]):
                continue
            right_d = candidate.get(right_id, current[right_id])
            right_new = parsed(right_d)
            if right_new is None:
                uncertain.append(f"{left_id}/{right_id}:neighbor_geometry_unparseable")
                continue
            if not _overlap(_bounds(left_new), _bounds(right_new)):
                continue
            right_old = parsed(current[right_id])
            new_cross = _line_crossings(left_new, right_new) if right_new else None
            new_overlap = _line_overlaps(left_new, right_new) if right_new else None
            if new_cross is None or new_overlap is None:
                uncertain.append(f"{left_id}/{right_id}:neighbor_topology_not_certified")
                continue
            exact_pairs += 1
            if not new_cross and not new_overlap:
                continue
            old_cross = _line_crossings(left_old, right_old, include_contacts=True) if left_old and right_old else None
            old_overlap = _line_overlaps(left_old, right_old) if left_old and right_old else None
            if old_cross is None or old_overlap is None:
                uncertain.append(f"{left_id}/{right_id}:neighbor_reference_unknown")
                continue
            fresh = _new_crossings(old_cross, new_cross)
            fresh_overlap = _new_overlaps(old_overlap, new_overlap)
            if fresh:
                blocked.append(f"{left_id}/{right_id}:new_neighbor_intersection")
                new_intersections.extend({"a": left_id, "b": right_id, "at": list(point)}
                                         for point in fresh)
            if fresh_overlap:
                blocked.append(f"{left_id}/{right_id}:new_neighbor_overlap")
                new_intersections.extend({"a": left_id, "b": right_id,
                                          "kind": "overlap", "span": [list(a), list(b)],
                                          "at": list((np.asarray(a) + b) / 2)}
                                         for a, b in fresh_overlap)
    blocked = sorted(set(blocked))
    uncertain = sorted(set(uncertain))
    status = "BLOCKED" if blocked else "INDETERMINATE" if uncertain else "PASS"
    return {"status": status, "blocked": bool(blocked), "indeterminate": bool(uncertain),
            "reasons": blocked, "warnings": uncertain,
            "metrics": {"current_paths": len(current), "candidate_paths": len(candidate),
                        "changed_paths": len(changed), "exact_neighbor_pairs_checked": exact_pairs,
                        "new_intersections_exact": new_intersections,
                        "scope": "structural_only_mask_and_color_evaluated_by_studio"}}
