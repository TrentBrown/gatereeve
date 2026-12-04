import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { githubIssueTracker, githubRepository, parseGitHubIssue } from '../../plugin-src/shared/resources/protocol/current/github-issues.js';

const repository = 'example/project';
const repo = { full_name: 'Example/Project', node_id: 'repo-node' };
const issue = { number: 41, node_id: 'issue-node', title: 'Build a widget', body: 'A bounded widget.',
  state: 'open', updated_at: '2026-12-01T01:00:00Z', repository_url: 'https://api.github.com/repos/Example/Project' };
const tracker = (value = issue, repositoryValue = repo) => githubIssueTracker({
  api: async path => path === 'repos/example/project' ? repositoryValue : (assert.equal(path, 'repos/example/project/issues/41'), value),
});

test('issue references resolve against one normalized GitHub remote', () => {
  for (const remote of ['git@github.com:Example/Project.git', 'https://github.com/Example/Project.git', 'ssh://git@github.com/Example/Project']) {
    assert.equal(githubRepository(remote), repository);
  }
  for (const ref of ['41', '#41', 'Example/Project#41', 'https://github.com/Example/Project/issues/41']) {
    assert.deepEqual(parseGitHubIssue(ref, repository), { repository, number: 41 });
  }
  for (const ref of ['Other/Project#41', 'https://github.com/Example/Project/pull/41', '0', '41?x=1', '1e5', '-41']) {
    assert.throws(() => parseGitHubIssue(ref, repository));
  }
  assert.throws(() => githubRepository('https://example.org/Example/Project'), /GitHub.com/);
});

test('issue identity is stable but any changed snapshot receives a different pin', async () => {
  const first = await tracker().retrieve('41', repository);
  const same = await tracker().retrieve('https://github.com/Example/Project/issues/41', repository);
  const changed = await tracker({ ...issue, body: 'Changed requirements.' }).retrieve('41', repository);
  assert.deepEqual(same, first);
  assert.deepEqual(changed.stable, first.stable);
  assert.notEqual(changed.snapshotId, first.snapshotId);
  assert.equal(first.snapshot.body, issue.body);
});

test('missing or mismatched host identity and PR references fail closed', async () => {
  for (const value of [{ ...issue, node_id: null }, { ...issue, number: 42 },
    { ...issue, pull_request: { url: 'irrelevant' } }, { ...issue, repository_url: 'https://api.github.com/repos/Other/Project' }]) {
    await assert.rejects(tracker(value).retrieve('41', repository));
  }
  await assert.rejects(tracker(issue, { ...repo, node_id: null }).retrieve('41', repository));
});

test('host delivery observes actual protection and complete topic PR inventory without writes',async()=>{
  const sha='a'.repeat(40),branch='tb-feature';
  const row={number:42,html_url:'https://github.com/Example/Project/pull/42',state:'open',
    head:{repo:{full_name:'Example/Project'},ref:branch,sha},base:{repo:{full_name:'Example/Project'},ref:'main'}};
  const fake=(rows=[row],protection={name:'main',protected:true,commit:{sha}})=>githubIssueTracker({api:async path=>{
    if(path.endsWith('/branches/main'))return protection;
    const [endpoint,query]=path.split('?');assert.equal(endpoint,'repos/example/project/pulls');
    assert.deepEqual(Object.fromEntries(new URLSearchParams(query)),{state:'all',head:'example:'+branch,per_page:'100'});
    return rows;
  }});
  assert.deepEqual(await fake().observeProtection(repository,'main'),{name:'main',protected:true,sha});
  assert.deepEqual(await fake().observeTopicPullRequests(repository,branch),[{number:42,url:row.html_url,head:sha,target:'main',state:'open'}]);
  await assert.rejects(fake([{...row,head:{...row.head,repo:{full_name:'other/project'}}}]).observeTopicPullRequests(repository,branch),/differs/);
  await assert.rejects(fake(Array(100).fill(row)).observeTopicPullRequests(repository,branch),/incomplete/);
  await assert.rejects(fake([], {name:'some-other',protected:true,commit:{sha}}).observeProtection(repository,'main'),/exact release branch/);
});

test('exact forward ancestry and complete exact-head status inventories are observed, not inferred',async()=>{
  const {githubIssueTracker}=await import('../../plugin-src/shared/resources/protocol/current/github-issues.js');
  const base='a'.repeat(40),head='b'.repeat(40);let forward=true,complete=true;
  const tracker=githubIssueTracker({api:async path=>{
    if(path.includes('/compare/'))return {status:forward?'ahead':'diverged',ahead_by:1,behind_by:forward?0:1,base_commit:{sha:base},merge_base_commit:{sha:base},commits:[{sha:head}]};
    if(path.includes('/check-runs'))return {total_count:complete?1:2,check_runs:[{id:9,name:'external',head_sha:head,status:'completed',conclusion:'failure'}]};
    return {total_count:1,sha:head,statuses:[{context:'external',state:'pending'}]};
  }});
  assert.deepEqual(await tracker.observeFastForward('example/project',base,head),{from:base,to:head,ancestor:true});
  forward=false;assert.equal((await tracker.observeFastForward('example/project',base,head)).ancestor,false);
  const observed=await tracker.observeCommitChecks('example/project',head);
  assert.equal(observed.checks[0].conclusion,'failure');assert.equal(observed.statuses[0].state,'pending');
  complete=false;await assert.rejects(tracker.observeCommitChecks('example/project',head),/inventory is incomplete/);
});
