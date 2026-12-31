"""Conservative advisory for broad regions in the official raw ink selection.

This never reclassifies color or mutates a mask. Thick intentional ink and
filled regions are geometrically ambiguous. Sampling bounds analysis memory.
"""
from math import ceil, floor

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, find_objects, label

MAX_EDGE = 640
MAX_REGIONS = 12


def broad_ink_risk(prepared):
    """Return deterministic approximate bounding boxes in original pixels."""
    width, height = prepared.width, prepared.height
    scale = min(1., MAX_EDGE / max(width, height))
    sw, sh = max(1, round(width * scale)), max(1, round(height * scale))
    radius = max(3, ceil(min(sw, sh) * .012))
    minimum = max(12, ceil(sw * sh * .00015))
    result = {"version": 1, "scope": "detector_original", "ink_mode": prepared.ink_mode,
              "threshold_used": None if prepared.ink_mode == "magenta" else prepared.threshold,
              "width": width, "height": height, "sample_width": sw, "sample_height": sh,
              "core_radius": radius, "minimum_core_pixels": minimum, "status": "clear",
              "region_count": 0, "regions": [], "artistic_validation": "NOT_VERIFIED"}
    if min(sw, sh) < 2 * radius + 1:
        result["status"] = "insufficient_scale"
        return result
    if not prepared.mask.any():
        return result
    # BOX integrates area (rather than nearest-neighbor thickening thin ink).
    # Require >=85% selected area in a cell, so hatching/grid does not readily
    # merge into a solid block. Analysis is bounded to 640 pixels per edge.
    if (sw, sh) == (width, height):
        dense = prepared.mask
    else:
        raster = Image.fromarray(prepared.mask).convert("L")
        dense = np.asarray(raster.resize((sw, sh), Image.Resampling.BOX)) >= 217
    distance = distance_transform_edt(np.pad(dense, 1, constant_values=False))[1:-1, 1:-1]
    core = distance >= radius
    components, n = label(core)
    if not n:
        return result
    counts = np.bincount(components.ravel())
    regions = []
    for i, box in enumerate(find_objects(components), 1):
        if box is None or counts[i] < minimum:
            continue
        ys, xs = box
        # Expand by one core radius to mark a surrounding source region, not
        # a claim of exact fill boundary. Both edges are clamped to source.
        x0 = floor(max(0, xs.start - radius) * width / sw)
        y0 = floor(max(0, ys.start - radius) * height / sh)
        x1 = ceil(min(sw, xs.stop + radius) * width / sw)
        y1 = ceil(min(sh, ys.stop + radius) * height / sh)
        regions.append({"x": x0, "y": y0, "width": x1 - x0, "height": y1 - y0,
                        "core_pixels": int(counts[i])})
    regions.sort(key=lambda r: (-r["core_pixels"], r["y"], r["x"], r["width"], r["height"]))
    result.update(status="review" if regions else "clear", region_count=len(regions), regions=regions[:MAX_REGIONS])
    return result
