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
  - It is created on the first store creation, and published whole. Its
    parents are created as needed. In the parent, GateReeve builds a staging
    folder `.<root name>.creating-<uuid>` (0700). Inside it go `stores/` and
    `receipts/` (0700), then `owner.json` (0600), holding exactly
    `{"kind":"gatereeve-run-stores/1","uid":<int>,"dev":<int>,"ino":<int>}`
    for the staging folder.
  - The staging folder is renamed to the root's name. A rename keeps the
    inode, so the record still matches. If another creator wins the rename,
    GateReeve deletes its own staging and uses the winner.
  - A root therefore either doesn't exist or is complete. A creation staging
    folder left over for more than 10 minutes is deleted by the next creation.
  - A test kills creation before the rename, and the next operation creates a
    complete root.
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
  - Under the lock, a `.incoming-<storeKey>/` with no migration intent record
    is an abandoned creation. When it holds no database file and no
    `objects/` (only `origin.json`, an `origin.json` staging file, or
    nothing), the next creation for that key deletes it and creates afresh.
    Otherwise it is left in place, and creation is refused, naming it.
  - Tests kill creation in 3 places: before `origin.json` exists, while its
    staging file is written, and after it is written but before publication.
    In each case the next `run.start` succeeds.
  - In a linked-worktree fixture, `origin.checkout` is the main worktree's real
    path and `origin.workspace` is the linked worktree's real path. In a
    multi-repository fixture, both are the workspace root's real path.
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
  serialized by the event-sequence check. A test runs 2 processes, one from each
  worktree, at the same time. Each makes attempts until it has 20 successful
  appends to the shared run, retrying an attempt that fails with "Concurrent
  update". The run then holds exactly 40 new events with contiguous sequences,
  no duplicate sequence and an intact hash chain. The number of failed attempts
  is recorded, and each failed attempt recorded 0 events.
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
     and `migratedFrom` recorded. It writes a staging file and renames it into
     place, so a complete `origin.json` either exists or doesn't. The intent
     record carries every origin field, so recovery can rewrite it.
  7. Publishes by rename.

  GateReeve never follows a symbolic link at an old-store path. It refuses,
  naming the path, when 1 of these 4 is a symbolic link:
  - a component of the feature home;
  - `.gatereeve-current`;
  - an entry inside it, at every depth;
  - another worktree's `docs/issues/<featureId>/.gatereeve-current` (AC8).

  Every tracked file in the worktree is unchanged afterwards (`git diff` and
  `git ls-files` are identical). The only `git status` change is that the old
  store's untracked entries are gone. Read-only
  operations (`status`, `read`, `review.progress`) read an old store in place
  and never move it.
- **AC7. Migration phases, copy and recovery** (resolves round-5 F1). The intent
  record names a `phase`, rewritten by rename as it advances. The same-device
  path's phases are:
  - `detaching`: the intent is written; the old folder may or may not have
    moved;
  - `detached`: the folder is in `.incoming-<storeKey>/`;
  - `published`.

  The intent record also carries the new `storeId`. Recovery never trusts the
  phase alone. It first observes the folders, and the observed state wins over
  a stale phase:
  - `stores/<storeKey>/` exists with the intent's `storeId`: the migration is
    published, so recovery removes the intent and finishes deleting a leftover
    detached source (copy mode).
  - Neither the old folder's data nor a staging folder exists, and nothing is
    published: recovery reports the intent and doesn't delete it.

  Otherwise, recovery runs under the lock, by the next write for that key or by
  `store migrate`:
  - from `detaching`, it detaches when the old folder still holds the store,
    and otherwise continues;
  - from `detached`, it restores the worktree's `.gitignore` when it is
    missing or its bytes differ from the copy in the staging folder. It writes
    by staging file and rename, so a partial `.gitignore` is never left. It
    writes `origin.json` from the intent record when it is missing, can't be
    parsed, or differs from the intent, and publishes;
  - from `published`, it removes the intent record.

  In copy mode (across devices):
  - Migration holds `BEGIN EXCLUSIVE` on every database file in the detached
    folder (current and earlier layouts) while it copies each database, its
    `-wal` file (not `-shm`) and every other entry. No database can change
    during the copy, so each copied file's bytes equal its source's.
  - It verifies each copied file's SHA-256, deletes the detached folder with
    its database last, and holds the lock 3 seconds past deletion before
    closing.
  - The phases are `detaching`, `detached`, `copied`, `verified` and
    `published`.
  - Recovery from `detaching` is as on the same-device path.
  - From `detached` or `copied`, it clears the staging copy and copies again
    from the detached source.
  - From `verified`, it finishes deleting the source and publishes without
    copying.
  - From `published`, it removes the intent record.

  Tests interrupt at each of the 3 same-device and 5 copy-mode phases. They
  also interrupt in each interval between a filesystem step (detach, copy,
  source deletion, publish) and the next phase update, and during the
  `origin.json` write. Each case recovers to 1 published, complete store with
  a valid `origin.json`. It leaves 0 databases in the worktree, every tracked
  file unchanged, and no untracked old-store entry behind.

  "Complete" means:
  - **Same device:** the store holds exactly the old folder's entries (the
    folder moved whole, `.gitignore` and `-shm` included), plus `origin.json`.
  - **Copy mode:** every source entry except `-shm` is present with identical
    bytes, verified by SHA-256. That includes every database file (current
    layout, earlier layouts, and their `-wal` files) and the `.gitignore`. The
    store also holds `origin.json`, and nothing else.
  - **Either mode:** the worktree's `.gatereeve-current/` then holds only a
    `.gitignore` identical to the old one, when it had one.
