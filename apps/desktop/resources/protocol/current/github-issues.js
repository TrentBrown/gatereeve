import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { normalizeRemote } from '../../storage/run-stores.js';
import { identity, requireThat } from './contracts.js';

const run = promisify(execFile);
const REPOSITORY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u;
const NUMBER = /^[1-9][0-9]*$/u;

export function githubRepository(remote, cwd) {
  const key = normalizeRemote(remote, cwd);
  requireThat(key.startsWith('github.com/') && REPOSITORY.test(key.slice(11)), 'Preparation requires a GitHub.com repository remote');
  return key.slice(11);
}

export function parseGitHubIssue(reference, repository) {
  requireThat(REPOSITORY.test(repository), 'A GitHub repository is required');
  const raw = String(reference);
  const qualified = /^(?:https:\/\/github\.com\/([^/]+\/[^/]+)\/issues\/([1-9]\d*)|([^/#]+\/[^/#]+)#([1-9]\d*))$/iu.exec(raw);
  const number = qualified ? qualified[2] ?? qualified[4] : raw.replace(/^#/u, '');
  const named = qualified ? qualified[1] ?? qualified[3] : repository;
  requireThat(REPOSITORY.test(named) && named.toLowerCase() === repository.toLowerCase(), 'Issue belongs to a different repository');
  requireThat(NUMBER.test(number) && Number.isSafeInteger(Number(number)), 'Expected an issue number, owner/repo#number, or GitHub issue URL');
  return { repository: repository.toLowerCase(), number: Number(number) };
}

// The small tracker interface returns a stable issue identity and an immutable
// snapshot. Authenticated host observations, not text in an issue, establish
// repository and issue identity. Issue text never grants workflow authority.
export function githubIssueTracker({ api = async path => JSON.parse((await run('gh', ['api', '--hostname', 'github.com', path],
  { timeout: 30000, maxBuffer: 4 * 1024 * 1024 })).stdout), hostCommand = null } = {}) {
  return {
    async observeBranch(repository, branch) {
      requireThat(REPOSITORY.test(repository) && /^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(branch), 'Invalid preparation branch reference');
      const observed = await api(`repos/${repository}/git/ref/heads/${encodeURIComponent(branch)}`);
      requireThat(observed?.ref === `refs/heads/${branch}` && observed.object?.type === 'commit'
        && /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u.test(observed.object.sha), 'GitHub did not confirm the preparation branch commit');
      return observed.object.sha;
    },
    async observeProtection(repository,branch){
      requireThat(REPOSITORY.test(repository)&&/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(branch),'Invalid release protection reference');
      const observed=await api(`repos/${repository}/branches/${encodeURIComponent(branch)}`);
      requireThat(observed?.name===branch&&typeof observed.protected==='boolean'
        &&/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u.test(observed.commit?.sha),'GitHub did not confirm the exact release branch');
      return {name:branch,protected:observed.protected,sha:observed.commit.sha};
    },
    // An existing topic PR is a delivery identity, not proof of acceptance.
    // Inventory all states to prevent an unexpected second PR after retry.
    async observeTopicPullRequests(repository,branch){
      requireThat(REPOSITORY.test(repository)&&/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(branch),'Invalid PR topic reference');
      const query=new URLSearchParams({state:'all',head:repository.split('/')[0]+':'+branch,per_page:'100'});
      const rows=await api(`repos/${repository}/pulls?${query}`);
      requireThat(Array.isArray(rows)&&rows.length<100,'Topic PR inventory is incomplete or unavailable');
      return rows.map(row=>{
        requireThat(row.head?.repo?.full_name?.toLowerCase()===repository.toLowerCase()
          &&row.head.ref===branch&&row.base?.repo?.full_name?.toLowerCase()===repository.toLowerCase()
          &&Number.isSafeInteger(row.number)&&row.number>0
          &&['open','closed'].includes(row.state)&&typeof row.html_url==='string'
          &&/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u.test(row.head.sha),
        'GitHub topic PR differs from the admitted repository or branch');
        return {number:row.number,url:row.html_url,head:row.head.sha,target:row.base.ref,state:row.state};
      });
    },
    async observeFastForward(repository,from,to){
      requireThat(REPOSITORY.test(repository)&&[from,to].every(sha=>/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(sha)),
        'Invalid exact target ancestry reference');
      const row=await api(`repos/${repository}/compare/${from}...${to}`);
      return {from,to,ancestor:row.status==='ahead'&&row.behind_by===0&&row.ahead_by>0
        &&row.base_commit?.sha===from&&row.merge_base_commit?.sha===from&&row.commits?.at(-1)?.sha===to};
    },
    async observeCommitChecks(repository,head){
      requireThat(REPOSITORY.test(repository)&&/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(head),'Invalid exact CI check head');
      const [checks,status]=await Promise.all([api(`repos/${repository}/commits/${head}/check-runs?filter=latest&per_page=100`),
        api(`repos/${repository}/commits/${head}/status?per_page=100`)]);
      requireThat(Array.isArray(checks.check_runs)&&checks.total_count===checks.check_runs.length&&checks.check_runs.length<100
        &&Array.isArray(status.statuses)&&status.total_count===status.statuses.length&&status.statuses.length<100&&status.sha===head,
      'Exact-head check/status inventory is incomplete');
      return {checks:checks.check_runs.map(row=>{
        requireThat(row.head_sha===head&&typeof row.name==='string','Check run differs from exact head');
        return {id:row.id,name:row.name,status:row.status,conclusion:row.conclusion??null};
      }),statuses:status.statuses.map(row=>({context:row.context,state:row.state}))};
    },
    async observeActionsRuns(repository,head){
      requireThat(REPOSITORY.test(repository)&&/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u.test(head),'Invalid exact CI head');
      const query=new URLSearchParams({head_sha:head,per_page:'100'});
      const rows=await api(`repos/${repository}/actions/runs?${query}`);
      requireThat(Array.isArray(rows?.workflow_runs)&&rows.workflow_runs.length<100
        &&rows.total_count===rows.workflow_runs.length,'Exact-head CI inventory is incomplete');
      return rows.workflow_runs.map(row=>{
        requireThat(row.head_sha===head&&Number.isSafeInteger(row.id)&&row.id>0
          &&Number.isSafeInteger(row.run_attempt)&&row.run_attempt>0,'GitHub CI inventory returned an invalid head or attempt');
        return {run:String(row.id),attempt:String(row.run_attempt),status:row.status,conclusion:row.conclusion??null,head:row.head_sha};
      });
    },
    async retrieve(reference, repository) {
      const selected = parseGitHubIssue(reference, repository);
      const repo = await api(`repos/${selected.repository}`);
      requireThat(repo?.full_name?.toLowerCase() === selected.repository && typeof repo.node_id === 'string' && repo.node_id,
        'GitHub did not confirm the exact repository identity');
      const issue = await api(`repos/${selected.repository}/issues/${selected.number}`);
      requireThat(issue?.number === selected.number && typeof issue.node_id === 'string' && issue.node_id && !issue.pull_request,
        'GitHub did not return the requested issue (pull requests are not issues for preparation)');
      requireThat(issue.repository_url === `https://api.github.com/repos/${repo.full_name}`,
        'GitHub issue repository identity does not match');
      requireThat(typeof issue.title === 'string' && typeof issue.updated_at === 'string' && ['open', 'closed'].includes(issue.state)
        && (issue.body === null || typeof issue.body === 'string'), 'Incomplete GitHub issue snapshot');
      const stable = { tracker: 'github', host: 'github.com', repositoryId: repo.node_id, issueId: issue.node_id, number: selected.number };
      const snapshot = { stable, repository: repo.full_name.toLowerCase(), title: issue.title, body: issue.body,
        state: issue.state, updatedAt: issue.updated_at };
      return { schemaVersion: 1, stable, snapshot, snapshotId: identity(snapshot) };
    },
    // Only the existing policy-authorized follow-up operation calls this
    // transport. No issue-writing command is exposed by github prepare.
    async fileFollowUp({ repository, marker, title, body }) {
      requireThat(hostCommand && REPOSITORY.test(repository) && typeof marker === 'string' && marker
        && typeof title === 'string' && title && typeof body === 'string' && body.includes(marker),
      'Follow-up delivery requires an authorized host transport and deduplication marker');
      const find = async args => JSON.parse(await hostCommand(['issue', 'list', '--repo', repository, '--state', 'open',
        ...args, '--json', 'number,url,body']) || '[]').find(issue => String(issue.body ?? '').includes(marker));
      // Search older issues and also inspect recently created ones because
      // search indexing may lag a successful write with a lost response.
      const existing = await find(['--search', `"${marker}" in:body`, '--limit', '20']) ?? await find(['--limit', '100']);
      if (existing) return { number: existing.number, url: existing.url, reused: true };
      const url = (await hostCommand(['issue', 'create', '--repo', repository, '--title', title, '--body', body])).trim().split(/\s+/u).at(-1);
      const number = Number(/\/issues\/(\d+)$/u.exec(url)?.[1]);
      requireThat(Number.isSafeInteger(number) && number > 0, 'Follow-up host returned no issue URL');
      return { number, url, reused: false };
    },
  };
}
