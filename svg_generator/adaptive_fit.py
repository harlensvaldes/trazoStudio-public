"""Experimental, deterministic adaptive fitting of a complete centreline polyline.

This module does not participate in the default serializer.  It implements the
chord-length / constrained least-squares / split principles described by
Schneider (Graphics Gems, 1990), independently; no third-party fitting code.
"""

from dataclasses import dataclass
from math import acos, degrees, isfinite

import numpy as np

from .geometry import number


@dataclass(frozen=True)
class FitConfig:
    tolerance: float = 0.6
    corner_angle_deg: float = 55.0
    tangent_window: int = 4
    max_tangent_break_deg: float = 12.0
    min_control_ratio: float = 0.02
    max_control_ratio: float = 1.5
    min_segment_length: float = 0.15
    max_depth: int = 16


@dataclass(frozen=True)
class FitResult:
    segments: tuple
    anchors: tuple
    status: str
    reason: str


def _norm(v):
    n = float(np.linalg.norm(v))
    return v / n if n > 1e-12 else np.zeros(2)


def _angle(a, b):
    if np.linalg.norm(a) < 1e-12 or np.linalg.norm(b) < 1e-12:
        return 0.0
    return degrees(acos(float(np.clip(_norm(a) @ _norm(b), -1, 1))))


def _corner_indices(p, config):
    """Flag persistent turns; a one-pixel wiggle alone is not an anchor."""
    result = set()
    w = max(2, config.tangent_window)
    for i in range(w, len(p) - w):
        before, after = p[i] - p[i-w], p[i+w] - p[i]
        if min(np.linalg.norm(before), np.linalg.norm(after)) < w * .2:
            continue
        if _angle(before, after) >= config.corner_angle_deg:
            result.add(i)
    # Collapse a cluster to its sharpest member, preserving a single point.
    groups = []
    for i in sorted(result):
        if not groups or i > groups[-1][-1] + 1:
            groups.append([i])
        else:
            groups[-1].append(i)
    return {max(g, key=lambda i: _angle(p[i]-p[i-w], p[i+w]-p[i])) for g in groups}


def _tangent(p, i, side, window):
    j = min(len(p)-1, i+window) if side == "out" else max(0, i-window)
    return _norm(p[j]-p[i] if side == "out" else p[i]-p[j])


def _cubic(seg, t):
    _, a, b, c, d = seg
    s = 1-t
    return s**3*a + 3*s*s*t*b + 3*s*t*t*c + t**3*d


def _line_error(p):
    v = p[-1]-p[0]
    den = float(v@v)
    if den < 1e-12:
        return float(np.max(np.linalg.norm(p-p[0], axis=1)))
    t = np.clip(((p-p[0])@v)/den, 0, 1)
    return float(np.max(np.linalg.norm(p-(p[0]+t[:,None]*v), axis=1)))


