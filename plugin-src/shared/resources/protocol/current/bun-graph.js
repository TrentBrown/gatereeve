import { check, object } from './bun-json.js';
import { checkRequest } from './bun-version.js';

const namePattern = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u;
export function packageName(value) {
  check(typeof value === 'string' && value.length <= 214 && namePattern.test(value)
    && !['node_modules', 'favicon.ico'].includes(value), 'invalid package name');
  return value;
}

export const child = (parent, name) => (parent ? parent + '/' : '') + 'node_modules/' + name;

export const groups = ['dependencies', 'optionalDependencies', 'peerDependencies'];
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
      checkRequest(request, target?.release, !node.path, target?.pkg.resolved);
      if (target) result.push({ target, peer, dev: group === 'devDependencies', optional: optionalPeer || group === 'optionalDependencies' });
    }
  }
  return result;
}

// Track the kinds of paths that actually exist. At most eight combinations
// reach each location, even through cycles and shared dependencies.
function classify(root, nodes, native) {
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
    const flags = { dev: every(dev), optional: every(optional), peer: every(peer) };
    flags.devOptional = !flags.dev && !flags.optional && every(dev | optional);
    for (const [key, expected] of Object.entries(flags)) {
      if (native) check((node.pkg[key] === undefined ? false : node.pkg[key]) === expected, 'inconsistent npm dependency flags');
      else if (expected) node.pkg[key] = true;
    }
  }
}

export function checkGraph(nodes, native = false) {
  const root = nodes.get('');
  for (const node of nodes.values()) {
    check(node === root || nodes.has(node.parent), 'missing location parent');
    node.paths = new Set();
    node.edges = edges(node, nodes);
  }
  classify(root, nodes, native);
}
