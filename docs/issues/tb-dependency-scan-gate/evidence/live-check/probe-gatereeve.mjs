// Public-exemption probe for spec AC8: one real vulnicide scan of GateReeve's
// own cli/package.json and lockfile at a given commit, with the GitHub remote
// URL. Consumes one Snyk test. Records the request and the raw response.
//
// Run from the repository root:
//   node docs/issues/tb-dependency-scan-gate/evidence/live-check/probe-gatereeve.mjs <commit>
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const commit = process.argv[2];
if (!/^[0-9a-f]{40}$/u.test(commit ?? '')) throw new Error('Usage: probe-gatereeve.mjs <40-hex commit>');
const here = dirname(fileURLToPath(import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'gatereeve-probe-'));
try {
  const dir = join(root, 'head');
  execFileSync('mkdir', [dir]);
  for (const name of ['package.json', 'package-lock.json'])
    writeFileSync(join(dir, name), execFileSync('git', ['show', `${commit}:cli/${name}`]));
  const request = { schemaVersion: 1, includeDev: true, policyPath: null, annotatePolicyPath: null,
    remoteRepoUrl: 'https://github.com/TrentBrown/gatereeve.git',
    targets: [{ key: 'cli/package.json#head', dir, lockfile: 'package-lock.json' }] };
  let stdout, exitCode = 0;
  try { stdout = execFileSync('vulnicide', ['deps', 'gate', '--json'], { input: JSON.stringify(request), encoding: 'utf8', maxBuffer: 64 << 20 }); }
  catch (error) { stdout = error.stdout ?? ''; exitCode = error.status ?? null; }
  const redact = text => text.split(root).join('<probe>').split(homedir()).join('~');
  const record = { commit, observedAt: new Date().toISOString(), command: 'vulnicide deps gate --json', exitCode,
    request: JSON.parse(redact(JSON.stringify(request))), response: JSON.parse(redact(stdout)) };
  writeFileSync(join(here, 'out', 'gatereeve-probe.json'), `${JSON.stringify(record, null, 2)}\n`);
  const target = record.response.targets?.[0];
  console.log(`exit ${exitCode}; ${target?.key}: status ${target?.status}, isPrivate ${target?.isPrivate}, testsConsumed ${target?.testsConsumed}`);
} finally { rmSync(root, { recursive: true, force: true }); }
