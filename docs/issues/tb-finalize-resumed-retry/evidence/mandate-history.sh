#!/bin/bash
# Mandate receipt for two constraints a reviewer cannot see once a main merge
# leaves history gaps: (1) PR #262 was opened before boundary review round 1;
# (2) every Verification of this run used the same check list (repository,
# command, args), so check arguments stayed stable across rounds. A later
# Verification may only add checks, never change an existing one's arguments.
# That includes the Verification this receipt runs inside: its input is read
# from the run store (the started job that has not yet finished).
set -euo pipefail
gr="$HOME/.local/bin/gatereeve"
events=$(mktemp); trap 'rm -f "$events"' EXIT
TMPDIR=/private/tmp "$gr" read events --json 2>/dev/null | grep -v '^GateReeve' > "$events"
store=$(TMPDIR=/private/tmp "$gr" status --json 2>/dev/null | grep -v '^GateReeve' | grep -oE '/[^"]*/run-stores/stores/[0-9a-f]{64}' | head -1)
[ -d "$store" ] || { echo "run store not found: FAIL"; exit 1; }
export STORE="$store" STORE_MODULE="$(git rev-parse --show-toplevel)/plugin-src/shared/resources/protocol/current/store.js"
created=$(gh pr view 262 --repo TrentBrown/gatereeve --json createdAt --jq .createdAt)
export GR="$gr"
node - "$created" "$events" <<'JS'
(async () => {
const { execFileSync } = require('node:child_process');
const { CurrentStore } = await import(process.env.STORE_MODULE);
const store = new CurrentStore(process.env.STORE, process.env.STORE);
const created = process.argv[2];
const raw = JSON.parse(require('fs').readFileSync(process.argv[3], 'utf8')).data;
const events = (raw.data ?? raw).events ?? raw.data ?? raw;
const first = events.find(e => e.type === 'REVIEW_ROUND_STARTED');
const prFirst = Date.parse(created) < Date.parse(first.recordedAt);
console.log(`PR #262 created ${created}; first boundary review round started ${first.recordedAt}: ${prFirst ? 'PASS' : 'FAIL'}`);
const read = hash => JSON.parse(execFileSync(process.env.GR, ['read', 'result', hash, '--json'], { env: { ...process.env, TMPDIR: '/private/tmp' }, encoding: 'utf8' })
  .split('\n').filter(line => !line.startsWith('GateReeve')).join('\n')).data.data;
const key = c => JSON.stringify([c.repository, c.command, c.args]);
let baseline = null, stable = true;
const check = (label, at, configuration) => {
  const checks = configuration.checks.map(key);
  baseline ??= checks;
  const changed = baseline.filter(k => !checks.includes(k));
  const ok = changed.length === 0;
  stable &&= ok;
  console.log(`${label} (${at}, ${configuration.validation.kind}): ${checks.length} checks; ${ok ? 'every round-1 check present with identical arguments' : 'changed: ' + changed.join(' | ')}: ${ok ? 'PASS' : 'FAIL'}`);
};
for (const e of events.filter(e => e.type === 'JOB_FINISHED' && /^verify-/.test(e.operation.id)))
  check(e.operation.id, e.recordedAt, read(e.payload.results[0].hash).input.configuration);
const finished = new Set(events.filter(e => e.type === 'JOB_FINISHED').map(e => e.payload.jobId));
const running = events.filter(e => e.type === 'JOB_STARTED' && e.payload.gates.length === 1 && e.payload.gates[0] === 'verification' && !finished.has(e.payload.jobId));
for (const e of running) check(`in-flight Verification job ${e.payload.jobId.slice(0, 12)} (this run of the receipt)`, e.recordedAt, (await store.json(e.payload.input)).configuration);
if (!running.length) console.log('no in-flight Verification (receipt run outside a Verification)');
console.log(`mandate history: ${prFirst && stable ? 'PASS' : 'FAIL'}`);
process.exit(prFirst && stable ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
JS
