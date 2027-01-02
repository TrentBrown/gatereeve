import { constants } from 'node:fs';
import { lstat, open, mkdir, readdir, link, unlink, realpath } from 'node:fs/promises';
import { join, resolve, relative, sep, dirname, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { database, reviewUpgradeRequired, projectEvent, historyRow, inspectDatabase, earlierActivation } from './workflow-database.js';
import { CONTRACT, HASH, canonical, digest, identity, identifier, requireThat } from './contracts.js';

const MAX_BYTES = 64 * 1024 * 1024;
const AREA = '.gatereeve-current';

export function retainedJson(value) {
  const json = canonical(value);
  requireThat(Buffer.byteLength(json) <= MAX_BYTES, 'JSON metadata exceeds the 64 MiB retained-object size limit');
  return json;
}

export function localPath(path) {
  requireThat(typeof path === 'string' && path.length > 0 && !isAbsolute(path)
    && !path.includes('\\') && !path.includes('\0')
    && path.split('/').every(part => part && part !== '.' && part !== '..'), 'Unsafe local evidence path');
  return path;
}
async function components(root, path, create = false) {
  const parts = localPath(path).split('/');
  let current = root;
  for (const [i, part] of parts.entries()) {
    current = join(current, part);
    if (create && i < parts.length - 1) {
      await mkdir(current).catch(error => { if (error.code !== 'EEXIST') throw error; });
    }
    const info = await lstat(current);
    requireThat(!info.isSymbolicLink(), 'Symlink in canonical evidence path');
    requireThat(i === parts.length - 1 ? info.isFile() : info.isDirectory(), 'Evidence path has unsupported type');
  }
  const actual = await realpath(current);
  const inside = relative(root, actual);
  requireThat(inside && inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside), 'Evidence escaped canonical root');
  return current;
}
export async function readSafe(root, path) {
  const absolute = await components(root, path);
  const before = await lstat(absolute);
  const handle = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    requireThat(info.isFile() && info.size <= MAX_BYTES, 'Evidence file is unsupported or too large');
    requireThat(info.dev === before.dev && info.ino === before.ino, 'Evidence path changed during capture');
    const bytes = await handle.readFile();
    const after = await handle.stat();
    // Exclusive publication links an immutable object then removes its private
    // staging name. That removal changes ctime/nlink without changing bytes;
    // another parallel reviewer can already be reading the published object.
    // Accept only this narrow transition, and only for a hash-verified object.
    const objectHash = /^(?:\.gatereeve-current\/)?objects\/([a-f0-9]{64})$/u.exec(path)?.[1];
    const publicationUnlink = objectHash && info.nlink > after.nlink && after.nlink === 1
      && info.mode === after.mode && info.uid === after.uid && info.gid === after.gid
      && digest(bytes) === `sha256:${objectHash}`;
    requireThat(info.size === bytes.length && info.size === after.size && info.mtimeMs === after.mtimeMs
      && (info.ctimeMs === after.ctimeMs || publicationUnlink), 'Evidence changed during capture');
    const checked = await components(root, path);
    const current = await lstat(checked);
    requireThat(current.dev === info.dev && current.ino === info.ino, 'Evidence path replaced during capture');
    return bytes;
  } finally { await handle.close(); }
}
async function directories(root, path) {
  let current = root;
  for (const part of localPath(path).split('/')) {
    current = join(current, part);
    await mkdir(current).catch(error => { if (error.code !== 'EEXIST') throw error; });
    const info = await lstat(current);
    requireThat(info.isDirectory() && !info.isSymbolicLink(), 'Unsafe storage directory');
  }
}
async function syncDirectory(path) {
  const handle = await open(path, constants.O_RDONLY);
  try { await handle.sync(); } finally { await handle.close(); }
}

