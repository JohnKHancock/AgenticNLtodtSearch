import os
import shutil

import pytest

import app.engine as engine
from app.engine import run_agent
from app.models import AgentRequest, CriticReview, HistoryMessage


def test_deterministic_agent_returns_bounded_proposal(monkeypatch):
    monkeypatch.setenv("MODEL_MODE", "deterministic")
    result = run_agent(
        AgentRequest(
            run_id="00000000-0000-0000-0000-000000000001",
            session_id="00000000-0000-0000-0000-000000000002",
            user_id="00000000-0000-0000-0000-000000000003",
            objective="Find invoices and wire payments involving Acme",
        )
    )
    assert result.status == "ready_for_expert_review"
    assert result.query
    assert "The query was not executed" in result.limitations[0]


def test_vague_request_requires_information(monkeypatch):
    monkeypatch.setenv("MODEL_MODE", "deterministic")
    result = run_agent(
        AgentRequest(
            run_id="00000000-0000-0000-0000-000000000001",
            session_id="00000000-0000-0000-0000-000000000002",
            user_id="00000000-0000-0000-0000-000000000003",
            objective="Find something",
        )
    )
    assert result.status == "more_information_required"
    assert result.query is None


@pytest.mark.parametrize(
    "objective",
    [
        "What search will return apple within 25 words of banana?",
        'I need a dtSearch that finds all instances of the word "apple" within 25 words of "banana".',
    ],
)
def test_translates_product_review_proximity_examples(monkeypatch, objective):
    monkeypatch.setenv("MODEL_MODE", "deterministic")
    result = run_agent(
        AgentRequest(
            run_id="00000000-0000-0000-0000-000000000001",
            session_id="00000000-0000-0000-0000-000000000002",
            user_id="00000000-0000-0000-0000-000000000003",
            objective=objective,
        )
    )

    assert result.query == "apple W/25 banana"
    assert result.required_concepts == ["apple", "banana"]
    assert result.status == "ready_for_expert_review"
    assert result.critic.approved


def test_translates_phrase_proximity(monkeypatch):
    monkeypatch.setenv("MODEL_MODE", "deterministic")
    result = run_agent(
        AgentRequest(
            run_id="00000000-0000-0000-0000-000000000001",
            session_id="00000000-0000-0000-0000-000000000002",
            user_id="00000000-0000-0000-0000-000000000003",
            objective='Find "John Smith" within 10 words of payment',
        )
    )

    assert result.query == '"John Smith" W/10 payment'
    assert result.critic.approved


def test_single_concrete_term_is_a_valid_query(monkeypatch):
    monkeypatch.setenv("MODEL_MODE", "deterministic")
    result = run_agent(
        AgentRequest(
            run_id="00000000-0000-0000-0000-000000000001",
            session_id="00000000-0000-0000-0000-000000000002",
            user_id="00000000-0000-0000-0000-000000000003",
            objective='Find all instances of the word "apple"',
        )
    )

    assert result.query == "apple"
    assert result.status == "ready_for_expert_review"


def test_explicit_exclusion_is_preserved(monkeypatch):
    monkeypatch.setenv("MODEL_MODE", "deterministic")
    result = run_agent(
        AgentRequest(
            run_id="00000000-0000-0000-0000-000000000001",
            session_id="00000000-0000-0000-0000-000000000002",
            user_id="00000000-0000-0000-0000-000000000003",
            objective="Find apple but not banana",
        )
    )

    assert result.query == "apple AND NOT banana"


def test_understands_supplied_name_variants_and_same_document_intent(monkeypatch):
    monkeypatch.setenv("MODEL_MODE", "deterministic")
    result = run_agent(
        AgentRequest(
            run_id="00000000-0000-0000-0000-000000000001",
            session_id="00000000-0000-0000-0000-000000000002",
            user_id="00000000-0000-0000-0000-000000000003",
            objective=(
                'Give me a search where I can find the name David within the same document as the '
                'term, "invoice payment". David should have different variations like Dave, Davey.'
            ),
            strategy="precise",
        )
    )

    assert result.query == '(David OR Dave OR Davey) AND "invoice payment"'
    assert result.required_concepts == ["David", "Dave", "Davey", "invoice payment"]
    assert result.critic.approved


