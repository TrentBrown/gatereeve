import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const root = resolve(import.meta.dirname, '../..');
const run = promisify(execFile);
const workflow = () => readFile(resolve(root, '.github/workflows/coordinated-release-finalize.yml'), 'utf8');
const SEAL = '- name: Seal checksums, update metadata, exact assets, and publication plan';
const PACK = '- name: Pack the stamped operator CLI tarball at the pinned source';

test('R4 primary finalization packs the stamped CLI at the pinned source and seals it, never pushing the tag', async () => {
  const source = await workflow();
  assert.match(source, /- uses: actions\/checkout@v7\n\s+with:\n\s+ref: \$\{\{ inputs\.source_commit \}\}/u);
  const support = source.slice(source.indexOf('- id: cli-support'), source.indexOf(PACK));
  assert.match(support, /if \[\[ -f cli\/src\/plugin\/cli-release-package\.js \]\]; then\n\s+echo "supported=true"/u);
  assert.match(support, /echo "supported=false"/u);
  const pack = source.slice(source.indexOf(PACK), source.indexOf(SEAL));
  assert.match(pack, /if: \$\{\{ steps\.cli-support\.outputs\.supported == 'true' \}\}/u);
  assert.match(pack, /SOURCE_COMMIT: \$\{\{ inputs\.source_commit \}\}/u);
  assert.match(pack, /RELEASE_TAG: \$\{\{ inputs\.tag \}\}/u);
  const head = pack.indexOf('test "$(git rev-parse HEAD)" = "$SOURCE_COMMIT"');
  const tag = pack.indexOf('git tag "$RELEASE_TAG" "$SOURCE_COMMIT"');
  const packed = pack.indexOf('npm run pack:release --prefix cli -- "$RELEASE_TAG" "$RUNNER_TEMP/cli-package"');
  assert.ok(head > 0 && tag > head && packed > tag, 'HEAD check, then the local tag, then pack:release');
  assert.match(pack, /test "\$\(git rev-parse "\$RELEASE_TAG\^\{commit\}"\)" = "\$SOURCE_COMMIT"/u);
  assert.doesNotMatch(source, /git push|--follow-tags|contents: write/u);
  assert.match(source.slice(source.indexOf(SEAL)), /CLI_PACKAGE_SUPPORTED: \$\{\{ steps\.cli-support\.outputs\.supported \}\}/u);
});

// Runs the workflow's own seal script with a stub `node` that records its
// arguments.
async function seal({ supported, archives }) {
  const source = await workflow();
  const start = source.indexOf('        run: |\n', source.indexOf(SEAL)) + '        run: |\n'.length;
  const body = source.slice(start, source.indexOf('      - uses: actions/upload-artifact', start));
  const script = body.split('\n').map((line) => line.slice(10)).join('\n');
  const temp = await mkdtemp(join(tmpdir(), 'finalize-seal-'));
  await mkdir(join(temp, 'bin'));
  await mkdir(join(temp, 'cli-package'));
  for (const name of archives) await writeFile(join(temp, 'cli-package', name), 'tgz');
  await writeFile(join(temp, 'bin', 'node'), '#!/bin/bash\nprintf "%s\\n" "$@" >> "$ARGS_LOG"\n[[ "$1" == "-e" ]] && exit 0\necho "{}" \n');
  await chmod(join(temp, 'bin', 'node'), 0o755);
  const log = join(temp, 'args');
  try {
    // A socket-backed stdin can trigger .bashrc and replace the isolated stub PATH.
    await run('/bin/bash', ['--norc', '-c', script], {
      env: { PATH: `${join(temp, 'bin')}:/usr/bin:/bin`, RUNNER_TEMP: temp, ARGS_LOG: log, VERSION: 'v0.1.0-rc.47', CLI_PACKAGE_SUPPORTED: supported },
    });
  } catch (error) {
    return { failed: true, stderr: error.stderr, args: [] };
  }
  return { failed: false, args: (await readFile(log, 'utf8')).split('\n'), temp };
}

test('R4 the seal step passes --cli-package only for a supporting pinned source, with exactly one tarball', async () => {
  const supported = await seal({ supported: 'true', archives: ['quality-code-gatereeve-0.1.0-rc.47.tgz'] });
  assert.equal(supported.failed, false);
  const at = supported.args.indexOf('--cli-package');
  assert.ok(at > supported.args.indexOf('finalize-hosted') && supported.args[at + 1] === join(supported.temp, 'cli-package', 'quality-code-gatereeve-0.1.0-rc.47.tgz'));
  const legacy = await seal({ supported: 'false', archives: [] });
  assert.equal(legacy.failed, false);
  assert.ok(legacy.args.includes('finalize-hosted'));
  assert.equal(legacy.args.includes('--cli-package'), false, 'a pre-#271 source finalizes without the option');
  for (const archives of [[], ['a.tgz', 'b.tgz']]) {
    const refused = await seal({ supported: 'true', archives });
    assert.equal(refused.failed, true);
    assert.match(refused.stderr, /Expected exactly one packed CLI tarball/u);
  }
});
