#!/usr/bin/env node
// Classify a failed Release Conductor trust phase (#265).
//
//   classify-trust-failure.js classify --phase prepare|recover --attempt N
//     --jobs <attempt jobs JSON> --artifacts <artifact names, one per line>
//   classify-trust-failure.js restart --chain <discovered state chain JSON>
//     --later-runs [<run id>.json: every-attempt jobs of each conductor run
//     for the tag from the failure's run on ...]
//
// `classify` prints `code=` and `retryable=` lines for GITHUB_OUTPUT. A
// failure is TRUST_PRESUBMISSION_FAILED only on positive evidence from
// GitHub's own step record that notarization never started in this first
// run attempt; anything unexpected keeps today's TRUST_PHASE_FAILED rule
// (fail-closed). `restart` prints `trust_restart=true` only when the latest
// state is that pre-submission failure, the chain never recorded
// TRUST_PHASE_FAILED, and no conductor run for the tag since then started
// notarization, so a restart never follows possible Apple evidence.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const PRESUBMISSION = 'TRUST_PRESUBMISSION_FAILED';
export const PHASE_FAILED = 'TRUST_PHASE_FAILED';
export const TRUST_JOB = 'prepare-trust / desktop-trust';
// Must equal the step name in coordinated-release-prepare.yml (a contract
// test pins it): only this step runs `notarytool submit`.
export const NOTARIZE_STEP = 'Notarize, staple, and assess the exact DMG';

// Today's rule: retained trust evidence (and, for preparation, the Plugin
// candidate) makes a phase failure recoverable from Apple history.
export function retainedEvidenceRetryable(phase, artifacts) {
  const names = new Set(artifacts);
  if (!names.has('coordinated-desktop-trusted')) return false;
  return phase !== 'prepare' || names.has('coordinated-plugin-candidate');
}

const CONCLUSIONS = new Set(['success', 'failure', 'cancelled', 'skipped']);
const isStep = (step) => typeof step?.name === 'string' && CONCLUSIONS.has(step.conclusion);
const isJob = (job) => typeof job?.name === 'string' && typeof job.status === 'string'
  && (job.status !== 'completed' || (CONCLUSIONS.has(job.conclusion) && Array.isArray(job.steps) && job.steps.every(isStep)));

// A completed trust job proves notarization never started only when it ran
// no step (skipped, a rejected deployment, cancelled before starting), or it
// failed or was cancelled with its one notarize step skipped. Anything else,
// including an unknown conclusion anywhere, proves nothing.
function trustJobNeverNotarized(job) {
  if (!isJob(job) || job.status !== 'completed') return false;
  if (job.steps.length === 0) return ['skipped', 'failure', 'cancelled'].includes(job.conclusion);
  if (!['failure', 'cancelled'].includes(job.conclusion)) return false;
  const notarize = job.steps.filter((step) => step.name === NOTARIZE_STEP);
  return notarize.length === 1 && notarize[0].conclusion === 'skipped';
}

// A listing counts only when every entry in it is a well-formed job.
const isListing = (jobs) => Array.isArray(jobs) && jobs.every(isJob);

function notarizationNeverStarted(jobs) {
  if (!isListing(jobs)) return false;
  const trust = jobs.filter((job) => job.name === TRUST_JOB);
  return trust.length === 1 && trustJobNeverNotarized(trust[0]);
}

// `runs` maps each conductor run id for the tag, from the failure's run
// (`since`) on, to its every-attempt job listing (null when unreadable). The
// failure's own run must be present and hold its trust job, which shows the
// newest-first run listing reached it; every trust job in every run must show
// no notarization (a cancelled run records no state).
export function laterRunsNeverNotarized(runs, since) {
  if (runs === null || typeof runs !== 'object' || !isListing(runs[since])) return false;
  if (!runs[since].some((job) => job.name === TRUST_JOB)) return false;
  return Object.values(runs).every((jobs) => isListing(jobs)
    && jobs.every((job) => job.name !== TRUST_JOB || trustJobNeverNotarized(job)));
}

export function classifyTrustFailure({ phase, attempt, jobs, artifacts }) {
  if (phase !== 'prepare' && phase !== 'recover') throw new Error(`Unknown trust phase: ${phase}`);
  if (phase === 'prepare' && attempt === 1 && notarizationNeverStarted(jobs)) {
    return { code: PRESUBMISSION, retryable: true };
  }
  return { code: PHASE_FAILED, retryable: retainedEvidenceRetryable(phase, artifacts) };
}

export function trustRestartAllowed(chain, laterRuns) {
  if (!Array.isArray(chain) || chain.length === 0) return false;
  const latest = chain.at(-1);
  return latest?.stage === 'TRUST_PENDING'
    && latest.condition === 'failed'
    && latest.failure?.code === PRESUBMISSION
    && !chain.some((state) => state?.failure?.code === PHASE_FAILED)
    && laterRunsNeverNotarized(laterRuns, String(latest.run?.id));
}

// Reads `gh api --paginate --slurp` output (an array of pages, each with a
// `jobs` array). An unreadable or malformed listing is never evidence of
// pre-submission.
export function readJobs(path) {
  let pages;
  try {
    pages = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
  if (!Array.isArray(pages) || pages.length === 0 || !pages.every((page) => Array.isArray(page?.jobs))) return null;
  const jobs = pages.flatMap((page) => page.jobs);
  // A listing shorter than GitHub's own total is incomplete.
  return jobs.length === pages[0].total_count ? jobs : null;
}

function option(argv, name) {
  const index = argv.indexOf(name);
  if (index === -1 || argv[index + 1] === undefined) throw new Error(`${name} is required`);
  return argv[index + 1];
}

export function main(argv, write = (text) => process.stdout.write(text)) {
  const [command, ...rest] = argv;
  if (command === 'classify') {
    const attempt = Number(option(rest, '--attempt'));
    const artifacts = readFileSync(option(rest, '--artifacts'), 'utf8').split('\n').filter(Boolean);
    const result = classifyTrustFailure({
      phase: option(rest, '--phase'),
      attempt,
      jobs: readJobs(option(rest, '--jobs')),
      artifacts,
    });
    write(`code=${result.code}\nretryable=${result.retryable}\n`);
  } else if (command === 'restart') {
    const chain = JSON.parse(readFileSync(option(rest, '--chain'), 'utf8'));
    // Each --later-runs file is named <run id>.json; any other name
    // (such as an unreadable-listing marker) refuses the restart.
    const index = rest.indexOf('--later-runs');
    const laterRuns = index === -1 ? null : Object.fromEntries(rest.slice(index + 1).map((path) => {
      const id = /(?:^|\/)(\d+)\.json$/u.exec(path)?.[1] ?? `invalid:${path}`;
      return [id, id.startsWith('invalid:') ? null : readJobs(path)];
    }));
    write(`trust_restart=${trustRestartAllowed(chain, laterRuns)}\n`);
  } else {
    throw new Error('Usage: classify-trust-failure.js classify|restart ...');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
