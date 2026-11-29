// Attributes the host scratch runs and reports created while the isolation
// evidence runs the CLI suite. Each new run is matched to the process that owns
// it, so a shared host's other sessions don't count as a leak from the suite,
// while a run the suite owns, or one the tracker can't attribute, still does.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Cleanup tombstones (scratch.js TOMBSTONE) are not runs.
const TOMBSTONE = '.removing-';

// pid -> { ppid, start } for every visible process. `start` guards PID reuse:
// /proc starttime on Linux, the `ps` start time elsewhere.
export function processTable({ procRoot = '/proc', ps = () => execFileSync('ps', ['-A', '-o', 'pid=,ppid=,lstart='], { encoding: 'utf8' }) } = {}) {
  const table = new Map();
  let entries = null;
  try { entries = readdirSync(procRoot); } catch { /* no procfs */ }
  if (entries) {
    for (const name of entries) {
      if (!/^\d+$/u.test(name)) continue;
      try {
        // The command name may hold spaces and parentheses; fields resume after the last ')'.
        const stat = readFileSync(join(procRoot, name, 'stat'), 'utf8');
        const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
        table.set(Number(name), { ppid: Number(fields[1]), start: fields[19] });
      } catch { /* exited while listed */ }
    }
    return table;
  }
  for (const line of ps().split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/u.exec(line);
    if (match) table.set(Number(match[1]), { ppid: Number(match[2]), start: match[3] });
  }
  return table;
}

export function names(directory, { runs = false } = {}) {
  try { return new Set(readdirSync(directory).filter(name => !(runs && name.startsWith(TOMBSTONE)))); } catch { return new Set(); }
}

// Call tick() at start, on an interval while the suite runs, and once after it.
export function createTracker({ root, rootPid, table = processTable }) {
  const suite = new Map(); // pid -> start of the suite process and its descendants
  const owners = new Map(); // run id -> { purpose, processId, fromSuite }
  function tick() {
    const processes = table();
    const self = processes.get(rootPid);
    if (self && !suite.has(rootPid)) suite.set(rootPid, self.start);
    const member = pid => suite.has(pid) && processes.get(pid)?.start === suite.get(pid);
    for (let grew = true; grew;) {
      grew = false;
      for (const [pid, info] of processes) if (!member(pid) && member(info.ppid)) { suite.set(pid, info.start); grew = true; }
    }
    for (const id of names(join(root, 'runs'), { runs: true })) {
      if (owners.has(id)) continue;
      let owner;
      try { owner = JSON.parse(readFileSync(join(root, 'runs', id, 'owner.json'), 'utf8')); } catch { continue; } // not yet published
      // An owner missing from this table started after it was read; retry next tick.
      if (!processes.has(owner.processId)) continue;
      owners.set(id, { purpose: owner.purpose, processId: owner.processId, fromSuite: member(owner.processId) });
    }
  }
  // Runs and reports added between the two name sets, by attribution.
  function classify(before, after) {
    const result = { suite: [], foreign: [], unattributed: [], removedReports: [] };
    const added = [...[...after.runs].filter(id => !before.runs.has(id)),
      ...[...after.reports].filter(name => !before.reports.has(name)).map(name => name.replace(/\.json$/u, ''))];
    for (const id of new Set(added)) {
      const owner = owners.get(id);
      if (!owner) result.unattributed.push({ id });
      else result[owner.fromSuite ? 'suite' : 'foreign'].push({ id, purpose: owner.purpose, processId: owner.processId });
    }
    result.removedReports = [...before.reports].filter(name => !after.reports.has(name));
    return result;
  }
  return { tick, classify };
}
