# Issues - tb-park-handback-channel

**Feature:** `tb-park-handback-channel`
**Spec:** [`spec.md`](spec.md)
**Plan:** [`plan.md`](plan.md)
**Created:** 2026-12-04

Operational task breakdown derived from the plan. GitHub issue: #224.

## I-1 - Park record module and goal.park question

- **Status:** done (PR #225; I-5 in Warren #13, I-6 in Fleet #55)
- **Estimate:** 1 day
- **Plan steps:** P1, P2
- **Rubric criteria:** R1, R2
- **Depends on:** none
- **PR:** -

Add `warren-park.js` (schema, cause table, `parkId`, standard options) and make `goal.park` take a required structured `question`, with no `pr` inside a managed workload. Update PROTOCOL.md, the goal skill and the controller prompt. Stage the protocol copies.

## I-2 - Ledger records and policy file

- **Status:** done (PR #225; I-5 in Warren #13, I-6 in Fleet #55)
- **Estimate:** 1.5 days
- **Plan steps:** P3, P4
- **Rubric criteria:** R2, R9, R10, R11, R12, R14
- **Depends on:** I-1
- **PR:** -

- **Ledger:** add `list()` and the park, notification, answer and digest records. Record the park record on every handback.
- **Policy:** add `warren-policy.js` (validation, snapshot, precedence, the three kinds, snippets) and the host-config `policyFile` key.

## I-3 - Questions client, channels and sweep

- **Status:** done (PR #225; I-5 in Warren #13, I-6 in Fleet #55)
- **Estimate:** 2 days
- **Plan steps:** P5, P6, P7
- **Rubric criteria:** R3, R4, R5, R6, R7, R12, R14, R18, R20, R21
- **Depends on:** I-2
- **PR:** -

- **Client and channels:** add `warren-questions.js` (AC5 client, GitHub comment and Slack transports, rendering).
- **Sweep:** add `warren-sweep.js` and the `warren sweep` command: notify, answer translation, withdrawal, recovery and digest.

## I-4 - Amendment path, answer CLI, contract test and docs

- **Status:** done (PR #225; I-5 in Warren #13, I-6 in Fleet #55)
- **Estimate:** 1.5 days
- **Plan steps:** P8, P9, P10
- **Rubric criteria:** R8, R13, R15
- **Depends on:** I-3; the Warren sibling PR (R15 only)
- **PR:** -

Add the amendment prompt and publication section, `warren answer`, the Warren contract test and USER-GUIDE docs.

## I-5 - Warren questions inbox (sibling run, TrentBrown/warren)

- **Status:** done (PR #225; I-5 in Warren #13, I-6 in Fleet #55)
- **Estimate:** 2.5 days
- **Plan steps:** P10 (contract counterpart)
- **Rubric criteria:** R15, R19
- **Depends on:** this run's implementation authorization
- **PR:** -

A separate full-rigor GateReeve run in a Warren worktree. It adds the questions table (SQLite and Postgres, with RLS), the AC5 routes and capability, the console "Needs input" list and question page, the design record and the PHILOSOPHY amendment (S1).

## I-6 - Fleet Dagu sweep job (sibling run, TrentBrown/fleet)

- **Status:** done (PR #225; I-5 in Warren #13, I-6 in Fleet #55)
- **Estimate:** 0.5 day
- **Plan steps:** after the GateReeve release
- **Rubric criteria:** R16, R17
- **Depends on:** the released GateReeve with `warren sweep`
- **PR:** -

Add `resources/dagu/gatereeve-warren-sweep.yaml` (every 5 minutes, `overlap_policy: skip`, Slack environment, crash handler) with a pinned-text test, and update `validate-dagu-template.sh` and the docs. Installing it on Playpen is a separately authorized deployment.
- **R16:** after installation, check `dagu validate` and collect the first scheduled run's redacted log.
- **R17:** deliberately park a test workflow on Playpen, collect the inbox question, the GitHub comment URL and the DM timestamp, answer it in the inbox, and record the resume from its checkpoint.
