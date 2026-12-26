import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertPlanningProof, planningFacts, specificationRules, validatePlanning } from '../../plugin-src/shared/resources/protocol/current/planning.js';

const model = '## Failure model\nRefuse concurrent writers.';
const row = '| R1 | AC1 output | matches | differs | unit test |';
const spec = (criteria, failure = model, rubric = row) =>
  [failure, '## Acceptance Criteria', criteria, '## Rubric', rubric].join('\n');
const ac = '- AC1. Export the value.';
const rules = body => specificationRules(body, planningFacts(body));

test('literal markers at the margin, after dedent or four columns into an item do not open fences', () => {
  for (const marker of ['```', '~~~']) {
    for (const prefix of ['    ', '\t', '- Example\n\n      ', '- Example\nOutside\n\n    ']) {
      const body = spec(ac) + '\n' + prefix + marker + '\nAC2. Import the value.';
      assert.deepEqual(planningFacts(body).acceptance.map(item => item.id), ['AC1', 'AC2']);
    }
    assert.throws(() => planningFacts(spec(ac) + '\n   ' + marker), /Unclosed code fence/u);
  }
});

test('list fences hide samples for both extraction and lint, including nested and numbered items', () => {
  for (const [item, indent] of [['- Example\n\n    ', '    '], ['12. Example\n       ', '    '],
    ['- Outer\n  + Inner\n    ', '    '], ['* ', '  '], ['1) ', '   ']]) {
    const open = ac + '\n' + item + '~~~~text';
    const body = spec([open, indent + '~~~', indent + '````', indent + '~~~~ info',
      indent + 'AC9. Always robust.', indent + '~~~~~'].join('\n'));
    assert.deepEqual(planningFacts(body).acceptance.map(item => item.id), ['AC1']);
    assert.deepEqual(rules(body), []);
    assert.throws(() => planningFacts(spec(open)), /Unclosed code fence/u);
  }
});

test('setext boundaries exclude the title itself and following prose from each checked section', () => {
  for (const underline of ['-----', '   ===  ']) {
    const notes = 'Always useful\n' + underline + '\nAny example.';
    assert.deepEqual(rules(spec(ac + '\n' + notes, model, row + '\n' + notes)), []);
    assert.deepEqual(rules(spec(ac, '## Failure model\n' + notes)), ['Failure model section at line 1 is empty']);
    assert.deepEqual(rules(spec(ac, model + '\nNotes\n' + underline + '\nTODO')), []);
  }
});

test('standalone breaks and fenced or over-indented underlines leave the section open', () => {
  for (const separator of ['\n---', '~~~\nNotes\n===\n~~~', 'Notes\n    ---', '---']) {
    assert.match(rules(spec([ac, separator, 'Always wrong.'].join('\n'))).join(), /\(always\)/u);
  }
});

test('each repeated failure model is checked at its own heading, including grandfathered warnings', async () => {
  assert.deepEqual(rules(spec(ac, model + '\n' + model)), []);
  const body = spec(ac, model + '\n## Failure model\n~~~\nSample\n~~~\n  ## FAILURE MODEL ##\nTODO');
  const expected = ['Failure model section at line 3 is empty', 'Failure model section at line 7 is unresolved (TODO)'];
  assert.deepEqual(rules(body), expected);
  const strict = await validatePlanning(body);
  assert.equal(strict.passed, false);
  assert.equal(strict.diagnostic, expected.join('; '));
  const warned = await validatePlanning(body, { grandfathered: true });
  assert.equal(warned.passed, true);
  assert.deepEqual(warned.facts.warnings.map(message => message.split(': ').at(-1)), expected);
});

test('soft wraps hide only complete equal-length spans, including internal backticks and bounds', () => {
  const wrapped = '- AC1. Export ``a ` tick\nany\nrobust`` or `a\nalways`.';
  assert.deepEqual(rules(spec(wrapped).replaceAll('\n', '\r\n')), []);
  assert.deepEqual(rules(spec(ac, model, row + '\nCheck `wrapped\nany` here.')), []);
  const outside = '- AC1. Always ``3\nany\n2`` robust\nAny value.';
  assert.match(rules(spec(outside)).join(), /line 4 \(always\); line 6 \(robust\); line 7 \(any\)/u);
  assert.match(rules(spec('- AC1. Open ``code\nany`')).join(), /line 5 \(any\)/u);
});

