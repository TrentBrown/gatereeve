#!/usr/bin/env node
// Classify a failed Release Conductor trust phase, and decide whether a
// pre-submission failure may restart it under the same tag (#265).
//
//   classify-trust-failure.js classify --phase prepare|recover --attempt N
//     --jobs <attempt jobs JSON> --artifacts <artifact names, one per line>
//   classify-trust-failure.js select|restart --chain <state chain JSON>
//     --runs <conductor runs JSON> --tag <tag> --current-run <id>
//     [--jobs-dir <dir of <run id>.json every-attempt jobs listings>]
//
// `classify` prints `code=` and `retryable=` for GITHUB_OUTPUT. A failure is
// TRUST_PRESUBMISSION_FAILED only on positive evidence from GitHub's own job
// record that notarization never started in this first run attempt; anything
// else keeps today's TRUST_PHASE_FAILED rule (fail-closed). `select` prints
// the run ids whose job listings `restart` needs. `restart` prints
// `trust_restart=true` only when the latest state is that pre-submission
// failure, the chain never recorded TRUST_PHASE_FAILED, and every conductor
// run for the tag from the failure's run on (a cancelled run records no
// state) is listed with complete job evidence that shows no notarization.
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  isListing,
  notarizationNeverStarted,
  readJobs,
  readRuns,
  runNeverNotarized,
  TRUST_JOB,
} from './trust-evidence.js';

export { NOTARIZE_STEP, readJobs, readRuns, TRUST_JOB } from './trust-evidence.js';
export const PRESUBMISSION = 'TRUST_PRESUBMISSION_FAILED';
export const PHASE_FAILED = 'TRUST_PHASE_FAILED';

// Today's rule: retained trust evidence (and, for preparation, the Plugin
// candidate) makes a phase failure recoverable from Apple history.
export function retainedEvidenceRetryable(phase, artifacts) {
  const names = new Set(artifacts);
  if (!names.has('coordinated-desktop-trusted')) return false;
  return phase !== 'prepare' || names.has('coordinated-plugin-candidate');
}

export function classifyTrustFailure({ phase, attempt, jobs, artifacts }) {
  if (phase !== 'prepare' && phase !== 'recover') throw new Error(`Unknown trust phase: ${phase}`);
  if (phase === 'prepare' && attempt === 1 && notarizationNeverStarted(jobs)) {
    return { code: PRESUBMISSION, retryable: true };
  }
  return { code: PHASE_FAILED, retryable: retainedEvidenceRetryable(phase, artifacts) };
}

// The conductor runs for the tag from `since` on, plus any re-run of an older
// one (a re-run keeps its old id), except the current run; or null when the
// run listing is unreadable or does not reach `since` itself (runs are
// listed newest first, so reaching it shows every later run).
export function selectRuns(runs, { tag, since, currentRun }) {
  if (!Array.isArray(runs) || !Number.isSafeInteger(since)) return null;
  const selected = runs.filter((run) => run.display_title.endsWith(` ${tag}`)
    && (run.id >= since || run.run_attempt > 1) && run.id !== currentRun).map((run) => run.id);
  return selected.includes(since) ? selected : null;
}

// `jobsByRun` maps each selected run id to its every-attempt job listing.
// The failure's own run must hold its trust job; every run must show no
// notarization.
export function laterRunsNeverNotarized(selected, jobsByRun, since) {
  if (!Array.isArray(selected) || !selected.includes(since) || jobsByRun === null || typeof jobsByRun !== 'object') return false;
  if (!isListing(jobsByRun[since]) || !jobsByRun[since].some((job) => job.name === TRUST_JOB)) return false;
  return selected.every((id) => runNeverNotarized(jobsByRun[id]));
}

const latestRunId = (chain) => Number(Array.isArray(chain) ? chain.at(-1)?.run?.id : NaN);

export function trustRestartAllowed(chain, { runs, jobsByRun, tag, currentRun } = {}) {
  if (!Array.isArray(chain) || chain.length === 0) return false;
  const latest = chain.at(-1);
  const since = latestRunId(chain);
  return latest?.stage === 'TRUST_PENDING'
    && latest.condition === 'failed'
    && latest.failure?.code === PRESUBMISSION
    && !chain.some((state) => state?.failure?.code === PHASE_FAILED)
    && laterRunsNeverNotarized(selectRuns(runs, { tag, since, currentRun }), jobsByRun, since);
}

function option(argv, name) {
  const index = argv.indexOf(name);
  if (index === -1 || argv[index + 1] === undefined) throw new Error(`${name} is required`);
  return argv[index + 1];
}

function restartInputs(rest) {
  const chain = JSON.parse(readFileSync(option(rest, '--chain'), 'utf8'));
  const scope = { tag: option(rest, '--tag'), currentRun: Number(option(rest, '--current-run')) };
  return { chain, scope: { ...scope, since: latestRunId(chain) }, runs: readRuns(option(rest, '--runs')) };
}

export function main(argv, write = (text) => process.stdout.write(text)) {
  const [command, ...rest] = argv;
  if (command === 'classify') {
    const result = classifyTrustFailure({
      phase: option(rest, '--phase'),
      attempt: Number(option(rest, '--attempt')),
      jobs: readJobs(option(rest, '--jobs')),
      artifacts: readFileSync(option(rest, '--artifacts'), 'utf8').split('\n').filter(Boolean),
    });
    write(`code=${result.code}\nretryable=${result.retryable}\n`);
  } else if (command === 'select') {
    const { runs, scope } = restartInputs(rest);
    for (const id of selectRuns(runs, scope) ?? []) write(`${id}\n`);
  } else if (command === 'restart') {
    const { chain, runs, scope } = restartInputs(rest);
    const directory = option(rest, '--jobs-dir');
    const jobsByRun = Object.fromEntries((selectRuns(runs, scope) ?? []).map((id) => [id, readJobs(join(directory, `${id}.json`))]));
    write(`trust_restart=${trustRestartAllowed(chain, { runs, jobsByRun, ...scope })}\n`);
  } else {
    throw new Error('Usage: classify-trust-failure.js classify|select|restart ...');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
