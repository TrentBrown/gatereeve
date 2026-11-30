import './helpers/private-scratch.js';
// Issue #173 Verification: the isolation evidence attributes host scratch runs
// and reports, and new metrics projects, to the process that made them, so
// another session's on a shared host are listed rather than failing, while the
// suite's own still fail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTracker, metricsIdentity, names, processTable, procCwd } from '../scripts/host-attribution.js';

async function hostRoot(t) {
  const root = await mkdtemp(join(tmpdir(), 'attribution-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'runs')); await mkdir(join(root, 'reports'));
  const run = async (id, processId, purpose = 'validation-check') => {
    await mkdir(join(root, 'runs', id));
    await writeFile(join(root, 'runs', id, 'owner.json'), JSON.stringify({ id, processId, purpose }));
  };
  const finish = async id => { await rm(join(root, 'runs', id), { recursive: true }); await writeFile(join(root, 'reports', `${id}.json`), '{}'); };
  const state = () => ({ runs: names(join(root, 'runs'), { runs: true }), reports: names(join(root, 'reports')) });
  return { root, run, finish, state };
}

test('the suite\'s runs fail, other processes\' runs are listed, and unobserved reports are unattributed', async t => {
  const host = await hostRoot(t);
  // The suite is pid 100; 101 and 102 descend from it; 200 is another session.
  const processes = new Map([[1, { ppid: 0, start: 's1' }], [100, { ppid: 1, start: 's100' }], [101, { ppid: 100, start: 's101' }], [102, { ppid: 101, start: 's102' }], [200, { ppid: 1, start: 's200' }]]);
  await writeFile(join(host.root, 'reports', 'old-report.json'), '{}');
  await host.run('.removing-tomb', 200);
  const before = host.state();
  const tracker = createTracker({ root: host.root, rootPid: 100, table: () => processes, cwdOf: () => null });
  tracker.tick();
  await host.run('leak-1', 102, 'leaked');
  await host.run('other-1', 200, 'code-health worktrees');
  tracker.tick();
  await host.finish('leak-1'); await host.finish('other-1');
  // Too short to observe: a report with no seen owner.
  await writeFile(join(host.root, 'reports', 'quick-1.json'), '{}');
  // A run still open when the suite ends, by another session.
  await host.run('other-2', 200, 'env');
  tracker.tick();
  const result = tracker.classify(before, host.state());
  assert.deepEqual(result.suite, [{ id: 'leak-1', purpose: 'leaked', processId: 102 }]);
  assert.deepEqual(result.foreign.map(item => item.id).sort(), ['other-1', 'other-2']);
  assert.deepEqual(result.unattributed, [{ id: 'quick-1' }]);
  assert.deepEqual(result.removedReports, []);
  // A removed report is reported; a removed run is not.
  await rm(join(host.root, 'reports', 'old-report.json'));
  assert.deepEqual(tracker.classify(before, host.state()).removedReports, ['old-report.json']);
});

test('a reused PID outside the suite is foreign, and an owner seen only later is retried', async t => {
  const host = await hostRoot(t);
  let processes = new Map([[100, { ppid: 1, start: 's100' }], [101, { ppid: 100, start: 's101' }]]);
  const before = host.state();
  const tracker = createTracker({ root: host.root, rootPid: 100, table: () => processes, cwdOf: () => null });
  tracker.tick();
  // 101 exits and its PID is reused by a process outside the suite.
  processes = new Map([[100, { ppid: 1, start: 's100' }], [101, { ppid: 1, start: 'later' }]]);
  await host.run('reused-1', 101);
  // 300 is not in this table yet: the run waits for the next tick.
  await host.run('late-1', 300);
  tracker.tick();
  processes.set(300, { ppid: 100, start: 's300' });
  tracker.tick();
  const result = tracker.classify(before, host.state());
  assert.deepEqual(result.foreign.map(item => item.id), ['reused-1']);
  assert.deepEqual(result.suite.map(item => item.id), ['late-1']);
});

test('the process table reads procfs stat fields after the last parenthesis, and ps otherwise', async t => {
  const proc = await mkdtemp(join(tmpdir(), 'proc-'));
  t.after(() => rm(proc, { recursive: true, force: true }));
  await mkdir(join(proc, '42')); await mkdir(join(proc, 'self'));
  const fields = ['S', '7', ...Array.from({ length: 17 }, (_, index) => String(index)), '98765', '0'];
  await writeFile(join(proc, '42', 'stat'), `42 (odd) (name x) ${fields.join(' ')}\n`);
  assert.deepEqual([...processTable({ procRoot: proc })], [[42, { ppid: 7, start: '98765' }]]);
  const ps = () => '  42     7 Sun Nov 29 08:19:24 2026\n   9     1 Sun Nov 29 08:00:00 2026\n';
  assert.deepEqual(processTable({ procRoot: join(proc, 'missing'), ps }).get(42), { ppid: 7, start: 'Sun Nov 29 08:19:24 2026' });
});

test('a new metrics project is attributed by the working directories seen, the suite\'s first', async () => {
  const identity = metricsIdentity(Buffer.from('key'));
  let processes = new Map([[100, { ppid: 1, start: 's100' }], [101, { ppid: 100, start: 's101' }], [200, { ppid: 1, start: 's200' }]]);
  const cwds = { 100: '/work/tree/cli', 101: '/tmp/private/fixture', 200: '/other/checkout' };
  const tracker = createTracker({ root: '/missing', rootPid: 100, table: () => processes, cwdOf: pid => cwds[pid] ?? null });
  tracker.tick();
  // A process seen once keeps its directories after it exits.
  processes = new Map([[100, { ppid: 1, start: 's100' }]]);
  tracker.tick();
  const result = tracker.classifyProjects([identity('/other/checkout'), identity('/tmp/private/fixture'), identity('/work/tree'), identity('/never/seen')], identity);
  assert.deepEqual(result.foreign, [{ id: identity('/other/checkout'), path: '/other/checkout' }]);
  assert.deepEqual(result.suite.map(item => item.path), ['/tmp/private/fixture', '/work/tree']);
  assert.deepEqual(result.unattributed, [{ id: identity('/never/seen') }]);
  // An ancestor shared by the suite and another process counts as the suite's.
  assert.deepEqual(tracker.classifyProjects([identity('/')], identity).suite.map(item => item.path), ['/']);
  // procfs cwd links are read; a missing process gives null.
  assert.equal(procCwd(999999999), null);
});
