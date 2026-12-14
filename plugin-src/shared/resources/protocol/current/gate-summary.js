// Build public prose from classified facts. Never interpolate a receipt's
// diagnostic, sensor message, coaching, prompt, waiver reason or submitted URL.
import { CODE_HEALTH } from './code-health.js';

const secret = /(?:\b(?:raw log|system prompt|user prompt|traceback|stack trace)\b|github_pat_|gh[pousr]_|sk-(?:proj-)?[\w-]{12}|AKIA[A-Z0-9]{16}|(?:api[-_ ]?key|password|token|secret|authorization|bearer|prompt|stdout|stderr)\s*[:= ]|-----BEGIN .*KEY|[?&](?:sig|signature|x-amz-))/iu;
const local = /(?:^|[\s("'=`])(?:[A-Za-z]:[\\/]|~?\/|\\\\(?!u00)|\.\.[\\/])|file:\/\//u;
export function publicText(value) {
  const text = String(value ?? '');
  if (secret.test(text) || local.test(text)) return '[withheld]';
  return text.replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
}
function label(value) {
  return /^[\w@./+-]{1,100}$/u.test(value ?? '') && publicText(value) === value ? value : 'withheld';
}
const name = row => row.gate === CODE_HEALTH ? 'Habit Hooks' : 'Dependency check';
function location(item, { pin, ownerRepo }) {
  const path = item.path;
  if (!pin.files.some(file => file.path === path) || label(path) === 'withheld' || path.split('/').some(part => !part || part === '..' || part === '.')) return '';
  const line = Number.isSafeInteger(item.line) && item.line > 0 ? '#L' + item.line : '';
  return ' [source](https://github.com/' + ownerRepo + '/blob/' + pin.head + '/' + path.split('/').map(encodeURIComponent).join('/') + line + ')';
}
function risk(item) {
  const rule = label(item.rule);
  return item.package ? label(item.severity) + ' vulnerability ' + rule + ' in ' + label(item.package)
    : 'enforced ' + rule + ' regression';
}
function limits(row) {
  const notes = [];
  if (row.stale) notes.push('Evidence belongs to a different candidate. Rerun on this head.');
  if (row.waiver && !row.waiver.current) notes.push('An earlier exception does not cover this head.');
  if (row.unsupported?.length) {
    const ecosystems = [...new Set(row.unsupported.map(value => value === 'python' ? 'Python' : label(value)))];
    notes.push('The npm scanner cannot assess ' + ecosystems.join(', ') + '. Check those dependencies separately.');
  }
  if (row.declined) notes.push('The repository declined scanning. Verify dependencies separately.');
  if (row.excludedDev) notes.push('Development dependencies were excluded.');
  if (row.incompleteBase) notes.push('The base could not be scanned. Review the comparison against an empty base.');
  if (row.coverage === null && !row.stale && !row.unsupported?.length) notes.push('Missing or incomplete evidence. Rerun this check.');
  return notes;
}
function headline(row, notes) {
  if (row.waiver?.current) return name(row) + ' waived.';
  if (row.stale) return name(row) + ' evidence stale.';
  if (row.observed === 'FAIL') return name(row) + ' failed.';
  if (row.observed !== 'PASS' || row.coverage === null) return name(row) + ' unavailable.';
  return notes.length ? name(row) + ' coverage limited.' : name(row) + ' findings.';
}
function material(row, context) {
  const notes = limits(row);
  const current = [...new Map(row.findings.filter(item => item.category === 'new')
    .map(item => [item.group ?? item.id, item])).values()];
  const heading = headline(row, notes);
  if (row.waiver?.current && !current.length && !notes.length) notes.push('Review the accepted risk before merging.');
  if (row.waiver?.current) notes.unshift('Observed ' + row.observed + '.');
  if (current.length) {
    const action = row.gate === CODE_HEALTH ? 'Correct the regression and rerun Habit Hooks.' : 'Update the affected dependency and rescan.';
    notes.push(current.slice(0, 3).map(item => risk(item) + location(item, context)).join(', ')
      + (current.length > 3 ? ' and ' + (current.length - 3) + ' more' : '') + '. ' + action);
  }
  if (!notes.length && row.observed !== 'PASS') notes.push('Review the retained result and rerun the check.');
  if (row.fixes.length) notes.push('Rerun confirmed the fix for ' + risk(row.fixes[0]) + location(row.fixes[0], context)
    + (row.fixes.length > 1 ? ' and ' + (row.fixes.length - 1) + ' more' : '') + '.');
  return notes.length ? ['- **' + heading + '** ' + notes.join(' ')] : [];
}
function inventory(row) {
  const counts = new Map();
  for (const item of row.findings) {
    const key = item.category + ' · ' + label(item.rule);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([key, count]) => '- ' + key + ' × ' + count);
}
function details(row) {
  const lines = ['', '**' + name(row) + ' evidence**', row.risk.description,
    '- Observed ' + row.observed + ' · ' + (row.coverage ?? 'unknown') + (row.gate === CODE_HEALTH ? ' scoped files' : ' npm manifests')];
  if (row.source) lines.push('- Result `' + row.source.result + '`' + (row.receipt ? ' · receipt `' + row.receipt + '`' : ''));
  if (row.waiver?.current) lines.push('- Waiver `' + row.waiver.event + '`');
  if (row.gate === CODE_HEALTH) lines.push(...inventory(row));
  for (const fix of row.fixes) lines.push('- Confirmed fix for ' + risk(fix) + ' · prior `' + (fix.prior.result ?? fix.prior.head) + '`');
  return lines;
}

export function gateSummary(rows, context) {
  const own = rows.filter(row => row.repository === context.pin.alias);
  const visible = own.flatMap(row => material(row, context));
  if (context.optOut) visible.unshift('- **Habit Hooks opted out.** A human excluded code health from this run.');
  if (rows.some(row => row.repository !== context.pin.alias && material(row, context).length)) {
    visible.push('- **Related repository.** Review the gate findings on its companion PR.');
  }
  return { visible: visible.length ? ['**Gate findings**', ...visible, ''] : [], details: own.flatMap(details) };
}
