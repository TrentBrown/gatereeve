import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  isTransientSigningError,
  retrySigning,
  SIGNING_RETRY_DELAYS_MS,
} from '../scripts/signing-retry.mjs';

const TIMESTAMP = 'The timestamp service is not available.';

function harness(outcomes) {
  const calls = { operation: 0, reset: 0, sleeps: [], logs: [], order: [] };
  const operation = async () => {
    calls.operation += 1;
    calls.order.push(`attempt ${calls.operation}`);
    const outcome = outcomes[calls.operation - 1];
    if (outcome instanceof Error) throw outcome;
    return outcome;
  };
  const options = {
    reset: async () => { calls.reset += 1; calls.order.push('reset'); },
    sleep: async (milliseconds) => { calls.sleeps.push(milliseconds); },
    log: (line) => { calls.logs.push(line); },
  };
  return { calls, operation, options };
}

test('R1 delays are 30 s then 90 s, so at most 3 attempts', () => {
  assert.deepEqual([...SIGNING_RETRY_DELAYS_MS], [30_000, 90_000]);
});

test('R1 DMG codesign failing once with the timestamp error is retried once and succeeds', async () => {
  const { calls, operation, options } = harness([new Error(`Command failed: codesign\n${TIMESTAMP}`), 'signed']);
  assert.equal(await retrySigning('Developer ID disk image signing', operation, options), 'signed');
  assert.equal(calls.operation, 2);
  assert.deepEqual(calls.sleeps, [30_000]);
  assert.equal(calls.logs.length, 1);
  assert.match(calls.logs[0], /attempt 1 /u);
  assert.match(calls.logs[0], /The timestamp service is not available/u);
  assert.deepEqual(calls.order, ['attempt 1', 'reset', 'attempt 2']);
});

test('R1 packager run failing once with the timestamp error in its cause is retried', async () => {
  const error = new Error('Failed to sign GateReeve.app', {
    cause: new Error(`Command failed: codesign Squirrel.framework\n${TIMESTAMP}`),
  });
  const { calls, operation, options } = harness([error, ['/out/GateReeve-darwin-universal']]);
  assert.deepEqual(await retrySigning('Developer ID application signing', operation, options), ['/out/GateReeve-darwin-universal']);
  assert.equal(calls.operation, 2);
  assert.equal(calls.reset, 1);
});

for (const message of [
  'The network connection was lost.',
  'The Internet connection appears to be offline.',
  'The request timed out.',
  'Could not connect to the server.',
  'A server with the specified hostname could not be found.',
]) {
  test(`R1 network text retries: ${message}`, async () => {
    const { calls, operation, options } = harness([new Error(message), 'ok']);
    assert.equal(await retrySigning('signing', operation, options), 'ok');
    assert.equal(calls.operation, 2);
  });
}

test('R1 the timestamp text is found in stdout only, stderr only, a nested cause, and any letter case', () => {
  const stdoutOnly = Object.assign(new Error('Command failed'), { stdout: TIMESTAMP, stderr: '' });
  const stderrOnly = Object.assign(new Error('Command failed'), { stdout: '', stderr: Buffer.from(TIMESTAMP) });
  const nested = new Error('outer', { cause: new Error('middle', { cause: Object.assign(new Error('inner'), { stderr: TIMESTAMP }) }) });
  const upper = new Error(TIMESTAMP.toUpperCase());
  for (const error of [stdoutOnly, stderrOnly, nested, upper]) assert.equal(isTransientSigningError(error), true);
  assert.equal(isTransientSigningError(new Error('no identity found')), false);
  assert.equal(isTransientSigningError(null), false);
  const loop = new Error('loop'); loop.cause = loop;
  assert.equal(isTransientSigningError(loop), false);
});

test('R1 three transient failures throw the third error after waits of 30 s and 90 s', async () => {
  const third = new Error(`third ${TIMESTAMP}`);
  const { calls, operation, options } = harness([new Error(TIMESTAMP), new Error(TIMESTAMP), third, 'never']);
  await assert.rejects(retrySigning('signing', operation, options), (error) => error === third);
  assert.equal(calls.operation, 3);
  assert.deepEqual(calls.sleeps, [30_000, 90_000]);
  assert.deepEqual(calls.order, ['attempt 1', 'reset', 'attempt 2', 'reset', 'attempt 3']);
});

test('R1 a non-transient error is thrown after one call, with no reset or wait', async () => {
  const error = new Error('no identity found');
  const { calls, operation, options } = harness([error, 'never']);
  await assert.rejects(retrySigning('signing', operation, options), (thrown) => thrown === error);
  assert.equal(calls.operation, 1);
  assert.equal(calls.reset, 0);
  assert.deepEqual(calls.sleeps, []);
});

test('R1 package-macos retries only Developer ID signing, with resets that rebuild outputs', async () => {
  const source = await readFile(new URL('../scripts/package-macos.mjs', import.meta.url), 'utf8');
  const application = source.slice(source.indexOf('const paths = options.signingIdentity'), source.indexOf('if (paths.length !== 1'));
  assert.match(application, /\? await retrySigning\('Developer ID application signing', packageApplication, \{/u);
  assert.match(application, /reset: \(\) => rm\(applicationOutput, \{ recursive: true, force: true \}\)/u);
  assert.match(application, /: await packageApplication\(\);/u);
  const diskImage = source.slice(source.indexOf("retrySigning('Developer ID disk image signing'"), source.indexOf("'--verify', '--strict'"));
  assert.match(diskImage, /'--timestamp'/u);
  assert.match(diskImage, /reset: async \(\) => \{\s+await rm\(outputPath, \{ force: true \}\);\s+await createMacosDmg\(\{ applicationPath, outputPath \}\);/u);
  assert.match(source, /if \(options\.signingIdentity\) \{\n\s+const run = /u);
  assert.doesNotMatch(await readFile(new URL('../scripts/notarize-macos.mjs', import.meta.url), 'utf8'), /signing-retry/u);
});
