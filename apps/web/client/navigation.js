export const fields = [
  'id',
  'run',
  'view',
  'round',
  'metric',
  'finding',
  'gate',
  'file',
  'heading',
  'compare',
  'diff',
  'trace',
  'edge',
  'chapter',
];
export function readRoute() {
  const query = new URLSearchParams(location.hash.slice(1));
  return Object.fromEntries(fields.filter((k) => query.has(k)).map((k) => [k, query.get(k)]));
}
