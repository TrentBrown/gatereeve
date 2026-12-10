// Production dependencies for the park sweep (spec AC3, AC8; decision S8).
// Effects reuse the existing operator paths: allowance extension, ended/CI/
// target continuations, cancellation and the bounded coordinator, which the
// sweep starts detached and never waits for.
import { spawn } from 'node:child_process';
import { open, readFile, mkdir, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { requireThat, identity } from './contracts.js';
import { CurrentStore } from './store.js';
import { continueWarrenAfterEnd, continueWarrenAfterCi, continueWarrenAfterTargetDrift, cancelWarrenOperator } from './warren-operator.js';
import { observeWarrenBlockedDelivery } from './warren-ci-host.js';
import { checkpointPark, sweepWarren } from './warren-sweep.js';
import { COORDINATOR_LOG_ENTRY } from './warren-coordinator-log.js';
import { recordExtension, refusedAnswer, markCarried } from './warren-park-ledger.js';
import { warrenQuestionsClient, githubComments, slackSender, hostRedactor, environmentSecrets } from './warren-questions.js';

const tag = value => identity(value).slice(7, 39);
// An answer the workflow cannot act on (rejected and re-asked), as opposed to
// a transient failure (retried by the next sweep with the answer kept).
export const notApplicable = message => Object.assign(new Error(message), { code: 'ANSWER_NOT_APPLICABLE' });
// The outcome of a continuation dispatch. A dispatch the ledger refused (for
// example the repeated-failure guard) returns without a pending or active
// workload; the ledger's new blocker becomes the next park (review CR3-1, CR4).
function dispatched(host, workflowId, effect) {
  const { lifecycle } = host.ledger.status(workflowId);
  if (lifecycle.pending || lifecycle.active) return effect;
  return { kind: effect.kind, summary: `The ledger refused the continuation: ${lifecycle.blocker ?? lifecycle.phase}`, refused: true, coordinate: false };
}
// Record one allowance extension for this park, at most once (spec R5).
function extendOnce(host, workflowId, park, by, authority) {
  const { lifecycle } = host.ledger.status(workflowId);
  if ((lifecycle.parks ?? []).find(item => item.parkId === park.parkId)?.extension) return;
  const grant = { previousAllowance: lifecycle.allowance, newAllowance: lifecycle.allowance + by, checkpointId: lifecycle.checkpoint.checkpointId, authority };
  host.ledger.extendContinuationAllowance(workflowId, `park-extend-${tag({ park: park.parkId, by })}`, grant);
  recordExtension(host.ledger, workflowId, park.parkId, { from: grant.previousAllowance, to: grant.newAllowance });
}

// One sweep at a time per ledger (alongside Dagu overlap_policy: skip). A
// lock left by a dead sweep is replaced; a live one makes this sweep skip.
export async function acquireSweepLock(ledgerRoot) {
  const path = join(ledgerRoot, 'sweep.lock');
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const handle = await open(path, 'wx', 0o600);
      await handle.writeFile(String(process.pid)); await handle.close();
      return { release: async () => { try { await unlink(path); } catch { /* already gone */ } } };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const owner = (await readFile(path, 'utf8').catch(() => '')).trim();
      let alive = true;
      try { process.kill(Number(owner), 0); } catch (failure) { alive = failure.code !== 'ESRCH'; }
      if (alive && /^[1-9]\d*$/u.test(owner)) return null;
      await unlink(path).catch(() => {});
    }
  }
  return null;
}

// The controller owner of this host's lease mount is alive (spec AC8).
export async function controllerLive(leaseDirectory) {
  let owner;
  try { owner = (await readFile(join(dirname(leaseDirectory), 'controller.lock'), 'utf8')).trim(); } catch { return false; }
  if (!/^[1-9]\d*$/u.test(owner)) return true; // Unknown owner: never recover blindly.
  try { process.kill(Number(owner), 0); return true; } catch (error) { return error.code !== 'ESRCH'; }
}

