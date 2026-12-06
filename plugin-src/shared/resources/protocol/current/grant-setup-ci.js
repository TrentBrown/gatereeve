// Hosted-CI half of the grant-time setup check (#231): which committed
// workflows run on pull requests, whether GitHub will run them, and whether
// the secrets they reference exist. An unreadable Actions setting or workflow
// state is a blocking gap (fail closed); only unverifiable secrets warn.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const WORKFLOW_DIR = '.github/workflows';
const ON_KEY = /^(?:on|"on"|'on')\s*:(.*)$/u;
const TRIGGER = /(?:^|[\s[{,'"-])pull_request(?:_target)?(?=$|[\s\]},:'"])/u;
const SECRET = /\bsecrets\s*(?:\.\s*([A-Za-z_][A-Za-z0-9_]*)|\[\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\])/gu;

// Production GitHub reader. A failed call carries the HTTP status when gh
// reports one, so callers can tell "none here" (404/422) from "can't read".
export function githubApi({ exec = run } = {}) {
  return async path => {
    try {
      const { stdout } = await exec('gh', ['api', '--hostname', 'github.com', path], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 30000 });
      return JSON.parse(stdout);
    } catch (error) {
      const status = /\(HTTP (\d{3})\)/u.exec(String(error.stderr ?? error.message))?.[1];
      throw Object.assign(new Error(`GitHub API ${path.split('?')[0]} failed${status ? ` (HTTP ${status})` : ''}`), { status: status ? Number(status) : null });
    }
  };
}

export const git = async (root, args) => (await run('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })).stdout;
export async function committed(root, commit, path) {
  try { return await git(root, ['show', `${commit}:${path}`]); } catch { return null; }
}


// Workflow files GitHub reads: the top level of .github/workflows only.
async function workflowFiles(root, commit) {
  const listing = await git(root, ['ls-tree', '--name-only', `${commit}:${WORKFLOW_DIR}`]).catch(() => '');
  const names = listing.split('\n').filter(name => /\.ya?ml$/u.test(name));
  return Promise.all(names.map(async name => {
    const path = `${WORKFLOW_DIR}/${name}`;
    return { path, text: await committed(root, commit, path) ?? '' };
  }));
}

const uncommented = text => text.split('\n').map(line => line.replace(/(^|\s)#.*$/u, '')).join('\n');
// Whether the top-level `on:` key names pull_request(_target): inline
// (`on: [push, pull_request]`) or as a direct child key or list item. Other
// mentions (a workflow_run condition, a step) are not triggers.
function runsOnPullRequest(lines) {
  const start = lines.findIndex(line => ON_KEY.test(line));
  if (start === -1) return false;
  const inline = ON_KEY.exec(lines[start])[1].trim();
  if (inline) return TRIGGER.test(inline);
  const block = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/u.test(line)) break;
    if (line.trim()) block.push(line);
  }
  const indent = Math.min(...block.map(line => line.length - line.trimStart().length));
  return block.some(line => line.length - line.trimStart().length === indent && TRIGGER.test(line.trim().split(':')[0]));
}
export function workflowFacts(text) {
  const body = uncommented(text);
  const secrets = new Set();
  for (const match of body.matchAll(SECRET)) secrets.add(match[1] ?? match[2]);
  secrets.delete('GITHUB_TOKEN');
  return { pullRequest: runsOnPullRequest(body.split('\n')), secrets: [...secrets].sort() };
}

// One GitHub read; `absent` statuses mean an empty answer, others unknown.
async function read(api, path, absent = []) {
  try { return { value: await api(path) }; } catch (error) {
    if (absent.includes(error.status)) return { value: null };
    return { error: error.message };
  }
}

async function secretNames(api, repository) {
  const base = `repos/${repository}`;
  const lists = [await read(api, `${base}/actions/secrets?per_page=100`),
    await read(api, `${base}/actions/organization-secrets?per_page=100`, [403, 404, 422])];
  const environments = await read(api, `${base}/environments?per_page=100`, [404]);
  lists.push(environments);
  for (const environment of environments.value?.environments ?? [])
    lists.push(await read(api, `${base}/environments/${encodeURIComponent(environment.name)}/secrets?per_page=100`, [404]));
  const names = new Set(), errors = [];
  for (const list of lists) {
    if (list.error) errors.push(list.error);
    for (const secret of list.value?.secrets ?? []) names.add(secret.name);
    if (list.value?.secrets && list.value.total_count > list.value.secrets.length) errors.push('A secret listing has more than one page');
  }
  return { names, errors };
}

async function workflowStates(api, repository) {
  const result = await read(api, `repos/${repository}/actions/workflows?per_page=100`);
  if (result.error) return { states: null, error: result.error };
  return { states: new Map((result.value?.workflows ?? []).map(item => [item.path, item.state])) };
}

async function hostedCiFacts({ root, commit, repository, api }) {
  const permissions = await read(api, `repos/${repository}/actions/permissions`);
  const files = (await workflowFiles(root, commit)).map(file => ({ path: file.path, ...workflowFacts(file.text) }));
  const pullRequest = files.filter(file => file.pullRequest);
  const { states, error: stateError } = await workflowStates(api, repository);
  const workflows = pullRequest.map(file => ({ path: file.path, state: states?.get(file.path) ?? null, secrets: file.secrets }));
  const referenced = [...new Set(workflows.flatMap(item => item.secrets))].sort();
  const secrets = referenced.length ? await secretNames(api, repository) : { names: new Set(), errors: [] };
  return { actionsEnabled: permissions.error ? null : permissions.value?.enabled === true,
    permissionsError: permissions.error ?? null, stateError: stateError ?? null, workflows, referenced, secrets };
}

const CI_OPTIONS = ['Fix the setup before granting (the remedy above)',
  'Standalone goal run only: accept local CI in the grant, recorded in the mandate constraints'];
const ciGap = (id, blocking, summary, remedies) => ({ id, area: 'hosted-ci', blocking, summary, remedies, grantOptions: CI_OPTIONS });

function unverifiedGaps(repository, facts) {
  const errors = [facts.permissionsError, facts.stateError].filter(Boolean);
  if (!errors.length) return [];
  return [ciGap('hosted-ci-unverified', true, `Could not verify hosted CI for ${repository}: ${errors.join('; ')}`,
    ['Run the check with a GitHub login that can read the repository\'s Actions settings'])];
}

function actionGaps(repository, facts) {
  const unverified = unverifiedGaps(repository, facts);
  if (unverified.length && facts.actionsEnabled !== false) return unverified;
  if (facts.actionsEnabled === false)
    return [ciGap('actions-disabled', true, `GitHub Actions is disabled for ${repository}`,
      [`Enable Actions: Settings > Actions > General, or gh api -X PUT repos/${repository}/actions/permissions -F enabled=true`])];
  if (!facts.workflows.length)
    return [ciGap('no-pull-request-workflow', true, `${repository} has no committed workflow in ${WORKFLOW_DIR} that runs on pull requests`,
      ['Commit a workflow that runs the project checks on pull_request'])];
  const active = facts.workflows.filter(item => item.state === null || item.state === 'active');
  const disabled = facts.workflows.filter(item => item.state !== null && item.state !== 'active');
  if (!active.length)
    return [ciGap('pull-request-workflows-disabled', true, `Every pull-request workflow in ${repository} is disabled: ${disabled.map(item => `${item.path} (${item.state})`).join(', ')}`,
      disabled.map(item => `Enable ${item.path}: gh workflow enable ${item.path.split('/').pop()} --repo ${repository}`))];
  return disabled.map(item => ciGap('pull-request-workflow-disabled', false, `${item.path} in ${repository} is ${item.state}`,
    [`Enable it if acceptance needs it: gh workflow enable ${item.path.split('/').pop()} --repo ${repository}`]));
}

function secretGaps(repository, facts) {
  if (facts.secrets.errors.length) return [];
  const missing = facts.referenced.filter(name => !facts.secrets.names.has(name));
  return missing.map(name => ciGap('missing-secret', false,
    `Pull-request workflows in ${repository} reference secret ${name}, which is not a repository, organization or environment secret`,
    [`Add it if the checks need it: gh secret set ${name} --repo ${repository}`]));
}

function ciWarnings(facts) {
  const warnings = [];
  if (facts.secrets.errors.length) warnings.push(`Could not verify the referenced secrets (${facts.referenced.join(', ')}): ${facts.secrets.errors.join('; ')}`);
  return warnings;
}

function hostedCiReport(facts, gaps, warnings) {
  const status = gaps.length ? 'gaps' : warnings.length ? 'unknown' : 'ready';
  return { status, actionsEnabled: facts.actionsEnabled, pullRequestWorkflows: facts.workflows.map(({ path, state }) => ({ path, state })),
    secrets: { referenced: facts.referenced,
      missing: facts.secrets.errors.length ? [] : facts.referenced.filter(name => !facts.secrets.names.has(name)),
      unverified: facts.secrets.errors.length ? facts.referenced : [] } };
}

export async function inspectHostedCi({ root, commit, repository, api }) {
  const facts = await hostedCiFacts({ root, commit, repository, api });
  const gaps = [...actionGaps(repository, facts), ...secretGaps(repository, facts)];
  const warnings = ciWarnings(facts);
  return { gaps, warnings, report: hostedCiReport(facts, gaps, warnings) };
}
