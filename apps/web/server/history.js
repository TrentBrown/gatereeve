import { analyze, signals } from '../../../plugin-src/shared/resources/protocol/current/observer-history.js';
export {
  measure,
  analyze,
  signals,
} from '../../../plugin-src/shared/resources/protocol/current/observer-history.js';
export function describe(data) {
  const rounds = analyze(data.records);
  const advice = signals(rounds);
  const trend = rounds.map((r) => ({ id: r.id, count: r.count, number: r.number, scope: r.scope }));
  const { id, run, title, repo, phase, goal, next, requests, merge, time, problem } = data;
  const summary = {
    position: data.position,
    warning: data.warning,
    incomplete: data.incomplete,
    live: data.live,
    id,
    run,
    title,
    repo,
    phase,
    goal,
    next,
    requests,
    merge,
    time,
    problem,
    trend,
    advice,
  };
  const { records: _records, ...rest } = data;
  return { summary, detail: { ...rest, rounds, advice } };
}
