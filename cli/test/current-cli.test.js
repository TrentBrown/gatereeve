import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { currentFixture } from './helpers/current-fixture.js';
import { establishCurrentRun } from './helpers/established-current-run.js';

const exec = promisify(execFile);
const cli = resolve(import.meta.dirname, '../bin/workflow.js');

test('runner CLI executes focused checks without requiring a dependency-tree declaration', async t => {
  const f = await currentFixture(t);
  await establishCurrentRun(f.core);
  const checks = [{ repository: 'app', command: process.execPath, args: ['-e', 'process.exit(0)'], purpose: 'Dependency-free fixture' }];
  const configuration = join(f.root, 'verification.json');
  const invoke = (...args) => exec(process.execPath, [cli, 'evaluate', 'verification', '--cwd', f.repo, '--json', ...args]);
  await writeFile(configuration, JSON.stringify({ checks }));
  const result = JSON.parse((await invoke('--configuration', configuration)).stdout);
  assert.equal(result.ok, true);
  const recorded = await f.core.store.json(result.data.event.payload.results[0]);
  assert.equal(recorded.outcome, 'PASS');
  const repeat = async (...args) => JSON.parse((await invoke('--configuration', configuration, ...args)).stdout).data;
  assert.equal((await repeat()).reused, true);
  const forced = await repeat('--force-verification', '--operation-id', 'fresh-check');
  assert.notEqual(forced.results[0].hash, result.data.results[0].hash);
  assert.deepEqual((await f.core.store.json(forced.results[0])).input, recorded.input);
  assert.deepEqual((await repeat('--force-verification', '--operation-id', 'fresh-check')).results, forced.results);
  for (const args of [['--checks', 'unused.json'], ['--configuration', configuration, '--checks', 'unused.json'], ['--checks', 'unused.json', '--configuration', configuration]]) {
    await assert.rejects(invoke(...args), error => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /--checks has been retired.*--configuration.*validation scope/);
      return true;
    });
  }
});

test('evaluate --force-rescan sends a top-level forceRescan, never inside the dependency-scan configuration', async t => {
  const f = await currentFixture(t);
  await establishCurrentRun(f.core);
  const { DEPENDENCY_SCAN_CONFIGURATION } = await import('../../plugin-src/shared/resources/protocol/current/dependency-scan.js');
  const invoke = (...args) => exec(process.execPath, [cli, 'evaluate', 'dependency-scan', '--cwd', f.repo, '--json', ...args]);
  const read = async output => {
    const result = JSON.parse(output.stdout);
    assert.equal(result.ok, true, output.stdout);
    const recorded = await f.core.store.json(result.data.event.payload.results[0]);
    return { recorded, input: await f.core.store.json(recorded.input) };
  };
  const forced = await read(await invoke('--force-rescan'));
  assert.equal(forced.input.dependencyScan.forceRescan, true);
  assert.deepEqual(forced.input.configuration, DEPENDENCY_SCAN_CONFIGURATION);
  assert.equal(Object.hasOwn(forced.input.configuration, 'forceRescan'), false);
  assert.equal(forced.recorded.dependencyScan.forceRescan, true);
  assert.equal(forced.recorded.outcome, 'PASS'); // The fixture candidate changes no manifest.
  const plain = await read(await invoke());
  assert.equal(plain.input.dependencyScan.forceRescan, false);
  assert.deepEqual(plain.input.configuration, forced.input.configuration, 'the flag never changes the configuration identity');
  // A configuration file is refused for this gate, so forceRescan can't ride inside one.
  const configuration = join(f.root, 'scan.json');
  await writeFile(configuration, JSON.stringify({ forceRescan: true }));
  await assert.rejects(invoke('--configuration', configuration), error => /fixed built-in configuration/u.test(error.stdout + error.stderr));
});

