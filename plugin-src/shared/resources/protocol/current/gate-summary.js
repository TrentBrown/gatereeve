// Build public prose from classified facts. Never interpolate a receipt's
// diagnostic, sensor message, coaching, prompt, waiver reason or submitted URL.
import { CODE_HEALTH } from './code-health.js';

// Match credential assignments and payloads, not ordinary discussion of
// diagnostic terms. Omit the whole field so a multiline value cannot leak.
const assignment = /(?:api[-_ ]?key|pass(?:word|wd|phrase)|token|secret(?: (?:access )?key)?|access[-_ ]?key|private[-_ ]?key|database[-_ ]?url|connection[-_ ]?string|authorization|credentials?)[\w.-]*["']?\s*[:=]/iu;
const providerKey = /github_pat_|gh[pousr]_|npm_[a-z0-9]{12}|glpat-|xox[a-z]-|AIza[\w-]{20}|eyJ[\w-]+\.[\w-]+\.|\b(?:sk-|[sr]k_(?:live|test)_)[\w-]+|\b(?:AKIA|ASIA)[A-Z0-9]{16}/iu;
const credential = /\bbearer[ \t]+(?!(?:authentication|auth|tokens?|scheme|credentials?|headers?)(?:\s|[.,:;!?](?:\s|$)|$))[\w.+/=-]+|-----BEGIN .*KEY|[?&](?:sig|signature|x-amz-)|\/\/[^\s/?#]+@|(?:^|\s)(?:-u|--user)(?:=|\s+)["']?\S+:/iu;
const diagnostic = /\b(?:raw logs?|traceback|stack trace|prompt|stdout|stderr)\b["']?[ \t]*[:=]|Traceback \(most recent call last\)|^\s+at .+:\d+:\d+\)?$/imu;
const output = /\bnpm (?:err!|error|warn|notice|verbose|info)\s|^[ \t]*(?:\[?(?:warn(?:ing)?|info|debug|fatal|trace|error)\]?(?:[:!]|\s+-)|\w*Error:|ERR_(?:PNPM|YARN)_|##\[error\]|\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d)/imu;
const local = /(?:^|[\s("'=\x60\[])(?:[A-Za-z]:[\\/]|~?\/(?=\S)|\\\\(?!u00)|\.\.[\\/])|file:\/\/|:(?:\/(?!\/)\S|[A-Za-z]:[\\/])/u;
export function publicText(value) {
  const text = String(value ?? '');
  if ([assignment, providerKey, credential, diagnostic, output, local].some(pattern => pattern.test(text))) return '[withheld]';
  // A Markdown reference definition inside details can redirect links
  // anywhere in the author's description. Neutralize its delimiter.
  return text.replace(/\](?=:)/gu, '&#93;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;')
    .replace(/&lt;(path|redacted)&gt;/gu, '<$1>')
    .replace(/\x60{3,}/gu, run => '&#96;'.repeat(run.length)).replace(/~{3,}/gu, run => '&#126;'.repeat(run.length));
}
function label(value) {
  return /^[\w@./+-]{1,100}$/u.test(value ?? '') && publicText(value) === value ? value : 'withheld';
}
const displayPath = path => safePath(path) ? path : 'withheld';
const name = row => row.gate === CODE_HEALTH ? 'Habit Hooks' : 'Dependency check';
function safePath(path) {
  return typeof path === 'string' && /^[\p{L}\p{N}_@./+ -]+$/u.test(path) && publicText(path) === path
    && path.split('/').every(part => part && part !== '..' && part !== '.');
}
function location(item, { pin, ownerRepo }) {
  const path = item.path;
  if (!pin.files.some(file => file.path === path) || !safePath(path)) return '';
  const line = Number.isSafeInteger(item.line) && item.line > 0 ? '#L' + item.line : '';
  return ' [source](https://github.com/' + ownerRepo + '/blob/' + pin.head + '/' + path.split('/').map(encodeURIComponent).join('/') + line + ')';
}
function sensor(item) {
  return item.sensor && /^[\w@:./+-]+$/u.test(item.sensor) && publicText(item.sensor) === item.sensor
    ? ' (' + item.sensor + ')' : '';
}
function risk(item) {
  const rule = label(item.rule);
  return item.package ? label(item.severity) + ' vulnerability ' + rule + ' in ' + label(item.package)
    : 'enforced ' + rule + ' regression' + sensor(item);
}
function limits(row) {
  const notes = [];
  if (row.stale) notes.push('Evidence belongs to a different candidate. Rerun on this head.');
  if (row.waiver && !row.waiver.current) notes.push('Acceptance applies an earlier waiver to equivalent content. No new waiver was granted for this head.');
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
  if (row.waiver && !row.waiver.current) return name(row) + ' earlier waiver.';
  if (row.waiver?.current) return name(row) + ' waived.';
  if (row.stale) return name(row) + ' evidence stale.';
  if (row.observed === 'FAIL') return name(row) + ' failed.';
  if (row.observed !== 'PASS' || row.coverage === null) return name(row) + ' unavailable.';
  return notes.length ? name(row) + ' coverage limited.' : name(row) + ' findings.';
}
const EXAMPLES = 3;
function regressions(row) {
  const groups = new Map();
  for (const item of row.findings) {
    const key = item.group ?? item.id;
    if (item.category === 'new' && !groups.has(key)) groups.set(key, item);
  }
  return [...groups.values()];
}
function material(row, context) {
  const notes = limits(row);
  const current = regressions(row);
  const heading = headline(row, notes);
  if (row.waiver?.current && !current.length && !notes.length) notes.push('Review the accepted risk before merging.');
  if (row.waiver?.current) notes.unshift('Observed ' + row.gateOutcome + ' for the gate.');
  if (current.length) {
    const action = row.gate === CODE_HEALTH ? 'Correct the regression and rerun Habit Hooks.' : 'Update the affected dependency and rescan.';
    notes.push(current.slice(0, EXAMPLES).map(item => risk(item) + location(item, context)).join(', ')
      + (current.length > EXAMPLES ? ' and ' + (current.length - EXAMPLES) + ' more' : '') + '. ' + action);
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
  const lines = [...counts].map(([key, count]) => '- ' + key + ' × ' + count);
  for (const item of regressions(row)) lines.push('- ' + risk(item) + ' in `' + displayPath(item.path) + '` · ' + item.id);
  return lines;
}
function details(row) {
  const lines = ['', '**' + name(row) + ' evidence**', row.risk.description,
    '- Observed ' + row.observed + ' · ' + (row.coverage ?? 'unknown') + (row.gate === CODE_HEALTH ? ' scoped files' : ' npm manifests')];
  if (row.source) lines.push('- Result `' + row.source.result + '`' + (row.receipt ? ' · receipt `' + row.receipt + '`' : ''));
  if (row.waiver) lines.push('- Waiver `' + row.waiver.event + '` for candidate `' + row.waiver.subject + '`');
  if (row.gate === CODE_HEALTH) lines.push(...inventory(row));
  for (const fix of row.fixes) lines.push('- Confirmed fix for ' + risk(fix)
    + ' in `' + displayPath(fix.path) + '` · prior `' + (fix.prior.result ?? fix.prior.head) + '`');
  return lines;
}

// Display shared reviewer risks once without changing either original finding.
// A match needs both providers' original identifier, repository path, class
// and criterion in this exact pair. Prose similarity alone never links rows.
export function reviewerFindings(member, original = false) {
  const raised = member.result.findings ?? [];
  if (!member.materialFindings) return raised;
  const material = new Map(member.materialFindings.map(item => [item.id, item]));
  const others = raised.filter(item => !material.has(item.id));
  return [...material.values(), ...others.map(item => original ? item : { ...item, blocking: false })];
}
function blockingFindings(member, pin) {
  const { findingProvenance = [] } = member.result;
  const entries = new Map();
  for (const item of reviewerFindings(member)) {
    if (!item.blocking || !item.path.startsWith(pin.alias + '/')) continue;
    const id = member.knownOriginalIds?.get(item.id) ?? findingProvenance.find(entry => entry.id === item.id)?.originalId ?? item.id;
    const key = JSON.stringify([id, item.path, item.classId, item.criterion]);
    if (!entries.has(key)) entries.set(key, { item, id, key });
  }
  return [...entries.values()];
}
function displayedKeys(own, pin) {
  const covered = new Set();
  for (const row of own) {
    if (!row.source || row.stale) continue;
    for (const item of regressions(row).slice(0, EXAMPLES)) {
      const id = row.gate === CODE_HEALTH ? row.receipt + '/' + item.id : item.id;
      covered.add(JSON.stringify([id, pin.alias + '/' + item.path]));
    }
  }
  return covered;
}
function sharedLine(first, second, context) {
  const ratings = [...new Set([first.severity, second.severity].map(label))].join(' and ');
  const statement = publicText(first.classStatement).replace(/\s+/gu, ' ').replace(/[\[\]\x60]/gu, '').slice(0, 180);
  const path = first.path.slice(context.pin.alias.length + 1);
  return '- **Both reviewers flag this risk (' + ratings + ').** ' + statement
    + location({ path }, context) + ' Resolve it before merging.';
}
function sharedRisks(own, context) {
  const { members, pin } = context;
  if (members?.length !== 2) return [];
  const second = new Map(blockingFindings(members[1], pin).map(({ key, item }) => [key, item]));
  const covered = displayedKeys(own, pin);
  const shared = blockingFindings(members[0], pin).filter(({ key, id, item }) => second.has(key)
    && !covered.has(JSON.stringify([id, item.path])));
  const lines = shared.slice(0, EXAMPLES).map(({ key, item }) => sharedLine(item, second.get(key), context));
  const extra = shared.length - lines.length;
  if (extra) lines.push('- ' + extra + ' more shared risk' + (extra === 1 ? '' : 's') + ' in the review record.');
  return lines;
}

export function gateSummary(rows, context) {
  const own = rows.filter(row => row.repository === context.pin.alias);
  const visible = [...own.flatMap(row => material(row, context)), ...sharedRisks(own, context)];
  if (context.optOut) visible.unshift('- **Habit Hooks opted out.** A human excluded code health from this run.');
  if (rows.some(row => row.repository !== context.pin.alias && material(row, context).length)) {
    visible.push('- **Related repository.** Review the gate findings on its companion PR.');
  }
  return { visible: visible.length ? ['**Gate findings**', ...visible, ''] : [], details: own.flatMap(details) };
}
