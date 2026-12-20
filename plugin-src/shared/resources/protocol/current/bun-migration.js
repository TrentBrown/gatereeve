import { isDeepStrictEqual } from 'node:util';
import { check, object, decode } from './bun-json.js';
import { packageName, child, groups, checkGraph } from './bun-graph.js';
import { checkBins, checkIntegrity, checkProject, declarations, fields, registryUrl } from './bun-lock.js';
import { stableRelease } from './bun-version.js';

// Use the same nearest-location and reachability checks for npm v3
// counterparts. Validation only. Native bytes are forwarded unchanged.
export function checkNpmCounterpart(bytes, manifest) {
  const lock = decode(bytes, false);
  fields(lock, ['name', 'version', 'lockfileVersion', 'requires', 'packages']);
  check(lock.requires === undefined || lock.requires === true, 'invalid npm lock marker');
  checkProject(manifest);
  check(lock.lockfileVersion === 3 && object(lock.packages) && object(lock.packages['']), 'expected npm lock v3');
  check(Object.keys(lock.packages).length <= 10001, 'too many npm packages');
  validateNativeRoot(lock, manifest);
  const nodes = new Map();
  for (const [path, pkg] of Object.entries(lock.packages)) {
    check(object(pkg), 'invalid npm package record');
    declarations(pkg);
    if (!path) { nodes.set('', { path, pkg }); continue; }
    const ancestry = path.split(/(?:^|\/)node_modules\//u);
    check(ancestry.shift() === '' && ancestry.length && ancestry.length <= 32, 'invalid npm package location');
    const name = packageName(ancestry.pop());
    const parent = ancestry.map(packageName).reduce(child, '');
    check(child(parent, name) === path && (pkg.name === undefined || pkg.name === name)
      && typeof pkg.version === 'string', 'invalid npm package identity');
    validateNativeRecord(pkg, name);
    nodes.set(path, { path, parent, pkg: { ...pkg }, release: stableRelease(pkg.version) });
  }
  for (const group of [...groups, 'devDependencies', 'peerDependenciesMeta']) {
    check(isDeepStrictEqual(lock.packages[''][group] ?? {}, manifest[group] ?? {}), 'npm root declarations differ');
  }
  checkGraph(nodes, true);
}

const nativeFields = ['name', 'version', 'bin', 'license', 'engines', 'funding', 'hasInstallScript',
  'os', 'cpu', 'peerDependenciesMeta', ...groups];

function validateNativeRoot(lock, manifest) {
  const root = lock.packages[''];
  fields(root, [...nativeFields, 'devDependencies']);
  for (const entry of [manifest, root, lock]) {
    if (entry.name !== undefined) check(packageName(entry.name) === manifest.name, 'npm project name mismatch');
    if (entry.version !== undefined) check(typeof entry.version === 'string' && entry.version.length
      && entry.version === manifest.version, 'npm project version mismatch');
  }
  validateMetadata(root);
}

function validateNativeRecord(pkg, name) {
  // No bundled sources, links, embedded lockfiles or unrecognized locators.
  fields(pkg, [...nativeFields, 'dev', 'peer', 'optional', 'devOptional', 'resolved', 'integrity', 'deprecated']);
  validateMetadata(pkg);
  if (pkg.deprecated !== undefined) check(typeof pkg.deprecated === 'string', 'invalid npm deprecation');
  if (Object.hasOwn(pkg, 'resolved')) check(pkg.resolved === registryUrl(name, pkg.version), 'unsupported npm registry resolution');
  if (Object.hasOwn(pkg, 'integrity')) checkIntegrity(pkg.integrity);
}

function validFunding(item) {
  if (typeof item === 'string') return item.length > 0;
  fields(item, ['type', 'url']);
  return typeof item.url === 'string' && item.url.length && (item.type === undefined || typeof item.type === 'string');
}

function validateMetadata(pkg) {
  if (pkg.license !== undefined) check(typeof pkg.license === 'string', 'invalid npm license');
  if (pkg.hasInstallScript !== undefined) check(typeof pkg.hasInstallScript === 'boolean', 'invalid npm script flag');
  if (pkg.engines !== undefined) check(object(pkg.engines) && Object.values(pkg.engines).every(v => typeof v === 'string'), 'invalid npm engines');
  if (pkg.funding !== undefined) check([pkg.funding].flat().every(validFunding), 'invalid npm funding');
  for (const axis of ['os', 'cpu']) if (Object.hasOwn(pkg, axis)) {
    check(Array.isArray(pkg[axis]) && pkg[axis].length && pkg[axis].every(item => typeof item === 'string' && /^!?[a-z0-9_-]+$/u.test(item)),
      'invalid npm platform restriction');
  }
  checkBins(pkg);
}
