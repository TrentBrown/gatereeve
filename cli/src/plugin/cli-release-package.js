// The stamped operator CLI tarball a release publishes (#271). The conductor
// builds it with `pack:release`; finalization seals its identity into the
// publication plan, and the Desktop prerelease surface uploads it.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { withScratch } from '../storage.js';
import { parseReleaseTag } from './release.js';

const run = promisify(execFile);
const SHA256 = /^[a-f0-9]{64}$/u;
const RECORD_KEYS = ['schemaVersion', 'sourceCommit', 'tag', 'version'];

async function readPackedJson(root, path, label) {
  try {
    return JSON.parse(await readFile(join(root, 'package', path), 'utf8'));
  } catch {
    throw new Error(`CLI package has no readable ${label} (${path})`);
  }
}

// Refuses unless the archive is a pack:release package for exactly this
// release: package.json carries the release version and the release record
// names this tag, version and source commit.
export async function inspectCliReleasePackage(packagePath, { sourceTag, sourceCommit }) {
  const path = resolve(packagePath);
  const filename = basename(path);
  const details = await stat(path);
  if (!details.isFile() || !filename.endsWith('.tgz')) throw new Error(`CLI package is not a .tgz file: ${path}`);
  const { version } = parseReleaseTag(sourceTag);
  const bytes = await readFile(path);
  const [manifest, record] = await withScratch({ purpose: 'cli-release-package' }, async ({ path: scratch }) => {
    await run('tar', ['-xzf', path, '-C', scratch]);
    return [
      await readPackedJson(scratch, 'package.json', 'package.json'),
      await readPackedJson(scratch, 'resources/package-release.json', 'release record'),
    ];
  });
  if (manifest?.version !== version) {
    throw new Error(`CLI package version ${manifest?.version} differs from release version ${version}`);
  }
  if (
    record === null
    || typeof record !== 'object'
    || Array.isArray(record)
    || JSON.stringify(Object.keys(record).sort()) !== JSON.stringify(RECORD_KEYS)
    || record.schemaVersion !== 1
    || record.tag !== sourceTag
    || record.version !== version
    || record.sourceCommit !== sourceCommit
  ) throw new Error(`CLI package release record does not name ${sourceTag} at ${sourceCommit}`);
  return {
    filename,
    bytes: details.size,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    version,
  };
}

export function cliPackageCandidate(identity) {
  return { path: `cli/${identity.filename}`, ...identity };
}

// `candidates.cli` is absent (every release before #271) or exactly this shape.
export function assertCliPackageCandidate(value, releaseVersion) {
  if (value === undefined) return;
  if (
    value === null
    || typeof value !== 'object'
    || JSON.stringify(Object.keys(value).sort()) !== JSON.stringify(['bytes', 'filename', 'path', 'sha256', 'version'])
    || typeof value.filename !== 'string'
    || basename(value.filename) !== value.filename
    || !value.filename.endsWith('.tgz')
    || value.path !== `cli/${value.filename}`
    || !Number.isSafeInteger(value.bytes)
    || value.bytes < 1
    || typeof value.sha256 !== 'string'
    || !SHA256.test(value.sha256)
    || value.version !== releaseVersion
  ) throw new Error('Coordinated CLI package candidate is invalid');
}
