// Grant-time repository setup check (#231). Before a goal grant or a Warren
// dispatch, report what the target repository lacks for acceptance while the
// human is still present: committed code-health setup (or an opt-out) and
// hosted CI (grant-setup-ci.js). Read-only: committed files come from Git at
// one commit, live facts from the GitHub API.
import { requireThat } from './contracts.js';
import { policySnippet, policyOptsOutCodeHealth } from './warren-policy.js';
import { git, committed, githubApi, inspectHostedCi } from './grant-setup-ci.js';

export { githubApi, workflowFacts } from './grant-setup-ci.js';
const REPOSITORY = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/u;
// The committed setup a code-health run needs (also checked by Warren admission).
export const CODE_HEALTH_SETUP_PATHS = Object.freeze(['.habit-hooks/config.toml', '.habit-hooks/gatereeve/config.toml']);
const RUN_START_AUTHORITY = { kind: 'human-confirmed', instruction: '<the human\'s words opting out>', context: '<where and when they said it>' };

function codeHealthReport({ present, optOut }) {
  const missing = CODE_HEALTH_SETUP_PATHS.filter(path => !present[path]);
  if (!missing.length) return { status: 'configured', missing };
  if (optOut) return { status: 'opted-out', missing, optOut };
  return { status: 'missing', missing };
}

function codeHealthGap(repository, report) {
  if (report.status !== 'missing') return [];
  return [{ id: 'code-health-setup', area: 'code-health', blocking: true,
    summary: `${repository} has no committed code-health setup (${report.missing.join(', ')} missing), and no opt-out is recorded`,
    remedies: ['Set up Habit Hooks in the repository and commit its config (the human approves the governed config)'],
    grantOptions: [
      'Fix the setup before granting: commit the Habit Hooks config, then grant',
      'Opt out of code health for this run in the grant: run.start codeHealth (standalone goal run) or the host policy file (Warren dispatch)'],
    snippets: {
      policyFile: policySnippet({ kind: 'code-health-opt-out' }, { repository }).json,
      runStart: JSON.stringify({ codeHealth: { optOut: true, authority: RUN_START_AUTHORITY } }, null, 2) } }];
}

// `codeHealthOptOut`: an opt-out already recorded on the run ({source}) or
// null; a host policy snapshot that lists the repository also counts.
export async function inspectGrantSetup({ root, commit = 'HEAD', repository, policy = null, codeHealthOptOut = null, api = githubApi() }) {
  requireThat(typeof repository === 'string' && REPOSITORY.test(repository), 'A GitHub owner/name repository is required');
  const resolved = (await git(root, ['rev-parse', '--verify', `${commit}^{commit}`])).trim();
  const present = Object.fromEntries(await Promise.all(CODE_HEALTH_SETUP_PATHS.map(async path => [path, await committed(root, resolved, path) !== null])));
  const optOut = codeHealthOptOut ?? (policyOptsOutCodeHealth(policy, repository) ? { source: `host policy file snapshot ${policy.digest}` } : null);
  const codeHealth = codeHealthReport({ present, optOut });
  const ci = await inspectHostedCi({ root, commit: resolved, repository, api });
  const gaps = [...codeHealthGap(repository, codeHealth), ...ci.gaps];
  return { schemaVersion: 1, kind: 'gatereeve-grant-setup', repository, commit: resolved,
    ready: !gaps.some(gap => gap.blocking), complete: !ci.warnings.length, codeHealth,
    hostedCi: ci.report, gaps, warnings: ci.warnings };
}

// Each gap with its remedies and grant options, then the warnings, for
// refusals and terminal output.
export function describeGrantSetup(report) {
  return [...report.gaps.flatMap(gap => [`${gap.blocking ? 'BLOCKING' : 'gap'} ${gap.id}: ${gap.summary}`,
    ...gap.remedies.map(remedy => `  remedy: ${remedy}`), ...gap.grantOptions.map(option => `  grant option: ${option}`)]),
  ...report.warnings.map(warning => `warning: ${warning}`)].join('\n');
}
