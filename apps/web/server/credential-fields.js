// Review prose may mention identifiers with an environment prefix. Normalize
// display markup for detection only. Never restore the normalized string.
export const key =
  /(?:password|passwd|passphrase|token|secret(?:[ -]?key)?|session[ -]?(?:id|key)|api[ -]?key|cookie|authorization|credentials?|private[ -]?key|access[ -]?key|bearer|x-auth)/iu;

// Compare labels on a markup-free copy only. Values are never reconstructed.
export const normalize = (text) => text.normalize('NFKC').replace(/[*_`~"'\\\u200b-\u200f\ufeff]/gu, '');
const qualifier =
  /\s+(?:status|policy|handling|requirements?|lifetime|rotation|expiry|expiration|management|rules?|flow|model|type|format|validation)\s*$/iu;
const tail =
  /^(?:\s*(?:\([^)]*\)|\[[^\]]*\])|\s+(?:for|of|on|in|to)\s+[\w.-]+(?: [\w.-]+){0,4}|\s+(?:value|key|id|number))?\s*$/iu;
export function credentialLabel(text) {
  const hit = key.exec(text);
  if (!hit || qualifier.test(text)) return false;
  const prefix = text.slice(0, hit.index);
  // Verbs and sentence fragments in documentation aren't field names.
  if (/\b(?:protect|protects|seeded|avoid|prevent|redact|withhold|contain|hide|requires?)\b/iu.test(prefix))
    return false;
  return tail.test(text.slice(hit.index + hit[0].length));
}
const name = /(?:^|[{\s,-])(?:name|key|variable|env)\s*[:=]\s*([^,}\n#]+)/iu;
const value = /(?:^|[{\s,-])(?:value|data|stringData|default)\s*[:=]/iu;
const boundary = /^\s*(?:-\s+|[{}[\]]|---)/u;

// A manifest field's sensitivity belongs to the record, not the spelling
// of its "value" property. Classify both orders before rendering any line.
function nearby(lines, i, step, secret) {
  for (let j = i + step; j >= 0 && j < lines.length; j += step) {
    const line = lines[j];
    if (!line.trim() || /^\s*#/u.test(line)) continue;
    if (name.test(line) || (step === 1 && /^\s*-\s+/.test(line))) break;
    if (value.test(line)) {
      secret.add(j);
      break;
    }
    if (boundary.test(line) || !/^\s*[\w.-]+\s*[:=]/u.test(line)) break;
  }
}
export function pairedFields(lines) {
  const secret = new Set();
  for (const [i, line] of lines.entries()) {
    const field = name.exec(line);
    if (!field || !key.test(field[1])) continue;
    secret.add(i);
    if (value.test(line)) continue;
    nearby(lines, i, 1, secret);
    if (!boundary.test(line)) nearby(lines, i, -1, secret);
  }
  return secret;
}

const assigned = new RegExp(
  key.source +
    String.raw`(?:\s*(?:\([^)]*\)|\[[^\]]*\])|\s+(?:for|of|on|in|to)\s+[\w .-]{1,100})?\s*(?:[:=]|(?:is|was|equals|is set to)\s+(?!(?:required|optional|needed|disabled|enabled|missing|configured|redacted|withheld)[.!]?\s*$))`,
  'iu',
);
export function proseAssignment(line) {
  return (
    assigned.test(line) ||
    /\b(?:password|passwd|passphrase)\s+(?:is|was|equals)\s*$/iu.test(line) ||
    /^\s*(?:password|passphrase|passwd)\s+\S+\s*$/iu.test(line)
  );
}
