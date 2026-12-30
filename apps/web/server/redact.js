// Review prose may mention identifiers with an environment prefix. Normalize
// display markup for detection only. Never restore the normalized string.
const key =
  /(?:password|passwd|passphrase|token|secret(?:[ -]?key)?|session[ -]?(?:id|key)|api[ -]?key|cookie|authorization|credentials?|private[ -]?key|access[ -]?key|bearer|x-auth)/iu;
const field = new RegExp(key.source + String.raw`\s*[:=]`, 'iu');
const label = new RegExp(String.raw`^\s*(?:[#>-]+\s*)?` + key.source + String.raw`\s*$`, 'iu');
const element = new RegExp(String.raw`<\s*[\w.-]*` + key.source + String.raw`(?:\s|>)`, 'iu');
const flag = new RegExp(String.raw`(?:^|\s)--[\w-]*` + key.source + String.raw`(?:\s+|=)`, 'iu');
const column = new RegExp(String.raw`^(?:[\w.-]+\s*)?` + key.source + '$', 'iu');
const spaced = /^\s*(?:password|passphrase|passwd)\s+\S+\s*$/iu;
const traceField =
  /(?:^|[\W_])(?:password|passwd|secret|api[_ -]?key|token|oauth|session[_ -]?(?:id|key)|cookie|x-auth|authorization|private[_ -]?key|bearer|credentials?)(?:$|[\W_])/iu;
const marker =
  /(?:gh[pousr]_|github_pat_|\bsk-|op:\/\/|AKIA)[\w-]+|[a-z][\w+.-]*:\/\/\S+[:?@]\S+|bearer\s+\S/iu;

function protectedLine(line, plain, probe, strict) {
  if (marker.test(plain) || marker.test(probe)) return true;
  return strict
    ? traceField.test(line) || /[\w+/-]{45,}={0,2}/u.test(plain)
    : /[\w+-]{45,}={0,2}/u.test(plain);
}
function continuing(block, line, depth) {
  const fence = /^\s*(```+|~~~+)/u.exec(line)?.[1];
  if (block.fence) {
    if (fence === block.fence) block.fence = null;
    return true;
  }
  if (block.table && line.includes('|')) return true;
  if (block.indent === null) return false;
  if (!line.trim()) return true;
  if (block.waiting && fence) block.fence = fence;
  if (block.waiting || depth > block.indent) {
    block.waiting = false;
    return true;
  }
  return false;
}
// A header governs every data row. A key/value row in an ordinary table
// protects only that row. Prose mentioning credentials is not a header.
function tableField(probe, next) {
  if (!probe.includes('|')) return null;
  const divider = next.replace(/^[>\s]+/u, '').trim();
  const header = divider.includes('|') && divider.includes('-') && /^[\s:|-]+$/u.test(divider);
  const cells = probe.split('|');
  if (header && cells.some((cell) => key.test(cell))) return 'header';
  return cells.some((cell) => column.test(cell.trim())) ? 'row' : null;
}
function assignment(probe) {
  return spaced.test(probe) || field.test(probe) || element.test(probe) || flag.test(probe);
}
function mask(block, line, strict, next) {
  const plain = strict ? line : line.replace(/\b(?:sha256:)?[a-f0-9]{64}\b/gi, 'digest');
  const probe = plain.replace(/[*_`~"'\\]/g, '');
  const depth = line.search(/\S/u);
  const continued = continuing(block, line, depth);
  if (block.fence || (block.table && continued)) return '[withheld]';
  const cell = tableField(probe, next);
  block.table = cell === 'header';
  if (cell) {
    block.indent = null;
    return '[withheld]';
  }
  const standalone = label.test(probe);
  if (standalone || assignment(probe)) {
    block.indent = continued ? Math.min(block.indent, depth) : depth;
    block.waiting =
      standalone || /<[\w-]+>\s*$/u.test(probe) || /[:=]\s*(?:[|>][+0-9-]*)?\s*(?:#.*)?$/u.test(probe);
    return '[withheld]';
  }
  if (continued) return '[withheld]';
  block.indent = null;
  return protectedLine(line, plain, probe, strict) ? '[withheld]' : line;
}
function hide(value, strict) {
  const block = { indent: null };
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n]*PRIVATE KEY-----|$)/g, '[withheld]')
    .split('\n')
    .map((line, i, lines) => mask(block, line, strict, lines[i + 1] || ''))
    .join('\n');
}
export function readable(value) {
  return hide(value, false);
}
export function safe(value, max = 800) {
  if (typeof value !== 'string' || !value) return '';
  return hide(value.slice(0, max + 256), true).slice(0, max);
}
