import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, glob, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, matchesGlob, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';

const repo = resolve(import.meta.dirname, '../../..');

// Follow local JS imports including literal import() in test bodies and helpers.
// The image's npm ci and portable suite exercise packages and computed imports.
async function checkImports(root) {
  const entryPoints = await Array.fromAsync(glob('cli/test/**/*.{js,mjs,cjs}', { cwd: root }));
  assert.ok(entryPoints.includes('cli/test/current-autonomous.test.js'));
  await build({
    absWorkingDir: root,
    entryPoints,
    platform: 'node',
    packages: 'external',
    format: 'esm',
    bundle: true,
    splitting: true,
    outdir: 'out',
    write: false,
    logLevel: 'silent',
  });
}

test('CLI suite imports resolve with only the acceptance image sources', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'observer-context-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const docker = await readFile(join(repo, 'Dockerfile.acceptance'), 'utf8');
  const ignore = (await readFile(join(repo, '.dockerignore'), 'utf8')).split('\n').filter(Boolean);
  // Only mirror the path-preserving source COPYs. Never copy installed packages
  // or generated CLI resources from a developer checkout.
  for (const line of docker.split('\n')) {
    if (!/^COPY (cli|apps|plugin-src|ci)(?: |\/)/.test(line)) continue;
    const [, ...sources] = line.split(/\s+/);
    const destination = sources.pop();
    for (const source of sources) {
      const path = destination.endsWith('/') ? destination + source.split('/').at(-1) : destination;
      assert.equal(path, './' + source);
      await cp(join(repo, source), join(root, source), {
        recursive: true,
        filter(file) {
          const name = relative(repo, file);
          return !ignore.some((pattern) => matchesGlob(name, pattern));
        },
      });
    }
  }
  execFileSync(process.execPath, ['--input-type=module', '-e', "import './apps/web/server/observe.js'"], {
    cwd: root,
  });
  await checkImports(root);
  // Prove the former gap is detected even in a branch that never executes.
  await writeFile(
    join(root, 'cli/test/probe.js'),
    "export const load = () => import('../../apps/web/client/verdict.js');",
  );
  await assert.rejects(checkImports(root), /Could not resolve .*apps\/web\/client\/verdict\.js/);
});
