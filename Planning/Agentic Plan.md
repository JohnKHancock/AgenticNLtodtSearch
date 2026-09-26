# Agentic Plan for the NLtodtSearch Application

## Recommended Direction

NLtodtSearch should become a **bounded agentic query-design assistant**.

“Agentic” means the application would no longer generate a query through one fixed sequence. Instead, it would:

1. Understand the user’s goal.
2. Decide whether clarification is necessary.
3. Select a query strategy.
4. Generate a candidate.
5. Inspect the candidate with deterministic rules and an independent reviewer.
6. Revise it when justified.
7. Stop when it succeeds, reaches an iteration limit, or requires human judgment.

It should remain disconnected from dtSearch indexes and document repositories. Therefore, it can evaluate syntax and alignment with the user’s stated intent, but it cannot claim that a query achieves good recall, precision, or retrieval performance.

```text
User goal
   ↓
Interpret intent
   ├── Material ambiguity → Ask a focused question
   ↓
Select strategy
   ↓
Generate candidate
   ↓
Run deterministic syntax checks
and an independent intent-alignment review
   ├── Mechanical or clearly supported repair
   │      → Application revises automatically
   │      → Run checks again
   ├── Meaning or scope decision is unresolved
   │      → Ask the user a focused question
   │      → Generate or revise using the answer
   │      → Run checks again
   └── Automated checks pass
          → Mark as a proposed query
          → Send to a human dtSearch/eDiscovery expert
          → Expert accepts, edits, rejects, or requests another strategy
```

### How to Read This Workflow

**Automatic revision and rechecking are performed by the application, not by the user.** The agentic controller directs the candidate generator or a dedicated reconciler to make a revision when the repair is clearly supported by the user's existing instructions. The deterministic parser then checks the revised query again, and the independent critic reassesses its alignment with the interpreted intent. These responsibilities may use separate components or separate prompts to the same underlying model; they do not require multiple AI models.

Automatic revision is appropriate for mechanical errors or changes that do not alter the user's intended meaning. Examples include repairing unmatched parentheses, correcting an invalid operator structure, or restoring a required term that was accidentally omitted even though the user explicitly supplied it. Automatic revision must remain within the configured iteration limit.

**A user choice is required when a proposed correction would change the query's meaning, scope, or assumptions and the user's existing instructions do not determine the answer.** For example, the application may need to ask:

- Whether two concepts must both occur or either concept is sufficient
- Whether proximity should be narrow or broad
- Whether a date restriction should apply
- Whether a term should use stemming or exact matching
- Which of two reasonable interpretations the user intended
- Whether the user prefers a narrower, higher-precision strategy or a broader, higher-recall strategy

The application should ask one focused question, use the answer to generate or revise the candidate, and then rerun the automated checks. It should not guess or silently select a consequential interpretation.

**Expert review is a subsequent human review by an experienced dtSearch or eDiscovery professional.** Reaching “Ready for expert review” means only that the application found no remaining syntax or intent-alignment problems within its documented capabilities. It does not mean that the query is approved, production-ready, or proven effective.

The expert should assess whether the proposed query is appropriate for the matter, the applicable dtSearch version and index configuration, and the intended legal workflow. The expert may accept, edit, reject, or request another strategy and may test the query against a real index when authorized. This human review is necessary because the disconnected application cannot establish hit counts, recall, precision, responsiveness, or real-world retrieval performance.

## Step-by-Step Plan

### Phase 1: Secure the Existing Foundation

Agentic behavior will add more decisions, model calls, and stored state. The existing high-risk issues should be resolved before adding that complexity.

1. Sanitize all model-generated and imported content before displaying it as HTML.
2. Replace server-path archive operations with normal browser download and file upload.
3. Enforce ownership when adding messages or feedback so one user cannot modify another user’s records.
4. Bind uploaded-document context to the correct session and clear it during session changes.
5. Validate every query shown to the user, including alternatives and reviewer corrections.
6. Add expiring sessions, remove default credentials from deployed environments, and introduce rate limits.
7. Add automated tests for these protections.

**Completion criterion:** The current non-agentic application passes targeted security, ownership, session-isolation, and API tests.

### Phase 2: Define the Agent’s Contract

Before implementation, document precisely what the agent is allowed to do.

The goal should be:

> Produce and explain a defensible proposed dtSearch query that represents the user’s stated intent and is ready for expert review.

Define prohibited behavior as well:

- No search execution.
- No invented matter facts.
- No claims about hit counts, recall, precision, or responsiveness.
- No silent adoption of reviewer suggestions.
- No unlimited clarification or revision loops.
- No autonomous submission into a legal workflow.

Also define four possible final states:

1. **Ready for expert review**
2. **User decision required**
3. **More information required**
4. **Unable to formulate reliably**

**Completion criterion:** Every run has a clear goal, permitted actions, stopping rules, and final status.

### Phase 3: Create Structured Working State

The agent needs a “working notebook” that the application can inspect and save. This is structured data, not hidden model reasoning.

For each query task, record:

- Original user request
- Interpreted objective
- Required concepts and constraints
- Missing information
- Assumptions
- Selected strategy
- Candidate versions
- Syntax findings
- Reviewer findings
- Revisions and their reasons
- Number of attempts
- Final status

Use strict schemas—formal definitions of which fields and values are allowed—so malformed model output cannot silently enter the workflow.

**Completion criterion:** The application can reconstruct what the agent did and why from saved, user-visible records.

### Phase 4: Strengthen Deterministic Query Analysis

The current validator performs useful basic checks, but it is a **linter**, not a complete dtSearch validator.

Develop a tokenizer/parser for the supported subset of dtSearch syntax. In plain terms:

