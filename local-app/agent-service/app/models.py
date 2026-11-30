from typing import Literal
from pydantic import BaseModel, Field


class HistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=50_000)


class AgentRequest(BaseModel):
    run_id: str
    session_id: str
    user_id: str
    objective: str = Field(min_length=1, max_length=10_000)
    strategy: Literal["precise", "balanced", "broad", "compare"] = "balanced"
    history: list[HistoryMessage] = Field(default_factory=list, max_length=30)


class Diagnostic(BaseModel):
    severity: Literal["error", "warning"]
    segment: str
    rule: str
    suggested_repair: str | None = None


class Alternative(BaseModel):
    query: str
    strategy: str


class CriticReview(BaseModel):
    approved: bool
    issues: list[str] = Field(default_factory=list)
    notes: str


class SearchProposal(BaseModel):
    status: Literal[
        "ready_for_expert_review",
        "user_decision_required",
        "more_information_required",
        "unable_to_formulate_reliably",
    ]
    interpreted_objective: str
    required_concepts: list[str]
    relationships: list[str] = Field(default_factory=list)
    exclusions: list[str] = Field(default_factory=list)
    missing_information: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    query: str | None = None
    explanation: str
    clarification_question: str | None = None
    confidence: Literal["high", "medium", "low"] = "medium"
    alternatives: list[Alternative] = Field(default_factory=list)


class AgentResponse(BaseModel):
    run_id: str
    status: Literal[
        "ready_for_expert_review",
        "user_decision_required",
        "more_information_required",
        "unable_to_formulate_reliably",
    ]
    interpreted_objective: str
    required_concepts: list[str]
    relationships: list[str] = Field(default_factory=list)
    exclusions: list[str] = Field(default_factory=list)
    missing_information: list[str] = Field(default_factory=list)
    assumptions: list[str]
    strategy: str
    query: str | None = None
    explanation: str
    clarification_question: str | None = None
    confidence: Literal["high", "medium", "low"] = "medium"
    alternatives: list[Alternative] = Field(default_factory=list)
    diagnostics: list[Diagnostic] = Field(default_factory=list)
    critic: CriticReview
    revision_count: int = Field(default=0, ge=0, le=2)
    limitations: list[str] = Field(default_factory=list)
    model_provider: str
    model_name: str
    token_usage: int = Field(default=0, ge=0)
    syntax_contract: str = "dtSearch 2026.01"


class DocumentTerm(BaseModel):
    term: str
    suggested_syntax: str
    explanation: str


class DocumentTermProposal(BaseModel):
    terms: list[DocumentTerm]


class DocumentAnalysisResponse(BaseModel):
    filename: str
    context: str
    terms: list[DocumentTerm]
    token_usage: int = Field(default=0, ge=0)
    model_provider: str
    model_name: str
    limitations: list[str] = Field(default_factory=list)
