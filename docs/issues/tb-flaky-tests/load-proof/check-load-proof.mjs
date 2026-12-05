#!/usr/bin/env node
// AC6 load-proof check (rubric R6). Prints every recorded loop result and
// fails unless each threshold holds. Local loops are read from the committed
// raw logs in load-proof/logs/; hosted loops are read from the GitHub Actions
// job logs themselves (RESULT lines), not from a summary.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
const local = name => readFileSync(`${here}logs/${name}`, 'utf8');
const repo = 'TrentBrown/gatereeve';
const HOSTED = { controls: 47552848324, final: 47562487857, mitigatedFinal: 47563853710 };
const gh = args => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const jobs = run => JSON.parse(gh(['api', `repos/${repo}/actions/runs/${run}/jobs?per_page=100`])).jobs;
const results = (run, prefix) => jobs(run).filter(job => job.name.startsWith(prefix)).map(job => {
  if (job.status !== 'completed') return { job: job.name, id: job.id, conclusion: null, url: job.html_url, lines: [], failures: [] };
  const log = gh(['api', '--allow-escape-sequences', `repos/${repo}/actions/jobs/${job.id}/logs`]).replace(/\x1b\[[0-9;]*m/gu, '');
  const all = log.split('\n').map(line => line.replace(/^\S+Z /u, ''));
  const lines = all.filter(line => line.startsWith('RESULT '));
  const failures = [...new Set(all.filter(line => /^\s*\d*\s*✖ /u.test(line)).map(line => line.trim()))];
  return { job: job.name, id: job.id, conclusion: job.conclusion, url: job.html_url, lines, failures };
});
// Source attribution: a loop counts only if every file it exercised is
// byte-identical between the commit it ran on and HEAD.
const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const sameSource = (sha, paths) => { try { execFileSync('git', ['diff', '--quiet', sha, head, '--', ...paths]); return true; } catch { return false; } };
const runSha = run => JSON.parse(gh(['api', `repos/${repo}/actions/runs/${run}`])).head_sha;
const CODE = ['cli', 'plugin-src', 'apps/desktop/resources'];
const attribution = [];
const attribute = (label, sha, paths) => { const ok = sameSource(sha, paths); attribution.push({ label, sha, paths, identicalToHead: ok }); return ok; };
const field = (line, key) => new RegExp(`(?:^|\\s)${key}=(\\S+)`, 'u').exec(line)?.[1];
const checks = [];
const check = (name, ok, detail) => { checks.push({ name, ok: Boolean(ok), detail }); };

// (a) and (b) on the Mac
const mac = local('mac-final.log');
const race = JSON.parse(/RACE (\{.*\})/u.exec(mac)?.[1] ?? 'null');
const macSha = /^commit (\w+)/mu.exec(mac)?.[1];
const macSource = attribute('Mac loops (a), (b)', macSha, CODE);
check('(a) Mac race, fix: >= 800 repetitions, 0 orphans, on the current source', macSource && race && race.iterations >= 800 && race.orphans === 0, race);
const baseline = local('mac-race-baseline.txt');
check('(a) Mac race, unfixed baseline recorded', /"orphans":53/u.test(baseline), baseline.trim().split('\n').at(-1));
const macPerf = /RESULT performance\.test\.js runs=(\d+) passed=(\d+) failed=(\d+)/u.exec(mac);
check('(b) Mac performance.test.js: >= 50 runs, 0 failures, on the current source', macSource && macPerf && Number(macPerf[1]) >= 50 && macPerf[3] === '0', macPerf?.[0]);
// (c) in the container
const current = local('container-r5-current.log'), strict = local('container-r5-strict.log');
const r5 = log => /RESULT variant=(\w+) stress=(\d+) iterations=(\d+) pass=(\d+) fail=(\d+)/u.exec(log);
const [c, s] = [r5(current), r5(strict)];
const containerSha = /^source (\w+)/mu.exec(current)?.[1];
const containerSource = attribute('Container R5 loops (c)', containerSha, ['cli/test/run-store-lifecycle.test.js', 'plugin-src/shared/resources/protocol', 'cli/test/helpers']);
check('(c) R5 current: >= 200 runs, 0 failures, on the current source', containerSource && c && Number(c[3]) >= 200 && c[5] === '0', c?.[0]);
check('(c) R5 strict control: >= 1 failure naming the sidecar refusal', s && Number(s[5]) >= 1 && /exited 3: (?:[^\n]*\n\s*)?Unsafe workflow database sidecar/u.test(strict), s?.[0]);
// (d) hosted control, trigger and mitigated arms
const [control] = results(HOSTED.controls, 'libuv-control');
const aborts = Number(field(control?.lines[0] ?? '', 'aborts'));
attribute('Hosted control and trigger arm (d), run ' + HOSTED.controls, runSha(HOSTED.controls), ['docs/libuv-abort-repro.mjs']);
check('(d) libuv positive control aborts at least once', aborts >= 1, control?.lines[0]);
const [trigger] = results(HOSTED.controls, 'trigger-arm');
check('(d) trigger arm recorded (no threshold)', trigger?.lines.length === 1, trigger?.lines[0]);
// The mitigated arm ran twice: 4 jobs x 5 runs (first pass) and 10 jobs x 2
// runs on the final source. Either complete pass meets the threshold.
const arm = run => {
  const rows = results(run, 'mitigated');
  const complete = rows.length > 0 && rows.every(job => job.lines.length === 1);
  const iterations = rows.reduce((sum, job) => sum + Number(field(job.lines[0] ?? '', 'iterations') ?? 0), 0);
  const deaths = rows.reduce((sum, job) => sum + Number(field(job.lines[0] ?? '', 'signalDeaths') ?? NaN), 0);
  return { run, jobs: rows.length, complete, iterations, deaths, lines: rows.map(job => job.lines[0] ?? `${job.job}: ${job.conclusion ?? 'running'}`) };
};
const arms = [arm(HOSTED.mitigatedFinal), arm(HOSTED.controls)];
for (const a of arms) a.currentSource = attribute(`Hosted mitigated arm (d), run ${a.run}`, runSha(a.run), CODE);
check('(d) mitigated arm: >= 20 runs of the 3 files, 0 signal deaths, on the current source', arms.some(a => a.complete && a.currentSource && a.iterations >= 20 && a.deaths === 0), arms);
// (b) and (e) hosted, final source
const final = results(HOSTED.final, '');
const finalSource = attribute(`Hosted (b) and (e), run ${HOSTED.final}`, runSha(HOSTED.final), CODE);
const race2 = final.flatMap(job => job.lines).find(line => line.includes('label=wrapper-race'));
const perf = final.flatMap(job => job.lines).find(line => line.includes('label=performance-test'));
check('(b) Hosted performance.test.js: >= 50 runs, 0 failures, on the current source', finalSource && perf && Number(field(perf, 'runs')) >= 50 && field(perf, 'failed') === '0', perf);
const suites = final.filter(job => job.job.startsWith('full-suite'));
check('(e) Hosted full suite x2: no file-level signal death, on the current source', finalSource && suites.length === 2 && suites.every(job => job.lines.some(line => field(line, 'signalDeaths') === '0')), suites.map(job => job.lines[0]));
// The three target tests: #184 (performance.test.js), #190 (R5) and #196 (the isolated-shard files).
const target = /wrapper forwards termination|R5: 2 linked worktrees|current-core\.test|current-delivery-targets\.test|current-delegation\.test|Isolated test groups failed/u;
check('(e) Hosted full suite x2: no failure of the three target tests', suites.length === 2 && suites.every(job => !job.failures.some(line => target.test(line))), suites.map(job => ({ job: job.job, url: job.url, failures: job.failures })));
console.log(JSON.stringify({ head, hostedRuns: HOSTED, race2, attribution, checks }, null, 2));
// The human-readable record, so the receipt carries it in full.
console.log('\n----- docs/issues/tb-flaky-tests/verification-load.md -----\n');
console.log(readFileSync(`${here}../verification-load.md`, 'utf8'));
if (checks.some(item => !item.ok)) { console.error(`Load proof incomplete: ${checks.filter(item => !item.ok).map(item => item.name).join('; ')}`); process.exit(1); }
