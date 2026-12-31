import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir, symlink, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { resolveWorkflowContext } from '../../plugin-src/shared/resources/protocol/context.js';
import {
  comparisonKey,
  PASSIVE_READER,
} from '../../plugin-src/shared/resources/protocol/current/runner-profile.js';
import { agentDecisions } from '../../plugin-src/shared/resources/protocol/current/goal.js';
import {
  CurrentCore,
  project,
  specificationAuthorized,
} from '../../plugin-src/shared/resources/protocol/current/core.js';
import { observer, requestsFor } from '../../apps/web/server/observe.js';
import {
  finalMerge,
  catalogFor,
  transitionView,
} from '../../plugin-src/shared/resources/protocol/current/observer.js';
import { DATABASE_NAME } from '../../plugin-src/shared/resources/protocol/current/workflow-database.js';
import { CONTRACT } from '../../plugin-src/shared/resources/protocol/current/contracts.js';

test('observer reads a local Core store, preserves approved bytes and follows retained history', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'observer-core-'));
  const prev = process.env.GATEREEVE_RUN_STORE_ROOT;
  process.env.GATEREEVE_RUN_STORE_ROOT = join(temp, 'stores');
  t.after(async () => {
    if (prev) process.env.GATEREEVE_RUN_STORE_ROOT = prev;
    else delete process.env.GATEREEVE_RUN_STORE_ROOT;
    await rm(temp, { recursive: true, force: true });
  });
  const repo = join(temp, 'repo'),
    home = join(repo, 'docs/issues/observer');
  await mkdir(home, { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: repo });
  git('init', '-q', '-b', 'observer');
  git(
    '-c',
    'commit.gpgsign=false',
    '-c',
    'user.name=Joe',
    '-c',
    'user.email=test@example.com',
    'commit',
    '--allow-empty',
    '-qm',
    'base',
  );
  const context = await resolveWorkflowContext({ cwd: repo });
  const core = await CurrentCore.at(context);
  const call = (operation, input, operationId) => core.execute({ operation, input, operationId });
  await call('run.start', { runId: 'unit', implementers: ['local'], optionalGates: [] }, 'unit-start');
  await writeFile(join(home, 'design.md'), '# Original');
  await writeFile(join(home, 'interview.md'), '# Interview');
  const d = await core.store.capture('design.md');
  await call(
    'human.decide',
    {
      kind: 'approve-design',
      authority: { kind: 'human-confirmed', instruction: 'yes', context: 'fixture' },
      subject: d.hash,
      reason: 'ok',
      consequences: 'spec',
    },
    'unit-design',
  );
  await writeFile(join(home, 'design.md'), '# Changed');
  await symlink(join(home, 'design.md'), join(home, 'issues.md'));
  const observe = observer([repo]);
  const before = await core.state();
  const names = await readdir(core.store.area);
  const passive = await CurrentCore.at({ ...context, [PASSIVE_READER]: true }, {}, { mode: 'read' });
  await assert.rejects(comparisonKey(passive.context), /passive observation/);
  await symlink(join(home, 'design.md'), join(home, 'scratchpad.md'));
  await assert.rejects(agentDecisions(home, before.state, true), /unavailable/);
  replay(before.events);
  everyEdge(before.events);
  const first = await observe();
  assert.deepEqual(first.problems, []);
  assert.equal(first.projects.length, 1);
  const id = first.projects[0].id;
  assert.equal(first.projects[0].files, undefined);
  const { detail } = await observe(id);
  assert.ok(detail);
  assert.equal(detail.phase, 'SPECIFYING');
  assert.equal(detail.files.find((f) => f.label === 'approve-design').body, '# Original');
  assert.equal(detail.files.find((f) => f.label === 'Working' && f.name === 'design.md').body, '# Changed');
  assert.ok(!detail.files.some((f) => f.name === 'issues.md' && f.body));
  assert.equal(detail.model.version, CONTRACT);
  assert.deepEqual(detail.model.path, ['DESIGNING', 'SPECIFYING']);
  assert.deepEqual((await core.state()).events, before.events);
  assert.deepEqual(await readdir(core.store.area), names);
  assert.equal(await readFile(join(home, 'design.md'), 'utf8'), '# Changed');
  const ref = detail.files.find((f) => f.label === 'approve-design');
  const object = join(core.store.area, 'objects', ref.hash.slice(7));
  await rename(object, join(temp, 'withheld'));
  const missing = await observe(id);
  assert.equal(missing.detail.files.find((f) => f.id === ref.id).body, null);
  await rename(join(temp, 'withheld'), object);
  await rename(repo, join(temp, 'removed'));
  const archived = await observe(id);
  assert.ok(archived.detail?.files.some((f) => f.body === '# Original'));
  assert.ok(!archived.detail.files.some((f) => f.label === 'Working'));
});
test('current final delivery only, partial and superseded merges cannot close an effort', () => {
  const state = { candidate: { hash: 'c' }, integrations: { a: { candidate: { hash: 'c' } } } };
  const candidate = { scope: 'FEATURE', repositories: [{ alias: 'a' }, { alias: 'b' }] };
  assert.equal(finalMerge(state, candidate), null);
  state.integrations.b = { candidate: { hash: 'old' } };
  assert.equal(finalMerge(state, candidate), null);
  state.integrations.b.candidate.hash = 'c';
  assert.equal(finalMerge(state, candidate), null);
  for (const row of Object.values(state.integrations)) row.hostedChecks = {};

  assert.equal(finalMerge(state, candidate), 'c');
  assert.equal(finalMerge(state, { ...candidate, scope: 'SLICE' }), null);
  state.closure = { kind: 'outside-merge', event: 'closure' };
  state.outsideMerges = [{ repository: 'a', candidate: state.candidate, candidateHead: 'unrelated' }];
  assert.equal(finalMerge(state, candidate), null);
  state.outsideMerges[0].candidateHead = 'contains';
  assert.equal(finalMerge(state, candidate), 'c');
});
test('a pending operation differs from an asked question and a superseded decision', () => {
  const state = {
    pendingDecisions: [],
    decisions: [],
    optionalGates: [],
    introducedGates: [],
    contract: CONTRACT,
    phase: 'IMPLEMENTING',
    dials: { rigor: { value: 'full' } },
  };
  assert.deepEqual(requestsFor(state), []);
  const decision = { kind: 'approve-spec', subject: 'A' };
  state.pendingDecisions.push({ decision });
  assert.equal(requestsFor(state).length, 1);
  state.decisions.push(decision);
  assert.deepEqual(requestsFor(state), []);
  const model = transitionView(
    state,
    [],
    [{ name: 'acceptance', allowed: false, missing: ['Verification'] }],
  );
  assert.equal(model.edges.find((e) => e.id === 'acceptance').status, 'Blocked');
  assert.equal(model.edges.find((e) => e.id === 'merge').status, 'Unknown');
  assert.ok(catalogFor(state).length);
});

