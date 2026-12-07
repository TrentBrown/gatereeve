// Read-only GitHub observations through `gh` (GET only). A transient failure
// (HTTP 5xx, a network failure, a `gh` timeout, an empty or truncated JSON
// body) is marked `transient: true`. Inside a coordinator retry window the
// failed read itself, and only the read, is reissued in place with bounded
// backoff before the window's deadline (#255). Every HTTP 4xx and every
// unrecognized failure stays unmarked, and callers fail closed on it.
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const READ = { timeout: 30000, maxBuffer: 4 * 1024 * 1024 };
const CLIENT_ERROR = /\bHTTP 4\d\d\b/u;
const SERVER_ERROR = /\bHTTP 5\d\d\b/u;
const NETWORK = /\b(?:ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EPIPE)\b|i\/o timeout|connection reset|connection refused|no such host|TLS handshake timeout|unexpected EOF|error connecting to|timeout awaiting response headers/iu;
const TRUNCATED = /unexpected end of JSON input/iu;
const windows = new AsyncLocalStorage();

export class TransientGitHubReadError extends Error {
  constructor(error) {
    super(String(error?.message ?? error), { cause: error });
    this.name = 'TransientGitHubReadError';
    this.transient = true;
  }
}

// Pure classification of one failed `gh` read (an execFile rejection).
export function transientGitHubFailure(error) {
  if (!error || error.code === 'ENOENT') return false;
  const text = [error.message, error.stderr].filter(value => typeof value === 'string').join('\n');
  if (CLIENT_ERROR.test(text)) return false;
  return error.killed === true || SERVER_ERROR.test(text) || NETWORK.test(text) || TRUNCATED.test(text);
}

export const markTransient = error => transientGitHubFailure(error) ? new TransientGitHubReadError(error) : error;

// A successful `gh` exit whose body does not parse is an empty or truncated
// response: GitHub never answers a GET with a malformed complete body.
function parsed(text) {
  try { return JSON.parse(text); } catch (error) { throw new TransientGitHubReadError(error); }
}

// Run `work` with a retry window. `window.deadline` may move later while the
// window is open (the coordinator extends it after a served workload).
export function withTransientReadRetry(window, work) {
  return windows.run(window, work);
}

function persisted(error, retries) {
  if (!retries) return error;
  const result = new Error('After ' + retries + ' transient retries: ' + String(error.message), { cause: error });
  result.transientRetries = retries;
  return result;
}

// A reissued read may not outlive the window's deadline.
function bounded(promise, deadline) {
  let timer;
  promise.catch(() => {});
  const expiry = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error('Retried GitHub read did not finish before the coordinator deadline')), Math.max(0, deadline - Date.now()));
    timer.unref?.();
  });
  return Promise.race([promise, expiry]).finally(() => clearTimeout(timer));
}

// Issue one read; inside a window, reissue it after a marked failure while
// retries remain and the pause plus the read's own timeout ends before the
// deadline. Each reissue emits one `transient-retry` event.
export async function retriedRead(read, label, { limit = 5, firstDelayMs = 5000, maxDelayMs = 60000, timeoutMs = READ.timeout } = {}) {
  const window = windows.getStore();
  for (let retries = 0; ; retries++) {
    try {
      return await (retries ? bounded(read(), window.deadline) : read());
    } catch (error) {
      if (!window || error?.transient !== true) throw persisted(error, retries);
      const delayMs = Math.min(maxDelayMs, firstDelayMs * 2 ** retries);
      if (retries >= limit || Date.now() + delayMs + timeoutMs >= window.deadline) throw persisted(error, retries);
      window.onObserved({ phase: 'transient-retry', read: label, attempt: retries + 1, limit, delayMs, error: String(error.message).slice(0, 300) });
      await window.wait(delayMs);
    }
  }
}

// The API path names the read in events (else `gh <command> <subcommand>`);
// the query and any body never do.
export const readLabel = args => String(args.find(arg => /^repos\//u.test(arg)) ?? 'gh ' + args.slice(0, 2).join(' ')).split('?')[0];

async function execute(exec, args, options) {
  try { return (await exec('gh', args, options)).stdout; } catch (error) { throw markTransient(error); }
}

export function readGitHubJson(args, { exec = run, options = READ } = {}) {
  return retriedRead(async () => parsed(await execute(exec, args, options)), readLabel(args), { timeoutMs: options.timeout });
}

// `--paginate --jq` prints one JSON value per line.
export function readGitHubLines(args, { exec = run, options = READ } = {}) {
  return retriedRead(async () => String(await execute(exec, args, options)).split('\n').filter(line => line.trim()).map(parsed),
    readLabel(args), { timeoutMs: options.timeout });
}