test('unmatched delimiters cannot pair across structural boundaries', () => {
  for (const boundary of ['\n', '~~~\nsample\n~~~\n', '### Notes\n', '- Next ', 'AC2. ', '| Field |\n| --- |\n| ']) {
    const body = spec('- AC1. Open `code\n' + boundary + 'always`');
    assert.match(rules(body).join(), /\(always\)/u, boundary);
  }
  const rows = row.replace('output', 'output `') + '\n| R2 | always` | yes | no | test |';
  assert.match(rules(spec(ac, model, rows)).join(), /line 7 \(always\)/u);
});

test('fenced examples cannot add rubric fields or hide prose across a setext heading', () => {
  const rubric = 'R1. AC1 output\nPass: correct\nFail: wrong\nEvidence: test\n~~~\nPass: example\n~~~';
  assert.equal(planningFacts(spec(ac, model, rubric)).criteria[0].evidence, 'test');
  assert.match(rules(spec('- AC1. `always\nNotes`\n---')).join(), /line 4 \(always\)/u);
});

test('a rule after a rubric field does not turn that field into a heading', () => {
  const rubric = 'R1. AC1 output\nPass: correct\nFail: wrong\nEvidence: test\n---\nAlways wrong.';
  assert.match(rules(spec(ac, model, rubric)).join(), /line 11 \(always\)/u);
});

test('the Markdown helper is bound to planning proofs and prior bindings require revalidation', async () => {
  const body = spec(ac);
  const proof = await validatePlanning(body);
  assert.match(proof.binding.markdown, /^sha256:[a-f0-9]{64}$/u);
  const earlier = structuredClone(proof);
  delete earlier.binding.markdown;
  await assert.rejects(assertPlanningProof(earlier), /stale/u);
  await assertPlanningProof(earlier, body);
});

test('a later item cannot close the previous item’s fence', () => {
  assert.throws(() => planningFacts(spec(ac + '\n  ~~~text\n  sample\n- AC2. Always import.\n  ~~~text\n  example\n  ~~~')), /Unclosed code fence/u);
  assert.deepEqual(rules(spec(ac + '\n  ~~~\n\n  ~~~')), []);
});

test('a one-hyphen setext underline does not introduce a list continuation', () => {
  assert.deepEqual(rules(spec(ac + '\n\nDetails\n-\n\n    ~~~')), []);
});

test('a margin rule cannot promote the preceding list continuation to a heading', () => {
  const body = spec(ac + '\n  Always correct.\n---\n- AC2. Always report.');
  assert.match(rules(body).join(), /line 5 \(always\); line 7 \(always\)/u);
});

test('a field-like title outside a rubric row ends the preceding section', () => {
  const notes = 'Evidence: test output\n===\nAlways robust.';
  assert.deepEqual(rules(spec(ac + '\n' + notes, model + '\n## Failure model\n\n' + notes)), ['Failure model section at line 3 is empty']);
});

test('bare list items and list-relative headings break incomplete spans', () => {
  for (const pair of ['1. Display `mode\n2.\n   ', '  - Display `mode\n    ### Details\n    ']) {
    assert.match(rules(spec(ac + '\n' + pair + 'Always use `safe`.')).join(), /line 7 \(always\)/u);
  }
});

test('wrapped code in a field cannot continue into another field', () => {
  const rubric = '### R1 — Output\nPass: returns `ok\nFail: always returns `error`\nEvidence: tests';
  assert.match(rules(spec(ac, model, rubric)).join(), /line 8 \(always\)/u);
});

test('a wrapped pipeline is not a table row', () => {
  assert.deepEqual(rules(spec('- AC1. Run `cat file\n  | grep always`.')), []);
});

test('a fenced example ends the preceding field continuation', () => {
  const rubric = 'R1. Output\nPass: yes\nFail: no\nEvidence: test\n~~~\nsample\n~~~\nMore prose.';
  assert.equal(planningFacts(spec(ac, model, rubric)).criteria[0].evidence, 'test');
});

test('underlining an item title isolates its code spans without adding phantom indentation', () => {
  for (const underline of ['-', '---', '===']) {
    assert.match(rules(spec(ac + '\n- Display `mode\n  ' + underline + '\n  Always use `safe`.')).join(), /line 7 \(always\)/u);
    assert.deepEqual(rules(spec(ac + '\n- Details\n  ' + underline + '\n\n      ~~~')), []);
  }
});

test('pipes in wrapped commands and setext titles outside tables stay in their blocks', () => {
  assert.deepEqual(rules(spec('- AC1. Run `cat file\n  | grep always | sort`.')), []);
  const notes = '\n\n|| (logical OR)\n===\nAlways report.';
  assert.deepEqual(rules(spec(ac + notes, '## Failure model' + notes)), ['Failure model section at line 1 is empty']);
});

