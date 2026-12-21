import { checkIdentity } from './coverage.js';
import { localVerification } from './risk-scope.js';
import { verificationTest } from './risk-verification.js';
import { digest, identity, requireThat } from './contracts.js';
import { lstat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readSafe } from './store.js';
import { parseRisk } from './risk-judgment.js';

const caption = x => typeof x === 'string' && x.trim() && x.length <= 300;
function mediaType(bytes) {
  if (bytes.subarray(0,8).toString('hex') === '89504e470d0a1a0a') return 'png';
  if (bytes.subarray(0,3).toString('hex') === 'ffd8ff') return 'jpg';
  if (['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString())) return 'gif';
  if (bytes.subarray(4,8).toString() === 'ftyp') return 'mp4';
  throw Error('Unsupported media');
}

// Only retain a derivative explicitly inspected before this verification.
// Re-running the check must produce the same bytes as the inspected capture.
export async function freshOutputs(root,check) {
  const absent = new Set();
  if (!Array.isArray(check.visuals)) return absent;
  for (const item of check.visuals.slice(0,20)) {
    if (!caption(item?.path) || check.visuals.filter(v => v?.path === item.path).length !== 1 || item.path.split('/').some(p => ['','.','..'].includes(p))) continue;
    try { await lstat(join(root,item.path)); }
    catch (error) { if (error.code === 'ENOENT') absent.add(item.path); }
  }
  return absent;
}

export async function captureVisuals(store, root, pin, check, outcome) {
  if (!Array.isArray(check.visuals) || check.visuals.length > 20) return [{ withheld: true }];
  const captures = [], seen = new Set();
  for (const row of check.visuals) {
    try {
      const { path, scenario, viewport, caption: description, revision, approvedDigest } = row;
      requireThat(check.absent?.has(path) && [pin.head,pin.base].includes(revision) && [scenario,viewport,description].every(caption)
        && row.reviewedForSharing === true && /^sha256:[a-f0-9]{64}$/u.test(approvedDigest), 'Uncleared capture');
      const file = await lstat(join(root,path),{bigint:true});
      const id = file.dev+':'+file.ino;
      requireThat(file.isFile() && file.nlink === 1n && !seen.has(id),'Reused capture');
      seen.add(id);
      const bytes = await readSafe(root,path);
      const type = mediaType(bytes);
      requireThat(bytes.length <= (type === 'mp4' ? 10 : 5) * 1024 ** 2, 'Media exceeds limit');
      requireThat(digest(bytes) === approvedDigest, 'Inspected derivative changed');
      const media = await store.put(bytes);
      captures.push({ version: 1, scenario, viewport, caption: description, revision, type, media,
        approved: true, digest: media.hash, outcome, test: check.purpose, repository: pin.alias });
    } catch { captures.push({ withheld: true }); }
  }
  return captures;
}

function verified(capture,pin,item) {
  return capture.approved && capture.media?.hash === capture.digest && capture.repository === pin.alias
          && [pin.base,pin.head].includes(capture.revision) && capture.outcome === item.outcome;
}

function recordReceipt(proof,item,ref,local) {
  const id = identity({ verification:ref.hash, receipt:item });
  proof.checks.push({id,test:item.purpose,outcome:item.outcome});
  if (item.outcome === 'PASS' && local.outcome === 'PASS') {
    const key = checkIdentity({...item,args:item.args ?? []});
    const list = proof.unavailable.has(key) ? proof.historicalReceipts : proof.receipts;
    list.push(id);
  }
  return id;
}

export async function localFacts(store, pin, references, verification = {}) {
  const unavailable = new Set(verification.unverifiedLocalChecks);
  const historicalReceipts = [];
  const receipts = [], visuals = [], checks = [];
  const proof = {receipts,checks,unavailable,historicalReceipts};
  let withheld = false;
  for (const ref of references) {
    const result = await store.json(ref);
    if (result.gate !== 'verification' || !result.runner) continue;
    const runner = await store.json(result.runner);
    const local = await localVerification(store,{id:result.gate,result:ref,outcome:result.outcome},pin.alias);
    for (const item of runner.receipts ?? []) {
      if (item.repository !== pin.alias || item.evaluatedSource !== pin.head || !item.command || !verificationTest(item)) continue;
      const id = recordReceipt(proof,item,ref,local);
      // Equal bytes at two positions are distinct evidence within a receipt.
      for (const [frame,capture] of (item.visuals ?? []).entries()) {
        if (verified(capture,pin,item)) visuals.push({ ...capture, receipt: id, frame });
        else withheld = true;
      }
    }
  }
  const revoked = historicalReceipts.length ? { historicalReceipts, revoked:true } : {};
  return { ...pin.risk, receipts, visuals, checks, withheld, ...revoked,
    sources: pin.files.filter(file => !file.entryKind).map(file => file.path) };
}

const instructions = [
  'For each repository independently supply verdict.risk as one JSON-encoded array of reports. Use only these local checks and pinned source. No hosted CI, planned work or peer judgments. Correctness is separate.',
  'Report {version:1,repository,head,policy:policy.digest,purpose,focus,reason,inherent,residual,confidence,verification,visible,protectedEffects,clearances,decisions,expertise,dependencies,sequencing,visuals,assumptions,scenarios,previous,none}.',
  'Overall ratings low/moderate/high/critical. Confidence low/moderate/high. Verification weak/adequate/strong. visible boolean. decisions, expertise (who and why), known external dependencies, sequencing risks, assumptions and visuals (capture digests) are string arrays. State exposure assumptions and lower confidence for unresolved dependencies.',
  'Evaluate indirect effects too. protectedEffects lists enabled categories whose behavior changes. access=identity/permissions, secrets=credentials/crypto, integrity=destructive data operations, privacy=sensitive data, finance=payments, infrastructure=production/deployment/network exposure, contract=breaking public contracts, governance=workflow enforcement. Apply category overrides and hard paths. clearances maps each false positive signal to a specific reason.',
  'Each credible scenario {id,trigger,cause,consumer,harm,evidence,assumptions,immediate,activation?,approval?}. Ground the cause in implementation. Use stable IDs, evidence array of relative pinned file paths (including removed base files and symlink blobs, without following links) or local passing receipt IDs, and assumptions array. For no scenarios give an explicit high-confidence none rationale. Do not invent scenarios.',
  'Each immediate or materially different activation profile {inherent,residual,credits}. Each side {likelihood:low/moderate/high,severity:minor/material/severe/critical,reach:isolated/limited/broad/system-wide,recovery:easy/coordinated/difficult/impossible,detection:immediate/delayed/difficult,reasons:{reach,recovery,detection}}. Explain independent concerns separately. Consider workload and diversity, harm per consumer, existing damage vs code rollback, and detection reliability.',
  'credits maps each reduced dimension to {reference,reason,verified:true} for a local passing check ID or an independently verified existing guard in a current regular file (never a symlink or deleted file). Only mark verified after checking the actual safeguard or result, never for plans or unsupported claims. Explain exactly how it protects this scenario. Separate activation approval requires {independentlyEnforced:true,reference,reason,verified:true} proving an enforced independent gate. Flags and promises are insufficient.',
  'Return a complete current set. Inspect cleared captures under evidence/<digest without sha256 prefix>. When prior evidence is malformed or absent, reassess the full PR. For each previous scenario ID include {id,status:confirmed/reassessed/retired,reason} in previous, cover interactions with the fix and use the same ID unless retired. If previous evidence is unavailable perform a full reassessment.',
].join('\n');

async function previousIds(store, prior, alias) {
  if (!prior) return [];
  try {
    const result = await store.json(prior);
    const report = JSON.parse(result.risk).find(x => x.repository === alias);
    const ids = report.scenarios.map(x => x.id);
    if (ids.length > 50 || ids.length !== new Set(ids).size || !ids.every(x => typeof x === 'string' && /^[\w.-]{1,80}$/u.test(x))) return [];
    return ids;
  } catch { return []; }
}

export async function riskPacket(store,candidate,input) {
  if (candidate.sliceDelivery === 'local' || !input.gates.includes('review')) return null;
  const repositories = [];
  for (const pin of candidate.repositories) {
    if (!pin.risk) continue;
    const { sources: _sources, paths, contracts = [], schemas = [], modules = [], ...facts } = await localFacts(store,pin,input.consumed);
    repositories.push({ ...facts, changed: paths.length, sample: paths.slice(0,50),
      contracts:contracts.slice(0,25), schemas:schemas.slice(0,25), modules:modules.slice(0,25),
      totals:{contracts:contracts.length,schemas:schemas.length,modules:modules.length},
      previous: await previousIds(store,input.prior,pin.alias) });
  }
  if (!repositories.length) return null;
  const packet = { instructions, repositories };
  return packet;
}

// Large policies and sets of prior obligations stay readable even when
// the inline prompt is full. This file enters the same sealed view.
export function prepareRisk(risk,overBudget) {
  const body = JSON.stringify(risk);
  if (body.length <= 48000 && !overBudget()) return { input:risk };
  const path = 'evidence/risk.json';
  const write = root => writeFile(join(root,path),body,{ mode:0o400, flag:'wx' });
  return { write, input:{ path, instructions:'Read '+path+' for independent risk instructions, per-repository policy, facts, local proof and prior IDs. Return verdict.risk.' } };
}

export async function fitRisk(root,risk,overBudget) {
  const prepared = prepareRisk(risk,overBudget);
  await prepared.write?.(root);
  return prepared.input;
}

// Merge for disclosure only. Each reviewer has already been validated
// against the receipts and visuals in that reviewer's own sealed input.
function combinedProof(pin, proof) {
  // Stable provider order preserves each check's capture sequence.
  const rows = proof.sort((a,b) => a.provider.localeCompare(b.provider)).map(row => row.facts);
  const union = (key, id) => [...new Map(rows.flatMap(row => row[key]).map(item => [id(item),item])).values()];
  const receipts = [...new Set(rows.flatMap(row => row.receipts))];
  const historicalReceipts = [...new Set(rows.flatMap(row => row.historicalReceipts ?? []))];
  return { ...pin.risk, receipts, checks:union('checks',row => row.id), visuals:union('visuals',identity),
    withheld:rows.some(row => row.withheld),
    ...(rows.some(row => row.revoked) ? { revoked:true,historicalReceipts } : {}) };
}

export async function assessmentInputs(store, pin, members, verification) {
  const reports = [], proof = [];
  // A link's pinned blob describes a change, never a verified live guard.
  const citations = new Set([...(pin.baseFiles ?? []),...pin.files]
    .filter(file => file.entryKind !== 'gitlink').map(file => file.path));
  for (const { result, reviewer } of members) {
    const input = result.input ? await store.json(result.input) : {};
    const facts = await localFacts(store,pin,input.consumed ?? [],verification);
    // The reviewers saw these receipts, but later local verification can
    // invalidate them. Never substitute a new receipt they did not inspect.
    if (verification && (verification.outcome !== 'PASS' ||
        (!verification.unverifiedLocalChecks && (verification.localCoverageGaps?.includes(pin.alias) ||
          (verification.coverageIncomplete && !verification.localCoverageGaps))))) {
      // Retain only the IDs the reviewer actually saw for scenario provenance.
      facts.historicalReceipts = [...(facts.historicalReceipts ?? []),...facts.receipts];
      facts.receipts = [];
      facts.revoked = true;
    }
    proof.push({provider:reviewer.modelProvider,facts});
    const prior = await previousIds(store,input.prior,pin.alias);
    reports.push({ provider: reviewer.modelProvider, model: reviewer.model, verdict:result.outcome,
      ...parseRisk(result.outcome === 'UNAVAILABLE' ? null : result.risk,{...facts,citations},prior) });
  }
  return { facts: combinedProof(pin,proof), reports };
}
