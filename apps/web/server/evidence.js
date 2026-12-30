import { receiptVerdict } from '../../../plugin-src/shared/resources/protocol/current/code-health.js';
import {
  reviewProgress,
  reconstructReview,
} from '../../../plugin-src/shared/resources/protocol/current/review-activity.js';

// No event payload, tool transcript, command line, arbitrary configuration or
// raw provider record crosses the HTTP boundary.
const sensitive =
  /(?:\b(?:password|passwd|secret|api[_ -]?key|(?:[\w-]*[_ -])?token|oauth|session[_ -]?id|set-cookie|x-auth|authorization|private key|bearer|cookie|credentials?)\b|(?:gh[pousr]_|github_pat_|sk-|op:\/\/|AKIA)[\w-]+|[a-z][\w+.-]*:\/\/\S+[:?@]\S+|[\w+/-]{45,}={0,2})/iu;
// Documents retain workflow terms and evidence digests. Trace text follows the
// stricter policy above and never receives raw commands or provider messages.
export function readable(value) {
  return value
    .replace(/-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n]*PRIVATE KEY-----|$)/g, '[withheld]')
    .split('\n')
    .map((line) => {
      const probe = line.replace(/\b(?:sha256:)?[a-f0-9]{64}\b/gi, 'digest');
      return /(?:password|passwd|token|secret|api[_-]?key|cookie|authorization|credential)["']?\s*[:=]\s*\S|bearer\s+\S|(?:gh[pousr]_|github_pat_|sk-|op:\/\/|AKIA)[\w-]+|[a-z][\w+.-]*:\/\/\S+[:?@]\S+|[\w+-]{45,}={0,2}/iu.test(
        probe,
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

export async function progress(core, state) {
  const p = await reviewProgress(core).catch(() => null);
  return p
    ? p.attempts
        .filter((a) => Object.hasOwn(state.jobs, a.job))
        .map((a) =>
          safe(
            `${a.provider} · ${a.model || 'unknown model'} · ${a.state} · ${Math.round(a.elapsedMs / 1000)}s · ${a.filesRead} ${a.filesReadBasis} · Job ${a.job.slice(0, 12)} · ${a.tokens ? a.tokens.input + ' in / ' + a.tokens.output + ' out' : 'Usage unavailable'}`,
          ),
        )
    : ['Progress unavailable'];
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

async function healthResults(core, row, results, log) {
  const runner = await json(core.store, row.runner);
  for (const [index, r] of (runner?.receipts || []).entries()) {
    if (r.purpose !== 'code-health') continue;
    const { summary, outcome, record } = await receiptVerdict(core.store, r);
    const traceId = row.trace + '-' + index;
    const groups = record?.groups ?? [];
    const detail = groups.map((g) => safe([g.file, g.smell, g.base + ' → ' + g.head].join(' · '))).join('\n');
    results.set(traceId, {
      ...row,
      gate: 'code-health',
      repo: r.repository,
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
        title: 'Code health · ' + row.attempt,
        text: safe(summary) + '\n' + detail,
      });
  }
}

async function resultRow(core, state, event, value, ref) {
  const v = event.payload;
  const job = state.jobs[v.jobId];
  const input = await json(core.store, value.input);
  const candidate = input?.candidate?.hash || job?.candidate?.hash;
  const row = {
    ...value,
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
    if (detail)
      log.push({
        id: event.hash,
        at: event.recordedAt,
        title: event.type.replaceAll('_', ' '),
        text: safe(v.reason) || 'Record ' + event.sequence,
      });
    if (event.type !== 'JOB_FINISHED') continue;
    for (const ref of v.results || []) {
      const value = await json(core.store, ref);
      if (!value) continue;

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