def test_conversation_history_is_preserved_without_duplicating_current_request():
    request = AgentRequest(
        run_id="00000000-0000-0000-0000-000000000001",
        session_id="00000000-0000-0000-0000-000000000002",
        user_id="00000000-0000-0000-0000-000000000003",
        objective="Use 15 words.",
        history=[
            HistoryMessage(role="user", content="Find David near invoices."),
            HistoryMessage(role="assistant", content="How close should the terms be?"),
            HistoryMessage(role="user", content="Use 15 words."),
        ],
    )

    messages = engine._conversation_messages(request)

    assert [item["role"] for item in messages] == ["user", "assistant", "user"]
    assert messages[-1]["content"].count("Use 15 words.") == 1
    assert "<selected_strategy>balanced</selected_strategy>" in messages[-1]["content"]


def test_live_mode_uses_model_interpretation_and_independent_review(monkeypatch):
    monkeypatch.setenv("MODEL_MODE", "live")
    monkeypatch.setenv("ANTHROPIC_MODEL", "test-generator")
    monkeypatch.setattr(
        engine,
        "_anthropic",
        lambda _request: {
            "status": "ready_for_expert_review",
            "interpreted_objective": "Find supplied David variants and invoice payment in the same document.",
            "required_concepts": ["David", "Dave", "Davey", "invoice payment"],
            "relationships": ["Name forms are alternatives", "Same document"],
            "exclusions": [],
            "missing_information": [],
            "assumptions": [],
            "query": '(David OR Dave OR Davey) AND "invoice payment"',
            "explanation": "Groups variants, then requires the phrase.",
            "clarification_question": None,
            "confidence": "high",
            "alternatives": [],
        },
    )
    monkeypatch.setattr(
        engine,
        "_openai_critic",
        lambda _objective, _proposal: CriticReview(approved=True, issues=[], notes="Aligned."),
    )

    result = run_agent(
        AgentRequest(
            run_id="00000000-0000-0000-0000-000000000001",
            session_id="00000000-0000-0000-0000-000000000002",
            user_id="00000000-0000-0000-0000-000000000003",
            objective="Find the supplied David variants with invoice payment.",
        )
    )

    assert result.query == '(David OR Dave OR Davey) AND "invoice payment"'
    assert result.model_provider == "anthropic+openai"
    assert result.status == "ready_for_expert_review"


@pytest.mark.skipif(shutil.which("tesseract") is None, reason="Tesseract is installed in the agent container")
def test_scanned_pdf_is_read_with_local_ocr(monkeypatch):
    import fitz

    source = fitz.open()
    source_page = source.new_page(width=612, height=792)
    source_page.insert_text(
        (60, 100),
        "SEC subpoena Enron accounting records document retention 2000 2001 2002",
        fontsize=20,
    )
    image = source_page.get_pixmap(matrix=fitz.Matrix(2, 2), colorspace=fitz.csRGB, alpha=False).tobytes("png")
    source.close()

    scanned = fitz.open()
    scanned_page = scanned.new_page(width=612, height=792)
    scanned_page.insert_image(scanned_page.rect, stream=image)
    content = scanned.tobytes()
    scanned.close()

    monkeypatch.setenv("MODEL_MODE", "deterministic")
    result = engine.analyze_document(
        "scanned-subpoena.pdf",
        content,
        "Identify proposed dtSearch terms and the relevant date range.",
    )

    assert result.terms
    assert any("subpoena" in item.term.lower() for item in result.terms)
    assert any("Local OCR was used" in item for item in result.limitations)


def test_requested_document_term_count_is_honored_without_summary(monkeypatch):
    monkeypatch.setenv("MODEL_MODE", "live")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    monkeypatch.setattr(engine, "_extract_pdf_text", lambda _content: ("substantive PDF text", 0, 1))

    terms = [
        {"term": f"term {index}", "suggested_syntax": f'"term {index}"', "explanation": "Grounded in the PDF."}
        for index in range(1, 26)
    ]

    class FakeUsage:
        input_tokens = 10
        output_tokens = 20

    class FakeMessage:
        usage = FakeUsage()
        content = [type("ToolBlock", (), {"type": "tool_use", "input": {"terms": terms}})()]

    class FakeMessages:
        @staticmethod
        def create(**_kwargs):
            return FakeMessage()

    class FakeAnthropic:
        def __init__(self, **_kwargs):
            self.messages = FakeMessages()

    monkeypatch.setattr("anthropic.Anthropic", FakeAnthropic)
    result = engine.analyze_document(
        "terms.pdf",
        b"pdf bytes are replaced by the extraction stub",
        "Provide 25 dtSearch terms from this PDF.",
    )

    assert len(result.terms) == 25
    assert not hasattr(result, "summary")
    assert engine._requested_term_count("Provide 75 search terms") == (50, 75)
