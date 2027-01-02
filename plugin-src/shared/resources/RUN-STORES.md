# GateReeve run stores

A run store holds one feature's workflow database, its content-addressed
`objects/`, live review progress, handoff reports and the runner comparison
key. Since issue #173, every store lives in a persistent per-user root outside
every checkout, so removing a worktree never removes run data.

This file is the on-disk contract shared with the telemetry harvester. Both
sides build against it, and a change to it needs a coordinated change on both.
The shared test vectors are in `run-store-contract-vectors.json`, beside this file.

## Root

- The root is `GATEREEVE_RUN_STORE_ROOT` when that is set. Otherwise it is
  `~/.local/share/gatereeve/run-stores`, from the home directory alone, on
  every OS. `XDG_DATA_HOME` is ignored, so a process without a shell
  environment (a systemd user unit, a launchd job) resolves the same path.
- The override is for GateReeve's own processes and tests. The harvester takes
  any non-default root from its own configuration.
- A root inside a git working tree is refused: GateReeve walks up from the
  root's real path, and refuses if any directory on the way holds a `.git`
  entry.

```text
<root>/                                     0700, owned by the user
  owner.json                                {"kind":"gatereeve-run-stores/1","uid":<int>,"dev":<int>,"ino":<int>}
  .maintenance-lock/                        creation, migration, removal, recovery, receipt pruning
  stores/                                   0700
    <storeKey>/                             one store per (repository key, feature ID)
    .incoming-<storeKey>/                   staging (creation, migration); never a store
    .migrating-<storeKey>.json              migration intent record
    .removing-<storeKey>-<storeId>/         removal being checked; intact
    .deleting-<storeKey>-<storeId>/         removal committed
  receipts/                                 0700; written only by the harvester
    <storeKey>.json
```

Names under `stores/` that start with `.` are never stores.

### Root identity

- The root, `stores/` and `receipts/` are real directories, not symbolic links.
  Each is owned by the current uid, has `mode & 0o077 == 0`, and is on the
  root's device.
- `owner.json` is a regular file, not a link, owned by the uid, with
  `mode & 0o077 == 0`, smaller than 32 KiB. It holds exactly the 4 integer keys
  shown above.
