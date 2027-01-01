// Run in a managed verification check. Use a private staging directory for
// the CLI so npm's prepack lifecycle cannot change the checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = (cwd, file, ...args) => execFileSync(file, args, { cwd, encoding: 'utf8' }).trim();
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const root = process.cwd();
const commit = run(root, 'git', 'rev-parse', 'HEAD');
const version = process.argv[2] ? process.argv[2] + '.' + commit.slice(0, 8) : (await json('cli/package.json')).version + '-local.' + commit;
const temp = await mkdtemp(join(tmpdir(), 'verify-core-'));

async function inventory(folder) {
  const files = {};
  for (const path of (await readdir(folder, { recursive: true, withFileTypes: true }))) {
    if (path.isDirectory()) continue;
    assert(path.isFile());
    const file = join(path.parentPath, path.name);
    files[file.slice(folder.length + 1)] = createHash('sha256').update(await readFile(file)).digest('hex');
  }
  return files;
}

async function packCli() {
  const dir = join(temp, 'cli');
  for (const path of ['bin', 'scripts', 'src', 'package.json', 'README.md'])
    await cp(join(root, 'cli', path), join(dir, path), { recursive: true });
  const pkg = await json(join(dir, 'package.json'));
  await writeFile(join(dir, 'package.json'), JSON.stringify({ ...pkg, version }));
  await cp('plugin-src/shared/resources', join(temp, 'plugin-src/shared/resources'), { recursive: true });
  const archive = run(dir, 'npm', 'pack', '--offline', '--silent').split('\n').at(-1);
  run(temp, 'tar', '-xzf', join(dir, archive));
  assert.equal((await json(join(temp, 'package/package.json'))).version, version);
  const files = await inventory(join(temp, 'package'));
  assert(files['bin/workflow.js']);
  return files;
}

try {
  const dist = join(temp, 'dist');
  run(root, process.execPath, 'cli/bin/workflow.js', 'plugin', 'build', '--plugin-version', version,
    '--source-commit', commit, '--dist-root', dist, '--json');
  const cli = await packCli();
  // Exercise the unmodified copy-parity and MCP suite on this core-only distribution.
  await cp('cli/test/helpers', join(temp, 'cli/test/helpers'), { recursive: true });
  const suite = 'cli/test/current-measurement.test.js';
  await cp(suite, join(temp, suite));
  console.log(run(temp, process.execPath, '--test', suite));
  const plugins = {};
  for (const platform of ['codex', 'claude']) {
    const folder = join(dist, platform, 'agentic-development-workflow');
    assert.equal((await json(join(folder, '.workflow-build/provenance.json'))).sourceCommit, commit);
    const files = await inventory(folder);
    for (const [path, hash] of Object.entries(cli))
      if (path.startsWith('resources/protocol/')) assert.equal(files[path], hash, path);
    assert(files['resources/protocol/current/refresh-receipt.js']);
    plugins[platform] = files;
  }
  console.log(JSON.stringify({ commit, version, cli, plugins }));
} finally { await rm(temp, { recursive: true, force: true }); }
