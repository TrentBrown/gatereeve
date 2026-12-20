import { identity } from './contracts.js';
import { compactDependencyScan, DEPENDENCY_SCAN_GATE as scanId } from './dependency-scan.js';

export function dependencyTool(scan) {
  const node = scan.tool && scan.scanner && !scan.scanner.includes('unknown');
  return { node:node ? identity([scan.tool,scan.scanner]) : null,
    python:scan.python?.version ? identity(scan.python) : null };
}

export function scopedScanOutcome(local) {
  if (local.unavailable.length || local.unsupported.length) return 'UNAVAILABLE';
  return local.introduced.length ? 'FAIL' : 'PASS';
}

// Scope both the concise report and the legacy detail before rendering.
export function scopedScan(report,alias,single) {
  const original = report?.result?.dependencyScan;
  if (single || !original) return report;
  const local = { ...original };
  for (const key of ['introduced','preExisting','declarations','manifests','targets','skipped','unsupported','unavailable'])
    local[key] = (original[key] ?? []).filter(item => !item.repository || item.repository === alias);
  local.testsConsumed = local.targets.reduce((total,x) => total+x.testsConsumed,0);
  if (!local.manifests.some(x => x.ecosystem === 'python' || x.manifest.endsWith('pyproject.toml'))) local.python = null;
  local.outcome = scopedScanOutcome(local);
  if (!local.manifests.length && local.outcome === 'PASS') local.applicability =
    local.declarations.some(d => d.scanner === 'none') ? 'declined-by-repository' : 'no-dependency-change';
  const scan = compactDependencyScan(local);
  return { ...report, scan, result:{ ...report.result, dependencyScan:local } };
}

function isolatedFailure(input,runner,alias) {
  // Receipts are retained even when generated output or postflight fails.
  // Only isolate an actual hosted failure or completed sibling execution.
  const hosted = input.configuration.validation?.kind === 'ci' && runner.hostedFailure === true;
  const sibling = runner.environmentCheck === 'unchanged' && runner.receipts.some(item =>
    item.repository && item.repository !== alias && item.outcome !== 'PASS');
  return hosted || sibling;
}

// A hosted run qualifies delivery. Only local command outcomes from it
// apply to review effort, including when hosted coverage is incomplete.
export async function localVerification(store,row,alias) {
  if (row.id !== 'verification' || !row.result || row.outcome === 'PASS') return row;
  const result = await store.json(row.result);
  if (!result.runner || !result.input) return row;
  const input = await store.json(result.input);
  const runner = await store.json(result.runner);
  return isolatedLocalPass(input,runner,alias) ? { ...row, outcome:'PASS' } : row;
}

export function isolatedLocalPass(input,runner,alias) {
  if (!input.configuration?.checks || !isolatedFailure(input,runner,alias)) return false;
  const own = item => !item.repository || item.repository === alias;
  const local = runner.receipts.filter(own);
  const expected = (input.configuration.checks ?? []).filter(own);
  // A focused alternative run can omit this repository entirely. An
  // expected check without a receipt is still missing, even on a sibling failure.
  if (!local.length) return !expected.length;
  return local.length >= expected.length && local.every(r => r.outcome === 'PASS');
}

const localFinding = (target,f) => !target.candidate.repositories.some(p =>
  p.alias !== target.pin.alias && f.path?.startsWith(p.alias+'/'));

export function reviewFindings(target) {
  const items = new Map();
  for (const member of target.review.pair.members) {
    for (const finding of [...(member.result.findings ?? []),...(member.materialFindings ?? [])])
      if (localFinding(target,finding)) items.set(finding.id,finding);
  }
  return [...items.values()];
}

// Keep operational failure, missing reviewers and unscoped concerns global.
// A complete failure explained solely by another repository stays there.
function sameRound(target,member) {
  if (!member.qualification) return true;
  if (!member.qualification.startsWith('Newer blocking review requires')) return false;
  const {members} = target.review.pair;
  const last = target.state?.boundaryReviewHistory?.at(-1);
  const refs = last?.outcomes.flatMap(row => row.results ?? []) ?? [];
  return refs.length === 2 && members.every(m => m.ref && refs.some(ref => ref.hash === m.ref.hash));
}

// An opaque or missing claim could concern any repository. A concrete check
// replacement concerns both the original command and the proposed substitute.
function siblingClaim(target,claim) {
  const other = alias => alias && alias !== target.pin.alias &&
    target.candidate.repositories.some(pin => pin.alias === alias);
  return claim?.kind === 'check-replacement' && other(claim.replaces?.repository) && other(claim.replacement?.repository);
}

async function localRejection(store,target) {
  for (const {result} of target.review.pair.members) {
    const failed = (result.coverageDecisions ?? []).filter(row => row.outcome !== 'PASS');
    if (!failed.length) continue;
    try {
      const {coverageClaims} = await store.json(result.input);
      if (failed.some(row => !siblingClaim(target,coverageClaims?.find(claim => claim.id === row.id)))) return true;
    } catch { return true; }
  }
  return false;
}

