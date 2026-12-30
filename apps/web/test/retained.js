// Core-shaped references, no presentation labels or calculated finding states.
import { evidence } from '../server/evidence.js';
import { roundsFor } from '../server/rounds.js';
import { describe } from '../server/history.js';
const issues = [
  'Duplicate chunk',
  'Cancel ignored',
  'Overwrite a newer file',
  'Stale checkpoint',
  'Wrong byte count',
  'Missing retry limit',
  'Empty upload',
  'Expired link',
];
const active = [[0, 2, 3, 4, 5, 6], [0, 2, 3, 4], [0, 2], [2, 3], [0, 1, 2], [1], []];
const revisions = ['67ba09c', 'a31e7bc', 'fd913c2', '6f57dc6', '81b3a75', '13b4c1a', 'ce68e20'];
function report(i, n) {
  const match = (k) => k === 0 || k % 2 === n;
  const findings = active[i].filter(match).map((k) => ({
    id: 'shared-' + k,
    criterion: 'R12',
    blocking: true,
    severity: 'high',
    classStatement: issues[k],
    failureScenario: 'Evidence from reviewer ' + (n + 1),
  }));
  const dispositions = (active[i - 1] || [])
    .filter((k) => match(k) && !active[i].includes(k))
    .map((k) => ({ id: 'shared-' + k, status: 'resolved', evidence: 'Repair verified' }));
  return { gate: 'review', outcome: findings.length ? 'FAIL' : 'PASS', findings, dispositions };
}
function scan(i) {
  return {
    gate: 'dependency-scan',
    outcome: i === 4 ? 'FAIL' : 'PASS',
    summary: i === 5 ? 'Upgrade to 2.4.3 verified' : 'Dependency evidence',
    dependencyScan: {
      scanner: { name: 'example' },
      introduced:
        i === 4
          ? [{ vulnId: 'DEMO-37', severity: 'High', package: 'archive', versions: ['2.4.0'], status: 'new' }]
          : [],
      reusedFrom: i === 6 ? { result: { hash: 'audit5' } } : null,
    },
  };
}
export async function retained(count, options = {}) {
  const objects = new Map(),
    events = [],
    jobs = {},
    reviewRounds = [],
    boundaryReviewHistory = [],
    charges = [];
  const put = (hash, value) => {
    objects.set(hash, value);
    return { hash };
  };
  const spec = { hash: 'spec' };
  for (let i = 0; i < count; i++) {
    const candidate = put('candidate' + i, {
      repositories: [{ head: revisions[i] }],
      requirements: { 'spec.md': spec },
    });
    const slot = { scope: 'feature-final', round: i + 1, epoch: 0, revision: 'version' + i };
    const round = 'boundary' + i;
    reviewRounds.push({ event: round, at: new Date(i * 3600000).toISOString(), candidate });
    charges.push({ ...slot, event: 'charge' + i, candidate });
    function job(jobId, provider, result) {
      const input = put('input' + jobId, { configuration: { provider }, candidate, reviewRound: round });
      jobs[jobId] = { input, slot, jobId, gates: [result.gate], finished: jobId !== options.pending };
      const ref = put(jobId, { ...result, input });
      if (jobs[jobId].finished)
        events.push({
          type: 'JOB_FINISHED',
          sequence: events.length + 1,
          payload: { jobId, results: [ref] },
        });
      return ref;
    }
    job('audit' + i, 'runner', scan(i));
    const outcomes = ['first', 'second'].map((provider, n) => ({
      provider,
      results: [job(provider + i, provider, report(i, n))],
    }));
    if (i === 4)
      outcomes[0].attempts = [
        { results: [job('retry', 'first', { gate: 'review', outcome: 'UNAVAILABLE' })] },
        outcomes[0],
      ];
    if (!options.pending || i < count - 1)
      boundaryReviewHistory.push({
        round,
        roundPolicy: slot,
        candidate,
        outcomes,
        at: new Date(i * 3600000 + 60000).toISOString(),
      });
  }
  objects.delete(options.missing);
  const state = {
    jobs,
    reviewRounds,
    boundaryReviewHistory,
    reviewScopeHistory: [],
    reviewScopes: { a: { scope: 'feature-final', revisions: charges } },
    candidate: charges.at(-1).candidate,
  };
  const core = { store: { json: async (ref) => objects.get(ref.hash) } };
  const files = [
    {
      name: 'spec.md',
      label: 'Approved',
      id: 'approved',
      hash: spec.hash,
      body: '# Retry\n\n| Row | Rule |\n| --- | --- |\n| R120 | Another |\n| R12 | No repeat chunks |',
    },
  ];
  const { results, log } = await evidence(core, state, events, true);
  const records = await roundsFor(core, state, results, files, events);
  return describe({
    id: 'atlas',
    run: 'alternate',
    repo: 'Atlas',
    title: 'Retry uploads',
    phase: count === 7 ? 'ACCEPTING' : 'IMPLEMENTING',
    time: new Date().toISOString(),
    requests: [],
    records,
    files,
    log,
    catalog: [],
    links: [],
    progress: [],
  });
}
