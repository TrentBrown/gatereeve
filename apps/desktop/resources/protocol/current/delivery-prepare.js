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
function baseOf(state, repository) {
  const checkpoint = (state.localSlices ?? []).findLast(item => item.repositories?.some(row => row.alias === repository.alias));
  return checkpoint?.repositories.find(row => row.alias === repository.alias).head ?? repository.featureBaseSha ?? null;
}
async function criteriaOf(core, state) {
  if (state.dials?.rigor?.value === 'light') return ['brief'];
  try {
    const facts = planningFacts((await core.store.localBytes('spec.md')).toString('utf8'));
    const afterMerge = new Set(afterMergeCriteria(facts).map(row => row.id));
    return facts.criteria.map(row => row.id).filter(id => !afterMerge.has(id));
  } catch { return null; }
}
async function variant(ctx, scope, repositories, criteria) {
  const input = { repositories, scope, criteria };
  const cli = ['gatereeve candidate', `--scope ${scope}`, ...repositories.map(row => `--pin ${row.alias}=${row.base}..${row.head}`),
    ...criteria.map(id => `--criterion ${id}`)].join(' ');
  return render(ctx.entry, { operation: 'candidate.prepare', cwd: ctx.cwd, input, cli });
}
// `scopes` lists the scopes to offer; a SLICE may narrow the criteria to the
// rows it covers, a FEATURE covers every row reviewed at the boundary.
export async function prepareRun(ctx, scopes = ['SLICE', 'FEATURE']) {
  const repositories = await Promise.all(ctx.core.context.repositories.map(async repo => ({ alias: repo.alias, base: baseOf(ctx.state, repo), head: await headOf(ctx.core, repo) })));
  const criteria = await criteriaOf(ctx.core, ctx.state);
  if (!criteria || repositories.some(row => !row.base || !row.head)) return render(ctx.entry, { operation: 'candidate.prepare', cwd: ctx.cwd, cli: 'gatereeve candidate --help' });
  const variants = Object.fromEntries(await Promise.all(scopes.map(async scope => [scope, await variant(ctx, scope, repositories, criteria)])));
  return { ...variants[scopes[0]], ...(scopes.length > 1 ? { variants } : {}) };
}
