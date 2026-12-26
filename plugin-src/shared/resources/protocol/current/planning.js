import { readFile } from 'node:fs/promises';
import { digest, identity, requireThat } from './contracts.js';
import { postAcceptanceRows } from './rubric-lifecycle.js';

export const PLANNING_POLICY = 'planning-facts/3';
const plain = text => text.replace(/[*_`]/gu, '').trim();
// A rubric row keeps its Pass and Evidence source text (code spans intact),
// read by the same extraction, as a non-enumerable property: it never enters
// serialized facts (issue #232).
const withSource = (row, source) => Object.defineProperty(row, 'source', { value: source, enumerable: false });
const LIST_PREFIX = /^\s*(?:[-+*]\s+|\d+[.)]\s+)/u;

// Fenced code (CommonMark): a fence opens on a run of three or more backticks
// or tildes, and closes only on a line holding a run of the same character at
// least as long as the opening run, and nothing else. Returns, per line,
// whether it is prose, and whether a fence is left open.
const FENCE = /^ {0,3}(`{3,}|~{3,})/u;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/u;

// Content columns survive blank lines. A dedent can return to a parent list.
// Five or more spaces after a marker leave indented code in the item.
function listContent(line, columns) {
  if (!line.trim()) return line;
  const indent = line.match(/^ */u)[0].length;
  while (columns.at(-1) > indent) columns.pop();
  let content = line.slice(columns.at(-1));
  if (RULE.test(content)) return content;
  for (;;) {
    const item = content.match(/^ {0,3}(?:[-+*]|\d{1,9}[.)])(?: {1,4}(?! )| |$)/u);
    if (!item) return content;
    content = content.slice(item[0].length);
    // Empty list items have one implicit space after the marker.
    const padding = item[0].endsWith(' ') ? 0 : 1;
    columns.push(line.length - content.length + padding);
  }
}

function expandTabs(line) {
  const parts = line.split('\t');
  return parts.map((part, i) => i === parts.length - 1 ? part : part + ' '.repeat(4 - part.length % 4)).join('');
}

