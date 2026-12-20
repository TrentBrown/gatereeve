// Stable releases only. Match the locked number against the request, without
// resolving ranges or looking up distribution tags.
const component = /^(?:0|[1-9][0-9]{0,8})$/u;
function parts(value) {
  const numbers = value.split('.');
  if (numbers.length > 3 || !numbers.every(number => component.test(number))) throw new Error('unsupported numeric version');
  return numbers.map(Number);
}

export function stableRelease(value) {
  const numbers = parts(value);
  if (numbers.length !== 3) throw new Error('expected an exact stable release');
  return numbers;
}

function compare(actual, expected) {
  return actual[0] - expected[0] || actual[1] - expected[1] || actual[2] - expected[2];
}

function matches(actual, op, numbers) {
  const [major, minor = 0, patch = 0] = numbers;
  const lower = [major, minor, patch];
  const difference = compare(actual, lower);
  if (op === '>=') return difference >= 0;
  if (op === '<') return difference < 0;
  if (numbers.length === 3) {
    if (op === '<=') return difference <= 0;
    if (op === '>') return difference > 0;
    if (!op || op === '=') return difference === 0;
  }
  const upper = upperBound(op, numbers, lower);
  const below = compare(actual, upper) < 0;
  if (op === '>') return !below;
  if (op === '<=') return below;
  return difference >= 0 && below;
}

export function checkRequest(request, actual, root, resolved) {
  if (root && request === 'latest') return checkTag(actual, resolved);
  if (typeof request !== 'string' || request.length > 256) throw new Error('invalid version request');
  // Validate even unused alternatives and edges to absent optional peers.
  let accepted = false;
  for (const alternative of request.split('||')) {
    const term = / *(?:(>=|<=|[~^<>=])? *([0-9.]+)|\*)(?= |$)/uy;
    let offset = 0, valid = true;
    do {
      const match = term.exec(alternative);
      if (!match) throw new Error('unsupported version request');
      if (match[2] && !matches(actual ?? [0, 0, 0], match[1], parts(match[2]))) valid = false;
      offset = term.lastIndex;
    } while (/[^ ]/u.test(alternative.slice(offset)));
    if (valid) accepted = true;
  }
  if (actual && !accepted) throw new Error('locked release does not satisfy request');
}

function upperBound(op, numbers, lower) {
  // Partial upper bounds advance the last specified component. Tilde
  // advances at most the minor, caret the first specified nonzero component.
  let index = numbers.length - 1;
  if (op === '~') index = Math.min(index, 1);
  if (op === '^') {
    const nonzero = numbers.findIndex(n => n !== 0);
    if (nonzero !== -1) index = nonzero;
  }
  return lower.map((n, i) => i < index ? n : i === index ? n + 1 : 0);
}

// Bun supplies a validated registry URL during projection. Native locks
// must already contain it because the scanner receives unchanged bytes.
function checkTag(actual, resolved) {
  if (!actual) throw new Error('unsupported version request without a locked target');
  if (!resolved) throw new Error('latest target lacks a registry resolution');
}