test('one effort across two repositories, a second effort and overlapping roots', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'gr-multi-'));
  const prev = process.env.GATEREEVE_RUN_STORE_ROOT;
  process.env.GATEREEVE_RUN_STORE_ROOT = join(base, 'stores');
  t.after(async () => {
    if (prev) process.env.GATEREEVE_RUN_STORE_ROOT = prev;
    else delete process.env.GATEREEVE_RUN_STORE_ROOT;
    await rm(base, { recursive: true, force: true });
  });
  for (const featureId of ['delivery', 'bugfix']) {
    const root = join(base, featureId);
    await mkdir(join(root, 'docs/issues', featureId), { recursive: true });
    const repositories = {};
    for (const alias of featureId === 'delivery' ? ['atlas', 'relay'] : ['atlas']) {
      const dir = join(root, alias);
      await mkdir(dir);
      execFileSync('git', ['init', '-q', '-b', featureId], { cwd: dir });
      execFileSync(
        'git',
        [
          '-c',
          'commit.gpgsign=false',
          '-c',
          'user.name=Observer',
          '-c',
          'user.email=test@example.com',
          'commit',
          '--allow-empty',
          '-qm',
          'base',
        ],
        { cwd: dir },
      );
      repositories[alias] = { path: alias, integrationBranch: 'main' };
    }
    await writeFile(
      join(root, '.agentic-workflow.json'),
      JSON.stringify({ schemaVersion: 1, featureId, repositories }),
    );
    const context = await resolveWorkflowContext({ cwd: root, repository: 'atlas' });
    const core = await CurrentCore.at(context);
    await core.execute({
      operation: 'run.start',
      input: { runId: featureId, implementers: ['observer-test'], optionalGates: [] },
      operationId: 'test-' + featureId,
    });
  }
  const { projects, problems } = await observer([base, join(base, 'delivery')])();
  assert.deepEqual(problems, []);
  assert.deepEqual(projects.map((p) => p.repo).sort(), ['atlas', 'atlas · relay']);
  assert.equal(new Set(projects.map((p) => p.id)).size, 2);
});

