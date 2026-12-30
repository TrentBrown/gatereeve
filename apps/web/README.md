# GateReeve web observer

A single operator can follow GateReeve work on one host. Web reads existing Core stores and working documents. It has no dispatch, approval, terminal, notification or provider configuration surface. Desktop remains available during evaluation.

## Local verification

Use Node 24, Git and npm. From this directory run

```sh
npm ci
npx playwright install chromium --only-shell
npm test
```

Browser tests intercept requests to a fictional origin. They use synthetic evidence. The service test creates an isolated Unix socket. Run `node --test cli/test/current-observer.test.js` from the repository root for real, disposable local stores. The paired boundary case lives in `cli/test/current-core.test.js`. The feature’s [visual comparison](../../docs/issues/tb-gatereeve-desktop-redesign/visuals/implementation/README.md) records the design targets.

## Private service contract

Deployment requires a separate operator decision. Run one instance as the account that owns the authorized local projects and private Core store root. Core checks the numeric owner. Use a sandboxed service process with read-only mounts for the project trees, Git metadata and run stores, no inherited environment secrets and no access to agent sockets or unrelated home files. Do not relax Core ownership checks or share stores between accounts. Keep the working roots private and trusted. This process uses Core’s native project discovery and Git readers. Do not serve arbitrary user checkouts or mount any credentials. Disable outbound network access for the observer. Keep the desktop and existing automation on their current paths.

1. Install with the lockfile and run `npm run build`. Keep the repository layout intact. The service imports the canonical readers using relative paths.
2. Set `GATEREEVE_WEB_HOME` to an absolute canonical mode 0700 directory owned by the service user, outside the discovery roots. Only this directory needs to persist writes. Point `GATEREEVE_RUN_STORE_ROOT` at the approved store root if it differs from Core’s default. Test permissions under the service identity.
3. Set `GATEREEVE_WEB_ORIGIN` to the exact private HTTPS origin without a trailing slash and `GATEREEVE_WEB_USER` to the exact expected Tailscale login. Run `npm start -- /absolute/workspaces /another/project`. Supply individual roots or their immediate parent directories. For nested workspaces, enumerate the intended roots explicitly. Only one process may own a preference file.
4. Bind a trusted local ingress to the owner-only `observer.sock` in the state directory. The service opens no TCP port. The ingress must authenticate the Tailscale peer, remove any client-provided identity headers, inject one verified `Tailscale-User-Login`, preserve the private Host and Origin, and refuse all other identities. Run the socket connector under the service identity. Never forward a user-provided claim or expose an intermediate TCP listener. A process able to access the socket has the trust of the ingress. Keep that account isolated. If these requirements cannot be met, leave routing disabled.
5. Before cutover, verify access on the Mac and a second device. Try a wrong account, missing identity and a forged header at the ingress. Check page, assets, selected evidence, refresh and preference writes. Confirm refusal from outside the tailnet. Confirm the process sees only the expected projects. A session loss must clear the browser on its next request.

Optional local `links.json` in the private directory contains an array of objects with `project` (the opaque store ID in the selected URL), `run` and `url`. Use only operator-verified GitHub issue, PR or full commit links or private HTTPS T3 thread URLs ending in `/threads/<id>` on a ts.net hostname. These links give context. Only the recorded ready PR is a review destination. Omit this file to run independently.

## Reading and recovery

The root always opens Overview. Use Edit for archived and hidden projects. Selections update the per-project bookmark. Each tab owns its URL. The observer reconciles on a five-second interval after each response. Trends use charged rounds and evidence IDs. Unavailable correlation remains unknown. Source text for diagrams stays readable. Only simple Mermaid arrows render graphically. Raw prompts, commands and provider streams are withheld. Pattern redaction is a precaution. Treat all displayed material as private.

Stop ingress first on failure. Send SIGTERM to the process. Verify it exited before moving a stale socket aside. Keep the private preference file for rollback, or move it aside with the observer stopped to reset viewing preferences. Restore the previous build and verify denied access before enabling ingress. No run-store migration is required. Never modify workflow records to fix an observer error.

Before retiring Desktop, reconcile its project paths against the inventory, resolve ambiguous origins, migrate meaningful preferences, check surviving documents and traces project by project, and get separate cutover approval.

### Interpreting an observation

Core orders current blockers before future requests. Partial coverage means records could not be read, even if there are no known requests. A closed slice keeps the policy and reviewer selection at closure. A current check can qualify an exception while a failing review remains visible. Conflicting reviewer dispositions leave a disputed finding and an unknown distinct count. A later report cannot establish a reopening across that gap.

The server filters structured evidence before serialization. For private documents it examines credential labels, paired name and value fields, continuation blocks, prose assignments and Markdown tables before display. Trace excerpts use stricter filtering before clipping. Free-form text can still contain unrecognized sensitive material. Keep credentials out of source documents and restrict access to the operator.
