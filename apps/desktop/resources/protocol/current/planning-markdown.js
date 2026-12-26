import { requireThat } from './contracts.js';

export const LIST_PREFIX = /^\s*(?:[-+*]\s+|\d+[.)]\s+)/u;
const ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?: {1,4}(?! )| |$)/u;
// Backtick fence info strings cannot contain backticks, including a
// closing run from an inline span at the beginning of a list item.
const FENCE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/u;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/u;
const ATX = /^ {0,3}#{1,6}(?:\s|$)/u;
const UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/u;
const PIPE = /(?<!\\)\|/u;
const SEPARATOR = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/u;

const PIPE_ROW = /^ {0,3}\|[^|]+(?<!\\)\|/u;
const TABLE_ID = /^\s*\|\s*(?:AC|R)\d+\s*\|/u;
const DEFINITION = /^(?:AC|R)\d+\b/iu;

function relativeLine(line, margin) {
  if (!line) return '';
  const expanded = line.includes('\t') ? expandTabs(line) : line;
  return expanded.startsWith(' '.repeat(margin)) ? expanded.slice(margin) : '';
}

// Classify rows before setext underlines and list markers. A delimited
// table can contain one-column rows with no pipes. Headerless tables
// use pipe-led rows, which can omit the final pipe. A lone pipe-led
// continuation without table context can be a wrapped command.
function tableKind(previous, content, next) {
  if (singleLine(content)) return null;
  if (PIPE.test(next) && SEPARATOR.test(next)) return 'header';
  if (previous === 'delimited') {
    if (PIPE.test(content)) return 'delimited';
    if (UNDERLINE.test(next) || DEFINITION.test(content.trim())) return null;
    return 'delimited';
  }
  if (TABLE_ID.test(content)) return 'headerless';
  if (!PIPE_ROW.test(content)) return null;
  return previous === 'headerless' || PIPE_ROW.test(next) || UNDERLINE.test(next) ? 'headerless' : null;
}

function expandTabs(line) {
  const parts = line.split('\t');
  return parts.map((part, i) => i === parts.length - 1 ? part : part + ' '.repeat(4 - part.length % 4)).join('');
}

// Content columns survive blank lines. A dedent can return to a parent list.
// Five or more spaces after a marker leave indented code in the item.
function listContent(line, columns, next) {
  if (!line.trim()) return { content: '', item: false };
  const indent = line.match(/^ */u)[0].length;
  while (columns.at(-1) > indent) columns.pop();
  const parent = columns.length;
  let content = line.slice(columns.at(-1));
  while (!RULE.test(content)) {
    const marker = content.match(ITEM)?.[0];
    if (!marker) break;
    content = content.slice(marker.length);
    // Empty items have one implicit space after the marker.
    const padding = marker.endsWith(' ') ? 0 : 1;
    columns.push(line.length - content.length + padding);
  }
  const item = columns.length > parent;
  if (item && !content && !next?.trim()) columns.pop();
  return { content, item };
}

function closesFence(line, margin, fence) {
  // Once the containing item ends a later item cannot close this example.
  requireThat(!line.trim() || line.startsWith(' '.repeat(margin)), 'Unclosed code fence makes planning extraction ambiguous');
  const closing = line.slice(margin).match(/^ {0,3}(`{3,}|~{3,})\s*$/u)?.[1];
  return closing && closing[0] === fence[0] && closing.length >= fence.length;
}

function titleCandidate(content, margin) {
  return /^ {0,3}\S/u.test(content) && !ATX.test(content) && !RULE.test(content)
    && !UNDERLINE.test(content)
    && (margin > 0 || !/^\s*(?:AC|R)\d+\b/u.test(content.replace(/[*_`]/gu, '')));
}

function markRequirements(layout, facts, lines) {
  // Only actual extracted fields have priority over a setext title.
  for (const entry of [...facts.acceptance, ...facts.criteria]) {
    layout.starts.add(entry.line - 1);
    if (/^\s*\|/u.test(lines[entry.line - 1])) {
      layout.titles.delete(entry.line - 1);
      layout.isolated.add(entry.line - 1);
    }
    for (const index of entry.source?.fieldLines ?? []) {
      layout.starts.add(index);
      layout.titles.delete(index);
    }
  }
}

const singleLine = content => !content.trim() || ATX.test(content) || RULE.test(content);

// A blank line or a change of list item ends a table. Its delimiter
// takes priority over a short bullet such as the first '-' in '- | -'.
function proseLine(state, layout, line, next, i) {
  const { columns } = state;
  const parent = columns.at(-1);
  if (state.table === 'header') {
    state.table = 'delimited';
    layout.isolated.add(i);
    return true;
  }
  const { content, item } = listContent(line.trimEnd(), columns, next);
  const margin = columns.at(-1);
  state.fence = content.match(FENCE)?.[1];
  if (item) layout.starts.add(i);
  const prior = item || parent !== margin ? null : state.table;
  state.table = state.fence ? null : tableKind(prior, content, relativeLine(next, margin));
  if (state.table || singleLine(content)) layout.isolated.add(i);
  state.titleMargin = !state.table && !state.fence && titleCandidate(content, margin) ? margin : null;
  return !state.fence;
}

// Resolve containers once per scan. A setext underline must belong to
// the title's container and takes precedence over a bare '-' list marker.
export function markdownLayout(lines, facts) {
  const layout = { titles: new Set(), isolated: new Set(), starts: new Set() };
  const state = { columns: [0], fence: null, table: null, titleMargin: null };
  layout.prose = lines.map((raw, i) => {
    const line = raw.includes('\t') ? expandTabs(raw) : raw;
    if (state.fence) {
      if (closesFence(line, state.columns.at(-1), state.fence)) state.fence = null;
      return false;
    }
    const margin = state.titleMargin;
    if (margin !== null && UNDERLINE.test(relativeLine(line, margin))) {
      if (margin === 0) layout.titles.add(i - 1);
      layout.isolated.add(i - 1);
      layout.isolated.add(i);
      state.titleMargin = null;
      return true;
    }
    return proseLine(state, layout, line, lines[i + 1], i);
  });
  requireThat(!state.fence, 'Unclosed code fence makes planning extraction ambiguous');
  if (facts) markRequirements(layout, facts, lines);
  return layout;
}

// Pair equal backtick runs only within one block. Preserve newlines so a
// bound or diagnostic still belongs to its original physical line.
export function wordingLines(lines, { prose, starts, isolated }) {
  const separate = i => !prose[i] || isolated.has(i);
  const result = [];
  for (let start = 0; start < lines.length;) {
    let end = start + 1;
    if (!separate(start)) {
      while (!separate(end) && !starts.has(end)) end++;
    }
    const block = lines.slice(start, end).join('\n');
    const masked = block.replace(/(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/gu, span => span.replace(/[^\n]+/gu, ' '));
    for (const line of masked.split('\n')) result.push(line);
    start = end;
  }
  return result;
}
