import { findExecutable } from '../../../plugin-src/shared/resources/protocol/local-agent-adapters.js';
import { documents } from './documents.js';
import { basename } from 'node:path';
import { inventory } from './inventory.js';
import {
  catalogFor,
  transitionView,
  finalMerge,
} from '../../../plugin-src/shared/resources/protocol/current/observer.js';

import { describe } from './history.js';
import { progress, evidence, json, safe } from './evidence.js';
import { roundsFor } from './rounds.js';

import { requestsFor, isReady, handoffFor } from './authority.js';
export { requestsFor };
// Optional operator-curated context only. Never promote a reporting destination to a response target.
export function linksFor(links, id, run) {
  const allowed =
    /^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/(?:(?:pull|issues)\/[1-9]\d*|commit\/[a-f0-9]{40})$/;
  return links
    .filter(
      (l) =>
        l.project === id &&
        l.run === run &&
        typeof l.url === 'string' &&
        (allowed.test(l.url) || /^https:\/\/[\w.-]+\.ts\.net\/threads\/[\w%-]+$/.test(l.url)),
    )
    .map((l) => ({
      url: l.url,
      text: allowed.test(l.url)
        ? 'GitHub · ' + l.url.split('/').slice(-2).join(' ')
        : 'T3 Code · conversation',
    }));
}
const actions = {
  DESIGNING: 'Design in progress',
  SPECIFYING: 'Writing requirements',
  PLANNING: 'Planning',
  IMPLEMENTING: 'Implementation in progress',
  ACCEPTING: 'Acceptance recorded',
  INTEGRATED: 'Integration recorded',
  COMPLETE: 'Closed',
};

async function modelFor(core, s, events, live) {
  const memo = new Map();
  const milestone =
    { IMPLEMENTING: 'acceptance', ACCEPTING: 'merge', INTEGRATED: 'completion' }[s.phase] || 'implementation';
  const names = new Set([milestone, ...(s.candidate ? ['acceptance'] : [])]);
  const checks = live
    ? await Promise.all([...names].map((name) => core.check(name, s, memo).catch(() => null)))
    : [];
  const model = transitionView(s, events, checks.filter(Boolean));
  model.edges.forEach((e) => {
    e.conditions = e.conditions.map((c) => safe(c));
  });

  return model;
}

function summaryFor(entry, s, { merge, records, position, ready }) {
  const { core, id, live } = entry;
  const repo =
    core.context.repositories
      .map((r) => (r.alias === 'repository' ? basename(r.path) : r.alias))
      .join(' · ') || basename(core.context.workspaceRoot);

  const requests = requestsFor(s, merge, ready);

  const common = {
    id,
    position,
    live,
    run: s.runId,
    title: safe(s.featureId.replace(/[-_]+/g, ' ')),
    repo: safe(repo),
    phase: s.phase,
    goal: s.dials.autonomy.value === 'goal' ? 'Ready for review' : 'Workflow completion',
    next: requests[0]?.text || actions[s.phase],
    time: new Date().toISOString(),
    requests,
    merge,
    records,
  };

  return common;
}
async function project(entry, detail, links) {
  const { core, id, live } = entry;
  const { state: s, events } = await core.state();
  const position = events.at(-1).hash;

  const candidate = await json(core.store, s.candidate);
  const merge = finalMerge(s, candidate);

  const files = detail ? await documents(core, s, live) : [];
  const { log, results } = await evidence(core, s, events, detail);
  const records = await roundsFor(core, s, results, files, events);

  const ready = await isReady(core, s, live);
  bind(s, log, records);
  const common = summaryFor(entry, s, { merge, records, position, ready });
  if (!detail) return describe(common);

  const model = await modelFor(core, s, events, live);
  const handoff = await handoffFor(core, s, candidate, { merge, ready, live });
  const decisions = s.decisions.map((d) => safe(d.kind + ' · ' + d.reason));

  const result = describe({
    ...common,
    model,
    files,
    log,
    decisions,
    handoff,
    catalog: installed(s, records),
    links: linksFor(links, id, s.runId),
    progress: live ? await progress(core) : [],
  });
  if ((await core.state()).events.at(-1).hash !== position)
    result.summary.problem = 'Changed while reading · refresh pending';
  return result;
}
export function observer(roots, links = []) {
  const cache = new Map();
  return async (selected) => {
    const projects = [],
      problems = [];
    let detail = null;
    const entries = await inventory(roots, problems);
    for (const entry of entries.values()) {
      try {
        const row = await project(entry, entry.id === selected, links);
        cache.set(entry.id, row.summary);
        projects.push(row.summary);
        if (entry.id === selected) detail = row.detail;
      } catch {
        problems.push('Incomplete project history');
        if (cache.has(entry.id))
          projects.push({
            ...cache.get(entry.id),
            problem: 'Observation unavailable',
            advice: [],
            requests: [],
          });
      }
    }
    for (const [key, last] of cache)
      if (!entries.has(key)) {
        problems.push('Previously observed workspace unavailable');
        projects.push({ ...last, problem: 'Source unavailable', advice: [], requests: [] });
      }
    return {
      projects,
      detail,
      problems: [...new Set(problems)],
      catalog: installed(),
      time: new Date().toISOString(),
    };
  };
}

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
function bind(s, log, records) {
  const required = catalogFor(s)
    .filter(
      (g) => ['verification', 'dependency-scan', 'code-health'].includes(g.name) && g.status === 'Required',
    )
    .map((g) => g.name);
  for (const r of records) {
    r.required = required;
    for (const item of [...r.lanes, ...r.checks]) {
      const entry = log.find((l) => l.id === item.trace);
      if (entry) entry.round = r.id;
    }
  }
}
