import { consumedCodeHealth } from '../../../plugin-src/shared/resources/protocol/current/code-health.js';
import { reconstructReview } from '../../../plugin-src/shared/resources/protocol/current/review-activity.js';

import { policyTimeline } from '../../../plugin-src/shared/resources/protocol/current/observer-round.js';
import { pendingChecks } from './attempts.js';
import { safe } from './redact.js';
export { safe, readable } from './redact.js';
export async function json(store, ref) {
  if (!ref?.hash) return null;
  try {
    return await store.json(ref);
  } catch {
    return null;
  }
}

async function trace(store, ref, outcome) {
  const input = await json(store, outcome.input);
  const config = input?.configuration;
  const receipt = await json(store, outcome.receipt);
  const lines = [
    safe(outcome.summary),
    receipt?.attempt ? 'Attempt · ' + safe(String(receipt.attempt)) : null,
    `Input · ${outcome.input?.hash ?? 'unavailable'}`,
    `Receipt · ${receipt ? outcome.receipt.hash : 'unavailable'}`,
  ];
  if (config?.model) lines.push('Model · ' + safe(config.model));
  if (outcome.gate === 'review') {
    const retained = await reconstructReview(store, ref).catch(() => null);
    if (retained) {
      const { activity: a } = retained;
      lines.push(
        'Prompt · ' + a.promptBytes + ' bytes · free text withheld',
        'Provider · ' + safe(a.provider),
        'Model · ' + safe(a.model),
        'Elapsed · ' + (Date.parse(a.retainedAt) - Date.parse(a.startedAt)) + ' ms',
        'Event stream · ' + a.eventBytes + ' bytes',
        'Operations · ' + retained.events.length + ' retained events',
      );
    } else lines.push('Activity unavailable');
  }
  return lines.filter(Boolean).join('\n');
}

async function healthInputs(core, row) {
  const runner = await json(core.store, row.runner);
  const aliases = new Set(
    (await json(core.store, row.pin))?.repositories?.map((repo) => repo.alias).filter(Boolean),
  );
  const proofs = [row.ref];
  if (row.outcome === 'PASS' && runner?.retainedCodeHealth?.verification)
    proofs.push(runner.retainedCodeHealth.verification);
  const receipts = runner?.receipts?.filter((r) => r.purpose === 'code-health') || [];
  if (!row.healthRequired && !receipts.length && proofs.length === 1) return;
  if (!aliases.size) for (const r of receipts) aliases.add(r.repository);
  return { aliases, proofs };
}
async function measurement(store, proofs, repository, results) {
  const original = await consumedCodeHealth(store, [proofs[0]], [repository]);
  if (!proofs[1] || original.outcome === 'PASS') return original;
  const combined = await consumedCodeHealth(store, proofs, [repository]);
  if (combined.outcome !== 'PASS') return combined;
  const source = [...results.values()].find((r) => r.parent === proofs[1].hash && r.repo === repository);
  const reuse = source?.trace || proofs[1].hash;
  return { ...combined, reuse, summary: 'Reused from ' + reuse + ' · ' + combined.summary };
}
async function healthResults(core, row, results, log) {
  const inputs = await healthInputs(core, row);
  if (!inputs) return;
  const { aliases, proofs } = inputs;
  for (const [index, repository] of [...aliases].entries()) {
    const { summary, outcome, record, reuse } = await measurement(core.store, proofs, repository, results);
    const traceId = row.trace + '-' + index;
    const groups = record?.groups ?? [];
    const detail = groups.map((g) => safe([g.file, g.smell, g.base + ' → ' + g.head].join(' · '))).join('\n');
    results.set(traceId, {
      ...row,
      gate: 'code-health',
      repo: repository,
      parent: row.trace,
      reuse,
      rule: record?.policy || 'code-health/1',
      summary,
      outcome,
      trace: traceId,
      provider: 'Habit Hooks',
      findings: [],
    });
    if (log)
      log.push({
        id: traceId,
        at: row.at,
        title:
          (reuse ? 'Reused code health · ' : 'Code health · ') +
          safe(repository) +
          ' · ' +
          outcome +
          ' · ' +
          row.attempt.slice(0, 12),
        text: safe(summary) + '\n' + detail,
      });
  }
}

async function resultRow(core, state, event, value, { ref, pin }) {
  const v = event.payload;
  const job = state.jobs[v.jobId];
  const input = await json(core.store, value.input || job?.input);
  const bound = input?.candidate || job?.candidate || pin;
  return {
    ...value,
    ref,
    pin: bound,
    selection: input?.configuration?.reviewerSelection,
    priorReports: input?.history,
    missingInput: !input,
    outcome: !input && value.outcome === 'PASS' ? 'Unknown' : value.outcome,

    candidate: bound?.hash,
    trace: ref.hash,
    order: event.sequence,
    attempt: v.jobId,
    at: event.recordedAt,
    provider: input?.configuration?.provider,
  };
}
export async function evidence(core, state, events, detail) {
  const starts = pins(events);
  const policies = policyTimeline(events);
  const log = [],
    results = new Map();
  for (const event of events) {
    const v = event.payload;
    if (detail) log.push(timeline(event));
    if (event.type !== 'JOB_FINISHED') continue;
    for (const [index, ref] of (v.results || []).entries()) {
      const value = (await json(core.store, ref)) || {
        gate: state.jobs[v.jobId]?.gates?.[index] || 'Unknown',
        outcome: 'Unknown',
        summary: 'Retained result unavailable',
      };

      const row = await resultRow(core, state, event, value, { ref, pin: starts.get(v.jobId) });
      results.set(ref.hash, row);

      if (value.gate === 'verification') {
        row.healthRequired = (policies.get(event.hash) || state).optionalGates.includes('code-health');
        row.tests = await testDetails(core, row);
        await healthResults(core, row, results, detail ? log : null);
      }
      if (detail)
        log.push({
          id: ref.hash,
          attempt: v.jobId,
          at: event.recordedAt,
          title: safe(
            [value.gate, row.provider, row.outcome, v.jobId?.slice(0, 12)].filter(Boolean).join(' · '),
          ),
          text: await trace(core.store, ref, value),
        });
    }
  }
  await pendingChecks(core, state, events, results, starts);
  return { log, results };
}

async function testDetails(core, row) {
  const runner = await json(core.store, row.runner);
  return runner?.receipts
    ?.filter((r) => r.purpose !== 'code-health')
    .map((r) => ({
      purpose: safe(r.purpose),
      repository: safe(r.repository),
      outcome: r.outcome,
      rule: r.command && r.args ? JSON.stringify([r.repository, r.purpose, r.command, r.args]) : null,
    }));
}

function timeline(event) {
  const v = event.payload;
  return {
    id: event.hash,
    at: event.recordedAt,
    job: v.jobId,
    result: event.type === 'JOB_FINISHED' ? v.results?.[0]?.hash : undefined,
    title: event.type.replaceAll('_', ' ') + (v.jobId ? ' · ' + v.jobId.slice(0, 12) : ''),
    text: safe(v.reason) || 'Record ' + event.sequence,
  };
}

function pins(events) {
  const starts = new Map();
  let candidate;
  for (const { type, payload } of events) {
    if (type === 'CANDIDATE') candidate = payload;
    if (type === 'JOB_STARTED') starts.set(payload.jobId, candidate);
  }
  return starts;
}
