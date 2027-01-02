import { classifyFailures, passingJob, stableJob, matchesJob, succeededOrSkipped } from './ci-jobs.js';
import { identity, requireThat } from './contracts.js';
import { checkIdentity } from './coverage.js';
import { CODE_HEALTH, codeHealthRequired, codeHealthWaiver, receiptVerdict } from './code-health.js';

// Runner-role CI qualification after review convergence (spec AC9, D25). No
// model is called: a passing `ci` Verification for the reviewed tree keeps the
// converged reviews qualifying when every local receipt they consumed is
// covered. A consumed receipt is covered when its check (`ciCheck`, else its
// purpose) is among the CI run's passing required checks for its repository,
// or when the CI Verification itself carries a passing receipt of the same
// check on the identical tree. Different trees were refused when the CI
// Verification was recorded (validation-scope.js).
export const CI_QUALIFICATION = 'ci-after-convergence/1';

// Adds a declared ciRequiredChecks plan to per-alias job sets. A list applies
// to every selected repository; an object names jobs per repository alias.
function addPlanned(planned, value) {
  const named = name => typeof name === 'string' && name.trim();
  if (Array.isArray(value)) { for (const name of value) if (named(name)) for (const set of planned.values()) set.add(name); }
  else if (value && typeof value === 'object') for (const [alias, names] of Object.entries(value)) if (planned.has(alias) && Array.isArray(names)) for (const name of names) if (named(name)) planned.get(alias).add(name);
}

// How CI qualification will cover each receipt of a local Verification that
// declares a hosted CI plan (#226-#228). Recorded on runner.validation so the
// reviewers who assess the plan see the enforced route:
// - hostedJob: the receipt's check (`ciCheck`, else its purpose) is a planned
//   job of its repository, which qualification requires to pass;
// - unplannedJob: its `ciCheck` names a job the plan omits; it is covered only
//   when the final run requires and passes that job, or by a same-tree rerun;
// - sameTreeRerun: no hosted job covers it (for example a cross-repository
//   contract check that needs a sibling checkout); the final ci Verification
//   must rerun it on the identical tree, or qualification fails it by name;
// - codeHealth: code-health receipts, which follow their own coverage rules.
export function plannedCiCoverage(receipts, plan, aliases) {
  const planned = new Map(aliases.map(alias => [alias, new Set()]));
  addPlanned(planned, plan);
  const coverage = { policy: CI_QUALIFICATION, hostedJob: [], unplannedJob: [], sameTreeRerun: [], codeHealth: [],
    rule: 'Qualification fails a receipt that neither a passing required job of the final hosted run covers nor a passing receipt of the same check (repository, command and arguments) on the identical tree in the final ci Verification. Every planned job must be a passing required job. Code health is rerun on the identical tree (or covered by its retained receipt, waiver or opt-out).' };
  for (const receipt of receipts ?? []) {
    const check = receipt.ciCheck ?? receipt.purpose;
    const row = { repository: receipt.repository, purpose: receipt.purpose, command: [receipt.command, ...(receipt.args ?? [])].join(' ') };
    if (receipt.purpose === CODE_HEALTH) coverage.codeHealth.push(row);
    else if (planned.get(receipt.repository)?.has(check)) coverage.hostedJob.push({ ...row, job: check });
    else if (receipt.ciCheck) coverage.unplannedJob.push({ ...row, job: receipt.ciCheck });
    else coverage.sameTreeRerun.push(row);
  }
  return coverage;
}

const describe = receipt => `${receipt.repository}: ${receipt.purpose} (${[receipt.command, ...receipt.args].join(' ')})`;

export async function isCiVerification(core, ref) {
  try {
    const report = await core.store.json(ref);
    return report.gate === 'verification' && Boolean(report.runner) && (await core.store.json(report.runner)).validation?.kind === 'ci';
  } catch { return false; }
}

// Direct assessment of CI must never substitute for qualification of an
// exception against a plan previously assessed on local evidence.
export async function requiresCiQualification(core, ref, assessed, consumed) {
  if (!await isCiVerification(core, ref)) return false;
  if (!assessed) return true;
  // A joint review must meet every local plan even when CI is green.
  for (const evidence of consumed) {
    const report = await core.store.json(evidence);
    if (report.gate === 'verification' && report.runner
      && (await core.store.json(report.runner)).validation?.kind === 'alternative') return true;
  }
  const runner = await core.store.json((await core.store.json(ref)).runner);
  return runner.validation.runs.some(run => !run.requiredChecks.length || !run.jobs.every(succeededOrSkipped));
}

