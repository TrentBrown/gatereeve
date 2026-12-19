// The lexical half of the TOML reader: whitespace, comments, keys, strings
// and unquoted scalars. toml.js builds tables and structured values on it.
export class TomlError extends Error {}

const BARE = /[A-Za-z0-9_-]/;

export class Reader {
  constructor(text) {
    this.text = text.replace(/\r\n/g, '\n');
    this.index = 0;
    this.line = 1;
  }

  fail(message) {
    throw new TomlError(`line ${this.line}: ${message}`);
  }

  peek(offset = 0) {
    return this.text[this.index + offset];
  }

  startsWith(value) {
    return this.text.startsWith(value, this.index);
  }

  next() {
    const char = this.text[this.index++];
    if (char === '\n') this.line += 1;
    return char;
  }

  spaces() {
    while (this.peek() === ' ' || this.peek() === '\t') this.next();
  }

  comment() {
    if (this.peek() === '#') while (this.index < this.text.length && this.peek() !== '\n') this.next();
  }

  // Whitespace, newlines and comments (inside arrays).
  blank() {
    for (;;) {
      this.spaces();
      this.comment();
      if (this.peek() === '\n') this.next();
      else return;
    }
  }

  endOfLine() {
    this.spaces();
    this.comment();
    if (this.index < this.text.length && this.next() !== '\n') this.fail('expected end of line');
  }

  key() {
    const parts = [];
    for (;;) {
      this.spaces();
      if (this.peek() === '"') parts.push(this.basicString());
      else if (this.peek() === "'") parts.push(this.literalString());
      else {
        let bare = '';
        while (this.index < this.text.length && BARE.test(this.peek())) bare += this.next();
        if (!bare) this.fail('expected a key');
        parts.push(bare);
      }
      this.spaces();
      if (this.peek() !== '.') return parts;
      this.next();
    }
  }

  escape() {
    const char = this.next();
    const simple = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' };
    if (char in simple) return simple[char];
    if (char === 'u' || char === 'U') {
      const length = char === 'u' ? 4 : 8;
      const hex = this.text.slice(this.index, this.index + length);
      if (!/^[0-9A-Fa-f]+$/.test(hex) || hex.length !== length) this.fail('invalid unicode escape');
      this.index += length;
      return String.fromCodePoint(parseInt(hex, 16));
    }
    return this.fail(`invalid escape \\${char}`);
  }

  basicString() {
    return this.startsWith('"""') ? this.multilineBasic() : this.singleBasic();
  }

  singleBasic() {
    this.next();
    let value = '';
    for (;;) {
      const char = this.next();
      if (char === undefined || char === '\n') this.fail('unterminated string');
      if (char === '"') return value;
      value += char === '\\' ? this.escape() : char;
    }
  }

  multilineBasic() {
    this.index += 3;
    if (this.peek() === '\n') this.next();
    let value = '';
    for (;;) {
      if (this.index >= this.text.length) this.fail('unterminated string');
      if (this.startsWith('"""')) return value + this.closingQuotes();
      const char = this.next();
      value += char === '\\' ? this.multilineEscape() : char;
    }
  }

  // Up to two quotes before the closing """ belong to the string.
  closingQuotes() {
    let quotes = 0;
    while (this.peek(quotes) === '"' && quotes < 5) quotes += 1;
    this.index += quotes;
    return '"'.repeat(quotes - 3);
  }

  // A backslash ending a line trims the newline and the following whitespace.
  multilineEscape() {
    if (!/^[ \t]*\n/.test(this.text.slice(this.index))) return this.escape();
    while (/[ \t\n]/.test(this.peek() ?? '')) this.next();
    return '';
  }

  literalString() {
    if (this.startsWith("'''")) {
      this.index += 3;
      if (this.peek() === '\n') this.next();
      const end = this.text.indexOf("'''", this.index);
      if (end === -1) this.fail('unterminated string');
      let close = end;
      while (this.text[close + 3] === "'") close += 1;
      const value = this.text.slice(this.index, close);
      for (const char of value) if (char === '\n') this.line += 1;
      this.index = close + 3;
      return value;
    }
    this.next();
    const end = this.text.indexOf("'", this.index);
    const newline = this.text.indexOf('\n', this.index);
    if (end === -1 || (newline !== -1 && newline < end)) this.fail('unterminated string');
    const value = this.text.slice(this.index, end);
    this.index = end + 1;
    return value;
  }

  // Unquoted scalars: booleans, numbers, and dates kept as source text.
  scalar() {
    let raw = '';
    while (this.index < this.text.length && !/[,\]}\n#]/.test(this.peek())) raw += this.next();
    raw = raw.trim();
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    if (/^[+-]?(inf|nan)$/.test(raw)) return raw.endsWith('inf') ? (raw.startsWith('-') ? -Infinity : Infinity) : NaN;
    const number = raw.replace(/_/g, '');
    if (/^[+-]?(0|[1-9][0-9]*)$/.test(number)) return Number(number);
    if (/^0x[0-9A-Fa-f]+$|^0o[0-7]+$|^0b[01]+$/.test(number)) return Number(number);
    if (/^[+-]?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/.test(number)) return Number(number);
    if (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$|^\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(raw)) return raw;
    return this.fail(`invalid value "${raw}"`);
  }
}
