// Distinguish an apostrophe in a name from one in the following prose.
// A separate quoted phrase (including a setting like mode='safe') has
// its own opening delimiter.
function internalApostrophe(line, at, next) {
  const between = line.slice(at + 1, next < 0 ? undefined : next);
  if (next < 0) return /^[a-z]/iu.test(between) && /[\\/]/u.test(between);
  if (/[\s(\[=:,]$/u.test(between) && /\S/u.test(line[next + 1] ?? '')) return false;
  if (/^[a-z]/iu.test(between)) return true;
  return /s/iu.test(line[at - 1]) && (/[\\/]/u.test(between) || !/s$/iu.test(between));
}

// Backticks may already be encoded in public Markdown.
function closingQuote(line, path, from) {
  const quote = /(?:['"`]|&#96;)$/u.exec(line.slice(Math.max(0, path - 5), path))?.[0];
  if (!quote) return -1;
  for (let at = line.indexOf(quote, from); at !== -1; at = line.indexOf(quote, at + quote.length)) {
    const next = line.indexOf(quote, at + quote.length);
    // A trailing Windows separator need not escape the closing quote.
    if (line[at - 1] === '\\' && next >= 0 && /[\\/]/u.test(line.slice(at + 1, next))) continue;
    if (quote === "'" && internalApostrophe(line, at, next)) continue;
    return at;
  }
  return -1;
}

// A slash inside a repository path is a separator. Apply the same rule
// before and after Markdown escaping and substitution of private names.
function relativeSeparator(line, index) {
  const before = line.slice(Math.max(0, index - 32), index);
  if (/(?:^|[\s(\[])(?:_|&#95;){1,3}$/u.test(before))
    return !/(?:_|&#95;)(?=[\s)\]]|$)/u.test(line.slice(index));
  return /(?:[\p{L}\p{M}\p{N}_.\])}-]|&#(?:93|95);)$/u.test(before)
    || /\/(?:\*|&#42;){1,2}$/u.test(before)
    || (/(?:\*|&#42;)$/u.test(before) && /^(?:\*|&#42;)/u.test(line.slice(index + 1)))
    || /(?:<|&lt;)(?:redacted|path)(?:>|&gt;)$/u.test(before);
}

// A standalone slash between words or counts is prose even if a later
// word is a relative path. Quoting disambiguates leading spaces.
function proseSlash(line, index) {
  if (!/\s/u.test(line[index - 1])) return false;
  const rest = line.slice(index + 1);
  if (/^\s\p{N}+\s+[^\s/]+\//u.test(rest)) return false;
  return /^\s(?:[+−-]?\p{N}|\p{Ll}+\b|\p{Lu}{2,}\b)/u.test(rest);
}

// Spaces may belong to the last component, even without an extension.
// Without a clear closing delimiter withhold the rest of this line.
export function maskPaths(value, marker = '<path>') {
  // A web URL has token boundaries of its own. File URLs stay subject
  // to path masking, since their local names can contain spaces.
  const text = value.replace(/\b(?:https?|ftp):\/\/[^\s'"`<>]+/giu, '[external reference]');
  return maskLocalPaths(text, marker);
}

// Standalone JSON control escapes in review prose must reach the
// GitHub round-trip encoder intact. Consume the entire escape at once.
const pathStart = /(\\+u00(?:[01][a-f\d]|7f|[89][a-f\d])(?=[\s,;'"`)\]]|$))|(?:(?<![\p{L}\p{M}\p{N}_.\])}-])(?:~|[A-Za-z]:))?[\\/]/giu;

export function maskLocalPaths(value, marker, prefix = pathStart) {
  return value.replace(/.+/gu, line => {
    let result = '', cursor = 0;
    for (const match of line.matchAll(prefix)) {
      if (match[1]) continue;
      if (match.index < cursor || relativeSeparator(line, match.index)) continue;
      if (match[0] === '/' && proseSlash(line, match.index)) continue;
      result += line.slice(cursor, match.index) + marker;
      const close = closingQuote(line, match.index, match.index + match[0].length);
      if (close < 0) return result;
      cursor = close;
    }
    return result + line.slice(cursor);
  });
}

// Inspect raw prose before Markdown delimiters become numeric entities.
// Follow-up records also use this check without passing through Markdown.
export function redactTraversal(value) {
  return value.replace(/[^\s'"`<>()[\]]+/gu, token =>
    /(?<![a-zA-Z0-9.])\.\.(?:[\\/]|$)/u.test(token) ? '[local path]' : token);
}
