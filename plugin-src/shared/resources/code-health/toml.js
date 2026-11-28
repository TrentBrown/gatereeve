// A TOML 1.0 reader for configuration files (.habit-hooks/config.toml,
// ruff.toml, pyproject.toml). The wrapper must run wherever GateReeve runs,
// including Python 3.10 hosts without tomllib and plugin installs without
// node_modules, so it carries its own parser. Dates and times are returned
// as their source text; nothing here needs them as values.
import { Reader, TomlError } from './toml-reader.js';

export { TomlError };

// Structured values: arrays and inline tables, which need table assignment.
class Parser extends Reader {
  array() {
    this.next();
    const values = [];
    for (;;) {
      this.blank();
      if (this.peek() === ']') {
        this.next();
        return values;
      }
      values.push(this.value());
      this.blank();
      if (this.peek() === ',') this.next();
      else if (this.peek() !== ']') this.fail('expected , or ] in array');
    }
  }

  inlineTable() {
    this.next();
    const table = Object.create(null);
    this.spaces();
    if (this.peek() === '}') {
      this.next();
      return table;
    }
    for (;;) {
      const path = this.key();
      if (this.next() !== '=') this.fail('expected =');
      this.spaces();
      assign(this, table, path, this.value());
      this.spaces();
      const char = this.next();
      if (char === '}') return table;
      if (char !== ',') this.fail('expected , or } in inline table');
    }
  }

  value() {
    this.spaces();
    const char = this.peek();
    if (char === '"') return this.basicString();
    if (char === "'") return this.literalString();
    if (char === '[') return this.array();
    if (char === '{') return this.inlineTable();
    return this.scalar();
  }
}

const isTable = value => value !== null && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === null || Object.getPrototypeOf(value) === Object.prototype);

// Tables are prototype-less while parsing, so a key such as `__proto__` is an
// ordinary own key and can never reach Object.prototype.
function descend(reader, root, path, { create = true } = {}) {
  let table = root;
  for (const part of path) {
    if (!Object.hasOwn(table, part) && create) table[part] = Object.create(null);
    let next = table[part];
    if (Array.isArray(next) && next.length && isTable(next.at(-1))) next = next.at(-1);
    if (!isTable(next)) reader.fail(`key ${path.join('.')} is not a table`);
    table = next;
  }
  return table;
}

function assign(reader, table, path, value) {
  const parent = descend(reader, table, path.slice(0, -1));
  const last = path.at(-1);
  if (Object.hasOwn(parent, last)) reader.fail(`duplicate key ${path.join('.')}`);
  parent[last] = value;
}

// Return plain objects; keys are defined, never assigned, so `__proto__`
// stays an own data property.
function plain(value) {
  if (Array.isArray(value)) return value.map(plain);
  if (!isTable(value)) return value;
  const result = {};
  for (const key of Object.keys(value)) Object.defineProperty(result, key, { value: plain(value[key]), enumerable: true, writable: true, configurable: true });
  return result;
}

export function parseToml(text) {
  const reader = new Parser(text);
  const root = Object.create(null);
  let current = root;
  while (reader.index < reader.text.length) {
    reader.blank();
    if (reader.index >= reader.text.length) break;
    if (reader.startsWith('[[')) {
      reader.index += 2;
      const path = reader.key();
      if (!reader.startsWith(']]')) reader.fail('expected ]]');
      reader.index += 2;
      const parent = descend(reader, root, path.slice(0, -1));
      const last = path.at(-1);
      if (!Object.hasOwn(parent, last)) parent[last] = [];
      if (!Array.isArray(parent[last])) reader.fail(`key ${path.join('.')} is not an array of tables`);
      current = Object.create(null);
      parent[last].push(current);
      reader.endOfLine();
    } else if (reader.peek() === '[') {
      reader.next();
      const path = reader.key();
      if (reader.next() !== ']') reader.fail('expected ]');
      current = descend(reader, root, path);
      reader.endOfLine();
    } else {
      const path = reader.key();
      if (reader.next() !== '=') reader.fail('expected =');
      assign(reader, current, path, reader.value());
      reader.endOfLine();
    }
  }
  return plain(root);
}