test('a second checkout never supplies working documents for a retained branch with a slash', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'gr-origin-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const repo = join(base, 'original'),
    other = join(base, 'duplicate');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'ignore' });
  await mkdir(repo);
  git(repo, 'init', '-b', 'feature/uploads');
  git(
    repo,
    '-c',
    'user.email=test@example.com',
    '-c',
    'user.name=Pat',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--allow-empty',
    '-m',
    'base',
  );
  git(repo, 'remote', 'add', 'origin', 'https://example.org/test/atlas.git');
  const first = await resolveWorkflowContext({ cwd: repo });
  await mkdir(first.featureHome, { recursive: true });
  const core = await CurrentCore.at(first);
  await core.execute({
    operation: 'run.start',
    operationId: 'observer-origin',
    input: { runId: 'alias', implementers: ['observer'], optionalGates: [] },
  });
  git(repo, 'worktree', 'add', '--detach', other, 'HEAD');
  git(other, 'checkout', '--ignore-other-worktrees', 'feature/uploads');
  const second = await resolveWorkflowContext({ cwd: other });
  await mkdir(second.featureHome, { recursive: true });
  await writeFile(join(second.featureHome, 'design.md'), 'Unrelated bytes');
  const inspect = observer([base]);
  const firstView = await inspect();
  assert.equal(firstView.projects.length, 1);
  assert.ok(firstView.problems.length);
  const id = firstView.projects[0].id;
  assert.equal(
    (await inspect(id)).detail.files.some((f) => f.body === 'Unrelated bytes'),
    false,
  );
  await rename(repo, join(base, 'moved'));
  const after = await inspect(id);
  assert.equal(after.detail.live, false);
  assert.equal(after.detail.run, 'alias');
  const fresh = join(base, 'fresh');
  git(base, 'clone', '-q', join(base, 'moved'), fresh);
  git(fresh, 'remote', 'set-url', 'origin', 'https://example.org/test/atlas.git');
  git(fresh, 'worktree', 'add', '--detach', repo, 'HEAD');
  git(repo, 'checkout', '--ignore-other-worktrees', 'feature/uploads');
  await mkdir(first.featureHome, { recursive: true });
  await writeFile(join(first.featureHome, 'design.md'), 'Replacement');
  const reused = await observer([repo])(id);
  assert.ok(reused.problems.length);
  assert.equal(reused.detail.live, false);
  assert.ok(!reused.detail.files.some((f) => f.body === 'Replacement'));
  await rename(join(core.store.area, DATABASE_NAME), join(base, 'offline.sqlite'));
  const missing = await observer([base])();
  assert.ok(missing.problems.includes('Retained history unreadable'));
});

