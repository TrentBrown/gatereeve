import { randomUUID } from 'node:crypto';
import { publicPath, redactSecrets } from './risk-render.js';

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
