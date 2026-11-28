// Live check for spec AC8 (rubric R8). Opt-in and not part of `npm test`: it
// calls the real vulnicide and Snyk, and each run consumes Snyk tests.
//
// Run from the repository root, with vulnicide 1.3.0 (d32d4cd) on PATH and
// Snyk authenticated:
//   GIT_CONFIG_GLOBAL=/dev/null node --test docs/issues/tb-dependency-scan-gate/evidence/live-check/live-check.test.js
//
// It runs `gate.execute ["dependency-scan"]` on a fixture repository whose
// base is fixtures/base, for two branches: fixtures/bad (adds lodash@4.17.20,
// expected FAIL) and fixtures/good (adds is-number@7.0.0, expected PASS). For
// each it writes to out/<name>/: the gate result, and every retained artifact
// (the vulnicide requests on stdin and responses on stdout), with the
// fixture root replaced by <fixture>, the temporary directory (the scratch
// root) by <tmp> and the home directory by ~.
//
// With LIVE_CHECK_OUT=none it writes nothing, so it can run as a verification
// check on a clean candidate tree; the assertions are the same.
import '../../../../../cli/test/helpers/private-scratch.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixture, branchWith, candidate } from '../../../../../cli/test/helpers/lightweight-fixture.js';

const here = dirname(fileURLToPath(import.meta.url));
const record = process.env.LIVE_CHECK_OUT !== 'none';
const files = async name => ({
  'package.json': await readFile(join(here, 'fixtures', name, 'package.json'), 'utf8'),
  'package-lock.json': await readFile(join(here, 'fixtures', name, 'package-lock.json'), 'utf8'),
});
const temps = [...new Set([realpathSync(tmpdir()), tmpdir()])];
const redact = (text, root) => temps.reduce((value, temp) => value.split(temp).join('<tmp>'), text.split(root).join('<fixture>')).split(homedir()).join('~');

for (const [name, expected] of [['bad', 'FAIL'], ['good', 'PASS']]) {
  test(`live ${name}: real vulnicide gives ${expected}`, { timeout: 1800000 }, async t => {
    const f = await fixture(t, { files: await files('base') });
    const head = await branchWith(f, `topic-${name}`, await files(name));
    await candidate(f, 'SLICE', head);
    const outcome = await f.request('gate.execute', { gates: ['dependency-scan'] }, `live-${name}`);
    const result = await f.core.store.json(outcome.event.payload.results[0]);
    if (record) {
      const out = join(here, 'out', name);
      await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
      await writeFile(join(out, 'result.json'), `${redact(JSON.stringify(result, null, 2), f.root)}\n`);
      for (const [index, ref] of result.artifacts.entries()) {
        const bytes = (await f.core.store.get(ref)).toString('utf8');
        await writeFile(join(out, `artifact-${index}-${ref.hash.slice(7, 19)}.${ref.format === 'json' ? 'json' : 'txt'}`), redact(bytes, f.root));
      }
    }
    console.log(name, result.outcome, result.summary);
    assert.equal(result.outcome, expected);
  });
}
