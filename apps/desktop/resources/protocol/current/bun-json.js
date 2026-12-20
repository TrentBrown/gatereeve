// Bounded decoding shared by both inputs to the Bun projection.
export const object = item => item !== null && typeof item === 'object' && !Array.isArray(item);
export function check(condition, message) {
  if (!condition) throw new Error(message);
}

// Inspect string tokens before JSON.parse can discard duplicate keys. Only
// remove a final comma after a value, never text inside a string or an elision.
function parse(bytes, trailing) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const stack = [], pieces = [];
  let from = 0, previous;
  for (const token of text.matchAll(/"(?:[^"\\]|\\[\s\S])*"|[^ \r\n\t]/gu)) {
    const value = token[0];
    if (value === '{' || value === '[') {
      check(stack.length < 128, 'excessive JSON depth');
      stack.push(value === '{' ? new Set() : null);
    } else if (value === '}' || value === ']') stack.pop();
    else if (value === ':') {
      const keys = stack.at(-1);
      check(keys && previous?.startsWith('"'), 'malformed object');
      const key = JSON.parse(previous);
      check(!keys.has(key), 'duplicate JSON key');
      keys.add(key);
    } else if (trailing && value === ',' && previous && !['[', '{', ','].includes(previous)
      && /^[ \r\n\t]*[}\]]/u.test(text.slice(token.index + 1))) {
      pieces.push(text.slice(from, token.index));
      from = token.index + 1;
    }
    previous = value;
  }
  // Exponent overflow is legal JSON syntax, but cannot be compared as a
  // canonical evidence value. Report it while the manifest scope is known.
  const data = JSON.parse(pieces.join('') + text.slice(from), (_, value) => {
    check(typeof value !== 'number' || Number.isFinite(value), 'non-finite JSON number');
    return value;
  });
  check(object(data), 'expected an object');
  return data;
}

export function decode(bytes, trailing) {
  try { return parse(bytes, trailing); }
  catch (error) {
    // JSON.parse can quote private input in diagnostics.
    if (error instanceof SyntaxError || error instanceof TypeError) throw new Error('invalid JSON or UTF-8');
    throw error;
  }
}
