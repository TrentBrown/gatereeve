import { catalogFor } from '../../../plugin-src/shared/resources/protocol/current/observer.js';
export function bind(s, log, records) {
  const gates = catalogFor(s);
  linkJobs(s, log, records);
  const required = gates
    .filter(
      (g) =>
        g.at === 'acceptance' && !['context', 'packet', 'review'].includes(g.name) && g.status === 'Required',
    )
    .map((g) => g.name);
  for (const r of records) {
    if (r === records.at(-1) && !r.invalidated) applyCurrent(r, gates, required);
    else {
      const confirmed = r.checks.filter((c) => c.obligation === 'Required').map((c) => c.name);
      r.required = confirmed.length ? [...new Set(confirmed)] : required;
    }
    for (const item of [...r.lanes, ...r.checks]) {
      const entry = log.find((l) => l.id === item.trace);
      if (entry && !entry.round) entry.round = r.id;
      const job = item.job || item.attempt;
      if (!job) continue;
      for (const start of log.filter((l) => l.job === job)) {
        start.round = r.id;
        if (!item.parent && item.trace !== start.id) start.result ??= item.trace;
      }
    }
  }
}

function linkJobs(s, log, records) {
  for (const r of records) {
    linkChecks(r, records);
    for (const x of log)
      if (x.job || x.attempt) {
        const slot = s.jobs?.[x.job || x.attempt]?.slot;
        if (slot && r.scope === slot.scope + '-' + slot.epoch && r.number === slot.round) x.round = r.id;
      }
  }
}

function linkChecks(r, records) {
  for (const item of r.checks) {
    if (item.reused && !item.source && r.checks.some((c) => c.trace === item.proof)) item.source = r.id;
    if (item.recheck && !item.recheck.round) item.recheck.round = r.id;
    else if (item.retested)
      item.retested.round = records.find((x) => x.checks.some((c) => c.trace === item.retested.trace))?.id;
  }
}

function applyCurrent(r, gates, required) {
  r.required = required;
  for (const g of gates.filter((x) => x.at === 'acceptance' && x.status === 'Inactive')) {
    if (!r.checks.some((c) => c.name === g.name))
      r.checks.push({ name: g.name, status: 'Inactive', output: g.reason });
  }
  for (const item of r.checks) {
    const gate = gates.find((g) => g.name === item.name);
    if (gate && gate.status !== 'Required') {
      item.required = false;
      item.obligation = gate.status;
    }
  }
}
