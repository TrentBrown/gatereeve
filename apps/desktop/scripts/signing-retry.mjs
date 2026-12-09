// @ts-check

import { rm } from 'node:fs/promises';

import { createMacosDmg } from './create-macos-dmg.mjs';

// Bounded retry of Developer ID signing on a transient Apple timestamp-service
// or network failure (#265). Signing only asks Apple's timestamp service to
// timestamp a hash; nothing is submitted for notarization, so repeating it is
// safe. Notarization (notarytool) is never retried here: a network error
// there may hide a submission that reached Apple.

export const SIGNING_RETRY_DELAYS_MS = Object.freeze([30_000, 90_000]);

const TRANSIENT_SIGNING_TEXT = [
  /the timestamp service is not available/iu,
  /network connection was lost/iu,
  /internet connection appears to be offline/iu,
  /request timed out/iu,
  /could not connect to the server/iu,
  /hostname could not be found/iu,
];

/** @param {unknown} value */
function text(value) {
  return typeof value === 'string' || Buffer.isBuffer(value) ? String(value) : '';
}

/**
 * True when the error, or any error in its `cause` chain, carries a transient
 * timestamp-service or network text in its message, stdout or stderr.
 * @param {unknown} error
 */
export function isTransientSigningError(error) {
  const seen = new Set();
  for (let current = error; current && typeof current === 'object' && !seen.has(current);) {
    seen.add(current);
    const details = /** @type {{message?: unknown, stdout?: unknown, stderr?: unknown, cause?: unknown}} */ (current);
    const haystack = [details.message, details.stdout, details.stderr].map(text).join('\n');
    if (TRANSIENT_SIGNING_TEXT.some((pattern) => pattern.test(haystack))) return true;
    current = details.cause;
  }
  return false;
}

/**
 * Run one signing operation with at most `delays.length + 1` attempts. Before
 * every retry (never before the first attempt) `reset` rebuilds the
 * attempt's outputs so no retry reuses a partly written output.
 * @template T
 * @param {string} label
 * @param {() => Promise<T>} operation
 * @param {{
 *   reset?: () => Promise<void> | void,
 *   sleep?: (milliseconds: number) => Promise<void>,
 *   delays?: readonly number[],
 *   log?: (line: string) => void,
 * }} [options]
 * @returns {Promise<T>}
 */
export async function retrySigning(label, operation, options = {}) {
  const delays = options.delays ?? SIGNING_RETRY_DELAYS_MS;
  const sleep = options.sleep ?? ((milliseconds) => (
    new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds))
  ));
  const log = options.log ?? ((line) => console.warn(line));
  for (let attempt = 1; ; attempt += 1) {
    if (attempt > 1) await options.reset?.();
    try {
      return await operation();
    } catch (error) {
      const delayMs = delays[attempt - 1];
      if (delayMs === undefined || !isTransientSigningError(error)) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      log(`${label} attempt ${attempt} failed with a transient Apple timestamp or network error; retrying in ${delayMs / 1000}s: ${reason}`);
      await sleep(delayMs);
    }
  }
}

/**
 * Developer ID-sign the disk image with a secure timestamp. Before a retry
 * the disk image is deleted and recreated from the signed application.
 * @param {{
 *   run: (file: string, arguments_: string[]) => Promise<unknown>,
 *   signingIdentity: string, keychain?: string,
 *   applicationPath: string, outputPath: string,
 *   sleep?: (milliseconds: number) => Promise<void>,
 *   recreate?: (options: {applicationPath: string, outputPath: string}) => Promise<unknown>,
 *   log?: (line: string) => void,
 * }} options
 */
export async function signDiskImage(options) {
  const recreate = options.recreate ?? createMacosDmg;
  const { applicationPath, outputPath } = options;
  return retrySigning('Developer ID disk image signing', () => options.run('/usr/bin/codesign', [
    '--force',
    '--timestamp',
    '--sign',
    options.signingIdentity,
    ...(options.keychain ? ['--keychain', options.keychain] : []),
    outputPath,
  ]), {
    reset: async () => {
      await rm(outputPath, { force: true });
      await recreate({ applicationPath, outputPath });
    },
    sleep: options.sleep,
    log: options.log,
  });
}
