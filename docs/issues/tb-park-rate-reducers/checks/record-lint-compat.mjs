// R5 receipt: the CI record check's spec lint (warning mode) over every
// existing feature home, with this candidate's planning code and with the
// feature base's. Fails when any feature home's outcome changes, or when a
// warning-mode failure names the new post-acceptance rule. Prints every
// feature home with both outcomes and the new rule's warnings.
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const base = JSON.parse(readFileSync('.agentic-workflow.json', 'utf8')).repositories.repository.featureBaseSha;
const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const scratch = mkdtempSync(join(tmpdir(), 'record-lint-base-'));
try {
  // The feature base's protocol code, for the before outcome.
  const archive = spawnSync('git', ['archive', '--format=tar', base, 'plugin-src/shared/resources/protocol', 'plugin-src/shared/resources/storage'], { maxBuffer: 256 * 1024 * 1024 });
  if (archive.status !== 0) throw new Error(`git archive failed: ${archive.stderr}`);
  execFileSync('tar', ['-x', '-C', scratch], { input: archive.stdout });
  const lint = (root, home) => spawnSync(process.execPath, [join(root, 'plugin-src/shared/resources/protocol/current/planning-lint.js'), 'spec', home, '--specification-rules=warn'], { encoding: 'utf8' });
  console.log(`HEAD ${head}; feature base ${base}`);
  const failures = [];
  let homes = 0, warned = 0;
  for (const feature of readdirSync('docs/issues').sort()) {
    const home = join('docs/issues', feature);
    if (!existsSync(join(home, 'spec.md'))) continue;
    homes++;
    const after = lint('.', home), before = lint(scratch, home);
    const rule = after.stdout.split('\n').filter(line => /Rubric rows need evidence that exists only after acceptance/u.test(line));
    warned += rule.length ? 1 : 0;
    const same = after.status === before.status;
    const ruleFailure = /Rubric rows need evidence that exists only after acceptance/u.test(after.stderr);
    console.log(`${same && !ruleFailure ? 'PASS' : 'FAIL'}: ${home}: before ${before.status === 0 ? 'pass' : 'fail'}, after ${after.status === 0 ? 'pass' : 'fail'}${after.status ? ` (${after.stderr.trim().slice(0, 120)})` : ''}`);
    for (const line of rule) console.log(`  warning: ${line.slice(0, 300)}`);
    if (!same || ruleFailure) failures.push(home);
  }
  console.log(failures.length ? `FAIL: ${failures.length} feature home(s) changed outcome: ${failures.join(', ')}` : `PASS: ${homes} feature homes keep their record-lint outcome; ${warned} report the new rule as a warning`);
  process.exitCode = failures.length ? 1 : 0;
} finally { rmSync(scratch, { recursive: true, force: true }); }
