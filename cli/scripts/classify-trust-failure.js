#!/usr/bin/env node
// Classify a failed Release Conductor trust phase (#265).
//
//   classify-trust-failure.js classify --phase prepare|recover --attempt N
//     --jobs <attempt jobs JSON> --artifacts <artifact names, one per line>
//   classify-trust-failure.js restart --chain <discovered state chain JSON>
//
// `classify` prints `code=` and `retryable=` lines for GITHUB_OUTPUT. A
// failure is TRUST_PRESUBMISSION_FAILED only on positive evidence from
// GitHub's own step record that notarization never started in this first
// run attempt; anything unexpected keeps today's TRUST_PHASE_FAILED rule
// (fail-closed). `restart` prints `trust_restart=true` only when the latest
// state is that pre-submission failure and the chain never recorded
// TRUST_PHASE_FAILED, so a restart never follows possible Apple evidence.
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

function notarizationNeverStarted(jobs) {
  if (!Array.isArray(jobs)) return false;
  const trust = jobs.filter((job) => job?.name === TRUST_JOB);
  if (trust.length !== 1) return false;
  const { status, steps } = trust[0];
  if (status !== 'completed' || !Array.isArray(steps)) return false;
  if (steps.length === 0) return true;
  const notarize = steps.filter((step) => step?.name === NOTARIZE_STEP);
  return notarize.length === 1 && notarize[0].conclusion === 'skipped';
}

export function classifyTrustFailure({ phase, attempt, jobs, artifacts }) {
  if (phase !== 'prepare' && phase !== 'recover') throw new Error(`Unknown trust phase: ${phase}`);
  if (phase === 'prepare' && attempt === 1 && notarizationNeverStarted(jobs)) {
    return { code: PRESUBMISSION, retryable: true };
  }
  return { code: PHASE_FAILED, retryable: retainedEvidenceRetryable(phase, artifacts) };
}

export function trustRestartAllowed(chain) {
  if (!Array.isArray(chain) || chain.length === 0) return false;
  const latest = chain.at(-1);
  return latest?.stage === 'TRUST_PENDING'
    && latest.condition === 'failed'
    && latest.failure?.code === PRESUBMISSION
    && !chain.some((state) => state?.failure?.code === PHASE_FAILED);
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
  return pages.flatMap((page) => page.jobs);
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
    write(`trust_restart=${trustRestartAllowed(chain)}\n`);
  } else {
    throw new Error('Usage: classify-trust-failure.js classify|restart ...');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
