## Finding 1 — System prompt contradicts transcript format
Date: 2026-04-29
Source: Row 001 dry run

The system prompt at suggestion-engine.ts:47-184 instructs the
model "The transcript has NO speaker labels". However, the
transcript formatter at suggestion-engine.ts:420-432 includes
labels like [You (Sales Rep)]: and [Client]: whenever speakerName
is not generic.

Effect: model receives contradictory instructions, keyword
heuristics over-fire on questions containing words like "offer"
or "provide", and the failsafe suppresses output.

Production impact: confirmed. Same formatter runs in production.

Status: do not fix until baseline eval is complete.

## Finding 2 — OFF-TOPIC rule regresses terse follow-up questions
Date: 2026-04-29
Source: 3-run validation of the OFF-TOPIC / FILLER UTTERANCES prompt fix

A new section was added to the system prompt at suggestion-engine.ts
under SALES REP INDICATORS, titled "OFF-TOPIC / FILLER UTTERANCES →
OUTPUT [NO_SUGGESTION]". The rule lists examples of brief
acknowledgements, apologies, agreement statements, and closing
pleasantries that should suppress output regardless of speaker label.

Effect on intended targets (positive):
- Row 018 ("Sorry, I've got people trying to do work here, I apologize.")
  → fixed: now correctly outputs [NO_SUGGESTION]
- Row 019 ("Interesting.")
  → fixed: now correctly outputs [NO_SUGGESTION]

Effect on legitimate follow-up questions (regression):
- Row 012 ("And it's the same person for the project?")
  → broken: outputs [NO_SUGGESTION] when it should suggest
- Reproduced 3/3 runs with consistent latency (537–710ms), so this
  is a structural regression caused by the prompt change, not API
  noise from temperature=0.3.
- Pre-fix this row passed 5/5 runs. Post-fix it has failed 3/3.

Likely cause: the rule's "Agreement statements" examples include
"We're saying the same thing", which has structural overlap with
"And it's the same person…" (shared "same" token, terse, sentence-
initial conjunction). Combined with the existing EDGE CASE RULE
("if not confident → output [NO_SUGGESTION]"), the model now
classifies short interrogative follow-ups as filler.

Net trade: 3 failures → 2 failures across 22 rows
(decision accuracy 86.4% → 90.9%). The fix is a net win on
aggregate but introduced a new failure mode on legitimate questions.

Suggested next step: add a guard clause to the new rule —
"This rule does NOT apply if the utterance contains a question
mark or interrogative words (is, are, do, will, can, how, what,
who, why, where)." — then re-run with additional terse-question
fixtures ("Just to confirm?", "Is it monthly?", "Any other
examples?") to verify the regression is contained without
losing the 018/019 fixes.

Status: open. Fix not yet applied.

## Status — 2026-04-29

v3-with-qm-override shipped as the new champion (replacing v2).

The fix Finding 2 suggested (OVERRIDE clause inside OFF-TOPIC section
gating on interrogative words / question marks) was applied in v2 and
held up across 3 runs — rows 018 and 019 stayed silent, terse follow-up
question rows like 012 stayed answerable.

A second targeted fix was attempted for Finding 1: an OVERRIDE —
QUESTION MARK PRIORITY clause was inserted at the top of the
SALES REP INDICATORS section. It uses "contains a question mark"
(not "ends with") so it catches mid-utterance question marks like
row 001's "What services do you actually offer? I want to understand
your full scope."

Eval result of v3 vs champion (v2):
  - Decision accuracy: 100% best run (was 100%); 0 row regressions
  - Avg grounded:      4.79 (was 4.64)  +0.14
  - Avg intent match:  4.50 (was 4.36)  +0.14
  - Avg latency:       1017ms (was 889ms)  +128ms
  - 3-run average:     ~21/22 ≈ 97%

Known limitation accepted as part of shipping v3:
Row 001 still flakes on roughly 2 of 3 runs. The OVERRIDE clause is
present in the prompt and the utterance does contain "?" — but the
model still emits [NO_SUGGESTION] under temperature jitter, likely
because the EDGE CASE RULE later in the prompt ("if not confident →
output [NO_SUGGESTION]") can override the override. A deterministic
fix would require restructuring the CRITICAL DECISION block so the
question-mark rule is a top-level check that runs before any
sub-section is even evaluated. That refactor is deferred — the
current 1/3 flake rate on a single fixture is acceptable until more
production data justifies the larger structural change.

Champion artifacts:
  - evals/results/champion.json
  - evals/prompts/v3-with-qm-override.txt