test('CLI records and revokes standing authority through the native core and fails closed without proof', async t => {
  // Standing grants may name only a distinct integration branch, never release.
  const f = await currentFixture(t, { releaseBranch: 'production' });
  const { git } = await import('../../plugin-src/shared/resources/protocol/current/evidence.js');
  const bare = join(f.root, 'host.git');
  await git(f.root, ['init', '--bare', bare]);
  await git(f.repo, ['remote', 'add', 'origin', 'https://github.com/fixture/project.git']);
  await git(f.repo, ['config', `url.${bare}.insteadOf`, 'https://github.com/fixture/project.git']);
  await git(f.repo, ['push', 'origin', 'HEAD:refs/heads/main']);
  // The remote names the run store (issue #173), so the run starts after it is added.
  await establishCurrentRun(await f.reopen());
  const scope = join(f.root, 'standing.json');
  await writeFile(scope, JSON.stringify({ actions: ['accept'], candidateScopes: ['SLICE', 'FEATURE'],
    repositories: [{ alias: 'app', headPrefix: 'feature', baseBranch: 'main' }], expiresAt: null }));
  const invoke = (...args) => exec(process.execPath, [cli, ...args, '--cwd', f.repo, '--json']);
  const human = ['--instruction', 'Accept the approved feature when every gate passes.', '--context', 'User fixture conversation', '--reason', 'Overnight operation', '--consequences', 'No merge or deployment'];
  const grant = JSON.parse((await invoke('decide', 'authorize-standing', '--subject', (await f.core.commitments()).subject, '--scope', scope, ...human)).stdout);
  assert.equal(grant.ok, true);
  const grantId = grant.data.event.hash;
  const status = JSON.parse((await invoke('status')).stdout);
  assert.equal(status.data.current.standingAuthorizations[0].grant, grantId);
  assert.equal(status.data.current.standingAuthorizations[0].allowed, true);
  await assert.rejects(invoke('apply-authorization', '--grant', grantId), error => {
    assert.match(JSON.parse(error.stdout).error.message, /current PASS/); return true;
  });
  const revoked = JSON.parse((await invoke('decide', 'revoke-standing', '--subject', grantId, ...human)).stdout);
  assert.equal(revoked.ok, true);
  assert.match(JSON.parse((await invoke('status')).stdout).data.current.standingAuthorizations[0].reason, /revoked/);
});

test('CLI preserves constrained Whiteboard waiver basis and explanation policy amendment', async t => {
  const f = await currentFixture(t); await establishCurrentRun(f.core);
  const subject = (await f.core.state()).state.candidate.hash;
  const evidence = await f.core.store.put(Buffer.from('Observed human non-behavioral classification for this exact candidate.'));
  const basis = join(f.root, 'basis.json');
  await writeFile(basis, JSON.stringify({ classification: 'NON_BEHAVIORAL', evidence }));
  const common = ['--subject', subject, '--instruction', 'Apply this named policy exception.', '--context', 'Fixture user decision', '--reason', 'Explicit exception', '--consequences', 'Gate remains unavailable', '--cwd', f.repo, '--json'];
  const invoke = (...args) => exec(process.execPath, [cli, 'decide', ...args, ...common]);
  await assert.rejects(invoke('waive', '--gate', 'whiteboard'), error => { assert.match(JSON.parse(error.stdout).error.message, /waiver basis/); return true; });
  const result = JSON.parse((await invoke('waive', '--gate', 'whiteboard', '--waiver-basis', basis)).stdout);
  assert.equal(result.ok, true); assert.deepEqual(result.data.event.payload.waiverBasis.evidence, evidence);
  await assert.rejects(invoke('waive', '--gate', 'explanation'), error => { assert.match(JSON.parse(error.stdout).error.message, /policy amendment/); return true; });
  assert.equal(JSON.parse((await invoke('policy-amend', '--gate', 'explanation', '--continue-with', 'waive')).stdout).ok, true);
});

test('CLI status shows both run dials, and the defaults when no run exists', async t => {
  const f = await currentFixture(t);
  const status = async () => (await exec(process.execPath, [cli, 'status', '--cwd', f.repo])).stdout;
  const none = await status();
  assert.match(none, /^feature: current run needed$/mu);
  assert.match(none, /^Rigor: full \(default for a new run\)$/mu);
  assert.match(none, /^Autonomy: supervised \(default for a new run\)$/mu);
  const authority = { kind: 'human-confirmed', instruction: 'Light for this one.', context: 'CLI fixture conversation' };
  const started = await f.request('run.start', { implementers: ['implementer'], rigor: { value: 'light', authority, reason: 'Small slice' } }, 'light-start');
  assert.equal(started.ok, true, JSON.stringify(started.error));
  const light = await status();
  assert.match(light, /^Rigor: light$/mu);
  assert.match(light, /^Autonomy: supervised$/mu);
  assert.doesNotMatch(light, /default for a new run/u);
});

// S8 review round 2 (N5): contradictory workspace options reach the protocol,
// which rejects them, instead of the CLI silently choosing replacement.
test('CLI passes both workspace instructions through so the contradiction is rejected', async t => {
  const f = await currentFixture(t);
  const human = ['--instruction', 'Do both.', '--instruction-context', 'User fixture conversation'];
  for (const command of [['run', 'start', '--implementer', 'fixture'], ['run', 'resume-current', '--implementer', 'fixture'], ['workspace', 'configure']]) {
    await assert.rejects(exec(process.execPath, [cli, ...command, '--cwd', f.repo, '--json', '--replace-workspace', '--confirm-feature', 'feature', ...human]), error => {
      assert.match(JSON.parse(error.stdout).error.message, /Either replace the workspace configuration or confirm its feature, not both/u, command.join(' '));
      return true;
    });
  }
  assert.equal(await f.core.store.active(), null, 'no run was started');
});

