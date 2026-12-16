import { contentIdentity } from './evidence.js';
import { latestImplementation } from './contracts.js';
import { boundaryScope, planningScope, recordAttempt, recordContinuation, scheduledRound, scopeEpoch } from './round-policy.js';
import { countedMerge, deliveryMerged, outsideMerges } from './outside-merge.js';

// Old job starts only linked their review slot via the immutable input.
// Read it without changing the historical event, hash or retained report.
async function retained(store, ref) {
  try { return await store.json(ref); } catch { return null; }
}
async function failedPlanning(store, hash, reason) {
  try {
    const bytes = await store.localBytes(`.gatereeve-current/objects/${hash.slice(7)}`);
    const report = await store.json({ hash, bytes: bytes.length, format: 'json' });
    if (report.kind === 'planning-review' && report.failedAttempt && !report.reserved)
      return report;
  } catch {
    const artifact = /^Planning review (?:repair )?attempt \((design|brief|spec)\) ended without a review record/u.exec(reason)?.[1];
    if (artifact) return { missing: [planningScope(artifact)] };
  }
  return null;
}
async function delivery(store, ref) {
  const pinned = await retained(store, ref);
  return { scope: pinned?.scope, repositories: pinned?.repositories?.map(repo => repo.alias) ?? [] };
}
async function legacyJob(store, value, candidate) {
  const input = await retained(store, value.input);
  if (input?.roundPolicy) return input.roundPolicy;
  if (input?.configuration?.reviewerSelection) return null; // A tagged start before round-policy/1.
  const pinned = await retained(store, input?.candidate ?? candidate);
  if (input && pinned?.scope) {
    try { return { scope: boundaryScope(pinned), revision: contentIdentity(pinned) }; }
    catch { /* An incomplete candidate cannot safely identify the slot. */ }
  }
  return { missing: pinned?.scope ? [boundaryScope(pinned)] : ['slice', 'feature-final'] };
}

// Legacy requests have no explicit start. Reconcile the witnesses to each
// invocation before placing its single attempt at its first journal event.
// A charge alone is evidence of spend, never a general credit against the
// next publication of that document.
const key = event => event.hash ?? event;
const planningCharge = ({ type, payload }) => type === 'ROUND_COUNTED' && !payload.reserved && payload.roundPolicy.scope.startsWith('planning:');
const legacyResult = ({ type, payload }) => type === 'PLANNING_REVIEWED' && payload.roundPolicy && !payload.slot;

async function planningEvidence(store, events) {
  const evidence = new Map();
  for (const event of events) {
    const { payload } = event;
    let report;
    if (legacyResult(event)) report = await retained(store, payload.result);
    else if (event.type === 'OBSERVATION' && payload.kind === 'artifact' && payload.outcome === 'UNAVAILABLE')
      report = await failedPlanning(store, payload.links?.[0], payload.reason);
    if (!report) continue;
    const activity = report.activity ? await retained(store, report.activity) : null;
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
    if (type === 'PLANNING_REVIEW_STARTED') starts.add(payload.request);
    if (type === 'DECIDED') separateRequests(ledger, payload);
    if (proof?.report.missing) facts.set(key(event), proof.report);
    else if (planningCharge(event) || legacyIntent(event, starts)) startRequest(ledger, event);
    else if (legacyResult(event) || proof?.report.failedAttempt) finishRequest(ledger, event, proof);
  }
  return facts;
}
export async function retainedRounds(store, events) {
  const facts = planningRequests(events, await planningEvidence(store, events));
  let candidate = null;
  for (const { type, payload, hash } of events) {
    if (type === 'CANDIDATE') candidate = payload;
    if (type === 'JOB_STARTED' && !payload.slot && payload.gates.includes('review'))
      facts.set(hash, await legacyJob(store, payload, candidate));
    if (type === 'INTEGRATED' && !payload.scope)
      facts.set(hash, await delivery(store, payload.candidate));
  }
  return facts;
}

// A legacy amendment incremented the epoch without an explicit split. Map
// only those recorded decisions to their cumulative rounds. A mapped grant
// qualifies already counted results only, never a future start.
export function noteAmendment(state, value) {
  if (value.authority?.kind !== 'human-confirmed') return;
  const previous = latestImplementation(state);
  const changedBrief = value.kind === 'authorize-implementation' && state.dials.rigor.value === 'light'
    && previous && previous.subject !== value.subject;
  if (value.kind !== 'amend' && !changedBrief) return;
  for (const scope of Object.keys(state.reviewScopes)) {
    const entry = state.reviewScopes[scope];
    if (entry.amendedAt === entry.round) continue;
    entry.amendedAt = entry.round;
    const shifts = state.amendmentEpochs ??= {};
    shifts[scope] = (shifts[scope] ?? 0) + 1;
  }
}
export function projectContinuation(state, value, event) {
  const scope = value.reviewScope, epoch = scopeEpoch(state, scope);
  if (value.epoch === epoch) return recordContinuation(state, value, event);
  if (value.epoch !== epoch + (state.amendmentEpochs?.[scope] ?? 0)) return;
  const round = scheduledRound(state, scope, value.revision);
  if (round) recordContinuation(state, { ...value, historicalRound: value.round, round, epoch }, event);
}

// Replay pre-cutoff attempts at their original journal position. Earlier
// versions restarted numbering after amendments. Placement follows cumulative
// counted revisions and only actual closures change the scope instance.
export function legacySlot(state, slot) {
  if (!slot) return null;
  const { scope, revision } = slot;
  const entry = state.reviewScopes[scope];
  const round = entry && entry.amendedAt === entry.round ? entry.round + 1 : scheduledRound(state, scope, revision) ?? 1;
  return { scope, revision, epoch: scopeEpoch(state, scope), round };
}
export function projectGap(state, gaps) {
  for (const scope of gaps) {
    (state.reviewAttempts ??= {})[scope] ??= {};
    (state.unplacedReviews ??= {})[scope] = true;
  }
}
export function projectPlanningRequest(state, slot) {
  if (slot?.missing) projectGap(state, slot.missing);
  else if (slot) recordAttempt(state, legacySlot(state, slot));
}
export function projectStart(state, event, retainedSlot) {
  const value = event.payload;
  const gaps = retainedSlot?.missing;
  if (gaps) {
    projectGap(state, gaps);
    const epochs = Object.fromEntries(gaps.map(scope => [scope, scopeEpoch(state, scope)]));
    state.jobs[value.jobId] = { ...value, gaps: epochs, sequence: event.sequence, finished: false };
    return;
  }
  const slot = value.slot ?? legacySlot(state, retainedSlot);
  if (slot) recordAttempt(state, slot);
  state.jobs[value.jobId] = { ...value, ...(slot ? { slot } : {}), sequence: event.sequence, finished: false };
}
export function sliceIntegrated(state, delivery) {
  if (delivery?.scope !== 'SLICE') return false;
  const { repositories } = delivery;
  if (outsideMerges(state).length) return deliveryMerged(state);
  return repositories?.length && repositories.every(alias => countedMerge(state, alias));
}

// Closed reviews remain in finding history. They cannot supply a qualifying
// verdict, a reusable answer or the initial pair for a redesigned scope.
export function openEvidence(state, scope, key) {
  const closed = state.reviewScopeHistory?.findLast(entry => entry.scope === scope)?.closed;
  return state[key].slice(closed?.[key] ?? 0);
}
