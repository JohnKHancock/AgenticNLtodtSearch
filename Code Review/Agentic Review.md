# Agentic Review of NLtodtSearch

## 1. Concise Definition of Agentic AI

**Agentic AI is an AI system that pursues a user-defined goal through a bounded cycle of planning, action, observation, evaluation, and revision, using available tools and state to decide what to do next rather than producing a single response in one step.**

An agentic system is not defined merely by using multiple models, calling a tool, or generating a chain of prompts. The important characteristics are goal-directed decision-making, controlled autonomy, observable intermediate steps, the ability to revise its approach based on evidence, and clear stopping or escalation conditions.

## 2. Can NLtodtSearch Become Agentic Without Executing Searches?

Yes. NLtodtSearch can become meaningfully agentic while remaining entirely disconnected from dtSearch indexes, databases, document repositories, and search-result data.

Its agentic goal would be narrowly defined as:

> Help the user develop, inspect, and refine a defensible proposed dtSearch query that expresses the user's stated search intent.

The agent would reason about the user's request, dtSearch syntax, ambiguity, query breadth, likely search strategies, and internal consistency. It would not run the query or make empirical claims about hits, recall, precision, responsiveness, proportionality, or the contents of any corpus.

This is a useful and honest boundary. The application can assess whether a query is syntactically plausible and whether it appears aligned with the user's stated intent. It cannot assess how the query will perform against a real index. Agentic behavior should improve the query-authoring process without pretending to close that evidence gap.

## 3. Current State Versus an Agentic Design

The current application already contains foundations for an agentic workflow:

- a domain-specific goal: translate natural-language intent into dtSearch syntax;
- structured model output through a tool schema;
- a deterministic validation step;
- one retry after validation failure;
- an optional independent reviewer;
- conversational history and document context; and
- user feedback.

However, the current behavior is mostly a fixed pipeline. It generally follows the same sequence—generate, validate once, optionally review, and return—without explicitly deciding which reasoning or quality-control steps a particular request needs. The reviewer can suggest a correction, but there is no controlled loop that sends the critique back for reconciliation and then validates the final candidate. The system also lacks a formal goal state, evidence record, termination policy, and explicit human approval checkpoint.

An agentic version should add those capabilities without becoming an open-ended autonomous system.

## 4. Proposed Bounded Agent Workflow

```text
User's stated search goal
          │
          ▼
1. Intent and ambiguity assessment
          │
     unclear? ── yes ──► Ask one focused question ──► reassess
          │ no
          ▼
2. Query strategy plan
          │
          ▼
3. Candidate query generation
          │
          ▼
4. Deterministic lint/validation
          │
          ▼
5. Independent semantic critique
          │
     issue found? ── yes ──► Revise candidate ──► revalidate/review
          │ no                         │
          │                   bounded attempt limit
          ▼                            │
6. Final advisory package ◄────────────┘
          │
          ▼
7. Human accepts, edits, or requests another strategy
```

The loop should be bounded—for example, one clarification round at a time and no more than two automated revision cycles. When uncertainty remains, the system should stop and tell the user what it cannot resolve. Bounded autonomy is preferable here because legal-search design benefits from deliberation but still requires professional judgment.

## 5. Recommended Agent Capabilities

### 5.1 Goal and Constraint Interpreter

The first step should convert the user's request into a structured statement of intent before drafting syntax. It should identify:

- the concepts, people, organizations, dates, communication types, and transaction terms expressly supplied by the user;
- required relationships such as Boolean conjunction, alternatives, proximity, order, exclusions, or date limits;
- desired breadth, such as precise, balanced, or exploratory;
- assumptions that would materially alter the query; and
- constraints the user has not supplied, such as a proximity distance or whether variants should be included.

The agent must not invent matter facts. If a missing fact prevents a responsible query, it should ask a focused clarification rather than guess. If the missing detail only affects strategy, it may present clearly labeled alternatives.

### 5.2 Strategy Planner

After understanding the intent, the agent should choose a query-authoring strategy. Possible strategies include:

- exact phrase;
- Boolean concept groups;
- proximity or ordered proximity;
- stemming, wildcard, fuzzy, or phonic expansion;
- email, date, or credit-card recognition; and
- narrow, balanced, and broad variants.

The plan should remain short and visible to the user in plain language. It should explain why a strategy fits the request without exposing private hidden reasoning or creating the impression that a search was executed.

### 5.3 Candidate Generator

The generator should produce a primary candidate and a small number of purposeful alternatives. Each alternative should differ for a stated reason, rather than merely rearranging syntax. For example:

- a precise version designed to reduce noise;
- a broader version designed to include variants; and
- a proximity-based version designed to preserve conceptual relationship.

The output contract should require the query, explanation, assumptions, known limitations, strategy label, and confidence. Confidence should describe confidence in syntax and intent alignment—not expected retrieval performance.

### 5.4 Deterministic Syntax Analyst

The current lightweight validator should become a clearly scoped syntax-analysis tool. Ideally, it would tokenize or parse the supported dtSearch grammar and return structured findings such as:

