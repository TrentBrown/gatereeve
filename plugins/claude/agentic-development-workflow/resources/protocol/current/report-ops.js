// Report operations (issue #264): report.target sets, replaces or clears the
// run's report target; report.record confirms that the agent sent the due
// report for a t3: target. Neither is available once Warren holds the run:
// a managed workload appends nothing after its handoff, and its coordinator
// is the dispatch grant's.
import { requireThat } from './contracts.js';
import { reportInput } from './coordination-state.js';
import { deliveryStatus } from './delivery-guidance.js';

function refuseManaged(core, state, operation) {
  requireThat(!core.runtime?.warrenCheckpoint && !state.warren,
    `${operation} is not available in a Warren-managed run: its dispatch grant names the coordinator and Warren holds its state`);
}
export async function setReportTarget(core, input, operation) {
  const value = reportInput(input, { clearable: true });
  const { state } = await core.state();
  refuseManaged(core, state, 'report.target');
  return core.append(state, 'REPORT_TARGET_SET', value, operation);
}
export async function recordReport(core, input, operation) {
  requireThat(input && Object.keys(input).join() === 'key' && typeof input.key === 'string' && input.key.length > 0 && input.key.length <= 300,
    'report.record takes exactly the due report key');
  const { state, events } = await core.state();
  refuseManaged(core, state, 'report.record');
  requireThat(state.report?.target?.startsWith('t3:'), 'report.record confirms a report sent to a t3: target; a warren: target is never sent, and this run has no t3: target');
  const delivery = await deliveryStatus(core, await core.inspect(), { events, entry: { adapter: null, cli: null }, cwd: core.context.workspaceRoot });
  const due = delivery?.report?.reports.find(item => item.key === input.key && item.due);
  requireThat(due, `Report ${input.key} is not due for ${state.report.target}; record only the report status names`);
  return core.append(state, 'REPORTED', { key: due.key, state: due.state, target: state.report.target, messageDigest: due.messageDigest }, operation);
}
