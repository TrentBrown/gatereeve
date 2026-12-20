import { identity, requireThat } from './contracts.js';
import { combine, note, ratings, score, unique, worst } from './risk-judgment.js';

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

function completeComparisons(facts,usable) {
  return facts.visuals.every(v => usable.includes(v) && usable.some(other =>
    other.revision === (v.revision === facts.head ? facts.base : facts.head) &&
    other.scenario === v.scenario && other.viewport === v.viewport));
}

function visualProof(facts,values,available) {
  const usable = facts.visuals.filter(x => available.includes(x.digest) && x.outcome === 'PASS' && x.approved
    && facts.receipts.includes(x.receipt));
  const heads = usable.filter(v => v.revision === facts.head);
  if (!heads.length || facts.withheld) return false;
  if (facts.policy.visuals === 'paired' && !completeComparisons(facts,usable)) return false;
  return values.every(view => !view.visible || (heads.some(v => view.visuals.includes(v.digest)) &&
    view.visuals.every(id => usable.some(v => v.digest === id))));
}

function recommend(expertise,residual,reasons) {
  return expertise.length ? 'specialist' : ['high','critical'].includes(residual) ? 'detailed' : reasons.size ? 'standard' : 'expedited';
}

// Distinct causes can produce identical harm to the same consumer.
const failureKey = s => identity([s.cause,s.consumer,s.harm].map(text=>text.trim().replace(/\s+/gu,' ')));
function judgmentIdentity({value,scenarios,provider},groups) {
  const profile = p => p && [p.before.rating,p.after.rating,...['likelihood','severity','reach','recovery','detection']
    .map(key => [p.inherent[key],p.residual[key]])];
  const failures = scenarios.map(s => {
    const group = groups.findIndex(g => g.ids.includes(provider+'/'+s.id));
    const match = group >= 0 ? group : failureKey(s);
    return identity([match,profile(s.immediate),profile(s.activation),s.separate]);
  }).sort();
  return identity([value.inherent,value.residual,failures]);
}

function scenarioRating(trace,pair) {
  if (trace.length) return worst(trace.map(row => row.residual));
  // Only a validated pair can affirm that there are no scenarios.
  return pair ? 'low' : 'unknown';
}

export function assess({ facts, reports, groups = [], disqualifiers = [], available = [] }) {
  const valid = reports.filter(r => r.value);
  const pair = reports.length === 2 && valid.length === 2 && unique(valid.map(r => r.provider));
  const policy = facts.policy;
  const trace = reconcile(reports,groups,facts);
  const values = valid.map(r => r.value);
  const calculated = scenarioRating(trace,pair);
  const residual = pair ? worst([calculated,...values.map(v => v.residual)]) : 'unknown';
  const inherent = pair ? worst([...trace.map(row => row.inherent),...values.map(v => v.inherent)]) : 'unknown';
  const expertise = [...new Set([...policy.expertise,...values.flatMap(v => v.expertise)])];
  const reasons = exclusions(facts,values,pair,disqualifiers);
  const visible = values.some(v => v.visible) || policy.visuals === 'always';
  if (visible && !visualProof(facts,values,available)) reasons.add('Visual evidence unavailable');
  if (residual !== 'low') reasons.add('Residual risk is '+residual);
  if (expertise.length) reasons.add('Specialist expertise required');
  const recommendation = recommend(expertise,residual,reasons);
  return { version: 1, repository: facts.repository, head: facts.head, policy: policy.digest, inherent, residual, calculated,
    recommendation, expertise, visible, labels: ['risk:'+residual,'review:'+recommendation], disqualifiers: [...reasons],
    disagreement: !pair ? null : judgmentIdentity(valid[0],groups) !== judgmentIdentity(valid[1],groups), trace, reports };
}
