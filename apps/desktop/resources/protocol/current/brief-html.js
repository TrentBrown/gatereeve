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

// Fold only gaps outside indentation, inline spans and possible raw content.
function classify(lines, ranges) {
  let offset = 0, next = 0;
  for (const item of lines) {
    const { line } = item;
    const limit = offset + line.length;
    let pos = Math.max(item.rawUntil ?? 0, /^\s*/u.exec(line)[0].length);
    let prose = line.slice(0, pos);
    while (next < ranges.length && ranges[next].start < limit) {
      const { start, end, raw } = ranges[next];
      if (raw) item.raw = true;
      const from = Math.max(pos, start - offset);
      prose += line.slice(pos, from).replace(/\s+/gu, ' ') + line.slice(from, end - offset);
      pos = Math.max(pos, end - offset);
      if (end > limit) break;
      next++;
    }
    item.prose = prose + line.slice(pos).trimEnd().replace(/\s+/gu, ' ');
    offset = limit + 1;
  }
}

function closingFence(lines, start, marker) {
  let close = start + 1;
  while (close < lines.length && !closesFence(lines[close].line, marker)) close++;
  return close;
}

// The closing line can still have a prose suffix.
function protectRaw(lines, start, name) {
  for (let i = start; i < lines.length; i++) {
    const item = lines[i];
    const end = closeTag(item.line, 0, name);
    item.raw = true;
    item.rawUntil = Math.max(item.rawUntil ?? 0, end < 0 ? item.line.length : end);
    if (end >= 0) break;
  }
}

// In the alternative reading the bare marker finishes a raw example.
// Keep any raw block or paired fence extending past the disputed closer.
function protectOverlap(lines, start, close) {
  let index = start + 1, open = null;
  while (index < close) {
    const block = readBlock(lines, index, open);
    index = block.kind === 'fence' ? closingFence(lines, index, block.marker) + 1 : block.end;
    open = block.open;
  }
  if (open && open !== 'comment') protectRaw(lines, close + 1, open);
  if (index <= lines.length) for (let i = close + 1; i < index; i++) lines[i].code = true;
}

function markFence(lines, start, marker, literal) {
  const close = closingFence(lines, start, marker), item = lines[start];
  const match = literal && closesFence(item.line, literal);
  if (match && close < lines.length) protectOverlap(lines, start, close);
  // Without a competing closer, a final marker before a separate paragraph
  // finishes the raw example. An info string always establishes code.
  const terminal = match && !lines[start + 1]?.line.trim();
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
      if (!open || open === 'comment') literal = null;
      else {
        lines[index].raw = true;
        if (block.marker) literal = literal && closesFence(lines[index].line, literal) ? null : block.marker;
      }
      classify(block.group, block.ranges);
      open = block.open;
      index = block.end;
    } else {
      if (block.marker) index = markFence(lines, index, block.marker, literal);
      else lines[index++].code = true;
      literal = null;
    }
  }
}
