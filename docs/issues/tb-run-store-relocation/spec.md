# Spec - tb-run-store-relocation

**Feature:** `tb-run-store-relocation`
**Created:** 2026-11-28

## Summary

GitHub issue #173, with #174's surviving cleanup rule folded in (tracking
#150). When this branch is complete:

- a GateReeve run store (workflow database, `objects/`, progress, handoff
  reports, runner comparison key) lives in a persistent per-user root outside
  every checkout, so removing a worktree can't remove run data;
- a feature's store is computed from the repository's canonical remote and the
  feature ID. No pointer in a worktree is read;
- each store records its origin. The telemetry harvester attributes stores by
  that record, and records harvest receipts in the root;
- existing in-worktree stores move to the root on their next write, or by
  `gatereeve store migrate`;
- `gatereeve store sweep` deletes a store only after a current receipt covers
  its last change, and only with the human's confirmation.

The controlling design is `design.md`. The decisions are in `interview.md`
(D1 to D35). The run has mandated autonomy, with the human's goal and 10
constraints in its grant. The design gate passed at review round 5, which
assessed the mandate as PASS and raised 3 medium findings (F1 to F3). The
criteria AC7, AC13 and AC6 resolve them, as noted there.

## Definition of Done

The global Definition of Done in the software development workflow applies.
It is `resources/protocol/DEFINITION-OF-DONE.md` in the workflow plugin, and
boundary reviewers receive it with the review packet. Project-specific items:

- The desktop protocol projection (`apps/desktop/resources`) is regenerated
  from `plugin-src` (`node apps/desktop/scripts/stage-protocol.mjs`), and its
  check passes.
- Every new CLI test file starts with `import './helpers/private-scratch.js';`
  and resolves CLI paths from `import.meta.url`.
- `PROTOCOL.md`, the user guide and the CLI help describe the store root,
  migration, `store migrate` and `store sweep`.
- The exact harvester contract is kept in the repository as
  `plugin-src/shared/resources/RUN-STORES.md`, matching `design.md`, "Exact
  contract for the harvester".
- Public issue and PR text holds no local paths, hostnames or other projects'
  names.

## Failure model

Handled conditions:
- Linux and macOS hosts, with the root on the same device as the checkout, or
  on a different one (cross-device migration).
- A process started without a shell environment (systemd user unit, launchd
  job). It resolves the default root from the home directory alone.
- Repositories whose configured remote is an `scp`-like, `ssh://`, `git://`,
  `http(s)://`, `file://` or local-path URL, or that have no remote; and
  multi-repository workspaces.
- Feature IDs that contain `/`.
- Up to 2 linked worktrees of one checkout working on the same feature at once,
  sharing its store.
- Old in-worktree stores in these forms:
  - with a current or earlier-contract database;
  - with objects but no database;
  - with only scratch entries (runner key, progress files);
  - holding a tracked `.gitignore`;
  - with open jobs whose owner process is alive, verifiably gone, or
    unrecorded.
- Interruption (process killed) at every step of creation, migration and
  removal, including while holding the maintenance lock.
- A harvest that runs while a store is written, migrated or removed.
- A cleanup sweep that runs while another process writes the same store.

Outside the model, GateReeve detects and refuses with a clear error, never a
silent best effort:
- A root that is a symbolic link, not owned by the user, has group or other
  permission bits, spans devices, fails the `owner.json` identity check, or
  sits inside a git working tree: every operation that needs the root fails,
  naming the root and the reason.
- A store whose `origin.json` is missing, invalid, or names another repository
  key or feature: the operation fails, naming the store. Nothing is repaired.
- A store already under the root while the current worktree still holds an old
  store for the same key (a conflict): writes from that worktree are refused,
  naming both locations. The old store is never merged, overwritten or deleted.
- An old store elsewhere among the repository's linked worktrees when a new
  store would be created: creation is refused, naming that worktree and
  `gatereeve store migrate`.
- A maintenance lock whose holder can't be attributed (no owner record) for
  more than 5 seconds: the operation fails, naming the lock path for the human.
- An old store in an independent clone, which GateReeve doesn't scan for (D29):
  it is detected only when that clone's store later meets the root store, and
  is then treated as a conflict, as above.
- A process stalled for more than 3 seconds between opening an old database and
  beginning its transaction, during a cross-device migration (D32): an accepted
  residual risk.

## Acceptance Criteria

