import { catalogFor } from '../../../plugin-src/shared/resources/protocol/current/observer.js';
export function bind(s, log, records) {
  const gates = catalogFor(s);
  const required = gates
    .filter(
      (g) =>
        g.at === 'acceptance' && !['context', 'packet', 'review'].includes(g.name) && g.status === 'Required',
    )
    .map((g) => g.name);
  for (const r of records) {
    r.required = required;
    if (r === records.at(-1) && !r.invalidated)
      for (const g of gates.filter((x) => x.at === 'acceptance' && x.status === 'Inactive')) {
        if (!r.checks.some((c) => c.name === g.name))
          r.checks.push({ name: g.name, status: 'Inactive', output: g.reason });
      }
    for (const item of [...r.lanes, ...r.checks]) {
      const entry = log.find((l) => l.id === item.trace);
      if (entry && !entry.round) entry.round = r.id;
    }
  }
}
