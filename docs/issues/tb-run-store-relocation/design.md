# Design - tb-run-store-relocation

**Status:** draft

GitHub issue #173, with #174's surviving cleanup rule folded in (tracking
#150). Interview: `interview.md` (D1 to D19). Autonomy: mandated (D1).

## Problem

A run store (the workflow database, `objects/`, progress, handoff reports and
the runner comparison key) lives in `docs/issues/<featureId>/.gatereeve-current/`
inside the checkout or worktree where the run happened. Since #147 nothing in
it is committed, so the worktree copy is the only copy. Removing the worktree
destroys the run, including anything the telemetry harvester hasn't collected.
The harvester can only find stores by walking allow-listed checkouts and their
worktrees. `gatereeve worktree sweep` can never tell when a store has been
harvested, because the marker it waits for is never written.

## Intent

1. Run stores live in a persistent per-user root outside every checkout, so
   removing a worktree can't remove run data.
2. A feature's store is found from any checkout of the same repository on the
   same host, by computation, without a pointer in the worktree. Before
   migration, an old in-worktree store is found only in its own checkout's
   linked worktrees (D26, D29).
3. Every store records where it came from. The harvester attributes a store by
   that record, never by following a reference out of a code folder.
4. Existing in-worktree stores move to the root: automatically on their next
   write, or by command.
5. The root has a harvest-receipts area. A store's data may be deleted only
   after a recorded harvest that covers its last change, and only with the
   human's confirmation.

## Chosen shape

### Root and layout

The root is `GATEREEVE_RUN_STORE_ROOT`, or else
`~/.local/share/gatereeve/run-stores` on every OS (D2):

```text
<root>/                         0700, owned by the user
  owner.json                    {kind: "gatereeve-run-stores/1", uid, dev, ino}
  .maintenance-lock/            taken for creation, migration and removal
  stores/                       0700
    <storeKey>/                 one per (repository, feature); 0700
      origin.json               written once, before publication
      workflow.sqlite.current-8 (+ -wal, -shm)
      objects/<sha256>
      progress/  handoff/  runner-comparison.key
    .incoming-<storeKey>/       staging (creation, migration); never a store
    .migrating-<storeKey>.json  migration intent record
    .removing-<storeKey>-<storeId>/  removal being checked; intact; never a store
    .deleting-<storeKey>-<storeId>/  removal committed; never a store
  receipts/                     0700; written only by the harvester
    <storeKey>.json
```

`storeKey` is the lowercase hex SHA-256 of `"<repositoryKey>/<featureId>"`
(D3, D6). The root is created on the first write and checked like the
installer root, with the shared helpers in `storage/scratch.js` (D7).

