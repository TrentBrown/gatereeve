// Runs one step of a GitHub workflow the way Actions does: its own `run:`
// script under bash, with only the step's declared `env:` plus the runner's
// default variables. Every `${{ }}` expression must have a fixture value, so
// an undeclared variable or an unmapped expression fails the test.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const root = resolve(import.meta.dirname, '../../..');

// The step block starting at the line containing `marker`, up to the next
// step or job.
async function stepBlock(workflow, marker, jobName) {
  const source = await readFile(resolve(root, '.github/workflows', workflow), 'utf8');
  const jobStart = source.indexOf(`\n  ${jobName}:\n`);
  const nextJob = source.slice(jobStart + 1).search(/\n {2}[\w-]+:\n/u);
  const job = source.slice(jobStart, nextJob === -1 ? undefined : jobStart + 1 + nextJob);
  const at = job.indexOf(marker);
  if (jobStart === -1 || at === -1) throw new Error(`No step ${marker} in ${jobName}`);
  const start = job.lastIndexOf('\n      - ', at) + 1;
  const end = job.indexOf('\n      - ', at);
  return job.slice(start, end === -1 ? undefined : end);
}

function resolveExpressions(text, values, fallback) {
  return text.replaceAll(/\$\{\{ (.+?) \}\}/gu, (_, expression) => {
    if (expression in values) return values[expression];
    if (fallback !== undefined) return fallback;
    throw new Error(`No fixture value for \${{ ${expression} }}`);
  });
}

// `stopAt` cuts the script before the first line containing it; `fallback`
// stands in for expressions without a fixture value (other branches).
export async function runStep({ workflow, job, marker, expressions, runner, stopAt, fallback, cwd = root }) {
  const block = await stepBlock(workflow, marker, job);
  const envBlock = /\n {8}env:\n((?: {10}[A-Z_]+: .*\n)+)/u.exec(block)?.[1] ?? '';
  const env = Object.fromEntries([...envBlock.matchAll(/^ {10}([A-Z_]+): (.*)$/gmu)]
    .map(([, name, value]) => [name, resolveExpressions(value, expressions, fallback)]));
  const body = block.slice(block.indexOf('        run: |\n') + '        run: |\n'.length);
  let script = body.split('\n').map((line) => line.slice(10)).join('\n');
  if (stopAt) script = script.slice(0, script.indexOf(stopAt));
  script = resolveExpressions(script, expressions, fallback);
  const defaults = { PATH: `${runner.bin}:${dirname(process.execPath)}:/usr/bin:/bin`, ...runner.defaults };
  return run('/bin/bash', ['-c', script], { cwd, env: { ...defaults, ...env } });
}
