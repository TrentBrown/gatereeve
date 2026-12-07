// R8 receipt (pre-acceptance only): the PR from this branch into main is open,
// ready for review, unmerged, on HEAD, and closes #230, #232 and #236. The PR
// number comes from the branch, never from an argument, so the check identity
// stays stable across rounds.
import { execFileSync } from 'node:child_process';

const run = (command, args) => execFileSync(command, args, { encoding: 'utf8' }).trim();
const head = run('git', ['rev-parse', 'HEAD']);
const fields = 'number,url,state,isDraft,mergedAt,headRefName,baseRefName,headRefOid,closingIssuesReferences';
const pr = JSON.parse(run('gh', ['pr', 'view', 'tb-park-rate-reducers', '--repo', 'TrentBrown/gatereeve', '--json', fields]));
const closes = (pr.closingIssuesReferences ?? []).map(issue => issue.number).sort((a, b) => a - b);
const checks = [
  [pr.state === 'OPEN', `state ${pr.state}`],
  [pr.isDraft === false, `ready for review (isDraft ${pr.isDraft})`],
  [!pr.mergedAt, `unmerged (mergedAt ${pr.mergedAt ?? 'null'})`],
  [pr.headRefName === 'tb-park-rate-reducers', `head branch ${pr.headRefName}`],
  [pr.baseRefName === 'main', `base branch ${pr.baseRefName}`],
  [pr.headRefOid === head, `PR head ${pr.headRefOid} equals HEAD ${head}`],
  [[230, 232, 236].every(number => closes.includes(number)), `closes ${closes.map(number => `#${number}`).join(', ') || 'nothing'}`],
];
console.log(`PR #${pr.number} ${pr.url}`);
for (const [ok, label] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}: ${label}`);
process.exitCode = checks.every(([ok]) => ok) ? 0 : 1;