// Hard-link publication is exclusive, unlike rename over an existing target.
// The temporary file is never proof. A crash leaves it harmlessly unreferenced.
async function publish(root, path, bytes) {
  localPath(path);
  await directories(root, dirname(path));
  const parent = join(root, dirname(path));
  const temp = join(parent, `.pending-${randomUUID()}`);
  const handle = await open(temp, 'wx', 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally { await handle.close(); }
  try {
    await link(temp, join(root, path));
    await syncDirectory(parent);
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  } finally { await unlink(temp); }
}

// `home` is the feature home (documents; also today's identity in source
// retention, view ownership and metrics). `area` is the run store directory
// (issue #173): run-area paths spelled `.gatereeve-current/<rest>` resolve to
// `<area>/<rest>` wherever the store lives.
function guardReviewWrite(db, type, payload, spend, recovery) {
  if (type === 'JOB_ABANDONED' && payload.basis === 'local-verification-owner-gone')
    requireThat(!db.prepare('SELECT body FROM jobs WHERE id=?').get(payload.jobId)?.body,
      'Retained outcome arrived during verification reconciliation. Resume again.');
  if (spend || recovery || (type === 'DECIDED' && payload.pair)) {
    requireThat(!outstandingClaim(db),
      'One pair requires settlement of all outstanding job claims.');
  }
}

// Retain the claim as a permanent deduplication key. Only an abandonment
// matching a prior start in the same run can settle a result-free claim.
function outstandingClaim(db) {
  return db.prepare(`SELECT 1 FROM jobs j WHERE j.claimed=1 AND j.body IS NULL AND NOT EXISTS (
    SELECT 1 FROM events s JOIN events a ON a.run_id=s.run_id AND a.sequence>s.sequence
    WHERE json_extract(s.body,'$.type')='JOB_STARTED' AND json_extract(s.body,'$.payload.jobId')=j.id
      AND json_extract(a.body,'$.type')='JOB_ABANDONED' AND json_extract(a.body,'$.payload.jobId')=j.id
  ) LIMIT 1`).get();
}

export class CurrentStore {
  constructor(home, area = join(home, AREA), resolved = null) { this.home = home; this.area = area; this.resolved = resolved; }
  static async forContext(context, { mode = 'read', runtime = {} } = {}) {
    const { resolveRunStore } = await import('./run-store.js');
    const home = await CurrentStore.at(context.featureHome, context.workspaceRoot);
    const resolved = await resolveRunStore(context, { mode, runtime });
    return new CurrentStore(home.home, resolved.directory, resolved);
  }
  // [root, local path] for a logical path: run-area paths go to the store.
  locate(path) {
    localPath(path);
    if (path === AREA || path.startsWith(`${AREA}/`)) {
      requireThat(this.area, 'No run store exists for this feature; start a run first (run.start)');
      return [this.area, path.slice(AREA.length + 1)];
    }
    return [this.home, path];
  }
  static async at(home, workspaceRoot, area = undefined) {
    const absolute = resolve(home);
    if (workspaceRoot) {
      const root = resolve(workspaceRoot);
      const local = relative(root, absolute);
      requireThat(local && local !== '..' && !local.startsWith(`..${sep}`) && !isAbsolute(local), 'Feature home escaped workspace');
      let current = root;
      for (const part of local.split(sep)) {
        current = join(current, part);
        const info = await lstat(current);
        requireThat(info.isDirectory() && !info.isSymbolicLink(), 'Unsafe feature home ancestor');
      }
    }
    const info = await lstat(absolute);
    requireThat(info.isDirectory() && !info.isSymbolicLink(), 'Feature home must be a real directory');
    const real = await realpath(absolute);
    return new CurrentStore(real, area === undefined ? join(real, AREA) : area);
  }
  async saveView(id, value) {
    identifier(id, 'view');
    return database(this.area, true, db => {
      requireThat(!db.prepare('SELECT id FROM views WHERE id=?').get(id), 'Review session already exists');
      db.prepare('INSERT INTO views(id,body) VALUES (?,?)').run(id, canonical(value));
    });
  }
  async finishView(id) { identifier(id, 'view'); await database(this.area, true, db => db.prepare('UPDATE views SET closed=1 WHERE id=?').run(id)); }
  async openViews() {
    return await database(this.area, false, db => db.prepare('SELECT id,body FROM views WHERE closed=0').all().map(row => ({ id: row.id, ...JSON.parse(row.body) }))) ?? [];
  }
  async put(bytes) {
    const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    requireThat(data.length <= MAX_BYTES, 'Evidence exceeds the supported size limit');
    const hash = digest(data);
    const [root, path] = this.locate(`${AREA}/objects/${hash.slice(7)}`);
    const created = await publish(root, path, data);
    if (!created) requireThat(digest(await readSafe(root, path)) === hash, 'Existing retained evidence is corrupt');
    return { hash, bytes: data.length };
  }
  async get(ref) {
    requireThat(ref && HASH.test(ref.hash) && Number.isSafeInteger(ref.bytes) && ref.bytes >= 0, 'Invalid evidence reference');
    const bytes = await readSafe(...this.locate(`${AREA}/objects/${ref.hash.slice(7)}`));
    requireThat(bytes.length === ref.bytes && digest(bytes) === ref.hash, 'Retained evidence integrity failure');
    return bytes;
  }
  async putJson(value) {
    const json = retainedJson(value);
    return { ...await this.put(json), format: 'json' };
  }
  async closure(value, seen = new Set()) {
    if (!value || typeof value !== 'object') return;
    if (HASH.test(value.hash) && Number.isSafeInteger(value.bytes)) {
      // Only typed generated JSON is traversed. Source and command output stay data.
      const key = `${value.hash}:${value.bytes}:${value.format ?? 'bytes'}`;
      if (seen.has(key)) return;
      const bytes = await this.get(value);
      if (value.format === 'json') await this.closure(JSON.parse(bytes.toString('utf8')), seen);
      seen.add(key);
      return;
    }
    for (const child of Object.values(value)) await this.closure(child, seen);
  }
  async json(ref) { return JSON.parse((await this.get(ref)).toString('utf8')); }
  // The live bytes of a feature-home document, without retaining them.
  async localBytes(path) { return readSafe(...this.locate(localPath(path))); }
  async fingerprint(path) {
    const bytes = await readSafe(...this.locate(localPath(path)));
    return { path, hash: digest(bytes), bytes: bytes.length };
  }
  async publishReport(path, reference) {
    const bytes = await this.get(reference);
    const [root, local] = this.locate(path);
    const created = await publish(root, local, bytes);
    requireThat(created || digest(await readSafe(root, local)) === reference.hash, 'Existing handoff report is corrupt');
    return join(root, local);
  }
  async capture(path) { return { path: localPath(path), ...await this.put(await readSafe(...this.locate(path))) }; }
  async currentBytes(ref) {
    const bytes = await readSafe(...this.locate(ref.path));
    requireThat(digest(bytes) === ref.hash && bytes.length === ref.bytes, `Canonical input changed: ${ref.path}`);
    await this.get(ref);
    return bytes;
  }
  // Read old activation pointers only to preserve provenance on explicit resume.
  // No old events are interpreted, repaired or copied into new authority.
  async legacyActivation() {
    // The newest earlier contract's database supersedes older pointer chains:
    // a home upgraded current/5 -> current/6 keeps its contract-5 active.json.
    const earlier = await this.earlierDatabaseActivation();
    if (earlier) return earlier;
    if (!this.area) return null;
    const read = async path => { try { return await readSafe(...this.locate(path)); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
    let pair = [`${AREA}/active.json`, `${AREA}/active-witness.json`];
    const seen = new Set();
    let head = null;
    while (true) {
      const [a, b] = await Promise.all(pair.map(read));
      requireThat(!a || !b || a.equals(b), 'Conflicting retained journal copies; restore verified exact bytes');
      const bytes = a ?? b;
      if (!bytes) return head;
      const hash = digest(bytes);
      requireThat(!seen.has(hash), 'Cyclic active reference'); seen.add(hash);
      head = { bytes, hash };
      pair = [`${AREA}/activations/${hash.slice(7)}.json`, `${AREA}/activation-witnesses/${hash.slice(7)}.json`];
    }
  }
  async earlierDatabaseActivation() {
    const earlier = await earlierActivation(this.area);
    return earlier ? { bytes: earlier.bytes, hash: digest(earlier.bytes) } : null;
  }
  async activationHead() {
    const value = await database(this.area, false, db => db.prepare("SELECT value FROM metadata WHERE key='active'").get()?.value ?? null);
    return value ? { bytes: Buffer.from(value), hash: digest(Buffer.from(value)) } : this.legacyActivation();
  }
  async reviewUpgradeRequired() {
    return database(this.area, false, db => reviewUpgradeRequired(db));
  }
  async upgradeReviews(state, tip, authority) {
    requireThat(!Object.values(state.jobs).some(job => !job.finished && !job.abandoned),
      'Finish or abandon pending jobs with the original client before upgrading.');
    return database(this.area, true, () => undefined, db => {
      const active = JSON.parse(db.prepare("SELECT value FROM metadata WHERE key='active'").get()?.value ?? 'null');
      const last = db.prepare('SELECT body FROM events WHERE run_id=? ORDER BY sequence DESC LIMIT 1').get(state.runId);
      requireThat(active?.runId === state.runId && last && JSON.parse(last.body).hash === tip,
        'Workflow changed during upgrade. Inspect the current run and try again.');
      requireThat(!outstandingClaim(db), 'Settle outstanding job claims before upgrading.');
      db.prepare("INSERT INTO metadata VALUES ('review-upgrade',?)").run(canonical({ runId: state.runId, tip, authority }));
    });
  }
  async active() {
    const value = await database(this.area, false, db => db.prepare("SELECT value FROM metadata WHERE key='active'").get()?.value ?? null);
    if (!value) {
      requireThat(!await this.legacyActivation(), 'Unsupported current record; resume-current establishes a fresh run while preserving history');
      return null;
    }
    const active = JSON.parse(value);
    requireThat(active.contract === CONTRACT, 'Unsupported current record; explicit resumption required');
    identifier(active.runId, 'active run');
    return active;
  }
  async supersedeActive(runId, previous) {
    const head = await this.activationHead();
    requireThat(head?.hash === previous.hash || (await this.active())?.runId === runId, 'Concurrent activation selected another run');
    const retained = await this.put(previous.bytes);
    return this.activate(runId, retained, previous.hash);
  }
  async activate(runId, previous = null, expectedActive = null) {
    identifier(runId, 'run');
    return database(this.area, true, db => {
      const first = db.prepare('SELECT body FROM events WHERE run_id=? AND sequence=1').get(runId);
      requireThat(first && JSON.parse(first.body).type === 'STARTED', 'Cannot activate an incomplete run');
      const existing = db.prepare("SELECT value FROM metadata WHERE key='active'").get();
      requireThat(!existing || JSON.parse(existing.value).runId === runId || (expectedActive && digest(Buffer.from(existing.value)) === expectedActive), 'Another current run is already active');
      // A damaged activation may be replaced only if it cannot strand a
      // review budget. Check the independent history projection in the same
      // transaction as activation, including when active metadata was lost.
      if (!existing || JSON.parse(existing.value).runId !== runId) {
        const reviewed = db.prepare(`SELECT 1 FROM history WHERE run_id <> ? AND source = 'protocol'
          AND (json_extract(body, '$.type') IN ('ROUND_COUNTED','BOUNDARY_REVIEWED','PLANNING_REVIEWED','PLANNING_REVIEW_STARTED')
            OR (json_extract(body, '$.type') = 'WARREN_REVIEW_INTENT' AND json_extract(body, '$.kind') = 'planning-review')
            OR (kind = 'observation' AND json_extract(body, '$.outcome') = 'UNAVAILABLE' AND json_extract(body, '$.reason') LIKE 'Planning review %attempt (%) ended without a review record%')
            OR (kind = 'execution-start' AND EXISTS (SELECT 1 FROM json_each(history.body, '$.gates') WHERE value = 'review'))) LIMIT 1`).get(runId);
        requireThat(!reviewed, 'Cannot replace a retained review budget. Restore the feature journal and resume the current run.');
      }
      const value = { contract: CONTRACT, runId, ...(previous ? { previous } : {}) };
      db.prepare("INSERT INTO metadata(key,value) VALUES ('active',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(canonical(value));
      return value;
    });
  }
  async claimJob(jobId) {
    identifier(jobId, 'job');
    return database(this.area, true, db => db.prepare('INSERT OR IGNORE INTO jobs(id,claimed) VALUES (?,1)').run(jobId).changes === 1);
  }
  async saveJob(jobId, value) {
    identifier(jobId, 'job');
    // Read retained artifacts before beginning the transaction.
    const results = await Promise.all((value.results ?? []).map(async ref => ({ ref, result: await this.json(ref) })));
    return database(this.area, true, db => {
      const old = db.prepare('SELECT body FROM jobs WHERE id=?').get(jobId)?.body;
      requireThat(!old || old === canonical(value), 'Conflicting retained job result');
      if (old) return;
      db.prepare('INSERT INTO jobs(id,claimed,body) VALUES (?,1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body').run(jobId, canonical(value));
      const recordedAt = new Date().toISOString();
      for (const { ref, result } of results) {
        historyRow(db, { id: `${jobId}:${ref.hash}`, runId: value.runId, kind: 'assessment', recordedAt, source: 'execution', body: { reference: ref, ...result } });
        for (const [index, finding] of (result.findings ?? []).entries()) historyRow(db, { id: `${jobId}:${ref.hash}:finding:${index}`, runId: value.runId, kind: 'finding', recordedAt, source: 'reviewer', body: { ...finding, assessment: ref } });
        for (const [index, disposition] of (result.dispositions ?? []).entries()) historyRow(db, { id: `${jobId}:${ref.hash}:disposition:${index}`, runId: value.runId, kind: 'disposition', recordedAt, source: 'reviewer', body: { ...disposition, assessment: ref } });
      }
    });
  }
  async job(jobId) {
    identifier(jobId, 'job');
    return database(this.area, false, db => JSON.parse(db.prepare('SELECT body FROM jobs WHERE id=?').get(jobId)?.body ?? 'null'));
  }
  async handoff(key) {
    identifier(key, 'handoff');
    const current = await database(this.area, false, db =>
      JSON.parse(db.prepare('SELECT value FROM metadata WHERE key=?').get(key)?.value ?? 'null'));
    return current ?? this.job(key);
  }
  async saveHandoff(key, value) {
    identifier(key, 'handoff');
    await this.get(value.handoff);
    return database(this.area, true, db => {
      db.prepare('INSERT INTO metadata(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
        .run(key, canonical(value));
    });
  }
  async events(runId) {
    identifier(runId, 'run');
    return await database(this.area, false, db => {
      let previous = null;
      return db.prepare('SELECT body FROM events WHERE run_id=? ORDER BY sequence').all(runId).map((row, index) => {
        const event = JSON.parse(row.body), { hash, ...body } = event;
        requireThat(event.contract === CONTRACT && event.runId === runId && event.sequence === index + 1
          && event.previous === previous && identity(body) === hash, 'Workflow event integrity failure');
        previous = hash; return event;
      });
    }) ?? [];
  }
  async append(runId, expected, type, payload, operation) {
    identifier(runId, 'run'); identifier(operation.id, 'operation');
    requireThat(HASH.test(operation.hash), 'Operation must bind its request');
    return database(this.area, true, db => {
      const found = db.prepare('SELECT body FROM events WHERE run_id=? AND operation_id=?').get(runId, operation.id);
      // Two identical callers may both have seen an unused grant. Only
      // the actual writer may dispatch. Later reconnection reads results.
      const spend = type === 'REVIEW_ROUND_STARTED' && payload.pairGrant;
      const recovery = type === 'JOB_STARTED' && payload.recovery;
      requireThat(!recovery || !found, 'Recovery attempt already reserved.');
      requireThat(!spend || !found, 'One pair already spent. Reconnect the original review operation.');
      if (found) { const event = JSON.parse(found.body); requireThat(event.operation.hash === operation.hash, 'Operation identity reused for different input'); return event; }
      const previous = db.prepare('SELECT sequence,body FROM events WHERE run_id=? ORDER BY sequence DESC LIMIT 1').get(runId);
      requireThat((previous?.sequence ?? 0) === expected, 'Concurrent update; inspect current state and retry the same operation');
      guardReviewWrite(db, type, payload, spend, recovery);
      // Publish the owner and the local verification claim atomically.
      // A losing caller (including an older client) cannot take its slot.
      if (type === 'JOB_STARTED' && payload.owner?.verificationClaim)
        requireThat(db.prepare('INSERT OR IGNORE INTO jobs(id,claimed) VALUES (?,1)').run(payload.jobId).changes === 1,
          'Verification is already claimed. Reconcile the retained job.');
      const event = { contract: CONTRACT, runId, sequence: expected + 1, previous: previous ? JSON.parse(previous.body).hash : null,
        type, payload, operation, recordedAt: new Date().toISOString() };
      const record = { ...event, hash: identity(event) };
      db.prepare('INSERT INTO events VALUES (?,?,?,?)').run(runId, record.sequence, operation.id, canonical(record));
      projectEvent(db, record);
      return record;
    });
  }
  async history({ runId, kind, limit = 100, offset = 0 } = {}) {
    requireThat(Number.isInteger(limit) && limit >= 0 && limit <= 1000 && Number.isInteger(offset) && offset >= 0, 'Invalid history bounds');
    return await database(this.area, false, db => db.prepare('SELECT * FROM history WHERE (? IS NULL OR run_id=?) AND (? IS NULL OR kind=?) ORDER BY recorded_at,id LIMIT ? OFFSET ?')
      .all(runId ?? null, runId ?? null, kind ?? null, kind ?? null, limit, offset).map(row => ({ ...row, body: JSON.parse(row.body) }))) ?? [];
  }
  async inspect() { return inspectDatabase(this.area); }
}