// Detached `coordinate --recover-controller` through the redacting log
// wrapper (spec AC8, R21); the sweep never waits for it.
export function coordinatorSpawner({ cli, hostConfig, logRoot, nodePath = process.execPath, env = process.env, launch = spawn }) {
  return async workflowId => {
    await mkdir(logRoot, { recursive: true, mode: 0o700 });
    const logPath = join(logRoot, `coordinate-${workflowId}-${Date.now()}.log`);
    const child = launch(nodePath, [COORDINATOR_LOG_ENTRY, cli, workflowId, hostConfig, logPath], { detached: true, stdio: 'ignore', env });
    child.unref();
    return logPath;
  };
}

// The amend decision a continuation recorded for this park, with a line diff
// of spec.md between the prior and amended commitments (spec AC4).
export async function amendmentFor(lifecycle, admission, park, { openStore = dir => new CurrentStore(dir, dir) } = {}) {
  const store = openStore(lifecycle.checkpoint.directory);
  const events = await store.events(admission.preparation.authority.runId);
  const ids = [park.answer.questionId, park.parkId].filter(Boolean);
  const decision = events.findLast(event => event.type === 'DECIDED' && event.payload.kind === 'amend'
    && ids.some(id => String(event.payload.authority?.context ?? '').includes(id)));
  if (!decision) return null;
  const before = decision.payload.previousDocuments?.['spec.md'], after = decision.payload.documents?.['spec.md'];
  let diff = '(spec.md unchanged by this amendment)';
  if (before && after && before.hash !== after.hash) {
    const [a, b] = await Promise.all([store.get(before), store.get(after)]).then(rows => rows.map(bytes => bytes.toString('utf8').split('\n')));
    const old = new Set(a), now = new Set(b);
    diff = [...a.filter(line => !now.has(line)).map(line => `- ${line}`), ...b.filter(line => !old.has(line)).map(line => `+ ${line}`)].join('\n').slice(0, 12000);
  }
  return { event: decision.hash, diff };
}

// A delivered workload resumes only through a CI or target-drift trigger,
// or by retrying coordination (spec AC3, R7).
async function resumeDelivered(host, ops, { workflowId, lifecycle, work, fragment, answer, requestId, remedy }) {
  let prior = null;
  try { prior = await ops.observeBlocked({ ...host, workflowId }); } catch { prior = null; }
  if (prior && prior.currentTarget !== prior.proof.target) {
    await ops.continueTarget({ host, workflowId, requestId: `${requestId}-target`, answer });
    return dispatched(host, workflowId, { kind: fragment.kind, summary: 'Release-target refresh dispatched first, carrying the answer', requestId: `${requestId}-target`, targetRefresh: true, coordinate: true });
  }
  if (['accept-risk', 'new-work'].includes(fragment.kind))
    return { kind: fragment.kind, summary: 'Follow-up decision applied at the next host finalization', finalization: true, coordinate: true };
  const failed = (lifecycle.hostedCi ?? []).findLast(row => row.commit === work.delivery.result.commit && row.outcome === 'not-qualified');
  if (failed && fragment.kind !== 'retry') {
    await ops.continueCi({ host, workflowId, requestId, run: failed.run, attempt: failed.attempt, remedy, answer });
    return dispatched(host, workflowId, { kind: fragment.kind, summary: `CI continuation dispatched for attempt ${failed.run}/${failed.attempt}`, requestId, coordinate: true });
  }
  if (!['retry', 'extend-allowance'].includes(fragment.kind))
    throw notApplicable('A delivered PR without a CI failure or target drift cannot start a continuation; choose Retry or Handle in T3');
  // No workload starts; host finalization records this answer's run.continue
  // in the checkpoint before acceptance (spec R5, review codex/F2).
  return { kind: fragment.kind, summary: 'Coordination retried for the delivered PR; its run.continue is recorded at host finalization', deliveredRetry: true, coordinate: true };
}