- **AC1. Root.** The root is `GATEREEVE_RUN_STORE_ROOT` when set. Otherwise it's
  `<home>/.local/share/gatereeve/run-stores`, from `os.homedir()` alone, on
  Linux and macOS, ignoring `XDG_DATA_HOME`.
  - It is created on the first store creation with mode 0700. Its parents are
    created as needed. Inside it go `stores/` and `receipts/` (0700), then
    `owner.json` (mode 0600, published by rename) holding exactly
    `{"kind":"gatereeve-run-stores/1","uid":<int>,"dev":<int>,"ino":<int>}`.
  - It is used only when it passes the identity check of the design's exact
    contract.
  - It is refused when its real path, or one of its 1 or more ancestors up to
    the filesystem root, holds a `.git` entry (failure model).
- **AC2. Keys.** The repository key of a single-repository workspace comes from
  its configured remote (default `origin`):
  - an `scp`-like, `ssh://`, `git://` or `http(s)://` URL becomes `host/path`,
    without user info, port, trailing `/` or `.git`, lowercased;
  - a `file://` or local-path remote becomes `file/<absolute path>`;
  - no remote becomes `local/<sha256 hex of the original checkout's real path>`.

  A multi-repository workspace's key is `multi/` followed by its repositories'
  keys, sorted and joined with `+`. `storeKey` is the lowercase hex SHA-256 of
  the UTF-8 bytes of `<repositoryKey>/<featureId>`. At least 8 URL forms of one
  repository yield one key.
- **AC3. Creation.** `run.start`, and a `run.resume-current` that starts a fresh
  run, create the store under the maintenance lock. They stage it in
  `stores/.incoming-<storeKey>/`, write `origin.json`, then publish it by
  rename.
  - `origin.json` has exactly the fields `originVersion` (1), `storeId` (a
    UUID), `storeKey`, `repositoryKey`, `featureId`, `checkout`, `workspace`
    (absolute real paths), `createdAt` and `migratedFrom` (`null`, or
    `{stateFolder, method, movedAt}`).
  - The database refuses to create a missing store directory. Object, progress,
    handoff and runner-key writes never create the store directory itself.
  - Starting a run creates nothing under the worktree's `.gatereeve-current/`
    and writes no `.gitignore` there.
  - Every other write operation without a store fails as it does today with no
    run.
- **AC4. Use.** For a store under the root:
  - The database, `objects/`, `progress/`, `handoff/` and
    `runner-comparison.key` are read and written in the store directory.
  - Feature documents and candidate capture still read the feature home.
  - Run-area paths that callers spell `.gatereeve-current/<rest>` resolve to
    `<store>/<rest>`.
  - Opening a store whose `origin.json` names another key or feature fails.
  - `status` reports
    `runStore: {root, storeKey, directory, location: "root" | "legacy" | null, conflict}`,
    and its `database.path` is inside that directory.
  - `review-activity.js` changes only in where the progress folder is resolved.
- **AC5. Shared run.** Two linked worktrees of one checkout on one host, on the
  same feature, resolve the same store and see the same current run. A second
  `run.start` is refused with "use run.resume-current". Writes from both are
  serialized by the event-sequence check.
- **AC6. Migration on write.** Before a write operation, an old store (a
  worktree `.gatereeve-current/` holding 1 or more entries besides
  `.gitignore`: database, objects, or other entries) with no store for its key
  is moved. This resolves round-5 F3. The move:
  1. Takes the maintenance lock.
  2. Applies the open-job rule: a job whose recorded owner process is alive
     refuses; a verifiably gone owner proceeds with the job still open; a job
     without an owner record refuses unless `--open-jobs` was given to
     `store migrate`.
  3. Writes the intent record `stores/.migrating-<storeKey>.json`.
  4. Detaches the old folder in 1 rename, into `stores/.incoming-<storeKey>/`.
     Across devices, it renames the folder to
     `<featureHome>/.gatereeve-moving-<storeKey>/` instead and copies.
  5. Recreates `.gatereeve-current/` holding only its `.gitignore` copy.
  6. Writes `origin.json`, with `workspace` set to the old folder's workspace
     and `migratedFrom` recorded.
  7. Publishes by rename.

  `git status` of the worktree is the same before and after. Read-only
  operations (`status`, `read`, `review.progress`) read an old store in place
  and never move it.
