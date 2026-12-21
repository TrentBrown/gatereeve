import { publicFields } from './risk-fields.js';
import { scopedScan } from './risk-scope.js';
import { outsideMerged } from './outside-merge.js';
import { digest, identity, requireThat, latestImplementation, currentDesignApproval } from './contracts.js';
import { checkCandidate, briefBased } from './evidence.js';
import { configuredGit } from './authorization.js';
import { gh, remoteName } from './actions.js';
import { boundaryReviews } from './boundary-review.js';
import { currentAdjudication } from './autonomous.js';
import { classify, assertSafeLabels, visualAssets, budgetSections, checkComments } from './risk-github.js';
import { adjudicationHeading, publicText, redact, redactSecrets, renderRisk } from './risk-render.js';
import { assess } from './risk-score.js';
import { calibration } from './risk-observation.js';
import { pathsChanged } from './risk-inventory.js';
import { finalHandoff, requireFinalHandoff, stageReport, savePublication } from './final-handoff.js';
import { agentDecisions } from './goal.js';
import { codeHealthStatus } from './code-health.js';
import { currentDependencyScan, dependencyScanLines, DEPENDENCY_SCAN_GATE } from './dependency-scan.js';
import { followUpRecords, followUpSummary, followUpLines, redactedRecords, redactor } from './follow-ups.js';

// The independent review summary is published into a delimited section of the
// PR description (spec AC6/R9). The section is rendered deterministically from
// the current qualifying review result for the candidate head, so verification
// compares the published bytes with a fresh rendering.
export const SUMMARY_START = '<!-- gatereeve:review-summary:start -->';
export const SUMMARY_END = '<!-- gatereeve:review-summary:end -->';
const BODY_LIMIT = 65536; // GitHub's PR description limit in characters.

