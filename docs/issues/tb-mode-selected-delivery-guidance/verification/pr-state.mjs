#!/usr/bin/env node
// R9 receipt: the delivery PR is open, ready, unmerged, from this branch into
// main, on the checked-out HEAD, and closes #220. It takes no arguments, so the
// Verification check identity stays stable across candidates.
import { execFileSync } from 'node:child_process';

const BRANCH = 'tb-mode-selected-delivery-guidance';
const run = (command, args) => execFileSync(command, args, { encoding: 'utf8' }).trim();
const head = run('git', ['rev-parse', 'HEAD']);
const pr = JSON.parse(run('gh', ['pr', 'view', BRANCH, '--json',
  'number,url,state,isDraft,mergedAt,headRefName,headRefOid,baseRefName,closingIssuesReferences']));
const failures = [];
if (pr.state !== 'OPEN') failures.push(`state is ${pr.state}, not OPEN`);
if (pr.isDraft) failures.push('the PR is a draft');
if (pr.mergedAt) failures.push('the PR is merged');
if (pr.headRefName !== BRANCH) failures.push(`head branch is ${pr.headRefName}`);
if (pr.baseRefName !== 'main') failures.push(`base branch is ${pr.baseRefName}, not main`);
if (pr.headRefOid !== head) failures.push(`PR head ${pr.headRefOid} differs from HEAD ${head}`);
if (!(pr.closingIssuesReferences ?? []).some(issue => issue.number === 220)) failures.push('the PR does not close #220');
console.log(JSON.stringify({ number: pr.number, url: pr.url, head, state: pr.state, isDraft: pr.isDraft, failures }, null, 2));
process.exit(failures.length ? 1 : 0);
