import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { safe, readable } from '../server/redact.js';
import { documents } from '../server/documents.js';
import { lane } from '../server/findings.js';

function* cases() {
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
