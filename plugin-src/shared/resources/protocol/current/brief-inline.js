const TOKEN = /<(pre|script|style|textarea)(?=[\s/>]|$)|<!--|`+|\[|\]/giu;
const DESTINATION = /\([ \t]*(?:\n[ \t]*)?<[^<>\n]*>[ \t]*(?:\n[ \t]*)?\)/yu;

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

export function closeTag(text, start, name) {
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

export function scanInline(text, open) {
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
