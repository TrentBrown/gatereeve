import { readSafe } from '../../../plugin-src/shared/resources/protocol/current/store.js';
import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';

import { json, safe, readable } from './evidence.js';
const hash = (bytes) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');

async function workingFiles(core, files, add) {
  for (const name of [
    'brief',
    'interview',
    'design',
    'spec',
    'plan',
    'issues',
    'tracker',
    'decisions',
    'scratchpad',
  ]) {
    const path = name + '.md';
    try {
      const abs = join(core.context.featureHome, path);
      if ((await realpath(abs)) !== abs || (await lstat(abs)).nlink !== 1) throw Error();
      const bytes = await readSafe(core.context.featureHome, path);
      const ref = { hash: hash(bytes) };
      const last = files.find((x) => x.name === path);
      add(
        path,
        'Working',
        ref,
        bytes,
        last && last.hash !== ref.hash ? 'Changed since ' + last.label : undefined,
      );
    } catch (e) {
      if (e.code !== 'ENOENT' && files.some((x) => x.name === path))
        add(path, 'Working', { hash: 'unavailable' }, null);
    }
  }
}
export async function documents(core, s, live) {
  const files = [];
  const add = collector(files);
  for (const d of s.decisions.toReversed()) {
    for (const [name, ref] of Object.entries(approvals(d))) {
      if (!ref?.hash || !name.endsWith('.md')) continue;
      const bytes = await core.store.get(ref).catch(() => null);
      add(name, d.kind, ref, bytes, safe(d.reason));
    }
  }
  for (const { candidate, round } of s.boundaryReviewHistory) {
    const source = await json(core.store, candidate);
    for (const [name, ref] of Object.entries(source?.requirements || {})) {
      if (!ref?.hash || !name.endsWith('.md')) continue;
      const bytes = await core.store.get(ref).catch(() => null);
      add(name, 'Reviewed', ref, bytes).rounds.push(round);
    }
  }

  await reviewDocuments(core, s, add);
  if (live) await workingFiles(core, files, add);
  return files;
}

function approvals(d) {
  return { ...d.documents, 'interview.md': d.interview || d.documents?.['interview.md'] };
}
function collector(files) {
  const add = (name, label, ref, bytes, decision) => {
    const id = name + '-' + (label === 'Working' ? 'working' : ref.hash.slice(7));
    const prev = files.find((x) => x.id === id);
    if (prev) {
      if (!prev.labels.includes(label)) prev.labels.push(label);
      return prev;
    }
    const body =
      bytes && hash(bytes) === ref.hash && bytes.length <= 1024 * 1024
        ? readable(bytes.toString('utf8'))
        : null;
    const row = { id, name, label, labels: [label], hash: ref.hash, body, decision, rounds: [] };
    files.push(row);
    return row;
  };
  return add;
}

async function reviewDocuments(core, s, add) {
  const supported = new Set(['plan.md', 'issues.md', 'tracker.md', 'scratchpad.md', 'decisions.md']);
  for (const job of Object.values(s.jobs)) {
    if (!job.gates.includes('review')) continue;
    const input = await json(core.store, job.input);
    for (const ref of input?.support || []) {
      if (!supported.has(ref.path)) continue;
      const bytes = await core.store.get(ref).catch(() => null);
      const file = add(ref.path, 'Review input', ref, bytes);
      if (!file.rounds.includes(input.reviewRound)) file.rounds.push(input.reviewRound);
    }
  }
}
