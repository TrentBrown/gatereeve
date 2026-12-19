import { identity, requireThat } from './contracts.js';

export const ratings = ['low','moderate','high','critical'];
const levels = {
  likelihood: ratings.slice(0,3), severity: ['minor','material','severe','critical'],
  reach: ['isolated','limited','broad','system-wide'], recovery: ['easy','coordinated','difficult','impossible'],
  detection: ['immediate','delayed','difficult'],
};
const matrix = [[0,1,1,2],[0,1,2,3],[1,2,3,3]];
const dimensions = Object.keys(levels);
const note = x => typeof x === 'string' && x.trim().length > 0 && x.length <= 1200;
const notes = xs => Array.isArray(xs) && xs.length <= 50 && xs.every(note);
const object = x => x && typeof x === 'object' && !Array.isArray(x);
const unique = xs => new Set(xs).size === xs.length;
const rank = (values, value) => {
  requireThat(values.includes(value), 'Invalid risk dimension');
  return values.indexOf(value);
};
const max = (values, items) => values[Math.max(0,...items.map(item => rank(values,item)))];
const worst = items => max(ratings,items);

export function score(profile, floors = []) {
  for (const key of dimensions) rank(levels[key],profile[key]);
  const severity = max(levels.severity,[profile.severity,...floors]);
  const harm = levels.severity.indexOf(severity);
  const baseline = matrix[levels.likelihood.indexOf(profile.likelihood)][harm];
  const modifiers = harm ? ['reach','recovery','detection'].filter(k => levels[k].indexOf(profile[k]) >= 2) : [];
  const reasons = modifiers.map(key => profile.reasons?.[key]);
  requireThat(reasons.every(note), 'Independent modifier reasons are required');
  const concerns = new Set(reasons.map(x => x.trim().toLowerCase())).size;
  const irreversible = harm > 0 && profile.recovery === 'impossible';
  return { severity, baseline: ratings[baseline], modifiers, concerns, irreversible,
    rating: ratings[Math.min(3,Math.max(irreversible ? 2 : 0, baseline + Math.min(2,concerns)))] };
}

function combine(profiles) {
  const combined = { reasons: {} };
  for (const key of dimensions) {
    combined[key] = max(levels[key],profiles.map(x => x[key]));
    combined.reasons[key] = profiles.find(x => x[key] === combined[key]).reasons?.[key] ?? '';
  }
  return combined;
}

// Proof is a specific passing receipt on this head or a reviewer-verified
// safeguard in a pinned source file. A reduction cannot borrow another axis.
function supported(proof, facts) {
  return object(proof) && proof.verified === true && note(proof.reason) && note(proof.reference)
    && (facts.receipts.includes(proof.reference) || facts.sources.includes(proof.reference));
}
function normalizeProfile(profile, facts) {
  const { inherent, residual, credits = {} } = profile;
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
  const before = score(inherent,facts.policy.floors);
  const after = score(effective,facts.policy.floors);
  return { inherent, residual: effective, before, after, denied };
}
function scenario(row, facts) {
  requireThat(object(row) && note(row.id) && /^[\w.-]{1,80}$/u.test(row.id)
    && [row.trigger,row.cause,row.consumer,row.harm].every(note)
    && notes(row.assumptions) && notes(row.evidence) && row.evidence.length > 0
    && row.evidence.every(ref => facts.sources.includes(ref) || facts.receipts.includes(ref)), 'Ungrounded risk scenario');
  const immediate = normalizeProfile(row.immediate,facts);
  const activation = row.activation ? normalizeProfile(row.activation,facts) : null;
  const separate = Boolean(activation && supported(row.approval,facts) && row.approval.independentlyEnforced === true);
  return { id: row.id, cause: row.cause, immediate, activation, separate, harm: row.harm, consumer: row.consumer };
}

