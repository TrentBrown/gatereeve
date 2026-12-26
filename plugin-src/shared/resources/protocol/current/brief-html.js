// Classify only scope-bearing lines. The findings log has already been removed.
// A block opener can interrupt a paragraph even if a later line would complete
// an inline span. Four columns of indentation alone do not interrupt one.
const HTML_BLOCK = /^ {0,3}(?:<(pre|script|style|textarea)(?=[\s/>]|$)|<!--)/iu;
const BLOCK = /^ {0,3}(?:>|(?:=+|-+|(?:[*_-] *){3,}) *$|(?:[-+*]|1[.)])\s|#{1,6}(?:\s|$))/iu;
const TOKEN = /<(pre|script|style|textarea)(?=[\s/>]|$)|<!--|`+|\[|\]/giu;
const DESTINATION = /\([ \t]*<[^<>\n]*>[ \t]*\)/yu;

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

function paragraphEnd(lines, start, open) {
  const first = lines[start];
  let end = start + 1;
  if (first.level || !first.line.trim() || !startsParagraph(first.line, open)) return end;
  if (!open && /^ {0,3}(?:#{1,6}(?:\s|$)|(?:=+|-+|(?:[*_-] *){3,}) *$)/u.test(first.line)) return end;
  while (end < lines.length) {
    const { line, level } = lines[end];
    if (fenceMarker(line) || level || !line.trim() || HTML_BLOCK.test(line) || BLOCK.test(line)) break;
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

// A bare marker just after a raw close can finish the example or start
// genuine fenced code. Prefer the paired fence unless its apparent closer
// belongs to another example. A heading or tag sample inside code is not
// enough evidence: look for a raw element spanning the disputed marker.
function endsExample(lines, start, marker) {
  let open = null;
  for (let i = start + 1; i < lines.length; i++) {
    const { line } = lines[i];
    if (closesFence(line, marker)) {
      if (!open) return false;
      for (let j = i + 1; j < lines.length; j++) {
        if (closeTag(lines[j].line, 0, open) >= 0) return true;
        if (HTML_BLOCK.test(lines[j].line) || fenceMarker(lines[j].line)) break;
      }
      return false;
    }
    if (!open && !lines[i - 1].line.trim() && fenceMarker(line)) return true;
    open = scan(line, open).open;
  }
  return !lines[start + 1]?.line.trim();
}

function markFence(lines, start, marker, literal) {
  if (literal && closesFence(lines[start].line, literal) && endsExample(lines, start, marker)) {
    lines[start].code = true;
    return start + 1;
  }
  let end = start + 1;
  while (end < lines.length && !closesFence(lines[end].line, marker)) end++;
  for (let i = start; i <= end && i < lines.length; i++) lines[i].code = true;
  return end + 1;
}

export function classifyBriefHtml(lines) {
  let open = null, literal = null;
  for (let index = 0; index < lines.length;) {
    const item = lines[index];
    const marker = fenceMarker(item.line);
    if (marker && !open) {
      index = markFence(lines, index, marker, literal);
      literal = null;
      continue;
    }
    if (!open) literal = null;
    if (marker) literal = literal && closesFence(item.line, literal) ? null : marker;
    // Only an indent at a block boundary starts code. Continuations in a
    // paragraph are already consumed by the group that opened it.
    if (!open && item.indented) { item.code = true; index++; continue; }
    const end = paragraphEnd(lines, index, open);
    const group = lines.slice(index, end);
    const text = group.map(entry => entry.line).join('\n');
    const result = scan(text, open);
    if (open && open !== 'comment') item.raw = true;
    classify(group, result.ranges);
    open = result.open;
    index = end;
  }
}
