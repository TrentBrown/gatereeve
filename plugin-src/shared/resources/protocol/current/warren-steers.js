// Host side of steer governance (issue #267). The host holds the Warren
// operator credential, so it reads steers: once when it connects a workload
// (passed to the bootstrap, which records them) and again before it
// authorizes delivery, failing closed on any difference.
import { requireThat } from './contracts.js';
import { observedSteer, needsAssessment, bodyDigest } from './steers.js';

// A Warren without steering (before warren#28) has no workflowId key on a run
// and cannot hold steers. A run tagged with another workflow is refused.
function steerCapable(run, workflowId) {
  if (!Object.hasOwn(run ?? {}, 'workflowId')) return false;
  requireThat(run.workflowId === null || run.workflowId === workflowId,
    `Warren run ${run.id} is tagged with another workflow (${run.workflowId}); steer attribution failed`);
  return true;
}
export async function runSteers(client, run, workflowId) {
  if (!steerCapable(run, workflowId)) return [];
  const result = await client.steers(run.id);
  requireThat(Array.isArray(result?.steers), 'Unexpected Warren steer-list contract');
  const steers = result.steers.map(observedSteer);
  for (const steer of steers) requireThat(steer.runId === run.id && [steer.workflowId, steer.runWorkflowId].every(tag => tag === null || tag === workflowId),
    `Warren steer ${steer.id} belongs to another run or workflow; steer attribution failed`);
  return steers;
}

// Bootstrap scope for the connecting workload: every steer of its own run.
export async function connectSteers(client, run, workflowId) {
  return { runId: run.id, steers: await runSteers(client, run, workflowId) };
}

// Before delivery: every delivered steer of every workload
// of the workflow must be observed unchanged and assessed in the retained run.
export async function requireAssessedSteers({ client, admission, lifecycle, state }) {
  const observed = new Map((state.observedSteers ?? []).map(steer => [steer.id, steer]));
  const assessed = new Map((state.steerAssessments ?? []).map(item => [item.steerId, item]));
  for (const work of lifecycle.workloads) {
    const { run } = await client.run(work.runId);
    requireThat(run?.id === work.runId, 'Warren returned a different run while checking steers');
    for (const steer of (await runSteers(client, run, admission.workflowId)).filter(needsAssessment)) {
      const seen = observed.get(steer.id), judged = assessed.get(steer.id);
      requireThat(seen && seen.kind === steer.kind && bodyDigest(seen.body) === bodyDigest(steer.body),
        `Steer ${steer.id} delivered to run ${work.runId} was not observed unchanged by the workload; delivery refused`);
      requireThat(judged && judged.kind === steer.kind && judged.bodyDigest === bodyDigest(steer.body),
        `Steer ${steer.id} delivered to run ${work.runId} is not assessed against the mandate; delivery refused`);
      requireThat(judged.settled, `Steer ${steer.id} asks for a scope change the human has not answered; delivery refused`);
    }
  }
}
