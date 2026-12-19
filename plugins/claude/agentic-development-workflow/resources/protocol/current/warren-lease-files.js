// Host-side lease files in the dedicated private lease mount (#247). The
// leases belong to the live workload the ledger records as active, not to
// the coordinator process that serves them: a coordinator never removes an
// active writer's lease, a successor adopts it by atomic replacement, and
// only a writer the ledger no longer records as active has its lease removed.
import { lstat, realpath, readFile, readdir, open, rename, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { identity, requireThat } from './contracts.js';

export const LEASE_NAMES = Object.freeze(['checkpoint.json', 'review.json']);
// A temporary file an interrupted atomic replacement left behind.
const TEMPORARY = /^\.(?:checkpoint|review)\.json\.[0-9a-f]{16}\.tmp$/u;
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === [...keys].sort().join(',');
const sameWriter = (a, b) => identity(a) === identity(b);

// The scoped lease inside one lease file, validated without trusting it.
export async function readHostLease(path, name) {
  const info = await lstat(path);
  requireThat(info.isFile() && !info.isSymbolicLink() && info.nlink === 1 && (info.mode & 0o077) === 0
    && await realpath(path) === path && info.size < 1024 * 1024, 'Lease must be a private regular file');
  const value = JSON.parse(await readFile(path, 'utf8')), lease = name === 'checkpoint.json' ? value?.lease : value;
  requireThat(lease?.schemaVersion === 1 && /^wf-[0-9a-f]{32}$/u.test(lease.workflowId) && exact(lease.writer, ['runId', 'requestId'])
    && typeof lease.token === 'string' && /^[a-f0-9]{64}$/u.test(lease.token)
    && typeof lease.endpoint === 'string' && /^http:\/\/127\.0\.0\.1:\d+\//u.test(lease.endpoint),
  'Stale lease belongs to a different or unverified writer');
  return lease;
}

// Classify every lease-mount entry before a controller serves `writer`:
// keep the active writer's leases for adoption, remove leases of a writer
// that has ended, remove interrupted temporary files, and fail closed on
// anything else (a foreign entry, an unreadable lease, a live or unknown
// writer of another workflow). Returns the adopted file names.
export async function settleLeaseDirectory({ leaseDirectory, ledger, workflowId, writer = null }) {
  const adopted = [];
  for (const name of await readdir(leaseDirectory)) {
    const path = join(leaseDirectory, name);
    if (TEMPORARY.test(name)) { await unlink(path); continue; }
    requireThat(LEASE_NAMES.includes(name), 'Foreign scoped lease entry; recovery refused');
    const lease = await readHostLease(path, name);
    if (writer && lease.workflowId === workflowId && sameWriter(lease.writer, writer)) { adopted.push(name); continue; }
    const { lifecycle } = ledger.status(lease.workflowId);
    const recorded = lifecycle.workloads.some(work => work.runId === lease.writer.runId && work.requestId === lease.writer.requestId);
    const live = lifecycle.active === lease.writer.runId && lifecycle.workloads.at(-1)?.requestId === lease.writer.requestId;
    requireThat(recorded && !live, 'Lease belongs to a live or unrecorded writer; recovery refused');
    await unlink(path);
  }
  return adopted;
}

// Replace one lease file atomically: the workload never sees it missing.
export async function writeLeaseFile(leaseDirectory, name, value) {
  requireThat(LEASE_NAMES.includes(name), 'Unknown lease file');
  const temporary = join(leaseDirectory, `.${name}.${randomBytes(8).toString('hex')}.tmp`);
  const file = await open(temporary, 'wx', 0o600);
  try {
    try { await file.writeFile(JSON.stringify(value) + '\n'); await file.sync(); } finally { await file.close(); }
    await rename(temporary, join(leaseDirectory, name));
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

// Remove the lease files once their writer is no longer active.
export async function removeLeaseFiles(leaseDirectory) {
  for (const name of LEASE_NAMES) {
    try { await unlink(join(leaseDirectory, name)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
