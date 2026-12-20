import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

// Test only. Use the Arborist shipped with the host npm, not a dependency
// from the project under test. loadVirtual reads just the lock and manifest.
const npm = realpathSync(execFileSync('which', ['npm'], { encoding: 'utf8' }).trim());
const Arborist = createRequire(npm)('@npmcli/arborist');

export async function readback(path, source) {
  const tree = await new Arborist({ path, offline: true, ignoreScripts: true, audit: false, cache: join(path, '.cache') }).loadVirtual();
  const packages = new Map([['', source.workspaces['']]]);
  const expected = new Map();
  let edges = 0, absent = 0;
  for (const [key, [id, , meta, integrity]] of Object.entries(source.packages)) {
    const location = key.match(/(?:@[^/]+\/)?[^/]+/gu).map(part => 'node_modules/' + part).join('/');
    packages.set(location, meta);
    const item = tree.inventory.get(location);
    assert.ok(item);
    assert.equal(item.name + '@' + item.version, id);
    assert.equal(item.integrity, integrity);
    for (const axis of ['os', 'cpu']) assert.deepEqual(item.package[axis], meta[axis] ? [meta[axis]] : undefined);
    assert.deepEqual(item.package.bin, meta.bin && Object.fromEntries(Object.entries(meta.bin).map(([k, v]) => [k, v.replace(/^\.\//u, '')])));
  }
  assert.equal(tree.inventory.size, packages.size);
  for (const [location, meta] of packages) {
    const item = tree.inventory.get(location), outgoing = [];
    expected.set(location, outgoing);
    for (const [group, kind] of Object.entries({ dependencies: 'prod', devDependencies: 'dev', optionalDependencies: 'optional', peerDependencies: 'peer' })) {
      for (const [name, range] of Object.entries(meta[group] ?? {})) {
        const edge = item.edgesOut.get(name);
        const type = meta.optionalPeers?.includes(name) ? 'peerOptional' : kind;
        assert.equal(edge.type, type);
        assert.equal(edge.spec, range);
        assert.ok(edge.valid);
        const parents = location.split(/(?:^|\/)node_modules\//u);
        if (kind === 'peer' && location) parents.pop();
        let to;
        while (parents.length) {
          const candidate = [...parents, name].join('/node_modules/').slice(1);
          if (packages.has(candidate)) { to = candidate; break; }
          parents.pop();
        }
        if (!to) { assert.equal(type, 'peerOptional'); absent++; }
        assert.equal(edge.to?.location, to);
        outgoing.push({ type, to });
        edges++;
      }
    }
    assert.equal(item.edgesOut.size, outgoing.length);
  }
  // Recompute membership by filtering each edge class, independently of the
  // converter's propagation of combined flags.
  function reachable(exclude) {
    const seen = new Set(['']);
    for (const location of seen) for (const { type, to } of expected.get(location)) if (to && !exclude.includes(type)) seen.add(to);
    return seen;
  }
  const prod = reachable(['dev']), required = reachable(['optional', 'peerOptional']);
  const regular = reachable(['peer', 'peerOptional']), prodRequired = reachable(['dev', 'optional', 'peerOptional']);
  for (const [location, item] of tree.inventory) {
    assert.equal(item.dev, !prod.has(location));
    assert.equal(item.optional, !required.has(location));
    assert.equal(item.peer, !regular.has(location));
    assert.equal(item.devOptional, !prodRequired.has(location));
  }
  return { packages: packages.size - 1, edges, absent, runtime: prod.size - 1 };
}
