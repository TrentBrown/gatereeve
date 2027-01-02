import { DatabaseSync } from 'node:sqlite';
import { lstat, open } from 'node:fs/promises';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { openClaimCount } from '../../storage/job-claims.js';
import { CONTRACT, canonical, requireThat } from './contracts.js';

// One database per contract. An earlier contract's database (current/6 used
// plain workflow.sqlite) is never written or migrated. A later contract only
// opens it read-only to read its activation for provenance (earlierActivation);
// explicit run.resume-current starts a fresh current run beside it.
export const DATABASE_NAME = `workflow.sqlite.${CONTRACT.replace(/^gatereeve\//u, '').replace('/', '-')}`;
// Earlier contracts' database names, newest first. They are read only to
// preserve activation provenance on explicit resumption; never written.
export const EARLIER_DATABASE_NAMES = Object.freeze(['workflow.sqlite.current-7', 'workflow.sqlite']);
const VERSION = 1;
const PAIRED_VERSION = 2;
const LEGACY_PAIR_MARKER = canonical({ admission: 'one-pair/1' });
const PAIR_MARKER = canonical({ admission: 'one-pair/2' });

const CUTOFF_MARKER = canonical({ admission: 'review-cutoff/1' });
const VERIFICATION_MARKER = canonical({ admission: 'pair-verification/1' });
const CONTINUITY_MARKER = canonical({ admission: 'pair-continuity/1' });
const admission = db => db.prepare("SELECT value FROM metadata WHERE key='review-admission'").get()?.value;
const protectedStore = db => [CUTOFF_MARKER, VERIFICATION_MARKER, CONTINUITY_MARKER].includes(admission(db));
export const reviewUpgradeRequired = db => !protectedStore(db);
export const UPGRADE_REQUIRED = 'Upgrade all clients, settle outstanding work, then use run.resume-current with runId, implementers and human reviewUpgrade authority.';

// The compatibility boundary belongs to the database, independent of which
// review or delegation paths the feature will use. Keep the export contract.
function protectReviews(db) {
  db.exec('PRAGMA user_version = ' + PAIRED_VERSION);
  db.prepare("INSERT OR REPLACE INTO metadata VALUES ('review-admission',?)").run(CUTOFF_MARKER);
}
export const WORKFLOW_SCHEMA = `
CREATE TABLE metadata(key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE events(run_id TEXT NOT NULL, sequence INTEGER NOT NULL, operation_id TEXT NOT NULL, body TEXT NOT NULL,
 PRIMARY KEY(run_id,sequence), UNIQUE(run_id,operation_id)) STRICT;
CREATE TABLE jobs(id TEXT PRIMARY KEY, claimed INTEGER NOT NULL DEFAULT 0, body TEXT) STRICT;
CREATE TABLE views(id TEXT PRIMARY KEY, body TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0) STRICT;
CREATE TABLE history(id TEXT PRIMARY KEY, run_id TEXT NOT NULL, kind TEXT NOT NULL, recorded_at TEXT NOT NULL,
 source TEXT NOT NULL, body TEXT NOT NULL) STRICT;
CREATE INDEX history_run_kind ON history(run_id,kind,recorded_at);
PRAGMA user_version = 1;`;

function checkVersion(db, write) {
  let version = db.prepare('PRAGMA user_version').get().user_version;
  if (version === 0 && write) {
    requireThat(!db.prepare("SELECT name FROM sqlite_master WHERE type='table'").get(), 'Unrecognized workflow database');
    db.exec(WORKFLOW_SCHEMA);
    db.prepare('INSERT INTO metadata VALUES (?,?)').run('contract', CONTRACT);
    protectReviews(db);
    version = PAIRED_VERSION;
  }
  requireThat(version === VERSION || version === PAIRED_VERSION, 'Unsupported workflow database schema; no automatic migration');
  const meta = db.prepare('SELECT value FROM metadata WHERE key=?');
  requireThat(meta.get('contract')?.value === CONTRACT, 'Unsupported workflow database contract; preserve it and explicitly start a new workflow');
  const marker = meta.get('review-admission')?.value;
  requireThat(version === PAIRED_VERSION ? [LEGACY_PAIR_MARKER, PAIR_MARKER, CUTOFF_MARKER, VERIFICATION_MARKER, CONTINUITY_MARKER].includes(marker) : marker === undefined,
    'Unsupported workflow database contract for review admission. Restore the intact store.');
}

