#!/usr/bin/env node
// Spec AC2 / R2 evidence: run the full CLI test suite and show that it leaves
// the shared metrics store, the host scratch root and the per-user run-store
// root (issue #173) unchanged. Exits non-zero
// when the suite fails or when either changed in a way only tests could cause.
// Host scratch runs and reports, and execution records of new projects, are
// attributed to the process that made them (host-attribution.js): other
// sessions on a shared host write there too.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { rootPath } from '../../plugin-src/shared/resources/performance/store.js';
import { runStoreRoot } from '../../plugin-src/shared/resources/storage/run-stores.js';
import { createTracker, metricsIdentity, names } from './host-attribution.js';

const here = dirname(fileURLToPath(import.meta.url));
// Under a GateReeve runner the inherited GATEREEVE_SCRATCH_ROOT is the host root
// (TMPDIR then points inside the runner's own run).
const hostScratch = process.env.GATEREEVE_HOST_SCRATCH_ROOT || process.env.GATEREEVE_SCRATCH_ROOT || join(tmpdir(), 'gatereeve');
const store = join(rootPath(), 'metrics.sqlite');
// The per-user default, whatever the environment says: tests must never touch it.
const runStores = runStoreRoot({});

function snapshot() {
  const count = dir => existsSync(dir) ? readdirSync(dir).length : 0;
  const result = { runs: count(join(hostScratch, 'runs')), reports: count(join(hostScratch, 'reports')),
    runNames: names(join(hostScratch, 'runs'), { runs: true }), reportNames: names(join(hostScratch, 'reports')), workflows: new Map(), observations: 0, records: 0, recordProjects: new Set(),
    runStoreRootExists: existsSync(runStores), runStores: existsSync(join(runStores, 'stores')) ? readdirSync(join(runStores, 'stores')).sort() : [] };
  if (existsSync(store)) {
    const db = new DatabaseSync(store, { readOnly: true });
    try {
      const has = name => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
      if (has('reporting_workflows')) for (const row of db.prepare('SELECT id, home FROM reporting_workflows').all()) result.workflows.set(row.id, row.home);
      if (has('reporting_observations')) result.observations = db.prepare('SELECT COUNT(*) AS n FROM reporting_observations').get().n;
      // Execution records (the `records` table) are what `metrics run` and
      // captured verification write; a leaking test would add them too.
      if (has('records')) {
        result.records = db.prepare('SELECT COUNT(*) AS n FROM records').get().n;
        for (const row of db.prepare('SELECT DISTINCT project_id FROM records').all()) result.recordProjects.add(row.project_id);
      }
    } finally { db.close(); }
  }
  return result;
}

// Stage the CLI's protocol copy first, as `npm test` does (pretest), so the
// suite never runs against a copy staged from an earlier source.
execFileSync(process.execPath, [join(here, 'stage-protocol.js')], { cwd: join(here, '..'), stdio: 'inherit' });
const before = snapshot();
const env = { ...process.env };
// The suite must isolate itself; never pass the host roots through as private ones.
for (const key of ['GATEREEVE_SCRATCH_ROOT', 'GATEREEVE_METRICS_DIR', 'GATEREEVE_RUN_STORE_ROOT', 'GATEREEVE_TEST_ISOLATED']) delete env[key];
let tracker;
const code = await new Promise((resolveRun, reject) => {
  // Run from cli/ exactly as `npm test --prefix cli` does, so node --test
  // discovers the CLI suite and nothing else in the repository.
  const child = spawn(process.execPath, [join(here, 'isolated-test.js'), ...process.argv.slice(2)], { cwd: join(here, '..'), env, stdio: 'inherit' });
  tracker = createTracker({ root: hostScratch, rootPid: child.pid });
  tracker.tick();
  const timer = setInterval(() => tracker.tick(), 100);
  child.on('error', error => { clearInterval(timer); reject(error); });
  child.on('close', status => { clearInterval(timer); tracker.tick(); resolveRun(status ?? 1); });
});
const after = snapshot();
const scratch = tracker.classify({ runs: before.runNames, reports: before.reportNames }, { runs: after.runNames, reports: after.reportNames });
const added = [...after.workflows].filter(([id]) => !before.workflows.has(id));
const addedProjects = [...after.recordProjects].filter(id => !before.recordProjects.has(id));
const keyPath = join(rootPath(), 'key');
const projects = tracker.classifyProjects(addedProjects, existsSync(keyPath) ? metricsIdentity(readFileSync(keyPath)) : () => null);
const addedStores = after.runStores.filter(name => !before.runStores.includes(name));
const summary = { store, hostScratch, runStores, suiteExit: code, addedRunStores: addedStores.length, createdRunStoreRoot: !before.runStoreRootExists && after.runStoreRootExists,
  before: { runs: before.runs, reports: before.reports, workflows: before.workflows.size, observations: before.observations, records: before.records },
  after: { runs: after.runs, reports: after.reports, workflows: after.workflows.size, observations: after.observations, records: after.records },
  addedWorkflows: added.map(([id, home]) => ({ id, home })), addedRecordProjects: addedProjects, hostScratchAttribution: scratch, recordProjectAttribution: projects };
console.log(`Isolation evidence: ${JSON.stringify(summary)}`);
const problems = [];
if (code !== 0) problems.push(`the CLI test suite exited ${code}`);
if (added.length) problems.push(`${added.length} workflow(s) were added to the shared metrics store`);
if (addedStores.length) problems.push(`${addedStores.length} run store(s) were added to the per-user run-store root`);
if (!before.runStoreRootExists && after.runStoreRootExists) problems.push('the per-user run-store root was created');
// New projects of other processes on the host are listed, not failures.
if (projects.suite.length) problems.push(`the suite added execution records for ${projects.suite.length} new project(s) to the shared metrics store`);
if (projects.unattributed.length) problems.push(`execution records for ${projects.unattributed.length} new project(s) in the shared metrics store could not be attributed to a process outside the suite`);
// Runs and reports of other processes on the host are listed, not failures.
if (scratch.suite.length) problems.push(`the suite wrote ${scratch.suite.length} host scratch run(s) or report(s)`);
if (scratch.unattributed.length) problems.push(`${scratch.unattributed.length} host scratch run(s) or report(s) could not be attributed to an owning process`);
if (scratch.removedReports.length) problems.push(`${scratch.removedReports.length} host scratch report(s) were removed`);
// Observations and execution records of already-known workflows and projects
// may be captured by the invoking workflow itself while the suite runs; test
// rows would need a new workflow or project.
if (problems.length) { console.error(`Isolation evidence failed: ${problems.join('; ')}`); process.exitCode = 1; }
else console.log(`Isolation evidence passed: the full CLI suite left the shared metrics store, the run-store root and the host scratch root unchanged (${scratch.foreign.length} host scratch run(s) or report(s) and ${projects.foreign.length} new metrics project(s) of other processes listed).`);
