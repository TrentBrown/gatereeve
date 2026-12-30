import { reviewProgress } from '../../../plugin-src/shared/resources/protocol/current/review-activity.js';
import { safe } from './evidence.js';
function operation(activity) {
  if (!activity) return 'No operation reported';
  if (/^run:/.test(activity)) return 'Command';
  if (/validate_verdict/.test(activity)) return 'Validate verdict';
  return /^(Read|Grep|Glob|Bash|Search)\b/.exec(activity)?.[1] || 'Tool activity';
}
export function liveRows(attempts, state, records, log) {
  return attempts
    .filter((a) => Object.hasOwn(state.jobs, a.job) && !state.jobs[a.job].abandoned)
    .map((a) => {
      const slot = state.jobs[a.job].slot;
      const r =
        slot && records.find((x) => x.scope === slot.scope + '-' + slot.epoch && x.number === slot.round);
      const start = log.find((l) => l.job === a.job);
      const text = safe(
        `${r ? 'R' + r.number : 'Unassigned'} · ${a.provider} · ${a.model || 'unknown model'} · ${a.state} · ${operation(a.activity)} · ${Math.round(a.elapsedMs / 1000)}s · ${a.filesRead} ${a.filesReadBasis} · Job ${a.job.slice(0, 12)} · ${a.tokens ? a.tokens.input + ' in / ' + a.tokens.output + ' out' : 'Usage unavailable'}`,
      );
      if (start) {
        start.text = text;
        start.round = r?.id;
      }
      return { text, round: r?.id, trace: start?.id };
    });
}
export async function progress(core, state, records, log) {
  const data = await reviewProgress(core).catch(() => null);
  return data ? liveRows(data.attempts, state, records, log) : [{ text: 'Progress unavailable' }];
}
