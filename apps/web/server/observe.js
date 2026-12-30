import { bind } from './binding.js';
import { specificationAuthorized } from '../../../plugin-src/shared/resources/protocol/current/core.js';
import { installed } from './catalog.js';
import { documents } from './documents.js';
import { basename } from 'node:path';
import { inventory } from './inventory.js';
import {
  transitionView,
  finalMerge,
} from '../../../plugin-src/shared/resources/protocol/current/observer.js';

import { describe } from './history.js';
import { progress } from './progress.js';
import { evidence, json, safe } from './evidence.js';
import { roundsFor } from './rounds.js';

import { reviewBudget } from '../../../plugin-src/shared/resources/protocol/current/round-status.js';
import { requestsFor, isReady, handoffFor, withFollowUps } from './authority.js';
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

async function modelFor(core, s, events, live, ready) {
  const memo = new Map();
  const milestone =
    { IMPLEMENTING: 'acceptance', ACCEPTING: 'merge', INTEGRATED: 'completion' }[s.phase] || 'implementation';
  const names = new Set([milestone, ...(s.candidate ? ['acceptance', 'merge'] : [])]);
  const checks = live
    ? await Promise.all([...names].map((name) => core.check(name, s, memo).catch(() => null)))
    : [];
  if (live && s.phase !== 'COMPLETE') {
    const current = await core.commitments({ capture: false, state: s }).catch(() => null);
    if (!specificationAuthorized(s, current?.subject))
      checks.push({
        name: 'spec.validate',
        allowed: false,
        missing: ['Current implementation authority or planning phase'],
      });
  }
  if (ready) checks.push({ name: 'review.publish', allowed: true });
  const model = transitionView(s, events, checks.filter(Boolean));
  model.edges.forEach((e) => {
    e.conditions = e.conditions.map((c) => (c === 'Required · explicit merge authorization' ? c : safe(c)));
  });

  return { model, acceptance: checks.find((c) => c?.name === 'acceptance') };
}

function summaryFor(entry, s, { merge, records, position, ready, budget, events }) {
  const { core, id, live } = entry;
  const repo =
    core.context.repositories
      .map((r) => (r.alias === 'repository' ? basename(r.path) : r.alias))
      .join(' · ') || basename(core.context.workspaceRoot);

  const requests = requestsFor(s, merge, ready, budget, events);

  const common = {
    id,
    position,
    live,
    ready,
    run: s.runId,
    title: safe(s.featureId.replace(/[-_]+/g, ' ')),
    repo: safe(repo),
    phase: s.phase,
    goal: s.dials.autonomy.value === 'goal' ? 'Ready for review' : 'Workflow completion',
    next: requests[0]?.text || actions[s.phase],
    time: new Date().toISOString(),
    requests,
    warning: requests.some((r) => r.uncertain) ? 'Published PR · current qualification unknown' : undefined,
    merge,
    records,
  };

  return common;
}
function budgetFor(core, s, events) {
  return reviewBudget(core, s, events, {
    goal: s.dials.autonomy.value === 'goal',
    light: s.dials.rigor.value === 'light',
  }).catch(() => undefined);
}
async function project(entry, detail, links) {
  const { core, id, live } = entry;
  const { state, events } = await core.state();
  const position = events.at(-1).hash;

  const candidate = await json(core.store, state.candidate);
  const s = await withFollowUps(core, state, events, candidate);
  const merge = finalMerge(s, candidate);

  const files = detail ? await documents(core, s, live) : [];
  const { log, results } = await evidence(core, s, events, detail);
  const records = await roundsFor(core, s, results, files, events);

  const ready = await isReady(core, s, live);
  const budget = live && !ready ? await budgetFor(core, s, events) : undefined;
  bind(s, log, records);
  const common = summaryFor(entry, s, { merge, records, position, ready, budget, events });
  if (!detail) return describe(common);

  const { model, acceptance } = await modelFor(core, s, events, live, ready);
  if (live && records.length && ['IMPLEMENTING', 'ACCEPTING'].includes(s.phase))
    records.at(-1).qualified = acceptance?.allowed === true;
  const handoff = await handoffFor(core, s, candidate, { merge, ready, live, results });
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
    progress: live ? await progress(core, s, records, log) : [],
  });
  if ((await core.state()).events.at(-1).hash !== position) {
    result.detail.progress = [];
    result.detail.problem = result.summary.problem = 'Changed while reading · refresh pending';
  }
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
