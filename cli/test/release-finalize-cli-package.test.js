import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../..');

test('R4 primary finalization packs the stamped CLI at the pinned source and seals it, never pushing the tag', async () => {
  const source = await readFile(resolve(root, '.github/workflows/coordinated-release-finalize.yml'), 'utf8');
  assert.match(source, /- uses: actions\/checkout@v7\n\s+with:\n\s+ref: \$\{\{ inputs\.source_commit \}\}/u);
  const pack = source.slice(
    source.indexOf('- name: Pack the stamped operator CLI tarball at the pinned source'),
    source.indexOf('- name: Seal checksums, update metadata, exact assets, and publication plan'),
  );
  assert.match(pack, /SOURCE_COMMIT: \$\{\{ inputs\.source_commit \}\}/u);
  assert.match(pack, /RELEASE_TAG: \$\{\{ inputs\.tag \}\}/u);
  const head = pack.indexOf('test "$(git rev-parse HEAD)" = "$SOURCE_COMMIT"');
  const tag = pack.indexOf('git tag "$RELEASE_TAG" "$SOURCE_COMMIT"');
  const packed = pack.indexOf('npm run pack:release --prefix cli -- "$RELEASE_TAG" "$RUNNER_TEMP/cli-package"');
  assert.ok(head > 0 && tag > head && packed > tag, 'HEAD check, then the local tag, then pack:release');
  assert.match(pack, /test "\$\(git rev-parse "\$RELEASE_TAG\^\{commit\}"\)" = "\$SOURCE_COMMIT"/u);
  assert.doesNotMatch(source, /git push|--follow-tags|contents: write/u);
  const seal = source.slice(source.indexOf('- name: Seal checksums, update metadata, exact assets, and publication plan'));
  assert.match(seal, /cli_packages=\("\$RUNNER_TEMP"\/cli-package\/\*\.tgz\)/u);
  assert.match(seal, /test "\$\{#cli_packages\[@\]\}" -eq 1/u);
  assert.match(seal, /plugin release finalize-hosted \\\n\s+--cli-package "\$\{cli_packages\[0\]\}"/u);
});
