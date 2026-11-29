// Public-text guard (issue #173, AC20). Before PR, issue or commit text is
// published, scan it for local paths, host names and other projects' names.
// Before a push, check that no commit adds run-store data. The term list is
// built on the local machine at run time and is never written anywhere.
//
//   node ci/public-text-scan.mjs text <file>... [--term <word>]...
//   node ci/public-text-scan.mjs commits <base>..<head>
//   node ci/public-text-scan.mjs pr <number> [--issue <number>]... [--base <branch>]
//
// Linked environments' labels are listed, one per line, in the local file
// ~/.config/gatereeve/public-text-terms. A text or pr scan is refused without
// it (an empty file states there are none). Extra terms also come from
// GATEREEVE_PUBLIC_TEXT_TERMS (comma-separated), so a recorded check's
// arguments never carry them.
import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { normalizeRemote } from '../plugin-src/shared/resources/storage/run-stores.js';

const run = promisify(execFile);
// Generic, documented paths that name no local machine.
export const ALLOWED_PATHS = Object.freeze(['/usr/bin/env', '/usr/local/bin', '/bin/sh', '/bin/bash', '/dev/null']);
export const DOCUMENTED_HOME_PATHS = Object.freeze(['~/.local/share/gatereeve/run-stores']);
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

// Absolute local paths (AC20 group 1). URLs are removed first, so the path of
// a web URL is never a hit, and every other absolute path with 2 or more
// segments is, whatever characters it holds.
const URL_PATTERN = /\b(?!file:)[a-z][a-z0-9+.-]*:\/\/[^\s<>`'")\]]+/giu;
const TRAILING = /[.,;:!?)\]}>'"`]+$/u;
export function pathHits(text) {
  const hits = [];
  const FILE_URL = /\bfile:\/{0,3}[^\s)`'"<>]*/giu;
  for (const match of text.matchAll(FILE_URL)) hits.push({ group: 'local path', match: match[0], index: match.index });
  // Web URLs and file: URLs (already counted) are masked before the path scan.
  const masked = text.replace(URL_PATTERN, match => ' '.repeat(match.length)).replace(FILE_URL, match => ' '.repeat(match.length));
  // URLs are masked, so a path after ":" (a PATH list, host:/path) is a hit too.
  for (const match of masked.matchAll(/(?<![\w.~/@\\-])\/[^\s/:]+(?:\/[^\s:]*)?/gu)) {
    const value = match[0].replace(TRAILING, '');
    if (value.split('/').filter(Boolean).length < 2) continue;
    if (ALLOWED_PATHS.some(path => value === path || value.startsWith(`${path}/`))) continue;
    hits.push({ group: 'local path', match: value, index: match.index });
  }
  for (const match of masked.matchAll(/(?<![\w])~\/[^\s)`'"<>]+/gu)) {
    const value = match[0].replace(TRAILING, '');
    if (!DOCUMENTED_HOME_PATHS.some(path => value === path || value.startsWith(`${path}/`))) hits.push({ group: 'local path', match: value, index: match.index });
  }
  for (const match of masked.matchAll(/\b[A-Za-z]:[\\/][^\s)`'"<>]+/gu)) hits.push({ group: 'local path', match: match[0], index: match.index });
  return hits;
}

export function termHits(text, terms) {
  const hits = [];
  for (const { group, term } of terms) {
    if (!term || term.length < 2) continue;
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
// A folder's repository identity: its origin remote's canonical key (the
// run-store repository key: host and full path), so equal owner/repository
// names on different hosts stay different projects.
async function remoteOf(cwd) {
  try { return normalizeRemote((await run('git', ['remote', 'get-url', 'origin'], { cwd })).stdout.trim(), cwd); }
  catch { return null; }
}
// This repository's own name, from its remote (a worktree folder's name is not it).
async function ownName(cwd = process.cwd()) {
  const remote = await remoteOf(cwd);
  return remote ? remote.split('/').at(-1) : basename(cwd);
}
export const linkedTermsPath = (home = homedir()) => join(home, '.config', 'gatereeve', 'public-text-terms');
// The term list for a publication scan. It needs all 3 term groups (AC20):
// linked environments' labels exist only in the local terms file, so a scan
// without that file is refused rather than silently missing the group. An
// empty file states that there are none.
export async function publicationTerms({ home = homedir(), extra = [], cwd = process.cwd() } = {}) {
  try { await readFile(linkedTermsPath(home), 'utf8'); }
  catch { throw new Error(`No linked-environment term list at ${linkedTermsPath(home)}: write the labels of linked environments there, one per line (an empty file states there are none), then scan again`); }
  const terms = await localTerms({ home, extra, cwd });
  const groups = {};
  for (const item of terms) groups[item.group] = (groups[item.group] ?? 0) + 1;
  return { terms, groups };
}
export async function localTerms({ extra = [], own = null, home = homedir(), cwd = process.cwd() } = {}) {
  own ??= await ownName(cwd);
  const ownRemote = await remoteOf(cwd);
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
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        // Only this repository (or another clone of it) is not another
        // project: decided by remote, and by name only for a folder without one.
        const remote = await remoteOf(join(home, folder, entry.name));
        const sameRepository = remote ? remote === ownRemote : entry.name.toLowerCase() === own.toLowerCase();
        if (!sameRepository) terms.push({ group: 'other project', term: entry.name });
      }
    } catch { /* no such folder */ }
  }
  terms.push({ group: 'local path', term: home });
  // Linked machines' names and other local terms: a local file, never published,
  // one term per line (the host's linked-environment labels are kept there).
  try {
    for (const line of (await readFile(linkedTermsPath(home), 'utf8')).split('\n')) {
      const term = line.replace(/#.*$/u, '').trim();
      if (term) terms.push({ group: 'named term', term });
    }
  } catch { /* no local terms file */ }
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
      // A rename or copy record is "R100\told\tnew": its destination is checked.
      const fields = line.split('\t'), status = fields[0], path = fields.at(-1);
      if (!/^[AMRC]/u.test(status)) continue;
      const moving = /(^|\/)\.gatereeve-moving-[^/]+\//u.test(path);
      const current = /(^|\/)\.gatereeve-current\//u.test(path);
      const existingIgnore = current && path.endsWith('/.gatereeve-current/.gitignore') && status.startsWith('M');
      if (moving || (current && !existingIgnore)) hits.push({ commit, status, path });
    }
  }
  return { commits: commits.length, hits };
}

const envTerms = () => (process.env.GATEREEVE_PUBLIC_TEXT_TERMS ?? '').split(',').map(item => item.trim()).filter(Boolean);
const gh = async args => JSON.parse((await run('gh', args, { maxBuffer: 16 * 1024 * 1024 })).stdout);

// The recorded PR check (AC20): the PR is open, not a draft and based on the
// release branch; neither its diff nor 1 of its commits adds run-store data;
// and its title, body, commit messages and the named issues' bodies scan clean.
export async function checkPullRequest(number, { issues = [], base = 'main', terms = null } = {}) {
  const pr = await gh(['pr', 'view', String(number), '--json', 'state,isDraft,baseRefName,title,body,commits,headRefOid']);
  const problems = [];
  if (pr.state !== 'OPEN') problems.push(`the PR is ${pr.state}`);
  if (pr.isDraft) problems.push('the PR is a draft');
  if (pr.baseRefName !== base) problems.push(`the PR is based on ${pr.baseRefName}, not ${base}`);
  const data = await runDataCommits(`origin/${base}..${pr.headRefOid}`);
  if (data.hits.length) problems.push(`${data.hits.length} run-store file change(s) in the PR's commits`);
  let groups = null;
  if (!terms) ({ terms, groups } = await publicationTerms({ extra: envTerms() }));
  const texts = [['PR title', pr.title], ['PR body', pr.body], ...pr.commits.map((commit, index) => [`commit ${index + 1}`, `${commit.messageHeadline}\n${commit.messageBody}`])];
  for (const issue of issues) texts.push([`issue #${issue}`, (await gh(['issue', 'view', String(issue), '--json', 'body'])).body]);
  const hits = texts.flatMap(([where, text]) => scanText(text ?? '', terms).map(hit => ({ where, group: hit.group })));
  if (hits.length) problems.push(`${hits.length} public-text hit(s)`);
  return { number, state: pr.state, isDraft: pr.isDraft, base: pr.baseRefName, commits: data.commits, runDataHits: data.hits.length, scanned: texts.length, terms: terms.length, groups, hits, problems };
}

async function main(argv) {
  const [mode, ...rest] = argv;
  if (mode === 'pr') {
    const issues = [], options = {};
    for (let index = 1; index < rest.length; index++) {
      if (rest[index] === '--issue') issues.push(rest[++index]);
      else if (rest[index] === '--base') options.base = rest[++index];
    }
    const result = await checkPullRequest(rest[0], { issues, ...options });
    console.log(JSON.stringify(result, null, 2));
    return result.problems.length ? 1 : 0;
  }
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
  const { terms, groups } = await publicationTerms({ extra: [...extra, ...envTerms()] });
  let total = 0;
  for (const file of files) {
    const hits = scanText(await readFile(file, 'utf8'), terms);
    total += hits.length;
    // Hits name only their group and position, never the matched local term.
    console.log(JSON.stringify({ file: basename(file), hits: hits.map(hit => ({ group: hit.group, index: hit.index })) }));
  }
  // Counts per term group (never the terms) show every group was checked.
  console.log(JSON.stringify({ scanned: files.length, terms: terms.length, groups, hits: total }));
  return total ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
