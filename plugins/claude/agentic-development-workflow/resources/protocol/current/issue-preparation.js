import { isAbsolute, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { currentDesignApproval, latestImplementation, identity, digest, requireThat } from './contracts.js';
import { requirements, git } from './evidence.js';
import { assertPlanningProof } from './planning.js';
import { CurrentCore } from './core.js';
import { githubIssueTracker, githubRepository } from './github-issues.js';

const human = decision => decision?.authority?.kind === 'human-confirmed';
const same = (left, right) => left?.hash && left.hash === right?.hash;
const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;
// #254: a recorded issue snapshot stays current while what it records of the
// issue (identity, repository, title, body and state) is unchanged. Only
// updatedAt may differ: comments, including GateReeve's own park comments,
// move it without changing the approved requirements. Both records must have
// the exact shape the GitHub tracker writes, or they never match.
const keys = (value, expected) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join() === [...expected].sort().join();
const STABLE = ['tracker', 'host', 'repositoryId', 'issueId', 'number'];
const SNAPSHOT = ['stable', 'repository', 'title', 'body', 'state', 'updatedAt'];
const wellFormedIssue = issue => keys(issue, ['schemaVersion', 'stable', 'snapshot', 'snapshotId']) && issue.schemaVersion === 1
  && keys(issue.stable, STABLE) && keys(issue.snapshot, SNAPSHOT) && issue.snapshotId === identity(issue.snapshot)
  && identity(issue.stable) === identity(issue.snapshot.stable) && typeof issue.snapshot.repository === 'string'
  && typeof issue.snapshot.title === 'string' && (issue.snapshot.body === null || typeof issue.snapshot.body === 'string')
  && ['open', 'closed'].includes(issue.snapshot.state) && typeof issue.snapshot.updatedAt === 'string';
const issueContent = issue => identity(Object.fromEntries(SNAPSHOT.filter(key => key !== 'updatedAt').map(key => [key, issue.snapshot[key]])));
// An unreadable record is a malformed record: it matches nothing.
function parseRecord(bytes) {
  try { return JSON.parse(bytes.toString('utf8')); } catch { return null; }
}
export function sameIssueContent(recorded, live) {
  return wellFormedIssue(recorded) && wellFormedIssue(live) && issueContent(recorded) === issueContent(live);
}

// Reuse actual retained approval events. A prepared manifest is only a
// reference to that authority; a later admission must reopen the same store
// and verify the referenced events/proof, rather than trust a manifest's text.
export async function approvedPreparation(core) {
  const { state } = await core.state();
  requireThat(state.dials.rigor.value === 'full' && state.dials.autonomy.value === 'supervised',
    'Issue preparation requires the supervised full planning run');
  requireThat(['PLANNING', 'IMPLEMENTING'].includes(state.phase) && !state.candidate && !state.paused,
    'Preparation must precede candidate implementation and use the active planning run');
  const docs = await requirements(core.store, ['design.md', 'spec.md'], { capture: false });
  const design = currentDesignApproval(state, docs['design.md'].hash);
  requireThat(human(design), 'Current human design approval is required');
  requireThat(same(state.specValidation?.design, docs['design.md']) && same(state.specValidation?.spec, docs['spec.md']),
    'Current specification validation is required');
  await assertPlanningProof(await core.store.json(state.specValidation.proof), await core.store.get(state.specValidation.spec));
  // Existing full human-authorized plans already bind both design and spec.
  // The separate approval permits preparation without optional plan/issues.
  const spec = state.decisions.findLast(item => item.kind === 'approve-spec' || item.kind === 'amend' || item.kind === 'authorize-implementation');
  requireThat(human(spec) && same(spec.documents?.['spec.md'], docs['spec.md']) && same(spec.documents?.['design.md'], docs['design.md'])
    && (spec.kind === 'approve-spec' || spec.kind === 'authorize-implementation' && latestImplementation(state)?.event === spec.event),
  'Current human specification approval is required');
  const issueRecord = await core.store.fingerprint('issue-preparation.json');
  requireThat(same(design.issuePreparation, issueRecord) && same(spec.issuePreparation, issueRecord),
    'Prepared issue snapshot was not bound to the current human design and specification approvals');
  for (const reference of [design.documents?.['design.md'], spec.documents['design.md'], spec.documents['spec.md'],
    design.issuePreparation, spec.issuePreparation, state.specValidation.spec, state.specValidation.design]) {
    await core.store.get(reference);
  }
  const resolved = core.store.resolved;
  requireThat(resolved?.origin?.storeId && resolved.storeKey && !resolved.conflict, 'A stable, unambiguous authoritative run store is required');
  return { runId: state.runId, store: { storeId: resolved.origin.storeId, storeKey: resolved.storeKey },
    commitments: docs, approvals: { design: design.event, spec: spec.event, validation: state.specValidation.proof } };
}

export async function inspectIssuePreparation(context, reference, { tracker = githubIssueTracker(), runtime = {}, runGit = git } = {}) {
  requireThat(context.mode === 'configured' && context.repositories.length === 1, 'Preparation requires a configured single-repository feature workspace');
  const repo = context.repositories[0];
  const call = async args => (await runGit(repo.path, args, { gitExecutable: runtime.gitExecutable ?? 'git' })).trim();
  const slug = githubRepository(await call(['config', '--get', `remote.${repo.remote ?? 'origin'}.url`]), repo.path);
  const live = await tracker.retrieve(reference, slug);
  const branch = await call(['symbolic-ref', '--short', 'HEAD']);
  requireThat(branch === context.featureId, 'Prepare on the named feature branch, not another delivery branch');
  const target = repo.releaseBranch ?? repo.integrationBranch;
  requireThat(target && branch !== target && !/^development(?:-|$)/u.test(branch), 'Preparation needs a topic branch and a distinct release target');
  const base = repo.featureBaseSha;
  requireThat(SHA.test(base ?? ''), 'Configure the exact original feature base SHA');
  const head = await call(['rev-parse', 'HEAD']);
  requireThat(SHA.test(head), 'Preparation needs an exact commit');
  await call(['merge-base', '--is-ancestor', base, head]).catch(() => {
    throw new Error('Original feature base is not an ancestor of the preparation commit');
  });
  const featurePath = relative(repo.path, context.featureHome).split(sep).join('/');
  requireThat(featurePath && featurePath.split('/')[0] !== '..' && !isAbsolute(featurePath), 'Preparation artifacts must be inside the repository');
  const core = await CurrentCore.at(context, runtime, { mode: 'read' });
  const approval = await approvedPreparation(core);
  const issue = parseRecord(await core.store.localBytes('issue-preparation.json'));
  requireThat(sameIssueContent(issue, live), 'Issue changed since preparation began; reprepare the approved requirements for the new snapshot');
  const artifacts = {};
  for (const name of ['issue-preparation.json', 'design.md', 'spec.md', 'interview.md', 'plan.md', 'issues.md', 'tracker.md', 'scratchpad.md', 'decisions.md']) {
    const path = `${featurePath}/${name}`;
    const required = ['issue-preparation.json', 'design.md', 'spec.md'].includes(name);
    let blob;
    // Read only tracked, regular blobs of this immutable preparation commit.
    try { blob = await call(['ls-tree', head, '--', path]); } catch (error) { throw new Error(`Cannot inspect preparation artifact ${path}: ${error.message}`); }
    if (!blob && !required) continue;
    requireThat(/^100644 blob [0-9a-f]+\t/u.test(blob), `Missing or unsafe committed preparation artifact: ${path}`);
    const bytes = await core.store.localBytes(name);
    const ref = { hash: digest(bytes), bytes: bytes.length };
    // Compute the Git blob ID from the exact captured bytes, rather than
    // reading the file again after it may have changed.
    const object = blob.split(/\s+/u)[2];
    const captured = createHash(object.length === 64 ? 'sha256' : 'sha1')
      .update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    requireThat(captured === object, `Uncommitted or mismatched preparation artifact: ${path}`);
    if (name === 'issue-preparation.json') requireThat(identity(parseRecord(bytes)) === identity(issue), 'Committed issue snapshot differs from selected issue');
    else if (required) requireThat(same(approval.commitments[name], ref), `Committed ${name} differs from approved bytes`);
    artifacts[name] = { path, ...ref };
  }
  requireThat(await tracker.observeBranch(slug, branch) === head, 'Push the approved preparation commit to its feature branch before dispatch');
  const manifest = { schemaVersion: 1, kind: 'gatereeve-issue-preparation', featureId: context.featureId,
    repository: slug, issue, source: { branch, head, target, base }, artifacts,
    authority: { ...approval, commitments: undefined } };
  // Keep JSON canonical (no undefined values).
  delete manifest.authority.commitments;
  return { ...manifest, preparationId: identity(manifest) };
}
