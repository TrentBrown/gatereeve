// A minimal stamped CLI tarball shaped like pack:release output (#271).
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function writeCliPackage(directory, {
  tag,
  sourceCommit,
  manifestVersion = tag.slice(1),
  record = { schemaVersion: 1, tag, version: tag.slice(1), sourceCommit },
  filename = `quality-code-gatereeve-${tag.slice(1)}.tgz`,
} = {}) {
  const stage = await mkdtemp(join(tmpdir(), 'cli-package-fixture-'));
  await mkdir(join(stage, 'package', 'resources'), { recursive: true });
  await writeFile(join(stage, 'package', 'package.json'), `${JSON.stringify({
    name: '@quality-code/gatereeve', version: manifestVersion,
  }, null, 2)}\n`);
  if (record !== null) {
    await writeFile(join(stage, 'package', 'resources', 'package-release.json'), `${JSON.stringify(record, null, 2)}\n`);
  }
  await mkdir(directory, { recursive: true });
  const path = join(directory, filename);
  await run('tar', ['-czf', path, '-C', stage, 'package']);
  return path;
}
