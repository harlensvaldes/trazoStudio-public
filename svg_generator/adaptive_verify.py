"""Independent geometric gate for experimental adaptive centreline candidates."""

from math import ceil, hypot

import numpy as np
from scipy.spatial import cKDTree


def _curve(s, t):
    _, a, b, c, d = s
    u=1-t
    return u**3*a+3*u*u*t*b+3*u*t*t*c+t**3*d


def _sample(segments, spacing):
    chunks=[]
    largest_gap=0.
    for seg in segments:
        if seg[0]=="L":
            a,b=seg[1:]
            length=float(np.linalg.norm(b-a))
            n=max(1,ceil(length/spacing))
            samples=a[None,:]+np.linspace(0,1,n+1)[:,None]*(b-a)
            gap=length/n
        else:
            edges=[float(np.linalg.norm(b-a)) for a,b in zip(seg[1:-1],seg[2:])]
            # |B'(t)| <= 3 max control-edge length; hence an interval of 1/n
            # has arc length <= 3 max_edge/n. This bounds unsampled portions.
            n=max(8,ceil(3*max(edges)/spacing))
            samples=np.array([_curve(seg,float(t)) for t in np.linspace(0,1,n+1)])
            gap=3*max(edges)/n
        chunks.append(samples if not chunks else samples[1:])
        largest_gap=max(largest_gap,gap)
    return np.concatenate(chunks),largest_gap


def verify_geometry(points, segments, *, tolerance=.6, protected=(), closed=False, max_length_change=.05, max_tangent_break_deg=12.):
    """Return a conservative sampled Hausdorff upper bound and invariant checks.

    Sample nearest-neighbour distances are upper bounds for distances to the
    *continuous* opposite curve. The additional half-step bound covers points
    between query samples. This is conservative, not an exact Hausdorff value.
    """
    raw=np.asarray(points,dtype=float)
    if not segments:
        return {"status":"rejected","reasons":["empty_candidate"]}
    target,gap=_sample(segments,.1)
    source,source_gap=_sample(tuple(("L",a,b) for a,b in zip(raw,raw[1:])),.1)
    forward=float(cKDTree(target).query(source)[0].max())+source_gap/2
    reverse=float(cKDTree(source).query(target)[0].max())+gap/2
    hausdorff_upper=max(forward,reverse)
    original_length=float(np.linalg.norm(np.diff(raw,axis=0),axis=1).sum())
    candidate_length=float(np.linalg.norm(np.diff(target,axis=0),axis=1).sum())
    endpoint_error=max(float(np.linalg.norm(raw[0]-segments[0][1])),float(np.linalg.norm(raw[-1]-segments[-1][-1])))
    reasons=[]
    if hausdorff_upper>tolerance: reasons.append("hausdorff_bound")
    if endpoint_error>1e-8: reasons.append("endpoint")
    if original_length>0 and abs(candidate_length-original_length)/original_length>max_length_change:
        reasons.append("length")
    if closed and np.linalg.norm(segments[0][1]-segments[-1][-1])>1e-8:
        reasons.append("closed_seam")
    candidate_ends=np.array([s[-1] for s in segments])
    for s in segments:
        if s[0]=="C" and min(np.linalg.norm(s[2]-s[1]),np.linalg.norm(s[-1]-s[-2]))<1e-8:
            reasons.append("degenerate_control")
        if s[0]=="C":
            chord=s[-1]-s[1]
            length=float(np.linalg.norm(chord))
            if length>1e-8:
                axis=chord/length
                samples=np.array([_curve(s,float(t)) for t in np.linspace(0,1,33)])
                if np.any(np.diff(samples,axis=0)@axis < -max(.002,length*.002)):
                    reasons.append("direction_reversal")
    for index in protected:
        if float(np.linalg.norm(candidate_ends-raw[index],axis=1).min())>1e-8:
            reasons.append("protected_anchor")
            break
    tangent_breaks=[]
    for a,b in zip(segments,segments[1:]):
        vector_a=a[-1]-(a[-2] if a[0]=="C" else a[1])
        vector_b=(b[2] if b[0]=="C" else b[-1])-b[1]
        na,nb=np.linalg.norm(vector_a),np.linalg.norm(vector_b)
        if min(na,nb)<1e-8:
            reasons.append("degenerate_tangent")
            continue
        angle=float(np.degrees(np.arccos(np.clip(vector_a@vector_b/(na*nb),-1,1))))
        if not any(np.linalg.norm(a[-1]-raw[i])<1e-8 for i in protected):
            tangent_breaks.append(angle)
            if angle>max_tangent_break_deg:
                reasons.append("artificial_tangent_break")
    # A closed stroke is checked at its seam as well unless the seam is a
    # declared corner. It may be deliberately sharp; this gate errs safe.
    if closed and len(segments)>1 and 0 not in protected:
        a,b=segments[-1],segments[0]
        va=a[-1]-(a[-2] if a[0]=="C" else a[1])
        vb=(b[2] if b[0]=="C" else b[-1])-b[1]
        if min(np.linalg.norm(va),np.linalg.norm(vb))>1e-8:
            angle=float(np.degrees(np.arccos(np.clip(va@vb/(np.linalg.norm(va)*np.linalg.norm(vb)),-1,1))))
            tangent_breaks.append(angle)
            if angle>max_tangent_break_deg: reasons.append("closed_seam_tangent")
    return {"status":"rejected" if reasons else "geometric_pass",
            "reasons":sorted(set(reasons)),"hausdorff_upper_px":round(hausdorff_upper,4),
            "hausdorff_sample_step_bound_px":round(max(source_gap,gap)/2,4),
            "endpoint_error_px":round(endpoint_error,8),
            "source_length_px":round(original_length,4),"candidate_length_sampled_px":round(candidate_length,4),
            "max_smooth_tangent_break_deg":round(max(tangent_breaks,default=0),3),
            "sample_count_candidate":len(target)}
