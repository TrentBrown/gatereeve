import { randomUUID } from 'node:crypto';

export const redact = value => redactSecrets(value).replace(/(?:\/(?:Users|home|private|tmp|var|root|opt)\/|[A-Za-z]:\\)[^\s"'<>]+/gu,'[local path]');

export function redactSecrets(value) {
  return String(value ?? '').replace(/\b(?:gh[pousr]_[\w-]{8,}|github_pat_\S+|sk-[\w-]{12,}|AKIA[A-Z0-9]{16})/gu,'[redacted]')
    .replace(/\b(?:(?:api[-_ ]?key|token|password|secret|authorization)\s*[:=]\s*(?:bearer\s+)?|bearer\s+)\S+/giu,'[redacted]')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/gu,'�');
}
export function publicText(value) {
  return escapeLabel(redact(value).replace(/(?:https?|file|javascript|data):[^\s]+/giu,'[external reference]'));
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
export function publicFields(target,clean,codeValue) {
  if (!target.render) return {section:target.section,publish:(raw,filter)=>filter(raw)};
  const separator = randomUUID();
  const values = [];
  const keep = value => {
    values.push(value);
    return separator;
  };
  const evidence = value => clean.issue?.(value) === value && redactSecrets(value) === value ? keep(value) : '[withheld]';
  const section = target.render({
    path: path => publicPath(path,clean.repositoryPath) ? keep('`'+codeValue(path)+'`') : 'File path withheld',
    issue: value => /^#[1-9]\d*$/u.test(value) ? evidence(value) : value,
    time: value => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/u.test(value) && Number.isFinite(Date.parse(value))
      ? evidence(value) : value,
  });
  const publish = (raw,filter) => raw.split(separator).map((chunk,i) => (i ? values[i-1] : '')+filter(chunk)).join('');
  return {section,publish};
}
