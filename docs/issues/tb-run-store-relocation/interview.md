# Interview - tb-run-store-relocation

**Feature start:** 2026-11-28
**Status:** concluded 2026-11-28

GitHub issue #173 (tracking #150), with #174's surviving part folded in. The
issue's agreed direction and the decisions the human made before this run
are binding inputs. The human was asked about the choices that were genuinely
open (D1 to D5). Choices the issue, the binding constraints, the harvester's
recorded inputs (the #173 comment) or the code settle are `agent` entries, with
their options and reversibility.

Each entry: **Question** / **Answer** / **Answered by:** `human | agent` /
**Decision**, plus **Options** and **Reversibility** for agent entries.

## Binding inputs (human, before this run)

- **No pointer-following.** The harvester never follows a pointer file or link
  out of a worktree. The store root is outside checkouts, and each store records
  its origin checkout. The harvester attributes stores by that record.
- **#174 folded in.** Removing a worktree no longer deletes run data once stores
  are outside worktrees, so the "gate worktree removal on a harvest" half of
  #174 goes away. What survives is a cleanup rule for the external store: delete
  a store's data only after a recorded harvest that covers its last change, and
  only with the human's confirmation. #173 and #174 are re-worded to match, and
  #174 is closed as folded in once the PR covers it.
- **Run folders are never committed** (#177). The committed copies were removed
  without rewriting history.
- **#147's review-activity code** stays unchanged apart from where the store lives.
- **Any host.** It must work on Linux and macOS hosts, including the host that
  runs the hourly harvester as a systemd user timer.

## Harvester inputs (issue #173 comment)

1. Key continuity: the origin record carries both the original checkout (for
   attribution) and the workspace the run worked in (the harvester's bucket key
   today), so data from before and after migration lands under one key.
2. Migration moves a store, never copies it. If a copy is unavoidable, the old
   location keeps no database.
3. Receipt fingerprint is semantic, not file stats. Receipt name
   `sha256("<repository key>/<featureId>").json` under the root's receipts
   area, written only when every item of that store was uploaded or unchanged.
4. Open: whether the sweep needs receipts for stores still inside worktrees.

## Evidence base (main 257be00, rc.35)

- The run area is `docs/issues/<featureId>/.gatereeve-current/` in the feature
  home. `CurrentStore` takes one root (`home`, the feature home) and uses it
  both for feature documents (`readSafe(home, 'design.md')`, candidate capture)
  and for the run area (`.gatereeve-current/objects/...`, handoff reports).
- `workflow-database.js` opens `<home>/.gatereeve-current/workflow.sqlite.current-8`
  and creates the folder on any write (`mkdir -p`).
- `runner-profile.js` keeps `runner-comparison.key` in the same folder.
- `review-activity.js` (#147) writes live progress to
  `.gatereeve-current/progress/` under `store.home`, and reads retained objects
  through `store.localBytes('.gatereeve-current/objects/<hash>')`.
- `final-handoff.js` publishes reports to `.gatereeve-current/handoff/<hash>/`.
- `run.start` and `run.resume-current` create the folder and its
  `.gitignore` (`/*`, `!/.gitignore`).
- `cli/src/worktree-sweep.js` lists a state folder as unharvested unless a
  `harvested.json` marker is newer than every file. Nothing writes that marker.
  It also reads worktree databases to see whether a run is complete.
- The desktop watches the feature home recursively for changes.
- `store.home` is also used as an identity: source-retention owners, review-view
  ownership markers and the metrics workflow id.
- Existing persistent roots: installers at `~/.local/share/gatereeve/installers`
  and metrics at `~/.local/share/gatereeve/performance`, on macOS too, with an
  env override each. They ignore `XDG_DATA_HOME`. The installer root has the
  `owner.json` identity check, using the shared helpers in `storage/scratch.js`
  (inode match, and device unless the record predates this boot, #159).
- Feature IDs are Git-compatible names and may contain `/`.

## Entries

### D1. Autonomy for this run

**Question:** Which autonomy level should this run use?
**Answer:** Mandated. The human then granted the drafted mandate as shown (goal
plus 10 constraints), recorded with `run.set-dial`.
**Answered by:** human
**Decision:** `mandated`. Reviews converge under mandated rules. The PR ends
ready and unmerged, and the merge is Trent's.

### D2. Store root location per OS

**Question:** Where does the persistent root live?
**Answer:** `~/.local/share/gatereeve/run-stores` on every OS, overridden only
by `GATEREEVE_RUN_STORE_ROOT`.
**Answered by:** human
**Decision:** As answered. It matches the installer and metrics roots. Ignoring
`XDG_DATA_HOME` means a systemd user timer and an interactive shell can't
resolve different roots.

### D3. Repository key

**Question:** What keeps a feature's store stable across worktrees, re-clones
and hosts?
**Answer:** The canonical remote URL: the configured remote, normalized (scheme,
credentials, port and `.git` stripped, lowercased). A repository with no remote
falls back to a key derived from its original checkout path.
**Answered by:** human
**Decision:** As answered. The store folder is named
`sha256("<repository key>/<featureId>")`, so a feature ID containing `/` keeps the
layout flat. Renaming or transferring the repository changes the key (D13).

### D4. Existing in-worktree stores

**Question:** What happens to stores already inside worktrees?
**Answer:** Move on the next write, plus a `gatereeve store migrate` command.
**Answered by:** human
**Decision:** The first write operation moves the store (rename on the same
filesystem; otherwise copy, verify, then remove the old database). It refuses
while a job is open. Read-only operations read the old location until then. The
command moves idle stores, for example before a worktree is removed.

### D5. Two sessions on one feature

**Question:** Two worktrees on one host share one store. What happens?
**Answer:** Share the run.
**Answered by:** human
**Decision:** Both worktrees see the same current run. SQLite transactions and
the event-sequence check serialize writes, and a second `run.start` is refused
with "use run.resume-current". Each candidate pins its own worktree's source.
Two hosts always have separate stores and separate runs. There is no cross-host
sync.

### D6. Root layout

**Question:** What does the root hold?
**Answer:** `owner.json` (identity), `stores/<storeKey>/` (one per feature), and
`receipts/<storeKey>.json` (harvest receipts, written by the harvester). It also
has a `.maintenance-lock` directory taken for creation, migration and removal.
Staging entries start with `.` and are never stores.
**Answered by:** agent
**Options:** (a) the harvester draft's `<root>/<repository key>/<featureId>/`,
two readable levels; (b) a flat hashed `stores/<storeKey>/` with the readable
names inside `origin.json`.
**Decision:** (b). Feature IDs may contain `/` and remote URLs contain
characters that are unsafe in folder names. A hashed name is flat and safe, and
it's the same name the harvester already chose for receipts. The receipts folder
is a sibling of `stores/`, so the store walk never meets it.
**Reversibility:** Medium. The harvester builds against it, so a later change
needs a coordinated change on both sides.

### D7. Root identity

**Question:** How is the root trusted?
**Answer:** The same way as the installer root. The root is mode 0700 and owned
by the user. `owner.json` records
`{kind: "gatereeve-run-stores/1", uid, dev, ino}` and is matched with the
shared helpers (inode always; device too unless the record predates this boot).
`stores/` and `receipts/` are 0700 on the same device. A symbolic link at the
root or at any store is refused.
**Answered by:** agent
**Decision:** Reuse `storage/scratch.js`'s exported helpers. Create the root
lazily on the first write.
**Reversibility:** High.

### D8. Origin record

**Question:** What does a store record about itself?
**Answer:** `origin.json`, written once before the store is published and
never changed:
`{originVersion: 1, storeId, storeKey, repositoryKey, featureId, checkout, workspace, createdAt, migratedFrom}`.
- `checkout` is the original checkout: the main worktree of the repository, or
  the workspace root of a multi-repository workspace.
- `workspace` is the workspace root where the store was created. For a migrated
  store it's the workspace the old store lived in, so the harvester's
  `<workspace>/<featureId>` bucket key stays the same (harvester input 1).
- `storeId` is a random UUID, so a removed and re-created store, or the same
  key on two hosts, is never mistaken for another.
- `migratedFrom` is `null` or `{stateFolder, method: "rename" | "copy", movedAt}`.
**Answered by:** agent
**Options:** a database metadata row; a file. **Decision:** a file. The harvester
reads it without opening the database, and it exists before the database does.
**Reversibility:** Medium (versioned).

### D9. Resolving the store from a checkout

**Question:** How does the protocol find a feature's store without a store file
in the worktree?
**Answer:** It computes the store from the resolved context: repository key
(from the configured remote, read through git) plus feature ID, then the root
path. No file in the worktree is read for this. Opening a store checks that its
`origin.json` names the same repository key and feature ID.
**Answered by:** agent
**Decision:** As answered. Multi-repository workspaces use the sorted
`alias=key` pairs of their repositories, joined with `,` and prefixed `multi/`.
**Reversibility:** Medium.

### D10. Splitting the feature home from the run area

**Question:** `CurrentStore` uses one root for documents and run data. How is it
split?
**Answer:** `CurrentStore` keeps `home` (the feature home, for documents and as
today's identity) and gains `area` (the run store directory). Every run-area
path is still written `.gatereeve-current/<rest>` by its callers, and resolves
to `<area>/<rest>`. That keeps review-activity, handoff and object paths
unchanged as the binding input requires. The database, runner key and progress
folder take the area directly. Identities that use `store.home` (source
retention, view ownership, metrics workflow id) are unchanged.
**Answered by:** agent
**Options:** (a) logical prefix mapping; (b) rewrite every caller to a new
path API. **Decision:** (a). It's the smallest change, and #147's code stays
as it is.
**Reversibility:** High.

### D11. No store is created except deliberately

**Question:** Today any write creates the folder. Is that kept?
**Answer:** No. The database refuses to create a missing store directory. Only
`run.start` and a fresh `run.resume-current` create a store (under the lock:
staged, `origin.json` written, then renamed into place). Migration publishes the
same way. A write that races a removal fails cleanly instead of creating an
empty, unattributed store.
**Answered by:** agent
**Reversibility:** High.

### D12. Migration mechanics

**Question:** How is an in-worktree store moved safely?
**Answer:** Under the root lock:
1. Refuse while the old database records an open job.
2. Fold the write-ahead log into the database (`wal_checkpoint(TRUNCATE)`).
3. Create `stores/.incoming-<storeKey>/` with a `migration.json` intent record.
4. Move every entry except `.gitignore` into it, by rename. On a
   cross-device error, switch to copy mode: copy each entry, verify the bytes,
   then remove the old entries (database last).
5. Write `origin.json` with `migratedFrom`, rename the staging folder to
   `stores/<storeKey>`, and remove `migration.json`.

The old folder keeps only its `.gitignore`, which may be tracked in git, so
moving the store never changes tracked files. The next write finishes an
interrupted migration from its intent record. A store that already exists for
that key while another worktree still holds an old database is a conflict: the
old one is left in place and reported, never merged.
**Answered by:** agent
**Reversibility:** Low once stores are moved (moving back is manual).

### D13. Remote normalization details

**Question:** How exactly is a remote URL turned into a key?
**Answer:**
- `scp`-like `user@host:path`, and `ssh://`, `git://`, `http(s)://` URLs, become
  `host/path`. User info and port are dropped, a trailing `/` and `.git` are
  removed, and the key is lowercased.
- A local path or `file://` remote becomes `file/<absolute path>`.
- No remote at all becomes `local/<sha256 of the original checkout real path>`.
**Answered by:** agent
**Reversibility:** Medium (it changes every key).

### D14. Harvest fingerprint

**Question:** What exactly does a receipt's fingerprint cover?
**Answer:** Everything the harvester harvests, by content:
- For every current-layout database (`workflow.sqlite.current-<N>`): the highest
  event `sequence` per run, and, for each exported table (`events`, `history`,
  `jobs`, `views`, `metadata`), the row count and the SHA-256 of its rows.
  Rows are ordered by primary key, each row is serialized as
  `JSON.stringify` of its column values in declared column order, and each line
  ends with `\n`.
- For `objects/`: the count and the SHA-256 of the sorted names that are 64 hex
  digits, each followed by `\n`.

The harvester's proposal (sequence plus object names) misses changes that
append no event, such as a job's result or a review view closing. A table
digest catches them and still ignores file stats and WAL checkpoints.
**Answered by:** agent
**Reversibility:** Medium (versioned `fingerprintVersion`).

### D15. Receipt format and currency

**Question:** When does a receipt cover a store's last change?
**Answer:** The receipt at `receipts/<storeKey>.json`:
`{receiptVersion: 1, harvestedAt, harvesterVersion, storeId, storeKey, repositoryKey, featureId, fingerprint}`.
It's current when `storeId` and `storeKey` match the store's origin and
`fingerprint` equals the fingerprint GateReeve computes from the store now.
GateReeve never writes a receipt. It creates `receipts/` with the root, and the
harvester may create it if it's missing.
**Answered by:** agent
**Reversibility:** Medium.

### D16. Store cleanup command

**Question:** What does the cleanup rule look like?
**Answer:** `gatereeve store sweep` lists every store with its feature,
checkout, current phase, last change and harvest state (`harvested`,
`changed since harvest`, `never harvested`, `receipt unreadable`,
`earlier layout, not harvested by design`). A store can be removed only when
its receipt is current. It also needs its run complete, or no change for 30
days (the worktree sweep's stale threshold, kept as #174 asked). Removal needs
`--apply` with a per-store terminal confirmation, or explicit
`--remove <storeKey>` names. There's no blanket `--yes`. Just before deleting,
under the lock, it recomputes the fingerprint, then renames the store to a
`.removing-` name and deletes it along with its receipt.
**Answered by:** agent
**Reversibility:** High.

Refined by D21 (what a receipt covers) and D22 (removal against concurrent
writes) after design review round 1.

### D17. Worktree sweep after the move

**Question:** What changes in `gatereeve worktree sweep`?
**Answer:**
- The never-written `harvested.json` marker is retired.
- A worktree folder that still holds an old database is listed as
  `workflow-state-not-moved`, with the hint `gatereeve store migrate`.
- A folder with only `.gitignore` isn't listed.
- "GateReeve run complete" is read from the feature's store under the root.

That answers harvester input 4: no receipts are needed for in-worktree stores,
because moving them is the protection.
**Answered by:** agent
**Reversibility:** High.

### D18. Desktop

**Question:** The desktop watches the feature home. What changes?
**Answer:** The snapshot reports the run store directory, and the desktop
watches it as well as the feature home.
**Answered by:** agent
**Reversibility:** High.

### D19. Tests never touch the real root

**Question:** How are tests kept off `~/.local/share`?
**Answer:** The private-scratch test helper and the isolated test runner give
every test process its own `GATEREEVE_RUN_STORE_ROOT`, as they already do for
scratch and metrics.
**Answered by:** agent
**Reversibility:** High.

## Design review round 1 (Codex, FAIL: F1 to F3) and the harvester's reply

### D20. The root is never inside a checkout

**Question:** (F3) An override could point the root into a worktree. How is
that prevented? (harvester) A systemd or launchd harvester doesn't inherit a
shell's environment. How does it find the root?
**Answer:** Before the root is created or used, GateReeve walks up from its real
path and refuses if any directory on the way holds a `.git` entry. The override
is for GateReeve's own processes and tests. A harvester takes a non-default root
from its own configuration. With no override, both sides resolve
`~/.local/share/gatereeve/run-stores` from the home directory alone.
**Answered by:** agent
**Options:** (a) refuse roots inside any git working tree; (b) refuse only
roots inside the current workspace. **Decision:** (a). It also covers other
checkouts on the host.
**Reversibility:** High.

### D21. What a receipt covers

**Question:** (F2) Progress and handoff files aren't in the fingerprint. Can
deleting a store lose a change no harvest covered?
**Answer:** No, by a closed entry set. Besides the database and `objects/`, a
store may hold only:
- `progress/` (live scratch; #147 keeps what must survive in `objects/`);
- `handoff/` (reports copied byte for byte from objects);
- the runner key and its pending files (key material, never uploaded);
- `origin.json`, a migrated `.gitignore`, and `.pending-*` staging files.

A store holding any other entry (for example an earlier-layout database, not
harvested by design), or a database recording an open job, is never removable.
The fingerprint counts all 64-hex object names, including objects left out by
design, and ignores `.pending-*` names. GateReeve ignores `.tmp-*` names in
`receipts/`.
**Answered by:** agent
**Reversibility:** High.

### D22. Removal against concurrent writes

**Question:** (F1) A write can land between the receipt check and the deletion.
How is removal serialized?
**Answer:** Under the maintenance lock, removal:
1. renames the store to a `.removing-` name first;
2. opens its database with `BEGIN EXCLUSIVE`, which waits for any connection
   opened before the rename;
3. re-checks the entry set, open jobs and fingerprint;
4. restores the name on any difference, and otherwise deletes the store while
   holding the lock.

Every write transaction, once it holds the write lock, re-checks that the
canonical database path still names the file it opened, and rolls back
otherwise. Object, progress and handoff writes never create the store directory
itself.
**Answered by:** agent
**Options:** (a) a store-wide lock taken by every write; (b) rename first plus a
path re-check in the write transaction. **Decision:** (b). Ordinary writes take
no new lock or wait, and the race is closed by SQLite's own file locking.
**Reversibility:** High.

### D23. Receipts folder name

**Question:** (harvester) The harvester draft named the folder
`.harvest-receipts/`. Which name?
**Answer:** `receipts/`. Stores now live under `stores/`, so the receipts folder
needs no dot to keep it out of the store walk. The harvester writes
`.tmp-<random>` files with exclusive create, without following links, then
fsyncs them and renames each into place in that folder. GateReeve ignores
`.tmp-*` names.
**Answered by:** agent
**Reversibility:** High (both sides not yet built).

## Harvester review of the preview, and design review round 2 (Codex, FAIL: F1 to F4)

### D24. Exact encodings and schemas

**Question:** (harvester) Both sides must compute identical bytes. What's
exact?
**Answer:**
- Rows are JSON arrays in `PRAGMA table_info` order. TEXT is
  `JSON.stringify` as stored, not inlined. INTEGER is exact decimal digits, and
  NULL is `null`. REAL and BLOB are out of contract.
- Order is SQL `ORDER BY` primary key, in BINARY collation. An empty table is
  `sha256("")`. The table set is exact, and an unknown layout gets no receipt.
- The `owner.json` schema and identity check are given in full.
- GateReeve creates `receipts/` with the root. The store's inside is today's
  layout plus `origin.json`, and an origin-less store is never published.
- The `storeKey` hash input is UTF-8 with no trailing newline. `workspace` is
  always an absolute real path.
- A cross-device migration removes `-wal` and `-shm` with the database.
- The receipt schema is given field by field.

All of it is in design.md, "Exact contract for the harvester".
**Answered by:** agent
**Reversibility:** Medium (shared contract, versioned).

### D25. The receipt covers only what was uploaded

**Question:** (F1, F2) Objects skipped by design were counted as covered, and
the fingerprint wasn't bound to the exported snapshot. How is the mandate's
deletion condition kept exactly?
**Answer:** The harvester computes the fingerprint from what it exported: the
table digests from the snapshot the upload read, and the object list from the
objects that ended uploaded or unchanged. GateReeve compares against every
object in the live store. A store holding an object skipped by design never has
a current receipt, and cleanup keeps it (`objects not harvested: <n>`). This
replaces D21's narrower reading of "last change".
**Answered by:** agent
**Options:** (a) count skipped objects as covered (rejected: it deletes data
that was never uploaded, against the mandate); (b) only uploaded objects count.
**Decision:** (b).
**Reversibility:** High.

### D26. Old stores in other worktrees block creation

**Question:** (F3) A new run in a second worktree could create a root store
while the existing run's old store sits in another worktree.
**Answer:** Before creating a store, GateReeve checks every worktree in git's
worktree list for an old store of the same feature. It refuses creation if one
exists elsewhere, and names the `store migrate` step. A multi-repository
workspace whose root isn't a git repository checks only its own feature home.
**Answered by:** agent
**Options:** (a) refuse and name the migration; (b) migrate it automatically
from the other worktree. **Decision:** (a). Another session may still be live
there, possibly on an older GateReeve.
**Reversibility:** High.

### D27. Interrupted removal is recoverable

**Question:** (F4) A failure after the removal rename would hide the store.
**Answer:** Any failure or difference after the rename renames the folder back.
A `removal.json` commit marker is written before deletion. Under the
maintenance lock, the next operation for that key, or the next sweep, either
restores a `.removing-` folder without the marker or finishes deleting one with
it.
**Answered by:** agent
**Reversibility:** High.

## Harvester notes and design review round 3 (Codex, FAIL: F1 to F3)

### D28. Store key for multi-repository workspaces

**Question:** (F3) The `multi/alias=key` form was an agent extension of the
store-key contract, which the mandate reserves to Trent. Which form?
**Answer:** Sorted remote keys: `multi/` followed by each repository's canonical
remote key, sorted and joined with `+`. Aliases don't affect it, and adding or
removing a repository starts a new store.
**Answered by:** human
**Decision:** As answered. It replaces the multi-repository part of D9.

### D29. Independent clones

**Question:** (F2) Old stores in a separate clone can't be found before
creation. What happens?
**Answer:** GateReeve never scans the disk for clones, so it can't find them. A
later migration from that clone meets the existing root store. The old store
is then left in place, untouched and never merged, and is reported by `status`,
`store migrate` and `worktree sweep` as a conflict for the human to decide.
Intent 2 is narrowed to say that, before migration, old stores are found only
in linked worktrees.
**Answered by:** agent
**Options:** (a) scan the home directory for clones (slow, and it reads
unrelated checkouts); (b) report the conflict and let the human decide.
**Decision:** (b).
**Reversibility:** High.

### D30. Which databases a receipt covers, and what removal means

**Question:** (harvester) It reads only the highest-numbered current database.
What does `databases` hold? And what does a receipt promise?
**Answer:**
- `databases` has exactly one entry, the highest-numbered
  `workflow.sqlite.current-<N>`. A store holding any other database file is
  listed with that reason and is never removable.
- A receipt means the state's telemetry was harvested. The harvested copy is
  redacted, so it isn't a restorable backup. The sweep's preview and its
  confirmation say removal is permanent.
- The harvester rewrites a receipt only when its fingerprint or `storeId`
  changes, so `harvestedAt` isn't compared. When a harvest writes no receipt,
  it leaves the old one, which then simply doesn't match.
**Answered by:** agent
**Reversibility:** High.

### D31. Two-phase removal names

**Question:** (F1) A commit marker inside the folder being deleted can't tell
an intact store from a partly deleted one.
**Answer:** The removal is committed by a second rename:
- `.removing-<storeKey>-<storeId>` means checking, and the folder is intact.
- `.deleting-<storeKey>-<storeId>` means committed, and the folder may be
  partly deleted.

Recovery restores only `.removing-` folders, and only finishes `.deleting-`
ones. The receipt is deleted only after the commit rename, and only when its
`storeId` matches. This replaces the marker in D27.
**Answered by:** agent
**Reversibility:** High.

## Design review round 4 (Codex, FAIL: F1 high, F2 and F3 medium; mandate PASS)

### D32. Exclusive access during migration

**Question:** (F1) An older GateReeve process can still write to the old
location while a cross-device copy runs, and the change is lost.
**Answer:** Migration first detaches the old folder with one atomic rename:
straight into `stores/.incoming-<storeKey>/` when it's on the same device, or
beside itself as `.gatereeve-moving-<storeKey>` otherwise. No new opener can
then reach it by path.
- On the same device, the files move with their inodes, so an already-open
  writer's commits land in the moved store.
- In copy mode, `BEGIN EXCLUSIVE` on the detached database waits for earlier
  writers and blocks later ones while the copy is made, verified and the source
  deleted. `-shm` isn't copied. The lock is then held 3 seconds past the
  2-second busy timeout, so waiting writers fail instead of committing into a
  deleted file.
- The intent record moves to `stores/.migrating-<storeKey>.json`, written
  before the detach.

This replaces D12's checkpoint-and-move-entries steps.
**Answered by:** agent
**Residual risk:** a process stalled for seconds between opening and beginning
its transaction, on the cross-device path only.
**Reversibility:** High.

### D33. Open jobs left by an interrupted run

**Question:** (F2) Refusing migration while any job is open strands a run whose
job was interrupted, because `job.abandon` is itself a write.
**Answer:**
- Migration refuses only for a job whose recorded owner process is alive.
- A verifiably gone owner lets it proceed. The job stays open and can be
  abandoned in the new location.
- A job without an owner record refuses, unless the human passes
  `store migrate --open-jobs`, which never overrides a live owner.
**Answered by:** agent
**Reversibility:** High.

### D34. Old stores without a database

**Question:** (F3) The worktree sweep warned only about old databases.
**Answer:** It lists any `.gatereeve-current/` holding anything besides
`.gitignore` (database, objects or other entries), and any
`.gatereeve-moving-` folder, as `workflow-state-not-moved`.
**Answered by:** agent
**Reversibility:** High.

### D35. Orphan receipts

**Question:** (harvester) A store removed during a harvest can leave a receipt
behind.
**Answer:** Under the lock, `store sweep` prunes any receipt whose `storeId` is
held by no store, staging or removal folder for its key. The harvester
re-checks `origin.json` before its final rename, and never deletes receipts.
**Answered by:** agent
**Reversibility:** High.
