import './helpers/private-scratch.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digest } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { observeWarrenPackage } from '../../plugin-src/shared/resources/protocol/current/warren-admission.js';

// #269: observing a host package refuses a release record that does not name
// the package's own canonical version; a package without one is unchanged.

const commit = 'c'.repeat(40);
const recordFor = version => ({ schemaVersion: 1, tag: `v${version}`, version, sourceCommit: commit });

async function installed(t, version, record) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'release-record-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const packageRoot = join(root, 'package'), archive = join(root, 'package.tgz');
  await mkdir(join(packageRoot, 'resources'), { recursive: true });
  await writeFile(join(packageRoot, 'package.json'), JSON.stringify({ name: '@quality-code/gatereeve', version }));
  if (record !== undefined) await writeFile(join(packageRoot, 'resources', 'package-release.json'), typeof record === 'string' ? record : JSON.stringify(record));
  else await writeFile(join(packageRoot, 'resources', 'data.txt'), 'resource\n');
  execFileSync('tar', ['-czf', archive, '-C', root, 'package']);
  return { archive, packageRoot, pin: { version, digest: digest(await readFile(archive)) } };
}

test('a matching RC record, a matching stable record and no record are observed', async t => {
  for (const [version, record] of [['0.1.0-rc.46', recordFor('0.1.0-rc.46')], ['0.1.0', recordFor('0.1.0')], ['0.1.0', undefined]]) {
    const observed = await observeWarrenPackage(await installed(t, version, record));
    assert.equal(observed.version, version);
    assert.equal(observed.files, 2);
    assert.equal(observed.fileDigests.some(file => file.path === 'resources/package-release.json'), record !== undefined);
  }
});

test('a release record that is not valid for the package version refuses', async t => {
  const version = '0.1.0-rc.46', good = recordFor(version);
  const { sourceCommit, ...missing } = good;
  for (const [label, record] of [
    ['not JSON', '{'], ['not an object', '[1]'], ['null', 'null'],
    ['another schema version', { ...good, schemaVersion: 2 }],
    ['an extra key', { ...good, extra: true }], ['a missing key', missing],
    ['another version', recordFor('0.1.0-rc.45')],
    ['a non-canonical version', { ...recordFor('0.1.0-beta.1') }],
    ['a tag other than v plus the version', { ...good, tag: 'v0.1.0-rc.45' }],
    ['a short source commit', { ...good, sourceCommit: 'c'.repeat(39) }],
    ['an uppercase source commit', { ...good, sourceCommit: 'C'.repeat(40) }],
  ]) {
    const packageVersion = label === 'a non-canonical version' ? '0.1.0-beta.1' : version;
    await assert.rejects(observeWarrenPackage(await installed(t, packageVersion, record)), /release record is not valid/, label);
  }
});
