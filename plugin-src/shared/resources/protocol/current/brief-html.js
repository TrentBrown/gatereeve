import { closeTag, scanInline } from './brief-inline.js';

const HTML_BLOCK = /^ {0,3}(?:<(pre|script|style|textarea)(?=[\s/>]|$)|<!--)/iu;
// Only a nonempty list item can interrupt a paragraph.
const BLOCK = /^ {0,3}(?:>|(?:[-+*]|1[.)])[ \t]+[^ \t])/u;
const HEADING = /^ {0,3}(?:#{1,6}(?:\s|$)|(?:=+|-+)[ \t]*$)/u;
const THEMATIC_BREAK = /^ {0,3}([*_-])(?:[ \t]*\1){2,}[ \t]*$/u;
const boundary = line => !line.trim() || HEADING.test(line) || THEMATIC_BREAK.test(line);

export const fenceMarker = line => /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
export function closesFence(line, fence) {
  const marker = fenceMarker(line);
  return marker && marker[0] === fence[0] && marker.length >= fence.length && !line.trim().slice(marker.length);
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
  return { kind: 'text', group, marker, end, ...scanInline(group.map(entry => entry.line).join('\n'), open) };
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

// Inside raw HTML, a literal of one fence style cannot close the other.
function recordMarker(literals, line, marker) {
  const style = marker[0], pending = literals.get(style);
  if (pending && closesFence(line, pending)) literals.delete(style);
  else literals.set(style, marker);
}

export function classifyBriefHtml(lines) {
  const literals = new Map();
  let open = null;
  for (let index = 0; index < lines.length;) {
    const block = readBlock(lines, index, open);
    if (block.kind === 'text') {
      if (open && open !== 'comment') {
        lines[index].raw = true;
        if (block.marker) recordMarker(literals, lines[index].line, block.marker);
      } else if (block.open || block.ranges.some(range => range.raw)) literals.clear();
      protectRanges(block.group, block.ranges);
      open = block.open;
      index = block.end;
    } else if (block.marker) {
      index = markFence(lines, index, block.marker, literals.get(block.marker[0]));
      literals.clear();
    } else {
      // Like introductory prose and blanks, indented code cannot resolve a marker.
      lines[index++].code = true;
    }
  }
  for (const item of lines) if (!item.code) item.prose = foldProse(item);
}