function replay(events) {
  const event = (type, payload = {}) => ({ type, payload });
  let log = [...events];
  function compare(rule, next) {
    const state = project(log);
    const target = project([...log, next]).phase;
    const from = state.paused ? 'Paused' : state.phase;
    assert.ok(
      transitionView(state, log).edges.some((e) => e.rule === rule && e.from === from && e.to === target),
      from + ' ' + rule + ' ' + target,
    );
    log.push(next);
  }
  compare('spec.validate', event('SPEC_VALIDATED'));
  compare('implementation', event('DECIDED', { kind: 'authorize-implementation', subject: 'p' }));
  assert.ok(specificationAuthorized(project(log), 'p'));
  assert.equal(specificationAuthorized(project(log), 'stale'), false);
  compare('spec.validate', event('SPEC_VALIDATED'));
  for (const kind of ['authorize-standing', 'revoke-standing']) compare(kind, event('DECIDED', { kind }));
  const impl = log.slice();
  compare('amend', event('DECIDED', { kind: 'amend' }));
  assert.equal(project(log).phase, 'SPECIFYING');
  log = impl.slice();
  compare('amend', event('DECIDED', { kind: 'amend', actions: ['authorize-implementation'] }));
  assert.equal(project(log).phase, 'IMPLEMENTING');
  const paused = [...log, event('PAUSED')];
  const options = transitionView(project(paused), paused).edges.filter(
    (e) => e.rule === 'run.continue' && e.status === 'Permitted',
  );
  assert.deepEqual(
    options.map((e) => e.to),
    ['IMPLEMENTING'],
  );
  compare('integration.observe', event('INTEGRATED', { repository: 'a' }));
  compare('completion', event('MILESTONE', { name: 'completion' }));
  log = impl.slice();
  compare('acceptance', event('MILESTONE', { name: 'acceptance' }));
  const accepting = log.slice();
  compare('merge', event('INTEGRATED', { repository: 'a' }));
  compare('candidate.prepare', event('CANDIDATE', { hash: 'next' }));
  log = accepting.slice();
  compare('slice.integrate', event('LOCAL_SLICE_INTEGRATED', { repository: 'a' }));
  const outside = event('OUTSIDE_MERGE_RECORDED', {
    repository: 'a',
    baseBranch: 'main',
    delivery: { repositories: [{ alias: 'a', releaseBranch: 'main' }] },
  });
  for (const start of [events.slice(0, 1), events, [...events, event('SPEC_VALIDATED')], impl, accepting]) {
    log = start.slice();
    compare('integration.reconcile', outside);
    assert.equal(project(log).phase, 'COMPLETE');
  }
  log = impl.slice();
  compare('run.set-dial', event('DIAL_SET', { dial: 'rigor', previous: 'light', value: 'full' }));
}