- A tokenizer separates a query into meaningful pieces such as terms, operators, and parentheses.
- A parser checks whether those pieces appear in a valid structure.
- Semantic rules check requirements such as whether an operator has valid terms on both sides.

The analyzer should return structured diagnostics containing:

- Severity: error or warning
- Affected part of the query
- Rule that was violated
- Suggested repair
- What cannot be verified without a real dtSearch environment

Apply it consistently to primary queries, alternatives, retries, and reviewer corrections.

**Completion criterion:** No query can be presented as copy-ready without passing the same documented linting rules.

### Phase 5: Introduce the Agentic Controller

Create one controller responsible for choosing the next step. This is the central agentic component.

It should make bounded decisions such as:

- If the request contains material ambiguity, ask one focused question.
- If the intent is sufficiently clear, select a strategy.
- If linting finds a repairable syntax problem, revise the query.
- If the reviewer identifies unsupported assumptions, ask the user instead of guessing.
- If two interpretations are reasonable, present both.
- If the request exceeds supported syntax, stop with an honest limitation.

Initially, allow no more than:

- One clarification question per interaction
- Two automatic revision cycles
- One independent review per candidate
- Configured limits for tokens, time, and provider cost

A state machine would suit this design. A state machine is simply a controlled list of stages and the permitted transitions between them; it prevents the agent from wandering into an open-ended loop.

**Completion criterion:** Tests prove that the controller selects the correct next action and always stops within its limits.

### Phase 6: Separate Specialized Responsibilities

These should be logical components, not necessarily separate AI models:

- **Intent interpreter:** Identifies concepts, relationships, exclusions, dates, and ambiguity.
- **Strategy planner:** Chooses exact phrase, Boolean grouping, proximity, stemming, wildcard, or other supported techniques.
- **Candidate generator:** Produces a primary query and purposeful alternatives.
- **Syntax analyst:** Performs deterministic checks.
- **Independent critic:** Compares the query with the interpreted intent.
- **Reconciler:** Decides whether to accept, revise, ask the user, or stop.
- **Report builder:** Prepares the final user-facing result and audit trail.

This separation makes each responsibility easier to understand and test. “Agentic” does not require a swarm of models; one controlled workflow with well-defined tools is preferable here.

### Phase 7: Redesign the User Experience Around Collaboration

The interface should make the agent’s decisions understandable without exposing private chain-of-thought.

Show:

- Interpreted objective
- Selected strategy
- Assumptions
- Proposed query and alternatives
- Lint findings
- Reviewer findings
- What changed during revision
- Unresolved limitations
- Final status
- A permanent notice that the query was not executed

Allow the user to:

- Choose precise, balanced, broad, or compare-strategies mode.
- Lock required terms or constraints.
- Compare query versions side by side.
- Accept, edit, reject, or request another strategy.
- Provide categorized feedback such as “missed concept,” “too broad,” or “incorrect assumption.”

**Completion criterion:** A user can understand and control every consequential decision.

### Phase 8: Manage Memory Carefully

Use three distinct kinds of state:

- **Turn state:** Temporary information for the current query-design task.
- **Session state:** Visible conversation, accepted assumptions, and deliberately attached documents.
- **Long-term knowledge:** Curated dtSearch rules and examples updated only through a reviewed release.

Do not allow individual conversations to teach the system new syntax rules automatically. Uploaded documents should be visibly attached to one session and treated as untrusted data, including protection against instructions embedded inside documents.

**Completion criterion:** Tests show that information cannot leak between sessions and document text cannot override system instructions.

### Phase 9: Build an Evaluation Suite

The agent can be evaluated without connecting it to a document repository.

Create cases for:

- Clear requests that should proceed immediately
- Ambiguous requests that should trigger clarification
- Unsupported requests that should stop
- Malformed queries the parser should reject
- Competing narrow and broad strategies
- Document-based prompt injection
- Multi-turn assumption tracking
- Failed revisions and iteration limits

Measure:

- Syntax pass rate
- Coverage of user-supplied constraints
- Rate of invented facts
- Appropriate clarification rate
- Validity of reviewer corrections
- Recovery from malformed drafts
- Compliance with iteration limits
- Human acceptance/edit/rejection rate
- Latency and model cost

These measure the quality of query authoring, not search effectiveness.

### Phase 10: Conduct a Supervised Pilot

1. Start with synthetic and de-identified scenarios.
2. Have experienced eDiscovery professionals rate syntax plausibility, intent alignment, explanation quality, and usefulness.
3. Categorize failures before changing prompts or rules.
4. Version the models, prompts, parser rules, and evaluation results.
5. Expand access only after the security and quality acceptance criteria are met.

## Suggested Implementation Order

1. Security and correctness hardening
2. Agent contract and structured state
3. Stronger deterministic parser/linter
4. Bounded agent controller
5. User-visible audit trail and controls
6. Automated evaluation
7. Supervised expert pilot

## Questions Before Implementation

There are no blocking questions for creating this plan. Before coding begins, the following decisions should be confirmed:

1. Which dtSearch version and index configuration should define the supported syntax?
2. Should the application remain strictly disconnected from search indexes in all future versions?
3. Are real legal documents permitted to be sent to Anthropic or OpenAI, or should development use only synthetic or de-identified material?
4. Which eDiscovery professionals will define and approve the pilot’s acceptance criteria?

## Source Material Reviewed

This plan was prepared after reviewing:

- `Code Review/Project Summary.md`
- `Code Review/Code Review.md`
- `Code Review/Agentic Review.md`

The existing security and correctness findings explain why hardening should precede agentic features. The agentic review supports a bounded approach that improves query formulation without implying access to search results or empirical proof of query performance.
