// Review prose may mention identifiers with an environment prefix. Normalize
// display markup for detection only. Never restore the normalized string.
const field =
  /(?:password|passwd|passphrase|token|secret(?:[ -]?key)?|session[ -]?(?:id|key)|api[ -]?key|cookie|authorization|credentials?|private[ -]?key|access[ -]?key|bearer|x-auth)\s*[:=|]/iu;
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
function credentialContext(line) {
  const sensitive =
    /(?:password|passwd|passphrase|secret|api[ -]?key|access[ -]?key|private[ -]?key|credential|token|authorization|cookie|bearer)/iu;
  if (!sensitive.test(line)) return false;
  return (
    line.includes('|') ||
    line.includes('<') ||
    line.includes('--') ||
    /\b(?:password|passwd|passphrase|bearer)\s+\S+/iu.test(line)
  );
}
function mask(block, line, strict) {
  const plain = strict ? line : line.replace(/\b(?:sha256:)?[a-f0-9]{64}\b/gi, 'digest');
  const probe = plain.replace(/[*_`~"'\\]/g, '');
  const depth = line.search(/\S/u);
  const continued = continuing(block, line, depth);
  const label =
    /^(?:\s*[#>-]+\s*)?(?:password|passwd|passphrase|secret|token|api[ -]?key|private[ -]?key)\s*$/iu.test(
      probe,
    );
  if (label || field.test(probe) || credentialContext(probe)) {
    block.table = probe.includes('|');
    block.indent = continued ? Math.min(block.indent, depth) : depth;
    block.waiting =
      label || /<[\w-]+>\s*$/u.test(probe) || /[:=]\s*(?:[|>][+0-9-]*)?\s*(?:#.*)?$/u.test(probe);
    return '[withheld]';
  }
  if (continued) return '[withheld]';
  block.indent = null;
  block.table = false;
  return protectedLine(line, plain, probe, strict) ? '[withheld]' : line;
}
function hide(value, strict) {
  const block = { indent: null };
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n]*PRIVATE KEY-----|$)/g, '[withheld]')
    .split('\n')
    .map((line) => mask(block, line, strict))
    .join('\n');
}
export function readable(value) {
  return hide(value, false);
}
export function safe(value, max = 800) {
  if (typeof value !== 'string' || !value) return '';
  return hide(value.slice(0, max + 256), true).slice(0, max);
}
