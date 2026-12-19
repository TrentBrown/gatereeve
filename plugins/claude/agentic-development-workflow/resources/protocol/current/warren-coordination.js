// Coordinator routing at Warren dispatch (issue #264). The coordinator a
// workflow reports to is a pre-dispatch grant policy (#219): the operator
// grant names it, the admission pins it, and the prepared run's own report
// target must agree before anything is admitted or sent.
import { requireThat } from './contracts.js';
import { CurrentCore } from './core.js';
import { COORDINATOR_ID, parseTarget } from './coordination-state.js';

export function grantCoordinator(grant) {
  requireThat(grant.coordinatorId === undefined || COORDINATOR_ID.test(grant.coordinatorId),
    'Operator grant coordinatorId must be a Warren coordinator ID (crd_ plus 12 base32 characters)');
  return grant.coordinatorId;
}
// A replay keeps the coordinator its workflow was admitted with unless the
// grant names one; a different one changes the admission and is refused.
export function admissionCoordinator(existing, grant) {
  const coordinatorId = grantCoordinator(grant) ?? (existing ? existing.coordinatorId : undefined);
  return coordinatorId === undefined ? {} : { coordinatorId };
}
// Before admission: a workload cannot send a t3: report, and Warren holds a
// warren: target's state only for the coordinator the grant names.
export async function requirePreparedReportRouting({ context, coordinatorId }) {
  const { state } = await (await CurrentCore.at(context, {}, { mode: 'read' })).state();
  if (!state.report) return null;
  const target = parseTarget(state.report.target);
  requireThat(target.kind === 'warren', `The prepared run reports to ${state.report.target}, which a Warren workload cannot send; set a warren: target or clear it with report.target before dispatch`);
  requireThat(coordinatorId === target.id, `The prepared run reports to ${state.report.target}, but the dispatch grant names ${coordinatorId ?? 'no coordinator'}; dispatch refused`);
  return target.id;
}
