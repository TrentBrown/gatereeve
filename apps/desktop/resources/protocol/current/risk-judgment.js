import { requireThat } from './contracts.js';

export const ratings = ['low','moderate','high','critical'];
const levels = {
  likelihood: ratings.slice(0,3), severity: ['minor','material','severe','critical'],
  reach: ['isolated','limited','broad','system-wide'], recovery: ['easy','coordinated','difficult','impossible'],
  detection: ['immediate','delayed','difficult'],
};
const matrix = [[0,1,1,2],[0,1,2,3],[1,2,3,3]];
const dimensions = Object.keys(levels);
export const note = x => typeof x === 'string' && x.trim().length > 0 && x.length <= 1200;
const notes = xs => Array.isArray(xs) && xs.length <= 50 && xs.every(note);
const object = x => x && typeof x === 'object' && !Array.isArray(x);
export const unique = xs => new Set(xs).size === xs.length;
const rank = (values, value) => {
  requireThat(values.includes(value), 'Invalid risk dimension');
  return values.indexOf(value);
};
const max = (values, items) => values[Math.max(0,...items.map(item => rank(values,item)))];
export const worst = items => max(ratings,items);

// Use the same equivalence for selecting explanations and scoring them.
const concernCount = reasons => new Set(reasons.map(value => value.trim().replace(/\s+/gu,' ').toLowerCase())).size;

export function score(profile, floors = []) {
  for (const key of dimensions) rank(levels[key],profile[key]);
  const severity = max(levels.severity,[profile.severity,...floors]);
  const harm = levels.severity.indexOf(severity);
  const baseline = matrix[levels.likelihood.indexOf(profile.likelihood)][harm];
  const modifiers = harm ? ['reach','recovery','detection'].filter(k => levels[k].indexOf(profile[k]) >= 2) : [];
  const reasons = modifiers.map(key => profile.reasons?.[key]);
  requireThat(reasons.every(note), 'Independent modifier reasons are required');
  const concerns = concernCount(reasons);
  const irreversible = harm > 0 && profile.recovery === 'impossible';
  return { severity, baseline: ratings[baseline], modifiers, concerns, irreversible,
    rating: ratings[Math.min(3,Math.max(irreversible ? 2 : 0, baseline + Math.min(2,concerns)))] };
}

// Rank each axis by its maximum. Every active explanation still counts
// toward independence, even if a peer puts the same axis one level higher.
// Pick one reason per axis so duplicate explanations cannot inflate risk.
export function combine(profiles) {
  const combined = {};
  let alternatives = [{}];
  for (const key of dimensions) {
    combined[key] = max(levels[key],profiles.map(x => x[key]));
    if (!['reach','recovery','detection'].includes(key) || levels[key].indexOf(combined[key]) < 2) continue;
    const reasons = profiles.filter(p => levels[key].indexOf(p[key]) >= 2).map(p => p.reasons[key]).sort();
    alternatives = alternatives.flatMap(before => reasons.map(reason => ({ ...before,[key]:reason })));
  }
  const distinct = reasons => concernCount(Object.values(reasons));
  return { ...combined, reasons:alternatives.sort((a,b) => distinct(b)-distinct(a))[0] };
}

// Proof is a specific passing receipt on this head or a reviewer-verified
// safeguard in a pinned source file. A reduction cannot borrow another axis.
function supported(proof, facts) {
  return object(proof) && proof.verified === true && note(proof.reason) && note(proof.reference)
    && (facts.receipts.includes(proof.reference) || facts.sources.includes(proof.reference));
}
function preserveReasons(inherent,effective) {
  for (const key of ['reach','recovery','detection']) {
    const active = side => levels[key].indexOf(side[key]) >= 2;
    // A peer's material harm may activate an otherwise dormant concern.
    for (const side of [inherent,effective]) {
      if (active(side) && !note(side.reasons[key]) && side.severity === 'minor')
        side.reasons[key] = 'Unexplained '+key+' exposure (counted conservatively)';
    }
    // Rewording an unchanged or worsening concern earns no reduction.
    if (active(inherent) && active(effective)) effective.reasons[key] = inherent.reasons[key];
  }
}
function normalizeProfile(profile, facts) {
  const { residual, credits = {} } = profile;
  const inherent = structuredClone(profile.inherent);
  const effective = structuredClone(residual), denied = [];
  for (const side of [inherent,residual]) {
    requireThat(object(side.reasons) && Object.values(side.reasons).every(note), 'Invalid profile reasons');
  }
  requireThat(object(inherent) && object(residual) && object(credits), 'Incomplete profile');
  for (const key of dimensions) {
    if (rank(levels[key], residual[key]) < rank(levels[key], inherent[key]) && !supported(credits[key], facts)) {
      effective[key] = inherent[key];
      effective.reasons = { ...effective.reasons, [key]: inherent.reasons?.[key] ?? '' };
      denied.push(key);
    }
  }
  preserveReasons(inherent,effective);
  const before = score(inherent,facts.policy.floors);
  const after = score(effective,facts.policy.floors);
  return { inherent, residual: effective, before, after, denied };
}
function scenario(row, facts) {
  requireThat(object(row) && note(row.id) && /^[\w.-]{1,80}$/u.test(row.id)
    && [row.trigger,row.cause,row.consumer,row.harm].every(note)
    && notes(row.assumptions) && notes(row.evidence) && row.evidence.length > 0
    && row.evidence.every(ref => facts.sources.includes(ref) || facts.citations?.has(ref) || facts.receipts.includes(ref) || facts.historicalReceipts?.includes(ref)), 'Ungrounded risk scenario');
  const immediate = normalizeProfile(row.immediate,facts);
  requireThat([null,undefined].includes(row.activation) || object(row.activation), 'Invalid activation profile');
  const activation = row.activation ? normalizeProfile(row.activation,facts) : null;
  const separate = Boolean(activation && supported(row.approval,facts) && row.approval.independentlyEnforced === true);
  return { id: row.id, cause: row.cause, immediate, activation, separate, harm: row.harm, consumer: row.consumer };
}

