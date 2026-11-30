import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Finding:
    severity: str
    segment: str
    rule: str
    suggested_repair: str | None = None


RESERVED = {"AND", "OR", "NOT", "ANDANY"}
OPERATORS = {"AND", "OR", "NOT", "ANDANY"}


def validate_query(query: str) -> list[Finding]:
    findings: list[Finding] = []
    q = query.strip()
    if not q:
        return [Finding("error", "", "Query must not be empty", "Add at least one search term")]

    if q.count("(") != q.count(")"):
        findings.append(Finding("error", q, "Parentheses must be balanced", "Balance all groups"))
    if q.count('"') % 2:
        findings.append(Finding("error", q, "Quotation marks must be balanced", "Close the quoted phrase"))

    for match in re.finditer(r"\b(?:W|PRE)/([^\s)]+)?", q, re.IGNORECASE):
        value = match.group(1) or ""
        if not value.isdigit() or int(value) < 1:
            findings.append(
                Finding("error", match.group(0), "Proximity distance must be a positive integer", "Use W/10 or PRE/5")
            )

    if re.search(r"\b(?:W|PRE)/(?:\s|$)", q, re.IGNORECASE):
        findings.append(Finding("error", q, "Proximity operator is missing a distance", "Add a positive distance"))

    words = re.findall(r'"[^"]*"|\(|\)|\bANDANY\b|\bAND\b|\bOR\b|\bNOT\b|\b(?:W|PRE)/\d+\b|[^\s()]+', q, re.I)
    if len(words) == 1 and words[0].upper() in RESERVED:
        findings.append(Finding("error", words[0], "A reserved operator cannot be the entire query", "Add search terms"))

    if words:
        if words[0].upper() in {"AND", "OR", "ANDANY"}:
            findings.append(Finding("error", words[0], "Binary operator is missing a left operand"))
        if words[-1].upper() in OPERATORS or re.fullmatch(r"(?:W|PRE)/\d+", words[-1], re.I):
            findings.append(Finding("error", words[-1], "Operator is missing a right operand"))

    if re.search(r"\b(AND|OR)\s+(AND|OR)\b", q, re.I):
        findings.append(Finding("error", q, "Adjacent Boolean operators are not supported", "Remove one operator"))

    if not findings and ("*" in q or "?" in q):
        findings.append(
            Finding("warning", q, "Wildcard expansion depends on the disconnected index configuration")
        )
    return findings


def has_blocking_findings(findings: list[Finding]) -> bool:
    return any(item.severity == "error" for item in findings)
