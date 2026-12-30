// Review prose may mention identifiers with an environment prefix. Normalize
// display markup for detection only. Never restore the normalized string.
const field =
  /(?:password|passwd|token|secret|session[ -]?(?:id|key)|api[ -]?key|cookie|authorization|credentials?|private[ -]?key|access[ -]?key|bearer|x-auth)\s*[:=|]/iu;
const traceField =
  /(?:^|[\W_])(?:password|passwd|secret|api[_ -]?key|token|oauth|session[_ -]?(?:id|key)|cookie|x-auth|authorization|private[_ -]?key|bearer|credentials?)(?:$|[\W_])/iu;
const marker =
  /(?:gh[pousr]_|github_pat_|\bsk-|op:\/\/|AKIA)[\w-]+|[a-z][\w+.-]*:\/\/\S+[:?@]\S+|bearer\s+\S/iu;
function hide(value, strict) {
  let continuation = false;
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n]*PRIVATE KEY-----|$)/g, '[withheld]')
    .split('\n')
    .map((line) => {
      const plain = strict ? line : line.replace(/\b(?:sha256:)?[a-f0-9]{64}\b/gi, 'digest');
      const probe = plain.replace(/[*_`~"'\\]/g, '');
      if (continuation && !probe.trim()) return '';
      const key = field.test(probe);
      const protect =
        continuation ||
        key ||
        marker.test(plain) ||
        marker.test(probe) ||
        (strict
          ? traceField.test(line) || /[\w+/-]{45,}={0,2}/u.test(plain)
          : /[\w+-]{45,}={0,2}/u.test(plain));
      continuation = key && /[:=]\s*$/u.test(probe);
      return protect ? '[withheld]' : line;
    })
    .join('\n');
}
export function readable(value) {
  return hide(value, false);
}
export function safe(value, max = 800) {
  if (typeof value !== 'string' || !value) return '';
  return hide(value.slice(0, max + 256), true).slice(0, max);
}