function everyEdge(events) {
  const event = (type, payload = {}) => ({ type, payload });
  const decision = (kind, actions = []) => event('DECIDED', { kind, actions });
  const planning = [...events, event('SPEC_VALIDATED')];
  const implementing = [...planning, decision('authorize-implementation')];
  const accepting = [...implementing, event('MILESTONE', { name: 'acceptance' })];
  const integration = event('INTEGRATED', { repository: 'a' });
  const phases = {
    DESIGNING: events.slice(0, 1),
    SPECIFYING: events,
    PLANNING: planning,
    IMPLEMENTING: implementing,
    ACCEPTING: accepting,
    INTEGRATED: [...accepting, integration],
  };
  const publication = {
    candidate: 'candidate',
    head: 'head',
    receiptDigest: 'receipt',
    repository: 'a',
    number: 12,
  };
  const triggers = {
    'approve-design': decision('approve-design'),
    'spec.validate': event('SPEC_VALIDATED'),
    'approve-spec': decision('approve-spec'),
    implementation: decision('authorize-implementation'),
    'authorize-implementation': decision('authorize-implementation'),
    'candidate.prepare': event('CANDIDATE', { hash: 'candidate' }),
    'integration.observe': integration,
    merge: integration,
    'slice.integrate': event('LOCAL_SLICE_INTEGRATED', { repository: 'a' }),
    'review.publish': event('GOAL_READY', publication),
    acceptance: accepting.at(-1),
    completion: event('MILESTONE', { name: 'completion' }),
    'run.set-dial': event('DIAL_SET', { dial: 'rigor', previous: 'light', value: 'full' }),
    'integration.reconcile': event('OUTSIDE_MERGE_RECORDED', {
      repository: 'a',
      baseBranch: 'main',
      delivery: { repositories: [{ alias: 'a', releaseBranch: 'main' }] },
    }),
    'run.pause': event('PAUSED'),
    'run.continue': event('RESUMED'),
    'goal.park': event('PARKED'),
    'publication.invalidated': event('PUBLICATION_INVALIDATED'),
    'authorize-standing': decision('authorize-standing'),
    'revoke-standing': decision('revoke-standing'),
  };
  Object.assign(triggers, {
    DECIDED: decision('stay-light'),
    'authorize-merge': decision('authorize-merge'),
    accept: decision('accept'),
    waive: decision('waive'),
    FOLLOW_UP_RECORDED: event('FOLLOW_UP_RECORDED'),
    'followup.decide': event('FOLLOW_UP_DECIDED'),
    'review.select': event('REVIEWERS_SELECTED'),
    'review.execute': event('REVIEW_ROUND_STARTED'),
    BOUNDARY_REVIEWED: event('BOUNDARY_REVIEWED'),
    'review.adjudicate': event('REVIEW_ADJUDICATED'),
    JOB_FINISHED: event('JOB_FINISHED', { jobId: 'j', results: [] }),
    'steer.observe': event('STEERS_OBSERVED', { steers: [] }),
    'steer.assess': event('STEER_ASSESSED'),
  });
  const graph = transitionView(project(events), events).edges;
  const published = [
    ...implementing,
    event('REVIEW_PUBLISHED', publication),
    event('GOAL_READY', publication),
  ];
  for (const pause of ['PAUSED', 'PARKED']) {
    const suspended = [...published, event(pause)];
    const resume = transitionView(project(suspended), suspended).edges.filter(
      (e) => e.rule === 'run.continue' && e.status === 'Permitted',
    );
    assert.deepEqual(
      resume.map((e) => e.to),
      ['Ready PR'],
    );
    const resumed = [...suspended, event('RESUMED')];
    assert.equal(transitionView(project(resumed), resumed).path.at(-1), 'Ready PR');
  }
  for (const start of [implementing, accepting]) {
    const log = [
      ...start,
      event('REVIEW_PUBLISHED', publication),
      event('GOAL_READY', publication),
      event('PUBLICATION_INVALIDATED'),
    ];
    const model = transitionView(project(log), log);
    assert.ok(
      model.edges.some(
        (e) => e.from === 'Ready PR' && e.to === model.path.at(-1) && e.rule === 'publication.invalidated',
      ),
    );
  }
  checkDeliveryPaths(phases, publication);
  expectedOperations(graph, Object.keys(phases));
  phases['Ready PR'] = published;
  for (const { id, from, to, rule } of graph) {
    const log =
      rule === 'publication.invalidated' || id.startsWith('ready-' + to + '-')
        ? [...phases[to], event('REVIEW_PUBLISHED', publication), event('GOAL_READY', publication)]
        : [...(phases[from] || phases[to])];
    if (from === 'Paused' || from === 'Parked') log.push(event(from === 'Paused' ? 'PAUSED' : 'PARKED'));
    if (rule === 'review.publish') log.push(event('REVIEW_PUBLISHED', publication));
    let trigger =
      rule === 'amend'
        ? decision('amend', id.startsWith('renew-') ? ['authorize-implementation'] : [])
        : rule === 'run.set-dial' && id.startsWith('ready-' + to + '-')
          ? event('DIAL_SET', { dial: 'autonomy', value: 'supervised', previous: 'goal' })
          : triggers[rule];
    if (from === 'Parked' && rule === 'run.set-dial')
      trigger = event('DIAL_SET', { dial: 'autonomy', previous: 'goal', value: 'supervised' });
    if (rule === 'integration.reconcile' && to !== 'COMPLETE') trigger = partialMerge(event);
    if (id.startsWith('mixed-delivery-')) {
      const candidate = { hash: 'candidate' };
      const start = [...implementing, event('CANDIDATE', candidate), partialMerge(event, candidate)];
      if (from === 'ACCEPTING') start.push(accepting.at(-1));
      if (from === 'INTEGRATED') start.push(integration);
      if (from === 'Ready PR')
        start.push(event('REVIEW_PUBLISHED', publication), event('GOAL_READY', publication));
      log.splice(0, log.length, ...start);
      trigger = event('INTEGRATED', { candidate, repository: 'b', branch: 'main', hostedChecks: true });
    }
    assert.ok(trigger, id);
    let phase = project(log).phase;
    project(log, undefined, (x) => {
      phase = x;
    });
    assert.equal(phase, from, id);
    project([...log, trigger], undefined, (x) => {
      phase = x;
    });
    assert.equal(phase, to, id);
    if (from === 'Ready PR') {
      const before = transitionView(project(log), log);
      assert.ok(
        before.edges.some((e) => e.id === id && e.rule === rule && e.to === to),
        id,
      );
    }
    const history = [...log, trigger];
    const actual = transitionView(project(history), history);
    if (from === 'Ready PR') {
      const exit = actual.edges.find((e) => e.from === from && e.to === to && e.id.startsWith('observed-'));
      assert.equal(exit?.rule.split(' · ')[0], trigger.type, id);
      if (rule === 'authorize-merge') assert.match(exit.rule, /authorize-merge/);
      assert.equal(exit.status, 'Unknown');
    }
    for (let i = 1; i < actual.path.length; i++)
      assert.ok(
        actual.edges.some((e) => e.from === actual.path[i - 1] && e.to === actual.path[i]),
        id,
      );
  }
}