The root must be outside every checkout (D20). Before it's created or used,
GateReeve walks up from the root's real path to the filesystem root and
refuses if any directory on the way holds a `.git` entry (a folder or a
worktree's file). An override that points into a checkout is therefore refused,
not used.

The override is for GateReeve's own processes and tests. A harvester running
under a systemd user unit or a launchd job doesn't inherit a shell's
environment, so it takes any non-default root from its own configuration. With
no override, both resolve `~/.local/share/gatereeve/run-stores` from the home
directory alone, with no other environment input.

### Repository key (D3, D9, D13)

- A single-repository workspace uses its configured remote (default `origin`),
  normalized: `scp`-like and `ssh`/`git`/`http(s)` URLs become `host/path`, with
  user info and port dropped, a trailing `/` and `.git` removed, and the result
  lowercased. For example, every remote form of this repository becomes
  `github.com/trentbrown/gatereeve`.
- A local path or `file://` remote becomes `file/<absolute path>`. No remote at
  all becomes `local/<sha256 of the original checkout's real path>`.
- A multi-repository workspace uses `multi/` followed by each repository's
  canonical remote key (as above), sorted and joined with `+` (D28, Trent's
  choice). Local alias names don't affect it. Adding or removing a repository
  starts a new store.

### Origin record (D8)

```json
{"originVersion": 1, "storeId": "<uuid>", "storeKey": "<hex>",
 "repositoryKey": "github.com/trentbrown/gatereeve", "featureId": "<featureId>",
 "checkout": "<original checkout real path>", "workspace": "<workspace root real path>",
 "createdAt": "<ISO time>", "migratedFrom": null}
```

- `checkout` is the main worktree of the repository (from git's common
  directory), or the workspace root of a multi-repository workspace.
- `workspace` is the workspace the store was created in, or, for a migrated
  store, the workspace its old folder was in. That keeps the harvester's bucket
  key the same across migration.
- `migratedFrom` is `{stateFolder, method: "rename" | "copy", movedAt}` for a
  moved store.
- Opening a store checks that `origin.json` names the same key and feature.

### Protocol changes (D10, D11)

- A new module, `current/run-store.js`, resolves the root, the repository key,
  the store key and the store. It creates a store (under the lock: staged,
  `origin.json` written, then renamed into place) and migrates an old one.
- `CurrentCore.at` resolves the store, and `CurrentStore` gains `area` (the
  store directory) beside `home` (the feature home).
  - Feature documents and candidate capture still read `home`.
  - Run-area paths keep their logical `.gatereeve-current/<rest>` spelling and
    resolve to `<area>/<rest>`, so #147's review-activity code, handoff
    publication and object reads are unchanged apart from where the store
    lives.
  - `workflow-database.js`, `runner-profile.js` and the progress folder take
    `area`.
  - Identities built from `store.home` (source retention, view ownership,
    metrics workflow id) are unchanged.
- The database never creates a missing store directory. Only `run.start` and a
  fresh `run.resume-current` create a store.
- `run.start` and `run.resume-current` no longer create anything under
  `.gatereeve-current/` in the worktree, and write no `.gitignore` there.
- `status` reports `runStore: {root, storeKey, directory, location: "root" | "legacy" | null, conflict}`.
  Its `database.path` points into the store.

### Migration (D4, D12)

Before any write operation, an old store is moved if there's no store for
its key under the root. An old store is `<featureHome>/.gatereeve-current/`
holding anything besides `.gitignore`: a database, objects, or any other entry.
The move works like this (D32, D33):

1. Take the root's maintenance lock.
2. Check open jobs in the old database against their recorded owner process
   (the same identity `job.abandon` uses):
   - a live owner refuses the migration;
   - an owner verifiably gone lets it proceed. The job stays open, and
     `job.abandon` can close it in the new location;
   - a job with no owner record refuses, unless the human runs
     `gatereeve store migrate --open-jobs`. That never overrides a live owner.
3. Write the intent record `stores/.migrating-<storeKey>.json`
   (`{stateFolder, workspace, startedAt}`).
4. **Detach** the old folder in one atomic rename to
   `stores/.incoming-<storeKey>/`. After this, no process can reach it by its
   old path. Any connection already open keeps writing into the same files,
   which have moved with their inodes, so nothing written is lost.
   - If that rename fails across devices, the folder is instead renamed beside
     itself, to `<featureHome>/.gatereeve-moving-<storeKey>/`, on the same
     device. Migration continues in copy mode.
5. Recreate `<featureHome>/.gatereeve-current/` holding only a copy of its
   `.gitignore` (when it had one), so the worktree's tracked files don't
   change.
6. **Copy mode only:**
   - Open the detached database and take `BEGIN EXCLUSIVE`. That waits for any
     writer that opened it before the detach, and blocks every later one.
   - While holding the lock, copy every entry into `stores/.incoming-<storeKey>/`:
     the database and its `-wal` file, but not `-shm`, which SQLite rebuilds.
     Verify the bytes, then delete the detached folder, its database last.
   - Keep holding the lock for 3 seconds, longer than the 2-second busy
     timeout every GateReeve version uses, then close. A writer still waiting
     fails with "database is locked" instead of committing into a deleted file.
7. Write `origin.json`, publish the store by renaming `.incoming-<storeKey>`
   to `<storeKey>`, then remove the intent record.

An interrupted migration is finished by the next write for that key, or by
`store migrate`, from its intent record. A connection opened just before a
cross-device detach that isn't scheduled until after the lock has closed could
still write into the deleted copy. That needs a process stalled for seconds
between opening the database and starting its transaction. It's accepted as a
residual risk of the cross-device path only.
Read-only operations (`status`, `read`, `review.progress`) read the old
location until it's moved. If a store already exists under the root and
another worktree still holds an old database for the same key, that's a
conflict. The old database is left in place and reported by `status` and both
sweeps, never merged.

**Old stores in other worktrees (D26).** Before a new store is created
(`run.start` or a fresh `run.resume-current`), GateReeve looks for an old store
for the same feature in every worktree of the repository. It uses git's own
worktree list for that, and doesn't follow any file in a worktree. It looks at
`<worktree>/docs/issues/<featureId>/.gatereeve-current/` for a database or
objects.
- If an old store is found in another worktree, creation is refused. The error
  names that worktree, and tells you to run `gatereeve store migrate` there (or
  `--all`) first. The existing run is never stranded behind a new one.
- A multi-repository workspace whose root isn't a git repository has no
  worktree list. There, only the current feature home is checked.

**Independent clones (D29).** A separate clone of the same repository on the
same host has its own worktree list. GateReeve can't find it without scanning
the disk, and it never does that. If a feature already has an old store in one
clone and a run starts in another, the second run creates the root store. When
the first clone's old store later tries to move, it meets that store:
- The old store stays where it is, untouched. It is never merged, overwritten
  or deleted.
- `status` in that clone reports the conflict and names both locations.
- `store migrate` and `worktree sweep` list it as `workflow-state-not-moved
  (conflict)`. The worktree sweep never removes a worktree holding it
  unconfirmed.
- The human decides what to keep.

The mandate's "never two live databases" binds what migration does. Migration
never creates a second copy here. The two databases came from two independent
runs, started before either moved.

`gatereeve store migrate` moves the current feature's old store. With
`--all <checkout>`, it moves every idle old store in that checkout and its
linked worktrees.

### Concurrency (D5)

- Worktrees on one host share a feature's store and current run. SQLite and
  the event-sequence check already serialize writes.
- Creation, migration and removal take the root's maintenance lock.
- Hosts never share a store. The same key on two hosts gives two stores with
  different `storeId`s.

### Receipts and the fingerprint (D14, D15)

The harvester writes `receipts/<storeKey>.json`:
`{receiptVersion: 1, harvestedAt, harvesterVersion, storeId, storeKey, repositoryKey, featureId, fingerprint}`.

The `fingerprint` has `fingerprintVersion: 1`. It covers:

- `databases`: for each current-layout database by name,
  - `runs`: the highest event `sequence` per run;
  - `tables`: for each of `events`, `history`, `jobs`, `views` and `metadata`,
    `{rows, sha256}`. Rows are taken in primary-key order. Each row is
    `JSON.stringify` of its column values in declared column order, and each
    line ends with `\n`.
- `objects`: `{count, sha256}` over the sorted names of the objects this
  harvest actually uploaded or found unchanged, each followed by `\n`. Objects
  left out by design (binary, too large) are not in it.

**Binding to what was uploaded (D25).** The harvester computes the fingerprint
from exactly what it exported:
- the table digests from the same private database snapshot the upload read;
- the object list from the objects that ended uploaded or unchanged in that
  harvest.

A write after the snapshot, or an object added after the walk, therefore never
appears in the receipt.

**Comparison.** GateReeve computes the same shape from the live store, with the
object list taken over every 64-hex name in `objects/`. A receipt is current
only when:
- its `storeId` and `storeKey` match the origin;
- its `databases` has exactly one entry, the store's highest-numbered
  `workflow.sqlite.current-<N>` (the one the harvester reads), and that entry
  equals the live one;
- its object list equals every object in the store.

So a store holding an object the harvester skipped by design never has a
current receipt. Cleanup keeps it, and reports `objects not harvested: <n>`.
Other receipt fields are informational. GateReeve never writes receipts, and it
ignores `.tmp-*` names in `receipts/`. The harvester never writes anywhere else
under the root.

**What a receipt doesn't cover, and why deletion is still safe (D21).** A store
holds a closed set of entries besides its database and `objects/`:

- `progress/` holds live progress logs. #147 keeps everything that must survive
  in `objects/`, so these are scratch.
- `handoff/` holds reports copied byte for byte from retained objects.
- `runner-comparison.key` and `runner-key-*.pending` are key material, never
  uploaded.
- `origin.json`, a `.gitignore` carried over by migration, and `.pending-*`
  staging files.

All of them are either derived from content that is harvested and covered, or
are scratch or key material that must not be uploaded. So the database rows and
every retained object stand for the store's data. A receipt covers its last
change only when all of them were harvested.

A store is never removable when:

- it holds any other entry, for example an earlier-layout database, which is
  not harvested by design;
- its database records an open job, which means a review may still be writing
  progress.

### Exact contract for the harvester (D24)

**Root identity.**
- The root, `stores/` and `receipts/` are real directories, not symbolic links.
  They are owned by the current uid, with no group or other permission bits
  (`mode & 0o077 == 0`), and all on the root's device.
- `owner.json` is a regular file, not a link, owned by the uid, `mode & 0o077 == 0`,
  smaller than 32 KiB. Its contents are exactly
  `{"kind":"gatereeve-run-stores/1","uid":<int>,"dev":<int>,"ino":<int>}`.
- It matches when `kind` and `uid` are equal and `ino` equals the root's inode.
  `dev` must equal the root's device too, unless `owner.json`'s modification
  time is earlier than the current boot (macOS can renumber a device across a
  reboot, #159).
- GateReeve creates `stores/` and `receipts/` together with the root and
  `owner.json`. The harvester may create `receipts/` only if it's missing:
  non-recursively, mode 0700, after the identity check.

**Store.**
- A store folder is a real directory named by its `storeKey`, holding a valid
  `origin.json`. An origin-less store never exists under a published name.
  Creation and migration stage in a dot folder and publish by rename.
- Inside, it's today's `.gatereeve-current/` layout unchanged: the database
  `workflow.sqlite.current-<N>` with its `metadata.contract`, `objects/`, and so
  on. It also holds `origin.json`.
- `storeKey` = lowercase hex SHA-256 of the UTF-8 bytes of
  `repositoryKey + "/" + featureId`, with no trailing newline. The folder name
  equals `origin.storeKey`.
- `workspace` and `checkout` are always present, as absolute real paths.
  `workspace` is the workspace root the run worked in: the worktree or checkout
  root, or the workspace folder holding `.agentic-workflow.json`.
- A cross-device migration removes the database's `-wal` and `-shm` files
  together with the database.

**Row encoding.**
- Each row is a JSON array of its column values in declared order
  (`PRAGMA table_info` order), followed by `\n`.
- A TEXT value is `JSON.stringify(<string as stored>)`. JSON stored in a text
  column is not inlined.
- An INTEGER is its exact decimal digits (a BigInt is written with
  `toString()`). NULL is `null`. REAL and BLOB are out of contract: the STRICT
  schema has none.
- Rows come from `SELECT * FROM <table> ORDER BY <primary-key columns>`, in
  SQLite's default BINARY collation:
  - `metadata`: `key`
  - `events`: `run_id, sequence`
  - `jobs`, `views` and `history`: `id`
- An empty table is `{rows: 0, sha256: sha256("")}`.
- The tables are exactly `events`, `history`, `jobs`, `views` and `metadata` of
  a database whose `metadata.contract` is a layout the harvester knows. A store
  with an unknown layout gets no receipt.

**Receipt** (`receipts/<storeKey>.json`, written only by the harvester):

```json
{"receiptVersion": 1, "harvestedAt": "<ISO time>", "harvesterVersion": "<text>",
 "storeId": "<origin.storeId>", "storeKey": "<hex>", "repositoryKey": "<text>", "featureId": "<text>",
 "fingerprint": {"fingerprintVersion": 1,
   "databases": {"workflow.sqlite.current-8": {
     "runs": {"<runId>": <highest event sequence>},
     "tables": {"events": {"rows": <int>, "sha256": "<hex>"}, "history": {...}, "jobs": {...}, "views": {...}, "metadata": {...}}}},
   "objects": {"count": <int>, "sha256": "<hex>"}}}
```

- `runs` is keyed by `run_id`, with the highest `sequence` for that run.
- `objects.sha256` is over the sorted uploaded-or-unchanged names, each
  followed by `\n`. Names are sorted by code unit, and all of them are 64
  lowercase hex digits, so the order is the same everywhere.
- GateReeve compares the parsed values (deep equality), not bytes. Fields
  outside this schema are ignored.

### Cleanup (D16)

`gatereeve store sweep` previews every store: feature, checkout, phase, last
change and harvest state. A store holding any database file other than its
single highest-numbered `workflow.sqlite.current-<N>`, for example an
earlier-layout database carried over by migration, is listed with that reason
and is never removable (D30). A store is removable only when its receipt is
current, and also its run is complete or it hasn't changed for 30 days.

Removal needs `--apply` and a per-store confirmation at a terminal, or explicit
`--remove <storeKey>` names. There's no blanket `--yes`.

Removal is serialized against ordinary writes (D22):

1. Under the maintenance lock, the store is first renamed to
   `stores/.removing-<storeKey>-<storeId>`. From that moment, no new operation can
   reach it:
   - the store is resolved by its canonical path on every operation;
   - the database refuses a missing store directory (D11);
   - object, progress and handoff writes never create the store directory
     itself;
   - store creation needs the same lock.
2. In the renamed folder, GateReeve opens the database and takes
   `BEGIN EXCLUSIVE`. That waits for any connection opened before the rename,
   because SQLite locks follow the file and not its name. Holding that lock, it
   re-checks the entry set and open jobs, and recomputes the fingerprint.
3. If anything differs from the receipt, or any step after the rename fails
   (for example the exclusive lock times out), the folder is renamed back and
   reported. Nothing inside it has been touched, so it's intact.
4. Otherwise, while still holding the lock, GateReeve commits the removal by
   renaming the folder to `stores/.deleting-<storeKey>-<storeId>`. Only then
   does it delete the receipt (if its `storeId` matches) and the folder's
   contents.

The commit is a rename, not a marker inside the folder being deleted. So the
folder's name alone tells recovery what state it's in (D27):
- A `.removing-` folder is always intact. Recovery renames it back when no
  store holds its key, and otherwise reports it.
- A `.deleting-` folder may be partly deleted. Recovery only ever finishes
  deleting it, along with a receipt whose `storeId` matches.

Recovery runs under the maintenance lock, from the next operation for that
key and from the next sweep. An interrupted removal either restores the store
intact or completes. It is never left hidden, and a partial store is never
republished.

**Orphan receipts (D35).** A harvest can snapshot a store that is then
removed before its receipt is written. Such a receipt can never match, but it
is litter. Under the maintenance lock, `store sweep` deletes a receipt whose
`storeId` is held by no store, `.incoming-`, `.removing-` or `.deleting-`
folder for that key. The harvester never deletes a receipt it didn't just
write. Before its final rename, it re-checks that the store's `origin.json`
still holds the same `storeId`.

**Meaning of a removal.** A receipt means this state's telemetry was harvested.
The harvested copy is redacted, so it is not a backup the store can be restored
from. The sweep's preview and its confirmation prompt say so: removal is
permanent (D30).

Every write transaction also re-checks its path once it holds SQLite's write
lock (`BEGIN IMMEDIATE`). If the canonical database path no longer names the
file it opened (same device and inode), it rolls back and fails. This covers a
connection opened just before the rename that waits behind the removal's
exclusive lock. When it gets the lock, the path check fails, so it can't commit
into a deleted file and report success. A write that took its lock before the
rename commits first and changes the fingerprint, so the removal backs off.
Either way, a write never lands in a deleted store.

### Worktree sweep and desktop (D17, D18)

- `worktree sweep` drops the `harvested.json` marker.
  - A worktree's old store is listed as `workflow-state-not-moved`. That
    covers any `.gatereeve-current/` holding anything besides `.gitignore`
    (database, objects or other entries), and a `.gatereeve-moving-` folder
    (D34).
  - A `.gitignore`-only folder isn't listed.
  - Run completion is read from the root.
- The desktop watches the store directory as well as the feature home.

### Tests (D19)

Every test process gets a private `GATEREEVE_RUN_STORE_ROOT` from the
private-scratch helper and the isolated test runner.

## Alternatives considered

- **Pointer file in the worktree** naming the external store. Rejected by the
  human: the harvester must not follow references out of code folders.
- **Readable two-level layout** `<root>/<repositoryKey>/<featureId>/`. Feature
  IDs may contain `/`, and remote URLs aren't safe folder names. A hashed key
  with readable fields in `origin.json` is flat and safe (D6).
- **XDG or per-OS native roots.** A systemd timer and a shell could disagree
  about `XDG_DATA_HOME`, and the other GateReeve roots don't use it (D2).
- **Root commit as the repository key.** It survives renames, but forks share
  it, and a history can have several roots (D3).
- **Leave old stores in place, or migrate only by command.** The worktree would
  keep the only copy for longer, and two code paths would live on (D4).
- **Per-workspace stores.** They defeat continuity across worktrees (D5).
- **Receipts for in-worktree stores.** Not needed: moving them is the
  protection, and the worktree sweep lists any that haven't moved (D17).
- **Sequence-and-objects fingerprint** (the harvester's draft). It misses table
  changes that append no event (D14).

## Constraints

The mandate (D1) is binding. Its constraints are recorded in the run's grant.
The main ones here:

- No pointer-following.
- Run folders are never committed.
- #147's review-activity code changes only in where the store lives.
- Migration moves a store and never leaves two live databases.
- Deletion needs a current receipt and the human's confirmation.
- It must work on macOS and Linux, including the harvester host.
- No local paths or hostnames in public text.
- No merge without Trent.

Also:

- The runner comparison key stays inside its store. It is never committed or
  uploaded.
- The plugin protocol projection for the desktop is regenerated
  (`scripts/stage-protocol.mjs`).

## Open risks

- **Repository rename or transfer.** It changes the key, and a new store
  starts. The old one stays listed by `store sweep`. There's no automatic
  re-key.
- **An older GateReeve process** that still writes to the worktree after a
  migration recreates an old database there. That's detected as a conflict and
  reported, not merged.
- **Two worktrees that ran the same feature separately** before this change.
  Only one of them can move. The other stays in its worktree and is listed by
  the worktree sweep.
- **The harvester builds against this contract** (telemetry repository). A
  change to the layout, origin, receipt or fingerprint needs a coordinated
  update.
- **A store opened from a different worktree** gets view-ownership and
  source-retention identities from that worktree's feature home, as today.

## Changes
