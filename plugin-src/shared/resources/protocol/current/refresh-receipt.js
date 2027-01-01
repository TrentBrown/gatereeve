import { identity } from './contracts.js';

// Only numeric duration fields of explicitly declared Node TAP stdout.
// Preserve unmatched bytes (including CRLF), stderr and all raw refs.
// This projection applies only to refresh of a newly disclosed grant.
const decimal = /^\d+(?:\.\d+)?$/u;
function duration(lines, index, label) {
  const value = lines[index];
  if (!value?.startsWith(label) || !decimal.test(value.slice(label.length))) return false;
  lines[index] = label;
  return true;
}

function validResult(result, prefix, name) {
  return result?.startsWith(prefix) && result.length > prefix.length && (name === null || result === prefix + name);
}

// Recognize complete flat, successful Node test records only. A mismatch
// anywhere restores the whole stream, including previously parsed numbers.
function normalize(lines) {
  if (lines[0] !== 'TAP version 13') return false;
  let index = 1, count = 0;
  while (lines[index]?.startsWith('# Subtest: ') || lines[index]?.startsWith('ok ')) {
    const name = lines[index].startsWith('# Subtest: ') ? lines[index++].slice(11) : null;
    const prefix = 'ok ' + (++count) + ' - ';
    const result = lines[index++];
    if (!validResult(result, prefix, name)) return false;
    if (lines[index++] !== '  ---' || !duration(lines, index++, '  duration_ms: ')) return false;
    if (lines[index] === "  type: 'test'") index++;
    if (lines[index++] !== '  ...') return false;
  }
  return count > 0 && summary(lines, index, count);
}

function summary(lines, index, count) {
  const expected = ['1..' + count, '# tests ' + count];
  const full = lines[index + 2] === '# suites 0';
  if (full) expected.push('# suites 0');
  expected.push('# pass ' + count, '# fail 0');
  if (full) expected.push('# cancelled 0', '# skipped 0', '# todo 0');
  for (const value of expected) if (lines[index++] !== value) return false;
  return duration(lines, index++, '# duration_ms ') && index === lines.length - 1 && lines[index] === '';
}

export function tapTiming(text) {
  const lines = text.split('\n');
  return normalize(lines) ? lines : [text];
}

export async function refreshReceipt(core, runner, input) {
  const receipts = [];
  for (const [index, receipt] of runner.receipts.entries()) {
    const { startedAt: _start, completedAt: _end, ...row } = receipt;
    if (input.configuration.checks[index].timing === 'node-tap/1') {
      const raw = await core.store.get(row.stdout);
      row.stdout = { tap: identity(tapTiming(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw))) };
    }
    receipts.push(row);
  }
  return identity({ receipts, retainedCodeHealth: runner.retainedCodeHealth ?? null });
}
