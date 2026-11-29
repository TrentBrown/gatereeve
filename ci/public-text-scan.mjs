// Public-text guard (issue #173, AC20). Before PR, issue or commit text is
// published, scan it for local paths, host names and other projects' names.
// Before a push, check that no commit adds run-store data. The term list is
// built on the local machine at run time and is never written anywhere.
//
//   node ci/public-text-scan.mjs text <file>... [--term <word>]...
//   node ci/public-text-scan.mjs commits <base>..<head>
import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const run = promisify(execFile);
// Generic, documented paths that name no local machine.
export const ALLOWED_PATHS = Object.freeze(['/usr/bin/env', '/usr/local/bin', '/bin/sh', '/bin/bash', '/dev/null']);
export const DOCUMENTED_HOME_PATHS = Object.freeze(['~/.local/share/gatereeve/run-stores']);
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

// Absolute local paths (AC20 group 1).
export function pathHits(text) {
  const hits = [];
  // A token starting with `/` and holding at least 2 segments. A `/` after a
  // word character, `:` or another `/` is inside a URL or relative path.
  for (const match of text.matchAll(/(?<![\w.~:/@-])\/(?:[\w.@%+-]+\/)+[\w.@%+-]*/gu)) {
    const value = match[0];
    if (value.split('/').filter(Boolean).length < 2) continue;
    if (ALLOWED_PATHS.some(path => value === path || value.startsWith(`${path}/`))) continue;
    hits.push({ group: 'local path', match: value, index: match.index });
  }
  for (const match of text.matchAll(/\bfile:\/\/?[^\s)`'"<>]*/giu)) hits.push({ group: 'local path', match: match[0], index: match.index });
  for (const match of text.matchAll(/(?<![\w])~\/[^\s)`'"<>]+/gu)) {
    if (!DOCUMENTED_HOME_PATHS.some(path => match[0] === path || match[0].startsWith(`${path}/`) || match[0] === `${path}/`)) hits.push({ group: 'local path', match: match[0], index: match.index });
  }
  for (const match of text.matchAll(/\b[A-Za-z]:\\[^\s)`'"<>]+/gu)) hits.push({ group: 'local path', match: match[0], index: match.index });
  return hits;
}

export function termHits(text, terms) {
  const hits = [];
  for (const { group, term } of terms) {
    if (!term || term.length < 3) continue;
    const pattern = new RegExp(`(?<![\\w-])${escape(term)}(?![\\w-])`, 'giu');
    for (const match of text.matchAll(pattern)) hits.push({ group, match: match[0], index: match.index });
  }
  return hits;
}

export function scanText(text, terms = []) {
  return [...pathHits(text), ...termHits(text, terms)].sort((a, b) => a.index - b.index);
}

// The local term list: host names (this host, SSH config hosts, named extras)
// and the names of other projects in the user's projects folder.
// This repository's own name, from its remote (a worktree folder's name is not it).
async function ownName(cwd = process.cwd()) {
  try { return basename((await run('git', ['remote', 'get-url', 'origin'], { cwd })).stdout.trim()).replace(/\.git$/iu, ''); }
  catch { return basename(cwd); }
}
export async function localTerms({ extra = [], own = null, home = homedir() } = {}) {
  own ??= await ownName();
  const terms = [];
  const host = hostname();
  terms.push({ group: 'host name', term: host }, { group: 'host name', term: host.split('.')[0] });
  try {
    const config = await readFile(join(home, '.ssh', 'config'), 'utf8');
    for (const line of config.split('\n')) {
      const match = /^\s*Host\s+(.+)$/iu.exec(line);
      if (match) for (const name of match[1].split(/\s+/u)) if (name && !/[*?!]/u.test(name)) terms.push({ group: 'host name', term: name });
    }
  } catch { /* no SSH config */ }
  for (const folder of ['projects', 'Code', 'code', 'src']) {
    try {
      for (const entry of await readdir(join(home, folder), { withFileTypes: true })) {
        if (entry.isDirectory() && !entry.name.startsWith('.') && !entry.name.toLowerCase().startsWith(own.toLowerCase())) terms.push({ group: 'other project', term: entry.name });
      }
    } catch { /* no such folder */ }
  }
  terms.push({ group: 'local path', term: home });
  for (const value of extra) terms.push({ group: 'named term', term: value });
  return terms.filter(item => item.term);
}

// Commits that add or modify run-store data (AC20): a file under
// docs/issues/*/.gatereeve-current/ other than an existing tracked .gitignore,
// or under docs/issues/*/.gatereeve-moving-*/.
export async function runDataCommits(range, { cwd = process.cwd() } = {}) {
  const commits = (await run('git', ['rev-list', '--reverse', range], { cwd })).stdout.split('\n').filter(Boolean);
  const hits = [];
  for (const commit of commits) {
    const changes = (await run('git', ['diff-tree', '--no-commit-id', '-r', '--name-status', '--root', commit], { cwd })).stdout.split('\n').filter(Boolean);
    for (const line of changes) {
      const [status, path] = line.split('\t');
      if (!/^[AMRC]/u.test(status)) continue;
      const moving = /(^|\/)\.gatereeve-moving-[^/]+\//u.test(path);
      const current = /(^|\/)\.gatereeve-current\//u.test(path);
      const existingIgnore = current && path.endsWith('/.gatereeve-current/.gitignore') && status.startsWith('M');
      if (moving || (current && !existingIgnore)) hits.push({ commit, status, path });
    }
  }
  return { commits: commits.length, hits };
}

async function main(argv) {
  const [mode, ...rest] = argv;
  if (mode === 'commits') {
    const result = await runDataCommits(rest[0]);
    console.log(JSON.stringify(result, null, 2));
    return result.hits.length ? 1 : 0;
  }
  if (mode !== 'text') throw new Error('Usage: public-text-scan.mjs text <file>... [--term <word>]... | commits <range>');
  const files = [], extra = [];
  for (let index = 0; index < rest.length; index++) {
    if (rest[index] === '--term') extra.push(rest[++index]); else files.push(rest[index]);
  }
  const terms = await localTerms({ extra });
  let total = 0;
  for (const file of files) {
    const hits = scanText(await readFile(file, 'utf8'), terms);
    total += hits.length;
    // Hits name only their group and position, never the matched local term.
    console.log(JSON.stringify({ file: basename(file), hits: hits.map(hit => ({ group: hit.group, index: hit.index })) }));
  }
  console.log(JSON.stringify({ scanned: files.length, terms: terms.length, hits: total }));
  return total ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
