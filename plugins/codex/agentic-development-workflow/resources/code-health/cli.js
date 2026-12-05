#!/usr/bin/env node
// gatereeve code-health: the plugin-local entry point. The CLI command and the
// core's Verification runner both call this file, so all three share one
// implementation. Exit status: 0 PASS, 1 FAIL, 2 UNAVAILABLE or usage error.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderText } from './render.js';
import { exitCode, runCodeHealth } from './run.js';
import { initCodeHealth, renderInit } from './init.js';
import { doctorCodeHealth } from './doctor.js';

const USAGE = `Usage: code-health [run] --base <ref> [--json] [--approved <sha256>]... [--cwd <dir>]
                   [--habit-sensors <path>] [--habit-mapper <path>] [--timeout-ms <ms>] [--no-cache]
       code-health init --preset moderate [--cwd <dir>] [--json]
       code-health doctor [--cwd <dir>] [--json]`;

// Flags that take a value, and how each is stored.
const VALUE_FLAGS = {
  '--base': (options, value) => { options.base = value; },
  '--approved': (options, value) => { options.approved.push(value); },
  '--cwd': (options, value) => { options.cwd = value; },
  '--habit-sensors': (options, value) => { options.habitSensors = value; },
  '--habit-mapper': (options, value) => { options.habitMapper = value; },
  '--timeout-ms': (options, value) => { options.timeoutMs = Number(value); },
};
const SWITCHES = {
  '--json': options => { options.json = true; },
  '--no-cache': options => { options.useCache = false; },
  '--help': options => { options.help = true; },
  '-h': options => { options.help = true; },
};

export function parseArguments(argv) {
  const options = { approved: [], json: false, useCache: true };
  const args = argv[0] === 'run' ? argv.slice(1) : [...argv];
  while (args.length) {
    const arg = args.shift();
    if (Object.hasOwn(VALUE_FLAGS, arg)) {
      const next = args.shift();
      if (next === undefined || next.startsWith('--')) throw new Error(`${arg} needs a value`);
      VALUE_FLAGS[arg](options, next);
    } else if (Object.hasOwn(SWITCHES, arg)) SWITCHES[arg](options);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!options.help && !options.base) throw new Error('--base <ref> is required');
  if (options.timeoutMs !== undefined && !(Number.isInteger(options.timeoutMs) && options.timeoutMs > 0)) throw new Error('--timeout-ms must be a positive integer');
  return options;
}

function parseInit(argv) {
  const options = { preset: undefined, json: false };
  const args = [...argv];
  while (args.length) {
    const arg = args.shift();
    if (arg === '--preset' || arg === '--cwd') {
      const next = args.shift();
      if (next === undefined || next.startsWith('--')) throw new Error(`${arg} needs a value`);
      options[arg.slice(2)] = next;
    } else if (arg === '--json') options.json = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!options.preset) throw new Error('--preset is required (available: moderate)');
  return options;
}

async function init(argv, { stdout, stderr }) {
  try {
    const { json, ...options } = parseInit(argv);
    const report = await initCodeHealth(options);
    stdout.write(json ? `${JSON.stringify(report, null, 2)}\n` : renderInit(report));
    return 0;
  } catch (error) {
    stderr.write(`${error.message}\n${USAGE}\n`);
    return 2;
  }
}

export async function main(argv, { stdout = process.stdout, stderr = process.stderr, env = process.env } = {}) {
  if (argv[0] === 'init') return init(argv.slice(1), { stdout, stderr });
  if (argv[0] === 'doctor') {
    const cwd = argv.includes('--cwd') ? argv[argv.indexOf('--cwd') + 1] : process.cwd();
    const checks = await doctorCodeHealth({ cwd, env });
    stdout.write(argv.includes('--json') ? `${JSON.stringify(checks, null, 2)}\n` : checks.map(item => `[${item.status.toUpperCase()}] ${item.message}${item.remedy ? ` — ${item.remedy}` : ''}`).join('\n') + '\n');
    return checks.some(item => item.status === 'fail') ? 1 : 0;
  }
  let options;
  try {
    options = parseArguments(argv);
  } catch (error) {
    stderr.write(`${error.message}\n${USAGE}\n`);
    return 2;
  }
  if (options.help) {
    stdout.write(`${USAGE}\n`);
    return 0;
  }
  const { json, help: _help, ...input } = options;
  let result;
  try {
    result = await runCodeHealth({ ...input, env });
  } catch (error) {
    // Anything that escapes the run (scratch storage, a crash) is UNAVAILABLE,
    // never exit 1, which means FAIL.
    result = { verdict: 'UNAVAILABLE', base: input.base, mergeBase: null, scope: { files: [] }, governed: { matched: null },
      findings: { new: [], preExisting: [], advisory: [] }, groups: [], reasons: [{ cause: 'internal-error', message: `The code-health check could not run: ${error.message}` }] };
  }
  stdout.write(json ? `${JSON.stringify(result, null, 2)}\n` : renderText(result));
  return exitCode(result.verdict);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (invoked) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => {
    process.stderr.write(`code-health: ${error.stack ?? error.message}\n`);
    process.exitCode = 2;
  });
}
