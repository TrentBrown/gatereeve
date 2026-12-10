// Detached coordinator launched by the park sweep (spec AC8, R21). Runs
// `gatereeve warren coordinate --recover-controller` and writes its output to
// a private log only after host redaction: the Warren token, Slack and GitHub
// tokens, secret patterns and the private host paths never reach the file.
import { spawn } from 'node:child_process';
import { open, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { hostRedactor, environmentSecrets } from './warren-questions.js';

export const COORDINATOR_LOG_ENTRY = fileURLToPath(import.meta.url);

// The redactor for one host configuration file.
export async function coordinatorRedactor(hostConfig, env = process.env) {
  const config = JSON.parse(await readFile(hostConfig, 'utf8'));
  let token = null;
  try { token = JSON.parse(await readFile(config.tokenFile, 'utf8')).token ?? null; } catch { token = null; }
  return hostRedactor({ values: [token, ...environmentSecrets(env)].filter(Boolean),
    paths: [hostConfig, config.tokenFile, config.policyFile, config.ledgerRoot, config.checkpointRoot, config.dataRoot,
      config.leaseDirectory, config.installation?.packageRoot].filter(Boolean) });
}

// Copy a child stream to the log line by line through the redactor.
export function redactLines(stream, write, redact) {
  let pending = '';
  stream.setEncoding('utf8');
  stream.on('data', chunk => {
    pending += chunk;
    const lines = pending.split('\n');
    pending = lines.pop();
    for (const line of lines) write(`${redact(line)}\n`);
  });
  return new Promise(resolve => stream.on('end', () => { if (pending) write(`${redact(pending)}\n`); resolve(); }));
}

export async function runLoggedCoordinator({ nodePath, cli, workflowId, hostConfig, logPath, env = process.env, launch = spawn }) {
  const redact = await coordinatorRedactor(hostConfig, env);
  const log = await open(logPath, 'wx', 0o600);
  const { SLACK_BOT_TOKEN: _token, SLACK_TARGET_USER_ID: _user, ...clean } = env;
  const write = text => { log.write(text).catch(() => {}); };
  try {
    const child = launch(nodePath, [cli, 'warren', 'coordinate', workflowId, '--host-config', hostConfig, '--recover-controller'],
      { stdio: ['ignore', 'pipe', 'pipe'], env: clean });
    const done = new Promise(resolve => child.on('close', code => resolve(code)));
    await Promise.all([redactLines(child.stdout, write, redact), redactLines(child.stderr, write, redact)]);
    write(`coordinator exited ${await done}\n`);
  } finally { await log.close(); }
}

if (process.argv[1] === COORDINATOR_LOG_ENTRY) {
  const [cli, workflowId, hostConfig, logPath] = process.argv.slice(2);
  runLoggedCoordinator({ nodePath: process.execPath, cli, workflowId, hostConfig, logPath }).catch(() => { process.exitCode = 1; });
}
