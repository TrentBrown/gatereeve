import { basename, join, relative, isAbsolute } from 'node:path';
import { readdir, realpath, lstat } from 'node:fs/promises';
import { resolveWorkflowContext } from '../../../plugin-src/shared/resources/protocol/context.js';
import { readSafe } from '../../../plugin-src/shared/resources/protocol/current/store.js';
import { CurrentCore } from '../../../plugin-src/shared/resources/protocol/current/core.js';
import { CurrentStore } from '../../../plugin-src/shared/resources/protocol/current/store.js';
import {
  catalogFor,
  transitionView,
  finalMerge,
} from '../../../plugin-src/shared/resources/protocol/current/observer.js';
import {
  openStore,
  readOrigin,
  inspectRoot,
  runStoreRoot,
  STORES,
  storeIdentity,
} from '../../../plugin-src/shared/resources/storage/run-stores.js';
import { describe } from './history.js';
import { documents, progress, evidence, json, safe } from './evidence.js';
import { roundsFor } from './rounds.js';

function inside(roots, path) {
  return roots.some((root) => {
    const part = relative(root, path);
    return part !== '..' && !part.startsWith('../') && !isAbsolute(part);
  });
}
async function marked(path) {
  for (const name of ['.agentic-workflow.json', '.git']) {
    try {
      await lstat(join(path, name));
      return true;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  return false;
}
async function findRoots(roots, problems) {
  const paths = new Set();
  for (const root of roots) {
    try {
      if ((await realpath(root)) !== root) throw Error();
      if (await marked(root)) {
        paths.add(root);
        continue;
      }
      for (const entry of await readdir(root, { withFileTypes: true })) {
        if (!entry.name.startsWith('.') && entry.isDirectory() && (await marked(join(root, entry.name))))
          paths.add(join(root, entry.name));
      }
    } catch {
      problems.push('Configured workspace unavailable');
    }
  }
  return paths;
}
async function fromWorkspace(dir, roots) {
  let repository = null;
  try {
    const raw = JSON.parse(await readSafe(dir, '.agentic-workflow.json'));
    repository = Object.keys(raw.repositories)[0];
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const context = await resolveWorkflowContext({ cwd: dir, repository });
  try {
    if ((await realpath(context.featureHome)) !== context.featureHome || !inside(roots, context.featureHome))
      throw Error();
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  if (
    !inside(roots, context.workspaceRoot) ||
    (await realpath(context.workspaceRoot)) !== context.workspaceRoot
  )
    throw Error();
  for (const r of context.repositories) if (!inside(roots, await realpath(r.path))) throw Error();
  const { storeKey } = await storeIdentity(context);
  const core = await CurrentCore.at(context, {}, { mode: 'read' });
  if (core.store.resolved?.conflict) throw Error();
  if (!(await core.store.active())) return null;
  return { core, id: storeKey, live: true };
}
async function retained(root, name, roots) {
  if (!/^[0-9a-f]{64}$/.test(name)) return;
  const dir = join(root, STORES, name);
  if (!(await lstat(dir)).isDirectory()) throw Error();
  const origin = await readOrigin(dir);
  if (origin.storeKey !== name || !inside(roots, origin.workspace)) return;
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(origin.featureId)) throw Error();
  const opened = await openStore(root, origin);
  if (!opened || opened.origin.storeId !== origin.storeId) throw Error();
  const home = join(origin.workspace, 'docs', 'issues', origin.featureId);
  const context = {
    featureId: origin.featureId,
    workspaceRoot: origin.workspace,
    featureHome: home,
    repositories: [],
  };
  const core = new CurrentCore(context, new CurrentStore(home, dir));
  if (await core.store.active()) return { core, id: name, live: false };
}
async function inventory(roots, problems) {
  const entries = new Map(),
    conflicts = new Set();
  for (const path of await findRoots(roots, problems)) {
    try {
      const row = await fromWorkspace(path, roots);
      if (!row) continue;
      const prior = entries.get(row.id);
      if (prior && prior.core.context.workspaceRoot !== row.core.context.workspaceRoot) {
        conflicts.add(row.id);
        problems.push('Conflicting workspace origins');
        continue;
      }
      entries.set(row.id, row);
    } catch {
      problems.push('A workspace could not be verified');
    }
  }
  try {
    const root = runStoreRoot();
    if (await inspectRoot(root))
      for (const key of await readdir(join(root, STORES))) {
        if (entries.has(key)) continue;
        try {
          const row = await retained(root, key, roots);
          if (row) entries.set(key, row);
        } catch {
          problems.push('Retained history unreadable');
        }
      }
  } catch {
    problems.push('Cannot inspect retained stores');
  }
  for (const id of conflicts) entries.delete(id);
  return entries;
}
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
async function project(entry, detail, links, prior) {
  const { core, id, live } = entry;
  const { state: s, events } = await core.state();
  const position = events.at(-1).hash;
  if (!detail && prior?.position === position && prior.live === live)
    return { summary: { ...prior, time: new Date().toISOString() } };
  const repo =
    core.context.repositories
      .map((r) => (r.alias === 'repository' ? basename(r.path) : r.alias))
      .join(' · ') || basename(core.context.workspaceRoot);
  const candidate = await json(core.store, s.candidate);
  const merge = finalMerge(s, candidate);
  const requests = requestsFor(s, merge);
  const files = detail ? await documents(core, s, live) : [];
  const { log, results } = await evidence(core, s, events, detail);
  const records = await roundsFor(core, s, results, files, events);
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
  if (!detail) return describe(common);
  const memo = new Map();
  const milestone =
    { IMPLEMENTING: 'acceptance', ACCEPTING: 'merge', INTEGRATED: 'completion' }[s.phase] || 'implementation';
  const checks = live ? [await core.check(milestone, s, memo).catch(() => null)] : [];
  const model = transitionView(s, events, checks.filter(Boolean));
  model.edges.forEach((e) => {
    e.conditions = e.conditions.map((c) => safe(c));
  });
  const decisions = s.decisions.map((d) => safe(d.kind + ' · ' + d.reason));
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