- **AC7. Cross-device copy and recovery** (resolves round-5 F1). In copy mode:
  - If the store has a database, migration holds `BEGIN EXCLUSIVE` on the
    detached copy while it copies the database, its `-wal` file (not `-shm`)
    and every other entry.
  - It verifies each copied file's SHA-256, deletes the detached folder with
    its database last, and holds the lock 3 seconds past deletion before
    closing.
  - The intent record names a `phase`, rewritten by rename as it advances:
    `detached`, `copied`, `verified`, `published`.
  - Recovery, under the lock, by the next write for that key or by
    `store migrate`:
    - from `detached` or `copied`, it clears the staging copy and copies again
      from the detached source;
    - from `verified`, it finishes deleting the source and publishes without
      copying;
    - from `published`, it removes the intent record.

  A test interrupts at each of the 4 phases and recovers to 1 published,
  complete store with 0 databases left in the worktree.
- **AC8. Other worktrees and conflicts.**
  - Before creating a store, GateReeve checks each worktree in
    `git worktree list` for an old store of the same feature (as AC6 defines
    one). If one exists elsewhere, creation is refused, naming that worktree.
  - When a store exists and the current worktree also holds an old store for
    its key, writes from that worktree are refused, naming both. `status`
    reports `conflict`. Nothing is moved, merged or deleted.
- **AC9. `gatereeve store migrate`.**
  - With no argument, it moves the current feature's old store.
  - `--all <checkout>` moves every idle old store in that checkout and its
    linked worktrees.
  - It reports per store: `moved` (rename or copy), `already moved`,
    `conflict`, `refused: <reason>` or `recovered`.
  - `--json` prints the same as structured data.
  - `--open-jobs` applies only to jobs without an owner record.
- **AC10. Write path re-check** (D22). Once every write transaction holds
  `BEGIN IMMEDIATE`, it compares the canonical database path's device and inode
  with the file it opened. On a difference it rolls back and fails, naming the
  store. A test renames the store between opening and beginning, and the write
  fails with 0 rows committed.
- **AC11. Fingerprint.** An exported function computes the design's
  `fingerprintVersion` 1 shape for a store: `databases` (only the
  highest-numbered `workflow.sqlite.current-<N>`), `runs` and `tables` with the
  exact row encoding, and `objects` over every 64-hex name.
  - Fixed test vectors include an empty table (`sha256("")`), an integer, a
    NULL, a text value holding JSON, and astral characters ordered by SQL
    primary key.
  - The vectors produce the documented digests.
  - Rewriting the WAL (a checkpoint) changes 0 fingerprint values.
- **AC12. Receipt currency.** A receipt at `receipts/<storeKey>.json` is current
  only when all of the following hold:
  - it parses to the design's receipt schema;
  - its `storeId` and `storeKey` equal the origin's;
  - its `databases` has exactly 1 entry, deep-equal to the live one;
  - its `objects` equals the live object list.

  Fields outside the schema and `.tmp-*` files are ignored. GateReeve writes 0
  receipts.
- **AC13. Maintenance lock** (resolves round-5 F2).
  - Creation, migration, removal, recovery and receipt pruning take
    `<root>/.maintenance-lock/`, with an owner record of process ID and start
    time.
  - A waiter keeps waiting while the holder is verifiably alive.
  - A holder verifiably gone (its recorded start time no longer matches) is
    taken over, and the takeover is reported. The idempotent recovery of AC7
    and AC15 then runs.
  - A lock with no owner record for more than 5 seconds fails, naming the lock
    path (failure model).
  - A test kills a holder mid-migration and mid-removal, and the next operation
    recovers within 10 seconds.
- **AC14. `gatereeve store sweep` preview.** It lists every store with:
  - feature, repository key, checkout, phase (or `no run`), last change and
    `storeKey`;
  - one harvest state: `harvested`, `changed since harvest`,
    `never harvested`, `receipt unreadable` or `objects not harvested: <n>`.

  A store is `removable` only when all of the following hold:
  - its receipt is current;
  - its run is complete, or it hasn't changed for at least 30 days;
  - its entries are within the closed set (database files of 1
    `workflow.sqlite.current-<N>`, `objects/`, `progress/`, `handoff/`, runner
    key and pending files, `origin.json`, `.gitignore`, `.pending-*`);
  - its database records 0 open jobs.

  Otherwise its reason is listed, for example
  `earlier-layout database: not harvested by design`. The preview writes
  nothing. `--json` prints structured data.
