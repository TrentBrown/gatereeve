const HTML_BLOCK = /^ {0,3}(?:<(pre|script|style|textarea)(?=[\s/>]|$)|<!--)/iu;
const BLOCK = /^ {0,3}(?:>|(?:[-+*]|1[.)])\s)/u;
const HEADING = /^ {0,3}(?:#{1,6}(?:\s|$)|(?:=+|-+)[ \t]*$)/u;
const THEMATIC_BREAK = /^ {0,3}([*_-])(?:[ \t]*\1){2,}[ \t]*$/u;
const boundary = line => !line.trim() || HEADING.test(line) || THEMATIC_BREAK.test(line);
const TOKEN = /<(pre|script|style|textarea)(?=[\s/>]|$)|<\/(pre|script|style|textarea)>|<!--|`+|\[|\]/giu;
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

// Collect exposed closing tags while skipping escapes and link destinations.
function nextToken(text, start, inline) {
  TOKEN.lastIndex = start;
  for (let token; (token = TOKEN.exec(text));) {
    if (escaped(text, token.index)) { TOKEN.lastIndex = token.index + 1; continue; }
    if (token[2]) inline.ends.push(token[2].toLowerCase());
    else if (token[0] === '[') inline.label = true;
    else if (token[0] === ']') {
      DESTINATION.lastIndex = TOKEN.lastIndex;
      if (inline.label && DESTINATION.test(text)) TOKEN.lastIndex = DESTINATION.lastIndex;
      inline.label = false;
    } else return token;
  }
  return null;
}

function scan(text, open) {
  const ranges = [], inline = { label: false, ends: [] };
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
  return { ranges, open, ends: inline.ends };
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

// Keep this scan read-only so fence lookahead uses the same paragraph rules.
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

// Map paragraph offsets to lines, folding only the gaps after indentation.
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

function closingFence(lines, start, marker) {
  let close = start + 1;
  while (close < lines.length && !closesFence(lines[close].line, marker)) close++;
  return close;
}

// A paired fence owns its tag samples. An unmatched marker can be raw text.
function hasRawEnd(lines, index, name) {
  while (index < lines.length) {
    const block = readBlock(lines, index, null);
    if (block.ends?.includes(name)) return true;
    if (block.kind === 'code' && lines[index].line.trim().toLowerCase() === `</${name}>`) return true;
    if (block.open || (block.marker && closingFence(lines, index, block.marker) < lines.length)) break;
    index = block.end;
  }
  return false;
}

// Resolve a bare marker after a raw close before marking any prose as code.
function endsExample(lines, start, close) {
  const separated = !lines[start + 1]?.line.trim();
  if (close === lines.length) return separated;
  let open = null, first = true, leadingRaw = false, labelled = false;
  for (let i = start + 1; i < close;) {
    const block = readBlock(lines, i, open);
    if (block.kind === 'fence' && separated && !lines[i - 1].line.trim()
      && closesFence(lines[close].line, block.marker)) labelled = true;
    if (!open && block.open) leadingRaw = first;
    if (lines[i].line.trim()) first = false;
    open = block.open;
    i = block.end;
  }
  if (!open || open === 'comment') return false;
  // A separate labelled fence owns its raw opener. Other marker samples stay literal.
  return labelled || leadingRaw || hasRawEnd(lines, close + 1, open);
}

function fenceEnd(lines, start, marker, literal) {
  const close = closingFence(lines, start, marker);
  if (literal && closesFence(lines[start].line, literal) && endsExample(lines, start, close)) return start + 1;
  return Math.min(close + 1, lines.length);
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
      const end = block.kind === 'fence' ? fenceEnd(lines, index, block.marker, literal) : block.end;
      while (index < end) lines[index++].code = true;
      literal = null;
    }
  }
}
