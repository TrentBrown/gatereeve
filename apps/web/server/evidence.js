import { consumedCodeHealth } from '../../../plugin-src/shared/resources/protocol/current/code-health.js';
import { reconstructReview } from '../../../plugin-src/shared/resources/protocol/current/review-activity.js';

// No event payload, tool transcript, command line, arbitrary configuration or
// raw provider record crosses the HTTP boundary.
const sensitive =
  /(?:\b(?:password|passwd|secret|api[_ -]?key|(?:[\w-]*[_ -])?token|oauth|session[_ -]?id|set-cookie|x-auth|authorization|private key|bearer|cookie|credentials?)\b|(?:gh[pousr]_|github_pat_|\bsk-|op:\/\/|AKIA)[\w-]+|[a-z][\w+.-]*:\/\/\S+[:?@]\S+|[\w+/-]{45,}={0,2})/iu;
// Documents retain workflow terms and evidence digests. Trace text follows the
// stricter policy above and never receives raw commands or provider messages.
export function readable(value) {
  return value
    .replace(/-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n]*PRIVATE KEY-----|$)/g, '[withheld]')
    .replace(
      /^.*(?:password|passwd|token|secret|session[_ -]?(?:id|key)|api[_ -]?key|cookie|authorization|credentials?)[*`~_"' ]*[:=][*`~_"' \t]*\n[ \t]*[^\n]+/gim,
      '[withheld]',
    )
    .split('\n')
    .map((line) => {
      const plain = line.replace(/\b(?:sha256:)?[a-f0-9]{64}\b/gi, 'digest');
      const probe = plain.replace(/[*_`~"'\\]/g, '');
      return /(?:password|passwd|token|secret|session[_ -]?(?:id|key)|api[_ -]?key|cookie|authorization|credentials?)\s*[:=|]\s*\S|bearer\s+\S|(?:gh[pousr]_|github_pat_|\bsk-|op:\/\/|AKIA)[\w-]+|[a-z][\w+.-]*:\/\/\S+[:?@]\S+|[\w+-]{45,}={0,2}/iu.test(
        plain + '\n' + probe,
      )
        ? '[withheld]'
        : line;
    })
    .join('\n');
}
export function safe(value, max = 800) {
  if (typeof value !== 'string' || !value) return '';
  return value
    .replace(/-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n]*PRIVATE KEY-----|$)/g, '[withheld]')
    .replace(
      /^.*(?:password|passwd|token|secret|session[_ -]?(?:id|key)|api[_ -]?key|cookie|authorization|credentials?)[*`~_"' ]*[:=][*`~_"' \t]*\n[ \t]*[^\n]+/gim,
      '[withheld]',
    )
    .slice(0, max + 256)
    .split('\n')
    .map((line) => (sensitive.test(line) ? '[withheld]' : line))
    .join('\n')
    .slice(0, max);
}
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
  const proofs = [{ hash: row.trace }];
  if (row.outcome === 'PASS' && runner?.retainedCodeHealth?.verification)
    proofs.push(runner.retainedCodeHealth.verification);
  const receipts = runner?.receipts?.filter((r) => r.purpose === 'code-health') || [];
  if (!row.healthRequired && !receipts.length && proofs.length === 1) return;
  if (!aliases.size) for (const r of receipts) aliases.add(r.repository);
  return { aliases, proofs };
}
async function healthResults(core, row, results, log) {
  const inputs = await healthInputs(core, row);
  if (!inputs) return;
  const { aliases, proofs } = inputs;
  for (const [index, repository] of [...aliases].entries()) {
    const { summary, outcome, record } = await consumedCodeHealth(core.store, proofs, [repository]);
    const traceId = row.trace + '-' + index;
    const groups = record?.groups ?? [];
    const detail = groups.map((g) => safe([g.file, g.smell, g.base + ' → ' + g.head].join(' · '))).join('\n');
    results.set(traceId, {
      ...row,
      gate: 'code-health',
      repo: repository,
      parent: row.trace,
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
        title: 'Code health · ' + safe(repository) + ' · ' + outcome + ' · ' + row.attempt.slice(0, 12),
        text: safe(summary) + '\n' + detail,
      });
  }
}

async function resultRow(core, state, event, value, ref) {
  const v = event.payload;
  const job = state.jobs[v.jobId];
  const input = await json(core.store, value.input || job?.input);
  const candidate = input?.candidate?.hash || job?.candidate?.hash;
  const row = {
    ...value,
    pin: input?.candidate || job?.candidate,
    healthRequired: state.optionalGates.includes('code-health'),
    candidate,
    trace: ref.hash,
    order: event.sequence,
    attempt: v.jobId,
    at: event.recordedAt,
    provider: input?.configuration?.provider,
  };

  return row;
}
export async function evidence(core, state, events, detail) {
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

      const row = await resultRow(core, state, event, value, ref);
      results.set(ref.hash, row);

      if (value.gate === 'verification') {
        row.tests = await testDetails(core, row);
        await healthResults(core, row, results, detail ? log : null);
      }
      if (detail)
        log.push({
          id: ref.hash,
          at: event.recordedAt,
          title: safe(
            [value.gate, row.provider, value.outcome, v.jobId?.slice(0, 12)].filter(Boolean).join(' · '),
          ),
          text: await trace(core.store, ref, value),
        });
    }
  }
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
    title: event.type.replaceAll('_', ' ') + (v.jobId ? ' · ' + v.jobId.slice(0, 12) : ''),
    text: safe(v.reason) || 'Record ' + event.sequence,
  };
}
