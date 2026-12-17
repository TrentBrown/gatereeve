import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { holdingReports, reportStep, reportStatus, REPORT_STATES } from '../../plugin-src/shared/resources/protocol/current/report.js';
import { parseTarget, reportInput } from '../../plugin-src/shared/resources/protocol/current/coordination-state.js';

// Issue #264: report states come from recorded state only, keyed by occurrence.
const C = 'sha256:' + 'c'.repeat(64);
const base = (extra = {}) => ({ candidate: { hash: C }, integrations: {}, outsideMerges: [], phase: 'IMPLEMENTING', park: null, closure: null,
  externalBlocker: null, handBack: null, paused: false, ...extra });
const ev = (type, hash, payload = {}) => ({ type, hash, payload });
const states = rows => rows.map(row => row.state);

test('the target grammar accepts t3 thread IDs and Warren coordinator IDs and refuses everything else', () => {
  assert.deepEqual(parseTarget('t3:mcp:launch:cfb8317a'), { kind: 't3', id: 'mcp:launch:cfb8317a' });
  assert.deepEqual(parseTarget('t3:9b2c1f0e-1d2c-4a0b-8f00-000000000000'), { kind: 't3', id: '9b2c1f0e-1d2c-4a0b-8f00-000000000000' });
  assert.deepEqual(parseTarget('warren:crd_0123456789ab'), { kind: 'warren', id: 'crd_0123456789ab' });
  for (const bad of ['t3:', `t3:${'a'.repeat(201)}`, 't3:has space', 't3:a/b', 'warren:crd_0123456789', 'warren:crd_0123456789il',
    'warren:crd_0123456789AB', 'slack:abc', '', null, 42]) assert.throws(() => parseTarget(bad), /report target is t3:/u, String(bad));
  assert.deepEqual(reportInput({ target: 't3:x', title: 'Thread A' }), { target: 't3:x', title: 'Thread A' });
  for (const title of ['', '   ', 'a'.repeat(121), 'line\nbreak', 'tab\there']) assert.throws(() => reportInput({ target: 't3:x', title }), /1-120 characters/u);
  assert.throws(() => reportInput({ target: 't3:x', extra: 1 }), /only target and an optional title/u);
  assert.throws(() => reportInput({ target: null }), /Only report.target clears/u);
  assert.deepEqual(reportInput({ target: null }, { clearable: true }), { target: null });
  assert.throws(() => reportInput({ target: null, title: 'x' }, { clearable: true }), /cleared target takes no title/u);
  assert.throws(() => reportInput({ title: 'Only a title' }), /A report needs a target/u, 'a title without a target is refused');
  assert.throws(() => reportInput({}, { clearable: true }), /A report needs a target/u, 'report.target without a target or --clear is refused, not a clear');
});