- **AC8. Other worktrees and conflicts.**
  - Before creating a store, GateReeve checks each worktree in
    `git worktree list` for an old store of the same feature (as AC6 defines
    one). If one exists elsewhere, creation is refused, naming that worktree.
    A multi-repository workspace whose root isn't a git repository has no
    worktree list, so only its own feature home is checked, and creation
    proceeds.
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
  - The lock is published whole: the owner record is written into a staging
    folder `<root>/.maintenance-lock.<uuid>/`, which is then renamed to
    `.maintenance-lock`. Every lock GateReeve made therefore has an owner
    record. If the rename finds an existing lock, GateReeve waits. A staging
    folder whose own owner record names a process that is verifiably gone is
    deleted by the next acquirer.
  - A waiter keeps waiting while the holder is verifiably alive.
  - A holder verifiably gone (its recorded start time no longer matches) is
    taken over, and the takeover is reported. The idempotent recovery of AC7
    and AC15 then runs.
  - A lock with no owner record for more than 5 seconds fails, naming the lock
    path (failure model).
  - Tests kill a process during lock acquisition (before the rename), and kill
    a holder mid-migration and mid-removal. In each case the next operation
    acquires the lock and recovers within 10 seconds.
  - The run-store unit tests (root identity with its boot-time rule, process
    identity, and lock takeover) run in both a hosted Linux job and the hosted
    macOS job of Plugin CI, and pass in both.