- The record matches when `kind` and `uid` are equal and `ino` equals the root's
  inode. `dev` must equal the root's device too, unless `owner.json` was last
  modified before the current boot (`Date.now() - os.uptime() * 1000`). macOS
  can renumber a device across a reboot (#159).
- GateReeve creates the root whole: a staging folder holding `stores/`,
  `receipts/` and `owner.json` is renamed into place. The harvester may create
  `receipts/` only if it is missing: non-recursively, mode 0700, and after the
  identity check.

## Store

- A store folder is a real directory named by its `storeKey`, holding a valid
  `origin.json`. An origin-less store never exists under a published name:
  creation and migration stage in a dot folder and publish by rename.
- Inside, the layout is the one the old in-worktree
  `docs/issues/<featureId>/.gatereeve-current/` folder had:
  - the database `workflow.sqlite.current-<N>` (with `-wal` and `-shm`), whose
    `metadata.contract` names its layout;
  - `objects/<sha256>`;
  - `progress/`, `handoff/`, `runner-comparison.key`.

  `origin.json` is added. A migrated store may also carry what its old folder
  held, for example an earlier-layout database or a `.gitignore`.
- A fresh database sets SQLite `user_version` to 2 and
  `metadata.review-admission` to `{"admission":"review-cutoff/1"}` in the
  creation transaction. The same guard covers supervised work with human
  planning approvals, delegated and goal work, and Warren. The file name,
  table layout and export contract remain unchanged.
- The first human approval or replacement that names a verification and
  permits equivalent reruns sets `metadata.review-admission` to
  `{"admission":"pair-continuity/1"}`. Explain this permanent change
  and update all clients of the feature before confirming. Previous clients
  could select earlier proof, so even clients that support `review-cutoff/1`
  cannot reopen the upgraded store. The grant and marker share one SQLite
  transaction. A failed decision rolls both back. Reading status, running
  verification leave the marker alone. Resumption that automatically
  settles a dead local verification owner commits this same upgrade with
  the abandonment, so older writers cannot reuse stale proof. Upgrade
  every client before resuming. Recording a terminal failed planning attempt
  also commits this marker because earlier clients cannot interpret the event.
  Recovery of a migrated store on another
  boot or host needs explicit reconciliation.
- Earlier current/8 stores (version 1, `one-pair/1` and `one-pair/2`) can be
  inspected. Before switching, finish or abandon outstanding jobs using the
  original client, stop the old writers and confirm all clients for the
  feature support the new marker. Obtain the human's approval for the
  irreversible compatibility change. Call `run.resume-current` with just
  the existing `runId`, unchanged `implementers` and `reviewUpgrade`
  containing the observed human authority. This grants no review or resume
  from a park. The new client validates the journal and checks its tip,
  active identity and unsettled claims under the write lock. The upgrade
  records the authority and tip in metadata and preserves every event.
  A failed transaction leaves the old format intact. Older clients,
  including rc.47, cannot reopen the protected database. Never reset the
  marker, change the version by hand or replace the existing run.
- `storeKey` is the lowercase hex SHA-256 of the UTF-8 bytes of
  `repositoryKey + "/" + featureId`, with no trailing newline.

### Repository key

- **One repository:** the configured remote (default `origin`), normalized.
  `scp`-like, `ssh://`, `git://` and `http(s)://` URLs become `host/path`. User
  info and port are dropped, a trailing `/` and `.git` are removed, and the
  result is lowercased. For example, `github.com/trentbrown/gatereeve`.
- **A local path or `file://` remote:** `file` followed by the absolute path,
  as it is (case and a `.git` suffix kept, only a trailing `/` dropped). For
  example, `file/srv/git/tools.git`.
- **No remote:** `local/<sha256 hex of the original checkout's real path>`.
- **Several repositories:** `multi/` followed by each repository's key, sorted
  and joined with `+`.

### Origin record

`origin.json` is written once, before the store is published, and never
changed:

```json
{"originVersion": 1, "storeId": "<uuid>", "storeKey": "<hex>",
 "repositoryKey": "<key>", "featureId": "<featureId>",
 "checkout": "<original checkout real path>", "workspace": "<workspace real path>",
 "createdAt": "<ISO 8601>", "migratedFrom": null}
```

- `checkout` is the main worktree of the repository. For a multi-repository
  workspace, it is the folder holding `.agentic-workflow.json`.
- `workspace` is the workspace root the run worked in. For a migrated store, it
  is the workspace the old folder was in, so the harvester's bucket keys stay
  the same across migration.
- `migratedFrom` is `null`, or `{stateFolder, method: "rename" | "copy", movedAt}`.
- The folder name equals `storeKey`, which equals the hash of `repositoryKey`
  and `featureId` as defined above.

## Fingerprint

The fingerprint describes what a harvest covered. It uses
`fingerprintVersion: 1`:

```json
{"fingerprintVersion": 1,
 "databases": {"workflow.sqlite.current-8": {
   "runs": {"<run_id>": <highest event sequence>},
   "tables": {"events": {"rows": <int>, "sha256": "<hex>"}, "history": {}, "jobs": {}, "views": {}, "metadata": {}}}},
 "objects": {"count": <int>, "sha256": "<hex>"}}
```

- **Databases.** `databases` holds exactly 1 entry: the highest-numbered
  `workflow.sqlite.current-<N>`.
- **Tables.** The tables are exactly `events`, `history`, `jobs`, `views` and
  `metadata`, for a `metadata.contract` the harvester knows.
  - Rows come from `SELECT * FROM <table> ORDER BY <primary-key columns>`, in
    SQLite's BINARY collation. The keys are `metadata`: key; `events`: run_id,
    sequence; `jobs`, `views` and `history`: id.
  - Each row is a JSON array of its column values in `PRAGMA table_info` order,
    followed by `\n`.
  - A TEXT value is `JSON.stringify` of the string as stored. JSON held in a
    text column is not inlined.
  - An INTEGER is its exact decimal digits; a BigInt is written with
    `toString()`. NULL is `null`. REAL and BLOB are out of contract.
  - An empty table is `{"rows": 0, "sha256": sha256("")}`.
- **Objects.** `objects` is the count and the SHA-256 of the sorted object
  names, each followed by `\n`. All names are 64 lowercase hex digits.
- **In a receipt,** the harvester computes the fingerprint from exactly what it
  exported:
  - the tables come from the private snapshot its upload read;
  - the objects are only those that ended uploaded or unchanged in that
    harvest. Objects skipped by design, such as binary or too large ones, are
    left out.

  A write after the snapshot, or an object added after the walk, is therefore
  not in the receipt.
- **The live fingerprint** that GateReeve computes counts every 64-hex name in
  `objects/`.

## Receipts

The harvester writes `receipts/<storeKey>.json`:

- it writes a `.tmp-<random>` file with an exclusive create, without following
  links;
- it fsyncs it, then renames it into place;
- just before the rename, it re-checks that the store's `origin.json` still
  holds the same `storeId`.

```json
{"receiptVersion": 1, "harvestedAt": "<ISO 8601 UTC>", "harvesterVersion": "<text>",
 "storeId": "<origin.storeId>", "storeKey": "<hex>", "repositoryKey": "<text>", "featureId": "<text>",
 "fingerprint": { /* as above */ }}
```

- The harvester writes a receipt only when every item of the store was uploaded
  or found unchanged. By-design skips are allowed.
- **Receipt rule.** `harvestedAt` is when the receipt's current fingerprint was
  first covered.
  - A receipt is rewritten only when its parsed fingerprint or `storeId`
    differs, or when it can't be parsed.
  - A harvest that finds no change leaves the receipt's bytes unchanged.
  - A harvest that writes no receipt leaves an older one in place.
- GateReeve ignores `.tmp-*` names, ignores fields outside this schema (at
  every level), and never writes a receipt. A receipt that lacks a schema
  field (for example `harvesterVersion`, a table digest, or a run's integer
  sequence) is `receipt unreadable`.
- The harvester never writes anywhere else under the root, and never deletes a
  receipt it didn't just write.

### Harvest state

A receipt is **current** when all of these hold:

- it parses to this schema;
- its `storeId` and `storeKey` equal the origin's;
- its 1 database entry equals the live one;
- its object list equals every object in the store.

`gatereeve store sweep` reports one state per store, chosen by the first rule
that applies:

1. `never harvested`: there is no receipt, or no database.
2. `receipt unreadable`: the receipt doesn't parse to the schema, or its
   `storeId` or `storeKey` differs.
3. `changed since harvest`: the databases differ, or the live store has fewer
   objects than the receipt, or the same number with a different digest.
4. `objects not harvested: <n>`: the databases are equal, and the live store
   has `n` more objects than the receipt.
5. `harvested`: everything is equal.

## Cleanup

`gatereeve store sweep` previews every store, and writes nothing while it does.
A store is **removable** only when all of these hold:

- its receipt is current;
- its run is complete, or its last change is at least 30 days old;
- it holds only the entries listed above (plus `.pending-*` and
  `.origin-<id>.pending` staging files), with 1 current-layout database;
- its database records 0 open jobs.

In current/8 a claim with no saved result stays open unless a single
`JOB_STARTED` for its ID is followed by `JOB_ABANDONED` in that run.
Inspection, migration, review admission and cleanup use the same rule.
Abandonment preserves the claim against replay. It does not create a
result or allow cleanup with a receipt from before the abandonment.

A store's **last change** is the newest of:

- its latest event `recordedAt` and history `recorded_at`;
- the newest modification time in `objects/`, `progress/` and `handoff/`;
- its current receipt's `harvestedAt`.

When a store has none of these, its last change is `migratedFrom.movedAt` or
`createdAt`. The modification times of the database and `origin.json` files are
never used.

Removal needs `--apply` with a per-store confirmation at a terminal, or
`--remove <storeKey>:<fingerprint ID>` as the preview shows it. Removal is
permanent: the harvested telemetry is redacted and is not a backup.

Each removal runs under the maintenance lock:

1. It renames the store to `.removing-<storeKey>-<storeId>`.
2. It takes `BEGIN EXCLUSIVE` on the database, then re-checks the conditions
   and the fingerprint against both the confirmed fingerprint and the receipt.
3. On any difference or failure, it renames the store back.
4. Otherwise it commits by renaming the store to
   `.deleting-<storeKey>-<storeId>`, deletes the receipt (when its `storeId`
   matches), and deletes the folder.

Every write re-checks, once it holds the write lock, that its database path
still names the file it opened. A write can therefore never land in a removed
store.

Recovery restores an intact `.removing-` folder and finishes a `.deleting-`
one. A mutating sweep also prunes receipts whose `storeId` no store, staging or
removal folder of that key holds.

## Migration

An old in-worktree store is
`docs/issues/<featureId>/.gatereeve-current/` holding anything besides its
`.gitignore`. Read-only operations read it in place. The first write, or
`gatereeve store migrate`, moves it, under the maintenance lock:

1. It writes the intent record.
2. It detaches the old folder with one rename into `stores/.incoming-<storeKey>/`.
   - Across devices, it renames the folder to
     `docs/issues/<featureId>/.gatereeve-moving-<storeKey>/` instead.
   - It then copies the folder under `BEGIN EXCLUSIVE` on every database file,
     leaving out `-shm`.
   - It verifies every file's SHA-256.
   - It deletes the source, database files last.
3. It restores the worktree's `.gitignore`, writes `origin.json`, and publishes
   by rename.

The old folder keeps only its `.gitignore`, so a tracked file never changes.
Two live databases are never left. If the root already holds a store for the
key, the old one is left untouched, reported as a conflict, and never merged.

Receipts are not needed for in-worktree stores: moving them is the protection.
`gatereeve worktree sweep` never removes a worktree that still holds one.
