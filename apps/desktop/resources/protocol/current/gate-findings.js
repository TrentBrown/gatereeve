// Reporting only. The acceptance check owns result selection and waiver policy.
// Preserve source identity even when a qualified result came from an equivalent tree.
import { gate, identity } from './contracts.js';
import { CODE_HEALTH, codeHealthByRepository, isWrapperReceipt } from './code-health.js';
import { DEPENDENCY_SCAN_GATE, findingId } from './dependency-scan.js';

async function source(store, ref) {
  if (!ref) return null;
  const result = await store.json(ref);
  const { candidate } = await store.json(result.input);
  return { ref, result, candidate, pins: (await store.json(candidate)).repositories };
}

function waiverRecord(decision, candidate, id) {
  if (!decision) return null;
  return { appliedByAcceptance: true, event: decision.event, subject: decision.subject, current: decision.subject === candidate.hash,
    observed: decision.observed?.[id]?.outcome ?? null, findings: decision.findings ?? null };
}

function observation(state, pin, row, proof) {
  const origin = proof?.pins.find(item => item.alias === pin.alias);
  const risk = proof?.result.gateRisk?.[row.id];
  return {
    runId: state.runId, candidate: state.candidate.hash, repository: pin.alias, head: pin.head,
    gate: row.id, risk: risk ?? gate(row.id).risk, legacyDescription: !risk,
    source: proof ? { result: proof.ref.hash, candidate: proof.candidate.hash, head: origin?.head ?? null } : null,
    gateOutcome: row.outcome, observed: row.outcome, stale: Boolean(proof && (origin?.head !== pin.head || proof.candidate.hash !== state.candidate.hash)),
    waiver: waiverRecord(row.exception, state.candidate, row.id),
  };
}

const groupId = ({ file, smell, source: rule }) => identity([file, smell, rule ?? '']);
function validFinding(item) {
  return typeof item?.file === 'string' && typeof item.smell === 'string' && typeof item.severity === 'string';
}
function healthInventory(record) {
  const inventory = record?.findings;
  if (!Array.isArray(record?.groups) || !Array.isArray(record.scope?.files)
    || !['new', 'preExisting', 'advisory'].every(key => Array.isArray(inventory?.[key]) && inventory[key].every(validFinding))) return null;
  return ['new', 'preExisting', 'advisory'].flatMap(category => inventory[category].map((item, index) => ({
    id: category + '/' + index, category, severity: item.severity, path: item.file, line: item.line ?? null,
    rule: item.smell, group: groupId(item),
  })));
}

function healthObservation(state, pin, row, proof, verdict) {
  const record = verdict?.record;
  const findings = healthInventory(record);
  const verified = verdict && isWrapperReceipt(verdict.receipt) && record?.head === pin.head;
  return { ...observation(state, pin, row, proof), observed: verdict?.outcome ?? 'UNAVAILABLE',
    receipt: verdict?.receipt.stdout?.hash ?? null, applicability: 'changed-files',
    coverage: verified && findings ? record.scope.files.length : null,
    findings: findings ?? [], fixes: [] };
}

async function healthRows(store, state, pins, row) {
  const refs = row.result ? [row.result] : [];
  if (row.result && row.outcome === 'PASS') {
    const result = await store.json(row.result);
    const retained = (await store.json(result.runner)).retainedCodeHealth;
    if (retained) refs.push(retained.verification);
  }
  const selected = await codeHealthByRepository(store, refs);
  return Promise.all(pins.map(async pin => {
    const verdict = selected.get(pin.alias);
    const proof = await source(store, verdict?.ref);
    const entry = healthObservation(state, pin, row, proof, verdict);
    if (canConfirm(entry)) entry.fixes = await confirmedHealth(store, state, pin, proof, verdict.record);
    return entry;
  }));
}

