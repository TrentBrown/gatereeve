const HTML_BLOCK = /^ {0,3}(?:<(pre|script|style|textarea)(?=[\s/>]|$)|<!--)/iu;
const BLOCK = /^ {0,3}(?:>|(?:[-+*]|1[.)])\s)/u;
const HEADING = /^ {0,3}(?:#{1,6}(?:\s|$)|(?:=+|-+)[ \t]*$)/u;
const THEMATIC_BREAK = /^ {0,3}([*_-])(?:[ \t]*\1){2,}[ \t]*$/u;
const boundary = line => !line.trim() || HEADING.test(line) || THEMATIC_BREAK.test(line);
const TOKEN = /<(pre|script|style|textarea)(?=[\s/>]|$)|<!--|`+|\[|\]/giu;
const DESTINATION = /\([ \t]*(?:\n[ \t]*)?<[^<>\n]*>[ \t]*(?:\n[ \t]*)?\)/yu;

export const fenceMarker = line => /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
export function closesFence(line, fence) {
  const marker = fenceMarker(line);
  return marker && marker[0] === fence[0] && marker.length >= fence.length && !line.trim().slice(marker.length);
}

function escaped(text, at) {
  let count = 0;
  while (text[at - 1 - count] === '\\') count++;
  return count % 2 === 1;
}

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

// Scan link labels normally and skip destinations after an unescaped bracket.
function nextToken(text, start, inline) {
  TOKEN.lastIndex = start;
  for (let token; (token = TOKEN.exec(text));) {
    if (escaped(text, token.index)) { TOKEN.lastIndex = token.index + 1; continue; }
    if (token[0] === '[') inline.label = true;
    else if (token[0] === ']') {
      DESTINATION.lastIndex = TOKEN.lastIndex;
      if (inline.label && DESTINATION.test(text)) TOKEN.lastIndex = DESTINATION.lastIndex;
      inline.label = false;
    } else return token;
  }
  return null;
}

function scan(text, open) {
  const ranges = [], inline = { label: false };
  let at = 0;
  while (at < text.length) {
    if (open) {
      const end = closeTag(text, at, open);
      if (open !== 'comment') ranges.push({ start: at, end: end < 0 ? text.length : end, raw: true });
      if (end < 0) break;
      at = end;
      open = null;
    }
    const token = nextToken(text, at, inline);
    if (!token) break;
    at = TOKEN.lastIndex;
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

// A raw closing line starts a paragraph only if prose follows the close.
function startsParagraph(line, open) {
  const block = HTML_BLOCK.exec(line);
  if (!open && !block) return true;
  const tag = open ?? block[1]?.toLowerCase() ?? 'comment';
  const start = open ? 0 : block[0].length;
  const close = !open && tag === 'comment' && line[start] === '>' ? start + 1 : closeTag(line, start, tag);
  return close >= 0 && Boolean(line.slice(close).trim());
}

function paragraphEnd(lines, start, open) {
  const first = lines[start].line;
  let end = start + 1;
  if (boundary(first) || !startsParagraph(first, open)) return end;
  while (end < lines.length) {
    const { line } = lines[end];
    if (fenceMarker(line) || boundary(line) || HTML_BLOCK.test(line) || BLOCK.test(line)) break;
    end++;
  }
  return end;
}

function readBlock(lines, start, open) {
  const { line, indented } = lines[start];
  const marker = fenceMarker(line);
  if (!open && marker) return { kind: 'fence', marker, end: start + 1, open: null };
  if (!open && indented) return { kind: 'code', end: start + 1, open: null };
  const end = paragraphEnd(lines, start, open);
  const group = lines.slice(start, end);
  return { kind: 'text', group, marker, end, ...scan(group.map(entry => entry.line).join('\n'), open) };
}

// The two readings of a disputed fence can protect different spans on one line.
function protectRanges(lines, ranges) {
  let offset = 0, next = 0;
  for (const item of lines) {
    const limit = offset + item.line.length;
    while (next < ranges.length && ranges[next].start < limit) {
      const { start, end, raw } = ranges[next];
      if (raw) item.raw = true;
      (item.spans ??= []).push([Math.max(0, start - offset), Math.min(end, limit) - offset]);
      if (end > limit) break;
      next++;
    }
    offset = limit + 1;
  }
}

function foldProse({ line, spans = [] }) {
  let pos = /^\s*/u.exec(line)[0].length;
  let prose = line.slice(0, pos);
  for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
    if (end <= pos) continue;
    prose += line.slice(pos, start).replace(/\s+/gu, ' ') + line.slice(Math.max(pos, start), end);
    pos = end;
  }
  return prose + line.slice(pos).trimEnd().replace(/\s+/gu, ' ');
}

function closingFence(lines, start, marker) {
  let close = start + 1;
  while (close < lines.length && !closesFence(lines[close].line, marker)) close++;
  return close;
}

// A paired example or an explicit label establishes code in the other reading.
// Only the part beyond the outer closer still needs protection.
function protectFenceTail(lines, start, marker, close) {
  const end = closingFence(lines, start, marker);
  const labelled = !closesFence(lines[start].line, marker);
  if (end < lines.length || labelled) {
    for (let i = close + 1; i <= end && i < lines.length; i++) lines[i].code = true;
  }
  return end + 1;
}

// In the alternative reading the bare marker finishes a raw example.
// Keep scanning through a raw close: its suffix may open another raw block.
function protectOverlap(lines, start, close) {
  let index = start + 1, open = null;
  while (index < lines.length && (index < close || (open && open !== 'comment'))) {
    const block = readBlock(lines, index, open);
    if (block.kind === 'fence') {
      index = protectFenceTail(lines, index, block.marker, close);
      continue;
    }
    if (index > close) {
      lines[index].raw = true;
      protectRanges(block.group, block.ranges);
    }
    index = block.end;
    open = block.open;
  }
}

function markFence(lines, start, marker, literal) {
  const close = closingFence(lines, start, marker), item = lines[start];
  const match = literal && closesFence(item.line, literal);
  if (match && close < lines.length) protectOverlap(lines, start, close);
  // Only an adjacent final marker can finish a raw example before a separate
  // paragraph. A fence after an intervening paragraph may be unclosed code.
  const terminal = match && lines[start - 1]?.raw && !lines[start + 1]?.line.trim();
  const covered = (item.raw || item.code) && closesFence(item.line, marker);
  const end = close === lines.length && (terminal || covered) ? start + 1 : Math.min(close + 1, lines.length);
  for (let i = start; i < end; i++) lines[i].code = true;
  return end;
}

export function classifyBriefHtml(lines) {
  let open = null, literal = null;
  for (let index = 0; index < lines.length;) {
    const block = readBlock(lines, index, open);
    if (block.kind === 'text') {
      // Plain introductions and blank lines cannot resolve a pending marker.
      if (open && open !== 'comment') {
        lines[index].raw = true;
        if (block.marker) literal = literal && closesFence(lines[index].line, literal) ? null : block.marker;
      } else if (block.open || block.ranges.some(range => range.raw)) literal = null;
      protectRanges(block.group, block.ranges);
      open = block.open;
      index = block.end;
    } else {
      if (block.marker) index = markFence(lines, index, block.marker, literal);
      else lines[index++].code = true;
      literal = null;
    }
  }
  for (const item of lines) if (!item.code) item.prose = foldProse(item);
}
