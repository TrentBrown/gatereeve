import { scopedOutcomes, reviewFindings, limitations, outstanding } from './risk-scope.js';
import { identity, requireThat } from './contracts.js';
import { runCheckProcess } from './execution.js';
import { configuredGit } from './authorization.js';
import { assertClean } from './evidence.js';
import { assessmentInputs } from './risk-input.js';
import { gateEvidence } from './risk-gates.js';
import { riskPolicy, pathsChanged } from './risk-inventory.js';
import { assess } from './risk-score.js';
import { publishedAssessment } from './risk-observation.js';

const pathFor = (ref, name) => `.gatereeve-current/handoff/${ref.hash.slice(7)}/${name}`;

async function mutationEvidence(core, { pin, repository, state }) {
  const configuration = repository.mutationAdvisory;
  if (!configuration) return null;
  const execute = core.runtime.mutineer ?? ((args, path, timeoutMs) =>
    runCheckProcess({ command: 'mutineer', args, timeoutMs }, {}, path, process.env));
  const version = await execute(['--version'], repository.path, 30000);
  if (version.outcome !== 'PASS') return { status: 'unavailable', reason: 'Mutineer version could not be determined' };
  const input = { repository: { alias: pin.alias, identity: identity(pin.identity) },
    head: pin.head, target: pin.target, version: version.stdout.trim(), configuration };
  const job = `mutation_${identity(input).slice(7)}`;
  let retained = await core.store.job(job);
  if (!retained && await core.store.claimJob(job)) {
    const started = Date.now();
    let result;
    try {
      const git = configuredGit(core);
      const mergeBase = (await git(repository.path, ['merge-base', pin.head, pin.target])).trim();
      requireThat((await git(repository.path, ['rev-parse', 'HEAD'])).trim() === pin.head, 'Mutation checkout changed');
      const args = ['run', '--since', pin.target, '--json'];
      if (configuration.packages.length) args.push('--package', ...configuration.packages);
      const run = await execute(args, repository.path, configuration.timeoutMs);
      // Qualify our checkout as well as the range reported by the tool.
      requireThat((await git(repository.path, ['rev-parse', 'HEAD'])).trim() === pin.head, 'Mutation checkout changed during execution');
      await assertClean(repository, core.store);
      requireThat(run.outcome === 'PASS', run.termination?.reason ?? 'Mutation command unavailable');
      if (run.stdout.startsWith('Nothing to mutate: no source lines')) {
        result = { status: 'skipped', reason: 'No eligible changed production lines', mergeBase };
      } else {
        const record = JSON.parse(run.stdout);
        requireThat(record.commitPinned === true && record.commit === pin.head && record.baseRef === pin.target
          && record.mergeBase === mergeBase && record.scope?.ranges === true && Array.isArray(record.packages),
        'Mutineer result did not match the pinned source range');
        const counts = { generated: 0, killed: 0, survived: 0, uncovered: 0 };
        for (const pkg of record.packages) {
          counts.generated += Object.values(pkg.counts ?? {}).reduce((total, count) => total + count, 0);
          counts.killed += pkg.counts?.Killed ?? 0;
          counts.survived += pkg.counts?.Survived ?? 0;
          counts.uncovered += pkg.counts?.NoCoverage ?? 0;
        }
        result = { status: 'completed', mergeBase, counts, selectedPackages: record.packages.map(pkg => pkg.package), record };
      }
    } catch (error) {
      result = { status: 'unavailable', reason: error.message };
    }
    const report = await core.store.putJson({ ...input, ...result, durationMs: Date.now() - started });
    retained = { runId: state.runId, report };
    await core.store.saveJob(job, retained);
  }
  retained ??= await core.store.job(job);
  if (!retained) return { status: 'unavailable', reason: 'A matching run is active or its prior execution was interrupted' };
  const report = await core.store.json(retained.report);
  const { record:_record, ...summary } = report;
  return { ...summary, reference: retained.report };
}

function handoffIdentity(target, outcomes) {
  return `handoff_${identity({
    candidate: target.state.candidate,
    review: target.review.ref,
    repository: target.pin.alias,
    number: target.number,
    mutationAdvisory: target.repository.mutationAdvisory ?? null,
    evidence: outcomes.map(row => ({ gate: row.id, outcome: row.outcome, result: row.result,
      reviews: row.reviews ?? [], exception: row.exception })),
  }).slice(7)}`;
}