function fences(lines) {
  let fence = null;
  const columns = [0];
  const prose = lines.map(raw => {
    const line = raw.includes('\t') ? expandTabs(raw) : raw;
    if (!fence) {
      fence = listContent(line, columns).match(FENCE)?.[1];
      return !fence;
    }
    const margin = columns.at(-1);
    if (!line.startsWith(' '.repeat(margin))) return false;
    const closing = line.slice(margin).match(/^ {0,3}(`{3,}|~{3,})\s*$/u)?.[1];
    if (closing && closing[0] === fence[0] && closing.length >= fence.length) fence = null;
    return false;
  });
  return { prose, open: Boolean(fence) };
}
const outsideFences = lines => fences(lines).prose;

// Extract identities and referenced text, not semantic adequacy. The original
// documents remain reviewer inputs. Unknown definitions are errors, never omissions.
const CONTINUATION_END = /^(?:\|\s*)?(?:AC|R)\d+\b|^\|/u;
function rubricRow(lines, prose, i, row) {
  const fields = {}, source = {};
  // A field's wrapped lines continue it until a blank line, another
  // field, a heading or a requirement definition (issue #232).
  let last = null;
  for (let j = i + 1; j < lines.length; j++) {
    if (!prose[j]) continue;
    const rawValue = lines[j].replace(LIST_PREFIX, '');
    const value = plain(rawValue);
    const field = value.match(/^(pass|fail|evidence)\s*:\s*(.+)$/iu);
    if (field) {
      requireThat(!fields[field[1].toLowerCase()], `Duplicate ${field[1]} for ${row[1]}`);
      fields[last = field[1].toLowerCase()] = field[2];
      source[last] = rawValue.replace(/^[\s*_`]*(?:pass|fail|evidence)[\s*_`]*:\s*/iu, '');
    } else if (setextTitle(lines, prose, j)) break;
    else if (!value) last = null;
    else if (last && !/^#/u.test(value) && !CONTINUATION_END.test(value)) { fields[last] += ` ${value}`; source[last] += ` ${rawValue.trim()}`; }
    else break;
  }
  requireThat(['pass', 'fail', 'evidence'].every(key => fields[key]), `Rubric ${row[1]} needs unambiguous pass, fail and evidence descriptions`);
  return withSource({ id: row[1], criterion: row[2], ...fields, line: i + 1 }, { pass: source.pass, evidence: source.evidence });
}

export function planningFacts(body) {
  requireThat(typeof body === 'string', 'Planning document must be text');
  const lines = body.split(/\r?\n/u), criteria = [], acceptance = [], warnings = [];
  const { prose, open } = fences(lines);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!prose[i]) continue;
    const text = plain(line.replace(/^\s*(?:#{1,6}\s+|[-+]\s+|\d+[.)]\s+)/u, ''));
    const ac = text.match(/^(AC\d+)(?:[.:)\s—–-]+)(.+)$/u);
    if (ac) { acceptance.push({ id: ac[1], text: ac[2].trim(), line: i + 1 }); continue; }
    const table = line.trim().startsWith('|') ? line.trim().replace(/^\||\|$/gu, '').split(/(?<!\\)\|/u).map(plain) : null;
    if (table && /^AC\d+$/u.test(table[0])) {
      requireThat(table[1], `Empty acceptance criterion at line ${i + 1}`);
      acceptance.push({ id: table[0], text: table.slice(1).join(' | '), line: i + 1 }); continue;
    }
    if (table && /^R\d+$/u.test(table[0])) {
      requireThat(table.length >= 5 && table.slice(1, 5).every(Boolean), `Ambiguous rubric row ${table[0]} at line ${i + 1}`);
      const raw = line.trim().replace(/^\||\|$/gu, '').split(/(?<!\\)\|/u);
      criteria.push(withSource({ id: table[0], criterion: table[1], pass: table[2], fail: table[3], evidence: table[4], line: i + 1 }, { pass: raw[2], evidence: raw[4] })); continue;
    }
    const row = text.match(/^(R\d+)(?:[.:)\s—–-]+)(.+)$/u);
    if (row) {
      criteria.push(rubricRow(lines, prose, i, row));
      continue;
    }
    requireThat(!/^(?:\|\s*)?(?:AC|R)\d+(?:\b|$)/u.test(text), `Unrecognized requirement definition at line ${i + 1}`);
  }
  requireThat(!open, 'Unclosed code fence makes planning extraction ambiguous');
  requireThat(acceptance.length && criteria.length, 'Specification needs acceptance criteria and rubric definitions');
  for (const [label, entries] of [['acceptance', acceptance], ['rubric', criteria]]) {
    requireThat(new Set(entries.map(item => item.id)).size === entries.length, `Duplicate ${label} identity`);
    requireThat(entries.every(item => !Object.values(item).some(value => typeof value === 'string' && /\bTODO\b/u.test(value))), `Unresolved ${label} definition`);
  }
  if (!body.includes('## Acceptance Criteria') || !body.includes('## Rubric')) warnings.push('Alternative presentation parsed; semantic adequacy remains a review obligation');
  return { policy: PLANNING_POLICY, source: digest(body), acceptance, criteria, warnings };
}

// Specification rules (spec AC3, AC4; design D3, D4). Separate from fact
// extraction: a grandfathered spec reports them as warnings, never silently.
// ATX headings may be indented up to three spaces (CommonMark).
const SECTION_END = /^ {0,3}#{1,2}(?:\s|$)/u;
const UNBOUNDED = Object.freeze([['always', /\balways\b/iu], ['any', /\bany\b/iu], ['all cases', /\ball cases\b/iu],
  ['never fails', /\bnever fails\b/iu], ['converges', /\bconverges\b/iu], ['robust', /\brobust\b/iu]]);
// A bound on the same line: a failure-model reference, a numeral or a bounding
// phrase. Requirement identifiers (AC1, R2, I-3, D4, P5) are not numerals.
const BOUND = /failure model|\b(?:at most|at least|up to|no more than|within)\b|\b\d+\b/iu;
const IDENTIFIER = /\b(?:AC|R|D|P|I-)\d+\b/gu;
const ATX = /^ {0,3}#{1,6}(?:\s|$)/u;
const UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/u;
function setextTitle(lines, prose, i) {
  const title = lines[i];
  return prose[i + 1] && UNDERLINE.test(lines[i + 1]) && /^ {0,3}\S/u.test(title)
    && !ATX.test(title) && !LIST_PREFIX.test(title) && !RULE.test(title)
    && !UNDERLINE.test(title) && !CONTINUATION_END.test(plain(title))
    && !/^(?:pass|fail|evidence)\s*:/iu.test(plain(title));
}

// Pair equal backtick runs only within one block. Preserve newlines so a
// bound or diagnostic still belongs to its original physical line.
function wordingLines(lines, prose, facts) {
  const starts = new Set([...facts.acceptance, ...facts.criteria].map(item => item.line - 1));
  const isolated = i => !prose[i] || !lines[i].trim() || ATX.test(lines[i])
    || /^\s*\|/u.test(lines[i]) || RULE.test(lines[i]) || UNDERLINE.test(lines[i]) || setextTitle(lines, prose, i);
  const result = [];
  for (let start = 0; start < lines.length;) {
    let end = start + 1;
    if (!isolated(start)) {
      while (!isolated(end) && !starts.has(end) && !LIST_PREFIX.test(lines[end])) end++;
    }
    const block = lines.slice(start, end).join('\n');
    const masked = block.replace(/(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/gu, span => span.replace(/[^\n]+/gu, ' '));
    for (const line of masked.split('\n')) result.push(line);
    start = end;
  }
  return result;
}

// Every section whose heading matches, in order (a spec may repeat a heading).
function sections(lines, prose, pattern) {
  const found = [];
  for (let start = 0; start < lines.length; start++) {
    if (!prose[start] || !pattern.test(lines[start])) continue;
    let end = start + 1;
    while (end < lines.length && !(prose[end] && (SECTION_END.test(lines[end]) || setextTitle(lines, prose, end)))) end++;
    found.push({ heading: start, body: Array.from({ length: end - start - 1 }, (_, k) => start + 1 + k) });
  }
  return found;
}
function checkModels(lines, prose, problems) {
  const models = sections(lines, prose, /^ {0,3}##\s+failure model\s*#*\s*$/iu);
  if (!models.length) problems.push('Specification needs a "## Failure model" section naming the handled conditions and the detect-and-refuse behaviour outside them');
  for (const model of models) {
    const content = model.body.filter(i => prose[i] && lines[i].trim());
    if (!content.length) problems.push(`Failure model section at line ${model.heading + 1} is empty`);
    else if (content.some(i => /\bTODO\b/u.test(lines[i]))) problems.push(`Failure model section at line ${model.heading + 1} is unresolved (TODO)`);
  }
}
export function specificationRules(body, facts) {
  const lines = body.split(/\r?\n/u), prose = outsideFences(lines), problems = [];
  checkModels(lines, prose, problems);
  // The headed sections are linted; extracted AC or rubric lines are the
  // fallback only for a kind whose heading is absent (spec AC4), so lines
  // outside the sections, such as an amendment under Changes, are not linted.
  const linted = new Set();
  for (const [pattern, entries] of [[/^ {0,3}##\s+acceptance criteria\s*#*\s*$/iu, facts.acceptance], [/^ {0,3}##\s+rubric\s*#*\s*$/iu, facts.criteria]]) {
    const found = sections(lines, prose, pattern);
    if (found.length) for (const section of found) for (const i of section.body) linted.add(i);
    else for (const item of entries) linted.add(item.line - 1);
  }
  const unbounded = [], wording = wordingLines(lines, prose, facts);
  for (const i of [...linted].sort((a, b) => a - b)) {
    if (!prose[i]) continue;
    const text = wording[i];
    const words = UNBOUNDED.filter(([, pattern]) => pattern.test(text)).map(([word]) => word);
    if (words.length && !BOUND.test(text.replace(IDENTIFIER, ' '))) unbounded.push(`line ${i + 1} (${words.join(', ')})`);
  }
  if (unbounded.length) problems.push(`Unbounded wording in criteria without a bound or failure-model reference on the same line: ${unbounded.join('; ')}`);
  const late = postAcceptanceRows(facts);
  if (late.length) problems.push(`Rubric rows need evidence that exists only after acceptance, which no boundary review can see: ${late.join('; ')}. Keep only pre-acceptance evidence in the row (the PR is open, ready, unmerged, on the candidate head and closes the issue) and leave publication and the goal endpoint outside the rubric, or start the criterion with "After merge:"`);
  return problems;
}

// Parsing is deterministic text processing under the supported JavaScript contract.
// Bind its implementation, not the incidental CLI or Electron Node version.
export async function planningBinding() {
  return { policy: PLANNING_POLICY, parser: digest(await readFile(new URL('./planning.js', import.meta.url))),
    contracts: digest(await readFile(new URL('./contracts.js', import.meta.url))),
    rubricLifecycle: digest(await readFile(new URL('./rubric-lifecycle.js', import.meta.url))) };
}
// A grandfathered spec (one already validated under an earlier policy, spec
// AC5) gets the specification rules as warnings; every other spec fails on them.
export async function validatePlanning(body, { grandfathered = false } = {}) {
  const binding = await planningBinding();
  const flag = grandfathered ? { grandfathered: true } : {};
  try {
    const facts = planningFacts(body), problems = specificationRules(body, facts);
    if (problems.length && !grandfathered) return { guardId: 'spec.validation.current', binding, ...flag, passed: false, exitCode: 1, diagnostic: problems.join('; ') };
    facts.warnings.push(...problems.map(problem => `Grandfathered specification (validated before ${PLANNING_POLICY}): ${problem}`));
    return { guardId: 'spec.validation.current', binding, ...flag, passed: true, exitCode: 0, facts };
  } catch (error) { return { guardId: 'spec.validation.current', binding, ...flag, passed: false, exitCode: 1, diagnostic: error.message }; }
}
// A proof of an earlier validator build of the same policy (#254) stays
// current only when the current validator, run in memory on the exact
// validated bytes, passes with the same facts (warnings may differ).
const substantive = facts => identity({ policy: facts?.policy, source: facts?.source, acceptance: facts?.acceptance, criteria: facts?.criteria });
export async function assertPlanningProof(proof, spec) {
  if (proof?.passed && identity(proof.binding) === identity(await planningBinding())) return;
  const body = Buffer.isBuffer(spec) ? spec.toString('utf8') : spec;
  let fresh = null;
  if (proof?.passed === true && proof.binding?.policy === PLANNING_POLICY && proof.facts && typeof body === 'string' && proof.facts.source === digest(body))
    fresh = await validatePlanning(body, { grandfathered: proof.grandfathered === true });
  requireThat(fresh?.passed && substantive(fresh.facts) === substantive(proof.facts), 'Planning validation is stale or unavailable');
}
// Whether the spec with this hash is grandfathered in the run (spec AC5,
// design D5): its exact bytes were validated (passed or failed) under an
// earlier policy, or a validation already grandfathered them. A run resumed
// from an earlier activation or contract has no verifiable record of its old
// spec, so nothing is grandfathered; an unreadable earlier proof grandfathers nothing.
export async function grandfatheredSpecification(events, hash, readProof) {
  for (const event of events) {
    // Validations are recorded by SPEC_VALIDATED, VALIDATION_FAILED and an amendment's DECIDED.
    const record = event.type === 'SPEC_VALIDATED' ? event.payload
      : event.type === 'VALIDATION_FAILED' ? { spec: event.payload.documents?.['spec.md'], proof: event.payload.proof }
        : event.type === 'DECIDED' ? event.payload.specValidation : null;
    if (!record?.proof || record.spec?.hash !== hash) continue;
    let proof = null;
    try { proof = await readProof(record.proof); } catch { continue; }
    if (proof && (proof.binding?.policy !== PLANNING_POLICY || proof.grandfathered === true)) return true;
  }
  return false;
}

export function planningReferences(documents, facts) {
  const criterionIds = new Set(facts.criteria.map(item => item.id));
  const problems = [];
  for (const [name, body] of Object.entries(documents)) {
    for (const id of new Set(body.match(/\bR\d+\b/gu) ?? [])) if (!criterionIds.has(id)) problems.push(`${name} refers to unknown criterion ${id}`);
  }
  requireThat(!problems.length, problems.join('; '));
  return { criteria: [...criterionIds], documents: Object.fromEntries(Object.entries(documents).map(([name, body]) => [name, digest(body)])) };
}
