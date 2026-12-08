import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { planningFacts, planningReferences, validatePlanning, assertPlanningProof } from '../../plugin-src/shared/resources/protocol/current/planning.js';

const table = '# Spec\n## Failure model\nOne writer; others are refused.\n## Acceptance Criteria\n- **AC1.** Export the correct value.\n## Rubric\n| R1 | AC1 correctness | value is 42 | other value | unit test |\n';
const prose = '# Requirements\n## Failure model\nOne writer; others are refused.\n### AC1 — Export the correct value.\n### R1 — AC1 correctness\nPass: value is 42\nFail: other value\nEvidence: unit test\n';
test('planning facts preserve identities and evidence across Markdown layouts', () => {
  const a = planningFacts(table), b = planningFacts(prose);
  for (const key of ['acceptance', 'criteria']) assert.deepEqual(a[key].map(({ line, ...item }) => item), b[key].map(({ line, ...item }) => item));
  assert.notEqual(a.source, b.source, 'Actual approved document identities remain distinct');
  assert.ok(b.warnings.length);
});
test('ambiguous and missing definitions are never silently omitted', () => {
  for (const body of [table + '| R1 | duplicate | yes | no | test |', table.replace('**AC1.** Export the correct value.', 'AC1'), table.replace(' | unit test |', ' | |'), table + '\n```']) {
    assert.throws(() => planningFacts(body));
  }
  assert.throws(() => planningFacts('# Nothing to test'), /needs acceptance/);
  // Fact extraction shares the CommonMark fence rule (issue #143 sweep): a
  // sample criterion inside a four-backtick fence is not a definition.
  const sampled = planningFacts(table.replace('## Rubric', '````\n```\n- **AC9.** Sample only.\n```\n````\n## Rubric'));
  assert.deepEqual(sampled.acceptance.map(item => item.id), ['AC1']);
  assert.throws(() => planningFacts(table + '\n````\n```\n'), /Unclosed code fence/);
});
test('supporting tasks need no artificial criterion mapping but real references are validated', () => {
  const facts = planningFacts(table);
  assert.doesNotThrow(() => planningReferences({ 'issues.md': '# Investigate tool setup\nNo requirement claimed.' }, facts));
  assert.throws(() => planningReferences({ 'issues.md': 'Implements R9' }, facts), /unknown criterion/);
});
test('planning proof binds parser policy and failed extraction remains a failure', async () => {
  const proof = await validatePlanning(prose); await assertPlanningProof(proof);
  await assert.rejects(assertPlanningProof({ ...proof, binding: { ...proof.binding, parser: 'changed' } }), /stale/);
  const failed = await validatePlanning('no definitions');
  assert.equal(failed.passed, false); await assert.rejects(assertPlanningProof(failed));
});

