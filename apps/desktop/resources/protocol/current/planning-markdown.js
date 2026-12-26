export const LIST_PREFIX = /^\s*(?:[-+*]\s+|\d+[.)]\s+)/u;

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

export function fences(lines) {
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

const ATX = /^ {0,3}#{1,6}(?:\s|$)/u;
const UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/u;
export function setextTitle(lines, prose, i) {
  const title = lines[i];
  return prose[i + 1] && UNDERLINE.test(lines[i + 1]) && /^ {0,3}\S/u.test(title)
    && !ATX.test(title) && !LIST_PREFIX.test(title) && !RULE.test(title)
    && !UNDERLINE.test(title) && !/^\s*(?:\||(?:AC|R)\d+\b|(?:pass|fail|evidence)\s*:)/iu.test(title.replace(/[*_`]/gu, ''));
}

// Pair equal backtick runs only within one block. Preserve newlines so a
// bound or diagnostic still belongs to its original physical line.
export function wordingLines(lines, prose, facts) {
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