- **AC14. `gatereeve store sweep` preview.** It lists every store with:
  - feature, repository key, checkout, phase (or `no run`), last change and
    `storeKey`;
  - one harvest state, chosen by the first rule that applies:
    1. `never harvested`: no receipt exists, or the store has no database;
    2. `receipt unreadable`: the receipt doesn't parse to the schema, or its
       `storeId` or `storeKey` differs;
    3. `changed since harvest`: the receipt's `databases` differs from the live
       database, or the live object count is lower than the receipt's, or
       equal but with a different digest;
    4. `objects not harvested: <n>`: the databases are equal and the live store
       has `n` more objects than the receipt. They were skipped by design or
       added after the harvest, and either way they aren't covered;
    5. `harvested`: everything is equal.

  A store is `removable` only when all of the following hold:
  - its receipt is current;
  - its run is complete (a `completion` milestone is recorded), or its last
    change is at least 30 days old;
  - its entries are within the closed set (database files of 1
    `workflow.sqlite.current-<N>`, `objects/`, `progress/`, `handoff/`, runner
    key and pending files, `origin.json`, `.gitignore`, `.pending-*`);
  - its database records 0 open jobs.

  A store's **last change** is the newest of:
  - the latest event `recordedAt` and history `recorded_at` in its database;
  - the newest modification time among files in `objects/`, `progress/` and
    `handoff/`;
  - the current receipt's `harvestedAt`.

  The harvester rewrites a receipt only when the fingerprint changes (the
  receipt rule in `RUN-STORES.md`, AC20), so
  `harvestedAt` is when the store's present content was first covered. A
  change to a table that appends no event or history row (`views`, `jobs` or
  `metadata`) changes the fingerprint. The next harvest then writes a new
  `harvestedAt`, and that moves the last change forward. Until then, the old
  receipt isn't current, so the store isn't removable.

  When none of those sources exists (for example a migrated store holding only
  a runner key), the last change is `origin.migratedFrom.movedAt`, or else
  `origin.createdAt`. The modification times of the database, `-wal`, `-shm`
  and `origin.json` files are never used, so SQLite maintenance such as a checkpoint never
  counts as a change. Tests:
  - a store whose newest event is 29 days old isn't removable for age;
  - at 31 days it is;
  - a recent checkpoint or database-file modification time doesn't change
    either result;
  - a progress file written yesterday makes a 31-day-old store not removable;
  - a store whose newest event is 40 days old, and whose `views` table changed
    yesterday, isn't removable while its receipt predates the change. Once a
    newer receipt covers it, the store is dated by that receipt's
    `harvestedAt`, so it still isn't removable for age;
  - a store holding only a runner key, migrated 31 days ago, is dated by
    `movedAt`, so it meets the age condition. It still isn't removable: it has
    no database, so it can never have a current receipt. It is listed as
    `no harvestable content: not removable`. GateReeve offers no other way to
    delete it.

  Otherwise its reason is listed, for example
  `earlier-layout database: not harvested by design`. The preview writes
  nothing. `--json` prints structured data.
- **AC15. Removal.**
  - The preview shows each removable store's `storeKey` together with a short
    fingerprint ID: the first 12 hex digits of the SHA-256 of its canonical
    fingerprint JSON.
  - `--apply` removes `removable` stores, each after a `y` at a per-store
    terminal prompt that shows that ID. `--remove <storeKey>:<fingerprint ID>...`
    removes the named stores without a prompt. This refines the design's
    `--remove <storeKey>`. A bare `<storeKey>` is refused, with a message that
    asks for the ID shown by the preview.
  - The confirmation binds the fingerprint the human saw. Removal proceeds
    only when the live fingerprint equals both the confirmed fingerprint and
    the current receipt. A covered change after the preview (a later receipt
    included) restores the store, and is reported as
    `changed since confirmation`.
  - There is no `--yes`. `--apply` without a terminal is refused.
  - The prompt and preview say removal is permanent, and that harvested
    telemetry is redacted and is not a backup.
  - Each removal runs under the lock:
    1. rename to `.removing-<storeKey>-<storeId>`;
    2. `BEGIN EXCLUSIVE` on its database, then re-check the AC14 conditions and
       the fingerprint against the confirmed fingerprint and the receipt. A
       write to covered content (database rows or objects) since the preview
       makes it differ, even when a newer receipt now covers that write. A progress or handoff
       write since the preview moves the last change, which fails the age
       condition of a store that isn't complete. A rewritten handoff report of
       a complete store changes neither, because it is derived (D21), so that
       store is still removed;
    3. on a difference or a failure, rename back and report;
    4. otherwise, rename to `.deleting-<storeKey>-<storeId>`, delete the
       receipt when its `storeId` matches, then delete the folder.
  - Recovery restores a `.removing-` folder when no store holds its key, and
    finishes a `.deleting-` folder.
  - Recovery runs in a mutating sweep (`--apply` or `--remove`) and in the next
    protocol write for that key. A mutating sweep also deletes, under the lock,
    receipts whose `storeId` no store, `.incoming-`, `.removing-` or
    `.deleting-` folder of that key holds.
  - A preview (neither flag) stays read-only, as AC14 requires. It lists
    interrupted removals as `interrupted removal` and orphan receipts as
    `orphan receipt`, and changes neither.
  - `status` for that key is also read-only. It reports an interrupted removal
    in `runStore.conflict` as `interrupted removal: <folder>`, with the command
    that restores it. So an interrupted removal is never hidden, even though
    read-only operations don't restore it. `store migrate`, a mutating sweep
    and the next protocol write for the key do restore it.
