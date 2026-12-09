// Coordinator integration state (issues #264 and #267): the run's report
// target, the reports sent to it, the Warren steers its host observed and the
// agent's assessment of each. Projection only; the operations live in
// report.js and steers.js.
import { requireThat } from './contracts.js';

// T3 thread IDs (for example mcp:launch:<hex> or a UUID) and Warren
// coordinator IDs (`crd_` plus 12 characters of Warren's base32 alphabet).
const T3_TARGET = /^t3:([A-Za-z0-9:._-]{1,200})$/u;
const WARREN_TARGET = /^warren:(crd_[0-9a-hjkmnp-tv-z]{12})$/u;
export const COORDINATOR_ID = /^crd_[0-9a-hjkmnp-tv-z]{12}$/u;
// eslint-disable-next-line no-control-regex -- the class is the control characters
const CONTROL = /[\u0000-\u001f\u007f]/u;
export const COORDINATION_EVENTS = Object.freeze(['REPORT_TARGET_SET', 'REPORTED', 'STEERS_OBSERVED', 'STEER_ASSESSED']);

// The parsed target: its kind and the ID the host addresses.
export function parseTarget(target) {
  const t3 = typeof target === 'string' ? T3_TARGET.exec(target) : null;
  if (t3) return { kind: 't3', id: t3[1] };
  const warren = typeof target === 'string' ? WARREN_TARGET.exec(target) : null;
  requireThat(warren, 'A report target is t3:<threadId> (1-200 letters, digits, ":", ".", "_" or "-") or warren:<crd_ coordinator ID>');
  return { kind: 'warren', id: warren[1] };
}
// run.start `report` and report.target input; null clears (report.target only).
export function reportInput(value, { clearable = false } = {}) {
  requireThat(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => ['target', 'title'].includes(key)), 'A report target accepts only target and an optional title');
  if (value.target === null) {
    requireThat(clearable && value.title === undefined, 'Only report.target clears the target, and a cleared target takes no title');
    return { target: null };
  }
  parseTarget(value.target);
  if (value.title !== undefined) requireThat(typeof value.title === 'string' && value.title.trim().length > 0 && value.title.length <= 120
    && !CONTROL.test(value.title), 'A report title is 1-120 characters without control characters');
  return { target: value.target, ...(value.title === undefined ? {} : { title: value.title }) };
}

export function initCoordination(state, first) {
  state.report = first.report?.target ? { ...first.report } : null;
  state.reports = [];
  state.observedSteers = [];
  state.steerAssessments = [];
}
// Called for every event after its own projection. A scope-change assessment
// stays unsettled until a park recorded after it is cleared by run.continue.
export function trackCoordination(state, event) {
  const value = event.payload;
  switch (event.type) {
    case 'REPORT_TARGET_SET': state.report = value.target ? { ...value } : null; break;
    case 'REPORTED': state.reports.push({ ...value, event: event.hash, at: event.recordedAt }); break;
    case 'STEERS_OBSERVED':
      for (const steer of value.steers) if (!state.observedSteers.some(item => item.id === steer.id)) state.observedSteers.push({ ...steer, observed: event.hash });
      break;
    case 'STEER_ASSESSED': state.steerAssessments.push({ ...value, event: event.hash, parked: null, settled: value.assessment !== 'scope-change' }); break;
    case 'PARKED': for (const item of state.steerAssessments) if (!item.settled && !item.parked) item.parked = event.hash; break;
    case 'RESUMED': for (const item of state.steerAssessments) if (item.parked) item.settled = true; break;
    default: break;
  }
}
