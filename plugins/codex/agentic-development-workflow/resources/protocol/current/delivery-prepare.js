// The exact candidate.prepare input for the next candidate (issue #220): each
// repository's base (its latest local checkpoint, else the feature base) and
// checked-out head, and the approved rubric rows reviewed at the boundary.
import { planningFacts } from './planning.js';
import { afterMergeCriteria } from './review-packet.js';
import { configuredGit } from './authorization.js';
import { render } from './delivery-render.js';

async function headOf(core, repository) {
  try { return (await configuredGit(core)(repository.path, ['rev-parse', 'HEAD'])).trim(); } catch { return null; }
}
// A SLICE starts from the repository's latest accepted slice: its hosted
// integration, else its latest local checkpoint, else the feature base. A
// FEATURE always reviews from the configured feature base.
function baseOf(state, repository, scope) {
  if (scope === 'FEATURE') return repository.featureBaseSha ?? null;
  // The latest merge (governed or outside, #199), else the hosted integration.
  const integrated = state.lastMerges?.[repository.alias] ?? state.integrations?.[repository.alias]?.integrationSha;
  if (integrated) return integrated;
  const checkpoint = (state.localSlices ?? []).findLast(item => item.repositories?.some(row => row.alias === repository.alias));
  return checkpoint?.repositories.find(row => row.alias === repository.alias).head ?? repository.featureBaseSha ?? null;
}
// The branch a hosted candidate is merged into, as the local remote-tracking
// ref last saw it (an advanced target is captured; no fetch): the release
// branch for a FEATURE, the integration branch for a hosted SLICE. A local
// SLICE is assessed against its base.
async function targetOf(ctx, repository, scope) {
  const hostedSlice = scope === 'SLICE' && ctx.state.sliceDelivery !== 'local';
  if (scope !== 'FEATURE' && !hostedSlice) return null;
  const branch = scope === 'FEATURE' ? repository.releaseBranch || repository.integrationBranch : repository.integrationBranch;
  if (!branch) return null;
  try { return (await configuredGit(ctx.core)(repository.path, ['rev-parse', '--verify', '--quiet', `refs/remotes/${repository.remote ?? 'origin'}/${branch}`])).trim() || null; }
  catch { return null; }
}
async function criteriaOf(core, state) {
  if (state.dials?.rigor?.value === 'light') return ['brief'];
  try {
    const facts = planningFacts((await core.store.localBytes('spec.md')).toString('utf8'));
    const afterMerge = new Set(afterMergeCriteria(facts).map(row => row.id));
    return facts.criteria.map(row => row.id).filter(id => !afterMerge.has(id));
  } catch { return null; }
}
const needsTarget = (ctx, scope) => scope === 'FEATURE' || ctx.state.sliceDelivery !== 'local';
async function pinsFor(ctx, scope) {
  return Promise.all(ctx.core.context.repositories.map(async repo => {
    const target = await targetOf(ctx, repo, scope);
    return { alias: repo.alias, base: baseOf(ctx.state, repo, scope), head: await headOf(ctx.core, repo),
      ...(target ? { target } : needsTarget(ctx, scope) ? { target: null } : {}) };
  }));
}
// A pin is exact when its base and head are known and, for a hosted target,
// the target is known; an unknown hosted target is never left to default.
const exact = pins => pins.every(row => row.base && row.head && row.target !== null);
function variant(ctx, scope, repositories, criteria) {
  const input = { repositories, scope, criteria };
  const cli = ['gatereeve candidate', `--scope ${scope}`, ...repositories.map(row => `--pin ${row.alias}=${row.base}..${row.head}`),
    ...repositories.filter(row => row.target).map(row => `--target ${row.alias}=${row.target}`), ...criteria.map(id => `--criterion ${id}`)].join(' ');
  return render(ctx.entry, { operation: 'candidate.prepare', cwd: ctx.cwd, input, cli });
}
// `scopes` lists the scopes to offer; a SLICE may narrow the criteria to the
// rows it covers, a FEATURE covers every row reviewed at the boundary.
// A repair after failed hosted CI keeps the failed candidate's selection:
// its repositories, bases, targets and criteria; only the head moves.
export async function repairRun(ctx) {
  const repositories = await Promise.all(ctx.candidate.repositories.map(async pin => {
    const repo = ctx.core.context.repositories.find(item => item.alias === pin.alias) ?? { path: null };
    return { alias: pin.alias, base: pin.base, head: await headOf(ctx.core, repo), ...(pin.target && pin.target !== pin.base ? { target: pin.target } : {}) };
  }));
  const criteria = ctx.candidate.criteria;
  if (!Array.isArray(criteria) || !criteria.length || repositories.some(row => !row.head))
    return render(ctx.entry, { operation: 'candidate.prepare', cwd: ctx.cwd, cli: 'gatereeve candidate --help' });
  return variant(ctx, ctx.candidate.scope, repositories, criteria);
}
export async function prepareRun(ctx, scopes = ['SLICE', 'FEATURE']) {
  const criteria = await criteriaOf(ctx.core, ctx.state);
  // A scope whose pins cannot be named exactly (no recorded base) is not offered.
  const buildable = (await Promise.all(scopes.map(async scope => [scope, await pinsFor(ctx, scope)]))).filter(([, pins]) => exact(pins));
  if (!criteria || !buildable.length) return render(ctx.entry, { operation: 'candidate.prepare', cwd: ctx.cwd, cli: 'gatereeve candidate --help' });
  const variants = Object.fromEntries(buildable.map(([scope, pins]) => [scope, variant(ctx, scope, pins, criteria)]));
  return { ...variants[buildable[0][0]], ...(scopes.length > 1 ? { variants } : {}) };
}