- error or warning severity;
- affected expression;
- violated rule;
- suggested repair; and
- aspects that cannot be verified without a real dtSearch environment.

The agent would observe those findings and decide whether revision is necessary. Every primary query, alternative query, and reviewer-proposed correction should pass through the same analysis before being offered for copying.

If a complete grammar is not implemented, the UI and agent language should call the current mechanism a “basic syntax lint” rather than validation or verification.

### 5.5 Independent Intent and Quality Critic

The reviewer should act as a critic, not as an unquestioned authority. It should compare the candidate against the structured intent and evaluate:

- whether every required concept is represented;
- whether anything unsupported was introduced;
- whether Boolean grouping and proximity match the stated relationships;
- whether the explanation accurately describes the syntax;
- whether expansions are too narrow or broad for the requested strategy; and
- whether unresolved assumptions require the user rather than an automatic repair.

Its response should be structured and validated. A proposed correction should return to the syntax analyst and then to a reconciliation step; it should never become the preferred query solely because another model produced it.

### 5.6 Reconciler and Revision Controller

A dedicated orchestration step should decide what happens after lint and critique:

- accept the candidate when no material issue exists;
- revise it when a repair is supported by the user's stated intent;
- ask the user when a repair requires a new factual or strategic choice;
- preserve competing alternatives when more than one interpretation is reasonable; or
- stop with an explicit limitation when the goal cannot be expressed responsibly.

This is the central agentic capability: the system uses observations from tools to choose its next step rather than following a single unconditional sequence.

### 5.7 Explanation and Provenance Reporter

The final output should show a compact audit trail:

- the interpreted search objective;
- the selected strategy;
- the proposed query and alternatives;
- assumptions made;
- deterministic lint findings;
- reviewer findings and any changes they caused;
- unresolved limitations;
- which model and rule-set versions were used; and
- a clear statement that no search was executed.

This record would make the workflow understandable and reproducible without presenting hidden model reasoning. The user should be able to see what changed between drafts and why.

### 5.8 Human Approval and Feedback

The human remains the decision-maker. The agent should finish in one of four explicit states:

1. **Ready for expert review** — internal checks passed, but no search-performance claim is made.
2. **User decision required** — two or more reasonable strategies depend on the user's preference.
3. **More information required** — a material ambiguity prevents a responsible proposal.
4. **Unable to formulate reliably** — the request is outside the supported syntax or constraints.

Feedback should be more specific than correct/incorrect. Useful categories include syntax problem, missed concept, overbroad expansion, too narrow, incorrect assumption, misleading explanation, and preferred alternative. That feedback can support evaluation and prompt improvement, but it should not silently change system behavior for other users without a controlled review process.

## 6. State and Memory Design

An agent needs state, but NLtodtSearch should use narrowly scoped state rather than unrestricted long-term memory.

### Per-turn working state

For one query-authoring task, retain:

- the user's stated goal;
- extracted concepts and constraints;
- open questions;
- selected strategy;
- candidate versions;
- lint and critique findings;
- revision count; and
- final status.

### Per-session state

Retain user-visible conversation and accepted assumptions for the active session. Uploaded-document context should be explicitly attached to that session, visibly identified, and cleared when the user switches sessions unless deliberately reattached.

### Long-term application memory

Do not let the agent autonomously learn new dtSearch rules from individual conversations. Curated prompt examples, grammar rules, and evaluation cases should change only through a reviewed release process. Aggregate user feedback may inform that process after privacy review and de-identification.

The application's existing SQLite session store is not a dtSearch index or external data repository. It may continue to store application history if desired, provided the security and ownership issues identified in the code review are fixed. It should not be treated as evidence about document-search performance.

## 7. Tools the Agent May and May Not Use

### Appropriate internal tools

- structured intent extraction;
- a curated dtSearch syntax/reference resource;
- deterministic tokenizer, parser, or lint rules;
- query comparison and revision-diff generation;
- token and input-limit checks;
- independent model critique;
- document text extraction and entity/term suggestion, subject to privacy controls; and
- session-state and audit-record management.

### Explicitly prohibited or out of scope

- connecting to a dtSearch index;
- connecting to a document database, review platform, file repository, or corpus;
- executing a proposed query;
- retrieving hit counts or sample documents;
- estimating or claiming recall, precision, responsiveness, or proportionality from actual results;
- modifying an external search environment;
- presenting a model-generated query as legally validated or empirically proven; and
- autonomously submitting a query for use in a legal workflow.

The absence of repository access should be represented as an intentional product boundary, not as a temporary missing tool the agent should try to work around.

## 8. Guardrails and Stopping Rules

The agent should operate under explicit policies:

1. **No invented facts.** Use only user-provided facts or clearly labeled generic expansions.
2. **No execution claims.** Always state that the query was not run.
3. **No performance claims.** Never infer likely hit counts, recall, or precision without corpus evidence.
4. **Bounded iterations.** Stop after a small configured number of critique/revision cycles.
5. **Clarify material ambiguity.** Do not repair intent by guessing.
6. **Validate every displayed candidate consistently.** Reviewer output does not bypass deterministic checks.
7. **Preserve provenance.** Distinguish user facts, model suggestions, deterministic findings, and human decisions.
8. **Protect document content.** Treat uploaded text as untrusted data, resist prompt injection, and disclose external-provider processing.
9. **Use honest status labels.** Prefer “lint passed,” “reviewer approved,” or “ready for expert review” over “verified.”
10. **Require human disposition.** The agent proposes; the professional accepts, edits, rejects, or requests another approach.

