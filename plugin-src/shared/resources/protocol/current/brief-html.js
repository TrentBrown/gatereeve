// Classify only scope-bearing lines. The findings log has already been removed.
// A block opener can interrupt a paragraph even if a later line would complete
// an inline span. Four columns of indentation alone do not interrupt one.
const HTML_BLOCK = /^ {0,3}(?:<(pre|script|style|textarea)(?=[\s/>]|$)|<!--)/iu;
const BLOCK = /^ {0,3}(?:>|(?:[-+*]|1[.)])\s)/u;
const HEADING = /^ {0,3}(?:#{1,6}(?:\s|$)|(?:=+|-+)[ \t]*$)/u;
const THEMATIC_BREAK = /^ {0,3}([*_-])(?:[ \t]*\1){2,}[ \t]*$/u;
const TOKEN = /<(pre|script|style|textarea)(?=[\s/>]|$)|<!--|`+|\[|\]/giu;
const DESTINATION = /\([ \t]*<[^<>\n]*>[ \t]*(?:\n[ \t]*)?\)/yu;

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

// Read link labels as normal inline text. Only a destination immediately
// following an unescaped closing bracket is exempt from HTML classification.
function nextToken(text, start, link) {
  TOKEN.lastIndex = start;
  for (let token; (token = TOKEN.exec(text));) {
    if (escaped(text, token.index)) { TOKEN.lastIndex = token.index + 1; continue; }
    if (token[0] === '[') link.open = true;
    else if (token[0] === ']') {
      DESTINATION.lastIndex = TOKEN.lastIndex;
      if (link.open && DESTINATION.test(text)) TOKEN.lastIndex = DESTINATION.lastIndex;
      link.open = false;
    } else return token;
  }
  return null;
}

// Consume tokens in source order. In particular, backticks inside HTML and
// comment delimiters inside code cannot mask a subsequent real opener.
function scan(text, open) {
  const ranges = [], link = { open: false };
  let at = 0;
  while (at < text.length) {
    if (open) {
      const end = closeTag(text, at, open);
      if (open !== 'comment') ranges.push({ start: at, end: end < 0 ? text.length : end, raw: true });
      if (end < 0) break;
      at = end;
      open = null;
    }
    const token = nextToken(text, at, link);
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

// Prose after a closing delimiter can start a paragraph on that same line.
// A raw line without a prose suffix cannot begin a new inline span.
function startsParagraph(line, open) {
  const block = HTML_BLOCK.exec(line);
  if (!open && !block) return true;
  const tag = open ?? block[1]?.toLowerCase() ?? 'comment';
  const start = open ? 0 : block[0].length;
  const close = !open && tag === 'comment' && line[start] === '>' ? start + 1 : closeTag(line, start, tag);
  return close >= 0 && Boolean(line.slice(close).trim());
}

function boundary(line) {
  return !line.trim() || HEADING.test(line) || THEMATIC_BREAK.test(line);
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

// Classify a single block without mutating the input. A marker inside raw
// content is text. Indentation only starts code at a block boundary.
function readBlock(lines, start, open) {
  const item = lines[start];
  const marker = fenceMarker(item.line);
  if (!open && marker) return { kind: 'fence', marker, end: start + 1, open: null };
  if (!open && item.indented) return { kind: 'code', end: start + 1, open: null };
  const end = paragraphEnd(lines, start, open);
  const group = lines.slice(start, end);
  const text = group.map(entry => entry.line).join('\n');
  return { kind: 'text', group, marker, end, ...scan(text, open) };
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

// A raw opener at the start can span the disputed marker even through
// blank lines. For a later tag sample, a break after the closer ends
// the example.
function crossesFence(open, immediate, following) {
  return open && open !== 'comment' && (immediate || following?.line.trim());
}

// A bare marker immediately after a raw close can also be the other half
// of a marker printed inside the example. Resolve that overlap only within
// the proposed fence. Use the ordinary paragraph rules so quoted tags,
// wrapped code and comments have the same meaning in both interpretations.
function adjacentFence(lines, start, close) {
  const separated = !lines[start + 1]?.line.trim();
  const separateBlock = index => separated && !lines[index - 1].line.trim();
  const tail = { end: start + 1, open: null };
  if (close === lines.length) return separated ? tail : { end: close, open: null };

  let open = null, rawStart = -1;
  for (let i = start + 1; i < close;) {
    const block = readBlock(lines, i, open);
    // A labelled example in its own block after a prose paragraph owns
    // its matching closer. Marker samples inside adjacent code do not.
    if (block.kind === 'fence' && separateBlock(i)
      && closesFence(lines[close].line, block.marker)) return tail;
    if (!open && block.open) rawStart = i;
    open = block.open;
    i = block.end;
  }

  // A separate raw block leaves preceding prose outside it.
  if (!crossesFence(open, rawStart === start + 1, lines[close + 1])) return { end: close + 1, open: null };
  return separateBlock(rawStart) ? tail : { end: close + 1, open };
}

function fenceExtent(lines, start, marker, literal) {
  let close = start + 1;
  while (close < lines.length && !closesFence(lines[close].line, marker)) close++;
  if (literal && closesFence(lines[start].line, literal)) return adjacentFence(lines, start, close);
  return { end: Math.min(close + 1, lines.length), open: null };
}

export function classifyBriefHtml(lines) {
  let open = null, literal = null;
  for (let index = 0; index < lines.length;) {
    const block = readBlock(lines, index, open);
    if (block.kind === 'text') {
      if (!open) literal = null;
      if (block.marker) literal = literal && closesFence(lines[index].line, literal) ? null : block.marker;
      if (open && open !== 'comment') lines[index].raw = true;
      classify(block.group, block.ranges);
      open = block.open;
      index = block.end;
    } else {
      const extent = block.kind === 'fence' ? fenceExtent(lines, index, block.marker, literal) : block;
      while (index < extent.end) lines[index++].code = true;
      open = extent.open;
      literal = open ? block.marker : null;
    }
  }
}
