"""Experimental adaptive path selection with structural fallback to classic."""

from collections import Counter

import numpy as np

from .adaptive_fit import FitConfig, fit_polyline, segments_path_data
from .adaptive_verify import verify_geometry
from .geometry import path_data


def _cross(a, b, c):
    return float((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))


def _self_crosses(points):
    """Detect clear proper crossings in a bounded polyline; None means unknown."""
    if len(points) > 250:
        return None
    for i in range(len(points) - 1):
        a, b = points[i:i + 2]
        for j in range(i + 2, len(points) - 1):
            if i == 0 and j == len(points) - 2 and np.linalg.norm(points[0] - points[-1]) < 1e-8:
                continue
            c, d = points[j:j + 2]
            if max(a[0], b[0]) < min(c[0], d[0]) or max(c[0], d[0]) < min(a[0], b[0]):
                continue
            if max(a[1], b[1]) < min(c[1], d[1]) or max(c[1], d[1]) < min(a[1], b[1]):
                continue
            x1, x2 = _cross(a, b, c), _cross(a, b, d)
            y1, y2 = _cross(c, d, a), _cross(c, d, b)
            if x1 * x2 < -1e-8 and y1 * y2 < -1e-8:
                return True
    return False


def _candidate_polyline(segments):
    samples = []
    for segment in segments:
        if segment[0] == "L":
            a, b = segment[1:]
            n = max(1, int(np.ceil(np.linalg.norm(b - a))))
            chunk = a[None, :] + np.linspace(0, 1, n + 1)[:, None] * (b - a)
        else:
            _, a, b, c, d = segment
            n = max(8, int(np.ceil(3 * max(np.linalg.norm(b - a), np.linalg.norm(c - b), np.linalg.norm(d - c)))))
            t = np.linspace(0, 1, n + 1)[:, None]
            chunk = (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d
        samples.extend(chunk if not samples else chunk[1:])
        if len(samples) > 250:
            return None
    return np.asarray(samples)


def adaptive_path(stroke, width, height, classic_tolerance, adaptive_tolerance):
    """Return (d, decision, reasons, metrics) for one original subpixel chain."""
    radius = stroke.width / 2
    bounds = (radius, radius, width - radius, height - radius)
    classic = path_data(stroke.points, classic_tolerance, bounds)
    if len(stroke.points) < 3 or stroke.circle is not None:
        return classic, "conserved", ["already_compact"], {}
    try:
        raw = np.asarray(stroke.points, dtype=float)
        fit = fit_polyline(raw, FitConfig(tolerance=adaptive_tolerance), closed=stroke.closed, bounds=bounds)
        if not fit.segments:
            return classic, "fallback", ["empty_candidate"], {}
        candidate = segments_path_data(fit.segments)
        all_coords = [p for segment in fit.segments for p in segment[1:]]
        if not all(np.isfinite(p).all() for p in all_coords):
            return classic, "fallback", ["non_finite"], {}
        if (np.linalg.norm(fit.segments[0][1] - raw[0]) > 1e-8
                or np.linalg.norm(fit.segments[-1][-1] - raw[-1]) > 1e-8):
            return classic, "fallback", ["endpoint"], {}
        if stroke.closed and np.linalg.norm(fit.segments[0][1] - fit.segments[-1][-1]) > 1e-8:
            return classic, "fallback", ["closed_seam"], {}
        if candidate == classic or (candidate.count(" L ") + candidate.count(" C ") >= classic.count(" L ") + classic.count(" C ") and len(candidate) >= len(classic)):
            return classic, "conserved", ["no_compaction_benefit"], {}
        geometry = verify_geometry(raw, fit.segments, tolerance=adaptive_tolerance,
                                   protected=fit.anchors[1:-1], closed=stroke.closed)
        reasons = geometry["reasons"]
        hard = {"empty_candidate", "endpoint", "closed_seam", "protected_anchor", "degenerate_control", "degenerate_tangent", "direction_reversal"}
        if hard.intersection(reasons):
            return classic, "fallback", sorted(hard.intersection(reasons)), geometry
        if (geometry.get("hausdorff_upper_px", 0) > max(2.0, 3 * adaptive_tolerance, stroke.width)
                or geometry.get("max_smooth_tangent_break_deg", 0) > 90
                or (geometry.get("source_length_px", 0) > 0 and abs(geometry.get("candidate_length_sampled_px", 0) / geometry["source_length_px"] - 1) > .25)):
            return classic, "fallback", ["severe_geometry_change"], geometry
        candidate_points = _candidate_polyline(fit.segments)
        source_points = raw if len(raw) <= 250 else None
        if candidate_points is not None and source_points is not None and _self_crosses(candidate_points) and not _self_crosses(source_points):
            return classic, "fallback", ["new_self_crossing"], geometry
        if candidate_points is None or source_points is None:
            reasons = [*reasons, "self_topology_not_certified"]
        if fit.status != "candidate":
            reasons = [*reasons, fit.reason]
        return candidate, "adapted", sorted(set(reasons)), geometry
    except (ValueError, ArithmeticError, FloatingPointError, TypeError) as error:
        return classic, "fallback", [f"fit_error:{type(error).__name__}"], {}


def summarize(rows, algorithm, tolerance, svg_bytes, elapsed_ms):
    counts = Counter(row["decision"] for row in rows)
    warning_counts = Counter(reason for row in rows for reason in row["reasons"] if row["decision"] == "adapted")
    fallback_counts = Counter(reason for row in rows for reason in row["reasons"] if row["decision"] == "fallback")
    total_l = sum(row["L"] for row in rows)
    total_c = sum(row["C"] for row in rows)
    total_a = sum(row["A"] for row in rows)
    return {
        "algorithm": algorithm, "adaptive_tolerance_px": tolerance if algorithm == "adaptive_bezier" else None,
        "path_count": len(rows), "node_count": len(rows) + total_l + total_c + total_a,
        "segment_count": total_l + total_c + total_a, "L": total_l, "C": total_c, "A": total_a,
        "svg_bytes": svg_bytes, "geometry_construction_ms": round(elapsed_ms, 3),
        "drawn_length_estimate_px": round(sum(row["length_px"] for row in rows), 3),
        "adapted": counts["adapted"], "conserved": counts["conserved"], "fallbacks": counts["fallback"],
        "fallback_reasons": dict(fallback_counts), "warning_counts": dict(warning_counts),
        "paths": [row for row in rows if row["decision"] == "fallback" or row["reasons"]],
    }
