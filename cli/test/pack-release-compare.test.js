import './helpers/private-scratch.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareArchives, RELEASE_RECORD } from '../scripts/pack-release.js';
import { RELEASE_RECORD as REPIN_RECORD, STAMPING_SOURCE } from '../../plugin-src/shared/resources/protocol/current/warren-repin.js';

// #269: pack:release moves a stamped archive to the destination only when it
// is the plain package plus the release record, with only the version changed.

const version = '0.1.0-rc.46';
const record = { schemaVersion: 1, tag: `v${version}`, version, sourceCommit: 'a'.repeat(40) };
const manifest = { name: '@quality-code/gatereeve', version: '0.1.0', files: ['index.js', 'resources/'] };

async function write(root, files) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
}
async function pair(t, change = () => {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'pack-compare-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const plain = { 'package.json': JSON.stringify(manifest), 'index.js': 'one\n', 'resources/data.txt': 'two\n' };
  const stamped = { ...plain, 'package.json': JSON.stringify({ ...manifest, version }, null, 2), [RELEASE_RECORD]: JSON.stringify(record) };
  change(plain, stamped);
  await write(join(root, 'plain'), plain); await write(join(root, 'stamped'), stamped);
  return [join(root, 'plain'), join(root, 'stamped')];
}

test('the plain package plus the record with only the version changed passes', async t => {
  await compareArchives(...await pair(t), { version, record });
});

test('every other difference between the plain and the stamped package refuses', async t => {
  const cases = [
    ['missing file', (_, s) => { delete s['index.js']; }, /file list/],
    ['extra file', (_, s) => { s['extra.txt'] = 'x'; }, /file list/],
    ['missing record', (_, s) => { delete s[RELEASE_RECORD]; }, /file list/],
    ['record already in the plain package', p => { p[RELEASE_RECORD] = JSON.stringify(record); }, /file list/],
    ['changed file', (_, s) => { s['resources/data.txt'] = 'changed\n'; }, /resources\/data\.txt differs/],
    ['another manifest field', (_, s) => { s['package.json'] = JSON.stringify({ ...manifest, version, private: true }); }, /package\.json differs/],
    ['manifest version not stamped', (_, s) => { s['package.json'] = JSON.stringify(manifest); }, /package\.json differs/],
    ['another record', (_, s) => { s[RELEASE_RECORD] = JSON.stringify({ ...record, sourceCommit: 'b'.repeat(40) }); }, /release record/],
    ['record that is not JSON', (_, s) => { s[RELEASE_RECORD] = '{'; }, /release record/],
  ];
  for (const [label, change, pattern] of cases) {
    await assert.rejects(compareArchives(...await pair(t, change), { version, record }), pattern, label);
  }
});

test('the stamping marker and the release record paths are fixed and packed', async t => {
  const cli = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  // Repin orders packages by these paths; renaming either breaks repin.
  assert.equal(STAMPING_SOURCE, 'scripts/pack-release.js');
  assert.equal(REPIN_RECORD, 'resources/package-release.json');
  assert.equal(RELEASE_RECORD, REPIN_RECORD);
  await access(join(cli, STAMPING_SOURCE));
  const files = JSON.parse(await readFile(join(cli, 'package.json'), 'utf8')).files;
  assert.ok(files.includes('scripts/') && files.includes('resources/'), 'scripts/ and resources/ are packed');
  assert.equal(JSON.parse(await readFile(join(cli, 'package.json'), 'utf8')).scripts['pack:release'], 'node scripts/pack-release.js');
});
