import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { privateScratch, removePrivateRoot } from './private-scratch.js';
const execute = promisify(execFile);

// Issue #196: a shard's file process can die by a signal after its cases
// pass (the libuv epoll abort, docs/libuv-abort.md). node --test reports that
// only as a file-level `signal:` in TAP, so name it in the failure instead of
// leaving "test failed". Returns one { file, signal } per file that died.
export function shardSignalDeaths(tap = '') {
  const deaths = []; let file = null;
  for (const line of String(tap).split('\n')) {
    const failed = /^not ok \d+ - (.+)$/u.exec(line);
    if (failed) { file = failed[1]; continue; }
    if (/^(?:ok|not ok) \d+ /u.test(line) || /^# Subtest: /u.test(line)) { file = null; continue; }
    const signal = file && /^ {2}signal: '(SIG[A-Z0-9]+)'$/u.exec(line);
    if (signal) { deaths.push({ file, signal: signal[1] }); file = null; }
  }
  return deaths;
}
export function shardFailureMessage(label, tap) {
  const deaths = shardSignalDeaths(tap);
  if (!deaths.length) return null;
  return deaths.map(({ file, signal }) => `Shard ${label}: ${file} died by ${signal}`
    + (signal === 'SIGABRT' ? ' (known libuv epoll abort, issue #196; see docs/libuv-abort.md)' : '')).join('; ');
}

// Test-only parallelism: each case belongs to exactly one fresh process. Keep
// ordinary name-filtered invocations native so focused regression runs work.
export function isolatedTests(url, { shards = 4 } = {}) {
  if (process.execArgv.some(arg => /^--test-(?:name-pattern|skip-pattern|only)(?:=|$)/u.test(arg))) return test;
  assert.ok(Number.isSafeInteger(shards) && shards > 0);
  const path = fileURLToPath(url), selection = process.env.GATEREEVE_TEST_SHARD;
  let registered = 0;
  if (selection) {
    const choice = JSON.parse(selection);
    assert.ok(choice.path === path && choice.shards === shards && Number.isInteger(choice.index)
      && choice.index >= 0 && choice.index < shards, 'Invalid isolated test shard');
    return (...args) => { if (registered++ % shards === choice.index) return test(...args); };
  }
  test('core fixtures in isolated process groups', async t => {
    const outcomes = await Promise.allSettled(Array.from({ length: shards }, async (_, index) => {
      // Each shard gets its own scratch root, so shards never contend for one
      // maintenance lock (spec AC2, D33).
      const own = await privateScratch();
      const env = { ...process.env, ...own.env, GATEREEVE_TEST_SHARD: JSON.stringify({ path, index, shards }) };
      delete env.NODE_TEST_CONTEXT;
      t.after(() => removePrivateRoot(own.base));
      try {
        const result = await execute(process.execPath, ['--test', '--test-reporter=tap', path], { env, signal: t.signal, maxBuffer: 16 * 1024 * 1024 });
        return { index, ...result };
      } catch (error) {
        process.stdout.write(error.stdout ?? ''); process.stderr.write(error.stderr ?? '');
        const named = shardFailureMessage(`${index + 1}/${shards}`, error.stdout);
        throw named ? new Error(named, { cause: error }) : error;
      }
    }));
    for (const outcome of outcomes) if (outcome.status === 'fulfilled') {
      const { index, stdout, stderr } = outcome.value;
      process.stdout.write(`\nShard ${index + 1}/${shards}\n${stdout}`); process.stderr.write(stderr);
      assert.equal(Number(/^# tests (\d+)$/mu.exec(stdout)?.[1]), Math.max(0, Math.ceil((registered - index) / shards)), 'Shard must report every assigned case');
    }
    const failed = outcomes.filter(item => item.status === 'rejected');
    const named = failed.map(item => item.reason).filter(reason => reason.message?.startsWith('Shard ')).map(reason => reason.message);
    if (failed.length) throw new AggregateError(failed.map(item => item.reason), ['Isolated test groups failed', ...named].join(': '));
    process.stdout.write(`Registered ${registered} cases across ${shards} disjoint groups.\n`);
  });
  return () => { registered++; };
}
