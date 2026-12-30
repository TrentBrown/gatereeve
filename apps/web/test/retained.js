// Core-shaped references, no presentation labels or calculated finding states.
import { evidence } from '../server/evidence.js';
import { roundsFor } from '../server/rounds.js';
import { describe } from '../server/history.js';
import { requestsFor } from '../server/authority.js';
import { goalStatus, decisionsIdentity } from '../../../plugin-src/shared/resources/protocol/current/goal.js';
import { bind } from '../server/binding.js';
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
    classId: 'family-' + k,
    criterion: 'R12',
    blocking: true,
    severity: 'high',
    classStatement: issues[k],
    failureScenario: 'Evidence from reviewer ' + (n + 1),
  }));
  const dispositions = (active[i - 1] || [])
    .filter((k) => match(k) && !active[i].includes(k))
    .map((k) => ({ id: 'shared-' + k, status: 'resolved', evidence: 'Repair verified' }));
  if (i === 1 && n === 1) {
    findings.splice(
      findings.findIndex((f) => f.id === 'shared-0'),
      1,
    );
    dispositions.push({ id: 'shared-0', status: 'present', evidence: 'Confirmed again' });
  }
  return {
    gate: 'review',
    outcome: findings.length || dispositions.some((d) => d.status === 'present') ? 'FAIL' : 'PASS',
    findings,
    dispositions,
  };
}
function scan(i) {
  return {
    gate: 'dependency-scan',
    outcome: i === 4 ? 'FAIL' : 'PASS',
    summary: 'Dependency evidence',
    dependencyScan: {
      scanner: { name: 'example', version: '1.3.2' },
      scannedAt: new Date(i * 3600000).toISOString(),
      preExisting: [
        {
          vulnId: 'BASE-1',
          severity: 'Low',
          package: 'archive',
          versions: [i > 4 ? '2.4.3' : '2.4.0'],
          status: 'baseline',
        },
      ],
      introduced:
        i === 4
          ? [
              {
                vulnId: 'DEMO-37',
                repository: 'Atlas',
                manifest: 'package-lock.json',
                fixedIn: ['2.4.3'],
                severity: 'High',
                package: 'archive',
                versions: ['2.4.0'],
                status: 'new',
              },
            ]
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
    return { hash, bytes: Buffer.byteLength(JSON.stringify(value)) };
  };
  const spec = { hash: 'spec' };
  for (let i = 0; i < count; i++) {
    const candidate = put('candidate' + i, {
      repositories: ['Atlas', 'Relay'].map((alias) => ({ alias, head: revisions[i] })),
      requirements: { 'spec.md': spec },
    });
    const slot = { scope: 'feature-final', round: i + 1, epoch: 0, revision: 'version' + i };
    const round = 'boundary' + i;
    reviewRounds.push({ event: round, at: new Date(i * 3600000).toISOString(), candidate });
    charges.push({ ...slot, event: 'charge' + i, candidate });
    events.push({ type: 'CANDIDATE', hash: 'pin' + i, payload: candidate });
    function job(jobId, provider, result) {
      const input = put('input' + jobId, {
        configuration: { provider, model: 'fixture', reviewerSelection: 'selection' },
        candidate,
        reviewRound: jobId === 'solo' ? null : round,
      });
      jobs[jobId] = {
        input,
        slot,
        jobId,
        gates: [result.gate],
        finished: jobId !== 'running' && jobId !== options.pending,
      };
      events.push({
        hash: 'start' + jobId,
        recordedAt: new Date(i * 3600000 + events.length).toISOString(),
        type: 'JOB_STARTED',
        sequence: events.length + 1,
        payload: { jobId },
      });
      const activity =
        result.gate === 'review'
          ? put('activity-' + jobId, {
              kind: 'review-activity',
              contract: 'review-activity/1',
              jobId,
              provider,
              model: 'fixture',
              input,
              promptBytes: 10,
              eventBytes: 64,
              startedAt: new Date(i * 3600000).toISOString(),
              retainedAt: new Date(i * 3600000 + 30000).toISOString(),
              events: put(
                'stream-' + jobId,
                [
                  { type: 'start', job: jobId },
                  { type: 'tool', command: 'hidden-command-' + jobId },
                ]
                  .map((x) => JSON.stringify(x))
                  .join('\n'),
              ),
            })
          : undefined;
      const ref = put(jobId, { ...result, input, activity });
      if (jobs[jobId].finished)
        events.push({
          hash: 'event' + jobId,
          recordedAt: new Date(i * 3600000 + events.length).toISOString(),
          type: 'JOB_FINISHED',
          sequence: events.length + 1,
          payload: { jobId, results: [ref] },
        });
      return ref;
    }
    job('audit' + i, 'runner', scan(i));
    const receipts = ['Atlas', 'Relay'].map((repository) => {
      const outcome = repository === 'Atlas' && (i === 4 || options.disabled) ? 'FAIL' : 'PASS';
      const stdout = put('health' + repository + i, {
        policy: 'habit/1',
        verdict: outcome,
        groups:
          outcome === 'FAIL'
            ? [
                { file: 'client.js', smell: 'Complexity', base: 9, head: 21 },
                { file: 'main.js', smell: 'Oversized', base: 150, head: 240 },
              ]
            : [],
      });
      return { purpose: 'code-health', outcome, repository, stdout };
    });
    job('verify' + i, 'runner', {
      gate: 'verification',
      outcome: options.disabled && !options.failedParent ? 'PASS' : receipts[0].outcome,
      runner: put('receipt' + i, { receipts }),
      summary: 'Authorization: hidden-trace',
    });
    if (i === 4)
      job('recheck4', 'runner', {
        gate: 'verification',
        outcome: 'PASS',
        runner: put('recheck-runner', {
          receipts: [
            {
              purpose: 'code-health',
              outcome: 'PASS',
              repository: 'Atlas',
              stdout: put('atlas-retested', { policy: 'habit/1', verdict: 'PASS', groups: [] }),
            },
            ...(options.missingRelay
              ? []
              : [
                  {
                    ...receipts[1],
                    stdout: put('relay-retested', { policy: 'habit/1', verdict: 'PASS', groups: [] }),
                  },
                ]),
          ],
        }),
      });
    const outcomes = ['first', 'second'].map((provider, n) => ({
      provider,
      results: [job(provider + i, provider, report(i, n))],
    }));
    if (i === 4)
      outcomes[0].attempts = [
        { results: [job('retry', 'first', { gate: 'review', outcome: 'UNAVAILABLE' })] },
        outcomes[0],
      ];
    if (i === 4) {
      const one = events.findIndex((e) => e.hash === 'eventfirst4');
      const two = events.findIndex((e) => e.hash === 'startsecond4');
      if (one >= 0 && two >= 0) [events[one], events[two]] = [events[two], events[one]];
    }
    if (options.failedRetry && i === count - 1)
      job('failedRetry', 'runner', {
        gate: 'verification',
        outcome: 'FAIL',
        summary: 'broken',
        runner: put('failed-runner', { receipts: [] }),
      });
    if (options.retainedHealth && i === count - 1)
      job('carry', 'runner', {
        gate: 'verification',
        outcome: 'PASS',
        runner: put('carry-runner', {
          receipts: [],
          retainedCodeHealth: {
            verification: objects.get('verify' + i) && {
              hash: 'verify' + i,
              bytes: Buffer.byteLength(JSON.stringify(objects.get('verify' + i))),
            },
          },
        }),
      });
    if (options.running && i === count - 1) job('running', 'runner', { gate: 'verification' });
    if (options.judge && i === count - 1) job('judge', 'runner', { gate: 'judge', outcome: 'FAIL' });
    if (options.solo && i === count - 1) job('solo', 'first', report(2, 0));
    if (!options.pending || i < count - 1)
      boundaryReviewHistory.push({
        round,
        selection: 'selection',
        roundPolicy: slot,
        candidate,
        outcomes,
        at: new Date(i * 3600000 + [12, 16, 14, 19, 18, 15, 13][i] * 60000).toISOString(),
      });
  }
  if (options.recovery) {
    const pair = boundaryReviewHistory.at(-1);
    pair.event = 'publication';
    jobs.retrying = {
      ...jobs['first' + (count - 1)],
      jobId: 'retrying',
      finished: false,
      recovery: { publication: 'publication', provider: 'first' },
    };
    events.push({ type: 'JOB_STARTED', hash: 'recoveryStart', payload: { jobId: 'retrying' } });
  }
  if (options.raised)
    events.push({ type: 'DIAL_SET', payload: { dial: 'rigor', previous: 'light', value: 'full' } });
  if (options.amended) events.push({ type: 'DECIDED', payload: { kind: 'amend' } });
  events.forEach((e, index) => {
    e.sequence = index + 1;
    e.recordedAt = new Date(index * 1000).toISOString();
  });
  objects.delete(options.missing);
  const state = {
    dials: { autonomy: { value: 'goal' } },
    pendingDecisions: [],
    decisions: [],
    optionalGates: options.disabled ? [] : ['code-health'],
    introducedGates: ['dependency-scan'],
    jobs,
    reviewRounds,
    boundaryReviewHistory,
    reviewScopeHistory: [],
    reviewerSelection: {
      event: options.changedSelection ? 'replacement' : 'selection',
      selection: {
        reviewers: ['first', 'second'].map((provider) => ({
          provider,
          model: 'fixture',
          reasoningEffort: 'high',
        })),
      },
    },
    reviewScopes: {
      'feature-final': {
        scope: 'feature-final',
        round: count,
        decisions: [],
        continuations: [],
        revisions: charges,
        amendedAt: options.renewed ? count : undefined,
      },
    },
    candidate: charges.at(-1).candidate,
  };
  const core = {
    store: {
      get: async (ref) =>
        Buffer.from(
          typeof objects.get(ref.hash) === 'string'
            ? objects.get(ref.hash)
            : JSON.stringify(objects.get(ref.hash)),
        ),
      json: async (ref) => {
        if (/^verify\d+$|^recheck4$/.test(ref.hash) && !Number.isInteger(ref.bytes))
          throw Error('Missing length');
        return objects.get(ref.hash);
      },
    },
  };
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
  bind(state, log, records);
  const publication = {
    candidate: state.candidate.hash,
    ownerRepo: 'example/Atlas',
    repository: 'Atlas',
    number: 42,
    head: revisions.at(-1),
    decisions: decisionsIdentity([]),
  };
  state.publications = count === 7 ? [publication] : [];
  state.goalReady = state.publications.at(-1);
  const latest = records.at(-1);
  const allowed =
    !latest.invalidated &&
    latest.lanes.length === 2 &&
    latest.lanes.every((l) => l.status === 'PASS') &&
    latest.checks
      .filter((c) => !c.historical)
      .every((c) => ['PASS', 'Inactive', 'Reused'].includes(c.status));
  const ready = goalStatus(state, [{ name: 'acceptance', allowed }]).terminal === 'ready-pr';
  const requests = requestsFor(state, false, ready);
  return describe({
    ready,
    id: 'atlas',
    run: 'alternate',
    repo: 'Atlas',
    title: 'Retry uploads',
    phase: count === 7 ? 'ACCEPTING' : 'IMPLEMENTING',
    time: new Date().toISOString(),
    next: requests[0]?.text || 'Resolve blockers',
    requests,
    records,
    files,
    log,
    catalog: [],
    links: [],
    progress: [],
  });
}
