# Decisions - tb-live-run-unblock

**Feature start:** 2026-12-06

Permanent record of decisions promoted from `scratchpad.md` and the agent
answers in `interview.md`. All are **Answered by: agent** in this goal run;
alternatives and reversibility are in the source entries.

## DEC-1 - Leases belong to the live writer (interview D2–D5, D14, D16)

No coordinator removes `checkpoint.json` or `review.json` while the ledger
records their writer as active. `--timeout-seconds` bounds only the
coordinator's own waits. A coordinator that stops hands off (lock released,
files kept); a successor settles the lease directory and adopts the active
writer's leases by atomic replacement. A signal is treated like a crash.

## DEC-2 - The workload rides out a handoff (D6, D7, S4)

Workload transport calls retry for up to 15 minutes, re-reading the lease
file, only for requests that cannot have reached a host. A 401 retries only
when the lease file already holds a new token. The sweep's existing restart
starts the successor.

## DEC-3 - Two-step Slack record (D9, D15)

`pending` (`twoStep`) then `sending`; a leftover marked `pending` is retried,
a leftover `sending` or unmarked `pending` becomes `uncertain`.

## DEC-4 - Console links (D10)

Optional host-config `consoleUrl` (non-loopback `https:` origin); no link
rather than a loopback one.

## DEC-5 - Mount preflight before dispatch (D11, S1, S2)

Every dispatch checks the project's `burrow.toml` `read_only_paths` with
Warren's rules before reserving anything. The check is an injectable dispatch
dependency that production never overrides; the lease directory and package
root join the host redactor's private paths.

## DEC-6 - Bootstrap prompt unchanged (S3)

The dispatch request identity is preserved, so dispatches reserved before the
upgrade (including the parked #233 workflow's next one) still reconcile.

## DEC-7 - The answer path keeps its recorded inbox url (S5)

Human-facing links are derived from the question ID at send time; the
continuation remedy text keeps the url recorded with the answer, because it is
identity-bound and read only by the workload.
