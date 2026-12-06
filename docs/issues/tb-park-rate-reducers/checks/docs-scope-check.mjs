// R7 receipt: each documentation surface states the changed rules, no surface
// keeps the old unconditional goal round-6 park, the new protocol module is in
// the inventory, the desktop staged copy matches a fresh stage, and no release
// file changed against the feature base. Prints what it checked.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const config = JSON.parse(readFileSync('.agentic-workflow.json', 'utf8'));
const base = config.repositories.repository.featureBaseSha;
const head = git('rev-parse', 'HEAD');
const failures = [];
const check = (ok, label) => { console.log(`${ok ? 'PASS' : 'FAIL'}: ${label}`); if (!ok) failures.push(label); };
const read = path => readFileSync(path, 'utf8').replace(/\s+/gu, ' ');
console.log(`HEAD ${head}; feature base ${base}`);

const surfaces = {
  'plugin-src/shared/resources/PROTOCOL.md': ['Goal round continuation (`goal-round-continuation/1`, issue #230)', 'ROUND_CONTINUATION', 'Policy `planning-facts/3` adds a third rule (issue #232)',
    'under autonomous-evaluator authority without a park', 'In the current feature\'s own folder (issue #236)', '`gatereeve run continue <file>`'],
  'plugin-src/shared/skills/goal/SKILL.md': ['**Review rounds.**', '`ROUND_CONTINUATION`', '**Spec rows.**', 'amend it in-mandate under autonomous-evaluator authority', '**Deliverables.**', '`gatereeve run continue <file>`', 'Never clear a park by changing autonomy'],
  'plugin-src/shared/resources/commands/spec-draft.md': ['Keeps post-acceptance steps out of boundary-reviewed rows', '`spec.validate` refuses such a row (issue #232)'],
  'plugin-src/shared/resources/commands/spec-validate.md': ['applies three rules', 'evidence that exists only after acceptance', 'recorded under autonomous-evaluator authority without a park'],
  'plugin-src/shared/resources/commands/pr-boundary.md': ['A goal run continues through rounds 6 to 10', '`ROUND_CONTINUATION`'],
  'plugin-src/shared/resources/policy/WORKFLOW.md': ['A goal run first continues through round 10'],
  'USER-GUIDE.md': ['`gatereeve run continue <file>`', 'continues through round 10', 'Supervised runs still stop at round 6'],
};
for (const [path, phrases] of Object.entries(surfaces)) {
  const text = read(path);
  for (const phrase of phrases) check(text.includes(phrase), `${path} states: ${phrase}`);
}
// The old unconditional wording: a goal run parks at round 6.
const old = [/round 6 hands back to the human \(a goal run parks[;)]/u, /at round 6 stop for the human \(continue, amend, waive or split; a goal run records `goal\.park`/u,
  /In a goal run the hand-back is `goal\.park` with the PR and round evidence/u,
  /A new revision past round 6 is refused without the human decision\. /u];
for (const path of [...Object.keys(surfaces), 'README.md', 'plugin-src/shared/skills/software-development-workflow/SKILL.md']) {
  const text = read(path);
  for (const pattern of old) check(!pattern.test(text), `${path} no longer states the old rule ${pattern.source.slice(0, 50)}`);
}
check(JSON.parse(readFileSync('plugin-src/contracts/workflow-inventory.json', 'utf8')) && read('plugin-src/contracts/workflow-inventory.json').includes('"current/round-continuation.js"'), 'inventory lists current/round-continuation.js');
// Release files: nothing a release thread owns changed.
const changed = git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean);
const release = changed.filter(path => /^RELEASING\.md$|^workflow-site\/releases\/|^\.github\/workflows\/[^/]*release|CHANGELOG|(^|\/)package(-lock)?\.json$|plugin\.json$|marketplace\.json$/u.test(path));
check(release.length === 0, `no release file changed (${changed.length} changed files; release-owned: ${release.join(', ') || 'none'})`);
// Desktop staged copy equals a fresh stage of plugin-src.
execFileSync(process.execPath, ['apps/desktop/scripts/stage-protocol.mjs'], { stdio: 'inherit' });
const drift = git('status', '--porcelain', '--', 'apps/desktop/resources');
check(drift === '', `apps/desktop/resources matches a fresh stage${drift ? `: ${drift}` : ''}`);
console.log(failures.length ? `FAIL: ${failures.length} check(s) failed` : 'PASS: documentation, inventory, desktop stage and release scope');
process.exitCode = failures.length ? 1 : 0;
