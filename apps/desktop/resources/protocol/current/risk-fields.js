import { randomUUID } from 'node:crypto';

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

function maskLocalPaths(value, marker, prefix = /(?:(?<![\p{L}\p{M}\p{N}_.\])}-])(?:~|[A-Za-z]:))?[\\/]/gu) {
  return value.replace(/.+/gu, line => {
    let result = '', cursor = 0;
    for (const match of line.matchAll(prefix)) {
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

export const redact = value => maskLocalPaths(redactSecrets(value), '[local path]', /(?:\/(?:Users|home|private|tmp|var|root|opt)\/|[A-Za-z]:\\)/gu);

export function redactSecrets(value) {
  return String(value ?? '').replace(/\b(?:gh[pousr]_[\w-]{8,}|github_pat_\S+|sk-[\w-]{12,}|AKIA[A-Z0-9]{16})/gu,'[redacted]')
    .replace(/\b(?:(?:api[-_ ]?key|token|password|secret|authorization)\s*[:=]\s*(?:bearer\s+)?|bearer\s+)\S+/giu,'[redacted]')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/gu,'�');
}
// Inspect raw prose before Markdown delimiters become numeric entities.
// Follow-up records also use this check without passing through Markdown.
export function redactTraversal(value) {
  return value.replace(/[^\s'"`<>()[\]]+/gu, token =>
    /(?<![a-zA-Z0-9.])\.\.(?:[\\/]|$)/u.test(token) ? '[local path]' : token);
}
export function prose(value) {
  return redactTraversal(redactSecrets(maskPaths(String(value ?? ''), '[local path]')))
    .replace(/(?:\bwww\.|\b(?:https?|ftp|file):\/\/)\S+/giu,'[external reference]')
    .replace(/(?:#|\bGH-|&(?:num|#x0*23);)\d+/giu,'[issue reference]');
}
export function publicText(value) {
  return escapeLabel(redact(prose(value)).replace(/(?:https?|file|javascript|data):[^\s]+/giu,'[external reference]'));
}
function escapeLabel(value) {
  return value.replace(/&/gu,'&amp;').replace(/</gu,'&lt;').replace(/>/gu,'&gt;')
    .replace(/[\x60\[\]@*~_#|]/gu,char => '&#'+char.charCodeAt(0)+';')
    .replace(/\s+/gu,' ').trim();
}

function publicPath(path,allowed) {
  const parts = path.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || part === '~') || /[\\:\x00-\x1f]|[\s=]\//u.test(path)
    || redactSecrets(path) !== path || !allowed(path)) return null;
  return path;
}

export function sourceLink(report,path,allowed) {
  if (!publicPath(path,allowed)) return 'File path withheld';
  const parts = path.split('/');
  const revision = report.removed.includes(path) ? report.facts.base : report.facts.head;
  const encoded = parts.map(part => encodeURIComponent(part).replaceAll('(','%28').replaceAll(')','%29')).join('/');
  return '['+escapeLabel(path)+'](https://github.com/'+report.ownerRepo+'/blob/'+revision+'/'+encoded+')';
}

// Only the producer knows which occurrences are structured evidence. Split
// before cleaning prose, even if it quotes the very same issue, path or time.
// The temporary separator never enters the retained section or public output.
function slots() {
  const nonce = randomUUID();
  const values = new Map();
  const split = new RegExp('('+nonce+'\\d+:)','gu');
  return {
    keep(value) {
      const token = nonce+values.size+':';
      values.set(token,value);
      return token;
    },
    publish(raw,filter) {
      return raw.split(split).map(part => values.get(part) ?? filter(part)).join('');
    },
  };
}

// Only explicit path fields may use the head/base inventory. A citation
// can refer to an unchanged file or to a manifest qualified by its alias.
function pinnedFields(pin,changed,{allowed,keep,encode,fallback = encode}) {
  const pinned = new Set(changed);
  for (const file of [...(pin?.files ?? []),...(pin?.baseFiles ?? [])]) pinned.add(file.path);
  const finding = value => {
    if (typeof value !== 'string') return fallback(value);
    const prefix = pin && value.startsWith(pin.alias+'/') ? pin.alias+'/' : '';
    const local = pinned.has(value) ? value : value.slice(prefix.length);
    if (!pinned.has(local)) return fallback(value);
    // An exclusion can cross the separator between the alias and file.
    if (!allowed(value) || !publicPath(local,allowed)) return 'File path withheld';
    return (value === local ? '' : encode(prefix))+keep(encode(local));
  };
  // Keep the manifest component only. Scanner identifiers, package names
  // and the repository alias still pass through the ordinary prose filter.
  const waiver = id => {
    const parts = /^dependency-scan:([^:]+)(:.+)$/u.exec(id);
    if (!parts) return fallback(id);
    return allowed(id) ? 'dependency-scan:'+finding(parts[1])+fallback(parts[2]) : '[withheld]';
  };
  const directory = (item,dir) => {
    if (!pin || item.repository !== pin.alias || item.manifest !== pin.alias+'/'+dir+'/package.json'
      || !pinned.has(dir+'/package.json')) return fallback(dir);
    return allowed(item.manifest) && publicPath(dir+'/package.json',allowed) && allowed(dir) ? keep(encode(dir)) : 'File path withheld';
  };
  return {finding,waiver,directory};
}

// The producer selects the occurrence. A matching string in reviewer text
// never reaches this formatter, even when it is a real public identifier.
function identifierField(clean,keep) {
  return value => {
    if (!/^(?:sha256:[a-f0-9]{64}|(?:fu-)?[a-f0-9]{12}|[a-f0-9]{40}|[a-f0-9]{64})$/u.test(value)) return String(value);
    const allowed = clean.repositoryPath ? clean.repositoryPath(value) : clean(value) === value;
    return allowed ? keep(value) : '[withheld]';
  };
}

export function evidencePaths({facts,pin},clean) {
  const {keep,publish} = slots();
  const allowed = clean.repositoryPath ?? (path => clean(path) === path);
  const {finding,waiver} = pinnedFields(pin,facts.paths,{allowed,keep,encode:escapeLabel,fallback:publicText});
  const identifier = identifierField(clean,keep);
  const receipts = new Set(facts.checks.map(row => row.id));
  const reference = value => receipts.has(value) ? identifier(value) : finding(value);
  return {path:finding,reference,identifier,waiver,publish};
}

export function publicFields(target,clean,codeValue) {
  if (!target.render) return {section:target.section,publish:(raw,filter)=>filter(raw)};
  const {keep,publish} = slots();
  const evidence = value => clean.issue?.(value) === value && redactSecrets(value) === value ? keep(value) : '[withheld]';
  const section = target.render({
    identifier: identifierField(clean,keep),
    path: path => publicPath(path,clean.repositoryPath) ? keep('`'+codeValue(path)+'`') : 'File path withheld',
    ...pinnedFields(target.pin,[],{allowed:clean.repositoryPath,keep,encode:codeValue}),
    question: value => redact(value) === value && clean(value.slice(8)) === value.slice(8)
      ? evidence(value) : '[withheld]',
    issue: value => {
      if (!target.references.includes(value)) return value;
      // A withheld reference contains only a generated label and public number.
      if (/^issue [1-9]\d* \(repository name withheld\)$/u.test(value)) return keep(value);
      return /^(?:#|https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/)[1-9]\d*$/u.test(value) ? evidence(value) : value;
    },
    time: value => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/u.test(value) && Number.isFinite(Date.parse(value))
      ? evidence(value) : value,
  });
  return {section,publish};
}
