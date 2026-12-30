import { findExecutable } from '../../../plugin-src/shared/resources/protocol/local-agent-adapters.js';
import { catalogFor } from '../../../plugin-src/shared/resources/protocol/current/observer.js';
import { safe } from './evidence.js';
export function installed(state, records = [], path = process.env.PATH) {
  const tools = { review: ['codex', 'claude'], 'code-health': ['habit-sensors', 'habit-hooks'] };
  const latest = records.at(-1);
  return catalogFor(state).map((g) => {
    const binaries = tools[g.name]?.map(
      (name) =>
        name +
        (findExecutable(name, path)
          ? ' · executable found, version unverified'
          : ' · absent on observer PATH'),
    );
    const rows = g.name === 'review' ? latest?.lanes : latest?.checks.filter((c) => c.name === g.name);
    const actual = rows
      ?.map((c) => [c.name, c.provider, c.order ? 'event ' + c.order : c.status].filter(Boolean).join(' · '))
      .join(', ');
    return {
      ...g,
      config: [binaries?.join(' / '), g.config && 'Selected for run · ' + safe(g.config)]
        .filter(Boolean)
        .join(' · '),
      actual,
    };
  });
}