- **AC15. Removal.**
  - `--apply` removes `removable` stores, each after a `y` at a per-store
    terminal prompt. `--remove <storeKey>...` removes the named removable
    stores without a prompt.
  - There is no `--yes`. `--apply` without a terminal is refused.
  - The prompt and preview say removal is permanent, and that harvested
    telemetry is redacted and is not a backup.
  - Each removal runs under the lock:
    1. rename to `.removing-<storeKey>-<storeId>`;
    2. `BEGIN EXCLUSIVE` on its database, then re-check the AC14 conditions and
       the fingerprint;
    3. on a difference or a failure, rename back and report;
    4. otherwise, rename to `.deleting-<storeKey>-<storeId>`, delete the
       receipt when its `storeId` matches, then delete the folder.
  - Recovery restores a `.removing-` folder when no store holds its key, and
    finishes a `.deleting-` folder.
  - Under the lock, the sweep also deletes receipts whose `storeId` no store,
    `.incoming-`, `.removing-` or `.deleting-` folder of that key holds.
- **AC16. Worktree sweep.**
  - `gatereeve worktree sweep` no longer reads or mentions `harvested.json`.
  - It lists a worktree's old store (AC6 definition) or a
    `.gatereeve-moving-` folder as `workflow-state-not-moved`, with
    `(conflict)` when the root holds that key. A `.gatereeve-current/` holding
    only `.gitignore` isn't listed.
  - "GateReeve run complete" is read from the feature's root store, or from an
    old in-worktree store when that hasn't moved.
- **AC17. Desktop.** The desktop watches the snapshot's
  `runStore.directory` as well as the feature home, and refreshes on a change
  in either within its existing debounce. The projection is regenerated.
- **AC18. Test isolation.** The private-scratch helper and the isolated test
  runner set a private `GATEREEVE_RUN_STORE_ROOT` for each test process. A test
  asserts that the variable is set, and points outside the default root, in
  CLI test processes.
- **AC19. Compatibility.**
  - The contract stays `gatereeve/current/8` and the database name is
    unchanged.
  - Existing CLI, desktop and plugin tests pass. Their only changes are where a
    test finds or tampers with store files.
  - #147's retained-activity reconstruction test passes against a store under
    the root.
- **AC20. Records and public text.**
  - The #173 and #174 issue bodies are updated to the folded scope.
  - The PR closes #173 and #174.
  - `RUN-STORES.md` holds the exact contract.
  - A recorded check reads the PR's state and scans its title, body and the
    issue bodies for local home paths and this host's name, with 0 hits.

## Rubric

