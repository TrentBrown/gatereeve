// Classify only scope-bearing lines. The findings log has already been removed.
// A block opener can interrupt a paragraph even if a later line would complete
// an inline span. Four columns of indentation alone do not interrupt one.
const HTML_BLOCK = /^ {0,3}(?:<(?:pre|script|style|textarea)(?=[\s/>]|$)|<!--)/iu;
const BLOCK = /^ {0,3}(?:>|(?:=+|-+|(?:[*_-] *){3,}) *$|(?:[-+*]|1[.)])\s|#{1,6}(?:\s|$))/iu;
const TOKEN = /<(pre|script|style|textarea)(?=[\s/>]|$)|<!--|`+|\[[^\[\]\n`<]*\]\(\s*<[^<>\n]*>\s*\)/giu;

function escaped(text, at) {
  let count = 0;
  while (text[at - 1 - count] === '\\') count++;
  return count % 2 === 1;
}

// Backslashes escape individual opening ticks. Once inside code a backslash
// is literal, so a closing run only needs to match the opening length.
function spanEnd(text, start, ticks) {
  const runs = /`+/gu;
  runs.lastIndex = start;
  for (let run; (run = runs.exec(text));) if (run[0].length === ticks) return runs.lastIndex;
  return -1;
}

function closeTag(text, start, name) {
  if (name === 'comment') {
    const end = text.indexOf('-->', start);
    return end === -1 ? -1 : end + 3;
  }
  const tags = /<\/(pre|script|style|textarea)>/giu;
  tags.lastIndex = start;
  for (let tag; (tag = tags.exec(text));) if (tag[1].toLowerCase() === name) return tags.lastIndex;
  return -1;
}

// Consume tokens in source order. In particular, backticks inside HTML and
// comment delimiters inside code cannot mask a subsequent real opener.
function scan(text, open) {
  const ranges = [];
  let at = 0;
  while (at < text.length) {
    if (open) {
      const end = closeTag(text, at, open);
      if (open !== 'comment') ranges.push({ start: at, end: end < 0 ? text.length : end, raw: true });
      if (end < 0) break;
      at = end;
      open = null;
    }
    TOKEN.lastIndex = at;
    const token = TOKEN.exec(text);
    if (!token) break;
    at = TOKEN.lastIndex;
    if (escaped(text, token.index)) { at = token.index + 1; continue; }
    if (token[0][0] === '`') {
      const end = spanEnd(text, at, token[0].length);
      if (end >= 0) { ranges.push({ start: token.index, end }); at = end; }
    } else if (token[0] === '<!--') {
      if (text[at] === '>') at++;
      else if (/^ {0,3}$/u.test(text.slice(0, token.index)) || text.includes('-->', at)) open = 'comment';
    } else if (token[1]) {
      open = token[1].toLowerCase();
      at = token.index;
    }
  }
  return { ranges, open };
}

function paragraphEnd(lines, start) {
  const first = lines[start];
  let end = start + 1;
  if (first.level || first.code || !first.line.trim() || HTML_BLOCK.test(first.line)) return end;
  while (end < lines.length) {
    const { line, code, level } = lines[end];
    if (code || level || !line.trim() || HTML_BLOCK.test(line) || BLOCK.test(line)) break;
    end++;
  }
  return end;
}

// Project paragraph offsets back onto the original lines. Preserve leading
// indentation and inline code bytes, folding whitespace only in the gaps.
function classify(lines, ranges) {
  let offset = 0, next = 0;
  for (const item of lines) {
    const { line } = item;
    const limit = offset + line.length;
    let pos = /^\s*/u.exec(line)[0].length;
    let prose = line.slice(0, pos);
    while (next < ranges.length && ranges[next].start < limit) {
      const { start, end, raw } = ranges[next];
      if (raw) item.raw = true;
      const from = Math.max(pos, start - offset);
      prose += line.slice(pos, from).replace(/\s+/gu, ' ') + line.slice(from, end - offset);
      pos = end - offset;
      if (end > limit) break;
      next++;
    }
    item.prose = prose + line.slice(pos).trimEnd().replace(/\s+/gu, ' ');
    offset = limit + 1;
  }
}

export function classifyBriefHtml(lines) {
  let open = null, literalFence = false;
  for (let index = 0; index < lines.length;) {
    const item = lines[index];
    // A fence starting inside HTML is literal. Keep looking for raw tags
    // through its apparent end, even if the first raw block closes earlier.
    if (item.fenceStart) literalFence = Boolean(open);
    if ((item.code && !literalFence) || (!open && item.indented)) { index++; continue; }
    const end = open ? index + 1 : paragraphEnd(lines, index);
    const group = lines.slice(index, end);
    const text = group.map(entry => entry.line).join('\n');
    const result = scan(text, open);
    if (open && open !== 'comment') item.raw = true;
    classify(group, result.ranges);
    open = result.open;
    index = end;
  }
}
