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

const OUTER_PIPES = /^\s*\|.+(?<!\\)\|\s*$/u;
const delimiter = (lines, i) => i > 0 && PIPE.test(lines[i - 1]) && PIPE.test(lines[i]) && SEPARATOR.test(lines[i]);

// A delimiter establishes a table even when a one-column body drops
// both outer pipes. Without it, recognize consecutive fully framed rows.
// A lone pipe-prefixed continuation may be a wrapped shell pipeline.
function tableRows(lines, { prose, isolated, starts, titles }) {
  let inTable = false;
  for (let i = 0; i < lines.length; i++) {
    if (!prose[i]) { inTable = false; continue; }
    if (delimiter(lines, i) && prose[i - 1]) {
      inTable = true;
      isolated.add(i - 1);
    } else if (starts.has(i) || singleLine(lines[i])) {
      inTable = false;
    }
    const framed = OUTER_PIPES.test(lines[i]) &&
      (OUTER_PIPES.test(lines[i - 1]) || OUTER_PIPES.test(lines[i + 1]));
    if (inTable || framed) {
      isolated.add(i);
      titles.delete(i);
    }
  }
}

function expandTabs(line) {
  const parts = line.split('\t');
  return parts.map((part, i) => i === parts.length - 1 ? part : part + ' '.repeat(4 - part.length % 4)).join('');
}

// Content columns survive blank lines. A dedent can return to a parent list.
// Five or more spaces after a marker leave indented code in the item.
function listContent(line, columns, next, separator) {
  if (!line.trim()) return { content: '', item: false };
  const indent = line.match(/^ */u)[0].length;
  while (columns.at(-1) > indent) columns.pop();
  const parent = columns.length;
  let content = line.slice(columns.at(-1));
  while (!separator && !RULE.test(content)) {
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

// Resolve containers once per scan. A setext underline must belong to
// the title's container and takes precedence over a bare '-' list marker.
export function markdownLayout(lines, facts) {
  const columns = [0], titles = new Set(), isolated = new Set(), starts = new Set();
  let fence = null, titleMargin = null;
  const prose = lines.map((raw, i) => {
    const line = raw.includes('\t') ? expandTabs(raw) : raw;
    if (fence) {
      if (closesFence(line, columns.at(-1), fence)) fence = null;
      return false;
    }
    if (titleMargin !== null && line.startsWith(' '.repeat(titleMargin)) && UNDERLINE.test(line.slice(titleMargin))) {
      if (titleMargin === 0) titles.add(i - 1);
      isolated.add(i - 1);
      isolated.add(i);
      titleMargin = null;
      return true;
    }
    const { content, item } = listContent(line.trimEnd(), columns, lines[i + 1], delimiter(lines, i));
    fence = content.match(FENCE)?.[1];
    titleMargin = !fence && titleCandidate(content, columns.at(-1)) ? columns.at(-1) : null;
    if (item) starts.add(i);
    if (singleLine(content)) isolated.add(i);
    return !fence;
  });
  requireThat(!fence, 'Unclosed code fence makes planning extraction ambiguous');
  const layout = { prose, titles, isolated, starts };
  tableRows(lines, layout);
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
