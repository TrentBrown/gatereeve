import { check, object, decode } from './bun-json.js';
import { isDeepStrictEqual } from 'node:util';
import { packageName, child, groups, checkGraph } from './bun-graph.js';
import { stableRelease } from './bun-version.js';

export const BUN_CONVERTER = 'bun-v1-to-npm-v3/1';

function fields(item, allowed) {
  check(object(item) && Object.keys(item).every(key => allowed.includes(key)), 'unsupported fields or shape');
}

function location(key) {
  const tokens = key.split('/'), path = [];
  for (let i = 0; i < tokens.length; i++) {
    const part = tokens[i];
    check(path.length < 32 && (!part.startsWith('@') || i + 1 < tokens.length), 'invalid package location');
    path.push(packageName(part.startsWith('@') ? part + '/' + tokens[++i] : part));
  }
  return path;
}
function rootOf(manifest, lock) {
  fields(lock, ['lockfileVersion', 'workspaces', 'packages']);
  check(lock.lockfileVersion === 1 && object(lock.packages), 'expected a Bun text v1 lock');
  fields(lock.workspaces, ['']);
  fields(lock.workspaces[''], ['name', ...groups, 'devDependencies', 'optionalPeers']);
  const root = withPeerMetadata(lock.workspaces['']);
  const unsupported = ['workspaces', 'overrides', 'resolutions', 'bundledDependencies',
    'bundleDependencies', 'patchedDependencies', 'trustedDependencies', 'catalog', 'catalogs'];
  check(!unsupported.some(key => Object.hasOwn(manifest, key)), 'unsupported manifest configuration');
  check(packageName(root.name) === manifest.name, 'workspace name mismatch');
  for (const field of [...groups, 'devDependencies', 'peerDependenciesMeta']) {
    check(isDeepStrictEqual(root[field] === undefined ? {} : root[field], manifest[field] === undefined ? {} : manifest[field]), 'workspace dependencies differ from manifest');
  }
  if (Object.hasOwn(manifest, 'version')) {
    check(typeof manifest.version === 'string', 'invalid root version');
    root.version = manifest.version;
  }
  return root;
}

function registryNode(key, tuple) {
  const path = location(key), name = path.pop();
  check(Array.isArray(tuple) && tuple.length === 4, 'invalid registry tuple');
  const [id, locator, metadata, integrity] = tuple;
  check(typeof id === 'string' && id.startsWith(name + '@') && locator === '', 'unsupported registry identity');
  const version = id.slice(name.length + 1), release = stableRelease(version);
  checkIntegrity(integrity);
  fields(metadata, [...groups, 'optionalPeers', 'os', 'cpu', 'bin']);
  const options = withPeerMetadata(metadata);
  for (const axis of ['os', 'cpu']) if (Object.hasOwn(options, axis)) {
    check(typeof options[axis] === 'string' && /^[a-z0-9_-]+$/u.test(options[axis]) && !options[axis].startsWith('-'), 'unsupported platform restriction');
    options[axis] = [options[axis]];
  }
  checkBins(options);
  const parent = path.reduce(child, '');
  // Arborist validates historical tag edges by the presence of a registry
  // tarball URL. The default locator and exact release determine this URL.
  const resolved = registryUrl(name, version);
  return { parent, path: child(parent, name), release, pkg: { name, version, resolved, integrity, ...options } };
}

function peerMetadata(manifest) {
  const meta = manifest.peerDependenciesMeta;
  check(object(meta), 'invalid peer metadata');
  const optional = [];
  for (const [name, options] of Object.entries(meta)) {
    fields(options, ['optional']);
    check(Object.hasOwn(manifest.peerDependencies ?? {}, name)
      && (options.optional === undefined || typeof options.optional === 'boolean'), 'invalid peer metadata');
    if (options.optional) optional.push([name, { optional: true }]);
  }
  return Object.fromEntries(optional);
}

