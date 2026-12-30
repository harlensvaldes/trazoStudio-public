"""H2.1 transport for the shared Studio structured organization facade."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import Query
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .api import ERRORS, Expected, Identity, Pagination, ReferencePlan, ReferenceStatus, _error, _run, router


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class OrganizationCriteria(Strict):
    ids: list[str] | None = None
    zones: list[str] | None = None
    groups: list[str] | None = None
    passes: list[Literal["main", "detail", "micro"]] | None = None
    unzoned: bool | None = None
    pinned: bool | None = None
    closed: bool | None = None
    lengthMin: float | None = Field(None, ge=0)
    lengthMax: float | None = Field(None, ge=0)
    widthMin: float | None = Field(None, ge=0)
    widthMax: float | None = Field(None, ge=0)
    boundsWidthMin: float | None = Field(None, ge=0)
    boundsWidthMax: float | None = Field(None, ge=0)
    boundsHeightMin: float | None = Field(None, ge=0)
    boundsHeightMax: float | None = Field(None, ge=0)


class QueryRequest(Strict):
    criteria: OrganizationCriteria = Field(default_factory=OrganizationCriteria)
    offset: int = Field(0, ge=0)
    limit: int = Field(100, ge=1, le=500)


class SelectRequest(QueryRequest):
    expected: Expected
    region: list[float] | None = Field(None, min_length=4, max_length=4)
    polygon: list[list[float]] | None = Field(None, min_length=3, max_length=512)
    criterion: Literal["majority", "touch"] = "majority"

    @model_validator(mode="after")
    def valid_region(self):
        if self.region and (self.region[0] > self.region[2] or self.region[1] > self.region[3]):
            raise ValueError("The region minimum coordinates must precede the maximum coordinates.")
        if self.polygon and any(len(point) != 2 for point in self.polygon):
            raise ValueError("Each polygon point must contain x and y.")
        return self


class EntityRef(Strict):
    ref: str


Ref = str | EntityRef


class Permute(Strict):
    type: Literal["permute"]
    ids: list[str]


class CreateZone(Strict):
    type: Literal["createZone"]
    as_: str = Field(alias="as")
    name: str
    ids: list[str]


class RenameZone(Strict):
    type: Literal["renameZone"]
    zone: Ref
    name: str


class AssignZone(Strict):
    type: Literal["assignZone"]
    ids: list[str]
    zone: Ref | None


class ZoneMembers(Strict):
    type: Literal["setZoneMembers", "addZoneMembers", "removeZoneMembers"]
    zone: Ref
    ids: list[str]


class MoveZone(Strict):
    type: Literal["moveZone"]
    zone: Ref
    before: Ref | None


class DeleteZone(Strict):
    type: Literal["deleteZone"]
    zone: Ref
    reassignTo: Ref | None


class CreateGroup(Strict):
    type: Literal["createGroup"]
    as_: str = Field(alias="as")
    name: str
    ids: list[str]


class RenameGroup(Strict):
    type: Literal["renameGroup"]
    group: Ref
    name: str


class GroupMembers(Strict):
    type: Literal["setGroupMembers", "addGroupMembers", "removeGroupMembers"]
    group: Ref
    ids: list[str]


class DeleteGroup(Strict):
    type: Literal["deleteGroup"]
    group: Ref


class SetPass(Strict):
    type: Literal["setPass"]
    ids: list[str]
    pass_: Literal["main", "detail", "micro"] = Field(alias="pass")


class SetPins(Strict):
    type: Literal["setPins"]
    ids: list[str]
    zonePinned: bool | None = None
    passPinned: bool | None = None


class SetOrderPolicy(Strict):
    type: Literal["setOrderPolicy"]
    policy: Literal["manual", "objects", "passes"]


class PruneEmpty(Strict):
    type: Literal["pruneEmpty"]


class ReverseStrokes(Strict):
    type: Literal["reverseStrokes"]
    ids: list[str] = Field(min_length=1, max_length=50000)


Operation = Permute | CreateZone | RenameZone | AssignZone | ZoneMembers | MoveZone | DeleteZone | CreateGroup | RenameGroup | GroupMembers | DeleteGroup | SetPass | SetPins | SetOrderPolicy | PruneEmpty | ReverseStrokes


class OrganizationProposal(Strict):
    request_id: str = Field(min_length=1, max_length=128)
    expected: Expected
    operations: list[Operation] = Field(min_length=1, max_length=1000)

    def official(self) -> dict[str, Any]:
        return {"requestId": self.request_id,
                "expected": {"documentId": self.expected.document_id,
                             "revision": self.expected.revision,
                             "fingerprint": self.expected.fingerprint},
                "operations": [op.model_dump(by_alias=True, exclude_none=True) for op in self.operations]}


class DiagnosticConfig(Strict):
    axisTolerance: float | None = Field(None, gt=0)
    proximity: float | None = Field(None, gt=0)
    microLength: float | None = Field(None, gt=0)
    microRelative: float | None = Field(None, gt=0)
    sampleStep: float | None = Field(None, gt=0)
    maxSamples: int | None = Field(None, ge=1, le=1024)
    inkCells: int | None = Field(None, ge=1, le=65536)
    maxPairs: int | None = Field(None, ge=1, le=1000000)
    maxStrokes: int | None = Field(None, ge=1, le=50000)
    maxSegments: int | None = Field(None, ge=1, le=4096)
    maxWalkerPoints: int | None = Field(None, ge=1, le=32768)
    maxCandidateChecks: int | None = Field(None, ge=1, le=10000000)


class DiagnoseRequest(Strict):
    config: DiagnosticConfig = Field(default_factory=DiagnosticConfig)
    max_ms: int = Field(2000, ge=1, le=10000)


class DiagnosticFilter(Strict):
    category: Literal["A", "B", "C", "D", "E", "F", "G", "H"] | None = None
    ids: list[str] | None = None


class GeometryComparison(Strict):
    a: str
    b: str
    config: DiagnosticConfig = Field(default_factory=DiagnosticConfig)


class ReconcileReceipt(Strict):
    request_id: str
    content_hash: str = Field(pattern=r"^[0-9a-f]{64}$")
    after_fingerprint: str = Field(pattern=r"^[0-9a-f]{64}$")


class InspectionStroke(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: str
    index: int
    position: int
    width: float
    color: str
    outer: bool
    zone: str | None
    zonePinned: bool
    pass_: str | None = Field(alias="pass")
    passPinned: bool
    groups: list[str]
    geometry: dict[str, Any] | None
    d: str | None = None


class Inventory(BaseModel):
    model_config = ConfigDict(extra="allow")
    kind: Literal["trazos-inventario"]
    schema_: int = Field(alias="schema")
    canvas: dict[str, float]
    order: dict[str, Any]
    counts: dict[str, int]
    passes: dict[str, int]
    zones: list[dict[str, Any]]
    groups: list[dict[str, Any]]
    issues: list[dict[str, Any]]
    strokes: list[InspectionStroke]


class OfficialExpected(BaseModel):
    documentId: str
    revision: int
    fingerprint: str


class IntegrityReport(BaseModel):
    model_config = ConfigDict(extra="allow")
    documentVerdict: str
    rules: list[dict[str, Any]]


class DiagnosticReport(BaseModel):
    model_config = ConfigDict(extra="allow")
    status: Literal["complete", "partial"]
    findings: list[dict[str, Any]]
    stats: dict[str, Any]


class DiagnosticCoverage(BaseModel):
    status: Literal["complete", "partial"]
    complete: bool
    certification: Literal["NOT_VERIFIED"]


class OrganizationInspection(BaseModel):
    session_id: str
    identity: Identity
    expected: OfficialExpected
    inventory: Inventory
    pagination: Pagination


class OrganizationQuery(BaseModel):
    session_id: str
    identity: Identity
    expected: OfficialExpected
    ids: list[str]
    pagination: Pagination


class ApplicationAvailability(Strict):
    available: bool
    reason: Literal["COMPACTION_REFERENCE_CONFLICT"] | None = None


class OrganizationReceipt(BaseModel):
    model_config = ConfigDict(extra="allow")
    status: str
    requestId: str | None = None
    beforeFingerprint: str | None = None
    afterFingerprint: str | None = None
    operations: list[dict[str, Any]] = Field(default_factory=list)
    operationsApplied: list[dict[str, Any]] = Field(default_factory=list)
    affectedIds: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    errors: list[dict[str, str]] = Field(default_factory=list)
    historyEntries: int = 0
    integrity: IntegrityReport | dict[str, Any] | None = None
    expected: OfficialExpected | None = None
    current: OfficialExpected | None = None
    report: DiagnosticReport | None = None
    coverage: DiagnosticCoverage | None = None
    proposal: dict[str, Any] | None = None
    application: ApplicationAvailability | None = None
    referencePlan: ReferencePlan | None = None
    reference: ReferenceStatus | None = None


class OrganizationResult(BaseModel):
    session_id: str
    identity: Identity
    selection: list[str]
    response: OrganizationReceipt


class OrganizationRequestStatus(OrganizationResult):
    simulation: OrganizationReceipt | None = None


def _confirmed(result: dict[str, Any]) -> dict[str, Any]:
    response = result.get("response")
    if isinstance(response, dict) and response.get("status") == "rejected":
        error = (response.get("errors") or [{"code": "ORGANIZATION_REJECTED", "message": "Operation rejected."}])[0]
        raise _error(409 if error["code"] in {"STALE_DOCUMENT", "REQUEST_CONFLICT"} else 422,
                     error["code"], error["message"])
    return result


@router.get("/sessions/{session_id}/organization/inspect", response_model=OrganizationInspection, responses=ERRORS)
async def inspect_organization(session_id: str, offset: int = Query(0, ge=0),
                               limit: int = Query(100, ge=1, le=500),
                               include_path: bool = False) -> OrganizationInspection:
    result = await _run(session_id, {"action": "organization_inspect", "offset": offset,
                                     "limit": limit, "include_path": include_path})
    return OrganizationInspection(session_id=session_id, **_confirmed(result))


@router.post("/sessions/{session_id}/organization/query", response_model=OrganizationQuery, responses=ERRORS)
async def query_organization(session_id: str, request: QueryRequest) -> OrganizationQuery:
    result = await _run(session_id, {"action": "organization_query", **request.model_dump(exclude_none=True)})
    return OrganizationQuery(session_id=session_id, **_confirmed(result))


@router.post("/sessions/{session_id}/organization/select", response_model=OrganizationResult, responses=ERRORS)
async def select_organization(session_id: str, request: SelectRequest) -> OrganizationResult:
    payload = request.model_dump(exclude_none=True)
    payload["expected"] = {"documentId": request.expected.document_id, "revision": request.expected.revision,
                           "fingerprint": request.expected.fingerprint}
    result = await _run(session_id, {"action": "organization_select", **payload})
    return OrganizationResult(session_id=session_id, **result)


@router.post("/sessions/{session_id}/organization/simulate", response_model=OrganizationResult, responses=ERRORS)
async def simulate_organization(session_id: str, request: OrganizationProposal) -> OrganizationResult:
    result = await _run(session_id, {"action": "organization_simulate", "proposal": request.official()})
    return OrganizationResult(session_id=session_id, **result)


@router.post("/sessions/{session_id}/organization/apply", response_model=OrganizationResult, responses=ERRORS)
async def apply_organization(session_id: str, request: OrganizationProposal) -> OrganizationResult:
    result = await _run(session_id, {"action": "organization_apply", "proposal": request.official()})
    return OrganizationResult(session_id=session_id, **result)


@router.get("/sessions/{session_id}/organization/requests/{request_id}", response_model=OrganizationRequestStatus, responses=ERRORS)
async def organization_request_status(session_id: str, request_id: str) -> OrganizationRequestStatus:
    result = await _run(session_id, {"action": "organization_request", "request_id": request_id})
    return OrganizationRequestStatus(session_id=session_id, **result)


@router.post("/sessions/{session_id}/organization/diagnostics", response_model=OrganizationResult, responses=ERRORS)
async def diagnose_organization(session_id: str, request: DiagnoseRequest) -> OrganizationResult:
    result = await _run(session_id, {"action": "organization_diagnose",
                                     "config": request.config.model_dump(exclude_none=True), "max_ms": request.max_ms})
    return OrganizationResult(session_id=session_id, **result)


@router.post("/sessions/{session_id}/organization/diagnostics/results", response_model=OrganizationResult, responses=ERRORS)
async def diagnostic_organization_results(session_id: str, request: DiagnosticFilter) -> OrganizationResult:
    result = await _run(session_id, {"action": "organization_diagnostic_results",
                                     "criteria": request.model_dump(exclude_none=True)})
    return OrganizationResult(session_id=session_id, **result)


@router.get("/sessions/{session_id}/organization/diagnostics/evidence/{finding_id}", response_model=OrganizationResult, responses=ERRORS)
async def diagnostic_organization_evidence(session_id: str, finding_id: str) -> OrganizationResult:
    result = await _run(session_id, {"action": "organization_diagnostic_evidence", "finding_id": finding_id})
    return OrganizationResult(session_id=session_id, **result)


@router.post("/sessions/{session_id}/organization/compare-geometry", response_model=OrganizationResult, responses=ERRORS)
async def compare_organization_geometry(session_id: str, request: GeometryComparison) -> OrganizationResult:
    comparison = request.model_dump(exclude_none=True)
    comparison["config"] = request.config.model_dump(exclude_none=True)
    result = await _run(session_id, {"action": "organization_compare_geometry", "comparison": comparison})
    return OrganizationResult(session_id=session_id, **result)


@router.post("/sessions/{session_id}/organization/reconcile", response_model=OrganizationResult, responses=ERRORS)
async def reconcile_organization(session_id: str, request: ReconcileReceipt) -> OrganizationResult:
    receipt = {"requestId": request.request_id, "contentHash": request.content_hash,
               "afterFingerprint": request.after_fingerprint}
    result = await _run(session_id, {"action": "organization_reconcile", "receipt": receipt})
    return OrganizationResult(session_id=session_id, **result)