test('each of the seven report states holds from its own recorded state, with the NEEDS the spec names', () => {
  const blocker = { event: 'sha256:blk', number: 7, blocker: 'required review', repository: 'app' };
  const cases = [
    [base({ externalBlocker: blocker }), [], null, 'blocked', 'blocked:sha256:blk', /Resolve the hosting rule/u],
    [base({ handBack: { event: 'sha256:hb', trigger: 'amend', reason: 'scope' } }), [], null, 'blocked', 'blocked:sha256:hb', /A human decision/u],
    [base({ paused: true }), [ev('PAUSED', 'sha256:pause')], null, 'blocked', 'blocked:sha256:pause', /run\.continue/u],
    [base(), [], { step: 'unsupported', label: 'Unsupported mode.' }, 'blocked', `blocked:unsupported:${C}`, /supported candidate|delivery mode supports/u],
    [base(), [], { step: 'ci-failed', label: 'CI failed.' }, 'failed', `failed:${C}`, /^nothing yet: the agent fixes it as a new candidate and runs CI again\.$/u],
    [base({ park: { event: 'sha256:park', blockers: ['Needs a secret.'], record: { question: { question: 'Which secret store?' } } } }), [], null, 'parked', 'parked:sha256:park', /Which secret store\? Then run\.continue/u],
    [base(), [ev('DECISION_PENDING', 'sha256:ask', { asked: true, decision: { kind: 'accept' }, question: 'Accept the candidate?' })], null, 'question', 'question:sha256:ask', /^Accept the candidate\?$/u],
    [base(), [], { step: 'accept', actor: 'human', label: 'Needs acceptance.' }, 'question', `question:accept:${C}`, /The human's accept decision/u],
    [base(), [], { step: 'authorize', actor: 'human', label: 'Authorize.' }, 'ready-pr', `ready-pr:${C}:authorize`, /acceptance and merge authorization/u],
    [base({ integrations: { app: { candidate: { hash: C } } } }), [], null, 'merged', `merged:${C}`, /^nothing: the agent records completion\.$/u],
    [base({ phase: 'COMPLETE' }), [ev('MILESTONE', 'sha256:done', { name: 'completion' })], null, 'done', 'done:sha256:done', /^nothing\.$/u],
    [base({ phase: 'COMPLETE', closure: { event: 'sha256:closed' } }), [], null, 'done', 'done:sha256:closed', /^nothing\.$/u],
  ];
  for (const [state, events, next, expected, key, needs] of cases) {
    const rows = holdingReports({ state, events, next, candidate: { scope: 'FEATURE', repositories: [{ alias: 'app' }] }, goal: null });
    const row = rows.find(item => item.state === expected);
    assert.ok(row, `${expected} holds`);
    assert.equal(row.key, key);
    assert.match(row.needs, needs, `${expected} NEEDS`);
  }
  const goal = { terminal: 'ready-pr', reason: 'PR #9 is ready.', ready: { head: 'f'.repeat(40) } };
  const ready = holdingReports({ state: base(), events: [], next: null, candidate: null, goal });
  assert.deepEqual(ready.map(row => [row.state, row.key, row.needs]), [['ready-pr', `ready-pr:${C}:${'f'.repeat(40)}`, 'The human\'s per-PR merge instruction.']]);
  assert.deepEqual(holdingReports({ state: base(), events: [], next: { step: 'push' }, candidate: null, goal: null }), [], 'no report state holds mid-delivery');
});

test('several holding states are all listed in the stated order, none hiding another, and keys follow occurrences', () => {
  const state = base({ phase: 'COMPLETE', closure: { event: 'sha256:closed' }, integrations: { app: { candidate: { hash: C } } }, park: { event: 'sha256:p1', blockers: ['b'] } });
  const rows = holdingReports({ state, events: [ev('DECISION_PENDING', 'sha256:a1', { asked: true, decision: { kind: 'accept' }, question: 'Q?' })], next: { step: 'ci-failed' },
    candidate: { scope: 'FEATURE', repositories: [{ alias: 'app' }] }, goal: null });
  assert.deepEqual(states(rows), ['failed', 'parked', 'question', 'merged', 'done']);
  assert.deepEqual(REPORT_STATES, ['blocked', 'failed', 'parked', 'question', 'ready-pr', 'merged', 'done']);
  const again = holdingReports({ state, events: [ev('DECISION_PENDING', 'sha256:a1', { asked: true, decision: { kind: 'accept' }, question: 'Q?' })], next: { step: 'ci-failed' },
    candidate: { scope: 'FEATURE', repositories: [{ alias: 'app' }] }, goal: null });
  assert.deepEqual(again.map(row => row.key), rows.map(row => row.key), 'one occurrence keeps its key across reads');
  const later = holdingReports({ state: { ...state, park: { event: 'sha256:p2', blockers: ['b'] } }, events: [], next: null, candidate: null, goal: null });
  assert.equal(later.find(row => row.state === 'parked').key, 'parked:sha256:p2', 'a new park is a new occurrence');
  const answered = holdingReports({ state: base(), next: null, candidate: null, goal: null, events: [
    ev('DECISION_PENDING', 'sha256:a1', { asked: true, decision: { kind: 'accept' }, question: 'Q?' }),
    ev('DECIDED', 'sha256:d1', { kind: 'accept', authority: { kind: 'human-confirmed' } })] });
  assert.deepEqual(answered, [], 'a human decision of the asked kind answers the question');
});

test('combined answers close matching asks and preserve kind, subject, authority and order checks', () => {
  const otherSubject = 'sha256:' + 'd'.repeat(64);
  const ask = (id, kind, subject) => ev('DECISION_PENDING', id, {
    asked: true, decision: { kind, subject }, question: 'Proceed?',
  });
  const answer = (id, kind, authority, actions) => ev('DECIDED', id, {
    kind, subject: C, authority: { kind: authority }, actions,
  });
  const current = events => holdingReports({ state: base(), events, next: null, candidate: null, goal: null }).map(row => row.key);
  const events = [
    ask('primary', 'accept', C),
    ask('action', 'authorize-merge', C),
    ask('unscoped', 'authorize-merge'),
    ask('wrong-subject', 'authorize-merge', otherSubject),
    ask('other-kind', 'approve-design', C),
    ask('evaluator-only', 'authorize-implementation', C),
    answer('evaluator', 'amend', 'autonomous-evaluator', ['authorize-implementation']),
    answer('combined', 'accept', 'human-confirmed', ['authorize-merge']),
    ask('later', 'authorize-merge', C),
  ];
  assert.deepEqual(current(events), ['question:wrong-subject', 'question:other-kind', 'question:evaluator-only', 'question:later']);

  const direct = answer('direct', 'authorize-merge', 'human-confirmed');
  assert.deepEqual(current([...events, direct]), ['question:wrong-subject', 'question:other-kind', 'question:evaluator-only']);
});

test('report text never carries a local path, host name or secret', () => {
  const blockers = ['Log at /Users/someone/work/run.log, ~/notes/x.md and docs/issues/feature/scratchpad.md failed',
    'host playpen.tail1234.ts.net and 100.64.1.7 and https://console.internal.example:8090/runs/1 and api.example.com unreachable',
    'token ghp_' + 'A'.repeat(36) + ' leaked', 'cache.lan and build.internal answered nothing'];
  const rows = holdingReports({ state: base({ park: { event: 'sha256:p', blockers } }), events: [], next: null, candidate: null, goal: null });
  const text = rows[0].summary;
  for (const leaked of ['/Users', '~/notes', 'docs/issues', 'playpen', 'tail1234', '100.64.1.7', 'console.internal', 'api.example.com', 'ghp_', 'cache.lan', 'build.internal'])
    assert.ok(!text.includes(leaked), `${leaked} is replaced`);
  assert.match(text, /<path>/u);
  assert.match(text, /<host>/u);
  assert.match(text, /<url>/u);
  assert.match(text, /\[redacted:/u);
  const withQuestion = holdingReports({ state: base({ park: { event: 'sha256:p', blockers: ['x'], record: { question: { question: 'Is cache.lan up?' } } } }), events: [], next: null, candidate: null, goal: null })[0];
  assert.equal(withQuestion.needs, 'The human\'s answer: Is <host> up? Then run.continue.', 'supplied text is scrubbed, fixed wording such as run.continue is kept');
});

const entry = { adapter: 'adapter.js', cli: 'gatereeve' };
const report = (kind, reports, extra = {}) => ({ target: kind === 't3' ? 't3:thread-1' : 'warren:crd_0123456789ab', kind, id: kind === 't3' ? 'thread-1' : 'crd_0123456789ab', reports, ...extra });
const row = (state, due) => ({ state, key: `${state}:k`, message: `T\nSTATE: ${state}`, due });

test('a due t3 report displaces next, keeping it as then; nothing is displaced without a due report', () => {
  const next = { step: 'publish', label: 'Publish.' };
  const step = reportStep(report('t3', [row('parked', false), row('question', true), row('done', true)]), next, { entry, cwd: '/w' });
  assert.equal(step.step, 'report');
  assert.equal(step.report.key, 'question:k');
  assert.equal(step.report.threadId, 'thread-1');
  assert.equal(step.report.action, 'send');
  assert.deepEqual(step.input, { key: 'question:k' });
  assert.match(step.command, /gatereeve report record --key 'question:k'/u);
  assert.deepEqual(step.then, next);
  assert.equal(reportStep(report('t3', [row('parked', false)]), next, { entry, cwd: '/w' }), next);
  assert.equal(reportStep(null, next, { entry, cwd: '/w' }), next);
});

test('a warren report only confirms: held or not held rides on next, and a bound run Warren does not hold stops for the human', () => {
  const next = { step: 'publish', label: 'Publish.' };
  const held = reportStep(report('warren', [row('parked', false)], { held: true, bound: true, reason: 'held' }), next, { entry, cwd: '/w' });
  assert.equal(held.step, 'publish');
  assert.deepEqual(held.report, { state: 'parked', key: 'parked:k', target: 'warren:crd_0123456789ab', message: 'T\nSTATE: parked', held: true, reason: 'held', action: 'none' });
  const unbound = reportStep(report('warren', [row('parked', false)], { held: false, bound: false, reason: 'before dispatch' }), next, { entry, cwd: '/w' });
  assert.equal(unbound.step, 'publish');
  assert.equal(unbound.report.held, false);
  assert.equal(unbound.report.action, 'none');
  const mismatched = reportStep(report('warren', [row('parked', false)], { held: false, bound: true, reason: 'other coordinator' }), next, { entry, cwd: '/w' });
  assert.equal(mismatched.step, 'report');
  assert.equal(mismatched.actor, 'human');
  assert.equal(mismatched.report.action, 'stop');
  assert.deepEqual(mismatched.then, next);
  assert.equal(reportStep(report('warren', [], { held: true, bound: true }), next, { entry, cwd: '/w' }), next);
});

test('each state stops holding when its condition ends: a continued park, a merged PR, recorded completion', () => {
  const candidate = { scope: 'FEATURE', repositories: [{ alias: 'app' }] };
  const goal = { terminal: 'ready-pr', reason: 'ready', ready: { head: 'f'.repeat(40) } };
  assert.deepEqual(states(holdingReports({ state: base({ park: null }), events: [], next: null, candidate, goal: null })), [], 'a continued park no longer holds');
  assert.deepEqual(states(holdingReports({ state: base(), events: [], next: null, candidate, goal })), ['ready-pr']);
  const merged = base({ integrations: { app: { candidate: { hash: C } } } });
  assert.deepEqual(states(holdingReports({ state: merged, events: [], next: null, candidate, goal })), ['merged'], 'ready-pr ends once the PR merges');
  const complete = { ...merged, phase: 'COMPLETE' };
  assert.deepEqual(states(holdingReports({ state: complete, events: [ev('MILESTONE', 'sha256:done', { name: 'completion' })], next: null, candidate, goal })), ['done'],
    'merged ends once completion is recorded');
  const closed = { ...merged, phase: 'COMPLETE', closure: { event: 'sha256:closed' } };
  assert.deepEqual(states(holdingReports({ state: closed, events: [], next: null, candidate, goal })), ['merged', 'done'], 'an outside-merge closure still reports merged');
  assert.deepEqual(states(holdingReports({ state: base({ externalBlocker: null, handBack: null, paused: false }), events: [], next: { step: 'push' }, candidate, goal: null })), []);
});

test('the full message of each state has the five parts: title, STATE, summary, NEEDS and the PR line', async () => {
  const head = 'f'.repeat(40);
  const published = { publicationHistory: [{ candidate: C, repository: 'app', number: 9, head }] };
  const core = url => ({ context: { repositories: [{ alias: 'app', path: '/repo', remote: 'origin' }] }, runtime: { git: async () => `${url}\n` } });
  const report = { report: { target: 't3:thread-1', title: 'Worker A' }, reports: [], warren: null, featureId: 'feature' };
  const candidate = { scope: 'FEATURE', repositories: [{ alias: 'app' }] };
  const cases = [
    [base({ externalBlocker: { event: 'sha256:blk', number: 9, blocker: 'required review', repository: 'app' } }), [], null, null, 'blocked',
      'PR #9 is blocked by a hosting rule (required review).', 'Resolve the hosting rule on GitHub; the agent then runs merge.execute again.'],
    [base(), [], { step: 'ci-failed' }, null, 'failed', 'Hosted CI failed on the exact candidate head.', 'nothing yet: the agent fixes it as a new candidate and runs CI again.'],
    [base({ park: { event: 'sha256:p', blockers: ['Needs a secret.'], record: { question: { question: 'Which store?' } } } }), [], null, null, 'parked',
      'Parked: Needs a secret.', 'The human\'s answer: Which store? Then run.continue.'],
    [base(), [ev('DECISION_PENDING', 'sha256:a', { asked: true, decision: { kind: 'accept' }, question: 'Accept it?' })], null, null, 'question', 'Waiting for the human on accept.', 'Accept it?'],
    [base(), [], null, { terminal: 'ready-pr', reason: 'PR #9 is ready.', ready: { head } }, 'ready-pr', 'PR #9 is ready.', 'The human\'s per-PR merge instruction.'],
    [base({ integrations: { app: { candidate: { hash: C } } } }), [], null, null, 'merged', 'Every repository of the final candidate is merged.', 'nothing: the agent records completion.'],
    [base({ phase: 'COMPLETE', integrations: { app: { candidate: { hash: C } } } }), [ev('MILESTONE', 'sha256:done', { name: 'completion' })], null, null, 'done', 'Completion is recorded.', 'nothing.'],
  ];
  for (const [state, events, next, goal, expected, summary, needs] of cases) {
    const status = await reportStatus(core('git@github.com:fixture/project.git'), { ...state, ...report, ...published }, { events, next, candidate, goal });
    const row = status.reports.find(item => item.state === expected);
    assert.equal(row.message, `Worker A\nSTATE: ${expected}\n${summary}\nNEEDS: ${needs}\nPR: https://github.com/fixture/project/pull/9 head ${head}`, expected);
  }
  const none = await reportStatus(core('git@github.com:fixture/project.git'), { ...base({ park: { event: 'sha256:p', blockers: ['b'] } }), ...report }, { events: [], next: null, candidate: null, goal: null });
  assert.match(none.reports[0].message, /\nPR: none recorded$/u);
});

test('the PR line recognizes every GitHub remote form and names a non-GitHub remote by number', async () => {
  const head = 'f'.repeat(40);
  const state = { ...base({ park: { event: 'sha256:p', blockers: ['b'] } }), report: { target: 't3:thread-1' }, reports: [], warren: null, featureId: 'feature',
    publicationHistory: [{ candidate: C, repository: 'app', number: 9, head }] };
  const line = async url => (await reportStatus({ context: { repositories: [{ alias: 'app', path: '/repo', remote: 'origin' }] }, runtime: { git: async () => `${url}\n` } },
    state, { events: [], next: null, candidate: null, goal: null })).reports[0].message.split('\n').at(-1);
  for (const url of ['git@github.com:fixture/project.git', 'git@github.com:fixture/project', 'https://github.com/fixture/project.git', 'https://github.com/fixture/project',
    'ssh://git@github.com/fixture/project.git', 'ssh://github.com/fixture/project', 'https://github.com/fixture/project/',
    'ssh://git@github.com:22/fixture/project.git', 'ssh://git@ssh.github.com:443/fixture/project.git', 'git@ssh.github.com:fixture/project.git'])
    assert.equal(await line(url), `PR: https://github.com/fixture/project/pull/9 head ${head}`, url);
  assert.equal(await line('https://git.example.test/fixture/project.git'), `PR: #9 (no GitHub remote) head ${head}`);
  assert.equal(await line('git@gitlab.com:fixture/project.git'), `PR: #9 (no GitHub remote) head ${head}`);
  assert.equal(await line('ssh://git@github.com.evil.test/fixture/project.git'), `PR: #9 (no GitHub remote) head ${head}`, 'a look-alike host is not GitHub');
});
