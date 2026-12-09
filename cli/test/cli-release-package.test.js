import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  assertCliPackageCandidate,
  cliPackageCandidate,
  inspectCliReleasePackage,
} from '../src/plugin/cli-release-package.js';
import { writeCliPackage } from './helpers/cli-package-fixture.js';

const tag = 'v0.1.0-rc.46';
const sourceCommit = '1234567890abcdef1234567890abcdef12345678';
const release = { sourceTag: tag, sourceCommit };

test('R4 a stamped pack:release package for the release is accepted with its exact identity', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cli-package-'));
  const path = await writeCliPackage(directory, { tag, sourceCommit });
  const identity = await inspectCliReleasePackage(path, release);
  const bytes = await readFile(path);
  assert.deepEqual(identity, {
    filename: 'quality-code-gatereeve-0.1.0-rc.46.tgz',
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    version: '0.1.0-rc.46',
  });
  assert.deepEqual(cliPackageCandidate(identity), { path: `cli/${identity.filename}`, ...identity });
  assertCliPackageCandidate(cliPackageCandidate(identity), '0.1.0-rc.46');
});

test('R4 a package that is not this release\'s stamped package is refused', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cli-package-'));
  const record = { schemaVersion: 1, tag, version: '0.1.0-rc.46', sourceCommit };
  const cases = [
    [{ manifestVersion: '0.1.0' }, /CLI package version 0\.1\.0 differs/u],
    [{ manifestVersion: '0.1.0-rc.45' }, /differs from release version/u],
    [{ record: null }, /no readable release record/u],
    [{ record: { ...record, tag: 'v0.1.0-rc.45' } }, /release record does not name/u],
    [{ record: { ...record, version: '0.1.0-rc.45' } }, /release record does not name/u],
    [{ record: { ...record, sourceCommit: 'f'.repeat(40) } }, /release record does not name/u],
    [{ record: { ...record, extra: true } }, /release record does not name/u],
    [{ record: { ...record, schemaVersion: 2 } }, /release record does not name/u],
    [{ record: ['not', 'an', 'object'] }, /release record does not name/u],
  ];
  for (const [index, [options, pattern]] of cases.entries()) {
    const path = await writeCliPackage(join(directory, String(index)), { tag, sourceCommit, ...options });
    await assert.rejects(inspectCliReleasePackage(path, release), pattern, JSON.stringify(options));
  }
  const notTgz = join(directory, 'package.tar');
  await writeFile(notTgz, 'x');
  await assert.rejects(inspectCliReleasePackage(notTgz, release), /not a \.tgz file/u);
  const corrupt = join(directory, 'corrupt.tgz');
  await writeFile(corrupt, 'not gzip');
  await assert.rejects(inspectCliReleasePackage(corrupt, release));
});

test('R4 candidates.cli is absent or exactly the sealed shape', () => {
  const valid = {
    path: 'cli/quality-code-gatereeve-0.1.0-rc.46.tgz',
    filename: 'quality-code-gatereeve-0.1.0-rc.46.tgz',
    bytes: 10,
    sha256: 'a'.repeat(64),
    version: '0.1.0-rc.46',
  };
  assertCliPackageCandidate(undefined, '0.1.0-rc.46');
  assertCliPackageCandidate(valid, '0.1.0-rc.46');
  for (const invalid of [
    null,
    { ...valid, extra: 1 },
    { ...valid, path: 'desktop/x.tgz' },
    { ...valid, filename: 'x.zip', path: 'cli/x.zip' },
    { ...valid, filename: '../x.tgz', path: 'cli/../x.tgz' },
    { ...valid, bytes: 0 },
    { ...valid, sha256: 'A'.repeat(64) },
    { ...valid, sha256: ['a'.repeat(64)] },
    { ...valid, sha256: { toString: () => 'a'.repeat(64) } },
    { ...valid, version: '0.1.0-rc.45' },
  ]) assert.throws(() => assertCliPackageCandidate(invalid, '0.1.0-rc.46'), /CLI package candidate is invalid/u);
});