export async function finalHandoff(core, target) {
  const check = await core.check('acceptance');
  const { state, candidate, pin, ownerRepo, review } = target;
  const allowed = check.allowed;
  requireThat(check.runId === state.runId && check.eventCount === state.eventCount, 'Acceptance evidence changed before final handoff');
  let mutation;
  try {
    const passed = check.outcomes.filter(row => ['review', 'verification'].includes(row.id) && row.outcome === 'PASS');
    mutation = allowed && passed.length === 2 ? await mutationEvidence(core, target)
      : target.repository.mutationAdvisory ? { status: 'skipped', reason: 'Verification and paired review did not both pass' } : null;
  }
  catch { mutation = { status: 'unavailable', reason: 'Mutation evidence could not be retained or retrieved' }; }
  const inventory = pin.risk ?? { repository:pin.alias, head:pin.head, base:pin.base, target:pin.target,
    paths:pathsChanged(pin), policy:riskPolicy(null,[]), counts:null, modules:[] };
  const localRows = await scopedOutcomes(core.store,target,check.outcomes);
  const verification = localRows.find(row => row.id === 'verification');
  const { facts:local, reports } = await assessmentInputs(core.store,{ ...pin,risk:inventory },review.pair.members,verification);
  const { sources, ...facts } = local;
  const gates = await gateEvidence(core,target,localRows);
  const disqualifiers = limitations(target,localRows,gates);
  const groups = target.groups ?? [];
  requireThat(Array.isArray(groups) && groups.length <= 50,'Invalid risk reconciliation');
  const assessment = assess({ facts, reports, groups, disqualifiers });
  const exceptions = localRows.filter(row => row.exception).map(row => ({
    gate:row.id,reason:row.exception.reason,consequences:row.exception.consequences ?? null,coverage:row.waivedCoverage ?? [],findings:row.exception.findings ?? [] }));
  const subject = { run:state.runId,candidate:state.candidate,scope:candidate.scope,repository:pin.alias,number:target.number,
    base:pin.base,head:pin.head,target:pin.target,policy:facts.policy.digest,version:1,requirements:candidate.requirements,
    review:review.ref,verification:facts.receipts };
  const report = { version:1,subject,ownerRepo,assessment,groups,disqualifiers,facts,mutation,gates,exceptions,
    adjudication:localRows.find(row => row.id === 'review')?.adjudication ?? null,
    verdict:review.result.outcome,detail:target.detail,detailIdentity:identity(target.section),
    removed:facts.paths.filter(path => !sources.includes(path)),
    limitations:review.pair.members.flatMap(m => m.result.coverage?.limitations ?? []),
    findings:reviewFindings(target),
    material:(target.followUps.records ?? []).filter(row => outstanding(row,pin.alias))
      .map(row => row.finding.failureScenario ?? row.finding.class ?? row.id) };
  const latest = (await core.state()).state;
  requireThat(latest.runId === state.runId && latest.eventCount === state.eventCount, 'Acceptance evidence changed while preparing review');
  if (allowed) await core.assertLiveInputs(state,'acceptance',check.liveInputs);
  return { report, check };
}

export async function stageReport(core,report) {
  const ref = await core.store.putJson(report);
  const path = await core.store.publishReport(pathFor(ref,ref.hash.slice(7)+'-packet.json'),ref);
  const mutation = report.mutation ? { ...report.mutation } : null;
  if (mutation?.reference) mutation.path = await core.store.publishReport(pathFor(ref,'mutineer.json'),mutation.reference);
  return { version:1, reference:ref, path, mutation, candidate:report.subject.candidate, review:report.subject.review };
}

export async function savePublication(core,target,prepared,staged,receipt) {
  const { report,check } = prepared;
  const saved = await core.store.putJson({ ...staged,receipt });
  const key = handoffIdentity(target,check.outcomes);
  await core.store.saveHandoff(key,{runId:target.state.runId,handoff:saved});
  const assessmentId = await publishedAssessment(core.store,target,report,saved);
  return { ...staged,packet:saved,assessmentId,receipt };
}

export async function requireFinalHandoff(core,target) {
  const check = await core.check('acceptance');
  requireThat(check.allowed && check.runId === target.state.runId && check.eventCount === target.state.eventCount,
    'Acceptance evidence changed; prepare a current review handoff');
  const saved = await core.store.handoff(handoffIdentity(target,check.outcomes));
  requireThat(saved?.runId === target.state.runId && saved.handoff,'Publish the current independent review summary with review.publish before merge',{publicationMismatch:true});
  const handoff = await core.store.json(saved.handoff);
  requireThat(handoff.version === 1 && handoff.receipt && handoff.receipt.head === target.pin.head,
    'Republish the current review with a verified risk receipt',{publicationMismatch:true});
  await core.store.closure(handoff);
  const report = await core.store.json(handoff.reference);
  requireThat(report.subject.candidate.hash === target.state.candidate.hash && report.subject.review.hash === target.review.ref.hash
    && report.subject.head === target.pin.head && report.subject.repository === target.pin.alias && report.subject.number === target.number
    && (!target.section || report.detailIdentity === identity(target.section)), 'Review evidence changed. Run review.publish again.',{publicationMismatch:true});
  return handoff;
}