// Only the same local evidence, independently passed by both providers,
// can propose exceptions. Never union a peer's additional or conflicting
// plan into that authority, or promote a joint CI review on a later read.
async function sharedLocalEvidence(core, reviewers) {
  if (reviewers.length !== 2 || !reviewers.every(member => member.ref && !member.qualification
    && member.result?.outcome === 'PASS' && member.consumed?.length)) return false;
  const fingerprint = member => identity(member.consumed.map(item => item.hash).sort());
  if (fingerprint(reviewers[0]) !== fingerprint(reviewers[1])) return false;
  for (const ref of reviewers[0].consumed) {
    const report = await core.store.json(ref);
    if (report.gate === 'verification' && (await core.store.json(report.runner)).validation?.kind !== 'alternative') return false;
  }
  return true;
}

// Journal order establishes the sequence locally. The hosted attempt's
// own start must also postdate both reviews. A forced re-observation
// cannot move that start. Missing or indistinguishable times stay strict.
async function priorAssessments(core, ciRef, reviewers) {
  if (!await sharedLocalEvidence(core, reviewers)) return null;
  const { events } = await core.state();
  const finished = events.filter(event => event.type === 'JOB_FINISHED');
  const completion = ref => finished.find(event => event.payload.results.some(item => item.hash === ref.hash));
  const job = completion(ciRef);
  if (!job) return null;
  const start = events.find(event => event.type === 'JOB_STARTED' && event.payload.jobId === job.payload.jobId);
  const reviews = reviewers.map(member => completion(member.ref));
  if (!start || !reviews.every(event => event && event.sequence < start.sequence)) return null;
  const at = Math.max(...reviews.map(event => Date.parse(event.recordedAt)));
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

// Returns { policy, outcome, ci, consumed, trees, covered, uncovered, reason }.
// The CI Verification must already be current for the candidate (its head is
// the exact candidate head); this checks the facts the reviews relied on.
export async function qualifyCi(core, state, candidate, ciRef, consumedRefs, memo = new Map(), reviewers = []) {
  const ci = await core.currentResult(ciRef, candidate, state, new Set(), memo, false);
  requireThat(ci.gate === 'verification' && ci.outcome === 'PASS', 'CI qualification needs a passing ci Verification');
  const runner = await core.store.json(ci.runner);
  requireThat(runner.validation?.kind === 'ci', 'CI qualification needs a ci Verification');
  const trees = runner.validation.runs.map(run => ({ alias: run.alias, head: run.head, tree: run.tree ?? null }));
  // The run must be on the exact candidate head: a same-tree other commit
  // (amended or empty commit) is not the candidate (spec AC9).
  const wrongHead = runner.validation.runs.filter(run => candidate.repositories.find(repo => repo.alias === run.alias)?.head !== run.head)
    .map(run => `${run.alias}: CI ran on ${run.head}, not the candidate head ${candidate.repositories.find(repo => repo.alias === run.alias)?.head ?? 'unknown'}`);
  // The CI scope the converged reviews assessed: every planned job declared by
  // the consumed local Verifications must be required and successful here.
  // Planned jobs per repository alias; a plain list applies to every selected
  // repository, so one repository's passing job never satisfies another's plan.
  const planned = new Map(candidate.repositories.map(repo => [repo.alias, new Set()]));
  const classifications = [];
  const plan = value => addPlanned(planned, value);
  for (const ref of consumedRefs) {
    if (ref.hash === ciRef.hash) continue;
    try {
      const report = await core.store.json(ref);
      if (report.gate !== 'verification' || !report.runner) continue;
      // The plan is bound in the Verification's input; runners recorded by an
      // earlier version may not repeat it (spec AC11).
      const validation = (await core.store.json(report.runner)).validation;
      plan(validation?.ciRequiredChecks);
      if (validation?.ciClassifications && validation.kind === 'alternative') {
        // An exclusion always restricts credit. Its authority to excuse a
        // failure is separate and requires matching prior local reviews.
        const shared = reviewers.every(member => member.consumed?.some(item => item.hash === ref.hash));
        const reviewedAt = shared ? await priorAssessments(core, ciRef, reviewers).catch(() => null) : null;
        classifications.push(...validation.ciClassifications.map(item => ({ ...item, reviewedAt })));
      }
      plan((await core.store.json(report.input)).configuration?.validation?.ciRequiredChecks);
    } catch { /* unreadable consumed proof is reported below as uncovered */ }
  }
  const unplanned = [...planned].filter(([, names]) => !names.size).map(([alias]) => `the converged reviews assessed no planned CI scope for ${alias} (validation.ciRequiredChecks on the consumed Verification)`);
  const missingPlanned = [...planned].flatMap(([alias, names]) => [...names].filter(name => !runner.validation.runs.some(run => run.alias === alias && run.requiredChecks.includes(name)
    && passingJob(run, name))).map(name => `${alias}: ${name}`));
  const failedRequired = runner.validation.runs.flatMap(run => run.requiredChecks.filter(name =>
    !passingJob(run, name)).map(name => `${run.alias}: ${name}`));
  const passing = new Map();
  for(const run of runner.validation.runs){
    if(!passing.has(run.alias))passing.set(run.alias,new Set());
    for (const name of run.requiredChecks) {
      const excluded = run.jobs.some(job => matchesJob(run.workflow, job, name)
        && classifications.some(row => row.alias === run.alias && matchesJob(run.workflow, job, row.job)));
      if (!excluded && passingJob(run, name)) passing.get(run.alias).add(name);
    }
  }
  const sameTree = new Set((runner.receipts ?? []).filter(item => item.outcome === 'PASS').map(checkIdentity));
  // A consumed code-health receipt is covered by a passing code-health
  // receipt for the same repository on this identical tree (its command
  // differs only by recorded approvals and installation path), or excused by
  // the human code-health waiver that let its round qualify (AC5; S3-2). A run
  // the human has since opted out of code health owes no code-health coverage
  // (S3R3-OPT-1).
  const healthyTree = new Set();
  for (const item of runner.receipts ?? []) if (item.purpose === CODE_HEALTH && (await receiptVerdict(core.store, item)).outcome === 'PASS') healthyTree.add(item.repository);
  // currentResult above authenticated the host-only retained reference.
  const retainedHealthy = new Set();
  if(runner.retainedCodeHealth)
    for(const item of runner.retainedCodeHealth.receipts)retainedHealthy.add(item.repository);
  const healthExcused = async receipt => Boolean(await codeHealthWaiver(core, state, candidate, (await receiptVerdict(core.store, receipt)).outcome));
  const covered = [], uncovered = [];
  for (const ref of consumedRefs) {
    if (ref.hash === ciRef.hash) continue;
    const report = await core.store.json(ref);
    if (report.gate !== 'verification' || !report.runner) continue;
    for (const receipt of (await core.store.json(report.runner)).receipts ?? []) {
      const by = receipt.purpose === CODE_HEALTH
        ? (!codeHealthRequired(state) ? 'code-health-opt-out' : healthyTree.has(receipt.repository) ? 'same-tree-receipt' : retainedHealthy.has(receipt.repository) ? 'warren-retained-same-tree-receipt'
          : await healthExcused(receipt) ? 'code-health-waiver' : null)
        : passing.get(receipt.repository)?.has(receipt.ciCheck ?? receipt.purpose) ? 'ci-required-check'
          : sameTree.has(checkIdentity(receipt)) ? 'same-tree-receipt' : null;
      (by ? covered : uncovered).push({ verification: ref.hash, receipt: describe(receipt), ...(by ? { by } : {}) });
    }
  }
  // No reviewer assesses the post-convergence CI scope, so the agent-declared
  // required list is insufficient. Only a reviewed exception with a live
  // host observation can excuse a failed optional job.
  const { failed: failedJobs, exceptions } = await classifyFailures(core, candidate, runner.validation.runs, classifications, planned);
  for (const [alias, names] of planned) for (const name of names) {
    if (!stableJob(name)) continue;
    const matches = runner.validation.runs.filter(run => run.alias === alias).flatMap(run =>
      run.jobs.filter(job => matchesJob(run.workflow, job, name)));
    if (matches.length !== 1) failedJobs.push(alias + ': ambiguous or absent stable check ' + name);
  }
  const reasons = [...wrongHead, ...unplanned, ...missingPlanned.map(name => `planned CI check ${name} is not a passing required check of the run`),
    ...failedRequired.map(name => `required CI check ${name} did not pass`),
    ...failedJobs.map(name => `CI job ${name} did not succeed`),
    ...uncovered.map(row => `consumed local receipt ${row.receipt} from Verification ${row.verification} is not covered by a passing required CI check or a same-tree receipt in the final Verification`)];
  return { policy: CI_QUALIFICATION, outcome: reasons.length ? 'FAIL' : 'PASS', ci: ciRef.hash, consumed: consumedRefs.map(ref => ref.hash),
    trees, covered, uncovered, ...(exceptions.length ? { exceptions } : {}), reason: reasons.length ? `CI qualification failed: ${reasons.join('; ')}` : 'CI qualified the converged reviews without a model call' };
}
