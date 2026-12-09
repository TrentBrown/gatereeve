// GitHub job-record evidence for the Release Conductor trust phase (#265).
// Every predicate fails closed: malformed, incomplete or unknown-valued
// evidence never proves that notarization did not start.
import { readFileSync } from 'node:fs';

export const TRUST_JOB = 'prepare-trust / desktop-trust';
// Must equal the step name in coordinated-release-prepare.yml (a contract
// test pins it): the only preparation step that can run `notarytool submit`.
export const NOTARIZE_STEP = 'Notarize, staple, and assess the exact DMG';
// Trust recovery (coordinated-release-trust-recover.yml, called by the
// conductor's `recover-trust` job) can also submit, from retained bytes.
export const RECOVERY_JOB = 'recover-trust';

const STATUSES = new Set(['completed', 'in_progress', 'queued', 'waiting', 'pending', 'requested']);
const CONCLUSIONS = new Set(['success', 'failure', 'cancelled', 'skipped', 'timed_out']);
const named = (value) => typeof value?.name === 'string' && value.name.trim() !== '';
const settled = (value) => STATUSES.has(value.status)
  && (value.status === 'completed' ? CONCLUSIONS.has(value.conclusion) : value.conclusion === null);

const identified = (value) => Number.isSafeInteger(value?.id) && value.id > 0;
const unique = (entries) => new Set(entries.map((entry) => entry.id)).size === entries.length;

const isStep = (step) => named(step) && settled(step);
// A completed job's steps are all completed too.
const isJob = (job) => identified(job) && named(job) && settled(job) && Array.isArray(job.steps)
  && job.steps.every(isStep) && (job.status !== 'completed' || job.steps.every((step) => step.status === 'completed'));

// A listing counts only when every entry in it is a well-formed job with its
// own id.
export const isListing = (jobs) => Array.isArray(jobs) && jobs.every(isJob) && unique(jobs);

// No job, whatever its name, has a notarize step that started.
function noNotarizeStepStarted(jobs) {
  return jobs.every((job) => job.steps.every((step) => (
    step.name !== NOTARIZE_STEP || (step.status === 'completed' && step.conclusion === 'skipped'))));
}

// A completed trust job proves notarization never started only when it ran
// no step (skipped, a rejected deployment, cancelled before starting), or it
// failed, was cancelled or timed out with its one notarize step skipped.
function trustJobNeverNotarized(job) {
  if (job.status !== 'completed') return false;
  if (job.steps.length === 0) return ['skipped', 'failure', 'cancelled'].includes(job.conclusion);
  if (!['failure', 'cancelled', 'timed_out'].includes(job.conclusion)) return false;
  const notarize = job.steps.filter((step) => step.name === NOTARIZE_STEP);
  return notarize.length === 1 && notarize[0].conclusion === 'skipped';
}

// One failed attempt: exactly one trust job, and it never notarized.
export function notarizationNeverStarted(jobs) {
  if (!isListing(jobs) || !noNotarizeStepStarted(jobs)) return false;
  const trust = jobs.filter((job) => job.name === TRUST_JOB);
  return trust.length === 1 && trustJobNeverNotarized(trust[0]);
}

// A recovery job proves nothing reached Apple only when it was skipped
// without running a step.
const recoverySkipped = (job) => job.status === 'completed' && job.conclusion === 'skipped' && job.steps.length === 0;
const isRecovery = (job) => job.name === RECOVERY_JOB || job.name.startsWith(`${RECOVERY_JOB} /`);

// Any number of attempts of one run: every trust job never notarized and no
// recovery job ran.
export function runNeverNotarized(jobs) {
  return isListing(jobs) && noNotarizeStepStarted(jobs)
    && jobs.every((job) => job.name !== TRUST_JOB || trustJobNeverNotarized(job))
    && jobs.every((job) => !isRecovery(job) || recoverySkipped(job));
}

// Reads `gh api --paginate --slurp` output: a nonempty array of pages, each
// holding `key` and the same `total_count`, whose entries add up to exactly
// that total. Anything else is unreadable (null).
export function readPages(path, key) {
  let pages;
  try {
    pages = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
  if (!Array.isArray(pages) || pages.length === 0) return null;
  const total = pages[0]?.total_count;
  if (!Number.isSafeInteger(total) || !pages.every((page) => Array.isArray(page?.[key]) && page.total_count === total)) return null;
  const entries = pages.flatMap((page) => page[key]);
  return entries.length === total ? entries : null;
}

export const readJobs = (path) => readPages(path, 'jobs');

// Every conductor run's title is rendered from the run-name template
// `Release Conductor <operation> <tag>` (release-conductor.yml), so a title
// that doesn't match it can't be attributed to a tag and refuses the listing.
export const RUN_TITLE = /^Release Conductor (?:start|resume) \S+$/u;

// Workflow runs, each with its own positive id, a template title and a
// positive attempt number, or null.
export function readRuns(path) {
  const runs = readPages(path, 'workflow_runs');
  const valid = runs?.every((run) => identified(run) && typeof run.display_title === 'string'
    && RUN_TITLE.test(run.display_title) && Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0);
  return valid && unique(runs) ? runs : null;
}