const occurrences = (text, marker) => text.split(marker).length - 1;
const normalize = text => String(text ?? '').replace(/\r\n/gu, '\n');
// Text that does not survive the write and read-back unchanged (#155).
// Observed 2026-11-26 with gh 2.97.0: GitHub stores the description bytes
// exactly, except that it drops a raw NUL. gh's control-character sanitizer
// then rewrites what it reads, before `--json` sees it: a JSON-style escape
// for most C0 and all C1 controls (backslash, `u00`, two hex digits), with
// any number of backslashes before it, becomes caret notation (`^@`), and so
// do most raw C0 and C1 control characters. All of C0, DEL and C1 (a small
// superset) is neutralized in the rendered section, so the exact read-back
// comparison still holds:
// - the backslash before such an escape becomes the entity `&#92;`, which
//   GitHub's Markdown renders as the same backslash (a code span shows the
//   entity itself);
// - a raw control character other than tab and line feed becomes U+FFFD.
const ESCAPED_CONTROL = /\\(?=u00(?:[01][0-9a-fA-F]|7[fF]|[89][0-9a-fA-F]))/gu;
const RAW_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/gu;
const neutralize = text => text.replace(ESCAPED_CONTROL, '&#92;').replace(RAW_CONTROL, '\uFFFD');
// Model-authored text cannot forge or close the delimited section.
const inline = value => neutralize(redactSecrets(normalize(value)).replace(/<!--/gu, '&lt;!--').replace(/-->/gu, '--&gt;')
  .replace(/[\x60*~_@|]|#(?=[#\s])/gu,c => '&#'+c.charCodeAt(0)+';').replace(/[\r\n]+/gu, ' ').trim());
const block = inline;
// Emphasis and mentions are already inert inside code spans. Character
// references there would display literally and corrupt evidence identifiers.
const codeValue = value => neutralize(normalize(value).replace(/\x60/gu,'ˋ')
  .replace(/<!--/gu,'&lt;!--').replace(/-->/gu,'--&gt;').replace(/[\r\n]+/gu,' ').trim());

// The latest review result that qualifies for the current candidate, whatever
// its outcome: the same selection the acceptance gate makes. A newer
// UNAVAILABLE result is published as UNAVAILABLE; an older PASS or FAIL is
// never presented in its place.
export async function currentReview(core, state, candidate) {
  let pair;
  try { pair = await boundaryReviews(core, state, candidate, new Map(), { allowIncomplete: true }); }
  catch { return null; }
  const adjudication = pair.members.every(member => member.ref) ? await currentAdjudication(core, state, pair) : null;
  const active = [latestImplementation(state), candidate.requirements?.['design.md'] ? currentDesignApproval(state, candidate.requirements['design.md'].hash) : null];
  const planningJudgments = [...new Map(active.filter(item => item?.authority?.basis === 'autonomous-judgment').map(item => [item.event, item])).values()];
  const ref = await core.store.putJson({ kind: 'boundary-review-summary', candidate: state.candidate,
    pair: pair.identity, selection: pair.selection, reviews: pair.members.map(member => member.ref), initialProof: pair.initialProof, outcome: pair.outcome, adjudication, planningJudgments });
  return { ref, pair, adjudication, planningJudgments, result: { outcome: pair.outcome, summary: pair.summary }, receipt: {} };
}
const OUTCOME_NOTE = {
  PASS: '',
  FAIL: '',
  UNAVAILABLE: ' (the latest independent review reached no conclusion; this is not a PASS, and no earlier result is shown in its place)',
};
const GLANCE_FILES = 5;
export const changedPaths = pathsChanged;
function atAGlance({ fields, pin, outcome, verdicts, findings, adjudication }) {
  const blocking = findings.filter(finding => finding.blocking).length;
  const paths = changedPaths(pin);
  const shown = paths.slice(0, GLANCE_FILES).map(path => fields ? fields.path(path) : `\`${codeValue(path)}\``).join(', ');
  const more = paths.length > GLANCE_FILES ? ` and ${paths.length - GLANCE_FILES} more` : '';
  return ['**At a glance**',
    `- **Verdict:** ${outcome}${verdicts.length ? ` (${verdicts.join('; ')})` : ''}${adjudication ? ' — '+adjudicationHeading(adjudication) : ''}`,
    `- **Findings${verdicts.length > 1 ? ', summed over the reviewers' : ''}:** ${blocking} blocking, ${findings.length - blocking} nonblocking`,
    `- **Changed:** ${paths.length} file${paths.length === 1 ? '' : 's'}${paths.length ? `: ${shown}${more}` : ''}`,
    ''];
}
export function renderSummary({ candidateRef, candidate, pin, review, fields }) {
  if (review.pair) {
    const { pair, adjudication } = review;
    const lines = [SUMMARY_START, '### GateReeve independent reviews', '',
      ...atAGlance({ fields, pin, outcome: pair.outcome,
        verdicts: pair.members.map(member => `${inline(member.reviewer.modelProvider)} ${member.result.outcome}`),
        findings: pair.members.flatMap(member => member.result.findings ?? []), adjudication }),
      `- **Outcome:** ${pair.outcome}${adjudication ? ' — '+adjudicationHeading(adjudication)+'. Original reviewer verdicts are preserved.' : ''}`,
      `- **Reviewed head:** \`${pin.alias}\` \`${pin.head}\` (base \`${pin.base}\`, target \`${pin.target}\`)`,
      `- **Candidate:** \`${candidateRef.hash}\` (${candidate.scope}; ${briefBased(candidate) ? 'light rigor, brief basis' : 'full rigor, rubric basis'})`,
      `- **Selection:** ${inline(pair.selection.selection.reason)}`];
    for (const entry of pair.selection.selection.preferenceEvidence ?? []) {
      for (const skipped of entry.skipped) lines.push(`- **${inline(entry.provider)} preference skipped:** ${inline(skipped.model)} — ${inline(skipped.reason)}`);
      if (entry.basis === 'agent-judgment') lines.push(`- **${inline(entry.provider)} fallback:** ${inline(entry.reason)}`);
    }
    for (const member of pair.members) {
      lines.push('', `**${inline(member.reviewer.modelProvider)} — ${inline(member.reviewer.model)} (${inline(member.reviewer.reasoningEffort)} effort): ${member.result.outcome}**`,
        `- **Evidence:** ${member.ref ? `\`${member.ref.hash}\`` : 'UNAVAILABLE — no current receipt'}`,
        `- **Fresh context:** ${member.receipt.evaluator?.contextId ? `\`${codeValue(member.receipt.evaluator.contextId)}\`` : 'UNAVAILABLE'}`,
        block(member.result.summary));
      for (const dimension of member.result.dimensions ?? []) lines.push(`- ${inline(dimension.name)}: ${inline(dimension.outcome)} — ${inline(dimension.evidence)}`);
      for (const criterion of member.result.criteria ?? []) lines.push(`- ${inline(criterion.id)}: ${inline(criterion.outcome)} — ${inline(criterion.evidence)}`);
      if (member.result.mandateAssessment) lines.push(`- **Mandate assessment:** ${inline(member.result.mandateAssessment.outcome)} — ${inline(member.result.mandateAssessment.evidence)}`);
      for (const finding of member.result.findings ?? []) lines.push(`- ${finding.blocking ? 'Blocking' : 'Nonblocking'} \`${codeValue(finding.id)}\` (${inline(finding.criterion)}, \`${(fields?.finding ?? codeValue)(finding.path)}\`): ${inline(finding.evidence)}`);
      for (const disposition of member.result.dispositions ?? []) lines.push(`- Finding \`${codeValue(disposition.id)}\`: ${inline(disposition.status)} — ${inline(disposition.evidence)}`);
      if (member.unreconciledFindings?.length) lines.push(`- **Unreconciled prior findings:** ${member.unreconciledFindings.map(inline).join(', ')}`);
      if (member.incompleteDelta) lines.push('- **Incomplete delta:** changed-path or interaction coverage is missing.');
      if (member.qualification) lines.push(`- **Qualification limit:** ${inline(member.qualification)}`);
    }
    if (adjudication) {
      lines.push('', '**Autonomous adjudication**', block(adjudication.reason));
      if (adjudication.stopReason) lines.push(`- **Iteration stopping reason:** ${inline(adjudication.stopReason)}`);
      if (adjudication.mandateRebuttal) {
        lines.push(`- **Agent mandate rebuttal:** ${inline(adjudication.mandateRebuttal.goalEvidence)}`);
        for (const constraint of adjudication.mandateRebuttal.constraints) lines.push(`- Fixed constraint ${constraint.index}: ${inline(constraint.evidence)}`);
      }
      for (const disposition of adjudication.dispositions) lines.push(`- \`${codeValue(disposition.findingId)}\` ${inline(disposition.outcome)}: ${inline(disposition.reason)} Evidence: ${inline(disposition.evidence)} Residual risk: ${inline(disposition.residualRisk)}`);
    }
    for (const decision of review.planningJudgments ?? []) {
      lines.push('', '**Autonomous planning judgment**', `- **Original independent planning outcome:** ${inline(decision.authority.evaluation.outcome)}`,
        block(decision.authority.evaluation.summary), block(decision.authority.judgment.reason));
      for (const finding of decision.authority.evaluation.findings ?? []) lines.push(`- Original finding \`${codeValue(finding.id)}\`: ${inline(finding.evidence)}`);
      for (const disposition of decision.authority.judgment.dispositions) lines.push(`- \`${codeValue(disposition.findingId)}\` ${inline(disposition.outcome)}: ${inline(disposition.reason)} Evidence: ${inline(disposition.evidence)} Residual risk: ${inline(disposition.residualRisk)}`);
      if (decision.authority.judgment.stopReason) lines.push(`- **Planning iteration stopping reason:** ${inline(decision.authority.judgment.stopReason)}`);
    }
    lines.push('', '_Published from both retained independent perspectives and any separately recorded adjudication._', SUMMARY_END);
    return lines.join('\n');
  }
  const { result, receipt, ref } = review;
  const evaluator = receipt.evaluator ?? {};
  const lines = [SUMMARY_START, '### GateReeve independent review', '',
    ...atAGlance({ fields, pin, outcome: result.outcome, verdicts: [], findings: result.findings ?? [] }),
    `- **Outcome:** ${result.outcome}${OUTCOME_NOTE[result.outcome] ?? ''}`,
    `- **Reviewed head:** \`${pin.alias}\` \`${pin.head}\` (base \`${pin.base}\`, target \`${pin.target}\`)`,
    `- **Candidate:** \`${candidateRef.hash}\` (${candidate.scope}; ${briefBased(candidate) ? 'light rigor, brief basis' : 'full rigor, rubric basis'}; criteria ${candidate.criteria.join(', ')})`,
    `- **Review result:** \`${ref.hash}\``,
    `- **Evaluator:** ${inline(evaluator.provider ?? 'unknown')} ${inline(evaluator.model ?? 'unknown')}, fresh context \`${codeValue(evaluator.contextId ?? 'unknown')}\``,
    '', block(result.summary || 'No summary was recorded.')];
  if (result.criteria?.length) {
    lines.push('', '**Criteria**');
    for (const row of result.criteria) lines.push(`- ${inline(row.id)}: ${inline(row.outcome)}: ${inline(row.evidence)}`);
  }
  if (result.dimensions?.length) {
    lines.push('', '**Dimensions**');
    for (const row of result.dimensions) lines.push(`- ${inline(row.name)}: ${inline(row.outcome)}: ${inline(row.evidence)}`);
  }
  lines.push('', '**Findings**');
  if (!result.findings?.length) lines.push('- None reported.');
  for (const finding of result.findings ?? []) lines.push(`- ${finding.blocking ? 'Blocking' : 'Nonblocking'} \`${codeValue(finding.id)}\` (${inline(finding.criterion)}, \`${(fields?.finding ?? codeValue)(finding.path)}\`): ${inline(finding.evidence)}`);
  lines.push('', '_Published by GateReeve from the retained review result; edits inside this section are replaced._', SUMMARY_END);
  return lines.join('\n');
}
// Goal runs list every agent-answered decision inside the published section
// (spec AC6). Other autonomies publish no such section.
export function withDecisions(section, decisions) {
  if (!decisions) return section;
  const lines = ['', '**Decisions made for you**', '_The human was not asked; each entry records the agent\'s choice and is assessed by both independent reviewers._'];
  if (!decisions.length) lines.push('- None recorded.');
  for (const entry of decisions) lines.push(`- \`${codeValue(entry.file)}\` ${inline(entry.heading)}`);
  return section.replace(SUMMARY_END, () => `${lines.join('\n')}\n${SUMMARY_END}`);
}
// Park handback channel #224 (spec AC4, R8): amendments a human made by
// answering a park question, listed with the verbatim note, the question link
// and the spec.md change they pinned.
const PARK_ANSWER_CONTEXT = /\b(?:Warren question|CLI answer|park sha256:)/u;
export function humanAnswerAmendments(state) {
  return (state.decisions ?? []).filter(item => item.kind === 'amend' && item.authority?.kind === 'human-confirmed'
    && PARK_ANSWER_CONTEXT.test(String(item.authority.context ?? '')));
}
function answerReference(context,fields) {
  const link = /https?:\/\/[^\s()<>]+/u.exec(context)?.[0] ?? /Warren question \S+|CLI answer \S+/u.exec(context)?.[0] ?? 'question';
  return /^https:\/\/[a-z0-9.-]+(?::\d+)?\/[\w./-]+$/iu.test(link) ? (fields?.question(link) ?? link) : inline(link);
}
export function withHumanAmendments(section, state, fields) {
  const amendments = humanAnswerAmendments(state);
  if (!amendments.length) return section;
  const lines = ['', '**Requirements changed mid-run by human answer**'];
  for (const item of amendments) {
    const reference = answerReference(String(item.authority.context),fields);
    const before = item.previousDocuments?.['spec.md']?.hash, after = item.documents?.['spec.md']?.hash;
    const diff = before && after ? `spec.md ${before.slice(7, 19)} → ${after.slice(7, 19)}` : 'spec.md unchanged';
    lines.push(`- "${inline(item.authority.instruction)}" (${reference}; ${diff})`);
  }
  return section.replace(SUMMARY_END, () => `${lines.join('\n')}\n${SUMMARY_END}`);
}
// Spec AC4: an opted-out run says so where the human reviews the PR.
export function withCodeHealth(section, status) {
  if (!status?.policy || status.required) return section;
  const by = status.optOut?.authority?.instruction ? ` — human instruction: "${inline(status.optOut.authority.instruction)}"` : '';
  const line = `\n- **Code health:** opted out for this run by a human decision (${status.optOut?.at ?? 'unknown'})${by}; the code-health check was not required.`;
  return section.replace(SUMMARY_END, () => `${line}\n${SUMMARY_END}`);
}
// The dependency-scan result for the published head (spec AC7): outcome,
// applicability or declaration, scan time and reuse, tests consumed, introduced
// findings with branch suppressions, pre-existing findings and unsupported
// manifests. Shown whenever the run requires the gate or a result exists.
export function withDependencyScan(section, report, required = true, fields) {
  if (!report && !required) return section;
  const lines = ['', '**Dependency scan**', ...dependencyScanLines(report, inline, codeValue, fields)];
  return section.replace(SUMMARY_END, () => `${lines.join('\n')}\n${SUMMARY_END}`);
}
// Every follow-up of the run, accepted lows included (issue #148, spec AC8):
// GitHub is the visible surface; the gates read the local record.
export function withFollowUps(section, followUps, fields) {
  return section.replace(SUMMARY_END, () => `${followUpLines(followUps, inline, fields).join('\n')}\n${SUMMARY_END}`);
}
export function publishedSection(body) {
  const text = normalize(body);
  if (!occurrences(text, SUMMARY_START) && !occurrences(text, SUMMARY_END)) return null;
  requireThat(occurrences(text, SUMMARY_START) === 1 && occurrences(text, SUMMARY_END) === 1
    && text.indexOf(SUMMARY_START) < text.indexOf(SUMMARY_END),
  'The PR description has repeated or unbalanced GateReeve review-summary markers; remove the damaged section and publish again',{publicationMismatch:true});
  return text.slice(text.indexOf(SUMMARY_START), text.indexOf(SUMMARY_END) + SUMMARY_END.length);
}
// Replace the delimited section in place, or append it. Text outside is kept.
export function withSummary(body, section) {
  const text = normalize(body);
  const existing = publishedSection(text);
  if (existing !== null) return text.replace(existing, () => section);
  return text.trim() ? `${text.trimEnd()}\n\n${section}\n` : `${section}\n`;
}
async function reviewTarget(core, input) {
  const { state } = await core.state();
  requireThat(state.candidate, 'Prepare a candidate before publishing its review summary');
  const candidate = await checkCandidate(core.store, core.context, state.candidate);
  const pin = candidate.repositories.find(item => item.alias === input.repository);
  const repository = core.context.repositories.find(item => item.alias === input.repository);
  requireThat(pin && repository && Number.isSafeInteger(input.number) && input.number > 0, 'Select a pinned repository and PR number');
  const ownerRepo = remoteName(await configuredGit(core)(repository.path, ['config', '--get', `remote.${repository.remote ?? 'origin'}.url`]));
  const review = await currentReview(core, state, candidate);
  requireThat(review, 'No current independent review result for this candidate head; run the review gate on the current candidate before publishing or requesting merge authorization');
  const decisions = state.dials.autonomy.value === 'goal' ? await agentDecisions(core.context.featureHome) : null;
  const dependencyScan = scopedScan(await currentDependencyScan(core, state, candidate),pin.alias,candidate.repositories.length === 1);
  const found = await followUpRecords(core);
  const followUps = followUpSummary({ ...found, records: await redactedRecords(core, state, found.records, input.repository) });
  // Match private aliases before redaction. Only sanitized prose reaches GitHub.
  const scoped = found.records.filter(row => row.repository === pin.alias);
  const render = fields => {
    const summary = renderSummary({ candidateRef: state.candidate, candidate, pin, review, fields });
    const amended = withCodeHealth(withHumanAmendments(withDecisions(summary, decisions), state, fields), codeHealthStatus(state));
    const scanned = withDependencyScan(amended, dependencyScan, (state.introducedGates ?? []).includes(DEPENDENCY_SCAN_GATE), fields);
    return withFollowUps(scanned, followUps, fields);
  };
  return { state, candidate, pin, repository, ownerRepo, review, number: input.number, dependencyScan,
    followUps:{ records:scoped, ids:followUps.records.map(row => row.id) }, groups:input.groups,
    references:followUps.records.map(row => row.decision?.tracking?.reference), render, section:render() };
}
async function readPullRequest(core, path, ownerRepo, number) {
  const run = core.runtime.gh ?? gh;
  const pr = JSON.parse(await run(path, ['pr', 'view', String(number), '--repo', ownerRepo, '--json', 'number,state,isDraft,headRefName,headRefOid,isCrossRepository,body,labels']));
  requireThat(pr.number === number, 'Selected PR has changed identity',{publicationMismatch:true});
  return pr;
}
// Observe a configured repository's PR for a goal park (draft allowed).
export async function observePullRequest(core, { repository: alias, number }, snapshot) {
  const repository = core.context.repositories.find(item => item.alias === alias);
  requireThat(repository, `Unknown configured repository ${alias}`);
  const ownerRepo = remoteName(await configuredGit(core)(repository.path, ['config', '--get', `remote.${repository.remote ?? 'origin'}.url`]));
  const pr = await readPullRequest(core, repository.path, ownerRepo, number);
  return reconcilePublication(core,repository,ownerRepo,pr,snapshot);
}
// Without an explicit number, the single open same-repository PR whose head is
// the checked-out delivery branch (issue #220). None or several are refused.
export async function branchPullRequest(core, alias) {
  const repository = core.context.repositories.find(item => item.alias === alias);
  requireThat(repository, `Unknown configured repository ${alias}`);
  const git = configuredGit(core);
  const ownerRepo = remoteName(await git(repository.path, ['config', '--get', `remote.${repository.remote ?? 'origin'}.url`]));
  const branch = (await git(repository.path, ['branch', '--show-current'])).trim();
  requireThat(branch, `Repository ${alias} is not on a named delivery branch; check out the delivery branch or pass the PR number`);
  const run = core.runtime.gh ?? gh;
  const found = JSON.parse(await run(repository.path, ['pr', 'list', '--repo', ownerRepo, '--head', branch, '--state', 'open', '--json', 'number,headRefName,isCrossRepository']))
    .filter(pr => pr.headRefName === branch && pr.isCrossRepository !== true);
  requireThat(found.length === 1, found.length
    ? `Several open PRs come from ${branch} (${found.map(pr => `#${pr.number}`).join(', ')}); pass the PR number`
    : `No open PR comes from ${branch} in ${ownerRepo}; open one (draft or ready) or pass the PR number`);
  return found[0].number;
}

function amendmentIdentifiers(state) {
  const hashes = humanAnswerAmendments(state).flatMap(item => [item.previousDocuments,item.documents]);
  return hashes.map(docs => docs?.['spec.md']?.hash?.slice(7,19));
}

function scanIdentifiers(dependencyScan) {
  return [dependencyScan?.ref?.hash,dependencyScan?.scan?.reusedFrom?.result];
}

// The expanded section includes all public follow-ups, while the main
// assessment only considers records belonging to this PR.
function reviewIdentifiers({pin = {},state,review = {},dependencyScan,followUps = {}}) {
  const ids = followUps.ids ?? (followUps.records ?? []).map(row => row.id);
  const identifiers = new Set([...ids,pin.head,pin.base,pin.target,state.candidate?.hash,review.ref?.hash,
    ...scanIdentifiers(dependencyScan),...amendmentIdentifiers(state)]);
  for (const member of review.pair?.members ?? []) identifiers.add(member.ref?.hash);
  return identifiers;
}

// Only retain links generated from filed issues and recorded human answers.
// Clean every other segment normally, including arbitrary reviewer URLs.
export function publicationDetail(t,clean) {
  const questions = t.render ? [] : humanAnswerAmendments(t.state).map(item =>
    /https:\/\/[a-z0-9.-]+(?::\d+)?\/[\w./-]+(?=[\s()<>]|$)/iu.exec(item.authority.context)?.[0]);
  // Production renders tracked links only in their originating fields.
  const references = t.render ? [] : t.references;
  const allowed = new Set([...references,...questions].filter(url => {
    if (!url || !/^https:\/\/[\w.-]+(?::\d+)?\/[\w./-]+$/u.test(url) || redactSecrets(url) !== url) return false;
    // A filed GitHub owner or repository is not a local path segment.
    if (references.includes(url) && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/[1-9]\d*$/u.test(url))
      return clean.issue?.(url) === url;
    return questions.includes(url) && redact(url) === url && clean(url.slice(8)) === url.slice(8);
  }));
  const identifiers = reviewIdentifiers(t);
  const fields = publicFields(t,clean,codeValue);
  const raw = fields.section.slice(SUMMARY_START.length,-SUMMARY_END.length).trim();
  return fields.publish(raw,chunk => chunk.split(/(https:\/\/[^\s()<>;]+)/gu).map(part => {
    if (allowed.has(part)) return part;
    return redact(clean(part,identifiers)).replace(/<[^>\n]*>/gu,publicText)
      .replace(/\](?=\s*[\[(])/gu,'&#93;').replace(/(?:https?|file):\/\/[^\s)]+/giu,'[external reference]')
      .replace(/(?:\/(?:Users|private|tmp|home|var|root)\/|[A-Za-z]:\\)\S+/gu,'[local path]');
  }).join(''));
}

function publicationMarker(state,{alias,ownerRepo,number,head},branch) {
  return '<!-- gatereeve:publication:'+identity([state.runId,state.candidate.hash,alias,ownerRepo,number,branch ?? null,head])+' -->';
}

async function publicationTarget(core,input) {
  const t = await reviewTarget(core,input);
  const clean = redactor(core,t.state,t.pin.alias,t.ownerRepo.split('/')[1],[publicText,inline,codeValue]);
  const marker = branch => publicationMarker(t.state,{alias:t.pin.alias,ownerRepo:t.ownerRepo,number:t.number,head:t.pin.head},branch);
  return { ...t, clean, store:core.store, assetStore:core.runtime.assetStore, run:core.runtime.gh ?? gh, withSummary,
    detail:publicationDetail(t,clean),
    wrap:(body,branch) => SUMMARY_START+'\n<!-- gatereeve:head:'+t.pin.head+' -->\n<!-- gatereeve:source:'+identity(t.section)+' -->\n'+marker(branch)+'\n'+neutralize(body)+'\n'+SUMMARY_END,
    read:() => observeHead(core,t.repository,t.ownerRepo,t.number,t.pin.head) };
}

// A closed PR cannot remain ready. Match the selected repository and PR
// against the original snapshot, and never edit a closed PR on GitHub.
export async function observeClosure(core,state,action,pr) {
  if (pr?.state !== 'CLOSED' || pr.number !== action.number || pr.isCrossRepository) return state;
  const active = state.publications.findLast(row => row.repository === action.repository &&
    row.number === action.number && row.candidate === state.candidate?.hash &&
    (!row.ownerRepo || row.ownerRepo === action.ownerRepo));
  if (!active) return state;
  const lost = {candidate:active.candidate,repository:active.repository,number:active.number,
    publication:active.event,observed:'CLOSED'};
  return (await core.append(state,'PUBLICATION_INVALIDATED',lost,{
    id:'drift_'+identity([state.eventCount,lost]).slice(7),hash:identity(lost) })).state;
}

export async function observeHead(core,repository,ownerRepo,selection,head) {
  const pr = typeof selection === 'number' ? await readPullRequest(core,repository.path,ownerRepo,selection) : selection;
  const { number } = pr;
  requireThat(pr.state === 'OPEN' && !pr.isCrossRepository,
    'PR #'+number+' is '+String(pr.state).toLowerCase()+' or from another repository. Select the open reviewed PR.',{publicationMismatch:true});
  requireThat(!repository.expectedBranch || pr.headRefName === repository.expectedBranch,'Selected PR branch changed',{publicationMismatch:true});
  let live = pr;
  if (repository.expectedBranch) {
    const owner = repository.markerOwner;
    if (pr.headRefOid !== head && (!owner || staleMarker({state:owner,events:[]},
      {alias:owner.alias,ownerRepo,number,expectedHead:head},pr))) await clearStale(core,repository,ownerRepo,number,pr);
  } else {
    live = (await reconcilePublication(core,repository,ownerRepo,pr,await core.state())).pr;
  }
  requireThat(live.headRefOid === head,'PR head '+live.headRefOid+' differs from the reviewed candidate head '+head+'; prepare and review a new candidate');
  return live;
}

// A first write can race a push before any receipt exists. Authenticate the
// marker against the candidate that wrote it, even after a new preparation.
function staleMarker({state,events},subject,pr) {
  const lines = publishedSection(pr.body)?.split('\n') ?? [];
  const head = /^<!-- gatereeve:(?:stale-)?head:([a-f0-9]{40,64}) -->$/u.exec(lines[1])?.[1];
  if (!head || head === pr.headRefOid || !pr.headRefName || (subject.expectedHead && head !== subject.expectedHead)) return false;
  const matches = candidate => lines.includes(publicationMarker({runId:state.runId,candidate},{...subject,head},pr.headRefName));
  return Boolean(state.candidate && matches(state.candidate)) ||
    events.some(event => event.type === 'CANDIDATE' && matches(event.payload));
}

// Invalidate before editing GitHub or validating park blockers. Continuing
// the park uses only the state returned by our append, never a newer writer.
async function reconcilePublication(core,repository,ownerRepo,pr,snapshot) {
  let { state } = snapshot;
  if (pr.state !== 'OPEN' || pr.isCrossRepository) {
    state = await observeClosure(core,state,{repository:repository.alias,ownerRepo,number:pr.number},pr);
    return { state,pr };
  }
  const { number,headRefOid:observed } = pr;
  const alias = repository.alias;
  const matches = row => row.number === number && row.repository === alias &&
    (!row.ownerRepo || row.ownerRepo === ownerRepo) && (!row.branch || row.branch === pr.headRefName);
  const saved = state.publicationHistory.findLast(matches);
  const active = state.publications.findLast(matches);
  if (active && active.head !== observed) {
    const lost = { candidate:state.candidate.hash,repository:alias,number,head:active.head,observed };
    ({state} = await core.append(state,'PUBLICATION_INVALIDATED',lost,{
      id:'drift_'+identity([state.eventCount,lost]).slice(7),hash:identity(lost) }));
  }
  if ((saved && saved.head !== observed) || staleMarker(snapshot,{alias,ownerRepo,number},pr)) {
    if (await clearStale(core,repository,ownerRepo,number,pr))
      pr = await readPullRequest(core,repository.path,ownerRepo,number);
  }
  return { state,pr };
}

async function clearStale(core,repository,ownerRepo,number,pr) {
  const read = () => readPullRequest(core,repository.path,ownerRepo,number);
  const existing = publishedSection(pr.body);
  const current = SUMMARY_START+'\n<!-- gatereeve:head:'+pr.headRefOid+' -->';
  if (!existing?.startsWith(current)) {
    const run = core.runtime.gh ?? gh;
    try {
      if (existing) {
        // Retain the PR identity if GitHub refuses label cleanup on this attempt.
        const marker = existing.split('\n').find(line => /^<!-- gatereeve:publication:sha256:[a-f0-9]{64} -->$/u.test(line));
        const old = /^<!-- gatereeve:(?:stale-)?head:([a-f0-9]{40,64}) -->$/mu.exec(existing)?.[1];
        const stale = [SUMMARY_START,old && '<!-- gatereeve:stale-head:'+old+' -->',
          '**Assessment stale** · The PR head changed. Review the new revision before approval.',
          marker,SUMMARY_END].filter(Boolean).join('\n');
        if (existing !== stale) await run(repository.path,['pr','edit',String(number),'--repo',ownerRepo,'--body',withSummary(pr.body,stale)]);
      }
    } finally {
      await classify({run,read,ownerRepo,repository,number,pin:{head:pr.headRefOid}},pr,[]);
    }
    return true;
  }
}
const liveHead = t => t.read();

async function verifyPublication(t,pr,receipt) {
  const content = publishedSection(pr.body);
  requireThat(pr.headRefOid === t.pin.head && content && digest(content) === receipt.sectionDigest,
    'PR #'+t.number+' does not carry the current independent review summary. Run review.publish for this PR.',{publicationMismatch:true});
  assertSafeLabels(pr,receipt.desired);
  await checkComments(t,receipt.comments);
  return receipt.desired.filter(name => !pr.labels?.some(label => label.name.toLowerCase() === name))
    .map(name => 'Missing GitHub label '+name);
}

async function writeSection(target,live,report,attachments,warnings) {
  const { ownerRepo,number } = target;
  const limit = BODY_LIMIT - withSummary(live.body,target.wrap('',live.headRefName)).length;
  const { content,comments } = await budgetSections(target,renderRisk({...report,pin:target.pin},attachments,warnings,target.clean),limit);
  const section = target.wrap(content,live.headRefName);
  const body = withSummary(live.body,section);
  const changed = body !== normalize(live.body);
  requireThat((await liveHead(target)).body === live.body,'PR description changed while publishing. Retry to preserve author text.');
  if (changed) {
    try { await target.run(target.repository.path,['pr','edit',String(number),'--repo',ownerRepo,'--body',body]); }
    catch (error) {
      if (publishedSection((await liveHead(target)).body) !== section) throw error;
    }
  }
  const published = await liveHead(target);
  requireThat(publishedSection(published.body) === section,'Published review summary could not be verified on the PR',{publicationMismatch:true});
  return { section,comments,changed,published };
}

async function applyClassification(target,live,report,attachments,warnings) {
  const desired = report.assessment.labels;
  // Establish cleanup ownership before the first label mutation for every rating.
  const prior = Array.isArray(live.labels) ? await writeSection(target,live,report,attachments,warnings) : null;
  const labels = await classify(target,prior?.published ?? live,desired);
  warnings.push(...labels.warnings);
  if (prior && !labels.warnings.length) return { ...prior,labels };
  const output = await writeSection(target,prior?.published ?? live,report,attachments,warnings);
  return { ...output,changed:output.changed || Boolean(prior?.changed),labels };
}

export async function publishReview(core,input,progress = {}) {
  requireThat(input && Object.keys(input).every(key => ['repository','number','groups'].includes(key)),'Unsupported review publication field');
  await core.assertContext();
  if (input.number === undefined) input = { ...input,number:await branchPullRequest(core,input.repository) };
  const target = await publicationTarget(core,input);
  const run = target.run;
  target.run = (path,args) => {
    // A lost write response needs reconciliation. An inconclusive read alone
    // says nothing about whether the previously verified PR has changed.
    if ((args[0] === 'pr' && args[1] === 'edit' && args[2] !== '--help') ||
        (args[0] === 'api' && args.includes('--method'))) progress.write = true;
    return run(path,args);
  };
  const { pin,review,state,ownerRepo,number } = target;
  const original = await liveHead(target);
  const existing = publishedSection(original.body);
  const previous = state.publications.findLast(row => row.repository === pin.alias && row.number === number);
  if (previous && !existing?.includes('<!-- gatereeve:source:'+identity(target.section)+' -->')) progress.changed = true;
  const prepared = await finalHandoff(core,target);
  const { report } = prepared;
  const { attachments,warnings } = await visualAssets(target,report.facts.visuals);
  if (report.facts.withheld) warnings.push('Unverified visual media withheld. Inspect and approve the exact derivative before sharing.');
  if (attachments.length) report.assessment = assess({ facts:report.facts, reports:report.assessment.reports,
    groups:report.groups,disqualifiers:report.disqualifiers,available:attachments.map(a => a.digest) });
  const staged = await stageReport(core,report);
  const live = await liveHead(target);
  const desired = report.assessment.labels;
  const { section,comments,changed,labels } = await applyClassification(target,live,report,attachments,warnings);
  const published = await liveHead(target);
  const receipt = { version:1,ownerRepo,number,head:pin.head,report:staged.reference,sectionDigest:digest(section),
    attachments,comments,desired,observedLabels:labels.labels,warnings,at:new Date().toISOString() };
  for (const gap of await verifyPublication(target,published,receipt)) if (!warnings.includes(gap)) warnings.push(gap);
  requireThat((await core.state()).state.eventCount === state.eventCount,'Review evidence changed during publication');
  const handoff = await savePublication(core,target,prepared,staged,receipt);
  return { repository:input.repository,number,ownerRepo,head:pin.head,candidate:state.candidate,review:review.ref,
    outcome:review.result.outcome,handoff,changed,section,warnings,classification:desired,
    observed:{ state:published.state,branch:published.headRefName ?? null,isDraft:Boolean(published.isDraft),headRefOid:published.headRefOid },scope:target.candidate.scope };
}

async function checkedPublication(core,t) {
  try {
    const pr = await liveHead(t);
    requireThat(publishedSection(pr.body)?.includes('<!-- gatereeve:source:'+identity(t.section)+' -->'),
      'PR #'+t.number+' does not carry the current independent review summary for head '+t.pin.head+'. Run review.publish.',{publicationMismatch:true});
    const handoff = await requireFinalHandoff(core,t);
    requireThat(handoff.receipt.ownerRepo === t.ownerRepo && handoff.receipt.number === t.number
      && identity(handoff.reference) === identity(handoff.receipt.report),'Review receipt differs from the selected PR',{publicationMismatch:true});
    return {warnings:await verifyPublication(t,pr,handoff.receipt),handoff};
  } catch (error) {
    // Unavailable observations block this attempt without claiming drift.
    if (!error.details?.publicationMismatch) throw error;
    // Head drift may already have withdrawn the publication. Never revoke a
    // replacement receipt or readiness recorded while this read was in flight.
    const saved = state => state.publications.findLast(row => row.candidate === t.state.candidate.hash &&
      row.repository === t.pin.alias && row.number === t.number && row.head === t.pin.head);
    const previous = saved(t.state);
    const {state} = await core.state();
    if (previous && saved(state)?.event === previous.event && state.candidate?.hash === t.state.candidate.hash &&
        state.goalReady?.event === t.state.goalReady?.event) {
      const lost = { candidate:state.candidate.hash,repository:t.pin.alias,number:t.number,publication:previous.event };
      await core.append(state,'PUBLICATION_INVALIDATED',lost,{
        id:'drift_'+identity([state.eventCount,lost]).slice(7),hash:identity(lost) });
    }
    throw error;
  }
}

export async function requirePublishedReview(core,action,{ observeDecisions = true } = {}) {
  const t = await publicationTarget(core,{repository:action.repository,number:action.number});
  requireThat(t.ownerRepo === action.ownerRepo && t.pin.head === action.head,'Prepared merge action differs from the current candidate');
  const {warnings,handoff} = await checkedPublication(core,t);
  for (const warning of warnings) if (!handoff.receipt.warnings.includes(warning)) process.emitWarning(warning);
  // Harvest already-submitted review outcomes when a protected consumer
  // checks the receipt. An observation failure cannot affect authorization.
  if (observeDecisions) try { await calibration(core,{},null,t.run); }
  catch { /* Optional observation can be repeated through risk.observe. */ }
  return { review:t.review.ref,warnings };
}

export async function checkSiblingPublications(core,state,candidate,published) {
  for (const pin of candidate.repositories) {
    if (pin.alias === published.repository || outsideMerged(state,pin.alias)) continue;
    const saved = state.publications.findLast(item => item.candidate === state.candidate.hash && item.repository === pin.alias);
    requireThat(saved && saved.head === pin.head,'Publish the current review in '+pin.alias);
    const other = await publicationTarget(core,{repository:pin.alias,number:saved.number});
    const {warnings:gaps} = await checkedPublication(core,other);
    for (const gap of gaps) published.warnings.push(pin.alias+' · '+gap);
  }
}
