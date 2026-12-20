// The stored gate input, finding ledger, validation context and recovery
// identity use the full records. Only the sealed reviewer view is projected.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { identity, requireThat } from './contracts.js';
import { fitHistory, evidencePath } from './review-history.js';
import { promptCharacters, MAX_PROMPT_CHARACTERS_LIMIT } from '../local-agent-adapters.js';

const file = 'history/repairs.json';
const source = 'Read '+file+' for the complete original claims and sweepRecords. Apply every original review duty in sweepRecords.guide to every record, including earlier rounds. Check the counts. If evidence cannot be read, report UNAVAILABLE.';
const format = 'review-repairs/1';

function grouped(record) {
  const sites = [];
  for (const { path, line } of record.sites) {
    if (sites.at(-1)?.path !== path) sites.push({ path, lines: [] });
    sites.at(-1).lines.push(line);
  }
  return { ...record, sites };
}

function compact({ claims, sweepRecords, roundPolicy }) {
  const matches = new Map();
  for (const [index, claim] of claims.entries()) {
    if (claim.sweep) matches.set(identity([claim.findingId,claim.sweep]),index);
  }
  const records = sweepRecords.records.map(record => {
    const { findingId, classId, round, ...sweep } = record;
    const claimIndex = matches.get(identity([findingId,sweep]));
    if (round === (roundPolicy?.round ?? null) && claimIndex !== undefined) return { findingId,classId,round,claimIndex };
    return grouped(record);
  });
  const guide = source+' Sites list consecutive lines per path in order, including repeats. A claimIndex supplies the record details from claims[claimIndex].sweep (zero-based).';
  return { claims: claims.map(c => c.sweep ? { ...c,sweep:grouped(c.sweep) } : c), records, guide };
}

function fit(packet, history, priorities, request, limit) {
  const measure = shaped => promptCharacters({ ...request,
    input: { ...packet, history: shaped.entries, historyIndex: shaped.summary } });
  const fitted = fitHistory(history,priorities,measure,limit);
  return { fitted, input: { ...packet, history:fitted.entries, historyIndex:fitted.summary } };
}

export function fitReviewPrompt(packet, history, priorities, request, limit = MAX_PROMPT_CHARACTERS_LIMIT) {
  let result = fit(packet,history,priorities,request,limit);
  if (result.fitted.fits) return result;
  const { claims, sweepRecords } = packet;
  if (sweepRecords || claims.length) {
    const repairs = { claims, sweepRecords:sweepRecords ?? null };
    const inventory = { format, file, digest:identity(repairs), claimCount:claims.length, recordCount:sweepRecords?.records.length ?? 0 };
    if (sweepRecords) {
      const reduced = compact(packet);
      result = fit({ ...packet, claims:reduced.claims, sweepRecords:{ ...inventory, guide:reduced.guide, records:reduced.records } },
        history,priorities,request,limit);
      if (result.fitted.fits) return { ...result, repairs };
    }
    // Keep even very large disputed claims available. No shortened list
    // purports to be complete. Required dispositions remain in the prompt.
    const pointer = { ...inventory, guide:sweepRecords ? source :
      'Read every disputed claim in '+file+' and verify the count. If unavailable report UNAVAILABLE.' };
    const indexed = sweepRecords ? { claims:{ file, count:claims.length }, sweepRecords:pointer } : { claims:pointer };
    result = fit({ ...packet, ...indexed },history,priorities,request,limit);
    if (result.fitted.fits) return { ...result, repairs };
  }
  requireThat(false,'Review prompt requires '+result.fitted.characters+' characters after indexing history and repairs. Limit '+limit+
    '. Reduce oversized planning or verification inputs before requesting review. Do not omit required evidence.');
}

export async function writeRepairEvidence(root, repairs) {
  if (repairs) await writeFile(join(root,file),JSON.stringify(repairs),{ mode:0o400, flag:'wx' });
}

// Derive both the exact list sent to the model and the full list copied to
// disk from the same references, in the same order, even for shared files.
export async function reviewEvidence(store, packet, history) {
  const historic = new Set(history.map(entry => entry.reference.hash));
  const refs = [...history.map(entry => entry.reference),...packet.consumedReferences];
  const owned = new Map(), artifacts = new Map(), reports = [];
  for (const ref of new Map(refs.map(r => [r.hash,r])).values()) {
    const report = await store.json(ref);
    reports.push({ ref, report });
    for (const artifact of [ref,report.input,report.receipt,...(report.artifacts ?? [])].filter(Boolean)) {
      const item = { reference:artifact, path:evidencePath(artifact) };
      if (!historic.has(ref.hash) && !owned.has(artifact.hash)) owned.set(artifact.hash,item);
      if (!artifacts.has(artifact.hash)) artifacts.set(artifact.hash,item);
    }
  }
  packet.evidence = [...owned.values()];
  packet.evidenceIndex = 'evidence/index.json';
  return { reports, listed:[...artifacts.values()] };
}