// Only compare the same rule, file and baseline under the same tooling. A
// missing file, a narrower check or an unreadable group is not a repair.
function comparable(before, after) {
  return before?.policy && before.policy === after.policy && before.mergeBase && before.mergeBase === after.mergeBase
    && before.tools && identity(before.tools) === identity(after.tools ?? null)
    && before.governed?.hashes && identity(before.governed.hashes) === identity(after.governed?.hashes ?? null);
}
function resolvedGroups(before, after) {
  const files = new Map(after.scope.files.map(file => [file.head, file.base]));
  const remaining = new Set([...after.groups, ...after.findings.new].map(groupId));
  return before.groups.filter(group => before.findings.new.some(item => groupId(item) === groupId(group)) && files.has(group.file) && !remaining.has(groupId(group))
    && before.scope.files.some(file => file.head === group.file && file.base === files.get(group.file)));
}
async function confirmedHealth(store, state, pin, proof, record) {
  const fixes = new Map();
  for (const ref of preceding(state, proof.ref)) {
    const result = await store.json(ref);
    if (result.gate !== 'verification' || result.runId !== state.runId) continue;
    const prior = (await codeHealthByRepository(store, [ref])).get(pin.alias);
    if (prior?.outcome !== 'FAIL' || !isWrapperReceipt(prior.receipt) || !comparable(prior.record, record)) continue;
    const original = await source(store, ref);
    if (!sameRepository(original, pin, prior.record.head) || !healthInventory(prior.record)) continue;
    for (const group of resolvedGroups(prior.record, record)) {
      const id = groupId(group);
      if (!fixes.has(id)) fixes.set(id, { id, path: group.file, rule: group.smell, severity: 'enforced',
        prior: { result: ref.hash, receipt: prior.receipt.stdout.hash, candidate: original.candidate.hash, head: prior.record.head } });
    }
  }
  return [...fixes.values()];
}
function preceding(state, ref) {
  const index = state.results.findIndex(item => item.hash === ref.hash);
  return index > 0 ? state.results.slice(0, index).reverse() : [];
}
function sameRepository(proof, pin, head) {
  return proof.pins.some(item => item.alias === pin.alias && item.head === head
    && item.base === pin.base && item.target === pin.target && identity(item.identity) === identity(pin.identity));
}
function canConfirm(entry) {
  return entry.observed === 'PASS' && entry.coverage !== null && !entry.stale && !entry.reusedFrom;
}

