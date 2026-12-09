// GitHub job-record evidence for the Release Conductor trust phase (#265).
// Every predicate fails closed: malformed, incomplete or unknown-valued
// evidence never proves that notarization did not start.
import { readFileSync } from 'node:fs';

export const TRUST_JOB = 'prepare-trust / desktop-trust';
// Must equal the step name in coordinated-release-prepare.yml (a contract
// test pins it): only this step runs `notarytool submit`.
export const NOTARIZE_STEP = 'Notarize, staple, and assess the exact DMG';

const STATUSES = new Set(['completed', 'in_progress', 'queued', 'waiting', 'pending', 'requested']);
const CONCLUSIONS = new Set(['success', 'failure', 'cancelled', 'skipped', 'timed_out']);
const named = (value) => typeof value?.name === 'string' && value.name.trim() !== '';
const settled = (value) => STATUSES.has(value.status)
  && (value.status === 'completed' ? CONCLUSIONS.has(value.conclusion) : value.conclusion === null);

const isStep = (step) => named(step) && settled(step);
const isJob = (job) => named(job) && settled(job) && Array.isArray(job.steps) && job.steps.every(isStep);

// A listing counts only when every entry in it is a well-formed job.
export const isListing = (jobs) => Array.isArray(jobs) && jobs.every(isJob);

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

// Any number of attempts of one run: every trust job never notarized.
export function runNeverNotarized(jobs) {
  return isListing(jobs) && noNotarizeStepStarted(jobs)
    && jobs.every((job) => job.name !== TRUST_JOB || trustJobNeverNotarized(job));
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

// Workflow runs with a numeric id and a string title, or null.
export function readRuns(path) {
  const runs = readPages(path, 'workflow_runs');
  return runs?.every((run) => Number.isSafeInteger(run?.id) && typeof run.display_title === 'string') ? runs : null;
}
