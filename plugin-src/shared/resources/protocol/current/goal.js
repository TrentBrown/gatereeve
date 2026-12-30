// Goal autonomy (spec AC2, AC3): autonomous authority plus unattended
// attendance rules. A goal run never asks the human; it ends either at a ready,
// unmerged final PR or parked behind a PR that lists its blockers. The terminal
// state is computed from recorded events only, so status never needs the host.
import { readSafe } from './store.js';
import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { requireThat, text, identity } from './contracts.js';
import { isGoal } from './delegation.js';
import { validateAgentQuestion, agentParkRecord } from './warren-park.js';
import { outsideMerged } from './outside-merge.js';
import { steerDecisionEntries } from './steers.js';

// The one provenance-tagged decision record (spec AC6): entries marked
// "Answered by: agent" in these feature documents, identified by file+heading.
export const DECISION_FILES = Object.freeze(['interview.md', 'scratchpad.md', 'decisions.md']);
// Provenance may be written bold (**Answered by:** agent), plain (Answered by:
// agent), in a list item, and with or without backticks.
const ANSWERED_BY = /^\s*(?:>\s*)*(?:(?:[-*+]|\d{1,9}[.)])\s+)?(?:\*\*|__)?Answered by:?(?:\*\*|__)?:?\s*`?(human|agent)`?\b/imu;
export function parseDecisionEntries(file, markdown) {
  // Split into heading sections, each with only its own lines (up to the next
  // heading of any level).
  // Every ATX heading level counts, so an entry is never hidden by its depth.
  // Text before the first heading forms an untitled preamble section.
  const sections = [];
  // Fenced code (an example in prose) neither opens headings nor states provenance.
  let current = { heading: '(preamble)', level: 0, marker: '', lines: [], prose: [] };
  sections.push(current);
  // CommonMark: a fence opens with 3+ backticks or tildes (up to 3 spaces of
  // indent) and closes only with the same character at least as long.
  let fenced = null;
  for (const line of markdown.split(/\r?\n/u)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1] ?? null;
    let fence = false;
    if (!fenced && marker) { fenced = marker; fence = true; }
    else if (fenced && marker && marker[0] === fenced[0] && marker.length >= fenced.length && /^ {0,3}[`~]+\s*$/u.test(line)) { fenced = null; fence = true; }
    const heading = fenced || fence ? null : /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/u.exec(line);
    if (heading) { current = { heading: heading[2], level: heading[1].length, marker: heading[1], lines: [], prose: [] }; sections.push(current); continue; }
    current.lines.push(line);
    if (!fenced && !fence) current.prose.push(line);
  }
  const provenance = section => ANSWERED_BY.exec(section.prose.join('\n'))?.[1]?.toLowerCase() ?? null;
  // An entry is a section whose own lines state its provenance. Its body also
  // takes deeper subsections (for example "### Decision") until a heading at the
  // same or a higher level, or a deeper heading that is itself an entry. A
  // grouping section without its own provenance is never an entry, so entries
  // beneath it keep their own identity.
  const entries = [];
  sections.forEach((section, index) => {
    const answeredBy = provenance(section);
    if (!answeredBy) return;
    const body = [...section.lines];
    for (const next of sections.slice(index + 1)) {
      if (next.level <= section.level || provenance(next)) break;
      body.push(`${next.marker} ${next.heading}`, ...next.lines);
    }
    entries.push({ file, heading: section.heading, answeredBy, body: body.join('\n').trim() });
  });
  return entries;
}
// With the run state, the agent's assessments of Warren steers (issue #267)
// follow the document entries; the published PR summary lists documents only.
export async function agentDecisions(featureHome, state = null, passive = false) {
  const found = [];
  for (const file of DECISION_FILES) {
    let markdown;
    try {
      if (passive) {
        const info = await lstat(join(featureHome, file));
        requireThat(info.isFile() && info.nlink === 1, 'Decision document unavailable for observation');
        markdown = (await readSafe(featureHome, file)).toString('utf8');
      } else markdown = await readFile(join(featureHome, file), 'utf8');
    } catch (error) {
      if (passive && error.code !== 'ENOENT') throw error;
      continue;
    }
    found.push(...parseDecisionEntries(file, markdown).filter(entry => entry.answeredBy === 'agent'));
  }
  return [...found, ...steerDecisionEntries(state)];
}
export const AGENT_DECISION_RULE = 'This is a goal run: the human was not asked. Assess every supplied agent-answered decision entry against the fixed mandate '
  + 'and the approved requirements. An entry that contradicts the mandate, exceeds its scope or makes an irreversible choice the human would need to make is blocking.';

// interview.md pinned at the latest approve-design or amendment (spec AC6, A3);
// a goal grant never re-pins, so drift since approval stays visible.
export async function captureInterview(store) {
  try { return await store.capture('interview.md'); } catch { return null; }
}
export async function interviewDrift(store, state) {
  if (!isGoal(state) || !state.interviewPin) return null;
  let current = null;
  try { current = (await store.fingerprint('interview.md')).hash; } catch { /* A removed record differs from its pin. */ }
  return current === state.interviewPin.hash ? null
    : 'interview.md changed since its latest approval (approve-design or amendment); record an amendment that pins the current record';
}

export const GOAL_TERMINALS = Object.freeze(['ready-pr', 'parked']);

// The condition GateReeve hands to the harness-native goal evaluator (Claude
// Code set_goal, Codex create_goal) and to the Stop-hook fallback. A run with
// a recorded Warren admission (issue #220) parks without a PR; its host asks.
export function goalCondition(state) {
  if (state.warren) return `GateReeve status for run ${state.runId} reports goal.terminal "ready-pr" (the Warren host delivered and published the handed-off candidate) `
    + 'or "parked" (goal.park recorded without a PR; the host asks the human the recorded question).';
  return `GateReeve status for run ${state.runId} reports goal.terminal "ready-pr" (a ready, unmerged final PR with acceptance qualified and the review summary published) `
    + 'or "parked" (an open PR lists the recorded blockers and the agent asked the human through the question tool).';
}

function prReference(value) {
  requireThat(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => ['repository', 'number'].includes(key)), 'A park names its PR as {repository, number}');
  text(value.repository, 'Parked PR repository');
  requireThat(Number.isSafeInteger(value.number) && value.number > 0, 'Parked PR number must be a positive integer');
  return { repository: value.repository, number: value.number };
}
function textList(value, label) {
  requireThat(Array.isArray(value) && value.length > 0, `${label} must be a non-empty list`);
  return value.map(item => text(item, label));
}

// Operation goal.park: the agent records that it advanced as far as it can,
// with one structured question (park handback channel, spec AC1). Outside a
// managed Warren workload an open PR (draft or ready for review) lists the
// blockers; inside one the host owns delivery, so no PR is named and the host
// reads the PARKED question back from the checkpoint. Only a human
// run.continue clears it.
export async function parkGoal(core, input, operation, readPullRequest) {
  requireThat(input && Object.keys(input).every(key => ['pr', 'blockers', 'evidence', 'question'].includes(key)), 'Unsupported goal park field');
  const managed = Boolean(core.runtime?.warrenCheckpoint);
  requireThat(input.question !== undefined, 'goal.park requires a structured question (question, reasonClass, options, recommended)');
  const question = validateAgentQuestion(input.question);
  if (managed) requireThat(input.pr === undefined, 'Inside a managed Warren workload the host owns delivery: goal.park takes no pr');
  const pr = managed ? null : prReference(input.pr);
  const blockers = textList(input.blockers, 'Park blocker');
  const evidence = textList(input.evidence, 'Park evidence');
  const snapshot = await core.state();
  let { state } = snapshot;
  requireThat(isGoal(state), `goal.park applies only to a goal run; this run is ${state.dials.autonomy.value}`);
  requireThat(!state.park, 'The run is already parked; a human run.continue resumes it');
  let parkedPr = null;
  if (pr) {
    const result = await readPullRequest(core, pr, snapshot);
    const observed = result.pr;
    state = result.state;
    requireThat(observed.state === 'OPEN', `PR #${pr.number} must be open to carry a park (it is ${observed.state})`);
    const missing = blockers.filter(blocker => !String(observed.body ?? '').includes(blocker));
    requireThat(!missing.length, `PR #${pr.number} description must list every blocker; missing: ${missing.join('; ')}`);
    parkedPr = { ...pr, head: observed.headRefOid, isDraft: Boolean(observed.isDraft) };
  }
  const record = agentParkRecord({ question, scope: { runId: state.runId, sequence: state.eventCount },
    context: { runId: state.runId, blockers, evidence, pr: parkedPr, managed } });
  return core.append(state, 'PARKED', { pr: parkedPr, blockers, evidence, managed, record }, operation);
}

// Recorded by review.publish when a goal run's final FEATURE candidate summary
// is published on an open, unmerged PR (draft or ready for review) whose head
// is the candidate head.
// A goal FEATURE is ready only when every candidate repository's PR carries
// the current candidate's published summary (issue #220); a repository merged
// outside GateReeve (#199) has no open PR left to carry it.
export const everyRepositoryPublished = (state, candidate) => candidate.repositories.every(repo => outsideMerged(state, repo.alias) ||
  (state.publications ?? []).some(item => item.candidate === state.candidate?.hash && item.repository === repo.alias));
export const decisionsIdentity = decisions => identity(decisions.map(({ file, heading, body }) => ({ file, heading, body })));
export function readyRecord(state, candidate, publication, pr, decisions = []) {
  if (!isGoal(state) || candidate.scope !== 'FEATURE') return null;
  if (pr.state !== 'OPEN' || pr.headRefOid !== publication.head) return null;
  return { candidate: state.candidate.hash, repository: publication.repository, number: publication.number, head: publication.head, review: publication.review,
    decisions: decisionsIdentity(decisions) };
}

export function goalStatus(state, milestones = [], decisions = [], followUps = null) {
  if (!isGoal(state)) return null;
  const condition = goalCondition(state);
  const listed = decisions.map(({ file, heading }) => ({ file, heading }));
  if (state.park) return { condition, terminal: 'parked', decisions: listed, reason: `${state.park.pr ? `Parked behind PR #${state.park.pr.number}` : 'Parked for the Warren host'}: ${state.park.blockers.join('; ')}`, park: state.park };
  // Follow-ups (issue #148, interview D3): a ready PR needs every follow-up
  // decided; an open high has no default, so the run parks for the human.
  if (followUps?.openHigh?.length) return { condition, terminal: null, decisions: listed, followUps: followUps.openHigh,
    reason: `Open high follow-up(s) ${followUps.openHigh.join(', ')} have no default decision: ${state.warren
      ? 'record goal.park without a PR, naming them; the Warren host asks the human' : 'record goal.park with the PR listing them and ask the human'}` };
  if (followUps?.unavailable?.length || followUps?.undecided?.length) return { condition, terminal: null, decisions: listed, followUps: followUps.undecided,
    reason: followUps.unavailable.length ? `Follow-ups unavailable: ${followUps.unavailable.join('; ')}`
      : state.warren ? `Follow-up(s) ${followUps.undecided.join(', ')} are undecided: the Warren host applies the policy defaults during finalization after your handoff`
        : `Follow-up(s) ${followUps.undecided.join(', ')} are undecided: apply the policy defaults (followup.decide defaults: true) and publish the review summary again` };
  const ready = state.goalReady;
  const acceptance = milestones.find(item => item.name === 'acceptance');
  const decisionsCurrent = ready && ready.decisions === decisionsIdentity(decisions);
  if (ready && state.candidate?.hash === ready.candidate && acceptance?.allowed && decisionsCurrent)
    return { condition, terminal: 'ready-pr', decisions: listed, reason: `PR #${ready.number} is ready: acceptance qualifies and the current review summary is published on head ${ready.head}. Its release merge needs the per-PR human instruction.`, ready };
  const reason = !state.candidate ? 'No candidate is pinned yet'
    : !ready || ready.candidate !== state.candidate.hash ? 'The final FEATURE candidate summary is not yet published on an open PR for the current review state'
      : !acceptance?.allowed ? 'The acceptance milestone does not qualify for the current candidate'
        : 'Agent decision entries changed since the summary was published; run review.publish again';
  return { condition, terminal: null, reason, decisions: listed };
}