function dependencyFinding(item, category) {
  return { id: item.id ?? findingId(item.manifest, item.vulnId, item.package),
    path: item.manifest.slice(item.repository.length + 1), rule: item.vulnId, package: item.package,
    category, severity: item.severity, status: item.status ?? 'present' };
}
function coveredManifests(manifests, targets) {
  return manifests.every(item => targets.some(target => target.manifest === item.manifest && target.side === 'head' && target.status === 'ok'));
}
// Keep the aggregate verdict intact, but distinguish a different repository's
// failure from a missing local check. Unscoped failures remain a coverage gap.
function dependencyScope(scan, alias, manifests, declaration, covered) {
  const belongs = item => item.repository === alias;
  const missing = !declaration || !covered || scan.unavailable?.some(item => !item.repository || belongs(item))
    || scan.unsupported?.some(belongs);
  const failed = scan.introduced?.some(belongs);
  const applicability = declaration?.scanner === 'none' ? 'declined-by-repository'
    : missing || manifests.length || failed ? null : 'no-dependency-change';
  return { observed: missing ? 'UNAVAILABLE' : failed ? 'FAIL' : 'PASS', applicability,
    coverage: missing ? null : manifests.length };
}
function dependencyObservation(state, pin, row, proof) {
  const scan = proof?.result.dependencyScan ?? {};
  const local = items => (items ?? []).filter(item => item.repository === pin.alias);
  const manifests = local(scan.manifests);
  const declaration = local(scan.declarations)[0];
  const unsupported = local(scan.unsupported).map(item => item.ecosystem);
  const findings = [...local(scan.introduced).map(item => dependencyFinding(item, 'new')),
    ...local(scan.preExisting).map(item => dependencyFinding(item, 'preExisting'))];
  const covered = coveredManifests(manifests, local(scan.targets));
  const scope = dependencyScope(scan, pin.alias, manifests, declaration, covered);
  // A legacy result may lack the breakdown needed to localize a failure.
  if (row.outcome !== 'PASS' && !scan.introduced?.length && !scan.unavailable?.length && !scan.unsupported?.length) {
    scope.observed = row.outcome;
    scope.coverage = null;
    scope.applicability = null;
  }
  return { ...observation(state, pin, row, proof), ...scope, unsupported,
    declined: declaration?.scanner === 'none', excludedDev: declaration?.devDependencies === false && manifests.length > 0,
    incompleteBase: manifests.some(item => item.baseUnscannable),
    reusedFrom: scan.reusedFrom?.result.hash ?? null, findings, fixes: [] };
}
function freshTarget(scan, manifest, side) {
  return scan.targets?.some(target => target.manifest === manifest && target.side === side && target.status === 'ok' && target.testsConsumed === 1);
}
function confirmedBase(scan, pin) {
  return scan.preExisting.filter(item => item.repository === pin.alias && item.status === 'fixed'
    && freshTarget(scan, item.manifest, 'base') && freshTarget(scan, item.manifest, 'head'))
    .map(item => ({ ...dependencyFinding(item, 'preExisting'), prior: { head: pin.base, side: 'base' } }));
}
async function confirmedDependencies(store, state, pin, proof) {
  const scan = proof.result.dependencyScan;
  const { scans } = await store.json(proof.result.runner);
  const fixes = new Map(confirmedBase(scan, pin).map(item => [item.id, item]));
  for (const ref of preceding(state, proof.ref)) {
    const result = await store.json(ref);
    if (result.gate !== DEPENDENCY_SCAN_GATE || result.runId !== state.runId || result.outcome !== 'FAIL') continue;
    const prior = result.dependencyScan;
    if (!sameScanner(prior, scan)) continue;
    const original = await source(store, ref);
    const head = original.pins.find(item => item.alias === pin.alias)?.head;
    if (!sameRepository(original, pin, head)) continue;
    for (const item of prior.introduced.filter(item => item.repository === pin.alias)) {
      if (fixes.has(item.id) || !resolvedDependency(scan, prior, item, scans)) continue;
      fixes.set(item.id, { ...dependencyFinding(item, 'new'), status: 'fixed', prior: { result: ref.hash, candidate: original.candidate.hash, head } });
    }
  }
  return [...fixes.values()];
}
function sameScanner(prior, scan) {
  return prior?.policy && prior.policy === scan.policy && prior.tool?.version && prior.scanner?.version
    && identity([prior.tool, prior.scanner]) === identity([scan.tool ?? null, scan.scanner ?? null]);
}
function resolvedDependency(scan, prior, item, scans) {
  const manifest = scan.manifests.find(entry => entry.manifest === item.manifest);
  const previous = prior.manifests.find(entry => entry.manifest === item.manifest);
  const target = scans?.find(entry => entry.manifest === item.manifest)?.head;
  return target?.status === 'ok' && target.findings?.every(entry => entry.vulnId !== item.vulnId || entry.package !== item.package)
    && manifest && previous && manifest.includeDev === previous.includeDev && freshTarget(scan, item.manifest, 'head')
    && !scan.preExisting.some(entry => entry.manifest === item.manifest && entry.vulnId === item.vulnId && entry.package === item.package);
}

export async function gateFindings(store, state, pins, outcomes) {
  const health = outcomes.find(row => row.id === CODE_HEALTH);
  const dependency = outcomes.find(row => row.id === DEPENDENCY_SCAN_GATE);
  const rows = health ? await healthRows(store, state, pins, health) : [];
  if (dependency) {
    const proof = await source(store, dependency.result);
    for (const pin of pins) {
      const entry = dependencyObservation(state, pin, dependency, proof);
      if (canConfirm(entry) && entry.coverage > 0 && proof.result.runner) entry.fixes = await confirmedDependencies(store, state, pin, proof);
      rows.push(entry);
    }
  }
  return rows;
}
