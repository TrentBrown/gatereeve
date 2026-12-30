import test from 'node:test';
import assert from 'node:assert/strict';
import { retained } from './retained.js';
import { readable, safe } from '../server/evidence.js';
import { requestsFor } from '../server/authority.js';
import { verdictFor } from '../client/rounds.js';
import { overall } from '../client/gates.js';
test('credential header works in every column without boundary pipes', () => {
  for (const field of [
    'Password',
    '**Password**',
    'API Key',
    '`DB_PASSWORD`',
    'access token',
    'Secret key',
  ]) {
    for (const header of ['Account | ' + field, field + ' | Account', 'A | ' + field + ' | B']) {
      for (const fn of [safe, readable])
        assert.doesNotMatch(fn(header + '\n--- | ---\nadmin | demo123\nmore | demo124'), /demo12/);
    }
  }
});
test('command flags and XML elements do not bypass document redaction', () => {
  for (const text of [
    '<password>demo123</password>',
    'docker login --password demo123',
    '<password>\ndemo123\n</password>',
    'export SERVICE_TOKEN="demo123"',
  ])
    assert.doesNotMatch(readable(text), /demo123/);
});
test('closure withdraws the request for the affected PR only', () => {
  const s = {
    pendingDecisions: [],
    candidate: { hash: 'c' },
    externalBlocker: {
      candidate: { hash: 'c' },
      blocker: 'required-review',
      ownerRepo: 'test/atlas',
      repository: 'app',
      number: 7,
      event: 'blocked',
    },
  };
  const close = {
    type: 'PUBLICATION_INVALIDATED',
    payload: { observed: 'CLOSED', repository: 'app', number: 7, candidate: 'c' },
  };
  const events = [{ type: 'MERGE_BLOCKED', hash: 'blocked', payload: s.externalBlocker }, close];
  assert.deepEqual(requestsFor(s, false, false, undefined, events), []);
  close.payload.number = 8;
  assert.equal(requestsFor(s, false, false, undefined, events).length, 1);
});
test('a partially completed review knows earlier blockers but has no final count', async () => {
  const r = (await retained(2, { pending: 'first1' })).detail.rounds.at(-1);
  assert.equal(r.count, null);
  const reports = r.lanes.find((l) => l.name === 'second').items.filter((x) => x.blocking);
  assert.equal(reports.length, 2);
  assert.ok(reports.some((x) => x.title === 'Duplicate chunk'));
});
test('a running verification supersedes previous clearance until reconciled', async () => {
  const { rounds, log } = (await retained(7, { running: true })).detail;
  const r = rounds.at(-1);
  assert.equal(verdictFor(r).verdict, 'Unknown');
  for (const gate of ['verification', 'code-health']) {
    const entry = overall(r.checks.filter((c) => c.name === gate));
    assert.equal(entry.status, 'Pending');
    assert.equal(log.find((x) => x.id === entry.trace).round, r.id);
  }
});
test('opted-out health is still readable and cannot block the review loop', async () => {
  const r = (await retained(7, { disabled: true })).detail.rounds.at(-1);
  assert.ok(r.checks.some((c) => c.name === 'code-health' && c.status === 'FAIL'));
  assert.equal(verdictFor(r).verdict, 'PASS');
  const failed = (await retained(7, { disabled: true, failedParent: true })).detail.rounds.at(-1);
  assert.equal(verdictFor(failed).verdict, 'Blocked');
  assert.equal(verdictFor({ ...r, qualified: false }).verdict, 'Unknown');
});
