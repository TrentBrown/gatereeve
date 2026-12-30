import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { receiptVerdict } from '../../../plugin-src/shared/resources/protocol/current/code-health.js';
import { readSafe } from '../../../plugin-src/shared/resources/protocol/current/store.js';
import {
  reviewProgress,
  reconstructReview,
} from '../../../plugin-src/shared/resources/protocol/current/review-activity.js';

// No event payload, tool transcript, command line, arbitrary configuration or
// raw provider record crosses the HTTP boundary.
const sensitive =
  /(?:\b(?:password|passwd|secret|api[_ -]?key|(?:[\w-]*[_ -])?token|oauth|session[_ -]?id|set-cookie|x-auth|authorization|private key|bearer|cookie|credentials?)\b|(?:gh[pousr]_|github_pat_|sk-|op:\/\/|AKIA)[\w-]+|https?:\/\/\S+[:?@]\S+|[\w+/-]{45,}={0,2})/iu;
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
const hash = (bytes) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
export async function documents(core, s, live) {
  const files = [];
  const add = (name, label, ref, bytes, decision) => {
    const id = name + '-' + (label === 'Working' ? 'working' : ref.hash.slice(7));
    if (files.some((x) => x.id === id)) return;
    const body =
      bytes && hash(bytes) === ref.hash && bytes.length <= 1024 * 1024
        ? safe(bytes.toString('utf8'), 1024 * 1024)
        : null;
    files.push({ id, name, label, hash: ref.hash, body, decision });
  };
  for (const d of s.decisions.toReversed()) {
    for (const [name, ref] of Object.entries(d.documents || {})) {
      if (!ref?.hash || !name.endsWith('.md')) continue;
      const bytes = await core.store.get(ref).catch(() => null);
      add(name, d.kind, ref, bytes, safe(d.reason));
    }
  }
  for (const { candidate } of s.boundaryReviewHistory) {
    const source = await json(core.store, candidate);
    for (const [name, ref] of Object.entries(source?.requirements || {})) {
      if (!ref?.hash || !name.endsWith('.md')) continue;
      const bytes = await core.store.get(ref).catch(() => null);
      add(name, 'Reviewed', ref, bytes);
    }
  }
  if (live)
    for (const name of [
      'brief',
      'interview',
      'design',
      'spec',
      'plan',
      'issues',
      'tracker',
      'decisions',
      'scratchpad',
    ]) {
      const path = name + '.md';
      try {
        const abs = join(core.context.featureHome, path);
        if ((await realpath(abs)) !== abs || (await lstat(abs)).nlink !== 1) throw Error();
        const bytes = await readSafe(core.context.featureHome, path);
        const ref = { hash: hash(bytes) };
        const last = files.find((x) => x.name === path);
        add(
          path,
          'Working',
          ref,
          bytes,
          last && last.hash !== ref.hash ? 'Changed since ' + last.label : undefined,
        );
      } catch (e) {
        if (e.code !== 'ENOENT' && files.some((x) => x.name === path))
          add(path, 'Working', { hash: 'unavailable' }, null);
      }
    }
  return files;
}
export async function progress(core) {
  const p = await reviewProgress(core).catch(() => null);
  return p
    ? p.attempts.map((a) =>
        safe(
          `${a.provider} · ${a.model || 'unknown model'} · ${a.state} · ${Math.round(a.elapsedMs / 1000)}s · ${a.filesRead} ${a.filesReadBasis} · ${a.activity || 'No current operation'}`,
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
      results.set(ref.hash, row);
      if (value.gate === 'verification') {
        const runner = await json(core.store, value.runner);
        for (const r of runner?.receipts || [])
          if (r.purpose === 'code-health') {
            const { summary, outcome } = await receiptVerdict(core.store, r);
            const traceId = ref.hash + '-' + results.size;
            results.set(traceId, {
              ...row,
              gate: 'code-health',
              summary,
              outcome,
              trace: traceId,
              provider: 'Habit Hooks',
              findings: [],
            });
            if (detail)
              log.push({
                id: traceId,
                at: event.recordedAt,
                title: 'Code health · ' + v.jobId,
                text: safe(summary),
              });
          }
      }
      if (detail)
        log.push({
          id: ref.hash,
          at: event.recordedAt,
          title: safe([value.gate, row.provider, value.outcome, v.jobId].filter(Boolean).join(' · ')),
          text: await trace(core.store, ref, value),
        });
    }
  }
  return { log, results };
}
