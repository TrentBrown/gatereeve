#!/usr/bin/env node
// Classify a failed Release Conductor trust phase, and decide whether a
// pending state may restart it under the same tag (#265, #281).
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
// `trust_restart=true` only with proof that notarization never started.
// A waiting state can survive a failed or cancelled record-failure job.
// In that case there is no proven pre-submission cutoff for the tag.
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

// A recorded pre-submission failure bounds the search except for re-runs
// (which keep their old IDs). Waiting requires the entire tag history.
export function selectRuns(runs, { tag, since, currentRun, waiting = false }) {
  if (!Array.isArray(runs) || !Number.isSafeInteger(since)) return null;
  const selected = runs.filter((run) => run.display_title.endsWith(` ${tag}`)
    && (waiting || run.id >= since || run.run_attempt > 1) && run.id !== currentRun).map((run) => run.id);
  return selected.includes(since) ? selected : null;
}

// `jobsByRun` maps each selected run id to its every-attempt job listing.
// The pending state's own run must hold its trust job; every run must show no
// notarization.
export function laterRunsNeverNotarized(selected, jobsByRun, since) {
  if (!Array.isArray(selected) || !selected.includes(since) || jobsByRun === null || typeof jobsByRun !== 'object') return false;
  if (!isListing(jobsByRun[since]) || !jobsByRun[since].some((job) => job.name === TRUST_JOB)) return false;
  return selected.every((id) => runNeverNotarized(jobsByRun[id]));
}

function restartScope(chain, tag, currentRun) {
  const latest = Array.isArray(chain) ? chain.at(-1) : null;
  const waiting = latest?.stage === 'TRUST_PENDING' && latest.condition === 'waiting' && latest.failure === null;
  return { tag, currentRun, since: Number(latest?.run?.id), waiting };
}

// filter=all must account for attempts 1..run_attempt, even when the
// returned pages agree on a total. Check the pending attempt itself too.
function coversAttempts(run, jobs) {
  if (run.status !== 'completed') return false;
  const seen = new Set();
  for (const job of jobs) {
    if (job.status !== 'completed' || job.run_id !== run.id || !Number.isSafeInteger(job.run_attempt)
        || job.run_attempt < 1 || job.run_attempt > run.run_attempt) return false;
    seen.add(job.run_attempt);
  }
  return seen.size === run.run_attempt;
}

function completeWaitingHistory(selected, runs, jobsByRun, chain) {
  const byId = new Map(runs.map((run) => [run.id, run]));
  const pending = chain.at(-1).run;
  return selected.every((id) => coversAttempts(byId.get(id), jobsByRun[id]))
    && chain.every(({ run }) => selected.includes(Number(run.id)) && byId.get(Number(run.id)).run_attempt >= run.attempt)
    && jobsByRun[Number(pending.id)].some((job) => job.name === TRUST_JOB && job.run_attempt === pending.attempt);
}

// Excluding the current run is safe only on a fresh dispatch.
function freshDispatch(runs, currentRun, currentAttempt) {
  return currentAttempt === 1 && Number.isSafeInteger(currentRun) && currentRun > 0
    && !runs.some((run) => run.id === currentRun && run.run_attempt !== 1);
}

export function trustRestartAllowed(chain, { runs, jobsByRun, tag, currentRun, currentAttempt } = {}) {
  if (!Array.isArray(chain) || chain.length === 0) return false;
  const latest = chain.at(-1);
  const scope = restartScope(chain, tag, currentRun);
  if (latest?.stage !== 'TRUST_PENDING' || chain.some((state) => state?.failure?.code === PHASE_FAILED)) return false;
  if (!scope.waiting && !(latest.condition === 'failed' && latest.failure?.code === PRESUBMISSION)) return false;
  const selected = selectRuns(runs, scope);
  if (!laterRunsNeverNotarized(selected, jobsByRun, scope.since)) return false;
  if (!scope.waiting) return true;
  return freshDispatch(runs, currentRun, currentAttempt)
    && completeWaitingHistory(selected, runs, jobsByRun, chain);
}

function option(argv, name) {
  const index = argv.indexOf(name);
  if (index === -1 || argv[index + 1] === undefined) throw new Error(`${name} is required`);
  return argv[index + 1];
}

function restartInputs(rest) {
  const chain = JSON.parse(readFileSync(option(rest, '--chain'), 'utf8'));
  const scope = restartScope(chain, option(rest, '--tag'), Number(option(rest, '--current-run')));
  return { chain, scope, runs: readRuns(option(rest, '--runs')) };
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
    const allowed = trustRestartAllowed(chain, { runs, jobsByRun, ...scope, currentAttempt: Number(process.env.GITHUB_RUN_ATTEMPT) });
    if (scope.waiting && !allowed) {
      throw new Error('Cannot prove notarization never started for this tag. Investigate conductor attempts and Apple submission history before retrying.');
    }
    write(`trust_restart=${allowed}\n`);
  } else {
    throw new Error('Usage: classify-trust-failure.js classify|select|restart ...');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