// Resume after an answer or a policy auto-extension (spec AC3, R7, R11).
export function resumer(host, { observeBlocked = observeWarrenBlockedDelivery, continueEnd = continueWarrenAfterEnd,
  continueCi = continueWarrenAfterCi, continueTarget = continueWarrenAfterTargetDrift } = {}) {
  const ops = { observeBlocked, continueCi, continueTarget };
  return async ({ workflowId, park, fragment: chosen, answer: given, policyAuthority = null }) => {
    let fragment = chosen, answer = given;
    const authority = answer?.authority ?? policyAuthority;
    requireThat(authority, 'A resume needs human or policy authority');
    if (fragment.kind === 'extend-allowance') {
      extendOnce(host, workflowId, park, fragment.by, authority);
      // An explicit extension carries the answer the ledger refused for lack of
      // allowance, so its direction or remedy is not lost (decision S29).
      const prior = refusedAnswer(host.ledger.status(workflowId).lifecycle);
      if (prior) { fragment = prior.fragment; answer = prior; }
    }
    // Marked carried only once its continuation was admitted, so a transient
    // dispatch failure retries with the same carried answer (review new-4).
    const carry = async effect => { if (answer && answer !== given && !effect.refused) markCarried(host.ledger, workflowId, answer.parkId, park.parkId); return effect; };
    const lifecycle = host.ledger.status(workflowId).lifecycle;
    const work = lifecycle.workloads.at(-1), delivered = work?.delivery?.result?.outcome === 'delivered';
    const requestId = `park-${tag({ park: park.parkId, kind: fragment.kind })}`;
    const remedy = answer?.remedy ?? `Continue from the checkpoint after the policy allowance extension (${fragment.by}).`;
    if (delivered) return carry(await resumeDelivered(host, ops, { workflowId, lifecycle, work, fragment, answer, requestId, remedy }));
    await continueEnd({ host, workflowId, requestId, remedy, answer });
    return carry(dispatched(host, workflowId, { kind: fragment.kind, summary: `Continuation dispatched from checkpoint ${lifecycle.checkpoint.checkpointId}`, requestId, coordinate: true }));
  };
}

// Run the `warren sweep` command body under one sweep lock.
export async function runSweepCommand(host, { cli, hostConfig, budgetSeconds }) {
  const lock = await acquireSweepLock(host.config.ledgerRoot);
  if (!lock) return { sweep: 'skipped', reason: 'another sweep is running' };
  try {
    const redact = sweepRedactor(host);
    const result = await sweepWarren({ ledger: host.ledger, redact, budgetMs: Number(budgetSeconds) * 1000, deps: sweepDependencies(host, { cli, hostConfig }) });
    return { sweep: result.incomplete ? 'incomplete' : 'complete', ...result, redact };
  } finally { await lock.release(); }
}

// Assemble the real dependencies from an open operator host.
export function sweepDependencies(host, { cli, hostConfig, env = process.env }) {
  const token = host.credentialToken;
  return {
    questions: warrenQuestionsClient({ baseUrl: host.config.baseUrl, token, consoleUrl: host.config.consoleUrl }),
    github: githubComments(),
    slack: slackSender({ token: env.SLACK_BOT_TOKEN, userId: env.SLACK_TARGET_USER_ID }),
    cancel: ({ workflowId, operationId, human }) => cancelWarrenOperator({ host, workflowId, operationId, human }),
    resume: resumer(host),
    controllerLive: () => controllerLive(host.leaseDirectory),
    spawnCoordinator: coordinatorSpawner({ cli, hostConfig, logRoot: join(host.config.ledgerRoot, 'coordinator-logs'), env }),
    checkpointPark,
    amendmentFor,
  };
}
export function sweepRedactor(host, env = process.env) {
  return hostRedactor({ values: [host.credentialToken, ...environmentSecrets(env)].filter(Boolean),
    paths: [host.config.tokenFile, host.config.policyFile, host.config.ledgerRoot, host.config.checkpointRoot, host.config.dataRoot,
      host.config.leaseDirectory, host.config.installation?.packageRoot].filter(Boolean) });
}