function expectedOperations(graph, active) {
  // Operation sources, independent of the observer's edge declarations.
  // The reducer replay above separately checks each conditional destination.
  const planning = ['SPECIFYING', 'PLANNING'],
    delivery = ['IMPLEMENTING', 'ACCEPTING'],
    multiple = [...delivery, 'INTEGRATED'];
  const matrix = {
    'approve-design': ['DESIGNING', ...planning],
    'approve-spec': ['PLANNING'],
    implementation: ['DESIGNING', 'PLANNING'],
    'authorize-implementation': delivery,
    'spec.validate': [...planning, ...multiple],
    amend: [...planning, ...multiple, 'Ready PR'],
    'candidate.prepare': multiple,
    acceptance: delivery,
    merge: multiple,
    'integration.observe': multiple,
    'integration.reconcile': [...active, 'Ready PR'],
    'slice.integrate': delivery,
    'review.publish': delivery,
    'publication.invalidated': ['Ready PR'],
    completion: ['INTEGRATED'],
    'run.pause': [...active, 'Ready PR'],
    'goal.park': [...active, 'Ready PR'],
    'run.continue': ['Paused', 'Parked'],
    'authorize-standing': active,
    'revoke-standing': active,
    'run.set-dial': [...multiple, 'Parked'],
  };
  for (const rule of [
    'run.set-dial',
    'candidate.prepare',
    'authorize-implementation',
    'spec.validate',
    'authorize-standing',
    'revoke-standing',
    'integration.observe',
    'merge',
  ])
    matrix[rule] = [...matrix[rule], 'Ready PR'];
  for (const rule of [
    'DECIDED',
    'accept',
    'authorize-merge',
    'waive',
    'FOLLOW_UP_RECORDED',
    'followup.decide',
    'review.select',
    'review.execute',
    'BOUNDARY_REVIEWED',
    'review.adjudicate',
    'JOB_FINISHED',
    'steer.observe',
    'steer.assess',
  ])
    matrix[rule] = ['Ready PR'];
  const expected = Object.entries(matrix).flatMap(([rule, phases]) =>
    phases.map((from) => from + ' ' + rule),
  );
  assert.deepEqual([...new Set(graph.map((e) => e.from + ' ' + e.rule))].sort(), expected.sort());
  for (const from of [...planning, ...multiple, 'Ready PR']) {
    const edges = graph.filter((e) => e.from === from && e.rule === 'amend');
    assert.deepEqual(new Set(edges.map((e) => e.to)), new Set(['SPECIFYING', 'IMPLEMENTING']));
  }
  for (const from of ['Paused', 'Parked'])
    assert.deepEqual(
      new Set(graph.filter((e) => e.from === from).map((e) => e.to)),
      new Set([...active, 'Ready PR']),
    );
}

