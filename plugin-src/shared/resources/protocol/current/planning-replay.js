import { identity, requireThat } from './contracts.js';
import { planningRejection } from './planning-rejection.js';
import { planningScope } from './round-policy.js';

// Status and the approval writer require the same retained evidence.
export async function planningProof(core, cited) {
  const result = await core.store.json(cited.result);
  requireThat(result.receipt, 'The cited planning review has no receipt');
  await core.store.json(result.receipt);
  return result;
}

async function failedPlanning(store, hash, reason) {
  try {
    const bytes = await store.localBytes(`.gatereeve-current/objects/${hash.slice(7)}`);
    const report = await store.json({ hash, bytes: bytes.length, format: 'json' });
    if (report.kind === 'planning-review' && report.failedAttempt)
      return report;
  } catch {
    const artifact = /^Planning review (?:repair )?attempt \((design|brief|spec)\) ended without a review record/u.exec(reason)?.[1];
    if (artifact) return { missing: [planningScope(artifact)] };
  }
  return null;
}

// Legacy requests have no explicit start. Reconcile the witnesses to each
// invocation before placing its single attempt at its first journal event.
// A charge alone is evidence of spend, never a general credit against the
// next publication of that document.
const key = event => event.hash ?? event;
const planningCharge = ({ type, payload }) => type === 'ROUND_COUNTED' && !payload.reserved && payload.roundPolicy.scope.startsWith('planning:');
const legacyResult = ({ type, payload }) => type === 'PLANNING_REVIEWED' && payload.roundPolicy && !payload.slot;

const failedObservation = ({ type, payload }) => type === 'OBSERVATION' && payload.kind === 'artifact' && payload.outcome === 'UNAVAILABLE';

export async function planningEvidence(store, events, retained) {
  const evidence = new Map(), starts = new Map();
  // A retry may reuse an operation ID. Each reservation has its own event hash.
  const byHash = new Map(), published = new Set(events.filter(row => row.type === 'PLANNING_REVIEWED').map(row => row.payload.start));
  for (const event of events) {
    const { payload } = event;
    if (event.type === 'PLANNING_REVIEW_STARTED') {
      starts.set(payload.request, event);
      byHash.set(event.hash, event);
    }
    let report;
    if (legacyResult(event)) report = await retained(store, payload.result);
    else if (failedObservation(event))
      report = await failedPlanning(store, payload.links?.[0], payload.reason);
    if (!report) continue;
    const activity = report.activity ? await retained(store, report.activity) : null;
    if (report.reserved) {
      const start = report.start ? byHash.get(report.start) : starts.get(activity?.jobId);
      if (!start || published.has(start.hash)) continue;
      const rejection = await planningRejection(store, start, event, { report, activity }, events[0].payload.featureId);
      if (rejection) evidence.set(key(start), { rejection });
      continue;
    }
    evidence.set(key(event), { report, activity });
  }
  return evidence;
}

function publishedCharge(request, event, evidence) {
  if (!request?.charged) return false;
  // A managed request has an operation identity even when its activity is lost.
  if (request.intent) return request.intent === operationId(event);
  const { activity } = evidence ?? {};
  if (!request.at) return Boolean(evidence?.report.repairOf);
  if (!activity?.startedAt || activity.startedAt > request.at) return false;
  if (activity.retainedAt && activity.retainedAt < request.at) return false;
  return legacyResult(event) || Boolean(activity.output);
}
function operationId(event) {
  return event.type === 'OBSERVATION' ? event.operation?.id.replace(/^activity_/u, '') : event.operation?.id;
}
function initialFailure(ledger, event, report) {
  if (report?.attempt === 'repair') return ledger.failedOperations.get(operationId(event)?.replace(/^repair_/u, ''));
  return ledger.failures.get(report?.repairOf?.hash);
}
function rememberFailure(ledger, event, request) {
  ledger.failures.set(event.payload.links[0], request);
  if (operationId(event)) ledger.failedOperations.set(operationId(event), request);
}
function combineRequest(ledger, request, charge, first) {
  for (const witness of [charge, first]) if (witness && witness !== request) ledger.facts.delete(witness.key);
  ledger.facts.set(request.key, { scope: request.scope, revision: request.revision });
}
function finishRequest(ledger, event, evidence) {
  const { report } = evidence ?? {};
  const { artifact, subject } = legacyResult(event) ? event.payload : report;
  const scope = planningScope(artifact);
  const prior = ledger.active.get(scope);
  const first = initialFailure(ledger, event, report);
  const managed = ledger.intents.get(operationId(event));
  const charge = prior?.revision === subject && publishedCharge(prior, event, evidence) ? prior : null;
  // A successful repair names its initial failed observation. Its own charge
  // and any managed intent belong to that same request.
  const request = managed ?? first ?? charge ?? { key: key(event), scope, revision: subject };
  combineRequest(ledger, request, charge, first);
  if (event.type === 'OBSERVATION') rememberFailure(ledger, event, request);
  if (request === prior || charge) ledger.active.delete(scope);
  ledger.intents.delete(operationId(event));
}
function startRequest(ledger, event) {
  const { payload } = event;
  const { scope, revision } = planningCharge(event) ? payload.roundPolicy
    : { scope: planningScope(payload.artifact), revision: payload.subject };
  const prior = ledger.active.get(scope);
  if (planningCharge(event) && prior?.intent && !prior.charged && prior.revision === revision) {
    prior.charged = true;
    return;
  }
  const request = { key: key(event), scope, revision, at: event.recordedAt, charged: planningCharge(event) };
  if (!request.charged) {
    request.intent = payload.operationId;
    ledger.intents.set(request.intent, request);
  }
  ledger.facts.set(request.key, { scope, revision });
  ledger.active.set(scope, request);
}
function legacyIntent(event, starts) {
  const { type, payload } = event;
  return type === 'WARREN_REVIEW_INTENT' && payload.kind === 'planning-review' && !payload.attempt && !starts.has(payload.operationId);
}
function separateRequests(ledger, decision) {
  const closure = decision.kind === 'review-rounds' && decision.choice !== 'continue';
  if (!closure && !['amend', 'authorize-implementation'].includes(decision.kind)) return;
  for (const map of [ledger.active, ledger.failures, ledger.failedOperations, ledger.intents]) {
    for (const [id, request] of map) if (!closure || decision.reviewScope === request.scope) map.delete(id);
  }
}
export function planningRequests(events, evidence = new Map()) {
  const starts = new Set(), facts = new Map();
  const ledger = { facts, active: new Map(), failures: new Map(), failedOperations: new Map(), intents: new Map() };
  for (const event of events) {
    const { type, payload } = event;
    const proof = evidence.get(key(event));
    if (type === 'PLANNING_REVIEW_STARTED') {
      starts.add(payload.request);
      if (proof?.rejection) facts.set(key(event), proof);
      continue;
    }
    if (type === 'DECIDED') separateRequests(ledger, payload);
    if (proof?.report.missing) facts.set(key(event), proof.report);
    else if (planningCharge(event) || legacyIntent(event, starts)) startRequest(ledger, event);
    else if (legacyResult(event) || proof?.report.failedAttempt) finishRequest(ledger, event, proof);
  }
  return facts;
}

// Only the assessment of the active mandate can supply a planning verdict.
export function mandateVerdict(state, result) {
  const current = state.dials.autonomy.mandate;
  const outcome = result.mandateAssessment?.outcome;
  if (!current || !result.mandate || identity(current) !== identity(result.mandate)) return null;
  return ['PASS', 'FAIL'].includes(outcome) ? outcome : null;
}
