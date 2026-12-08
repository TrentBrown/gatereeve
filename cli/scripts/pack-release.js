#!/usr/bin/env node
// Pack the CLI for a release with the tag's full version (#269).
//
//   npm run pack:release --prefix cli -- v0.1.0-rc.46 <destination>
//
// Source keeps the base version (RELEASING.md); every release artifact
// carries the tag's version. This packs normally, then repacks with only
// package.json's version changed and the release record added, and refuses
// unless the two archives otherwise match byte for byte. Warren repin orders
// packages by the record and by this file's presence: never remove or
// rename this script or `resources/package-release.json`.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const RELEASE_RECORD = 'resources/package-release.json';
const TAG = /^v((0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*))(?:-rc\.(0|[1-9]\d*))?$/u;

function refuse(message) {
  throw new Error(`pack:release refused: ${message}`);
}

// Canonical release tags only: vX.Y.Z or vX.Y.Z-rc.N, no build metadata.
export function parseTag(tag) {
  const match = TAG.exec(String(tag));
  if (!match) refuse(`${tag} is not a canonical release tag (vX.Y.Z or vX.Y.Z-rc.N)`);
  return { tag, version: tag.slice(1), baseVersion: match[1] };
}

async function git(cwd, ...args) {
  return (await run('git', ['-C', cwd, ...args], { encoding: 'utf8' })).stdout.trim();
}

