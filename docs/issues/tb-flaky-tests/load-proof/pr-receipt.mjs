#!/usr/bin/env node
// PR-state receipt: the feature PR is open, ready for review, unmerged, into
// main, on this checkout's HEAD, and its public text names no local paths.
import { execFileSync } from 'node:child_process';
const branch = 'tb-flaky-tests';
const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const [pr] = JSON.parse(execFileSync('gh', ['pr', 'list', '--head', branch, '--state', 'all', '--json', 'number,state,isDraft,mergedAt,headRefOid,baseRefName,title,body,url'], { encoding: 'utf8' }));
const problems = [];
if (!pr) problems.push('no PR for the branch');
else {
  if (pr.state !== 'OPEN') problems.push(`state ${pr.state}`);
  if (pr.isDraft) problems.push('draft');
  if (pr.mergedAt) problems.push('merged');
  if (pr.baseRefName !== 'main') problems.push(`base ${pr.baseRefName}`);
  if (pr.headRefOid !== head) problems.push(`PR head ${pr.headRefOid} is not HEAD ${head}`);
  if (/\/Users\/|\/private\/tmp|\/home\/[a-z]/u.test(`${pr.title}\n${pr.body}`)) problems.push('local path in PR text');
}
console.log(JSON.stringify({ number: pr?.number, url: pr?.url, state: pr?.state, isDraft: pr?.isDraft, mergedAt: pr?.mergedAt, base: pr?.baseRefName, head: pr?.headRefOid, problems }, null, 2));
if (problems.length) process.exit(1);
