// Only a fresh target with comparable scanner, adapter and coverage can
// establish that an earlier dependency finding is absent.
import { identity } from './contracts.js';
import { findingId } from './dependency-scan.js';

export function dependencyFinding(item, category) {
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
export function dependencyObservation(pin, row, proof) {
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
  return { ...scope, unsupported,
    declined: declaration?.scanner === 'none', excludedDev: declaration?.devDependencies === false && manifests.length > 0,
    incompleteBase: manifests.some(item => item.baseUnscannable),
    reusedFrom: scan.reusedFrom?.result.hash ?? null, findings, fixes: [] };
}
function freshTarget(scan, manifest, side) {
  return scan.targets?.some(target => target.manifest === manifest && target.side === side && target.status === 'ok' && target.testsConsumed === 1);
}
function absentAtHead(scans, item) {
  const target = scans?.find(entry => entry.manifest === item.manifest)?.head;
  return target?.status === 'ok' && target.findings?.every(entry => entry.vulnId !== item.vulnId || entry.package !== item.package);
}
export function confirmedBase(scan, pin, scans) {
  return scan.preExisting.filter(item => item.repository === pin.alias && item.status === 'fixed' && absentAtHead(scans, item)
    && freshTarget(scan, item.manifest, 'base') && freshTarget(scan, item.manifest, 'head'))
    .map(item => ({ ...dependencyFinding(item, 'preExisting'), prior: { head: pin.base, side: 'base' } }));
}
export function sameScanner(prior, scan) {
  return prior?.policy && prior.policy === scan.policy && prior.tool?.version && prior.scanner?.version
    && identity([prior.tool, prior.scanner]) === identity([scan.tool ?? null, scan.scanner ?? null]);
}
export function resolvedDependency(scan, prior, item, scans) {
  const manifest = scan.manifests.find(entry => entry.manifest === item.manifest);
  const previous = prior.manifests.find(entry => entry.manifest === item.manifest);
  return absentAtHead(scans, item) && manifest && previous && manifest.includeDev === previous.includeDev && freshTarget(scan, item.manifest, 'head')
    && !scan.preExisting.some(entry => entry.manifest === item.manifest && entry.vulnId === item.vulnId && entry.package === item.package);
}
