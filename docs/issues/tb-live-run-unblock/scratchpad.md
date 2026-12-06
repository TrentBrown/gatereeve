# Decision Scratchpad - tb-live-run-unblock

**Feature start:** 2026-12-06

Working record of decisions made during this feature's lifetime. Append entries
across delivery branches and sessions. Triage at each PR boundary; promoted
entries are appended to `decisions.md`.

Each entry records **Answered by:** `human | agent`. Agent entries also record
their alternatives and **Reversibility:**; goal runs publish them on the PR.

## S1 - The mount preflight is an injectable dispatch dependency

- **Context:** `dispatchWarrenWorkflow` is exercised by about 20 lifecycle
  tests whose fakes use non-existent `/opt/...` paths and no host clone.
- **Decision:** `dispatchWarrenWorkflow` takes `mounts`, defaulting to
  `requireWarrenSandboxMounts`. Production hosts (`openWarrenOperator`) never
  set it, so every real dispatch runs the check. The pure-lifecycle fixtures
  pass a no-op; the admission recovery test runs the real check against a real
  `burrow.toml`, and `warren-mounts.test.js` covers the check through
  `dispatchWarrenWorkflow` for initial and continuation dispatches.
- **Answered by:** agent
- **Alternatives:** give every lifecycle fixture a real host clone (large,
  unrelated test churn); check only inside `admitAndDispatchWarren` (would miss
  continuations, which #233's rerun depends on).
- **Reversibility:** Reversible; one parameter.

## S2 - Host redaction also covers the lease directory and package root

- **Context:** The #249 error names the missing host paths for the operator.
  A dispatch error raised inside the coordinator can become a handback blocker,
  and the sweep posts blockers to GitHub and Slack.
- **Decision:** The sweep and coordinator-log redactors also replace the
  configured `leaseDirectory` and `installation.packageRoot`, like the other
  private host roots. The CLI output on the host keeps the full paths.
- **Answered by:** agent
- **Alternatives:** leave the paths out of the error (the operator then can't
  tell which mount is missing).
- **Reversibility:** Reversible; two redactor lists.

## S3 - The Warren bootstrap prompt is not changed

- **Context:** The prompt still tells the agent to wait up to 120 seconds for
  the lease files. It is part of the deterministic dispatch request identity
  used to reconcile a reserved dispatch across restarts.
- **Decision:** Leave it unchanged. The reconnect window lives in the
  installed package, and `delivery-warren-managed.md` tells the agent that a
  command can wait up to 15 minutes while the coordinator is replaced.
- **Answered by:** agent
- **Alternatives:** edit the prompt (would change the identity of dispatches
  reserved before the upgrade, including the parked #233 workflow's next one).
- **Reversibility:** A later versioned prompt can add it.

## S4 - A 401 under an unchanged lease token is not retried

- **Context:** A successor's server could, in principle, reuse the old port
  before it rewrites the lease file, so a request would get 401 while the file
  still holds the old token.
- **Decision:** Keep spec AC4: a 401 retries only when the lease file already
  holds a different token. Ephemeral ports are rarely reused at once, and the
  next governed call after the rewrite succeeds.
- **Answered by:** agent
- **Alternatives:** treat every 401 like a refused connection until the window
  ends (would also mask a genuinely revoked lease for 15 minutes).
- **Reversibility:** Reversible; one condition in `leaseRequest`.

## S5 - The answer path keeps its recorded inbox url

- **Context:** Boundary round 2 found that `notifyGithub` reused a stored
  (possibly loopback, pre-#248) inbox url; it now derives the link from the
  question ID like Slack and the digest. `applyAnswer` also reads the stored
  url, but only to name the question inside the continuation remedy text.
- **Decision:** Leave `applyAnswer` unchanged. The remedy text is part of the
  continuation's recorded identity, which a retried or CLI-matched answer must
  reproduce exactly, and it is read by the workload, not opened by a human.
- **Answered by:** agent
- **Alternatives:** derive it too (would change the remedy, and so the
  request identity, of an answer recorded before the upgrade).
- **Reversibility:** Reversible in a later contract version.
