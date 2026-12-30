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

export function requestsFor(s, merged = false) {
  const requests = s.pendingDecisions
    .filter((x) => !s.decisions.some((y) => y.kind === x.decision.kind && y.subject === x.decision.subject))
    .map((x) => ({ text: 'Decision · ' + safe(x.decision.kind) }));
  if (s.park) requests.unshift({ text: safe(s.park.question?.question) || 'Resolve parked workflow' });
  if (s.handBack) requests.unshift({ text: 'Workflow handed back to operator' });
  if (s.goalReady && !merged && !s.closure) {
    for (const pub of s.publications.filter((p) => p.candidate === s.candidate?.hash)) {
      const url =
        /^[\w.-]+\/[\w.-]+$/.test(pub.ownerRepo) && Number.isInteger(pub.number)
          ? `https://github.com/${pub.ownerRepo}/pull/${pub.number}`
          : null;
      requests.push({ text: 'Review PR #' + pub.number, url });
    }
  }
  return requests;
}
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

function handoffFor(s, merge) {
  const handoff = [
    s.goalReady ? 'Independent review published' : 'Readiness unconfirmed',
    s.decisions.some((d) => d.kind === 'authorize-merge' && d.subject === s.candidate?.hash)
      ? 'Merge authority recorded'
      : 'No confirmed current merge authority',
    merge
      ? s.closure
        ? 'Merged outside GateReeve'
        : 'Final integration observed'
      : 'Final merge unconfirmed',
    s.phase === 'COMPLETE' ? 'Recorded closure' : 'Release and closure remain separate',
  ];

  return handoff;
}
async function modelFor(core, s, events, live) {
  const memo = new Map();
  const milestone =
    { IMPLEMENTING: 'acceptance', ACCEPTING: 'merge', INTEGRATED: 'completion' }[s.phase] || 'implementation';
  const checks = live ? [await core.check(milestone, s, memo).catch(() => null)] : [];
  const model = transitionView(s, events, checks.filter(Boolean));
  model.edges.forEach((e) => {
    e.conditions = e.conditions.map((c) => safe(c));
  });

  return model;
}

function summaryFor(entry, s, merge, records, position) {
  const { core, id, live } = entry;
  const repo =
    core.context.repositories
      .map((r) => (r.alias === 'repository' ? basename(r.path) : r.alias))
      .join(' · ') || basename(core.context.workspaceRoot);

  const requests = requestsFor(s, merge);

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
async function project(entry, detail, links, prior) {
  const { core, id, live } = entry;
  const { state: s, events } = await core.state();
  const position = events.at(-1).hash;
  if (!detail && prior?.position === position && prior.live === live)
    return { summary: { ...prior, time: new Date().toISOString() } };

  const candidate = await json(core.store, s.candidate);
  const merge = finalMerge(s, candidate);

  const files = detail ? await documents(core, s, live) : [];
  const { log, results } = await evidence(core, s, events, detail);
  const records = await roundsFor(core, s, results, files, events);

  const common = summaryFor(entry, s, merge, records, position);
  if (!detail) return describe(common);

  const model = await modelFor(core, s, events, live);
  const handoff = handoffFor(s, merge);
  const decisions = s.decisions.map((d) => safe(d.kind + ' · ' + d.reason));

  const result = describe({
    ...common,
    model,
    files,
    log,
    decisions,
    handoff,
    catalog: catalogFor(s),
    links: linksFor(links, id, s.runId),
    progress: live ? await progress(core) : [],
  });
  if ((await core.state()).events.at(-1).hash !== events.at(-1).hash) throw Error();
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
        const row = await project(entry, entry.id === selected, links, cache.get(entry.id));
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
      catalog: catalogFor(),
      time: new Date().toISOString(),
    };
  };
}