## 9. Proposed Implementation Plan

No change should begin by adding more autonomous model calls. The existing security and correctness issues should be addressed first because an agentic loop would otherwise repeat and amplify them.

### Phase 1: Establish a Safe Foundation

1. Resolve the critical and high-priority findings from the code review: sanitized rendering, safe archive download/upload, ownership-aware writes, document-context isolation, reviewer-output validation, stronger authentication/session handling, strict request schemas, and bounded uploads.
2. Align dependency and Python configuration and add deterministic API, converter, and frontend tests.
3. Rename current quality labels so they accurately distinguish syntax linting, model review, and empirical validation.

### Phase 2: Define the Agent Contract

1. Write the narrow agent goal and prohibited actions into the product requirements.
2. Define structured records for intent, assumptions, plan, candidate, lint result, critique, revision, and terminal state.
3. Define decision rules for when to generate, revise, clarify, present alternatives, or stop.
4. Set hard limits for clarification turns, revision cycles, tokens, latency, and provider cost.
5. Define the final advisory report and the exact disclaimer that no search was executed.

### Phase 3: Strengthen Deterministic Analysis

1. Replace or extend the current string checks with a parser/linter for the supported dtSearch subset.
2. Produce structured, actionable diagnostics rather than a single Boolean result.
3. Apply the same checks to the primary query, alternatives, retries, and critic corrections.
4. Version the rule set so saved reports identify which rules were applied.

### Phase 4: Add Agentic Orchestration

1. Add the intent/ambiguity assessment step.
2. Add an explicit strategy-planning step.
3. Route clear requests to generation and ambiguous requests to focused clarification.
4. Feed lint and critic observations into a bounded reconciliation/revision loop.
5. End every run in one of the four explicit terminal states.
6. Expose the plan, assumptions, revisions, and final status in the UI without exposing hidden chain-of-thought.

### Phase 5: Improve Human Collaboration

1. Let users choose precise, balanced, broad, or compare-strategies modes.
2. Show side-by-side query versions and concise change explanations.
3. Allow the user to lock required terms or constraints before revision.
4. Replace generic feedback with structured error categories and optional comments.
5. Make the active document and session association unmistakable.

### Phase 6: Evaluate the Agent Without a Repository

The project can be evaluated rigorously without executing searches. Build a curated test set containing:

- natural-language requests and their explicit intent constraints;
- ambiguous requests that should trigger clarification;
- unsupported requests that should end with a limitation;
- malformed candidates that each deterministic rule should catch;
- adversarial prompts and document-based prompt injection;
- expected strategy characteristics rather than one brittle exact query; and
- multi-turn cases that test assumption tracking and revision.

Measure:

- syntax-parser pass rate;
- intent-constraint coverage;
- unsupported-fact introduction rate;
- appropriate clarification rate;
- critic agreement and correction validity;
- successful recovery from deliberately malformed drafts;
- bounded-loop compliance;
- human acceptance/edit/rejection rate; and
- latency and model cost per completed task.

These are authoring-process metrics. They must not be relabeled as retrieval effectiveness, recall, or precision.

### Phase 7: Pilot Under Human Supervision

1. Run the agent on synthetic and de-identified scenarios first.
2. Ask experienced eDiscovery professionals to rate intent alignment, syntax plausibility, explanation quality, and usefulness.
3. Review every failure category before changing prompts or rules.
4. Version prompts, models, rule sets, and evaluation results.
5. Expand access only after security testing and documented acceptance criteria are satisfied.

## 10. Recommended Product Positioning

The agentic version should be described as an **interactive dtSearch query-design and review assistant**. It can help a professional:

- turn intent into candidate syntax;
- identify ambiguity;
- compare drafting strategies;
- catch supported classes of structural mistakes;
- reconcile a draft with an independent critique; and
- document assumptions and revision history.

It should not be described as an autonomous search agent, a relevance-testing system, or a query-verification engine. Those descriptions would imply access to evidence and capabilities that the application intentionally does not have.

## 11. Overall Opinion

Making NLtodtSearch agentic is both possible and potentially valuable. The best design is a small, transparent, bounded agent focused on query formulation—not a general autonomous agent and not a simulated search system.

The principal benefit would be a more disciplined interaction: the system would determine when it needs clarification, select and explain a strategy, test its own draft against deterministic rules and an independent critic, revise when justified, and stop when uncertainty requires human judgment. The principal risk would be creating additional layers of model activity that look authoritative without adding evidence. That risk can be controlled through deterministic checks, explicit state and provenance, hard iteration limits, honest labels, and mandatory human disposition.

Under those constraints, an agentic NLtodtSearch would remain faithful to the project's intentional boundary while providing a substantially better query-authoring experience.