test('a table header and separator establish row boundaries with optional outer pipes', () => {
  for (const table of [
    '| Example |\n| --- |\n| Display `mode\n| Always use `safe`.',
    'Example | Result\n:--- | ---:\nDisplay `mode | ok\nAlways use `safe`. | ok',
  ]) assert.match(rules(spec(ac + '\n\n' + table)).join(), /line 9 \(always\)/u);
});

test('an inline span at item start is not a fence with a backtick in its info string', () => {
  assert.deepEqual(rules(spec(ac + '\n- ```a `` any``` is supported.')), []);
  assert.match(rules(spec(ac + '\n- ```a `` any``` always works.')).join(), /line 5 \(always\)/u);
});

test('empty items use one space of padding and end at a blank line', () => {
  for (const marker of ['-', '-  ', '1.', '1.   ']) {
    const pad = ' '.repeat(marker.trim().length + 1);
    assert.throws(() => planningFacts(spec(ac + '\n' + marker + '\n' + pad + '~~~\nAC2. Always report.\n~~~')), /Unclosed code fence/u);
    assert.deepEqual(rules(spec(ac + '\n' + marker + '\n\n    ~~~')), []);
  }
});

test('literal marker padding is measured before trimming trailing whitespace', () => {
  assert.deepEqual(rules(spec(ac + '   \n\n      ~~~')), []);
  assert.deepEqual(rules(spec('- AC1. Run `cat file\n  | grep always |\n  sort`.')), []);
});

test('a margin wrap can continue a pipeline without starting a table', () => {
  assert.deepEqual(rules(spec('- AC1. Run `cat file\n| grep always | sort`.')), []);
});

test('one-column bodies and consecutive headerless rows isolate unmatched ticks', () => {
  const rows = '| Display `mode | ok |\n| Always use `safe`. | ok |';
  assert.match(rules(spec(ac + '\n\n' + rows)).join(), /line 7 \(always\)/u);
  const column = '| Example |\n| --- |\nDisplay `mode\n| Always use `safe`. |';
  assert.match(rules(spec(ac + '\n\n' + column)).join(), /line 9 \(always\)/u);
});

test('a rule after a headerless table leaves the section open', () => {
  const body = spec('| AC1 | Export. |\n| Note | Always report. |\n---\n- AC2. Any value.');
  assert.match(rules(body).join(), /line 5 \(always\); line 7 \(any\)/u);
});

test('a short table delimiter does not create a list margin', () => {
  assert.deepEqual(rules(spec(ac + '\n\nKey | Value\n- | -\n  Name | Value\n\n    ~~~')), []);
});

test('headerless rows can omit trailing pipes before a rule and between requirements', () => {
  for (const prefix of ['| AC1 | Export.\n', ac + '\n']) {
    assert.match(rules(spec(prefix + '| Note | Always report.\n---\n- AC2. Any value.')).join(), /line 5 \(always\); line 7 \(any\)/u);
  }
  const rows = '| AC1 | Export.\n| Example | Display `mode\n| Note | Always use `safe`.\n| AC2 | Import.';
  assert.match(rules(spec(rows)).join(), /line 6 \(always\)/u);
  assert.match(rules(spec(ac + '\n\nExample\n| --- |\nDisplay `mode\n| Always use `safe`. |')).join(), /line 9 \(always\)/u);
});

test('a list table ends at dedent and cannot absorb a title or wrapped criterion', () => {
  const sample = '\n\n  | Input | Error |\n  | --- | --- |\n  | empty | missing |';
  const failure = model + '\n## Failure model\n- Refuse these inputs' + sample + '\nNotes\n===\nTODO';
  assert.deepEqual(rules(spec(ac + sample + '\nAC2. Run `file\nalways`.', failure)), []);
});

test('a bare list marker after a table starts an item before its sample fence', () => {
  const body = spec('| AC1 | Export. |\n| Note | Example |\n-\n    ~~~\n    AC9. Sample.\n    ~~~');
  assert.deepEqual(planningFacts(body).acceptance.map(item => item.id), ['AC1']);
});

test('a plain setext title can end a rubric after a delimited table', () => {
  const table = '| ID | Criterion | Pass | Fail | Proof |\n|---|---|---|---|---|\n' + row;
  assert.deepEqual(rules(spec(ac, model, table + '\nNotes\n===\nAlways report.')), []);
});
