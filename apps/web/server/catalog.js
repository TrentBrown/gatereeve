import { statSync } from 'node:fs';
import { findExecutable } from '../../../plugin-src/shared/resources/protocol/local-agent-adapters.js';
import { catalogFor } from '../../../plugin-src/shared/resources/protocol/current/observer.js';
import { safe } from './evidence.js';
function installedTool(name, path) {
  const bin = findExecutable(name, path);
  try {
    if (bin && statSync(bin).isFile()) return name + ' · executable found, version unverified';
  } catch {
    /* changed during read */
  }
  return name + ' · absent on observer PATH';
}
export function installed(state, records = [], path = process.env.PATH) {
  const tools = {
    review: ['codex', 'claude'],
    'code-health': ['habit-sensors', 'habit-mapper', 'habit-hooks'],
    'dependency-scan': ['vulnicide', 'snyk', 'pip-audit'],
  };
  const latest = records.at(-1);
  return catalogFor(state).map((g) => {
    const binaries = tools[g.name]?.map((name) => installedTool(name, path));
    const rows = g.name === 'review' ? latest?.lanes : latest?.checks.filter((c) => c.name === g.name);
    const actual = rows
      ?.map((c) => [c.name, c.provider, c.order ? 'event ' + c.order : c.status].filter(Boolean).join(' · '))
      .join(', ');
    return {
      ...g,
      version: 'Core contract · ' + g.version,
      config: [binaries?.join(' / '), g.config && 'Selected for run · ' + safe(g.config)]
        .filter(Boolean)
        .join(' · '),
      actual,
    };
  });
}
