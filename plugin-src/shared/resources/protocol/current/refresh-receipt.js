import { identity } from './contracts.js';

// Only numeric duration fields of explicitly declared Node TAP stdout.
// Preserve unmatched bytes (including CRLF), stderr and all raw refs.
// This projection applies only to refresh of a newly disclosed grant.
export function tapTiming(text) {
  if (!text.startsWith('TAP version 13\n') || !/^# tests \d+$/mu.test(text)) return [text];
  // Only the reserved test diagnostic (immediately after the YAML
  // delimiter) and the final summary are timing. Keep segments separate
  // so a literal placeholder can never masquerade as a numeric field.
  const fields = /^(# duration_ms (?=\d+(?:\.\d+)?\n?(?![\s\S]))|( +)---\n\2duration_ms: )\d+(?:\.\d+)?$/gmu;
  const parts = [];
  let start = 0;
  for (const match of text.matchAll(fields)) {
    parts.push(text.slice(start, match.index + match[1].length));
    start = match.index + match[0].length;
  }
  return [...parts, text.slice(start)];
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
