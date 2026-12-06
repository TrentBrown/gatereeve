#!/usr/bin/env node
// R7 scope check: the branch diff against its merge base with origin/main
// touches only the plan's P1-P4 files and this feature folder. Every file
// PR #223 or #225 changes lies outside that set, so it is never edited.
import { execFileSync } from 'node:child_process';
const allowed = new Set([
  'plugin-src/shared/resources/performance/run.js', 'apps/desktop/resources/performance/run.js', // P1
  'cli/test/performance.test.js', // P2
  'cli/test/run-store-lifecycle.test.js', // P3
  'cli/test/helpers/isolated-tests.js', 'cli/test/test-shards.test.js', 'docs/libuv-abort.md', // P4
]);
const folder = 'docs/issues/tb-flaky-tests/';
const changed = execFileSync('git', ['diff', '--name-only', 'origin/main...HEAD'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
const outside = changed.filter(path => !allowed.has(path) && !path.startsWith(folder));
console.log(JSON.stringify({ base: execFileSync('git', ['merge-base', 'origin/main', 'HEAD'], { encoding: 'utf8' }).trim(), changed, outside }, null, 2));
if (outside.length) { console.error(`Files outside the plan's scope: ${outside.join(', ')}`); process.exit(1); }
