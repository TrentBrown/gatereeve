import './helpers/private-scratch.js';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { withScratch } from '../../plugin-src/shared/resources/storage/scratch.js';
import { convertBun } from '../../plugin-src/shared/resources/protocol/current/bun-lock.js';
import { checkRequest } from '../../plugin-src/shared/resources/protocol/current/bun-version.js';
import { readback } from './helpers/bun-readback.js';
import { bunFiles, registry, sample } from './helpers/bun-fixture.js';

const bytes = obj => Buffer.from(JSON.stringify(obj));
const project = ({ manifest, lock }) => convertBun(bytes(manifest), bytes(lock));

test('offline npm readback retains each location, edge and flag on both pinned sides', async () => {
  for (const runtime of [false, true]) {
    const files = bunFiles(runtime), { lock } = sample(runtime);
    const converted = convertBun(Buffer.from(files['package.json']), Buffer.from(files['bun.lock']));
    assert.equal(converted, project(sample(runtime)));
    const { packages, lockfileVersion } = JSON.parse(converted);
    assert.equal(lockfileVersion, 3);
    assert.equal(packages['node_modules/promoted'].dev, runtime ? undefined : true);
    assert.equal(packages['node_modules/peer'].peer, true);
    assert.equal(packages['node_modules/shared'].devOptional, true);
    assert.equal(packages['node_modules/left/node_modules/@scope/util'].version, '2.0.3');
    assert.equal(packages['node_modules/@scope/util'].version, '2.0.4');
    assert.deepEqual(packages['node_modules/extra'].cpu, ['none']);
    assert.deepEqual(packages['node_modules/binary'].os, ['none']);
    await withScratch({ purpose: 'dependency-scan' }, async ({ path }) => {
      await writeFile(join(path, 'package.json'), files['package.json']);
      await writeFile(join(path, 'package-lock.json'), converted);
      const observed = await readback(path, lock);
      assert.equal(observed.packages, 11);
      assert.equal(observed.absent, 2);
    });
  }
});

test('bounded stable range grammar checks even alternatives and absent optional peers', () => {
  for (const range of ['*', '1', '1.2', '=1.2.3', '^1.0.0', '~1.2', '>= 1 <2', '>1.1 <=1.2', '0||1.2.3', '  ^0 || = 1  '])
    checkRequest(range, [1, 2, 3]);
  checkRequest('^0.0', [0, 0, 8]);
  checkRequest('^0', [0, 9, 9]);
  for (const range of ['1.2.*', '', '1 - 2', '1||', '^01', '* || git:repo', 'latest', '1.2.3-beta', '1.2.3+build', '2'.repeat(257)])
    assert.throws(() => checkRequest(range, undefined, false));
  for (const range of ['^0.0.1', '^0.1', '~0.1.9', '<0.2', '>0.2', '>=1', '0.2.1', '0.2.3 || 2'])
    assert.throws(() => checkRequest(range, [0, 2, 2]));
});

test('inconsistent or ambiguous inputs cannot produce partial graphs', () => {
  for (const change of [
    ({ lock }) => { lock.lockfileVersion = 2; },
    ({ lock }) => { lock.workspaces.sub = {}; },
    ({ manifest }) => { manifest.dependencies.left = '2'; },
    ({ manifest }) => { manifest.overrides = {}; },
    ({ manifest }) => { delete manifest.peerDependenciesMeta; },
    ({ p }) => { p.left[0] = 'alias@1.0.0'; },
    ({ p }) => { p.left[1] = 'file:local'; },
    ({ p }) => { p.left[3] = 'sha512-short'; },
    ({ p }) => { p.left[2].unknown = 1; },
    ({ p }) => { p.left[2].optionalPeers.push('unknown'); },
    ({ p }) => { p.left[2].peerDependencies.host = '^2'; },
    ({ p }) => { p.left[2].dependencies.host = '*'; },
    ({ p }) => { p.left[2].cpu = ['linux']; },
    ({ p }) => { p.left[2].bin = { cmd: '../escape' }; },
    ({ p }) => { p['left/host'] = p.host; },
    ({ p }) => { p['x/host'] = p.host; },
    ({ p }) => { p['left/@scope/util'][0] = '@scope/util@2.0.1'; },
    ({ p }) => { delete p.peer; },
    ({ p }) => { delete p.binary; },
    ({ p }) => { p.orphan = registry('orphan@1.0.0'); },
    ({ p }) => { p['../left'] = p.left; },
  ]) {
    const input = sample();
    change({ ...input, p: input.lock.packages });
    assert.throws(() => project(input), String(change));
  }
  const { manifest, lock } = sample();
  for (const prefix of ['"packages":{},', '"packag\\u0065s":{},', ',', '"empty":[,],', '"malformed":"private input",,']) {
    assert.throws(() => convertBun(bytes(manifest), Buffer.from('{' + prefix + JSON.stringify(lock).slice(1))),
      error => !error.message.includes('private input'));
  }
  assert.throws(() => convertBun(Buffer.from('{"name":"other",' + JSON.stringify(manifest).slice(1)), bytes(lock)), /duplicate/u);
  assert.throws(() => convertBun(bytes(manifest), Buffer.from([255])), /UTF-8/u);
});