// #254: a release that changes the validator's bytes leaves a proof of
// unchanged spec bytes current when the result is substantively the same.
test('a stale planning-proof binding refreshes in memory only for the same bytes and substantive facts', async () => {
  const body = prose;
  const proof = await validatePlanning(body); assert.equal(proof.passed, true);
  const stale = { ...proof, binding: { ...proof.binding, contracts: 'sha256:' + '0'.repeat(64) } };
  await assert.rejects(assertPlanningProof(stale), /stale/, 'no spec bytes: refuse');
  await assertPlanningProof(stale, body);
  await assertPlanningProof(stale, Buffer.from(body));
  await assertPlanningProof(proof, 'unrelated bytes are not consulted for a current binding');
  await assertPlanningProof({ ...stale, facts: { ...stale.facts, warnings: ['Reworded diagnostic'] } }, body);
  await assert.rejects(assertPlanningProof(stale, body + '\nChanged.\n'), /stale/, 'changed bytes: refuse');
  await assert.rejects(assertPlanningProof({ ...stale, passed: false }, body), /stale/);
  await assert.rejects(assertPlanningProof({ ...proof, passed: false }, body), /stale/, 'a failed proof refuses with a current binding too');
  await assert.rejects(assertPlanningProof({ ...stale, facts: undefined }, body), /stale/);
  await assert.rejects(assertPlanningProof({ ...stale, binding: { ...stale.binding, policy: 'planning-facts/2' } }, body), /stale/, 'another policy: refuse');
  for (const facts of [{ policy: 'planning-facts/2' }, { acceptance: [] }, { criteria: [{ ...stale.facts.criteria[0], pass: 'value is 43' }] }])
    await assert.rejects(assertPlanningProof({ ...stale, facts: { ...stale.facts, ...facts } }, body), /stale/, Object.keys(facts)[0]);
  // A spec that the current rules fail does not refresh, grandfathered or not as recorded.
  const unmodeled = prose.replace(/## Failure model\n[^\n]*\n/u, '');
  const grand = await validatePlanning(unmodeled, { grandfathered: true }); assert.equal(grand.passed, true);
  const staleGrand = { ...grand, binding: { ...grand.binding, parser: 'sha256:' + '1'.repeat(64) } };
  await assertPlanningProof(staleGrand, unmodeled);
  await assert.rejects(assertPlanningProof({ ...staleGrand, grandfathered: undefined }, unmodeled), /stale/);
});

// Issue #143, spec AC3-AC5: the failure-model section and the unbounded-wording lint.
import { specificationRules, grandfatheredSpecification, PLANNING_POLICY } from '../../plugin-src/shared/resources/protocol/current/planning.js';
const MODEL = '## Failure model\nHandled: one writer. Outside it: refuse with an error.\n';
const spec = (model, criteria = '- **AC1.** Export the correct value.', rubric = '| R1 | AC1 correctness | value is 42 | other value | unit test |') =>
  `# Spec\n${model}## Acceptance Criteria\n${criteria}\n## Rubric\n${rubric}\n`;
const rules = body => specificationRules(body, planningFacts(body));
test('the policy moved with the specification rules', () => { assert.equal(PLANNING_POLICY, 'planning-facts/3'); });
test('a spec needs a nonempty, resolved Failure model section (AC3)', async () => {
  assert.deepEqual(rules(spec(MODEL)), []);
  assert.deepEqual(rules(spec('## failure MODEL\nHandled conditions listed.\n')), [], 'heading matches case-insensitively');
  assert.deepEqual(rules(spec('   ## Failure model ##\nHandled conditions listed.\n')), [], 'an indented or closed ATX heading counts');
  assert.match(rules(spec('    ## Failure model\nIndented code, not a heading.\n')).join(), /needs a "## Failure model" section/u);
  assert.match(rules(spec('')).join(), /needs a "## Failure model" section/u);
  assert.match(rules(spec('### Failure model\nNot level two.\n')).join(), /needs a "## Failure model" section/u);
  assert.match(rules(spec('```\n## Failure model\n```\n')).join(), /needs a "## Failure model" section/u, 'a heading inside a fence does not count');
  assert.match(rules(spec('## Failure model\n\n   \n')).join(), /Failure model section at line 2 is empty/u);
  assert.match(rules(spec('## Failure model\n```\nonly code\n```\n')).join(), /line 2 is empty/u, 'fenced content alone is empty');
  assert.match(rules(spec('## Failure model\nTODO: name the handled conditions.\n')).join(), /line 2 is unresolved \(TODO\)/u);
  assert.deepEqual(rules(spec('## Failure model\nOne writer.\n```\nTODO example in a fence\n```\n')), [], 'a TODO inside a fence is example text');
  // A longer fence is not closed by a shorter run, a different character or a run with an info string.
  const sample = '````\n```\n## Failure model\nSample only.\n```\n~~~~\n```js\n````\n';
  assert.match(rules(spec(sample)).join(), /needs a "## Failure model" section/u, 'a sample heading inside a four-backtick fence does not count');
  assert.deepEqual(rules(spec(sample + MODEL)), []);
  assert.deepEqual(rules(spec(MODEL, '- **AC1.** Export the value.\n````\n```\nalways any\n```\n````')), [], 'sample wording inside a longer fence is not linted');
  // The section ends at the next level-1 or level-2 heading, not a level-3 one.
  assert.deepEqual(rules(spec('## Failure model\n### Handled\n- one writer\n')), []);
  const failed = await validatePlanning(spec(''));
  assert.equal(failed.passed, false); assert.match(failed.diagnostic, /Failure model/u);
});
test('criteria with unbounded wording need a same-line bound (AC4)', () => {
  for (const word of ['always', 'Any', 'all cases', 'never fails', 'converges', 'ROBUST']) {
    const problems = rules(spec(MODEL, `- **AC1.** Export the value ${word} way.`));
    assert.equal(problems.length, 1, word); assert.match(problems[0], new RegExp(`line 5 \\(${word.toLowerCase()}\\)`, 'u'));
  }
  for (const bound of ['within the failure model', 'at most 3 tries', 'at least once', 'up to the limit', 'no more than the cap', 'within one run', 'for 2 runs']) {
    assert.deepEqual(rules(spec(MODEL, `- **AC1.** Any retry succeeds ${bound}.`)), [], bound);
  }
  // Requirement identifiers are not numerals; code spans and fences are not linted.
  assert.equal(rules(spec(MODEL, '- **AC1.** Any retry succeeds.')).length, 1);
  assert.equal(rules(spec(MODEL, undefined, '| R1 | AC1 any value | value is right | other | test |')).length, 1);
  assert.deepEqual(rules(spec(MODEL, '- **AC1.** The `any` option is exported.')), []);
  assert.deepEqual(rules(spec(MODEL, '- **AC1.** The `` `any` `` and ``always`` spans are code.')), [], 'a longer code span may contain a backtick');
  assert.equal(rules(spec(MODEL, '- **AC1.** The ``code`` span ends, then any value.')).length, 1, 'text after a closed span is linted');
  // With the headings present, an AC appended under Changes is outside the linted sections.
  assert.deepEqual(rules(spec(MODEL) + '## Changes\n- **AC9.** Any retained label is shown.\n'), []);
  assert.deepEqual(rules(spec(MODEL, '- **AC1.** Export the value.\n```\nalways any\n```')), []);
  assert.deepEqual(rules(spec(MODEL, '- **AC1.** Export the value. Many companies anyway.')), [], 'whole words only');
  // Nested criterion lines are linted; text outside the two sections is not.
  assert.equal(rules(spec(MODEL, '- **AC1.** Export the value.\n  - It is always right.')).length, 1);
  assert.equal(rules(`# Spec\n${MODEL}## Acceptance Criteria\n- **AC1.** Export.\n## Acceptance Criteria\n- **AC2.** Import.\n  - It is always correct.\n## Rubric\n| R1 | AC1 | right | other | test |\n| R2 | AC2 | right | other | test |\n`).length, 1, 'every repeated criteria section is linted');
  assert.equal(rules(` # Spec\n${MODEL} ## Acceptance Criteria\n- **AC1.** Export the value.\n  - It is always right.\n ## Rubric\n| R1 | AC1 | right | other | test |\n`).length, 1, 'indented section headings are linted');
  assert.deepEqual(rules(`# Spec\n## Summary\nAlways robust, any case.\n${MODEL}## Acceptance Criteria\n- **AC1.** Export.\n## Rubric\n| R1 | AC1 | 42 | other | test |\n`), []);
  // One diagnostic lists every offending line.
  const problems = rules(spec(MODEL, '- **AC1.** Always export.\n- **AC2.** Export any value.', '| R1 | AC1 robust | right | other | test |\n| R2 | AC2 | right | other | test |'));
  assert.equal(problems.length, 1); assert.match(problems[0], /line 5 \(always\); line 6 \(any\); line 8 \(robust\)/u);
  // An alternative presentation without the headings lints its extracted lines.
  assert.equal(rules(`# Requirements\n${MODEL}### AC1 — Always export.\n### R1 — AC1 correctness\nPass: 42\nFail: other\nEvidence: test\n`).length, 1);
});
test('a grandfathered spec reports the rules as warnings; other specs fail (AC5)', async () => {
  const bad = spec('', '- **AC1.** Always export.');
  const warned = await validatePlanning(bad, { grandfathered: true });
  assert.equal(warned.passed, true); assert.equal(warned.grandfathered, true);
  assert.equal(warned.facts.warnings.filter(item => /^Grandfathered specification/u.test(item)).length, 2);
  assert.match(warned.facts.warnings.join(), /line 3 \(always\)/u);
  await assertPlanningProof(warned);
  const strict = await validatePlanning(bad);
  assert.equal(strict.passed, false); assert.equal(strict.grandfathered, undefined);
  assert.match(strict.diagnostic, /Failure model.*Unbounded wording.*line 3 \(always\)/u);
  // Grandfathering never hides a parse failure.
  assert.equal((await validatePlanning('no definitions', { grandfathered: true })).passed, false);
});
test('grandfathering follows exact spec bytes validated under an earlier policy (AC5)', async () => {
  const proofs = new Map([['old', { binding: { policy: 'planning-facts/1' }, passed: true }], ['oldFail', { binding: { policy: 'planning-facts/1' }, passed: false }],
    ['kept', { binding: { policy: PLANNING_POLICY }, grandfathered: true, passed: true }], ['new', { binding: { policy: PLANNING_POLICY }, passed: true }]]);
  const read = async ref => { if (!proofs.has(ref)) throw new Error('missing'); return proofs.get(ref); };
  const started = { type: 'STARTED', payload: { priorActive: 'sha256:prior' } };
  const validated = (hash, proof) => ({ type: 'SPEC_VALIDATED', payload: { spec: { hash }, proof } });
  const failed = (hash, proof) => ({ type: 'VALIDATION_FAILED', payload: { documents: { 'spec.md': { hash } }, proof } });
  const amended = (hash, proof) => ({ type: 'DECIDED', payload: { kind: 'amend', specValidation: { spec: { hash }, proof } } });
  assert.equal(await grandfatheredSpecification([started, validated('A', 'old')], 'A', read), true);
  assert.equal(await grandfatheredSpecification([started, failed('A', 'oldFail')], 'A', read), true, 'a failed earlier-policy validation counts');
  assert.equal(await grandfatheredSpecification([started, amended('A', 'old')], 'A', read), true, 'an amendment validation counts');
  assert.equal(await grandfatheredSpecification([started, validated('A', 'kept')], 'A', read), true, 'a grandfathered validation keeps its bytes grandfathered');
  assert.equal(await grandfatheredSpecification([started, validated('A', 'old')], 'B', read), false, 'a changed spec is held to the rules');
  assert.equal(await grandfatheredSpecification([started, validated('A', 'new')], 'A', read), false, 'a current-policy validation grandfathers nothing');
  assert.equal(await grandfatheredSpecification([started, validated('A', 'gone')], 'A', read), false, 'an unreadable proof grandfathers nothing');
  assert.equal(await grandfatheredSpecification([started], 'A', read), false, 'a resumed run without a record of its old spec is held to the rules');
});

test('the portable lint applies the rules as failures, or reports them on request (AC5)', async t => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const root = await mkdtemp(join(tmpdir(), 'gatereeve-portable-lint-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = new URL('../../plugin-src/shared/resources/scripts/lint_spec.py', import.meta.url).pathname;
  const run = (...args) => spawnSync('python3', [script, root, ...args], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  await writeFile(join(root, 'spec.md'), spec(''));
  const strict = run();
  assert.equal(strict.status, 1); assert.match(strict.stderr, /FAIL: Specification needs a "## Failure model" section/u);
  const warned = run('--specification-rules=warn');
  assert.equal(warned.status, 0, warned.stderr); assert.match(warned.stdout, /Warning: Specification rule \(reported, not enforced\): Specification needs/u);
  assert.equal(run('--unknown').status, 1, 'an unsupported option is refused');
  await writeFile(join(root, 'spec.md'), spec(MODEL));
  assert.equal(run().status, 0);
  // A parse failure still fails in warn mode.
  await writeFile(join(root, 'spec.md'), '# Nothing to test\n');
  assert.equal(run('--specification-rules=warn').status, 1);
});

// Issue #232: a boundary-reviewed rubric row cannot need evidence that exists
// only after acceptance.
const row = (pass, evidence, criterion = 'AC1 delivered') => spec(MODEL, undefined, `| R1 | ${criterion} | ${pass} | not met | ${evidence} |`);
test('a rubric row naming post-acceptance evidence fails spec validation (#232)', async () => {
  const cases = [['`goal.terminal` reports ready', 'goal.terminal'], ['the GOAL_READY event exists', 'GOAL_READY'], ['a REVIEW_PUBLISHED event', 'REVIEW_PUBLISHED'],
    ['checked after acceptance qualifies', 'after acceptance'], ['post-acceptance summary present', 'post-acceptance'], ['once acceptance is recorded', 'once acceptance'],
    ['comment posted after merge', 'after merge'], ['After merge: deployment smoke log', 'after merge'], ['After merge: marker file exists in the package', 'after merge'], ['the After merge: marker in prose', 'after merge'], ['logs after merge: smoke', 'after merge'], ['After merge: 10-minute deployment smoke log', 'after merge'], ['After merge: #230 closed', 'after merge'], ['After merge: (deploy log)', 'after merge'], ['after merge:10 runs', 'after merge'], ['post-merge package check', 'post-merge'], ['done after the PR merges', 'after the PR merges'], ['done after the pull request is merged', 'after the PR merges']];
  for (const [text, label] of cases) {
    for (const [pass, evidence, field] of [[text, 'unit test', 'Pass'], ['value is 42', text, 'Evidence']]) {
      const problems = rules(row(pass, evidence));
      assert.equal(problems.length, 1, `${label} in ${field}`);
      assert.match(problems[0], new RegExp(`R1 at line 7 \\(${field} names ${label.replace('.', '\\.')}\\)`, 'u'), `${label} in ${field}`);
      assert.match(problems[0], /Keep only pre-acceptance evidence .* or start the criterion with "After merge:"/u);
    }
  }
  // No exemption: a field that also names tests is still flagged.
  assert.equal(rules(row('tests pass and goal.terminal is ready-pr', 'tests')).length, 1);
  // A readback of the review publication, in one field or split across Pass and Evidence.
  for (const [pass, evidence] of [['`review.publish` readback shows the summary', 'receipt'], ['the readback succeeds', '`review.publish` receipt'],
    ['publish-review output', 'read back from the PR'], ['the publication is read-back', 'Verification']]) {
    assert.match(rules(row(pass, evidence)).join(), /names a readback of the review publication/u, `${pass} / ${evidence}`);
  }
  // ready-pr with a reference to this run's own status, in one field or across both.
  for (const [pass, evidence] of [['This run reaches ready-pr', 'receipt'], ['value is 42', 'Run status shows `ready-pr`'], ['status reports ready-pr', 'log'],
    ['the run\'s status is ready-pr', 'log'], ['the run ends at ready-pr', 'log'], ['ready-pr', 'this PR is open'], ['`ready-pr`', 'the run reports it'],
    ['the run reaches ready-pr', 'log'], ['the run shows ready-pr', 'log'], ['ready-pr', 'the run status log'], ['ready-pr', 'this pull request is open'],
    ['status shows ready-pr', 'log'], ['ready-pr', 'status shows it']]) {
    assert.match(rules(row(pass, evidence)).join(), /names this run's ready-pr state/u, `${pass} / ${evidence}`);
  }
  const failed = await validatePlanning(row('value is 42', 'receipt after acceptance'));
  assert.equal(failed.passed, false); assert.match(failed.diagnostic, /Rubric rows need evidence that exists only after acceptance, which no boundary review can see: R1 at line 7/u);
});
test('the post-acceptance rule passes After merge rows, operation names and the Criterion field (#232)', async () => {
  assert.deepEqual(rules(row('the package installs after merge', 'post-merge smoke log', 'After merge: package installs')), [], 'an After merge: row is checked after merge');
  for (const text of ['Tests cover `ready-pr` and `review.publish`', 'a fixture run reaches no ready-pr when a follow-up is open', 'goal `ready-pr` withheld for a non-goal run', 'Tests show `merge.execute` refuses a draft', 'the `After merge:` marker row is skipped', 'or mark it `After merge:`)', 'ends with ``After merge:``', 'tests of `authorize-merge`'])
    assert.deepEqual(rules(row(text, 'unit tests')), [], text);
  assert.deepEqual(rules(row('value is 42', 'unit test', 'AC1 goal.terminal after acceptance')), [], 'the Criterion field is not read by this rule');
  // The field-list rubric form is read the same way.
  const listed = `# Requirements\n${MODEL}## Acceptance Criteria\n- **AC1.** Deliver.\n## Rubric\n### R1 — AC1 delivered\nPass: PR open\nFail: closed\nEvidence: goal.terminal and review.publish readback\n`;
  assert.match(rules(listed).join(), /R1 at line 7 \(Evidence names goal\.terminal; Pass or Evidence names a readback/u);
  // A grandfathered spec reports the rule as a warning.
  const warned = await validatePlanning(row('value is 42', 'post-merge check'), { grandfathered: true });
  assert.equal(warned.passed, true); assert.match(warned.facts.warnings.join(), /Grandfathered specification .*R1 at line 7 \(Evidence names post-merge\)/u);
});
test('the planning lint CLI fails a spec with a post-acceptance rubric row (#232)', async t => {
  const { mkdtemp, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { execFile } = await import('node:child_process');
  const root = await mkdtemp(join(tmpdir(), 'planning-lint-'));
  await writeFile(join(root, 'spec.md'), row('value is 42', 'goal.terminal ready-pr receipt'));
  const lint = new URL('../../plugin-src/shared/resources/protocol/current/planning-lint.js', import.meta.url).pathname;
  const run = args => new Promise(resolve => execFile(process.execPath, [lint, ...args], (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr })));
  const failed = await run(['spec', root]);
  assert.equal(failed.code, 1); assert.match(failed.stderr, /FAIL: Rubric rows need evidence that exists only after acceptance, which no boundary review can see: R1 at line 7/u);
  const warned = await run(['spec', root, '--specification-rules=warn']);
  assert.equal(warned.code, 0); assert.match(warned.stdout, /Warning: Specification rule \(reported, not enforced\): Rubric rows need evidence/u);
});

test('a field-list rubric row is read with its wrapped lines (#232, feature review F2)', () => {
  const listed = `# Requirements\n${MODEL}## Acceptance Criteria\n- **AC1.** Deliver.\n## Rubric\n### R1 — AC1 delivered\nPass: PR open\nFail: PR closed\nEvidence: Verification output and\n  the review publication readback after acceptance\n\nA note after the row.\n`;
  const facts = planningFacts(listed);
  assert.equal(facts.criteria[0].evidence, 'Verification output and the review publication readback after acceptance');
  assert.match(rules(listed).join(), /R1 at line 7 \(Evidence names after acceptance; Pass or Evidence names a readback of the review publication\)/u);
  // A blank line ends the field; the note after it is not part of the row.
  assert.doesNotMatch(facts.criteria[0].evidence, /note/u);
  // A wrapped "After merge:" in a field-list Evidence is prose, so it is flagged; the code-span marker is not.
  const wrapped = listed.replace('  the review publication readback after acceptance', '  After merge: deployment log');
  assert.match(rules(wrapped).join(), /Evidence names after merge/u);
  assert.deepEqual(rules(listed.replace('  the review publication readback after acceptance', '  mark such rows `After merge:` instead')), []);
});

test('a phrase wrapped across lines or split by emphasis is still read; a numbered next row ends the field (#232, feature review round 2)', () => {
  const base = body => `# Requirements\n${MODEL}## Acceptance Criteria\n- **AC1.** Deliver.\n- **AC2.** More.\n## Rubric\n${body}`;
  const wrapped = base('### R1 — AC1 delivered\nPass: PR open\nFail: PR closed\nEvidence: deployment smoke log recorded after\n  merge of the PR\n### R2 — AC2 more\nPass: x\nFail: y\nEvidence: unit test\n');
  assert.match(rules(wrapped).join(), /R1 at line 8 \(Evidence names after merge\)/u);
  assert.match(rules(base('### R1 — AC1 delivered\nPass: PR open\nFail: PR closed\nEvidence: smoke log *after* **merge**\n### R2 — AC2 more\nPass: x\nFail: y\nEvidence: unit test\n')).join(), /Evidence names after merge/u);
  // A numbered list: "2. R2" right after R1's fields starts the next row.
  const numbered = base('1. R1 — AC1 delivered\n   - Pass: PR open\n   - Fail: PR closed\n   - Evidence: unit test\n2. R2 — AC2 more\n   - Pass: x\n   - Fail: y\n   - Evidence: unit test\n');
  const facts = planningFacts(numbered);
  assert.deepEqual(facts.criteria.map(row => [row.id, row.evidence]), [['R1', 'unit test'], ['R2', 'unit test']]);
});

test('every list form, spacing and code delimiter is read the same way (#232, feature review round 3)', () => {
  const base = body => `# Requirements\n${MODEL}## Acceptance Criteria\n- **AC1.** Deliver.\n- **AC2.** More.\n## Rubric\n${body}`;
  const second = 'R2 — AC2 more\n   - Pass: x\n   - Fail: y\n   - Evidence: unit test\n';
  // Numbered fields (codex F1) and a tight '*' bullet list (claude N4).
  assert.match(rules(base(`### R1 — AC1 delivered\n1. Pass: PR open\n2. Fail: PR closed\n3. Evidence: deployment smoke log after merge\n### ${second}`)).join(), /R1 at line 8 \(Evidence names after merge\)/u);
  const starred = base(`* R1 — AC1 delivered\n  * Pass: PR open\n  * Fail: PR closed\n  * Evidence: deployment smoke log after merge\n* ${second}`);
  assert.deepEqual(planningFacts(starred).criteria.map(row => row.id), ['R1', 'R2']);
  assert.match(rules(starred).join(), /R1 at line 8 \(Evidence names after merge\)/u);
  // Double spaces, a tab and inline code inside a phrase (codex F2).
  const cell = evidence => base(`| R1 | AC1 | PR open | closed | ${evidence} |\n| R2 | AC2 | x | y | unit test |\n`);
  for (const [evidence, label] of [['deployment receipt after  acceptance', 'after acceptance'], ['smoke log after the PR  merges', 'after the PR merges'],
    ['smoke log after `merge`', 'after merge'], ['the review publication read\tback', 'readback']])
    assert.match(rules(cell(evidence)).join(), new RegExp(label === 'readback' ? 'names a readback of the review publication' : `Evidence names ${label}`, 'u'), evidence);
  // The code-span marker wrapped across a line is still the marker (claude N5).
  assert.deepEqual(rules(base(`### R1 — AC1 delivered\nPass: PR open\nFail: PR closed\nEvidence: unit test; mark such rows \`After\n  merge:\` instead\n### ${second}`)), []);
  // The source text never enters serialized facts.
  assert.equal(JSON.stringify(planningFacts(starred).criteria[0]).includes('source'), false);
});

test('prose between two separate code spans is read, only a code span holding the marker is removed (#232, feature review round 4)', () => {
  const base = body => `# Requirements\n${MODEL}## Acceptance Criteria\n- **AC1.** Deliver.\n- **AC2.** More.\n## Rubric\n${body}`;
  const cell = evidence => base(`| R1 | AC1 | PR open | closed | ${evidence} |\n| R2 | AC2 | x | y | unit test |\n`);
  // Codex F1: the closing delimiter of one span and the opening of the next are not a marker span.
  for (const evidence of ['Compare `build.log` after merge: `deploy.log`', 'lone ` backtick after merge', '``a` after merge: `b``'])
    assert.match(rules(cell(evidence)).join(), /R1 at line 8 \(Evidence names after merge\)/u, evidence);
  // A real marker span, of any delimiter length and after an unclosed backtick, still names the marker.
  for (const evidence of ['`a` `After merge:` `b`', 'see ``After merge:`` rows', 'lone `` then `After merge:` rows'])
    assert.deepEqual(rules(cell(evidence)), [], evidence);
});