- **AC16. Worktree sweep.**
  - `gatereeve worktree sweep` no longer reads or mentions `harvested.json`.
  - It lists a worktree's old store (AC6 definition) or a
    `.gatereeve-moving-` folder as `workflow-state-not-moved`, with
    `(conflict)` when the root holds that key. A `.gatereeve-current/` holding
    only `.gitignore` isn't listed.
  - "GateReeve run complete" is read from the feature's root store, or from an
    old in-worktree store when that hasn't moved.
  - A worktree listing `workflow-state-not-moved` (with or without
    `(conflict)`) is never removed by the sweep, in either mode: interactive
    `--apply`, or `--apply --yes`. It is reported as
    `kept: workflow state not moved (run gatereeve store migrate)` until its
    store has moved.
- **AC17. Desktop.** The desktop watches the snapshot's
  `runStore.directory` as well as the feature home, and refreshes on a change
  in either within its existing debounce. A test changes a feature document and
  a store file, separately, and sees 1 refresh for each. The projection is
  regenerated.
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
  - `RUN-STORES.md` holds the exact contract. It also holds the receipt rule
    the harvester agreed to: `harvestedAt` is an ISO 8601 UTC time of when
    the receipt's current fingerprint was first covered. A receipt is
    rewritten only when its parsed fingerprint or `storeId` differs, or when
    it can't be parsed. A harvest that finds no change leaves its bytes
    unchanged.
  - A public-text scanner checks the exact outgoing text **before** each
    publication. That means:
    - the PR title and body file before `pull_request_create` or an edit;
    - each issue body file before an issue edit;
    - the messages of the commits about to be pushed, before each `git push`.
    - Before each `git push`, every commit about to be pushed is also checked
      by `git diff-tree`. A commit blocks the push when it adds or modifies a
      file under `docs/issues/*/.gatereeve-current/` (other than an existing
      tracked `.gitignore`) or under `docs/issues/*/.gatereeve-moving-*/`. Run
      data therefore never enters published history.
    - The repository's root `.gitignore` also ignores
      `docs/issues/*/.gatereeve-moving-*/`, beside its existing
      `.gatereeve-current/` rule, so an ordinary `git add` can't stage a
      detached copy.

    A hit blocks that publication until the text is fixed. A recorded check
    then reads the PR:
    - its state must be OPEN, not a draft, with base `main`;
    - its diff adds 0 files under `docs/issues/*/.gatereeve-current/` or
      `docs/issues/*/.gatereeve-moving-*/`;
    - each of its commits adds or modifies 0 such files (checked per commit
      with `git diff-tree`).

    It then scans the published PR title and body, the #173 and #174 bodies,
    and the PR's commit messages again. The scanner looks for 3 term groups:
    - absolute local paths:
      - every token that starts with `/` and has at least 2 path segments,
        except the path of an `http://` or `https://` URL;
      - every `file:` URL;
      - every `~/` path other than the documented default root;
      - every Windows drive path. Each one is a hit
      unless it appears on the check's short allow-list of generic, documented
      paths (for example `/usr/bin/env`);
    - host names: the local host name, and the labels of linked environments
      and SSH hosts listed in the user's SSH config;
    - other projects' names: the names of the other repositories under the
      user's projects folder.

    The term list is built locally and never published. The scan reports 0
    hits.
- **AC21. Harvester interoperability.**
  - `RUN-STORES.md` ships with a contract vector file,
    `plugin-src/shared/resources/run-store-contract-vectors.json`. It holds:
    - a store description: `origin.json`, the rows of each of the 5 tables,
      and object names and bytes, including 1 object a harvester would skip by
      design;
    - the expected `fingerprint` for 2 cases: every object uploaded, and the
      skipped one left out;
    - 1 sample receipt.
  - A GateReeve test builds a real store from the file and checks its
    fingerprint, its receipt currency and its harvest state against the
    expected values.
  - The harvester is expected to test against the same file in its own
    repository. That work is the telemetry repository's change, and it is not
    evidenced by this PR. Its interoperability is evidenced after merge by the
    following row (R22).
  - **After merge:** on a host whose harvester has receipt support, a migrated
    store is harvested by the scheduled harvester, and `gatereeve store sweep`
    then reports it `harvested`.

