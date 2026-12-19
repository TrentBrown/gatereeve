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
// Every read this module issues is killed by `gh`'s process timeout, so a
// reissued read cannot outlive the deadline it was admitted against.
const RUNNER_READ = { encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 };
const CLIENT_ERROR = /\bHTTP 4\d\d\b/u;
const SERVER_ERROR = /\bHTTP 5\d\d\b/u;
const NETWORK = new RegExp([
  '\\b(?:ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EPIPE)\\b',
  'i/o timeout', 'connection (?:reset|refused|timed out|aborted|closed)', 'no such host', 'network is unreachable', 'broken pipe',
  'TLS handshake timeout', 'unexpected EOF', 'error connecting to', 'timeout awaiting response headers',
  'Client\\.Timeout exceeded', 'context deadline exceeded', 'server closed (?:idle )?connection'].join('|'), 'iu');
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
// window is open (the coordinator extends it after a served workload);
// `window.closed` set when the window's owner returns stops further reissues.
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

// Whether a read that takes up to `timeoutMs`, started after `pauseMs`, can
// still finish before the open window's deadline.
const fits = (window, pauseMs, timeoutMs) => !window.closed && Date.now() + pauseMs + timeoutMs < window.deadline;
const reissuable = (window, error) => Boolean(window) && !window.closed && error?.transient === true;

// Issue one read; inside a window, reissue it after a marked failure while
// retries remain and the pause plus the read's own timeout ends before the
// deadline. Each reissue made emits one `transient-retry` event.
export async function retriedRead(read, label, { limit = 5, firstDelayMs = 5000, maxDelayMs = 60000, timeoutMs = READ.timeout } = {}) {
  const window = windows.getStore();
  for (let retries = 0; ; retries++) {
    try {
      return await (retries ? bounded(read(), window.deadline) : read());
    } catch (error) {
      const delayMs = Math.min(maxDelayMs, firstDelayMs * 2 ** retries);
      if (!reissuable(window, error) || retries >= limit || !fits(window, delayMs, timeoutMs)) throw persisted(error, retries);
      await window.wait(delayMs);
      // Re-admit on the clock after the pause: the read must still fit.
      if (!fits(window, 0, timeoutMs)) throw persisted(error, retries);
      // One event per reissue actually made, emitted as it is made.
      window.onObserved({ phase: 'transient-retry', read: label, attempt: retries + 1, limit, delayMs, error: String(error.message).slice(0, 300) });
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

// Every `key` item across all pages of a list endpoint. `--paginate --jq`
// prints one `{total_count, items}` object per page (older gh lacks
// `--slurp`). No page, a page without its list, or a total that the pages do
// not add up to is an empty, truncated or shifting response: marked.
export function readGitHubPages(path, key, { exec = run, options = READ } = {}) {
  const args = ['api', path, '--paginate', '--jq', `{total_count: .total_count, items: .${key}}`];
  return retriedRead(async () => {
    const pages = String(await execute(exec, args, options)).split('\n').filter(line => line.trim()).map(parsed);
    const items = pages.flatMap(page => Array.isArray(page?.items) ? page.items : [null]);
    if (!pages.length || items.includes(null) || !Number.isSafeInteger(pages[0].total_count) || items.length !== pages[0].total_count)
      throw new TransientGitHubReadError(new Error('Incomplete paginated ' + key + ' inventory: ' + items.length + ' of ' + (pages[0]?.total_count ?? 'unknown')));
    return items;
  }, readLabel(args), { timeoutMs: options.timeout });
}

// A read issued through a `(root, args) => stdout` runner (the finalization
// and blocked-draft adapters). Output requested as JSON must parse.
export function retriedRunnerRead(runner, root, args) {
  const json = !args.some(arg => ['--jq', '-q', '--template', '-t'].includes(arg));
  return retriedRead(async () => {
    let stdout;
    try { stdout = await runner(root, args); } catch (error) { throw markTransient(error); }
    if (json) parsed(stdout);
    return stdout;
  }, readLabel(args));
}

// The default runner for those adapters' reads, with the process timeout.
export const boundedGh = async (root, args) => (await run('gh', args, { cwd: root, ...RUNNER_READ })).stdout;