function partialMerge(event, candidate) {
  const delivery = {
    scope: 'FEATURE',
    repositories: ['a', 'b'].map((alias) => ({ alias, releaseBranch: 'main' })),
  };
  return event('OUTSIDE_MERGE_RECORDED', { candidate, delivery, repository: 'a', baseBranch: 'main' });
}
function checkDeliveryPaths(phases, publication) {
  const event = (type, payload = {}) => ({ type, payload });
  const publish = [event('REVIEW_PUBLISHED', publication), event('GOAL_READY', publication)];
  for (const allowed of [true, false]) {
    const log = [...phases.IMPLEMENTING, ...publish];
    const model = transitionView(project(log), log, [
      { name: 'merge', allowed, missing: allowed ? [] : ['acceptance'] },
    ]);
    const routes = model.edges.filter((e) => e.from === 'Ready PR' && e.rule === 'merge');
    assert.deepEqual(
      routes.map((e) => [e.to, e.status]),
      [
        ['INTEGRATED', allowed ? 'Permitted' : 'Blocked'],
        ['COMPLETE', allowed ? 'Unknown' : 'Blocked'],
      ],
    );
    if (!allowed) assert.ok(routes.every((e) => e.conditions.includes('Required · acceptance')));
  }
  const candidate = { hash: 'candidate' };
  const delivery = {
    scope: 'FEATURE',
    repositories: ['a', 'b'].map((alias) => ({ alias, releaseBranch: 'main' })),
  };
  const outside = (repository) =>
    event('OUTSIDE_MERGE_RECORDED', { candidate, delivery, repository, baseBranch: 'main' });
  const integration = event('INTEGRATED', { candidate, repository: 'b', hostedChecks: true, branch: 'main' });
  const dial = event('DIAL_SET', { dial: 'autonomy', previous: 'goal', value: 'supervised' });
  function check(log, trigger, rule, to) {
    const before = transitionView(project(log), log);
    const from = before.path.at(-1);
    const after = [...log, trigger];
    const model = transitionView(project(after), after);
    assert.equal(model.path.at(-1), to);
    assert.ok(
      before.edges.some((e) => e.from === from && e.to === to && e.rule === rule),
      [from, rule, to].join(' '),
    );
    assert.ok(
      model.edges.some(
        (e) => e.from === from && e.to === to && e.rule === trigger.type && e.status === 'Unknown',
      ),
    );
  }
  for (const phase of ['IMPLEMENTING', 'ACCEPTING']) {
    const base = [...phases.IMPLEMENTING, event('CANDIDATE', candidate)];
    if (phase === 'ACCEPTING') base.push(event('MILESTONE', { name: 'acceptance' }));
    check([...base, ...publish], outside('a'), 'integration.reconcile', phase);
    check([...base, ...publish, event('PARKED')], dial, 'run.set-dial', phase);
    check([...base, outside('a'), ...publish], integration, 'merge', 'COMPLETE');
    check([...base, outside('a'), ...publish], outside('b'), 'integration.reconcile', 'COMPLETE');
  }
  for (const [phase, log] of Object.entries(phases))
    check([...log, event('PARKED')], dial, 'run.set-dial', phase);
}