test('CLI run pause and run continue record the human operations and leave autonomy unchanged (issue #230)', async t => {
  const f = await currentFixture(t);
  await establishCurrentRun(f.core);
  const authority = { kind: 'human-confirmed', instruction: 'Pause for a moment.', context: 'CLI fixture conversation' };
  const input = join(f.root, 'pause.json');
  const invoke = async (action, body) => { await writeFile(input, JSON.stringify(body)); return JSON.parse((await exec(process.execPath, [cli, 'run', action, input, '--cwd', f.repo, '--json'])).stdout); };
  const before = (await f.core.state()).state.dials.autonomy;
  const paused = await invoke('pause', { authority });
  assert.equal(paused.ok, true, JSON.stringify(paused.error));
  assert.equal((await f.core.state()).state.paused, true);
  await assert.rejects(invoke('continue', {}), error => /Human authority/u.test(error.stdout + error.stderr));
  const resumed = await invoke('continue', { authority: { ...authority, instruction: 'Carry on.' } });
  assert.equal(resumed.ok, true, JSON.stringify(resumed.error));
  const { state } = await f.core.state();
  assert.equal(state.paused, false);
  assert.deepEqual(state.dials.autonomy, before, 'continuing never changes autonomy');
});

test('CLI binds review-rounds to the exact scope prompt from status', async t => {
  const f = await currentFixture(t);
  await establishCurrentRun(f.core);
  const { identity } = await import('../../plugin-src/shared/resources/protocol/current/contracts.js');
  for (let i = 0; i < 10; i++) {
    const roundPolicy = { scope: 'slice', revision: identity({ i }) };
    await f.core.append((await f.core.state()).state, 'ROUND_COUNTED', { roundPolicy }, { id: 'count-' + i, hash: identity(roundPolicy) });
  }
  const invoke = async (...args) => JSON.parse((await exec(process.execPath, [cli, ...args, '--cwd', f.repo, '--json'])).stdout).data;
  const prompt = (await invoke('status')).rounds.scopes[0].prompt;
  const plain = (await exec(process.execPath, [cli, 'status', '--cwd', f.repo])).stdout;
  assert.match(plain, /Review slice — 10 of 12 rounds used, 2 remaining/);
  assert.match(plain, /Round 10 — incomplete, blockers unknown/);
  assert.ok(plain.includes('--review-scope slice --subject ' + prompt.subject));
  const result = await invoke('decide', 'review-rounds', '--subject', prompt.subject, '--review-scope', 'slice', '--choice', 'continue',
    '--instruction', 'Proceed with round 11 only.', '--context', 'Fixture', '--reason', 'One more round', '--consequences', 'One charge');
  assert.equal(result.event.payload.nextRound, 11);
  assert.equal((await invoke('status')).rounds.scopes[0].pending.nextRound, 11);
});

test('CLI upgrades an idle legacy store in isolation and forwards explicit conflicting options', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const { DATABASE_NAME } = await import('../../plugin-src/shared/resources/protocol/current/workflow-database.js');
  const f = await currentFixture(t);
  const runId = 'upgrade-cli';
  assert.ok((await f.request('run.start', { runId, implementers: ['fixture'] }, 'start')).ok);
  const db = new DatabaseSync(join(f.core.store.area, DATABASE_NAME));
  t.after(() => db.close());
  db.exec("DELETE FROM metadata WHERE key='review-admission'; PRAGMA user_version=1");
  const choices = join(f.root, 'upgrade.json');
  const reviewUpgrade = { kind: 'human-confirmed', instruction: 'Upgrade this test store.', context: 'Fixture' };
  await writeFile(choices, JSON.stringify({ runId, reviewUpgrade }));
  const args = [cli, 'run', 'resume-current', '--cwd', f.repo, '--implementer', 'fixture', '--choices', choices, '--json'];
  const before = (await f.core.state()).events;
  await assert.rejects(exec(process.execPath, [...args, '--whiteboard']), error => {
    assert.match(JSON.parse(error.stdout).error.message, /upgrade separately/);
    return true;
  });
  assert.equal(await f.core.store.reviewUpgradeRequired(), true);
  const { stdout } = await exec(process.execPath, args);
  assert.equal(JSON.parse(stdout).data.reviewUpgradeRequired, false);
  assert.equal(await f.core.store.reviewUpgradeRequired(), false);
  assert.deepEqual((await f.core.state()).events, before);
});
