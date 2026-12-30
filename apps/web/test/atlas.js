import { describe } from '../server/history.js';
const titles = [
  'Duplicate chunk',
  'Cancel ignored',
  'Overwrite a newer file',
  'Stale checkpoint',
  'Wrong byte count',
  'Missing retry limit',
  'Empty upload',
  'Expired link',
];
const lifetimes = ['NSSFRF-', '----NSF', 'NSSSSF-', '---NF--', 'NSF----', 'NSF----', 'NF-----', 'NF-----'];
const revisions = ['67ba09c', 'a31e7bc', 'fd913c2', '6f57dc6', '81b3a75', '13b4c1a', 'ce68e20'];
function record(rev, i) {
  const issues = titles.flatMap((title, k) => {
    const code = lifetimes[k][i];
    if (code === '-') return [];
    return [
      {
        key: 'id' + k,
        title,
        blocking: code !== 'F',
        text: k
          ? 'Retained reviewer observation.'
          : 'A retry after restart can append the same chunk twice. Record its identity before acknowledging it.',
        state: { N: 'New', S: 'Still open', F: 'Verified', R: 'Reopened' }[code],
        file: 'approved',
        heading: 'AC2',
      },
    ];
  });
  const lanes = ['Codex', 'Claude'].map((name, k) => {
    const items = issues.filter((item) => item.key === 'id0' || Number(item.key.slice(2)) % 2 === k);
    return { name, items, status: items.some((x) => x.blocking) ? 'FAIL' : 'PASS', trace: 'job' + i };
  });
  const checks = [
    { name: 'Build & tests', status: 'PASS' },
    {
      name: 'Code health',
      status: 'PASS',
      output:
        i === 4 ? 'Two repairs verified · extracted validator and retry handling · complexity 21 → 9' : '',
    },
    {
      name: 'Dependencies',
      rule: 'deps',
      status: i === 4 ? 'FAIL' : i === 6 ? 'Reused' : 'PASS',
      source: i === 6 ? 'r6' : null,
      output:
        i === 4
          ? 'DEMO-37 · High severity · archive 2.4.0 · new since baseline'
          : i >= 5
            ? 'Upgrade to 2.4.3 verified'
            : '',
      trace: 'job' + i,
    },
  ];
  return {
    id: 'r' + (i + 1),
    number: i + 1,
    scope: 'feature',
    minutes: [12, 16, 14, 19, 18, 15, 13][i],
    rev,
    lanes,
    checks,
  };
}
export function atlas(count = 7) {
  const records = revisions.slice(0, count).map(record);
  const data = {
    id: 'atlas',
    run: 'uploads',
    repo: 'Atlas',
    title: 'Recover interrupted uploads',
    phase: count === 7 ? 'ACCEPTING' : 'IMPLEMENTING',
    next: count === 7 ? 'PR #42 ready for human review' : 'Agent repairing the retry',
    goal: 'Independent review',
    time: '2026-12-30T10:00:00Z',
    requests: count === 7 ? [{ text: 'Review PR #42', url: 'https://github.com/example/atlas/pull/42' }] : [],
    records,
    files: [
      {
        id: 'approved',
        name: 'spec.md',
        label: 'Approved',
        hash: 'h1',
        body: '# Retry uploads\n## AC2\nDo not repeat chunks.\n\n~~~js\nconst retry = true\n~~~',
      },
      {
        id: 'work',
        name: 'spec.md',
        label: 'Working',
        hash: 'h2',
        body: '# Retry uploads\n## AC2\nStore the chunk identity.',
      },
    ],
    log: records.map((r, i) => ({
      id: 'job' + i,
      round: r.id,
      title: 'Review ' + r.rev,
      text: 'Read evidence',
      at: '10:0' + i,
    })),
    catalog: [{ name: 'Dependencies', purpose: 'Audit dependencies', status: 'Required' }],
    links: [],
    model: { edges: [], path: ['PLANNING', 'IMPLEMENTING'] },
  };
  return describe(data);
}
