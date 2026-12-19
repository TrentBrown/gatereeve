// Grant-time repository setup check (#231), runnable before a goal grant:
//   node <plugin-root>/resources/protocol/grant-check.js --cwd <repo>
//     [--policy-file <absolute path>] [--commit <rev>] [--repository owner/name]
// Prints the JSON report. Exit 0: nothing blocks; 1: a gap blocks the grant;
// 2: the check itself failed. Read-only: it writes no run state.
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { executeCurrentRequest } from './current/adapter.js';
import { githubRepository } from './current/github-issues.js';
import { inspectGrantSetup } from './current/grant-setup.js';
import { loadPolicyFile } from './current/warren-policy.js';

const run = promisify(execFile);
const OPTIONS = ['--cwd', '--policy-file', '--commit', '--repository'];

export function parseGrantCheckArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 2) {
    const [flag, value] = [argv[index], argv[index + 1]];
    if (!OPTIONS.includes(flag) || value === undefined || value.startsWith('--')) throw Error(`Usage: grant-check.js ${OPTIONS.map(item => `[${item} <value>]`).join(' ')}`);
    options[flag.slice(2).replace(/-(.)/gu, (_, letter) => letter.toUpperCase())] = value;
  }
  return options;
}

// A run already opted out of code health (or started before the policy)
// owes no code-health setup.
async function recordedOptOut(cwd) {
  const status = await executeCurrentRequest({ operation: 'status', cwd }).catch(() => null);
  const current = status?.ok ? status.data?.current : null;
  if (!current?.codeHealth || current.optionalGates?.includes('code-health')) return null;
  return { source: 'recorded on the current run' };
}

export async function grantCheck(options, { api } = {}) {
  const cwd = resolve(options.cwd ?? process.cwd());
  const root = (await run('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' })).stdout.trim();
  const repository = options.repository
    ?? githubRepository((await run('git', ['-C', root, 'remote', 'get-url', 'origin'], { encoding: 'utf8' })).stdout.trim(), root);
  const policy = options.policyFile ? await loadPolicyFile(options.policyFile) : null;
  return inspectGrantSetup({ root, commit: options.commit ?? 'HEAD', repository, policy,
    codeHealthOptOut: await recordedOptOut(root), ...(api ? { api } : {}) });
}

async function main(argv) {
  try {
    const report = await grantCheck(parseGrantCheckArgs(argv));
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.ready ? 0 : 1;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ schemaVersion: 1, kind: 'gatereeve-grant-setup', error: error.message })}\n`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