A row that can only be checked after merge (release, deployment or live
acceptance) starts its criterion with `After merge:`. Boundary reviews leave
such rows out.

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 root | Env and default resolution (default from home only, `XDG_DATA_HOME` ignored); lazy creation with 0700 dirs, `stores/`, `receipts/` and the 4-key `owner.json`; identity check accepts a pre-boot device change and refuses symlink, wrong mode, wrong owner record, spanning devices and a root under a `.git` ancestor (failure model) | A different default, XDG honored, a missing area, a wrong owner schema, or one of the 6 refusals accepted | Unit tests for root resolution and identity |
| R2 | AC2 keys | At least 8 URL forms of one repository map to one key; `file`, `local` and `multi/` forms match the spec; `storeKey` equals a fixed test vector; a `/` in a feature ID gives a flat folder | Two forms of one repository differ, a form keeps user, port, case or `.git`, or the hash input differs | Unit tests with vectors |
| R3 | AC3 creation | Start and fresh resume publish via staging with the 9-field origin; a kill before publication leaves 0 stores under a non-dot name; database, object, progress, handoff and key writes refuse a missing store directory; the worktree gains 0 files under `.gatereeve-current/` | An origin-less published store, a store created by a non-start write, a missing origin field, or a worktree file written | Adapter and store tests |
| R4 | AC4 use | Every run-area file of a full fixture run (database, objects, progress, handoff, key) is under the store; documents are read from the feature home; a mismatched origin fails; `status.runStore` has its 5 fields; the `review-activity.js` diff is limited to resolving the progress folder | A run-area file in the worktree, a document read from the store, a mismatched origin accepted, or other review-activity changes | Fixture run tests; `git diff` of `review-activity.js` |
| R5 | AC5 shared run | 2 linked worktrees resolve 1 store and 1 current run; a second start is refused with "use run.resume-current" | 2 stores, or a second run started | Two-worktree fixture test |
| R6 | AC6 migration | Old stores with a database, with objects only and with scratch entries only each move by rename; `git status` is unchanged; the 3 open-job outcomes behave as specified; origin `workspace` and `migratedFrom` are set; read-only operations leave the old store in place | An entry left behind (other than `.gitignore`), a tracked-file change, a live job's store moved, a stranded gone-owner job, or a move on a read | Migration tests per form |
| R7 | AC7 copy and recovery | An injected cross-device error takes the copy path under `BEGIN EXCLUSIVE`; hashes are verified; `-shm` isn't copied; a writer waiting behind the lock fails; interruption at each of the 4 phases recovers to 1 complete store and 0 worktree databases | A copy without the lock, an unverified copy, a waiting writer that commits into the deleted source, or a phase that recovers to a partial or duplicate store | Copy-mode and fault-injection tests |
| R8 | AC8 other worktrees and conflicts | An old store in another linked worktree refuses creation, naming it; a conflict refuses writes from the old worktree and is reported by `status`; 0 files are moved or deleted | Creation beside an old store, a write into a conflicting store, or a moved or deleted conflict | Two-worktree tests |
| R9 | AC9 migrate command | The default, `--all`, `--json` and `--open-jobs` behave as specified and report the 5 outcomes | A wrong outcome, `--open-jobs` overriding a live owner, or `--all` moving a store with a live job | CLI tests |
| R10 | AC10 write re-check | A rename between open and begin makes the write fail with 0 rows committed, naming the store | The write commits, or fails silently | Store test |
| R11 | AC11 fingerprint | Fixed vectors give the documented digests, including empty table, integer, NULL, JSON text and astral ordering; only the highest `current-<N>` database is included; a WAL checkpoint changes 0 values | A digest differs, a lower database is included, or a checkpoint changes the fingerprint | Fingerprint unit tests |
| R12 | AC12 receipt currency | Current only when the schema, storeId, storeKey, the 1 database entry and the object list all match; extra fields and `.tmp-*` files are ignored; GateReeve writes 0 receipts | A stale or mismatched receipt counts as current, or GateReeve writes a receipt | Receipt tests |
| R13 | AC13 lock | A live holder is waited for; a gone holder is taken over and reported, then recovery runs; an unattributable lock fails after 5 seconds naming its path; killed mid-migration and mid-removal both recover within 10 seconds | A deadlock on a gone holder, a takeover of a live holder, or a failed recovery | Lock tests with killed child processes |
| R14 | AC14 sweep preview | Each of the 5 harvest states and each non-removable reason is shown; a removable store meets the 4 conditions; the preview writes 0 files; `--json` matches | A removable store missing a condition, a missing state, or a write during preview | CLI and unit tests |
| R15 | AC15 removal | `--apply` needs a terminal and a per-store `y`; `--remove` takes named stores; no `--yes` exists; the permanent-removal wording is shown; a concurrent write between preview and removal restores the store; interrupted `.removing-` and `.deleting-` folders recover as specified; orphan receipts are pruned and matching ones kept | A removal without confirmation, a store deleted after an uncovered write, a partial store republished, or a live receipt pruned | CLI tests with a concurrent writer and fault injection |
| R16 | AC16 worktree sweep | No `harvested.json` logic; the 3 old-store forms and a moving folder are listed (with `(conflict)`); a `.gitignore`-only folder isn't; completion is read from the root store | The marker is still used, an old store is unlisted, or completion is missed | Worktree sweep tests |
| R17 | AC17 desktop | A change in the store directory triggers a refresh; the projection check passes | No refresh on a store change, or a stale projection | Desktop watcher and projection tests |
| R18 | AC18 test isolation | The helper and runner set a private root for each process, and the assertion test passes | A test process resolves the default root | CLI test |
| R19 | AC19 compatibility | Contract and database name unchanged; existing suites pass with location-only test changes; the #147 reconstruction test passes from the root | A contract change, an unrelated test change, or a failing suite | Hosted CI (16 plugin checks) on the exact head; `git diff` of tests |
| R20 | AC20 records and public text | The issue bodies are updated; the PR closes #173 and #174; `RUN-STORES.md` matches the design contract; the public-text scan finds 0 hits and the PR is open | A stale issue body, a missing close reference, a contract mismatch, or a local path or hostname in public text | Recorded PR-state and text-scan check |

## Changes

Append spec amendments here. Do not remove or weaken original criteria.
