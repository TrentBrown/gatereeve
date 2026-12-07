#!/bin/bash
# Mandate receipt for two constraints a reviewer cannot see once a main merge
# leaves history gaps: (1) PR #262 was opened before boundary review round 1;
# (2) every Verification of this run used the same check list (repository,
# command, args), so check arguments stayed stable across rounds. A later
# Verification may only add checks, never change an existing one's arguments.
set -euo pipefail
gr="$HOME/.local/bin/gatereeve"
events=$(mktemp); trap 'rm -f "$events"' EXIT
TMPDIR=/private/tmp "$gr" read events --json 2>/dev/null | grep -v '^GateReeve' > "$events"
created=$(gh pr view 262 --repo TrentBrown/gatereeve --json createdAt --jq .createdAt)
export GR="$gr"
node - "$created" "$events" <<'JS'
const { execFileSync } = require('node:child_process');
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
for (const e of events.filter(e => e.type === 'JOB_FINISHED' && /^verify-/.test(e.operation.id))) {
  const { input } = read(e.payload.results[0].hash);
  const checks = input.configuration.checks.map(key);
  baseline ??= checks;
  const changed = baseline.filter(k => !checks.includes(k));
  const ok = changed.length === 0;
  stable &&= ok;
  console.log(`${e.operation.id} (${e.recordedAt}, ${input.configuration.validation.kind}): ${checks.length} checks; ${ok ? 'every round-1 check present with identical arguments' : 'changed: ' + changed.join(' | ')}: ${ok ? 'PASS' : 'FAIL'}`);
}
console.log(`mandate history: ${prFirst && stable ? 'PASS' : 'FAIL'}`);
process.exit(prFirst && stable ? 0 : 1);
JS