// Each operation owns a short connection/transaction. No connection is retained
// across model or test execution, and inspection never creates an absent store.
// `directory` is the run store (issue #173). It is never created here: a write
// to a missing store fails, so a write that races a removal can't create an
// empty, unattributed store.
// SQLite can unlink the WAL or SHM while another connection is closing.
// On a concurrent lstat some filesystems expose the just-unlinked regular
// inode with zero links. Re-observe the named sidecar, never open that stale
// inode. A symlink, non-file or multiple links still fails immediately.
export async function checkDatabaseSidecar(path, stat=lstat){
  for(let attempt=0;attempt<4;attempt++){
    let info;
    try{info=await stat(path)}catch(error){if(error.code==='ENOENT')return;throw error}
    requireThat(info.isFile()&&!info.isSymbolicLink()&&(info.nlink===0||info.nlink===1),'Unsafe workflow database sidecar');
    if(info.nlink===1)return;
  }
  requireThat(false,'Concurrent update: workflow database sidecar is changing; retry the current operation');
}
export async function database(directory, write, fn, upgrade = null) {
  if (!directory) {
    requireThat(!write, 'No run store exists for this feature; start a run first (run.start)');
    return null;
  }
  const path = join(directory, DATABASE_NAME);
  let dir;
  try {
    dir = await lstat(directory);
    requireThat(dir.isDirectory() && !dir.isSymbolicLink(), 'Unsafe workflow database directory');
    const info = await lstat(path);
    requireThat(info.isFile() && !info.isSymbolicLink() && info.nlink === 1, 'Unsafe workflow database file');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (!write) return null;
    requireThat(dir, `The run store ${directory} is missing (it may have been removed); no write was made`);
    try { const file = await open(path, 'wx', 0o600); await file.close(); }
    catch (cause) { if (cause.code !== 'EEXIST') throw cause; }
    const info = await lstat(path);
    requireThat(info.isFile() && !info.isSymbolicLink() && info.nlink === 1, 'Unsafe workflow database file');
  }
  for (const suffix of ['-wal', '-shm']) await checkDatabaseSidecar(path+suffix);
  const opened = await lstat(path);
  const db = new DatabaseSync(path, { readOnly: !write, enableForeignKeyConstraints: true });
  try {
    db.exec('PRAGMA busy_timeout = 2000');
    if (write) {
      db.exec('PRAGMA journal_mode = WAL');
      db.exec('PRAGMA synchronous = FULL');
      db.exec('BEGIN IMMEDIATE');
      // Holding the write lock, the canonical path must still name the file
      // opened (AC10): a store renamed for removal is never written. Checked
      // synchronously: yielding while holding the lock would let another
      // same-process writer block the event loop in its busy wait.
      let now = null;
      try { now = lstatSync(path); } catch { now = null; }
      if (!now || now.dev !== opened.dev || now.ino !== opened.ino) {
        db.exec('ROLLBACK');
        requireThat(false, `The run store ${directory} moved or was removed while this write waited; nothing was committed`);
      }
    }
    try {
      checkVersion(db, write);
      if (write && !protectedStore(db)) {
        requireThat(upgrade, UPGRADE_REQUIRED);
        upgrade(db);
        protectReviews(db);
      }
      const value = fn(db);
      requireThat(!value || typeof value.then !== 'function', 'Workflow transactions must not await external work');
      if (write) db.exec('COMMIT');
      return value;
    } catch (error) { if (write) db.exec('ROLLBACK'); throw error; }
  } finally { db.close(); }
}