async function npmPack(cwd, destination, extra = []) {
  await mkdir(destination, { recursive: true });
  let stdout;
  try {
    ({ stdout } = await run('npm', ['pack', '--json', '--pack-destination', destination, ...extra],
      { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
  } catch (error) {
    refuse(`npm pack failed in ${cwd}: ${(error.stderr || error.message).trim().split('\n').at(-1)}`);
  }
  const [result] = JSON.parse(stdout.slice(stdout.indexOf('[')));
  return join(destination, result.filename);
}

async function extract(archive, destination) {
  await mkdir(destination, { recursive: true });
  await run('tar', ['-xzf', archive, '-C', destination]);
  return join(destination, 'package');
}

async function files(root, prefix = '') {
  const found = [];
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...await files(root, path));
    else found.push(path);
  }
  return found.sort();
}

// The stamped package must be the plain one plus the record, with only
// package.json's version changed.
export async function compareArchives(plainRoot, stampedRoot, { version, record }) {
  const plain = await files(plainRoot), stamped = await files(stampedRoot);
  const expected = [...plain, RELEASE_RECORD].sort();
  if (plain.includes(RELEASE_RECORD) || expected.join('\n') !== stamped.join('\n')) {
    refuse('the stamped file list is not the plain list plus the release record');
  }
  for (const path of plain.filter(path => path !== 'package.json')) {
    const [a, b] = await Promise.all([readFile(join(plainRoot, path)), readFile(join(stampedRoot, path))]);
    if (!a.equals(b)) refuse(`${path} differs between the plain and the stamped package`);
  }
  const manifest = JSON.parse(await readFile(join(plainRoot, 'package.json'), 'utf8'));
  const stampedManifest = JSON.parse(await readFile(join(stampedRoot, 'package.json'), 'utf8'));
  if (JSON.stringify({ ...manifest, version }) !== JSON.stringify(stampedManifest)) {
    refuse('package.json differs in more than its version');
  }
  let written = null;
  try { written = JSON.parse(await readFile(join(stampedRoot, RELEASE_RECORD), 'utf8')); } catch { written = null; }
  if (JSON.stringify(written) !== JSON.stringify(record)) refuse('the release record is not the expected record');
}

// Refuse unless the tag names this checkout's HEAD and the packed sources
// (cli/ and plugin-src/, which prepack stages) are unchanged, including
// ignored files such as caches. Only cli/node_modules/ (never packed) and
// an ignored cli/resources/ may hold ignored files; the pack deletes the
// latter and the forced prepack restages it from plugin-src/.
async function checkSource(cliRoot, tag) {
  const manifest = JSON.parse(await readFile(join(cliRoot, 'package.json'), 'utf8'));
  if (manifest.version !== tag.baseVersion) {
    refuse(`${tag.tag} has base version ${tag.baseVersion}, but package.json has ${manifest.version}`);
  }
  const top = await git(cliRoot, 'rev-parse', '--show-toplevel');
  const head = await git(cliRoot, 'rev-parse', 'HEAD');
  let tagged = '';
  try { tagged = await git(cliRoot, 'rev-parse', '--verify', '--quiet', `refs/tags/${tag.tag}^{commit}`); } catch { tagged = ''; }
  if (tagged !== head) refuse(`${tag.tag} does not point at HEAD ${head}`);
  const cli = relative(await realpath(top), await realpath(cliRoot)) || '.';
  const regenerated = ['node_modules/', 'resources/'].map(dir => `!! ${cli === '.' ? '' : `${cli}/`}${dir}`);
  const changed = (await git(top, 'status', '--porcelain', '--untracked-files=all', '--ignored=matching', '--', cli, join(dirname(cli), 'plugin-src')))
    .split('\n').filter(line => line && !regenerated.some(prefix => line.startsWith(prefix))).join('\n');
  if (changed) refuse(`the source has uncommitted changes:\n${changed}`);
  const status = await git(top, 'status', '--porcelain', '--ignored=matching', '--', join(cli, 'resources'));
  return { head, staged: status.split('\n').some(line => line.startsWith(regenerated[1])), files: manifest.files ?? [] };
}

// Every directory the manifest packs must contribute files, so a skipped
// restage refuses instead of shipping a package without its resources.
async function requirePackedDirectories(root, entries) {
  const packed = await files(root);
  for (const entry of entries.filter(item => item.endsWith('/'))) {
    if (!packed.some(path => path.startsWith(entry))) refuse(`the package has no files under ${entry}`);
  }
}

export async function packRelease({ cliRoot, tag: input, destination }) {
  const tag = parseTag(input);
  const { head: sourceCommit, staged, files: packedEntries } = await checkSource(cliRoot, tag);
  // Generated, ignored resources never come from an earlier staging.
  if (staged) await rm(join(cliRoot, 'resources'), { recursive: true, force: true });
  const record = { schemaVersion: 1, tag: tag.tag, version: tag.version, sourceCommit };
  const scratch = await mkdtemp(join(await realpath(tmpdir()), 'gatereeve-pack-release-'));
  try {
    // prepack must restage even where the host's npm ignores scripts.
    const plainArchive = await npmPack(cliRoot, join(scratch, 'plain'), ['--ignore-scripts=false']);
    const stage = await extract(plainArchive, join(scratch, 'stage'));
    await requirePackedDirectories(stage, packedEntries);
    const manifest = JSON.parse(await readFile(join(stage, 'package.json'), 'utf8'));
    await writeFile(join(stage, 'package.json'), `${JSON.stringify({ ...manifest, version: tag.version }, null, 2)}\n`);
    await mkdir(join(stage, dirname(RELEASE_RECORD)), { recursive: true });
    await writeFile(join(stage, RELEASE_RECORD), `${JSON.stringify(record, null, 2)}\n`);
    const stampedArchive = await npmPack(stage, join(scratch, 'stamped'), ['--ignore-scripts']);
    await compareArchives(await extract(plainArchive, join(scratch, 'plain-files')),
      await extract(stampedArchive, join(scratch, 'stamped-files')), { version: tag.version, record });
    await mkdir(destination, { recursive: true });
    const archive = join(await realpath(destination), stampedArchive.split('/').at(-1));
    try { await copyFile(stampedArchive, archive, constants.COPYFILE_EXCL); } catch (error) {
      refuse(error.code === 'EEXIST' ? `${archive} already exists` : error.message);
    }
    const digest = `sha256:${createHash('sha256').update(await readFile(archive)).digest('hex')}`;
    return { version: tag.version, archive, digest, record };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [tag, destination] = process.argv.slice(2);
  if (!tag || !destination) {
    console.error('Usage: npm run pack:release --prefix cli -- <vX.Y.Z[-rc.N]> <destination>');
    process.exit(2);
  }
  try {
    const cliRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const result = await packRelease({ cliRoot, tag, destination: resolve(process.env.INIT_CWD ?? process.cwd(), destination) });
    console.log(`version ${result.version}\narchive ${result.archive}\ndigest ${result.digest}`);
    console.log(`host package pin ${JSON.stringify({ version: result.version, digest: result.digest })}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