def _candidate(p, left, right, config):
    if min(np.linalg.norm(left),np.linalg.norm(right)) < .999:
        return None, len(p)//2, float("inf")
    distances = np.r_[0., np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    if distances[-1] < config.min_segment_length:
        return None, 0, float("inf")
    u = distances / distances[-1]
    a, d = p[0], p[-1]
    chord = float(np.linalg.norm(d-a))
    if chord < config.min_segment_length:
        return None, len(p)//2, float("inf")
    for iteration in range(2):
        s = 1-u
        alpha = (3*s*s*u)[:,None]*left
        beta = (-3*s*u*u)[:,None]*right
        baseline = (s**3 + 3*s*s*u)[:,None]*a + (u**3 + 3*s*u*u)[:,None]*d
        # Solve the two scalar handle lengths in a directionally constrained LS.
        aa = float(np.sum(alpha*alpha)); ab = float(np.sum(alpha*beta)); bb = float(np.sum(beta*beta))
        rhs = p-baseline
        ra = float(np.sum(alpha*rhs)); rb = float(np.sum(beta*rhs))
        det = aa*bb-ab*ab
        if det <= 1e-12:
            h1 = h2 = chord/3
        else:
            h1, h2 = (ra*bb-rb*ab)/det, (rb*aa-ra*ab)/det
        if not (isfinite(h1) and isfinite(h2)) or min(h1,h2) < config.min_control_ratio*chord or max(h1,h2) > config.max_control_ratio*chord:
            return None, len(p)//2, float("inf")
        seg = ("C", a, a+h1*left, d-h2*right, d)
        samples = np.array([_cubic(seg, t) for t in u])
        errors = np.linalg.norm(samples-p, axis=1)
        pivot = int(np.argmax(errors[1:-1]))+1 if len(p)>2 else 1
        if iteration == 0 and len(p)>3:
            # One safeguarded Newton step per interior chord parameter.
            t = u[1:-1]; q=samples[1:-1]; v=p[1:-1]
            deriv = 3*((1-t)**2)[:,None]*(seg[2]-a)+6*((1-t)*t)[:,None]*(seg[3]-seg[2])+3*(t*t)[:,None]*(d-seg[3])
            second = 6*(1-t)[:,None]*(seg[3]-2*seg[2]+a)+6*t[:,None]*(d-2*seg[3]+seg[2])
            numerator=np.sum((q-v)*deriv,axis=1)
            denominator=np.sum(deriv*deriv+(q-v)*second,axis=1)
            new=t-np.divide(numerator,denominator,out=np.zeros_like(t),where=np.abs(denominator)>1e-10)
            if np.all(np.diff(new)>0) and np.all(new>0) and np.all(new<1):
                u[1:-1]=new
    return seg, pivot, float(np.max(errors))


def _reverse_or_loop(seg, chord):
    # Dense derivative and displacement checks prevent backward loops.
    a, d = seg[1], seg[-1]
    axis = _norm(d-a)
    previous=a
    for t in np.linspace(.05, 1, 20):
        q=_cubic(seg,float(t))
        if float((q-previous)@axis) < -max(.002, chord*.002):
            return True
        previous=q
    return False


def fit_polyline(points, config=FitConfig(), *, protected=(), closed=False, bounds=None):
    """Fit full subpixel samples; protected indices identify externally known features.

    Unknown joins/crossings must be supplied by the caller or rejected by the
    external verifier.  Returns unchanged when all proposals fail.
    """
    p=np.asarray(points,dtype=float)
    if p.ndim!=2 or p.shape[1]!=2 or len(p)<2 or not np.isfinite(p).all():
        raise ValueError("Expected at least two finite XY points")
    if config.tolerance<=0 or config.max_depth<1:
        raise ValueError("Invalid fit configuration")
    anchors={0,len(p)-1,*_corner_indices(p,config),*(int(i) for i in protected)}
    if any(i<0 or i>=len(p) for i in anchors):
        raise ValueError("Protected index outside polyline")
    if closed:
        if not np.allclose(p[0],p[-1],atol=1e-9):
            raise ValueError("Closed path must repeat its start point")
        # Quarter-arc seams ensure no collapsed loop; the caller can add more.
        cumulative=np.r_[0.,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))]
        for fraction in (.25,.5,.75):
            anchors.add(int(np.argmin(np.abs(cumulative-fraction*cumulative[-1]))))
    ordered=sorted(anchors)
    segments=[]
    def recurse(i,j,depth):
        part=p[i:j+1]
        direct=("L",p[i],p[j])
        line_error=_line_error(part)
        chord=p[j]-p[i]
        line_tangents_ok=(_angle(chord,_tangent(p,i,"out",config.tangent_window))<=config.max_tangent_break_deg
                          and _angle(chord,_tangent(p,j,"in",config.tangent_window))<=config.max_tangent_break_deg)
        if len(part)<3 or (line_error<=config.tolerance*.5 and line_tangents_ok):
            return [direct] if line_error<=config.tolerance else [("L",part[k],part[k+1]) for k in range(len(part)-1)]
        # At a smooth split both halves use the same tangent computed from the
        # complete source. At protected corners each side gets its own tangent.
        left=_tangent(p,i,"out",config.tangent_window)
        right=_tangent(p,j,"in",config.tangent_window)
        if i not in anchors:
            left=_norm(_tangent(p,i,"in",config.tangent_window)+left)
        if j not in anchors:
            right=_norm(right+_tangent(p,j,"out",config.tangent_window))
        seg,pivot,error=_candidate(part,left,right,config)
        good=seg is not None and error<=config.tolerance and not _reverse_or_loop(seg,float(np.linalg.norm(p[j]-p[i])))
        if good and bounds is not None:
            x0,y0,x1,y1=bounds
            good=all(x0<=q[0]<=x1 and y0<=q[1]<=y1 for q in seg[2:4])
        if good:
            return [seg]
        if depth>=config.max_depth or j-i<=2:
            return [("L",part[k],part[k+1]) for k in range(len(part)-1)]
        pivot=i+max(1,min(j-i-1,pivot))
        return recurse(i,pivot,depth+1)+recurse(pivot,j,depth+1)
    for i,j in zip(ordered,ordered[1:]):
        if j>i:
            segments.extend(recurse(i,j,0))
    # Globally preserve G1 at every smooth split. A failure is an unchanged
    # result, never silently accepted just because local distances are small.
    for index,(a,b) in enumerate(zip(segments,segments[1:])):
        if any(np.linalg.norm(a[-1]-p[k])<1e-9 for k in ordered[1:-1]):
            continue
        va=a[-1]-a[-2] if a[0]=="C" else a[-1]-a[1]
        vb=b[2]-b[1] if b[0]=="C" else b[-1]-b[1]
        if _angle(va,vb)>config.max_tangent_break_deg:
            return FitResult(tuple(segments),tuple(ordered),"rejected",f"artificial_tangent_break:{_angle(va,vb):.2f}deg:join{index}")
    return FitResult(tuple(segments),tuple(ordered),"candidate","fitted")


def segments_path_data(segments):
    if not segments:
        raise ValueError("Empty segment sequence")
    pair=lambda p:f"{number(p[0])} {number(p[1])}"
    commands=["M "+pair(segments[0][1])]
    for seg in segments:
        commands.append("L "+pair(seg[-1]) if seg[0]=="L" else "C "+" ".join(pair(q) for q in seg[2:]))
    return " ".join(commands)