function priorAccount(value, prior) {
  if (!prior.length) return;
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
function riskField(key,value) {
  requireThat(!['__proto__','prototype','constructor','hash','bytes'].includes(key),'Invalid risk field');
  if (typeof value === 'string') requireThat(value.length <= 1200,'Oversized risk text');
  return value;
}

export function parseRisk(raw, facts, prior = []) {
  try {
    requireThat(typeof raw === 'string' && raw.length <= 256000, 'Missing or oversized independent risk assessment');
    const reports = JSON.parse(raw,riskField);
    requireThat(Array.isArray(reports) && reports.length <= 100 && unique(reports.map(r => r.repository)), 'Invalid repository list');
    const value = reports.find(r => r.repository === facts.repository);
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

function evaluateGroup(rows, floors) {
  const scoreExposure = profiles => {
    const before = combine(profiles.map(p => p.inherent)), after = combine(profiles.map(p => p.residual));
    return { before, after,
      inherent: worst([score(before,floors).rating,...profiles.map(p => p.before.rating)]),
      residual: worst([score(after,floors).rating,...profiles.map(p => p.after.rating)]) };
  };
  const immediate = scoreExposure(rows.map(row => row.immediate));
  const activation = rows.some(row => row.activation) ? scoreExposure(rows.map(row => row.activation ?? row.immediate)) : null;
  const separate = Boolean(activation && rows.every(row => row.separate));
  const useActivation = activation && !separate && ratings.indexOf(activation.residual) > ratings.indexOf(immediate.residual);
  return { immediate, activation, separate, ...(useActivation ? activation : immediate) };
}

function reconcile(reports, groups, facts) {
  const pending = new Map(reports.flatMap(r => r.scenarios.map(s => [r.provider+'/'+s.id,s])));
  const result = [];
  for (const group of groups) {
    const { ids, reason } = group;
    requireThat(group.repository === facts.repository && note(reason) && Array.isArray(ids) && ids.length === 2
      && unique(ids.map(id => id.split('/')[0])) && ids.every(id => pending.has(id)), 'Unknown or duplicate risk grouping');
    const rows = ids.map(id => pending.get(id));
    requireThat(rows[0].cause === rows[1].cause && rows[0].consumer === rows[1].consumer && rows[0].harm === rows[1].harm,
      'Only group the same affected consumer and harmful outcome');
    result.push({ ids, reason, ...evaluateGroup(rows,facts.policy.floors) });
    ids.forEach(id => pending.delete(id));
  }
  for (const [id,row] of pending) result.push({ ids: [id], reason: 'Independent scenario', ...evaluateGroup([row],facts.policy.floors) });
  return result;
}

function exclusions(facts,values,pair,disqualifiers) {
  const policy = facts.policy;
  const reasons = new Set(disqualifiers);
  if (!pair) reasons.add('Incomplete independent risk evidence');
  if (!policy.valid) reasons.add('Invalid base risk policy');
  if (policy.hard.length) reasons.add('Mandatory policy or hard path review');
  if (!facts.receipts.length) reasons.add('Missing passing local verification');
  for (const v of values) {
    if (v.confidence !== 'high') reasons.add('Limited confidence');
    if (v.verification === 'weak') reasons.add('Weak verification');
    for (const key of [...v.protectedEffects,...policy.signals.filter(x => !note(v.clearances[x]))]) reasons.add('Protected effect or unresolved signal: '+key);
    if (v.decisions.length) reasons.add('Human decision required');
  }
  return reasons;
}

function visualProof(facts,values,available) {
  const usable = facts.visuals.filter(x => available.includes(x.digest) && x.outcome === 'PASS' && x.approved
    && facts.receipts.includes(x.receipt));
  const paired = v => facts.policy.visuals !== 'paired' || usable.some(b =>
    b.revision === facts.base && b.scenario === v.scenario && b.viewport === v.viewport);
  const heads = usable.filter(v => v.revision === facts.head && paired(v));
  return heads.length > 0 && values.every(view => !view.visible || heads.some(v => view.visuals.includes(v.digest)));
}

function recommend(expertise,residual,reasons) {
  return expertise.length ? 'specialist' : ['high','critical'].includes(residual) ? 'detailed' : reasons.size ? 'standard' : 'expedited';
}

export function assess({ facts, reports, groups = [], disqualifiers = [], available = [] }) {
  const valid = reports.filter(r => r.value);
  const pair = reports.length === 2 && valid.length === 2 && unique(valid.map(r => r.provider));
  const policy = facts.policy;
  const trace = reconcile(reports,groups,facts);
  const values = valid.map(r => r.value);
  const calculated = worst(trace.map(row => row.residual));
  const residual = pair ? worst([calculated,...values.map(v => v.residual)]) : 'unknown';
  const inherent = pair ? worst([...trace.map(row => row.inherent),...values.map(v => v.inherent)]) : 'unknown';
  const expertise = [...new Set([...policy.expertise,...values.flatMap(v => v.expertise)])];
  const reasons = exclusions(facts,values,pair,disqualifiers);
  const visible = values.some(v => v.visible) || policy.visuals !== 'visible';
  if (visible && !visualProof(facts,values,available)) reasons.add('Visual evidence unavailable');
  if (residual !== 'low') reasons.add('Residual risk is '+residual);
  if (expertise.length) reasons.add('Specialist expertise required');
  const recommendation = recommend(expertise,residual,reasons);
  return { version: 1, repository: facts.repository, head: facts.head, policy: policy.digest, inherent, residual, calculated,
    recommendation, expertise, visible, labels: ['risk:'+residual,'review:'+recommendation], disqualifiers: [...reasons],
    disagreement: !pair ? null : values.some(v => v.residual !== calculated)
      || identity(valid[0].scenarios) !== identity(valid[1].scenarios), trace, reports };
}
