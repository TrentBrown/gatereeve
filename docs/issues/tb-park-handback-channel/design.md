# Design - tb-park-handback-channel

**Status:** approved (gate passed 2026-12-04)

Source: `interview.md` (D1–D9, closed 2026-12-04). Program: #219 (P1).

## Problem

An autonomous GateReeve run on Warren that genuinely can't continue "parks": its workload ends, a checkpoint and a handback record are kept, and only a human grant resumes it. Today nothing closes that loop.

- **Nobody notices.** `gatereeve warren coordinate` and `observe` are foreground commands with a 30-minute limit (`cli/src/commands/warren.js:54-71`). A park after they stop sits in the host ledger until someone runs `status`.
- **Nobody is told.** Warren only knows queued, running, succeeded, failed and cancelled, so a park looks like an ordinary finish. Warren's notification sinks exist only on the roadmap.
- **Answering is expert work.** Resuming means hand-writing grant JSON for `gatereeve warren extend`, then running `continue` on the host.
- **Authority questions that could be decided in advance park instead.** Examples are continuation budgets, code-health opt-outs, CI remedies and low-severity follow-ups. In T3 goal runs these make up most parks.

## Intent

Turn a park into a short, reliable round trip. The human hears about it on their phone within minutes, answers in one place, and the run resumes from its checkpoint with no further intervention.

Parks should be rare. The channel is built for exceptions, and measured triggers decide whether to invest in faster two-way traffic (D1, D2):

| Band | Share of runs with at least one park (rolling 10, later 20) | Response |
|---|---|---|
| Target | ≤10% | Continue |
| Bearable | ≤25% | Improvement work starts |
| Faulty | ≥50% | Stop scaling up runs; fix first |

