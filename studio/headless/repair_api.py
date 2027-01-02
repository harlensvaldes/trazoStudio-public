"""H2.2 typed transport for the existing Studio geometric repair methods."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .api import ERRORS, Expected, Identity, ReferencePlan, ReferenceStatus, _run, router
from .organization_api import ApplicationAvailability, OfficialExpected, Strict


class DeletionConfig(Strict):
    inkCells: int | None = Field(None, ge=1, le=65536)
    sampleStep: float | None = Field(None, gt=0)
    maxSamples: int | None = Field(None, ge=1, le=1024)
    maxSegments: int | None = Field(None, ge=1, le=4096)
    maxWalkerPoints: int | None = Field(None, ge=1, le=32768)
    maxCandidateStrokes: int | None = Field(None, ge=1, le=50000)
    maxDistanceChecks: int | None = Field(None, ge=1, le=20000000)
    connectivityTolerance: float | None = Field(None, gt=0)


class MergeConfig(DeletionConfig):
    proximity: float | None = Field(None, gt=0)
    maxCandidates: int | None = Field(None, ge=1, le=10000)
    maxChecks: int | None = Field(None, ge=1, le=200000)
    junctionPolicy: Literal["tangent-continuous", "round-opaque-explicit"] | None = None
    mode: Literal["exact", "proximity"] | None = None
    maxGap: float | None = Field(None, gt=0)
    maxTangentAngle: float | None = Field(None, ge=0, le=180)
    maxConnectorAngle: float | None = Field(None, ge=0, le=180)
    maxIntersectionChecks: int | None = Field(None, ge=1, le=200000)


class RepairProposal(Strict):
    request_id: str = Field(min_length=1, max_length=128)
    expected: Expected
    ids: list[str] = Field(min_length=1, max_length=50000)
    reason: str = Field(min_length=1, max_length=500)
    finding_ids: list[str] = Field(default_factory=list, max_length=1000)

    @field_validator("reason")
    @classmethod
    def meaningful_reason(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("La propuesta necesita un motivo concreto.")
        return value

    def common(self) -> dict[str, Any]:
        return {"requestId": self.request_id,
                "expected": {"documentId": self.expected.document_id,
                             "revision": self.expected.revision,
                             "fingerprint": self.expected.fingerprint},
                "ids": self.ids, "reason": self.reason, "findingIds": self.finding_ids}


class DeleteProposal(RepairProposal):
    config: DeletionConfig = Field(default_factory=DeletionConfig)

    def official(self) -> dict[str, Any]:
        return {**self.common(), "config": self.config.model_dump(exclude_none=True)}


class MergeProposal(RepairProposal):
    ids: list[str] = Field(min_length=2, max_length=2)
    reverse_ids: list[str] = Field(default_factory=list, max_length=2)
    config: MergeConfig = Field(default_factory=MergeConfig)

    def official(self) -> dict[str, Any]:
        return {**self.common(), "reverseIds": self.reverse_ids,
                "config": self.config.model_dump(exclude_none=True)}


class MergeCandidatesRequest(Strict):
    config: MergeConfig = Field(default_factory=MergeConfig)


class RepairApplicationAvailability(ApplicationAvailability):
    # Rejected merge simulations cannot be applied even though the route exists.
    reason: Literal["COMPACTION_REFERENCE_CONFLICT", "MERGE_REJECTED"] | None = None


class RepairResponse(BaseModel):
    model_config = ConfigDict(extra="allow")
    status: str
    requestId: str | None = None
    expected: OfficialExpected | None = None
    current: OfficialExpected | None = None
    beforeFingerprint: str | None = None
    afterFingerprint: str | None = None
    affectedIds: list[str] = Field(default_factory=list)
    historyEntries: int = 0
    integrity: dict[str, Any] | None = None
    impact: dict[str, Any] | None = None
    hypothetical: dict[str, Any] | None = None
    mapping: dict[str, Any] | None = None
    connector: dict[str, Any] | None = None
    warnings: list[str] = Field(default_factory=list)
    errors: list[dict[str, str]] = Field(default_factory=list)
    reason: str | None = None
    findingIds: list[str] = Field(default_factory=list)
    visualVerification: Literal["NOT_VERIFIED"] | None = None
    application: RepairApplicationAvailability | None = None
    referencePlan: ReferencePlan | None = None
    reference: ReferenceStatus | None = None


class RepairResult(BaseModel):
    session_id: str
    identity: Identity
    selection: list[str]
    response: RepairResponse


class MergeCandidateReport(BaseModel):
    model_config = ConfigDict(extra="allow")
    kind: Literal["trazos-merge-candidates"]
    status: Literal["complete", "partial"]
    candidates: list[dict[str, Any]]
    stats: dict[str, Any]
    config: dict[str, Any]
    limitations: list[str]


class MergeCandidateResponse(BaseModel):
    model_config = ConfigDict(extra="allow")
    status: str
    expected: OfficialExpected | None = None
    report: MergeCandidateReport | None = None
    candidates: list[dict[str, Any]] = Field(default_factory=list)
    errors: list[dict[str, str]] = Field(default_factory=list)


class MergeCandidatesResult(BaseModel):
    session_id: str
    identity: Identity
    selection: list[str]
    response: MergeCandidateResponse


@router.post("/sessions/{session_id}/organization/repair/merge/candidates",
             response_model=MergeCandidatesResult, responses=ERRORS)
async def find_merge_candidates(session_id: str, request: MergeCandidatesRequest) -> MergeCandidatesResult:
    result = await _run(session_id, {"action": "organization_merge_candidates",
                                     "config": request.config.model_dump(exclude_none=True)})
    return MergeCandidatesResult(session_id=session_id, **result)


@router.post("/sessions/{session_id}/organization/repair/deletion/simulate",
             response_model=RepairResult, responses=ERRORS)
async def simulate_deletion(session_id: str, request: DeleteProposal) -> RepairResult:
    result = await _run(session_id, {"action": "organization_delete_simulate", "proposal": request.official()})
    return RepairResult(session_id=session_id, **result)


@router.post("/sessions/{session_id}/organization/repair/deletion/apply",
             response_model=RepairResult, responses=ERRORS)
async def apply_deletion(session_id: str, request: DeleteProposal) -> RepairResult:
    result = await _run(session_id, {"action": "organization_delete_apply", "proposal": request.official()})
    return RepairResult(session_id=session_id, **result)


@router.post("/sessions/{session_id}/organization/repair/merge/simulate",
             response_model=RepairResult, responses=ERRORS)
async def simulate_merge(session_id: str, request: MergeProposal) -> RepairResult:
    result = await _run(session_id, {"action": "organization_merge_simulate", "proposal": request.official()})
    return RepairResult(session_id=session_id, **result)


@router.post("/sessions/{session_id}/organization/repair/merge/apply",
             response_model=RepairResult, responses=ERRORS)
async def apply_merge(session_id: str, request: MergeProposal) -> RepairResult:
    result = await _run(session_id, {"action": "organization_merge_apply", "proposal": request.official()})
    return RepairResult(session_id=session_id, **result)
