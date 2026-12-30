import { qualifyingDecisions } from '../../../plugin-src/shared/resources/protocol/current/authorization.js';
import { catalogFor } from '../../../plugin-src/shared/resources/protocol/current/observer.js';
import { attentionFor } from '../../../plugin-src/shared/resources/protocol/current/observer-attention.js';
export {
  isReady,
  withFollowUps,
} from '../../../plugin-src/shared/resources/protocol/current/observer-attention.js';
import { safe } from './evidence.js';

export function attention(s, options) {
  const { requests, incomplete } = attentionFor(s, options);
  return { requests: requests.map((r) => ({ ...r, text: safe(r.text) })), incomplete };
}
export function requestsFor(s, merged = false, ready = false, budget, events = []) {
  return attention(s, { merged, ready, budget, events }).requests;
}
function releases(s, candidate, results) {
  const report = [...results.values()].findLast(
    (row) => row.gate === 'release' && row.candidate === s.candidate?.hash,
  );
  return (candidate?.repositories || []).map(({ alias }) => {
    const row = s.integrations[alias];
    const evidence = report?.observations?.find((o) => o.repository === alias);
    const policy = row?.releasePolicy || evidence?.policy;
    return [
      safe(alias),
      safe(policy?.mode) || 'Release policy unknown',
      safe(evidence?.outcome) || 'No retained release outcome',
    ].join(' · ');
  });
}
export async function handoffFor(core, s, candidate, { merge, ready, live, results }) {
  const grants =
    live && candidate
      ? await qualifyingDecisions(core, s, 'authorize-merge', s.candidate.hash, candidate).catch(() => [])
      : [];
  const obligations = catalogFor(s)
    .filter((g) => ['finalization', 'release', 'retention'].includes(g.name))
    .map((g) => g.name + ' · ' + g.status);
  return [
    ready ? 'Independent review published and qualified' : 'Readiness unconfirmed',
    grants.length ? 'Merge authority recorded' : 'No confirmed current merge authority',
    merge
      ? s.closure
        ? 'Merged outside GateReeve'
        : 'Final integration observed'
      : 'Final merge unconfirmed',
    ...obligations,
    ...releases(s, candidate, results),
    s.phase === 'COMPLETE' ? 'Recorded closure' : 'Closure pending',
  ];
}
