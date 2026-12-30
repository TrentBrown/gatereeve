import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, cp, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

test('acceptance image has a closed source tree for the CLI observer imports', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'observer-context-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const docker = await readFile('../../Dockerfile.acceptance', 'utf8');
  const ignore = await readFile('../../.dockerignore', 'utf8');
  assert.doesNotMatch(ignore, /^apps(?:\/web(?:\/server)?)?\/?$/m);
  for (const tree of ['apps/web/server', 'plugin-src']) {
    assert.ok(docker.split('\n').includes('COPY ' + tree + ' ./' + tree));
    await cp('../../' + tree, join(root, tree), { recursive: true });
  }
  execFileSync(process.execPath, ['--input-type=module', '-e', "import './apps/web/server/observe.js'"], {
    cwd: root,
  });
});
