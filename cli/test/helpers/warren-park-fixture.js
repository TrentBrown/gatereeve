// Shared fixtures for the park handback channel tests (#224): a real host
// lifecycle ledger with one admitted workflow, and in-memory channels.
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { identity } from '../../../plugin-src/shared/resources/protocol/current/contracts.js';
import { storeKeyFor } from '../../../plugin-src/shared/resources/storage/run-stores.js';
import { WarrenLifecycle } from '../../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';

export const human = { kind: 'human-confirmed', instruction: 'Admit this bounded test workflow.', context: 'Test fixture only' };
const hash = text => identity(text);
export function admission(allowance = 0, issueId = 'issue-one') {
  const featureId = 'tb-issue-' + issueId;
  const stable = { tracker: 'github', host: 'github.com', repositoryId: 'repo-one', issueId, number: 7 };
  const snapshot = { stable, repository: 'example/project', title: 'Fixture', body: 'Test', state: 'open', updatedAt: '2026-12-02T00:00:00Z' };
  const p = { schemaVersion: 1, kind: 'gatereeve-issue-preparation', featureId, repository: 'example/project',
    issue: { schemaVersion: 1, stable, snapshot, snapshotId: identity(snapshot) },
    source: { branch: featureId, target: 'main', head: 'a'.repeat(40), base: 'b'.repeat(40) },
    artifacts: Object.fromEntries(['design.md', 'spec.md', 'issue-preparation.json'].map(name => [name, { hash: hash(name), path: 'docs/' + name, bytes: 10 }])),
    authority: { runId: 'run-one', store: { storeId: 'store-' + featureId, storeKey: storeKeyFor('github.com/example/project', featureId) },
      approvals: { design: hash('design'), spec: hash('spec'), validation: { hash: hash('validation') } } } };
  return { preparation: { ...p, preparationId: identity(p) }, warren: { instanceId: 'playpen-fixture', projectId: 'prj_fixture' },
    package: { version: '0.1.0', digest: hash('package') }, mandate: { goal: 'One fixture PR', constraints: ['No merge'] }, authority: human,
    continuationAllowance: allowance };
}
export const observe = id => ({ instanceId: 'playpen-fixture', projectId: 'prj_fixture', runId: id });

// One admitted workflow with a retained checkpoint and an ended first workload.
export async function ledgerFixture(t, { allowance = 0, issueId = 'issue-one', root = null, parked = true } = {}) {
  if (!root) {
    root = await realpath(await mkdtemp(join(tmpdir(), 'warren-park-')));
    t.after(() => rm(root, { recursive: true, force: true }));
  }
  const ledger = t.ledger ?? new WarrenLifecycle(root);
  if (!t.ledger) { t.ledger = ledger; t.after(() => ledger.close()); }
  const a = admission(allowance, issueId);
  const { workflowId } = ledger.registerVerified(a);
  const { storeId, storeKey } = a.preparation.authority.store, runId = a.preparation.authority.runId;
  ledger.seedCheckpoint(workflowId, 'seed', { storeId, storeKey, runId, checkpointId: hash('initial-' + issueId), transferId: hash('transfer'), directory: root,
    histories: { [runId]: [hash('start')] } });
  ledger.reserve(workflowId, 'initial'); ledger.observe(workflowId, 'observe-1', 'initial', observe('run_' + issueId));
  ledger.ended(workflowId, 'ended-1', 'run_' + issueId, 'failed');
  if (parked) ledger.reserve(workflowId, 'continue-1', { failure: hash('f'), progress: hash('p'), remedy: 'Bounded remedy', remediable: true });
  return { root, ledger, workflowId, a };
}

// In-memory Warren questions API (spec AC5 semantics).
export function fakeQuestions({ available = true } = {}) {
  const rows = new Map(), calls = [];
  let next = 1;
  const api = {
    rows, calls, available: true,
    async available() { calls.push('available'); return api.isAvailable; },
    isAvailable: available,
    async create(body) {
      calls.push(['create', body.externalKey]);
      const existing = [...rows.values()].find(row => row.externalKey === body.externalKey);
      if (existing) return existing;
      const row = { id: 'q' + next++, state: 'open', ...structuredClone(body), answer: null, withdrawal: null, outcomes: [] };
      rows.set(row.id, row); return row;
    },
    async get(id) { const row = rows.get(id); if (!row) throw Object.assign(new Error('404'), { status: 404 }); return structuredClone(row); },
    async answer(id, body) {
      const row = rows.get(id); if (row.state !== 'open') throw Object.assign(new Error('409'), { status: 409 });
      row.state = 'answered'; row.answer = { optionId: body.optionId, note: body.note ?? null, labels: body.labels ?? [], revision: 1, answeredAt: '2026-12-05T10:00:00.000Z' };
      return structuredClone(row);
    },
    async withdraw(id, body) {
      const row = rows.get(id); if (row.state !== 'open') throw Object.assign(new Error('409'), { status: 409 });
      row.state = 'withdrawn'; row.withdrawal = { by: body.by, note: body.note ?? null, at: '2026-12-05T11:00:00.000Z' };
      return structuredClone(row);
    },
    async outcome(id, body) {
      const row = rows.get(id);
      if (!row.outcomes.some(item => item.key === body.key)) row.outcomes.push(structuredClone(body));
      calls.push(['outcome', id, body.key]); return structuredClone(row);
    },
    pageUrl: id => 'https://warren.example/questions/' + id,
  };
  return api;
}
export function fakeGithub() {
  const comments = [], api = { comments, failPost: false, failFind: false, posts: 0,
    async find(repository, number, marker) { if (api.failFind) throw new Error('gh unavailable'); return comments.find(row => row.repository === repository && row.number === number && row.body.includes(marker))?.url ?? null; },
    async post(repository, number, body) { api.posts++; if (api.failPost) throw new Error('gh refused'); const url = `https://github.com/${repository}/issues/${number}#c${comments.length + 1}`; comments.push({ repository, number, body, url }); return url; } };
  return api;
}
export function fakeSlack(statuses = []) {
  const messages = [];
  const send = async text => { messages.push(text); return { status: statuses.length ? statuses.shift() : 'sent' }; };
  send.messages = messages;
  return send;
}

// What a real resume does to the ledger: the parked blocker is consumed and a
// continuation is about to run (the fake dispatches nothing).
export function simulateResume(ledger, workflowId, tag) {
  ledger.change(workflowId, 'fake-resume-' + tag, { kind: 'fake-resume', tag }, state => { state.phase = 'workload-ended'; state.blocker = null; state.handback = null; });
}