export function declarations(manifest) {
  for (const key of [...groups, 'devDependencies']) if (Object.hasOwn(manifest, key)) {
    check(object(manifest[key]) && Object.values(manifest[key]).every(value => typeof value === 'string'), 'invalid dependency declarations');
  }
  if (Object.hasOwn(manifest, 'peerDependenciesMeta')) manifest.peerDependenciesMeta = peerMetadata(manifest);
  return manifest;
}

function readBunManifest(bytes) {
  return declarations(decode(bytes, false));
}

// Use the same nearest-location and reachability checks for npm v3
// counterparts. Validation only. Native bytes are forwarded unchanged.
export function checkNpmCounterpart(bytes, manifest) {
  const lock = decode(bytes, false);
  check(lock.lockfileVersion === 3 && object(lock.packages) && object(lock.packages['']), 'expected npm lock v3');
  check(Object.keys(lock.packages).length <= 10001, 'too many npm packages');
  const nodes = new Map();
  for (const [path, pkg] of Object.entries(lock.packages)) {
    check(object(pkg) && !Object.hasOwn(pkg, 'link'), 'invalid npm package record');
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

function registryUrl(name, version) {
  return 'https://registry.npmjs.org/' + name + '/-/' + name.split('/').at(-1) + '-' + version + '.tgz';
}

function validateNativeRecord(pkg, name) {
  for (const key of ['devDependencies', 'optionalPeers', 'workspaces', 'overrides', 'resolutions', 'bundledDependencies', 'bundleDependencies']) {
    check(!Object.hasOwn(pkg, key), 'unsupported nested npm declarations');
  }
  if (Object.hasOwn(pkg, 'resolved')) check(pkg.resolved === registryUrl(name, pkg.version), 'unsupported npm registry resolution');
  if (Object.hasOwn(pkg, 'integrity')) checkIntegrity(pkg.integrity);
  for (const axis of ['os', 'cpu']) if (Object.hasOwn(pkg, axis)) {
    check(Array.isArray(pkg[axis]) && pkg[axis].length && pkg[axis].every(item => typeof item === 'string' && /^!?[a-z0-9_-]+$/u.test(item)),
      'invalid npm platform restriction');
  }
  checkBins(pkg);
}

export function convertBun(manifestBytes, lockBytes) {
  const manifest = readBunManifest(manifestBytes), lock = decode(lockBytes, true);
  const root = { path: '', pkg: rootOf(manifest, lock) };
  const nodes = new Map([['', root]]);
  check(Object.keys(lock.packages).length <= 10000, 'too many packages');
  for (const [key, tuple] of Object.entries(lock.packages)) {
    const node = registryNode(key, tuple);
    check(!nodes.has(node.path), 'duplicate location');
    nodes.set(node.path, node);
  }
  checkGraph(nodes);
  const packages = Object.fromEntries([...nodes].map(([path, node]) => [path, node.pkg]));
  return JSON.stringify({ name: manifest.name, version: manifest.version, lockfileVersion: 3, requires: true, packages });
}

function checkBins(options) {
  if (Object.hasOwn(options, 'bin')) {
    check(object(options.bin) && Object.entries(options.bin).every(([command, file]) => /^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/u.test(command)
      && typeof file === 'string' && /^(?:\.\/)?[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/u.test(file)
      && !file.split('/').includes('..')), 'invalid binary map');
  }
}

function withPeerMetadata(metadata) {
  const { optionalPeers = [], ...options } = metadata;
  check(Array.isArray(optionalPeers) && new Set(optionalPeers).size === optionalPeers.length
    && optionalPeers.every(peer => typeof peer === 'string' && Object.hasOwn(options.peerDependencies ?? {}, peer)), 'invalid optional peers');
  if (optionalPeers.length) options.peerDependenciesMeta = Object.fromEntries(optionalPeers.map(peer => [peer, { optional: true }]));
  return options;
}

function checkIntegrity(integrity) {
  check(typeof integrity === 'string' && /^sha512-[a-zA-Z0-9+/]{86}==$/u.test(integrity)
    && Buffer.from(integrity.slice(7), 'base64').toString('base64') === integrity.slice(7), 'invalid SHA-512 integrity');
}
