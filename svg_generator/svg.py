"""Export a self-contained, static basic-stroke SVG."""

from time import perf_counter

from .adaptive_integration import adaptive_path, summarize
from .geometry import number, path_data


def serialize(strokes, width, height, tolerance, *, vector_algorithm="classic", adaptive_tolerance=0.6, diagnostics=None):
    started = perf_counter()
    rows = []
    lines = [f'<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="{width}px" height="{height}px" viewBox="0 0 {width} {height}">']
    for stroke in strokes:
        radius = stroke.width / 2
        decision, reasons, metrics = "conserved", [], {}
        if stroke.circle is not None:
            cx,cy,r = stroke.circle
            # Exact circular arcs: positive-length basic strokes, no fill.
            pair = lambda x,y: f"{x:.9g} {y:.9g}"
            data = (f"M {pair(cx+r,cy)} A {r:.9g} {r:.9g} 0 1 0 {pair(cx-r,cy)} "
                    f"A {r:.9g} {r:.9g} 0 1 0 {pair(cx+r,cy)} Z")
            if vector_algorithm == "adaptive_bezier":
                reasons = ["exact_circle_preserved"]
        elif vector_algorithm == "adaptive_bezier":
            data, decision, reasons, metrics = adaptive_path(stroke, width, height, tolerance, adaptive_tolerance)
        else:
            data = path_data(stroke.points, tolerance, (radius, radius, width - radius, height - radius))
        serialized_width = f"{stroke.width:.9g}" if stroke.circle is not None else number(stroke.width)
        role = ' data-outline="outer"' if stroke.outer else ''
        lines.append(f'  <path id="{stroke.identifier}"{role} d="{data}" fill="none" stroke="{stroke.color}" stroke-width="{serialized_width}" stroke-linecap="round" stroke-linejoin="round"/>')
        if diagnostics is not None:
            tokens = data.split()
            rows.append({"id": stroke.identifier, "decision": decision, "reasons": reasons,
                         "L": tokens.count("L"), "C": tokens.count("C"), "A": tokens.count("A"),
                         "length_px": metrics.get("candidate_length_sampled_px", stroke.length) if decision == "adapted" else stroke.length})
    lines.append("</svg>")
    svg = "\n".join(lines) + "\n"
    if diagnostics is not None:
        diagnostics.update(summarize(rows, vector_algorithm, adaptive_tolerance, len(svg.encode("utf-8")),
                                     (perf_counter() - started) * 1000))
    return svg