## Rubric

A row that can only be checked after merge (release, deployment or live
acceptance) starts its criterion with `After merge:`. Boundary reviews leave
such rows out.

| # | Criterion | Pass | Fail | Evidence |
|---|-----------|------|------|----------|
| R1 | AC1 root | Env and default resolution (default from home only, `XDG_DATA_HOME` ignored); lazy creation with 0700 dirs, `stores/`, `receipts/` and the 4-key `owner.json`; identity check accepts a pre-boot device change and refuses each of these 7: a symlinked root or area, group/other mode bits, a root owned by another uid (through an injected uid), a wrong owner record, spanning devices, and a root under a `.git` ancestor (failure model) | A different default, XDG honored, a missing area, a wrong owner schema, or one of the 7 refusals accepted; or 1 or more other pass conditions of this row unmet | Unit tests for root resolution and identity |
| R2 | AC2 keys | At least 8 URL forms of one repository map to one key; `file`, `local` and `multi/` forms match the spec; `storeKey` equals a fixed test vector; a `/` in a feature ID gives a flat folder | Two forms of one repository differ, a form keeps user, port, case or `.git`, or the hash input differs; or 1 or more other pass conditions of this row unmet | Unit tests with vectors |
| R3 | AC3 creation | The root is published whole, and a kill before its rename leaves no root and is recovered by the next operation; start and fresh resume publish via staging with the 9-field origin; kills before, during and after the `origin.json` write leave 0 stores under a non-dot name, and the next `run.start` succeeds in each of the 3 cases; a linked-worktree fixture records the main worktree as `checkout` and the linked worktree as `workspace`, and a multi-repository fixture records the workspace root as both; database, object, progress, handoff and key writes refuse a missing store directory; the worktree gains 0 files under `.gatereeve-current/` | An origin-less published store, a store created by a non-start write, a missing origin field, a worktree file written, a creation interrupted at 1 of the 3 points after which the next `run.start` fails, or wrong `checkout`/`workspace` values in either fixture; or 1 or more other pass conditions of this row unmet | Adapter and store tests |
| R4 | AC4 use | Every run-area file of a full fixture run (database, objects, progress, handoff, key) is under the store; documents are read from the feature home; a missing, unparsable, wrong-version or mismatched (key or feature) `origin.json` fails naming the store, each of the 4 tested; `status.database.path` is inside `status.runStore.directory`, and not in the worktree; `status.runStore` has its 5 fields; the `review-activity.js` diff is limited to resolving the progress folder | A run-area file in the worktree, a document read from the store, a missing, unparsable, wrong-version or mismatched origin accepted, a `database.path` outside the store, a missing `runStore` field, or other review-activity changes; or 1 or more other pass conditions of this row unmet | Fixture run tests; `git diff` of `review-activity.js` |
| R5 | AC5 shared run | 2 linked worktrees resolve 1 store and 1 current run; a second start is refused with "use run.resume-current"; 2 concurrent processes (1 per worktree, each retrying until it has 20 successful appends) leave exactly 40 new events (beyond the run's starting count) with contiguous sequences and an intact hash chain, and each failed attempt failed "Concurrent update" with 0 events recorded | 2 stores, a second run started, a duplicate or missing sequence, a broken chain, or a lost write reported as success; or 1 or more other pass conditions of this row unmet | Two-worktree fixture test |
| R6 | AC6 migration | Old stores with a database, with objects only and with scratch entries only each move by rename; every tracked file is unchanged, and the only `git status` change is the old store's untracked entries leaving; the 3 open-job outcomes behave as specified; origin `workspace` and `migratedFrom` are set; read-only operations leave the old store in place; a symbolic link at each of the 4 old-store path kinds is refused, naming it, and isn't followed | An entry left behind (other than `.gitignore`), a tracked-file change, a live job's store moved, a stranded gone-owner job, a move on a read, or a symbolic link followed; or 1 or more other pass conditions of this row unmet | Migration tests per form |
| R7 | AC7 phases, copy and recovery | An injected cross-device error takes the copy path under `BEGIN EXCLUSIVE` on every database file (a fixture holds a current and an earlier-layout database); every copied file's SHA-256 equals its source's, before the source is deleted; `-shm` isn't copied; a writer waiting behind the lock fails; interruption at each of the 3 same-device and 5 copy-mode phases, and between each filesystem step and its phase update, recovers to 1 complete store (as AC7 defines it), with a valid `origin.json` (including after a kill during its write), 0 worktree databases, every tracked file unchanged and no untracked old-store entry left | A copy without the lock on a database file, an unverified or differing file (including an earlier-layout database), a waiting writer that commits into the deleted source, or a phase (in either mode) that recovers to a missing, partial or duplicate store; or 1 or more other pass conditions of this row unmet | Copy-mode and fault-injection tests |
| R8 | AC8 other worktrees and conflicts | An old store in another linked worktree refuses creation, naming it; a multi-repository workspace with a non-git root creates its store after checking only its own feature home; a conflict refuses writes from the old worktree and is reported by `status`; 0 files are moved or deleted | Creation beside an old store, a non-git multi-repository workspace refused, a write into a conflicting store, a conflict missing from `status`, a moved or deleted conflict, or a symbolic link followed in another worktree; or 1 or more other pass conditions of this row unmet | Two-worktree tests |
| R9 | AC9 migrate command | The default, `--all`, `--json` and `--open-jobs` behave as specified and report the 5 outcomes | A wrong outcome, `--open-jobs` overriding a live owner, or `--all` moving a store with a live job; or 1 or more other pass conditions of this row unmet | CLI tests |
| R10 | AC10 write re-check | A rename between open and begin makes the write fail with 0 rows committed, naming the store | The write commits, or fails silently; or 1 or more other pass conditions of this row unmet | Store test |
| R11 | AC11 fingerprint | Fixed vectors give the documented digests, including empty table, integer, NULL, JSON text and astral ordering; only the highest `current-<N>` database is included; a WAL checkpoint changes 0 values | A digest differs, a lower database is included, or a checkpoint changes the fingerprint; or 1 or more other pass conditions of this row unmet | Fingerprint unit tests |
| R12 | AC12 receipt currency | Current only when the schema, storeId, storeKey, the 1 database entry and the object list all match; extra fields and `.tmp-*` files are ignored; GateReeve writes 0 receipts | A stale or mismatched receipt counts as current, or GateReeve writes a receipt; or 1 or more other pass conditions of this row unmet | Receipt tests |
| R13 | AC13 lock | Lock publication is whole (staging folder, then rename); a live holder is waited for; a gone holder is taken over and reported, then recovery runs; an unattributable lock fails after 5 seconds naming its path; kills during acquisition, mid-migration and mid-removal each recover within 10 seconds; the run-store unit tests pass in hosted Linux and macOS jobs | A lock without an owner record left by GateReeve, a deadlock on a gone holder, a takeover of a live holder, an unattributable lock that doesn't fail within 5 to 6 seconds, a recovery that fails or takes more than 10 seconds, or the unit tests missing from (or failing in) either hosted OS job; or 1 or more other pass conditions of this row unmet | Lock tests with killed child processes |
| R14 | AC14 sweep preview | Each of the 5 harvest states and each non-removable reason is shown; a removable store meets the 4 conditions; last change follows the defined sources and fallback, with the 6 age tests passing (29 days, 31 days, recent checkpoint, recent progress, a recent `views` change with old events that is not removable until a newer receipt and then dated by its `harvestedAt`, and a runner-key-only store dated but listed as `no harvestable content`); each harvest state follows the 5 ordered rules, with a fixture for each; the preview writes 0 files; `--json` matches | A removable store missing a condition, a store removable for age from a database-file time or within 30 days of a logical change, a missing state, or a write during preview; or 1 or more other pass conditions of this row unmet | CLI and unit tests |
| R15 | AC15 removal | `--apply` needs a terminal and a per-store `y`; `--remove` takes named stores; no `--yes` exists; the permanent-removal wording is shown; a concurrent database or object write between preview and removal restores the store, even when a fresh receipt covering that write lands before the confirmation; `--remove` needs `<storeKey>:<fingerprint ID>` and refuses a mismatched ID; a concurrent progress write restores a store that isn't complete; a rewritten handoff report of a complete store doesn't block its removal; an interrupted `.removing-` folder is restored intact, and an interrupted `.deleting-` folder is finished, never restored, each by `store migrate`, a mutating sweep and the next protocol write (6 cases); a mutating sweep prunes orphan receipts and keeps matching ones; a preview and `status` report interrupted removals, and a preview reports orphan receipts, changing 0 files; a bare `--remove <storeKey>` is refused | A removal without confirmation, a store deleted after an uncovered write, a partial store republished, a `.deleting-` folder restored, a `.removing-` folder deleted, a live receipt pruned, a preview or `status` that recovers or prunes, or a bare `--remove` accepted; or 1 or more other pass conditions of this row unmet | CLI tests with a concurrent writer and fault injection |
| R16 | AC16 worktree sweep | No `harvested.json` logic; the 3 old-store forms and a moving folder are listed (with `(conflict)`); a `.gitignore`-only folder isn't; completion is read from the root store, and from an unmoved old in-worktree store (1 fixture each); a worktree with an unmoved store is kept by both interactive `--apply` (even after a `y`) and `--apply --yes` | The marker is still used, an old store is unlisted, completion is missed for either store location, or a worktree holding an unmoved store is removed; or 1 or more other pass conditions of this row unmet | Worktree sweep tests |
| R17 | AC17 desktop | A feature-document change and a store-directory change each trigger 1 refresh; the projection check passes | 0 or more than 1 refresh for either kind of change, or a stale projection; or 1 or more other pass conditions of this row unmet | Desktop watcher and projection tests |
| R18 | AC18 test isolation | The helper and runner set a private root for each process, and the assertion test passes | A test process resolves the default root; or 1 or more other pass conditions of this row unmet | CLI test |
| R19 | AC19 compatibility | Contract and database name unchanged; existing suites pass with location-only test changes; the #147 reconstruction test passes from the root | A contract change, an unrelated test change, or a failing suite; or 1 or more other pass conditions of this row unmet | Hosted CI (16 plugin checks) on the exact head; `git diff` of tests |
| R20 | AC20 records and public text | The scanner ran on the exact outgoing PR, issue and commit text before each publication, with 0 hits recorded; the issue bodies are updated; the PR closes #173 and #174; `RUN-STORES.md` matches the design contract; the PR is OPEN, not a draft, with base `main`, and neither its diff nor 1 of its commits adds or modifies a file under `.gatereeve-current/` or `.gatereeve-moving-*/`; the root `.gitignore` ignores `.gatereeve-moving-*/`; the per-commit check ran before each push; `RUN-STORES.md` states the receipt rule; the scan of the 3 term groups over the PR title, body and commits and both issue bodies finds 0 hits, with every absolute-path token either a hit or on the allow-list, and seeded test texts holding a mounted-volume path and a `file:` URL are both reported as hits | A stale issue body, a missing close reference, a contract mismatch, text published without a prior scan, a PR that is closed, merged, missing, a draft, or based elsewhere, a run-folder file in the diff or in 1 or more commits, a missing receipt rule, 1 or more hits for a local path, host name or other project name, or a seeded mounted-volume path or `file:` URL the scanner misses; or 1 or more other pass conditions of this row unmet | Recorded PR-state and text-scan check |
| R21 | AC21 interoperability vectors | The vector file exists with the store, both expected fingerprints and a receipt; the GateReeve test built from it reproduces both fingerprints, judges the receipt current for the matching case, and reports `objects not harvested: 1` for the skip case | A missing vector, a fingerprint that differs from the file, or a wrong harvest state; or 1 or more other pass conditions of this row unmet | Vector test |
| R22 | After merge: live harvester interoperability | After the harvester with receipt support runs on a host, `store sweep` reports a migrated store `harvested`, and a second scheduled harvest with no store change leaves the receipt bytes (and so `harvestedAt`) unchanged | The store is never harvested, gets no receipt, the receipt isn't current, or an unchanged harvest rewrites it; or 1 or more other pass conditions of this row unmet | Live `store sweep` output on the host, after both PRs merge |

## Changes

Append spec amendments here. Do not remove or weaken original criteria.