export function historyRow(db, { id, runId, kind, recordedAt, source, body }) {
  db.prepare('INSERT INTO history VALUES (?,?,?,?,?,?)').run(id, runId, kind, recordedAt, source, canonical(body));
}
export function projectEvent(db, event) {
  const { runId, hash, type, payload, recordedAt } = event;
  // The human-confirmed grant and compatibility change commit together.
  // A previous current/8 writer cannot enforce the selected verification.
  if ((type === 'OBSERVATION' && payload.terminalRepair) || type === 'PLANNING_REVIEW_FAILED' || (type === 'DECIDED' && payload.pair?.refreshPolicy)
    || (type === 'JOB_ABANDONED' && payload.basis === 'local-verification-owner-gone'))
    db.prepare("UPDATE metadata SET value=? WHERE key='review-admission'").run(CONTINUITY_MARKER);
  const kind = ({ STARTED: 'workflow', DECIDED: 'decision', DECISION_PENDING: 'pending-decision',
    JOB_STARTED: 'execution-start', JOB_OUTCOME_READY: 'execution-outcome', JOB_FINISHED: 'execution-finish', JOB_ABANDONED: 'execution-abandoned',
    CANDIDATE: 'candidate', OBSERVATION: 'observation', MILESTONE: 'milestone', INTEGRATED: 'integration', LOCAL_SLICE_INTEGRATED: 'integration', LOCAL_SLICE_REFERENCE: 'integration' })[type] ?? 'workflow-event';
  historyRow(db, { id: hash, runId, kind, recordedAt, source: 'protocol', body: { type, ...payload } });
  if (type === 'STARTED') for (const [index, contextId] of (payload.implementers ?? []).entries()) {
    historyRow(db, { id: `${hash}:participant:${index}`, runId, kind: 'participant', recordedAt, source: 'protocol', body: { contextId, role: 'implementer' } });
  }
}
export async function inspectDatabase(directory) {
  if (!directory) return { path: null, exists: false, state: 'missing', recovery: 'Start or explicitly resume a fresh workflow; missing history grants no authority.' };
  const path = join(directory, DATABASE_NAME);
  try {
    const value = await database(directory, false, db => ({ reviewUpgradeRequired: !protectedStore(db), schemaVersion: db.prepare('PRAGMA user_version').get().user_version, contract: CONTRACT,
      integrity: db.prepare('PRAGMA quick_check').get().quick_check,
      active: JSON.parse(db.prepare("SELECT value FROM metadata WHERE key='active'").get()?.value ?? 'null'),
      events: db.prepare('SELECT COUNT(*) AS count FROM events').get().count,
      history: db.prepare('SELECT kind, COUNT(*) AS count FROM history GROUP BY kind ORDER BY kind').all().map(row=>({...row})),
      openJobs: openClaimCount(db, DATABASE_NAME) }));
    return value ? { path, exists: true, bytes: (await lstat(path)).size, ...value }
      : { path, exists: false, state: 'missing', recovery: 'Start or explicitly resume a fresh workflow; missing history grants no authority.' };
  } catch (error) { return { path, exists: true, state: 'unavailable', reason: error.message }; }
}

// The retained activation value of the newest earlier-contract database, if
// any. Opened read-only with the same file safety rules; no schema, contract or
// event is interpreted, so nothing from it becomes current authority.
export async function earlierActivation(directory) {
  if (!directory) return null;
  for (const name of EARLIER_DATABASE_NAMES) {
    const path = join(directory, name);
    let info;
    try { info = await lstat(path); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    requireThat(info.isFile() && !info.isSymbolicLink() && info.nlink === 1, 'Unsafe earlier workflow database file');
    for (const suffix of ['-wal', '-shm']) {
      try { const sidecar = await lstat(path + suffix); requireThat(sidecar.isFile() && !sidecar.isSymbolicLink() && sidecar.nlink === 1, 'Unsafe earlier workflow database sidecar'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const table = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='metadata'").get();
      const value = table ? db.prepare("SELECT value FROM metadata WHERE key='active'").get()?.value ?? null : null;
      if (value) return { bytes: Buffer.from(value), database: name };
    } finally { db.close(); }
  }
  return null;
}

