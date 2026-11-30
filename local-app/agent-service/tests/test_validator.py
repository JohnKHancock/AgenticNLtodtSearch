from app.validator import has_blocking_findings, validate_query


def test_accepts_supported_query():
    findings = validate_query('(invoice* OR billing) AND "Acme Corp" W/20 payment')
    assert not has_blocking_findings(findings)


def test_rejects_unbalanced_query():
    findings = validate_query("(invoice AND payment")
    assert has_blocking_findings(findings)


def test_rejects_bad_proximity():
    findings = validate_query("invoice W/x payment")
    assert has_blocking_findings(findings)


def test_accepts_review_example_proximity():
    findings = validate_query("apple W/25 banana")
    assert not has_blocking_findings(findings)