Any park reason seen three or more times gets an explicit disposition: a grant policy, a GateReeve fix, or "genuine judgment, keep." Faster answering is the last resort. GateReeve false blocks, genuine parks and crashes are counted separately. A baseline park rate for T3 goal runs is measured before Warren runs scale up (#219 park-reason analysis).

## Chosen shape

### 1. The structured park record (D1)

Every park, whether in GateReeve goal mode or under Warren management, produces a machine-readable record, not only prose:

- **question:** what is needed, in one or two sentences;
- **context:** the blockers, evidence links, PR/issue, run and checkpoint IDs;
- **options:** each with a label, its consequences, and **what it authorizes**, as a grant fragment;
- **recommended default**, with the reason;
- **reason class**, for D2 counting: authority, genuine judgment, GateReeve false block, external failure, or ambiguity/clarification.

It's rendered as text everywhere in v1. Its structure lets later quick-reply surfaces be added without redesign.

### 2. The sweep: what notices (D5)

A new one-shot command, `gatereeve warren sweep --host-config …`, runs every few minutes from a **Dagu job on Playpen**. For each active workflow in the host ledger, it:

1. **New park:** posts the question to the Warren inbox, comments on the GitHub issue (or the PR once one exists) as the permanent record, and sends the Slack DM. Each happens **exactly once**, recorded as a notification entry in the durable lifecycle ledger.
2. **Answered question:** reads the answer and resumes (step 4 below).
3. **Withdrawn question:** latches cancellation through the existing cancel path.
4. **Dead controller:** restarts `coordinate` for a workflow whose controller has died, using the existing `--recover-controller` checks.
5. **Daily digest:** once a day, one Slack DM listing open questions older than 24 hours, oldest first, with their ages (D8).

The sweep is the only thing that posts park notifications. Its state is the ledger, so a missed or duplicated sweep is harmless.

### 3. Notification (D3, D4)

- **GitHub comment:** the record. It renders the park record, @-mentions the human, and links to the inbox entry. After answering, a follow-up comment gives the answer, any amendment diff, any policy snippet, and the new run.
- **Slack DM:** the interrupt, sent through the existing Daily Brief bot Fleet uses (`SLACK_BOT_TOKEN`, `SLACK_TARGET_USER_ID` from Dagu's private environment on Playpen). It's one line plus a link to the question's Warren console page. A Slack failure is reported but never changes run state, as in Fleet.

### 4. The Warren questions inbox (D6)

A generic, GateReeve-agnostic addition to the Warren fork:

- **API:**
  - an authenticated controller posts a question (structured record, project, and the last run's ID) and gets an ID back;
  - it reads answers;
  - it withdraws or closes a question with an outcome link.
- **Lifecycle:** open, then answered or withdrawn. **The run stays terminal.** Warren's removed `paused` run state is not revived, because a GateReeve park ends the workload, and one workflow spans several Warren runs.
- **Console:** a "Needs input" list showing each question's age, and a question page with the options, a free-text note, and "withdraw". After answering, the page shows the outcome, the amendment diff and any policy snippet.
- **Authority in v1:** reaching and signing in to Warren over the tailnet counts as the human. The answer's provenance (question ID, answer ID, timestamp, Warren user) is recorded in the GateReeve grant.

### 5. Answer to resume (D6, D7)

The next sweep turns an answer into the existing human authority and resumes from the checkpoint:

| Answer kind | Becomes |
|---|---|
| Choose an option | The option's grant fragment, e.g. an allowance extension, accept-risk, or remedy |
| Direction (free text) | Guidance passed to the continuation; requirements unchanged |
| Amendment, any size | A human `amend` decision recording the note word for word, bound to the question and answer IDs; existing amendment machinery re-pins the changed documents |
| Stop | Cancellation, or "handle in T3", which leaves the workflow parked and closes the question |

Safeguards for amendments:
1. The note is recorded word for word.
2. The continuation restates it as a spec diff, which is shown in the GitHub comment and in the PR explainer under "requirements changed mid-run by human answer".
3. The continuation first checks the amendment is clear enough. If not, it parks again with a specific clarifying question that has options, rather than guessing.

A late answer first catches up with target drift through the existing `continue-target` handling, then acts. Being stale never causes a fresh park. Retained state for open parks is kept indefinitely. Withdrawal frees it only after harvest (D8).

`gatereeve warren answer <workflow> --option <n> [--note …]` is the fallback answer path, with the same semantics. T3 can drive it.

### 6. Minimal policy file (D9)

A host-side policy file, edited by hand, that dispatch reads into every grant. It covers only four known kinds:

- continuation allowance;
- code-health opt-out (where #216 option B moves it);
- CI remedy policy (subsuming today's ad-hoc `--ci-remedy-policy`);
- accept-risk for low-severity follow-ups.

After an *authority* answer, the inbox page and the GitHub comment show a **paste-ready policy snippet** that would have pre-authorized it. The console never writes policy. Snippets make repeat answers visible, which is the D2 repeat trigger. Amendments and direction get no snippet.

### Component split

| Repo | Work |
|---|---|
| Warren fork | Questions table and API, console "Needs input" list and question page, docs |
| GateReeve | Structured park record; `warren sweep`; notification ledger entries; GitHub and Slack rendering; answer → grant/amend translation; `warren answer`; policy file and dispatch merge; snippet generation; park-reason classification |
| Fleet / Playpen | Dagu job definition for the sweep, reusing the existing Slack environment |
| gatereeve-telemetry | (Follow-on, #32) harvest park records and reasons for D2 counting |

## Alternatives considered

- **Building first for two-way traffic** with structured quick replies, mobile buttons and fast turnaround. Rejected for v1 (D1): it optimizes a symptom. The structured record keeps it cheap to add later if D2's triggers say so.
- **GitHub only, relying on GitHub's notifications.** Rejected (D3): noisy and easy to miss.
- **An always-on coordinator service** (systemd). Deferred (D5): a new process to supervise. A Dagu sweep has a delay of a few minutes, which is acceptable for parks that wait hours, and reuses Fleet's pattern.
- **Warren pushing events or webhooks to GateReeve.** Deferred (D5): tighter coupling and new Warren work.
- **Answering by GitHub comment command** (`/gatereeve answer 2`). Rejected for v1: agents use the human's `gh` token, so comment authorship proves nothing without a separate identity scheme.
- **CLI or T3 only in v1, with the inbox in v2.** Rejected (D6): the human chose to bite the bullet. The CLI remains as the fallback.
- **Reviving Warren's `paused` run state.** Rejected: GateReeve parks end the workload, and a workflow spans several runs.
- **Restricting amendments to small ones, or sending all amendments to T3.** Rejected (D7): every run ends at an unmerged PR the human reviews, so the worst case is wasted work. Safeguards address the real risks.
- **An "apply to future runs" checkbox that writes policies from the console.** Rejected for v1 (D9) in favour of paste-ready snippets: the human stays in control and nothing new needs authorizing.
- **Designing the full grant-policy system now.** Deferred (D9): policy kinds should come from observed parks.

## Constraints

- **Separate responsibilities.** GateReeve's ledger and store stay authoritative for workflow state and authority. Warren is only the inbox and display. The Warren addition is generic and has no GateReeve knowledge.
- **Warren core changes only for a demonstrated missing contract.** The inbox qualifies: the "question" contract no longer exists. Prefer an extension if the seam allows; a first look suggests it doesn't yet (no general loader or UI hook, `docs/design/extensions.md`).
- **The sweep is idempotent and safe to restart.** It posts at most once per park per channel, and never dispatches without a recorded answer.
- **No weakening of existing gates.** Independent review, exact-head CI qualification, source binding and merge authority are unchanged. The endpoint stays an unmerged PR.
- **Program rules (#219):** fail safe, then fix yourself; authority decisions happen before dispatch; the run's recorded state chooses the guidance.
- **Single-host scope as in #213:** Playpen, one dedicated Warren project per workflow, recovery on the same host.
- **Secrets:** Slack and Warren credentials come from Dagu's private environment and host config. They never appear in comments, questions, events or logs.

## Open risks

- **The extension seam may not fit,** so the inbox would land in the fork's core. That's a slightly larger divergence from upstream. Upstream is archived, so the cost is low.
- **Ambiguous amendments** could cause extra round trips if the clarity check is too lax (wrong work) or too strict (repeated parks). Watch the amendment parks in early runs.
- **The v1 tailnet trust model** must be revisited before any non-private user or host can reach Warren.
- **The park-reason taxonomy** may be wrong at first. Classification quality drives D2's decisions. Who assigns the reason (agent or sweep) is decided at spec.
- **The policy file's format and location** are undecided. Dispatch merge rules must be clear about precedence with explicit per-run grants.
- **Dependencies:** #216 option B (opt-out as policy) and P0 thread 1 should land first. Telemetry #32 is needed for automated D2 counting; until then counting is manual.
- **Notification drift:** a GitHub comment or Slack DM can fail even when the inbox post succeeded. The ledger must record each channel separately so the sweep retries only what failed.

## Changes

### C1 — 2026-12-04: snippets only for authority answers a policy kind can express (in-mandate amendment)

**Answered by:** agent (goal run; recorded as an `amend` under the goal mandate)

- **Snippet rule:** a paste-ready policy snippet follows an authority answer only when a policy-file kind can express it: a continuation allowance extension, or a CI remedy for a named job and step.
- **Code-health opt-out:** this is a pre-dispatch policy only (#216 option B, PR #222). A mid-run answer can't opt out, so no snippet applies.
- **High follow-ups:** an authority answer accepting risk on, or filing new work for, a high follow-up gets no snippet. PROTOCOL forbids a default decision for highs, so no policy could have pre-authorized it.
- **Fourth D9 kind:** accept-risk on low follow-ups is already the built-in default (`follow-ups.js:53-58`, applied by Warren finalize), so the policy file needs no key for it.
