// The base-run cache: one JSON record per scoped base, kept in the repository's
// common Git directory unless GATEREEVE_CODE_HEALTH_CACHE names another.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { git } from './process.js';

export async function cacheDirectory(root, env) {
  if (env.GATEREEVE_CODE_HEALTH_CACHE) return env.GATEREEVE_CODE_HEALTH_CACHE;
  const common = (await git(root, ['rev-parse', '--git-common-dir'])).trim();
  return join(isAbsolute(common) ? common : resolve(root, common), 'gatereeve-code-health');
}

export async function cached(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null;
  }
}

export async function store(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value));
}