test('Bun conversion refuses excessive package count, location depth and JSON nesting', () => {
  const input = sample();
  const tuple = registry('extra@1.0.0');
  input.lock.packages = Object.fromEntries(Array.from({ length: 10001 }, (_, i) => ['p' + i, tuple]));
  assert.throws(() => project(input), /too many packages/u);
  input.lock.packages = { ['a/'.repeat(32) + 'extra']: tuple };
  assert.throws(() => project(input), /invalid package location/u);
  assert.throws(() => convertBun(bytes(input.manifest), Buffer.from('['.repeat(129) + ']'.repeat(129))), /excessive JSON depth/u);
});

test('required peer metadata supports omitted, empty and explicit false on both root representations', () => {
  for (const marker of [undefined, {}, { plugin: {} }, { plugin: { optional: false } }]) {
    const input = sample();
    delete input.lock.workspaces[''].optionalPeers;
    input.lock.packages.plugin = registry('plugin@1.0.0');
    input.manifest.peerDependenciesMeta = marker;
    const { packages } = JSON.parse(project(input));
    assert.equal(packages['node_modules/plugin'].peer, true);
    assert.equal(packages['node_modules/plugin'].optional, undefined);
    assert.equal(packages[''].peerDependenciesMeta, undefined);
  }
});

test('latest requires an actual pinned target even on an optional root peer', () => {
  const input = sample();
  input.manifest.peerDependencies.plugin = 'latest';
  input.lock.workspaces[''].peerDependencies.plugin = 'latest';
  assert.throws(() => project(input), /unsupported version request/u);
  input.lock.packages.plugin = registry('plugin@1.0.0');
  assert.equal(JSON.parse(project(input)).packages['node_modules/plugin'].version, '1.0.0');
});

test('pinned check rejects a second direct promotion hidden by existing runtime reachability', async t => {
  const script = fileURLToPath(new URL('../scripts/check-bun-pair.js', import.meta.url));
  await withScratch({ purpose: 'dependency-scan' }, async ({ path }) => {
    const git = (...args) => {
      const result = spawnSync('git', ['-C', path, ...args], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout.trim();
    };
    git('init', '-q');
    git('config', 'user.email', 'test@example.invalid');
    git('config', 'user.name', 'Test');
    const commit = async (runtime, hostGroup = 'devDependencies') => {
      const { manifest, lock } = sample(runtime);
      for (const root of [manifest, lock.workspaces['']]) {
        // Host remains runtime-reachable through left even as a direct dev dependency.
        const request = root.dependencies.host;
        delete root.dependencies.host;
        root[hostGroup].host = request;
      }
      await writeFile(join(path, 'package.json'), JSON.stringify(manifest));
      await writeFile(join(path, 'bun.lock'), JSON.stringify(lock));
      const converted = project({ manifest, lock });
      assert.equal(JSON.parse(converted).packages['node_modules/host'].dev, undefined);
      await withScratch({ purpose: 'dependency-scan' }, async ({ path: scratch }) => {
        await writeFile(join(scratch, 'package.json'), JSON.stringify(manifest));
        await writeFile(join(scratch, 'package-lock.json'), converted);
        await readback(scratch, lock);
      });
      git('add', 'package.json', 'bun.lock');
      git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
      return git('rev-parse', 'HEAD');
    };
    const base = await commit(false);
    const verify = head => spawnSync(process.execPath, [script], { encoding: 'utf8', env: { ...process.env,
      BUN_PAIR_INPUT: JSON.stringify({ repository: path, base, head, name: 'promoted', version: '1.0.0' }) } });
    const good = verify(await commit(true));
    assert.equal(good.status, 0, good.stderr);
    assert.equal(JSON.parse(good.stdout).expectedDirectPromotions, 1);
    for (const group of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      await t.test(group, async () => {
        const extra = verify(await commit(true, group));
        assert.equal(extra.status, 1);
        assert.equal(extra.stdout, '');
        assert.match(extra.stderr, /Private diagnostics withheld/u);
      });
    }
  });
});
