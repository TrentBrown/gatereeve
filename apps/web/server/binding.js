import { bindObligations } from '../../../plugin-src/shared/resources/protocol/current/observer-round.js';
export function bind(s, log, records) {
  linkJobs(s, log, records);
  for (const r of records) {
    bindObligations(r, s, r === records.at(-1) && !r.closed && !r.invalidated);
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