function priorAccount(value, prior) {
  if (!prior.length && !value.previous?.length) return;
  requireThat(Array.isArray(value.previous) && value.previous.length === prior.length
    && unique(value.previous.map(x => x.id)), 'Reassess or explicitly retire each previous scenario');
  for (const old of prior) {
    const row = value.previous.find(x => x.id === old);
    requireThat(row && note(row.reason) && ['confirmed','reassessed','retired'].includes(row.status)
      && value.scenarios.some(x => x.id === old) === (row.status !== 'retired'), 'Incomplete previous scenario disposition');
  }
}

function validateJudgment(value,facts) {
  const { inherent,residual,confidence,verification,visible,protectedEffects,clearances } = value;
  requireThat(ratings.includes(inherent) && ratings.includes(residual) && ['low','moderate','high'].includes(confidence)
    && ['weak','adequate','strong'].includes(verification) && typeof visible === 'boolean'
    && [value.reason,value.focus,value.purpose].every(note) && [protectedEffects,value.decisions,value.expertise,value.dependencies,
      value.sequencing,value.visuals,value.assumptions].every(notes) && object(clearances)
    && protectedEffects.every(key => facts.policy.enabled.includes(key) || key === 'policy')
    && Object.values(clearances).every(note) && value.visuals.every(id => facts.visuals.some(v => v.digest === id)),
  'Invalid or incomplete independent assessment');
}
function validateScenarios({scenarios,none,confidence,inherent,residual,previous = []}) {
  requireThat(Array.isArray(previous) && previous.length <= 50 && previous.every(row => note(row.id)
    && note(row.status) && note(row.reason)), 'Malformed scenario history');
  requireThat(Array.isArray(scenarios) && scenarios.length <= 50 && unique(scenarios.map(x => x.id))
      && (scenarios.length || (note(none) && confidence === 'high' && inherent === 'low' && residual === 'low')),
    'Missing scenarios or high-confidence explanation');
}

// The optional payload is retained as prose and finite scalar attributes.
// Never accept embedded store references or arbitrary structures in it.
function riskField(key,value,clearance) {
  if (clearance && (key === 'hash' || key === 'bytes') && note(value)) return value;
  requireThat(!['__proto__','prototype','constructor','hash','bytes'].includes(key),'Invalid risk field');
  if (typeof value === 'number') requireThat(Number.isFinite(value),'Invalid risk number');
  if (typeof value === 'string') requireThat(value.length <= 1200,'Oversized risk text');
  return value;
}

export function parseRisk(raw, facts, prior = []) {
  try {
    requireThat(typeof raw === 'string' && raw.length <= 256000, 'Missing or oversized independent risk assessment');
    const reports = JSON.parse(raw);
    // Validate a single repository at a time. A peer PR's malformed
    // optional fields have no bearing on this one.

    requireThat(Array.isArray(reports) && reports.length <= 100 && reports.filter(r => r?.repository === facts.repository).length === 1, 'Invalid repository list');
    const value = reports.find(r => r?.repository === facts.repository);
    // Only the selected report's direct clearance map holds category names.
    // Walk the original values so non-finite numbers cannot turn into null.
    JSON.stringify(value,function validate(key,item) {
      return riskField(key,item,this === value.clearances);
    });
    requireThat(value?.version === 1 && value.head === facts.head && value.policy === facts.policy.digest,
      'Missing or stale repository assessment');
    validateJudgment(value,facts);
    validateScenarios(value);
    const { scenarios } = value;
    priorAccount(value,prior);
    return { value, scenarios: scenarios.map(row => scenario(row,facts)) };
  } catch (error) {
    return { error: error instanceof SyntaxError ? 'Malformed risk JSON' : 'Missing or invalid risk evidence', scenarios: [] };
  }
}
