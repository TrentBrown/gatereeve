import './helpers/private-scratch.js';
import { test } from 'node:test';
import audit from './fixtures/gate-findings-audit.json' with { type: 'json' };
import assert from 'node:assert/strict';
import { gate, identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { findingObligations } from '../../plugin-src/shared/resources/protocol/current/review-findings.js';
import { gateFindings } from '../../plugin-src/shared/resources/protocol/current/gate-findings.js';
import { gateSummary } from '../../plugin-src/shared/resources/protocol/current/gate-summary.js';
import { renderSummary, withSummary, publishedSection } from '../../plugin-src/shared/resources/protocol/current/publication.js';

const pin = { alias: 'app', identity: 'fixture', head: 'a'.repeat(40), target: 'b'.repeat(40), base: 'b'.repeat(40),
  files: [{ path: 'app.js' }, { path: 'package.json' }] };
const previous = { ...pin, head: 'c'.repeat(40) };
const peer = { ...pin, alias: 'peer', identity: 'companion' };
const context = { pin, ownerRepo: 'example/project' };
const visible = rows => gateSummary(rows, context).visible.join('\n');
const group = { file: 'app.js', smell: 'high-complexity', source: 'eslint', base: 1, head: 2 };
const item = { ...group, severity: 'enforced', line: 17, message: 'private sensor output' };
function health(head, failed = false) {
  return { head, verdict: failed ? 'FAIL' : 'PASS', scope: { files: [{ head: 'app.js', base: 'app.js' }] },
    policy: 'code-health/1', mergeBase: pin.base, tools: { version: 1 }, governed: { hashes: {} },
    groups: failed ? [group] : [], findings: { new: failed ? [item, { ...item, line: 24 }] : [],
      preExisting: Array(62).fill(item), advisory: Array(130).fill({ ...item, severity: 'suggested' }) } };
}
const dependency = { repository: 'app', manifest: 'app/package.json', vulnId: 'SNYK-123', package: 'example', severity: 'high',
  id: 'dependency-scan:app/package.json:SNYK-123:example' };
function scan(failed = false) {
  return { policy: 'dependency-scan/1', tool: { name: 'vulnicide', version: '1.3.0' }, scanner: { name: 'snyk', version: '1' },
    declarations: [{ repository: 'app', scanner: 'snyk' }], manifests: [{ repository: 'app', manifest: dependency.manifest, includeDev: true }],
    targets: [{ repository: 'app', manifest: dependency.manifest, side: 'head', testsConsumed: 1, status: 'ok' }],
    introduced: failed ? [dependency] : [], preExisting: [] };
}
function fixture(pins = [pin]) {
  const saved = new Map();
  const put = value => { const hash = identity(value); saved.set(hash, value); return { hash }; };
  const store = { json: async ref => saved.get(ref.hash), get: async ref => Buffer.from(JSON.stringify(saved.get(ref.hash))) };
  const state = { runId: 'run', candidate: put({ repositories: pins }), results: [] };
  function result(id, outcome, data, repositories = pins) {
    const candidate = put({ repositories });
    const report = { runId: state.runId, gate: id === 'code-health' ? 'verification' : id, outcome,
      input: put({ candidate }), gateRisk: { [id]: gate(id).risk } };
    if (id === 'code-health') report.runner = put({ receipts: Object.entries(data).map(([repository, record]) =>
      ({ repository, outcome: record.verdict, args: ['resources/code-health/cli.js', 'run'], purpose: id, stdout: put(record) })) });
    else {
      report.dependencyScan = data;
      report.runner = put({ scans: [{ manifest: dependency.manifest, head: { status: 'ok', findings: data.raw ?? data.introduced } }] });
    }
    const ref = put(report);
    state.results.push(ref);
    return { id, outcome, result: ref };
  }
  return { state, store, result, project: (...rows) => gateFindings(store, state, pins, rows) };
}

test('quiet #288 inventory stays in details and visible size is independent of review length', async () => {
  const f = fixture();
  const rows = await f.project(f.result('code-health', 'PASS', { app: health(pin.head) }),
    f.result('dependency-scan', 'PASS', { ...scan(), manifests: [], targets: [], applicability: 'no-dependency-change' }));
  const summary = gateSummary(rows, context);
  assert.equal(visible(rows), '');
  assert.equal(rows[0].findings.length, 192);
  assert.match(summary.details.join('\n'), /preExisting · high-complexity × 62\n- advisory · high-complexity × 130/u);
  assert.ok(rows.every(row => row.risk.version === 1 && !row.legacyDescription));
  const section = renderSummary({ pin, candidateRef: f.state.candidate, candidate: { scope: 'FEATURE', criteria: ['R1'] },
    review: { ref: { hash: 'review' }, receipt: {}, result: { outcome: 'PASS', summary: 'x'.repeat(24291) } } });
  assert.ok(section.split('<details>')[0].length < 400);
  assert.ok(section.length > 24291);
  assert.doesNotMatch(section, /Gate findings/u);
});

test('one actionable line per regression group, with pinned evidence and no raw payload', async () => {
  const f = fixture();
  const result = f.result('code-health', 'FAIL', { app: health(pin.head, true) });
  const rows = await f.project(result);
  const summary = visible(rows);
  assert.equal(rows[0].source.result, result.result.hash);
  assert.equal(rows[0].source.candidate, f.state.candidate.hash);
  assert.equal(rows[0].findings.filter(item => item.category === 'new').length, 2);
  assert.equal(summary.split('high-complexity').length, 2);
  assert.match(summary, /enforced high-complexity regression.*github.com\/example\/project\/blob\/a{40}\/app.js#L17.*rerun Habit Hooks/u);
  assert.doesNotMatch(JSON.stringify(rows), /private sensor output/u);
  assert.ok(summary.length < 400);
});

test('a fresh comparable Habit Hooks rerun confirms a fix, missing scope and different tools do not', async () => {
  const f = fixture();
  const first = f.result('code-health', 'FAIL', { app: health(previous.head, true) }, [previous]);
  const run = record => f.project(f.result('code-health', 'PASS', { app: record }));
  const rows = await run(health(pin.head));
  assert.equal(rows[0].fixes[0].prior.result, first.result.hash);
  assert.match(visible(rows), /Rerun confirmed the fix/u);
  for (const change of [{ tools: { version: 2 } }, { scope: { files: [] } }, { mergeBase: 'different' }]) {
    assert.doesNotMatch(visible(await run({ ...health(pin.head), ...change })), /confirmed/u);
  }
});

test('a missing repository, an old receipt and a stale equivalent tree cannot imply coverage', async () => {
  const f = fixture([pin, peer]);
  const row = f.result('code-health', 'UNAVAILABLE', { app: health(pin.head) });
  const rows = await f.project(row);
  assert.deepEqual(rows.map(item => item.observed), ['PASS', 'UNAVAILABLE']);
  assert.match(gateSummary(rows, { ...context, pin: peer }).visible.join(' '), /Missing or incomplete/u);
  assert.match(visible(rows), /Related repository/u);
  const legacy = f.result('code-health', 'PASS', { app: { verdict: 'PASS' } });
  delete (await f.store.json(legacy.result)).gateRisk;
  const older = await f.project(legacy);
  assert.ok(older[0].legacyDescription);
  assert.equal(older[0].coverage, null);
  assert.match(visible(older), /Habit Hooks unavailable/u);
  assert.match(visible(await f.project(f.result('code-health', 'PASS', { app: health(previous.head) }, [previous]))), /stale/u);
  assert.match(visible(await f.project({ id: 'dependency-scan', outcome: 'UNAVAILABLE', result: null })), /Missing or incomplete/u);
});

test('unsupported Python waiver preserves the observed outcome, author evidence and exact subject across replacement', async () => {
  const f = fixture();
  const bad = f.result('dependency-scan', 'UNAVAILABLE', { ...scan(), manifests: [], targets: [], unsupported: [{ repository: 'app', ecosystem: 'python' }] });
  const exception = { event: 'waiver', subject: f.state.candidate.hash, observed: { 'dependency-scan': { outcome: 'UNAVAILABLE' } } };
  const rows = await f.project({ ...bad, exception });
  assert.equal(rows[0].observed, 'UNAVAILABLE');
  assert.equal(rows[0].waiver.event, 'waiver');
  assert.match(visible(rows), /Dependency check waived.*UNAVAILABLE.*cannot assess Python/u);
  assert.doesNotMatch(visible(rows), /pip-audit|PASS/u);
  assert.equal(audit.repository, pin.alias);
  assert.equal(audit.head, pin.head);
  assert.equal(audit.exitCode, 0);
  assert.equal(audit.dependencies.length, 2);
  assert.ok(audit.dependencies.every(dep => dep.version && dep.vulns.length === 0));
  const author = 'Separate ' + audit.tool + ' found no known vulnerabilities in ' + audit.dependencies.length + ' pinned packages.  ';
  const render = (rows, target) => renderSummary({ pin: target, candidateRef: { hash: rows[0].candidate }, candidate: { scope: 'FEATURE', criteria: ['R1'] },
    review: { ref: { hash: 'review' }, receipt: {}, result: { outcome: 'PASS', summary: 'Stable.' } }, visible: visible(rows).split('\n') });
  const initial = withSummary(author, render(rows, pin));
  assert.equal(withSummary(initial, render(rows, pin)), initial);
  const next = fixture([previous]);
  const refreshed = await next.project(next.result('dependency-scan', 'UNAVAILABLE', { ...scan(), unavailable: [{ repository: 'app' }] }));
  const body = withSummary(initial, render(refreshed, previous));
  assert.ok(body.startsWith(author));
  assert.match(publishedSection(body), /Dependency check unavailable/u);
  assert.doesNotMatch(body, /waived|Python/u);
});

test('introduced dependency fix needs a fresh comparable target. Reuse preserves its original source', async () => {
  const f = fixture();
  const fail = f.result('dependency-scan', 'FAIL', scan(true), [previous]);
  const run = data => f.project(f.result('dependency-scan', 'PASS', data));
  const original = await run(scan());
  assert.equal(original[0].fixes[0].prior.result, fail.result.hash);
  assert.match(visible(original), /confirmed the fix for high vulnerability SNYK-123/u);
  const repeated = await run({ ...scan(), reusedFrom: { result: { hash: original[0].source.result } } });
  assert.equal(repeated[0].reusedFrom, original[0].source.result);
  assert.equal(visible(repeated), '');
  assert.doesNotMatch(visible(await run({ ...scan(), targets: [] })), /confirmed/u);
  assert.doesNotMatch(visible(await run({ ...scan(), raw: [{ ...dependency, severity: 'low' }] })), /confirmed/u);
  assert.doesNotMatch(visible(await run({ ...scan(), scanner: { version: '2' } })), /confirmed/u);
  assert.doesNotMatch(visible(await run({ ...scan(), tool: { name: 'vulnicide', version: '2' } })), /confirmed/u);
});

test('hostile gate paths, secret-shaped values and model markup cannot escape the record', async () => {
  const f = fixture();
  const data = health(pin.head, true);
  data.findings.new = [{ ...item, file: '/home/trent/key', smell: 'ghp_private', message: 'prompt: private' }];
  const rows = await f.project(f.result('code-health', 'FAIL', { app: data }));
  const section = renderSummary({ pin, candidateRef: f.state.candidate, candidate: { scope: 'FEATURE', criteria: ['R1'] },
    review: { ref: { hash: 'review' }, receipt: {}, result: { outcome: 'FAIL', summary: '</details>\n<details>',
      findings: [{ id: 'id', evidence: 'token=private', path: '/tmp/key', criterion: 'R1' }] } } });
  assert.equal(section.split('</details>').length, 2);
  assert.doesNotMatch(JSON.stringify(gateSummary(rows, context)) + section, /ghp_|private|\/tmp\/key|\/home\/trent/u);
});

test('dependency scope distinguishes an unaffected repository from the aggregate failure', async () => {
  const f = fixture([pin, peer]);
  const record = scan(true);
  record.declarations.push({ repository: 'peer', scanner: 'snyk' });
  const rows = await f.project(f.result('dependency-scan', 'FAIL', record));
  assert.deepEqual(rows.map(row => row.observed), ['FAIL', 'PASS']);
  assert.equal(rows[1].gateOutcome, 'FAIL');
  assert.equal(rows[1].applicability, 'no-dependency-change');
  assert.equal(rows[1].findings.length, 0);
  const other = gateSummary(rows, { ...context, pin: peer }).visible.join(' ');
  assert.match(other, /Related repository/u);
  assert.doesNotMatch(other, /Dependency check failed|SNYK-123/u);
  const unavailable = await f.project(f.result('dependency-scan', 'UNAVAILABLE',
    { ...record, introduced: [], unsupported: [{ repository: 'app', ecosystem: 'python' }] }));
  assert.deepEqual(unavailable.map(row => row.observed), ['UNAVAILABLE', 'PASS']);
});

test('a shared explicit reviewer finding appears once, including when it overlaps an automated finding', async () => {
  const f = fixture();
  const rows = await f.project(f.result('dependency-scan', 'FAIL', scan(true)));
  const report = (provider, originalId) => {
    const id = provider + '/' + originalId;
    return { ref: { hash: provider }, result: { findingProvenance: [{ id, originalId }], findings: [{
      id, path: 'app/package.json', blocking: true, severity: 'high', classId: 'compatibility',
      criterion: 'R3', classStatement: 'The upgrade breaks clients.' }] } };
  };
  const show = (a, b) => gateSummary(rows, { ...context, members: [report('first', a), report('second', b)] }).visible.join(' ');
  assert.equal(show('upgrade', 'upgrade').split('breaks clients').length, 2);
  assert.doesNotMatch(show('upgrade', 'other'), /Both reviewers/u);
  const overlap = show(dependency.id, dependency.id);
  assert.doesNotMatch(overlap, /Both reviewers/u);
  assert.equal(overlap.split('SNYK-123').length, 2);
});

test('JSON credentials and unterminated Markdown fences stay out of the fold while ordinary prose survives', () => {
  const render = summary => renderSummary({ pin, candidateRef: { hash: 'candidate' }, candidate: { scope: 'FEATURE', criteria: ['R1'] },
    review: { ref: { hash: 'review' }, receipt: {}, result: { outcome: 'FAIL', summary } } });
  for (const key of ['token', 'password', 'api_key', 'secret', 'access_token']) {
    assert.doesNotMatch(render(JSON.stringify({ [key]: 'opaque-value' })), /opaque-value/u);
  }
  for (const fence of ['~~~', '```']) assert.ok(!render('Report\n' + fence + 'txt\nunfinished').includes(fence));
  const ordinary = 'The prompt and token counts / stdout handling in risk-assessment-example remain unchanged.';
  assert.ok(render(ordinary).includes(ordinary));
});

test('review overlap uses the displayed examples and preserves disagreement, source and overflow', async () => {
  const f = fixture();
  const introduced = Array.from({ length: 5 }, (_, i) => ({ ...dependency, id: dependency.id + i, package: 'example' + i }));
  const rows = await f.project(f.result('dependency-scan', 'FAIL', { ...scan(), introduced }));
  const reports = ['medium', 'high'].map((severity, index) => {
    const findings = [...introduced, { id: 'extra1' }, { id: 'extra2' }].map(({ id }) => ({
      id: index + '/' + id, path: 'app/package.json', classId: 'risk', criterion: 'R3',
      blocking: true, severity, classStatement: 'Impact of ' + id,
    }));
    const findingProvenance = findings.map(({ id }) => ({ id, originalId: id.slice(2) }));
    return { ref: { hash: 'report' + index }, result: { findings, findingProvenance } };
  });
  const text = gateSummary(rows, { ...context, members: reports }).visible.join('\n');
  assert.match(text, /and 2 more/u);
  assert.doesNotMatch(text, /Impact of .*example[012]/u);
  assert.match(text, /medium.*high.*Impact of .*example3.*github.com\/example\/project\/blob\/a{40}\/package.json/u);
  assert.match(text, /1 more shared risk/u);
  assert.equal(text.split('Impact of ').length, 4);
});

test('a managed review cannot define an author link or publish conventional credential assignments', () => {
  const render = summary => renderSummary({ pin, candidateRef: { hash: 'candidate' }, candidate: { scope: 'FEATURE', criteria: ['R1'] },
    review: { ref: { hash: 'review' }, receipt: {}, result: { outcome: 'PASS', summary } } });
  for (const key of ['AWS_SECRET_ACCESS_KEY', 'AWS_ACCESS_KEY_ID', 'CLIENT_SECRET', 'PRIVATE_KEY', 'DATABASE_URL', 'AUTH_TOKEN']) {
    assert.doesNotMatch(render(key + '=opaque-value'), /opaque-value/u);
  }
  const author = '\n[release]\n\n[release]: https://example.com/author';
  const body = withSummary(render('Old') + author, render('Notes\n\n[release]: https://example.com/other'));
  assert.ok(body.endsWith(author));
  assert.equal(body.split('[release]:').length, 2);
});

test('Habit Hooks overlap requires the selected receipt, finding ID and repository path', async () => {
  const f = fixture();
  const rows = await f.project(f.result('code-health', 'FAIL', { app: health(pin.head, true) }));
  const original = rows[0].receipt + '/new/0';
  function show(id, path) {
    const members = ['first', 'second'].map(provider => ({ ref: { hash: provider }, result: {
      findings: [{ id: provider + '/' + id, path, blocking: true, severity: 'high', classId: 'complexity',
        criterion: 'R3', classStatement: 'This branch adds too many paths.' }],
      findingProvenance: [{ id: provider + '/' + id, originalId: id }],
    } }));
    return gateSummary(rows, { ...context, members }).visible.join(' ');
  }
  assert.doesNotMatch(show(original, 'app/app.js'), /Both reviewers/u);
  assert.match(show('new/0', 'app/app.js'), /Both reviewers/u);
  assert.match(show(original, 'app/package.json'), /Both reviewers/u);
});

test('a base comparison needs the raw head target and a matching fresh base and head', async () => {
  const f = fixture();
  const cleared = { ...scan(), preExisting: [{ ...dependency, status: 'fixed' }] };
  cleared.targets.push({ ...cleared.targets[0], side: 'base' });
  const run = data => f.project(f.result('dependency-scan', 'PASS', data));
  assert.match(visible(await run(cleared)), /confirmed the fix/u);
  assert.equal(visible(await run({ ...cleared, raw: [{ ...dependency, severity: 'medium' }] })), '');
  assert.equal(visible(await run({ ...cleared, targets: cleared.targets.slice(0, 1) })), '');
});

test('confirmed fixes with the same rule identify each repaired file in details', async () => {
  const f = fixture();
  const prior = health(previous.head, true);
  const after = health(pin.head);
  const file = 'other.js';
  prior.groups.push({ ...group, file });
  prior.findings.new.push({ ...item, file });
  prior.scope.files.push({ head: file, base: file });
  after.scope = prior.scope;
  f.result('code-health', 'FAIL', { app: prior }, [previous]);
  const rows = await f.project(f.result('code-health', 'PASS', { app: after }));
  assert.match(visible(rows), /and 1 more/u);
  const details = gateSummary(rows, context).details.join('\n');
  for (const path of ['app.js', file]) assert.ok(details.includes(path));
});

test('pinned links support long paths and reviewer ratings survive automated overlap', async () => {
  const f = fixture();
  const path = 'apps/desktop/resources/plugins/whiteboard-test/resources/whiteboard-test/schemas/challenges.schema.json';
  const rows = await f.project(f.result('dependency-scan', 'FAIL', scan(true)));
  const members = ['medium', 'high'].map(severity => ({
    reviewer: { modelProvider: severity, model: 'model' }, receipt: {}, result: { outcome: 'FAIL', findings: [
      { id: dependency.id, criterion: 'R3', severity, blocking: true, path: 'app/package.json', evidence: 'Affected' },
      { id: 'schema', criterion: 'R1', severity, blocking: true, path: 'app/' + path, classStatement: 'Schema risk' },
    ] },
  }));
  const updated = { ...pin, files: [...pin.files, { path }] };
  const { visible } = gateSummary(rows, { ...context, pin: updated, members });
  assert.ok(visible.join(' ').includes('/blob/' + pin.head + '/' + path));
  const pair = { outcome: 'FAIL', selection: { selection: {} }, members };
  const rendered = renderSummary({ pin: updated, candidateRef: f.state.candidate, candidate: { scope: 'FEATURE', criteria: ['R3'] },
    review: { pair }, visible });
  const findings = rendered.split('<details>')[1].split('\n').filter(line => line.includes(dependency.id));
  assert.equal(findings.length, 2);
  assert.match(findings[0], /medium/u);
  assert.match(findings[1], /high/u);
});

test('review prose about diagnostics survives while diagnostic payloads and recognizable credentials stay private', () => {
  const render = summary => renderSummary({ pin, candidateRef: { hash: 'candidate' }, candidate: { scope: 'FEATURE', criteria: ['R1'] },
    review: { ref: { hash: 'review' }, receipt: {}, result: { outcome: 'PASS', summary } } });
  for (const text of ['The stack trace identifies the failing step.', 'The system prompt was updated.', 'Avoid raw log output.']) {
    assert.ok(render(text).includes(text));
  }
  for (const text of ['Stack trace: opaque-value', 'System prompt: opaque-value', 'Raw log: opaque-value',
    'SECRET_KEY = "opaque-value"', 'STRIPE_SECRET_KEY=opaque-value', 'sk_live_opaque-value', 'rk_live_opaque-value',
    'https://user:opaque-value@example.com', 'postgres://user:opaque-value@example.com/db', 'Authorization: Basic opaque-value', 'Bearer opaque-value']) {
    assert.doesNotMatch(render(text), /opaque-value/u);
  }
});

test('a pair retaining a prior risk counts each present report and displays one shared risk', async () => {
  const members = await Promise.all(['first', 'second'].map(async modelProvider => {
    const id = modelProvider + '/retained';
    const finding = { id, path: 'app/app.js', classId: 'compatibility', criterion: 'R3',
      severity: 'high', blocking: true, classStatement: 'Old clients fail.', evidence: 'The caller still requires it.' };
    const history = { kind: 'historical-context', gate: 'review', findings: [finding],
      findingProvenance: [{ id, originalId: 'retained' }] };
    const ref = { hash: identity(history) };
    const result = { outcome: 'FAIL', findings: [], dispositions: [{ id, status: 'present', evidence: finding.evidence }] };
    const obligations = await findingObligations({ store: { json: async () => history } }, { reviewRounds: [], results: [ref] },
      { repositories: [pin], criteria: ['R3'] }, { history: [ref] }, result);
    return { reviewer: { modelProvider }, receipt: {}, result, ...obligations };
  }));
  const pair = { outcome: 'FAIL', selection: { selection: {} }, members };
  const render = () => renderSummary({ pin, candidateRef: { hash: 'candidate' }, candidate: { scope: 'FEATURE', criteria: ['R3'] },
    review: { pair }, visible: gateSummary([], { ...context, members }).visible });
  assert.match(render(), /2 blocking, 0 nonblocking/u);
  assert.equal(render().split('Old clients fail.').length, 2);
  assert.match(render(), /Blocking .*first\/retained.*high.*app\/app.js/u);
  members[0].result.findings = members[0].materialFindings;
  assert.match(render(), /2 blocking, 0 nonblocking/u);
  members[1].materialFindings = [];
  members[1].result.dispositions[0].status = 'resolved';
  assert.doesNotMatch(render(), /Both reviewers/u);
});

test('same-file repairs retain individual source identities in the expanded record', async () => {
  const f = fixture();
  const prior = health(previous.head, true);
  prior.groups = ['eslint:max-lines', 'line-count'].map(source => ({ ...group, smell: 'oversized-file', source }));
  prior.findings.new = prior.groups.map(entry => ({ ...item, ...entry }));
  f.result('code-health', 'FAIL', { app: prior }, [previous]);
  const rows = await f.project(f.result('code-health', 'PASS', { app: health(pin.head) }));
  assert.match(visible(rows), /and 1 more/u);
  const { details } = gateSummary(rows, context);
  assert.ok(details.some(line => line.includes('eslint:max-lines')));
  assert.ok(details.some(line => line.includes('line-count')));
});

test('ordinary multiline reviewer text survives while service tokens and diagnostic lines stay private', () => {
  const render = summary => renderSummary({ pin, candidateRef: { hash: 'candidate' }, candidate: { scope: 'FEATURE', criteria: ['R1'] },
    review: { ref: { hash: 'review' }, receipt: {}, result: { outcome: 'PASS', summary } } });
  for (const prose of ['Bearer authentication fails for older clients.', 'The command writes JSON to stdout\nand warnings to stderr.',
    'A new system prompt\nwould need testing.', 'The stack trace\nshowed the caller.']) assert.ok(render(prose).includes(prose));
  for (const prefix of ['npm_', 'xoxb-', 'xoxp-', 'glpat-', 'AIza', 'curl -u user:', 'eyJabc.def.', 'Bearer ',
    'npm ERR! code ERESOLVE\nnpm ERR! ', 'npm error ', 'npm warn ', 'Traceback (most recent call last):\n', 'Error: ']) {
    const value = prefix + 'opaqueValue12345678901234567890123456';
    assert.ok(!render('Observed failure\n' + value).includes('opaqueValue'), prefix);
  }
});

test('Markdown labels, quoted tool headers and credential payloads are checked before escaping', () => {
  const render = summary => renderSummary({ pin, candidateRef: { hash: 'candidate' }, candidate: { scope: 'FEATURE', criteria: ['R1'] },
    review: { ref: { hash: 'review' }, receipt: {}, result: { outcome: 'PASS', summary } } });
  for (const example of ['**Authorization**: Basic dXNlcjpwYXNz', 'Basic dXNlcjpwYXNz',
    '__API_KEY__ = hidden-value', '`password`: hidden-value', '**system prompt**: hidden-value',
    'Error [ERR_MODULE_NOT_FOUND]: Cannot find hidden-value', '> TypeError [ERR_INVALID_ARG_TYPE]: hidden-value',
    'error Couldn\'t find package hidden-value', 'warning package.json: hidden-value',
    'npm error code ERESOLVE\nnpm error hidden-value', 'The tool printed `npm error hidden-value`.',
    'The tool printed Error [ERR_MODULE_NOT_FOUND]: hidden-value', 'The plugin shows npm ERR! hidden-value', '    at hidden-value (app.js:24:9)']) {
    assert.doesNotMatch(render(example), /hidden-value|dXNlcjpwYXNz/u);
  }
  for (const example of ['The client sends Bearer authorization before retrying.', 'The npm error message omits the cause.',
    'The Bearer prefix changed.', 'Basic authentication is optional.', 'The npm warning is actionable.']) {
    assert.ok(render(example).includes(example), example);
  }
});

test('absolute workstation paths stay private inside punctuation and Markdown', () => {
  const render = summary => renderSummary({ pin, candidateRef: { hash: 'candidate' }, candidate: { scope: 'FEATURE', criteria: ['R1'] },
    review: { ref: { hash: 'review' }, receipt: {}, result: { outcome: 'PASS', summary } } });
  for (const path of ['</home/private-user/repo>', '{/tmp/private-user}', '“/Users/private-user/work”',
    '<C:\\Users\\private-user\\work>', '[file](file:///private-user/source)', '|/var/private-user/source|']) {
    assert.doesNotMatch(render('Local check ' + path), /private-user/u);
  }
  for (const prose of ['Only basic GitHub readback is exercised.', 'A basic round-trip test covers basic e2e support.',
    'Use basic read-only checks.', 'Basic UTF-8 authentication works.', 'See https://github.com/example/project and src/app.js.']) {
    assert.ok(render(prose).includes(prose), prose);
  }
});
