// Workload-side reconnection across a coordinator handoff (#247). While no
// coordinator serves the leases (between a handoff or crash and the sweep's
// restart of a successor), a workload call waits for a bounded window and
// re-reads the lease file before each retry. It retries only a request that
// cannot have reached a host: a missing lease file, a refused connection, or
// a 401 answered under a token the lease file has since replaced.
import { setTimeout as delay } from 'node:timers/promises';
import { identity, requireThat } from './contracts.js';

export const RECONNECT_WINDOW_SECONDS = 900;
const PAUSE_MS = 2000;
const refused = error => [error?.code, error?.cause?.code].includes('ECONNREFUSED');
const missing = error => error?.code === 'ENOENT';

// Bounded retry options: `windowSeconds` (default 900) and a `wait` seam.
function window({ windowSeconds = RECONNECT_WINDOW_SECONDS, wait = delay } = {}) {
  requireThat(Number.isSafeInteger(windowSeconds) && windowSeconds >= 0 && windowSeconds <= 3600, 'Reconnect window must be bounded');
  const deadline = Date.now() + windowSeconds * 1000;
  return { open: () => Date.now() < deadline, pause: () => wait(Math.max(0, Math.min(PAUSE_MS, deadline - Date.now()))) };
}

async function readWithin(read, bound) {
  for (;;) {
    try { return await read(); } catch (error) { if (!missing(error) || !bound.open()) throw error; }
    await bound.pause();
  }
}
// Read a lease file, waiting while it is missing within the window.
export const readLeaseWithin = (read, options) => readWithin(read, window(options));

// Perform `attempt(lease)` (one HTTP request returning a Response), retrying
// an undelivered request with the reloaded lease of the same workload.
// Without `reload` it is exactly one attempt.
export async function leaseRequest({ lease, reload = null, ...options }, attempt) {
  if (!reload) return attempt(lease);
  const bound = window(options);
  const next = async current => {
    const value = await readWithin(reload, bound);
    requireThat(value?.workflowId === current.workflowId && identity(value.writer) === identity(current.writer),
      'Reconnected lease names a different workload');
    return value;
  };
  let current = lease;
  for (;;) {
    let response;
    try { response = await attempt(current); } catch (error) {
      if (!refused(error) || !bound.open()) throw error;
      await bound.pause(); current = await next(current); continue;
    }
    if (response.status !== 401 || !bound.open()) return response;
    const replaced = await next(current).catch(() => null);
    if (!replaced || replaced.token === current.token) return response;
    await response.body?.cancel(); current = replaced;
  }
}
