import { check, object, decode } from './bun-json.js';
import { isDeepStrictEqual } from 'node:util';
import { checkRequest, stableRelease } from './bun-version.js';

export const BUN_CONVERTER = 'bun-v1-to-npm-v3/1';

function fields(item, allowed) {
  check(object(item) && Object.keys(item).every(key => allowed.includes(key)), 'unsupported fields or shape');
}

const namePattern = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u;
function packageName(value) {
  check(typeof value === 'string' && value.length <= 214 && namePattern.test(value)
    && !['node_modules', 'favicon.ico'].includes(value), 'invalid package name');
  return value;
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
const child = (parent, name) => (parent ? parent + '/' : '') + 'node_modules/' + name;

const groups = ['dependencies', 'optionalDependencies', 'peerDependencies'];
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
  check(typeof integrity === 'string' && /^sha512-[a-zA-Z0-9+/]{86}==$/u.test(integrity)
    && Buffer.from(integrity.slice(7), 'base64').toString('base64') === integrity.slice(7), 'invalid SHA-512 integrity');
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
  const resolved = 'https://registry.npmjs.org/' + name + '/-/' + name.split('/').at(-1) + '-' + version + '.tgz';
  return { parent, path: child(parent, name), release, pkg: { name, version, resolved, integrity, ...options } };
}

function edges(node, nodes) {
  const seen = new Set(), result = [];
  for (const group of [...groups, 'devDependencies']) {
    const map = node.pkg[group];
    if (map === undefined) continue;
    check(object(map), 'invalid dependency map');
    for (const [name, request] of Object.entries(map)) {
      packageName(name);
      check(!seen.has(name), 'overlapping dependency declarations');
      seen.add(name);
      const peer = group === 'peerDependencies';
      const optionalPeer = peer && Object.hasOwn(node.pkg.peerDependenciesMeta ?? {}, name);
      let owner = node, target;
      while (owner) {
        target = nodes.get(child(owner.path, name));
        if (target) break;
        owner = nodes.get(owner.parent);
      }
      check(target || optionalPeer, 'missing dependency target');
      check(!peer || !node.path || owner !== node, 'invalid nested peer');
      checkRequest(request, target?.release, !node.path);
      if (target) result.push({ target, peer, dev: group === 'devDependencies', optional: optionalPeer || group === 'optionalDependencies' });
    }
  }
  return result;
}

// Track the kinds of paths that actually exist. At most eight combinations
// reach each location, even through cycles and shared dependencies.
function classify(root, nodes) {
  const dev = 1, optional = 2, peer = 4;
  const pending = [[root, 0]];
  while (pending.length) {
    const [node, flags] = pending.pop();
    if (node.paths.has(flags)) continue;
    node.paths.add(flags);
    for (const edge of node.edges) {
      const next = flags | (edge.dev ? dev : 0) | (edge.optional ? optional : 0) | (edge.peer ? peer : 0);
      pending.push([edge.target, next]);
    }
  }
  for (const node of nodes.values()) {
    check(node.paths.size, 'unreachable package');
    const every = mask => [...node.paths].every(flags => flags & mask);
    if (every(dev)) node.pkg.dev = true;
    if (every(optional)) node.pkg.optional = true;
    if (every(peer)) node.pkg.peer = true;
    if (!node.pkg.dev && !node.pkg.optional && every(dev | optional)) node.pkg.devOptional = true;
  }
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

function declarations(manifest) {
  for (const key of [...groups, 'devDependencies']) if (Object.hasOwn(manifest, key)) {
    check(object(manifest[key]) && Object.values(manifest[key]).every(value => typeof value === 'string'), 'invalid dependency declarations');
  }
  if (Object.hasOwn(manifest, 'peerDependenciesMeta')) manifest.peerDependenciesMeta = peerMetadata(manifest);
  return manifest;
}

export function readBunManifest(bytes) {
  return declarations(decode(bytes, false));
}

// A format change can compare two npm v3 targets. Check the shape of the
// native input first. Its ordinary scanner still owns native lock semantics.
export function checkNpmCounterpart(bytes, manifest) {
  const lock = decode(bytes, false);
  check(lock.lockfileVersion === 3 && object(lock.packages) && object(lock.packages['']), 'expected npm lock v3');
  for (const [path, pkg] of Object.entries(lock.packages)) {
    check(object(pkg) && (!path || path.startsWith('node_modules/') && typeof pkg.version === 'string' && pkg.version.length),
      'invalid npm package record');
    declarations(pkg);
  }
  for (const group of [...groups, 'devDependencies', 'peerDependenciesMeta']) {
    check(isDeepStrictEqual(lock.packages[''][group] ?? {}, manifest[group] ?? {}), 'npm root declarations differ');
  }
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
  for (const node of nodes.values()) {
    check(node === root || nodes.has(node.parent), 'missing location parent');
    node.paths = new Set();
    node.edges = edges(node, nodes);
  }
  classify(root, nodes);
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
