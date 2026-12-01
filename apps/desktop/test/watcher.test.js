import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createWorktreeWatcher } from '../main/worktree-watcher.js';

test('filesystem bursts coalesce into one full refresh request', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gatereeve-watch-'));
  await mkdir(join(root, 'pr-2'));
  const callbacks = [];
  const timers = [];
  let refreshes = 0;
  const watcher = await createWorktreeWatcher(root, async () => { refreshes += 1; }, {
    watch(_path, options, callback) {
      assert.equal(options.recursive, true);
      callbacks.push(callback);
      return Object.assign(new EventEmitter(), { close() {} });
    },
    setTimer(callback, delay) {
      const timer = { callback, delay, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer(timer) { timer.cleared = true; },
  });
  callbacks[0]();
  callbacks[0]();
  callbacks[0]();
  assert.equal(timers.length, 3);
  assert.equal(timers.filter((timer) => !timer.cleared).length, 1);
  await timers.at(-1).callback();
  assert.equal(refreshes, 1);
  watcher.close();
});

test('real watcher observes a current event created in a new nested run directory', async t => {
  const root = await mkdtemp(join(tmpdir(), 'gatereeve-current-watch-'));
  let notify; const changed = new Promise(resolve => { notify = resolve; });
  const watcher = await createWorktreeWatcher(root, notify, { debounceMs: 20 });
  t.after(async () => { watcher.close(); await rm(root, { recursive: true, force: true }); });
  const events = join(root, '.gatereeve-current/runs/new-run/events');
  await mkdir(events, { recursive: true }); await writeFile(join(events, '00000001.json'), '{}');
  let timer;
  try { await Promise.race([changed, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Nested current event was not observed')), 3000); })]); }
  finally { clearTimeout(timer); }
});

// Issue #173 (R17): the run store lives outside the worktree, so the desktop
// watches it as well as the feature home; each kind of change refreshes once.
test('a feature-document change and a run-store change each trigger 1 refresh', async t => {
  const base = await mkdtemp(join(tmpdir(), 'gatereeve-store-watch-'));
  const featureHome = join(base, 'worktree/docs/issues/f'), storeDirectory = join(base, 'run-stores/stores/key');
  await mkdir(featureHome, { recursive: true }); await mkdir(storeDirectory, { recursive: true });
  let refreshes = 0, notify = null;
  const next = () => new Promise(resolve => { notify = resolve; });
  const watcher = await createWorktreeWatcher(featureHome, async () => { refreshes += 1; notify?.(); }, { storeDirectory, debounceMs: 40 });
  t.after(async () => { watcher.close(); await rm(base, { recursive: true, force: true }); });
  const within = (promise, label) => { let timer; return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} was not observed`)), 3000); })]).finally(() => clearTimeout(timer)); };
  let waiting = next(); await writeFile(join(featureHome, 'spec.md'), '# Spec\n');
  await within(waiting, 'A feature-document change');
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(refreshes, 1);
  waiting = next(); await writeFile(join(storeDirectory, 'workflow.sqlite.current-8'), 'db');
  await within(waiting, 'A run-store change');
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(refreshes, 2);
});
