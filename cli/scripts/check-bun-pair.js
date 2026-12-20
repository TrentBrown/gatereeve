// Explicit, offline verification only. The local runner inherits the private
// reference and retains its environment identity. Emit aggregate counts only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { withScratch } from '../../plugin-src/shared/resources/storage/scratch.js';
import { convertBun } from '../../plugin-src/shared/resources/protocol/current/bun-lock.js';
import { readback } from '../test/helpers/bun-readback.js';

async function observe(repository, revision) {
  assert.match(revision, /^[a-f0-9]{40}$/u);
  const blob = file => execFileSync('git', ['--no-lazy-fetch', '-C', repository, 'cat-file', 'blob', revision + ':' + file],
    { maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const manifest = blob('package.json'), lock = blob('bun.lock');
  const output = convertBun(manifest, lock);
  assert.equal(output, convertBun(manifest, lock));
  const source = JSON.parse(lock.toString('utf8').replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/gu,
    token => token === ',' ? '' : token));
  const counts = await withScratch({ purpose: 'dependency-scan' }, async ({ path }) => {
    await writeFile(join(path, 'package.json'), manifest, { flag: 'wx', mode: 0o600 });
    await writeFile(join(path, 'package-lock.json'), output, { flag: 'wx', mode: 0o600 });
    return readback(path, source);
  });
  return { source, counts, graph: JSON.parse(output).packages };
}

try {
  const { repository, base, head, name, version } = JSON.parse(process.env.BUN_PAIR_INPUT);
  assert.notEqual(base, head);
  const before = await observe(repository, base), after = await observe(repository, head);
  assert.deepEqual(before.source.packages, after.source.packages);
  const path = 'node_modules/' + name;
  assert.deepEqual(Object.keys(after.graph).filter(key => key && after.graph[key].dev !== before.graph[key].dev), [path]);
  assert.ok(before.graph[path].dev && !after.graph[path].dev);
  assert.equal(after.graph[path].version, version);
  const oldRoot = before.source.workspaces[''], newRoot = after.source.workspaces[''];
  // A direct promotion can leave the graph's dev flag unchanged when another
  // runtime path already reaches the package.
  const runtimeGroups = ['dependencies', 'optionalDependencies', 'peerDependencies'];
  const promotions = Object.keys(oldRoot.devDependencies ?? {}).filter(key =>
    runtimeGroups.some(group => Object.hasOwn(newRoot[group] ?? {}, key)));
  assert.deepEqual(promotions, [name]);
  assert.ok(Object.hasOwn(newRoot.dependencies ?? {}, name) && !Object.hasOwn(newRoot.devDependencies ?? {}, name));
  console.log(JSON.stringify({ base: before.counts, head: after.counts, inventoryUnchanged: true, expectedDirectPromotions: promotions.length }));
} catch {
  console.error('Offline pinned Bun pair verification failed. Private diagnostics withheld.');
  process.exitCode = 1;
}