function reviewedScope(member,target) {
  const { coverage, outcome, mandateAssessment } = member.result;
  return sameRound(target,member) && !member.incompleteDelta && !member.unreconciledFindings?.length &&
    coverage?.complete === true && coverage.limitations?.length === 0 &&
    outcome !== 'UNAVAILABLE' && mandateAssessment?.outcome !== 'FAIL';
}

function siblingOnly(target) {
  const {pair} = target.review;
  const failures = pair.members.filter(m => (m.outcome ?? m.result.outcome) === 'FAIL');
  return pair.outcome === 'FAIL' && failures.length > 0 &&
    pair.members.every(m => reviewedScope(m,target)) &&
    failures.every(m => m.materialFindings?.length && m.materialFindings.every(f => !localFinding(target,f)));
}

async function scopedReview(store,row,target) {
  const rejectedCoverage = await localRejection(store,target);
  const isolated = !rejectedCoverage && siblingOnly(target);
  const scoped = { ...row, rejectedCoverage, outcome:isolated ? 'PASS' : row.outcome };
  if (!row.exception?.findings || target.candidate.repositories.length === 1) return scoped;
  const relevant = new Set(reviewFindings(target).map(f=>f.id));
  const findings = row.exception.findings.filter(id => relevant.has(id));
  return { ...scoped,exception:findings.length ? { ...row.exception,findings } : null };
}

export async function scopedOutcomes(store,target,outcomes) {
  const rows = [];
  for (const row of outcomes) {
    if (row.id === 'review') rows.push(await scopedReview(store,row,target));
    else if (row.id === scanId && row.exception?.findings && target.candidate.repositories.length > 1 && target.dependencyScan?.scan?.introduced) {
      const ids = target.dependencyScan.scan.introduced.filter(item => !item.repository || item.repository === target.pin.alias).map(item => item.id);
      const findings = row.exception.findings.filter(id => ids.includes(id));
      rows.push({ ...row, exception:findings.length ? { ...row.exception,findings } : null });
    } else rows.push(await localVerification(store,row,target.pin.alias));
  }
  return rows;
}

export function outstanding(row,alias) {
  return row.repository === alias && row.finding.severity !== 'low' && !row.origin.preExisting && row.status !== 'fixed';
}

// A retained follow-up may be another view of a current finding. Match
// both the original ID and a report that raised it, never the prose alone.
export function summaryFindings(target) {
  const findings = reviewFindings(target).map(item => ({...item}));
  const current = new Set(target.review.pair.members.map(member => member.ref?.hash).filter(Boolean));
  const material = [];
  for (const row of target.followUps.records ?? []) {
    if (!outstanding(row,target.pin.alias)) continue;
    const id = row.origin.findingId;
    const raised = (row.reports ?? [row.origin.result]).some(hash => current.has(hash));
    const item = raised && id && findings.find(f => f.id === id && f.severity !== 'low');
    if (item) item.followUp = row.status;
    else material.push(row.id+' · '+(row.finding.failureScenario ?? row.finding.class ?? row.status));
  }
  return {findings,material,followUpIds:(target.followUps.records ?? []).map(row => row.id)};
}

function reviewLimitations(target,reasons,row) {
  const { pin,review,followUps } = target;
  const rejected = row?.rejectedCoverage ?? review.pair.members.some(m =>
    m.result.coverageDecisions?.some(item => item.outcome !== 'PASS'));
  if (rejected) reasons.push('Replacement coverage rejected');
  if (review.pair.outcome !== 'PASS' && !siblingOnly(target)) reasons.push('Review did not pass');
  for (const f of reviewFindings(target))
    if (f.severity !== 'low') reasons.push('Outstanding '+f.severity+' finding');
  for (const row of followUps?.records ?? []) {
    if (outstanding(row,pin.alias))
      reasons.push('Outstanding follow-up');
  }
}

function coverageGap(row,alias) {
  if (row.localCoverageGaps) return row.localCoverageGaps.includes(alias);
  // Older outcomes only identify individual checks when CI superseded them.
  return row.coverageIncomplete || row.supersededCoverage?.checks.some(item => !item.repository || item.repository === alias);
}

export function limitations(target,outcomes,gates) {
  const reasons = [];
  for (const row of outcomes) {
    if (coverageGap(row,target.pin.alias)) reasons.push('Incomplete verification coverage');
    if (row.exception || row.waivedCoverage?.length) reasons.push(row.id+' waiver');
    if (row.required && row.outcome !== 'PASS' && !['code-health',scanId].includes(row.id)) reasons.push(row.id+' incomplete');
  }
  for (const row of gates) {
    if (row.observed !== 'PASS' || row.gaps.length) reasons.push(row.gate+' verification gap');
    if (row.findings.some(item => item.disposition === 'introduced' && item.severity !== 'low')) reasons.push(row.gate+' material finding');
  }
  reviewLimitations(target,reasons,outcomes.find(row => row.id === 'review'));
  return [...new Set(reasons)];
}
