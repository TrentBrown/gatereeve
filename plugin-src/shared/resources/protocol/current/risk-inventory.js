import { identity, requireThat } from './contracts.js';
import { sourceGit } from './git-source.js';

export const POLICY = '.gatereeve/risk.json';
const hints = {
  access: /auth|permission|session|identity|access[-_]control/iu,
  secrets: /secret|credential|crypto|token|private[-_]key/iu,
  integrity: /migration|drop[-_]|delete|purge|schema/iu,
  privacy: /privacy|personal|telemetry|retention|tracking/iu,
  finance: /payment|charge|refund|billing|financial/iu,
  infrastructure: /infra|terraform|\.github\/workflows|network|firewall|ingress|deploy/iu,
  contract: /api|public|schema|contract|proto\b/iu,
  governance: /workflow|approv|merge|gatereeve|verification|protocol\/current/iu,
};
const validText = value => typeof value === 'string' && value.trim() && value.length <= 500;
const list = items => Array.isArray(items) && items.length <= 100 && items.every(validText);
const object = x => x && typeof x === 'object' && !Array.isArray(x);
const keys = (o, names) => object(o) && Object.keys(o).every(k => names.includes(k));
const matches = (path, pattern) => path === pattern || (pattern.endsWith('/') && path.startsWith(pattern));

function validCategories(categories) {
  return object(categories) && Object.entries(categories).every(([name, value]) => /^[a-z][\w-]{0,55}$/u.test(name)
    && !['policy','constructor','prototype'].includes(name) && (value === false || (list(value) && value.length)));
}
function validPolicy(config) {
  const { categories = {}, hardPaths = [], expertise = [], visuals = 'visible', floors = {}, examples = [] } = config ?? {};
  return keys(config, ['categories','hardPaths','expertise','visuals','floors','examples'])
    && list(hardPaths) && list(expertise) && list(examples) && ['visible','always','paired'].includes(visuals)
    && object(floors) && Object.entries(floors).every(([path, level]) => validText(path) && ['minor','material','severe','critical'].includes(level))
    && validCategories(categories);
}

export function riskPolicy(config, paths) {
  const { categories = {}, hardPaths = [], expertise = [], visuals = 'visible', floors = {}, examples = [] } = config ?? {};
  if (!validPolicy(config)) return { ...riskPolicy({}, paths), valid: false, digest: identity({ invalid: true }) };
  const enabled = [...new Set([...Object.keys(hints), ...Object.keys(categories)])].filter(name => categories[name] !== false);
  const signals = enabled.filter(name => paths.some(path => Object.hasOwn(categories, name)
    ? categories[name].some(pattern => matches(path, pattern)) : hints[name].test(path)));
  const floorsHere = Object.entries(floors).filter(([prefix]) => paths.some(path => matches(path, prefix))).map(([,level]) => level);
  return { valid: true, digest: identity(config), enabled, signals, expertise, visuals, examples, categories, floors: floorsHere,
    hard: paths.filter(path => path === POLICY || hardPaths.some(pattern => matches(path, pattern))) };
}

export function pathsChanged(pin) {
  const base = new Map((pin.baseFiles ?? []).map(file => [file.path, file]));
  const head = new Map((pin.files ?? []).map(file => [file.path, file]));
  return [...new Set([...base.keys(), ...head.keys()])].sort()
    .filter(path => base.get(path)?.oid !== head.get(path)?.oid || base.get(path)?.mode !== head.get(path)?.mode);
}

async function diffCounts(repository, pin) {
  try {
    const stat = await sourceGit(repository, ['diff','--no-ext-diff','--no-textconv','--no-renames','--numstat','-z',pin.base,pin.head,'--']);
    const include = new Set(pathsChanged(pin));
    const counts = { added: 0, deleted: 0, binary: 0 };
    for (const line of stat.split('\0').filter(Boolean)) {
      const [a,b,...name] = line.split('\t');
      if (!include.has(name.join('\t'))) continue;
      if (a === '-') counts.binary++;
      else { counts.added += Number(a); counts.deleted += Number(b); }
    }
    return counts;
  } catch { return null; }
}

export async function inventory(repository, pin) {
  const paths = pathsChanged(pin);
  const file = pin.baseFiles.find(entry => entry.path === POLICY);
  let config = {};
  if (file) {
    try {
      requireThat(['100644','100755'].includes(file.mode), 'Policy must be a regular file');
      const size = Number(await sourceGit(repository, ['cat-file','-s',file.oid]));
      requireThat(size <= 65536, 'Policy exceeds 64 KiB');
      config = JSON.parse(await sourceGit(repository, ['cat-file','blob',file.oid]));
    } catch { config = null; }
  }
  const modules = new Map();
  for (const path of paths) {
    const name = path.includes('/') ? path.split('/')[0] : '.';
    modules.set(name, (modules.get(name) ?? 0) + 1);
  }
  return { version: 1, repository: pin.alias, base: pin.base, head: pin.head, target: pin.target,
    paths, counts: await diffCounts(repository, pin), modules: [...modules], knownConsumers: null,
    contracts: paths.filter(path => hints.contract.test(path)), schemas: paths.filter(path => /schema|migration/iu.test(path)),
    policy: riskPolicy(config, paths) };
}
