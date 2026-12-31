import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { safe, readable } from '../server/redact.js';
import { documents } from '../server/documents.js';
import { lane } from '../server/findings.js';

function* cases() {
  yield '## Credentials\nRotate them every month.\n\na multiword demo123\n---';
  yield '## Credentials\nRotate them every month.\n\na multiword demo123';
  yield '## Authorization\nSee the login flow\n- demo123';
  yield '## Passphrase\nfirst demo123\n---\nnext demo456';
  for (const label of [
    'DB_PASSWORD',
    'SERVICE_TOKEN',
    'private_key',
    'session_id',
    'API_KEY',
    'client_secret',
  ]) {
    for (const [left, right] of [
      ['', ''],
      ['"', '"'],
      ["'", "'"],
      ['`', '`'],
    ]) {
      const key = left + label + right;
      yield '- name: ' + key + '\n  value: demo123';
      yield '```yaml\n- name: ' + key + '\n  # retained\n  value: |\n    demo123\n    demo456\n```';
      yield '- value: demo123\n  name: ' + key;
      yield '{\n "name": ' + key + ',\n "value": "demo123"\n}';
      yield '{"value":"demo123","name":' + key + '}';
      yield 'export ' + key + '=demo123';
    }
  }
  for (const label of [
    'Password (staging)',
    'Staging admin password',
    'Operator volume passphrase (LUKS)',
    'Password for staging',
    'Review API Key',
  ]) {
    yield label + ': demo123';
    yield '| ' + label + ' | demo123 |';
    yield 'Account | **' + label + '** | State\n---|---|---\nme | demo123 | OK\nyou | demo456 | OK';
    yield 'The ' + label + ' is demo123';
  }
  for (const label of [
    'Authorization token',
    'Session access token',
    'Password reset token',
    'Authorization API key',
    'Client secret key',
    'Token secret (prod)',
  ]) {
    yield 'Account | ' + label + '\n---|---\nme | demo123\nother | demo456';
    yield '| **' + label + '** | demo123 |';
  }
  for (const name of ['DB_PASSWORD', 'API_TOKEN', 'session_id'])
    for (const reversed of [false, true]) {
      const sensitive = reversed ? { value: 'demo123', name } : { name, value: 'demo123' };
      const plain = { name: 'USER', value: 'normal' };
      for (const rows of [
        [sensitive, plain],
        [plain, sensitive],
        [plain, sensitive, plain],
      ]) {
        const compact = JSON.stringify(rows);
        yield compact;
        yield JSON.stringify(rows, null, 2);
        yield compact.replace(',"value":"demo123"', ',\n"value":"demo123"');
        yield compact.replace('"demo123","name"', '"demo123",\n"name"');
      }
    }
  yield 'Sign in with token demo123';
  yield 'Connect using API key demo123';
  yield '## Credentials\n\n```\ndemo123\ndemo456\n```';
  for (const heading of [
    '## Passphrase',
    '# Password ##',
    '### **API Key**',
    '## Staging admin password',
    'Passphrase\n===========',
    '## Authorization token',
    '## Credentials',
  ]) {
    for (const body of [
      'one demo123 two three',
      '- demo123\n- demo456',
      '1. demo123\n2. demo456',
      '> a multi word demo123',
      'demo123\n\nsecond line demo456',
      '```txt\n# opaque\ndemo123\n```',
      '* first demo123\n* next demo456',
    ]) {
      yield heading + '\n\n' + body + '\n\n# Next section\nPublic text';
    }
  }
  yield 'Log in with password demo123';
  yield 'Use password demo123 for sign-in.';
  yield 'The staging password is demo123';
  yield 'The staging password is\n  demo123';
  yield '---\r\n- name: DB_PASSWORD\r\n  value: >-\r\n    demo123\r\n---';
}
test('one credential policy protects records, tables and prose on both output paths', () => {
  for (const value of cases())
    for (const show of [readable, safe]) {
      assert.doesNotMatch(show(value), /demo\d/, value);
      assert.match(show(value), /withheld/, value);
    }
});
test('document projection and review fields never serialize protected example values', async () => {
  const text = [...cases()].join('\n\n');
  const bytes = Buffer.from(text);
  const hash = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
  const state = {
    decisions: [{ documents: { 'design.md': { hash } } }],
    boundaryReviewHistory: [],
    jobs: {},
  };
  const files = await documents({ store: { get: async () => bytes } }, state, false);
  const findings = [...cases()].map((failureScenario) => ({ failureScenario }));
  const report = lane(
    { provider: 'local', results: [{ hash }] },
    new Map([[hash, { findings }]]),
    files[0],
    new Map(),
  );
  assert.ok(files[0].body && report.items.length > 100);
  assert.doesNotMatch(JSON.stringify({ files, report }), /demo\d/);
});
test('ordinary documentation after a credential record or under a policy heading stays navigable', () => {
  const rows = [
    '## Authorization',
    'See the login flow',
    '',
    'Account | Authorization status',
    '--- | ---',
    'Operator | Approved',
    'Reviewer | Pending',
    '',
    '## Session ID policy',
    'A password is required.',
    '- name: COLOR',
    '  value: green',
  ].join('\n');
  assert.equal(readable(rows), rows);
  assert.ok(readable('- name: DB_PASSWORD\n  value: demo123\n' + rows).endsWith(rows));
});

test('policy headings and explanatory table cells stay readable without exposing assignments', () => {
  const policy = [
    '## Credentials',
    '',
    'Rotate them every month.',
    '',
    '## Authorization',
    'Authorization is enforced at the ingress.',
    '',
    'Evidence | Notes',
    '---|---',
    'R3 | Response inspection for the access token',
    'R4 | Protect a seeded secret',
    'R5 | Check the password policy',
  ].join('\n');
  assert.equal(readable(policy), policy);
  for (const label of ['Password', 'Credentials', 'Authorization', 'API key']) {
    assert.doesNotMatch(readable('## ' + label + '\n\ndemo123'), /demo123/);
    assert.doesNotMatch(readable('## ' + label + '\n\npassword: demo123'), /demo123/);
  }
});

test('credential sections stop at the next heading and leave the rubric navigable', async () => {
  const rubric =
    '## Password storage\n\n| Row | Rule |\n|---|---|\n| R12 | Verify password hashing and password storage. |';
  const source = '## Passphrase\n\nfirst demo123\n\n- next demo456\n\n' + rubric;
  const bytes = Buffer.from(source);
  const hash = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
  const [file] = await documents(
    { store: { get: async () => bytes } },
    { decisions: [{ documents: { 'spec.md': { hash } } }], boundaryReviewHistory: [], jobs: {} },
    false,
  );
  assert.ok(file.body.endsWith(rubric));
  assert.doesNotMatch(file.body, /demo\d/);
  assert.equal(readable(rubric), rubric);
});
