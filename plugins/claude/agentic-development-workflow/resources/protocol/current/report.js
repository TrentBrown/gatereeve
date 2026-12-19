// Report-to-coordinator steps (issue #264). GateReeve decides when a report
// is due and writes it; the host delivers it. Every report state that holds is
// derived from recorded state only and keyed by its exact occurrence. A t3:
// report is due until a REPORTED event records its key for the current
// target; a warren: target is never sent, because Warren holds a bound run's
// state and the coordinator reads it there.
import { createHash } from 'node:crypto';
import { countedMerge } from './outside-merge.js';
import { configuredGit } from './authorization.js';
import { parseTarget } from './coordination-state.js';
import { decisionHas } from './contracts.js';
import { render, step } from './delivery-render.js';
import { hostRedactor, environmentSecrets } from './warren-questions.js';

// The order due reports are presented in; every holding state is reported.
export const REPORT_STATES = Object.freeze(['blocked', 'failed', 'parked', 'question', 'ready-pr', 'merged', 'done']);
// git@github.com:o/r, https://github.com/o/r and ssh://[git@](ssh.)github.com[:port]/o/r
// (SSH over 443 uses ssh.github.com), each with an optional .git and trailing slash.
const GITHUB = /^(?:git@(?:ssh\.)?github\.com:|https:\/\/github\.com(?::443)?\/|ssh:\/\/(?:git@)?(?:ssh\.)?github\.com(?::\d{1,5})?\/)([^/]+\/[^/]+?)(?:\.git)?\/?$/u;
// No local path, host name or secret leaves the machine in a report. In text
// an agent or human supplied (title, park blockers and question, an asked
// question, a hand-back reason, a hosting blocker) every URL, token with a
// slash, IPv4 address, dotted name with a letter and secret pattern is
// replaced; GateReeve's own fixed wording (run.continue, ...) is not.
const URL_TOKEN = /\b[a-z][a-z0-9+.-]*:\/\/\S+/giu;
const PATH_TOKEN = /\S*\/\S*/gu;
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/gu;
const DOTTED = /\b[\w-]+(?:\.[\w-]+)+\b/gu;
const secrets = hostRedactor({ values: environmentSecrets() });
export const supplied = text => secrets(String(text ?? '').replace(URL_TOKEN, '<url>').replace(PATH_TOKEN, '<path>').replace(IPV4, '<host>')
  .replace(DOTTED, token => (/[a-z]/iu.test(token) ? '<host>' : token)));
const tidy = text => String(text).replace(/\s+/gu, ' ').trim().slice(0, 600);

function asks(events) {
  const open = [];
  for (const event of events) {
    if (event.type === 'DECISION_PENDING' && event.payload.asked) open.push(event);
    if (event.type === 'DECIDED' && event.payload.authority?.kind === 'human-confirmed')
      for (let index = open.length - 1; index >= 0; index -= 1) {
        const asked = open[index].payload.decision;
        if (decisionHas(event.payload, asked.kind) && (!asked.subject || asked.subject === event.payload.subject)) open.splice(index, 1);
      }
  }
  return open;
}
const row = (state, key, summary, needs) => ({ state, key, summary: tidy(summary), needs: tidy(needs) });
function blocked(state, events, next) {
  const rows = [];
  if (state.externalBlocker) rows.push(row('blocked', `blocked:${state.externalBlocker.event}`,
    `PR #${state.externalBlocker.number} is blocked by a hosting rule (${supplied(state.externalBlocker.blocker)}).`, 'Resolve the hosting rule on GitHub; the agent then runs merge.execute again.'));
  if (state.handBack) rows.push(row('blocked', `blocked:${state.handBack.event}`,
    `Unattended authority returned to supervised (${state.handBack.trigger ?? 'agent'}: ${supplied(state.handBack.reason ?? 'no reason recorded')}).`, 'A human decision before the run continues.'));
  if (state.paused) rows.push(row('blocked', `blocked:${events.findLast(event => event.type === 'PAUSED')?.hash ?? 'paused'}`,
    'The run is paused by a human instruction.', 'A human run.continue when the work should resume.'));
  if (next?.step === 'unsupported') rows.push(row('blocked', `blocked:unsupported:${state.candidate?.hash}`, next.label, 'A candidate this delivery mode supports.'));
  return rows;
}
function failedAndParked(state, next) {
  const rows = [];
  if (next?.step === 'ci-failed') rows.push(row('failed', `failed:${state.candidate?.hash}`, 'Hosted CI failed on the exact candidate head.',
    'nothing yet: the agent fixes it as a new candidate and runs CI again.'));
  const question = state.park?.record?.question?.question;
  if (state.park) rows.push(row('parked', `parked:${state.park.event}`, `Parked: ${state.park.blockers.map(supplied).join('; ')}`,
    question ? `The human's answer: ${supplied(question)} Then run.continue.` : 'The human\'s answer to the park, then run.continue.'));
  return rows;
}
function questions(state, events, next) {
  const rows = asks(events).map(asked => row('question', `question:${asked.hash}`, `Waiting for the human on ${asked.payload.decision.kind}.`, supplied(asked.payload.question)));
  if (next?.actor === 'human' && next.step !== 'authorize') rows.push(row('question', `question:${next.step}:${state.candidate?.hash}`, next.label, `The human's ${next.step} decision.`));
  return rows;
}
// ready-pr ends once a repository merges or the run finishes.
function readyPr(state, next, candidate, goal) {
  const hash = state.candidate?.hash;
  const pastReady = (candidate?.repositories ?? []).some(repo => countedMerge(state, repo.alias)) || state.phase === 'COMPLETE' || Boolean(state.closure);
  if (pastReady) return [];
  if (goal?.terminal === 'ready-pr') return [row('ready-pr', `ready-pr:${hash}:${goal.ready.head}`, goal.reason, 'The human\'s per-PR merge instruction.')];
  if (next?.step === 'authorize' && next.actor === 'human') return [row('ready-pr', `ready-pr:${hash}:authorize`, 'The published PR waits for merge authorization.', 'The human\'s acceptance and merge authorization.')];
  return [];
}
// merged ends once completion is recorded. An outside-merge closure marks the
// run COMPLETE without recording completion, so it still reports merged.
function finished(state, events, candidate) {
  const rows = [];
  const completed = events.findLast(event => event.type === 'MILESTONE' && event.payload.name === 'completion');
  if (!completed && candidate?.scope === 'FEATURE' && candidate.repositories.every(repo => countedMerge(state, repo.alias)))
    rows.push(row('merged', `merged:${state.candidate?.hash}`, 'Every repository of the final candidate is merged.', 'nothing: the agent records completion.'));
  if (completed) rows.push(row('done', `done:${completed.hash}`, 'Completion is recorded.', 'nothing.'));
  if (state.closure) rows.push(row('done', `done:${state.closure.event}`, 'The run was closed by an outside, ungoverned merge.', 'nothing.'));
  return rows;
}
// Every report state that currently holds, in presentation order.
export function holdingReports({ state, events, next, candidate, goal }) {
  return [...blocked(state, events, next), ...failedAndParked(state, next), ...questions(state, events, next), ...readyPr(state, next, candidate, goal), ...finished(state, events, candidate)]
    .sort((a, b) => REPORT_STATES.indexOf(a.state) - REPORT_STATES.indexOf(b.state));
}

// The PR a report names: the current candidate's publication, else the park's
// or blocker's PR. Null when no PR is recorded.
async function pullRequest(core, state) {
  const published = (state.publicationHistory ?? []).findLast(item => item.candidate === state.candidate?.hash);
  const pick = published ? { repository: published.repository, number: published.number, head: published.head }
    : state.park?.pr ? { repository: state.park.pr.repository, number: state.park.pr.number, head: state.park.pr.head ?? null }
      : state.externalBlocker?.number ? { repository: state.externalBlocker.repository, number: state.externalBlocker.number, head: null } : null;
  if (!pick) return null;
  const repository = core.context.repositories.find(item => item.alias === pick.repository) ?? core.context.repositories[0];
  let ownerRepo = null;
  try { ownerRepo = GITHUB.exec((await configuredGit(core)(repository.path, ['config', '--get', `remote.${repository.remote ?? 'origin'}.url`])).trim())?.[1] ?? null; }
  catch { ownerRepo = null; }
  return { ...pick, url: ownerRepo ? `https://github.com/${ownerRepo}/pull/${pick.number}` : `#${pick.number} (no GitHub remote)` };
}
function message(title, report, pr) {
  return [title, `STATE: ${report.state}`, report.summary, `NEEDS: ${report.needs}`,
    pr ? `PR: ${pr.url}${pr.head ? ` head ${pr.head}` : ''}` : 'PR: none recorded'].join('\n');
}
export const messageDigest = text => `sha256:${createHash('sha256').update(text).digest('hex')}`;

// delivery.report: null without a target.
export async function reportStatus(core, state, { events, next, candidate, goal }) {
  if (!state.report) return null;
  const target = parseTarget(state.report.target);
  const title = tidy(supplied(state.report.title ?? state.featureId));
  const pr = await pullRequest(core, state);
  const held = target.kind === 'warren' ? state.warren?.coordinatorId === target.id : null;
  const reports = holdingReports({ state, events, next, candidate, goal }).map(report => {
    const text = message(title, report, pr);
    const sent = state.reports.some(item => item.key === report.key && item.target === state.report.target);
    return { ...report, message: text, messageDigest: messageDigest(text), sent, due: target.kind === 't3' && !sent };
  });
  return { target: state.report.target, kind: target.kind, id: target.id, title, reports,
    ...(target.kind === 'warren' ? { held, bound: Boolean(state.warren), reason: held
      ? `Warren holds this run's state: coordinator ${target.id} reads it with warren runs --parent ${target.id} and warren wait --parent ${target.id}; nothing is sent.`
      : state.warren ? `This run is bound to a Warren admission that does not name coordinator ${target.id}, so Warren does not hold its state for that coordinator.`
        : `Warren holds this run's state from its dispatch on; before dispatch the run is human-attended preparation that coordinator ${target.id} has not dispatched yet, so nothing is sent.` } : {}) };
}
// `next` with its report. A due t3: report displaces the step (keeping it as
// `then`). A warren: report only confirms whether Warren holds the state and
// rides on the step; a bound run Warren does not hold stops for the human.
export function reportStep(report, next, { entry, cwd }) {
  const holding = report?.reports ?? [];
  if (report?.kind === 'warren') {
    if (!holding.length) return next;
    const first = holding[0], about = { state: first.state, key: first.key, target: report.target, message: first.message, held: report.held, reason: report.reason };
    if (report.bound && !report.held) return step('report', `${report.reason} Stop for the human: neither the target nor the binding may change in a bound run.`,
      null, { actor: 'human', report: { ...about, action: 'stop' }, then: next });
    return { ...next, report: { ...about, action: 'none' } };
  }
  const due = holding.find(item => item.due);
  if (!due) return next;
  return step('report', `Send this ${due.state} report to T3 thread ${report.id} with your host's thread tool (in T3 Code, t3_thread_send), then record it.`,
    render(entry, { operation: 'report.record', input: { key: due.key }, cwd, cli: `gatereeve report record --key '${due.key}'` }),
    { actor: 'agent', report: { state: due.state, key: due.key, target: report.target, threadId: report.id, message: due.message, action: 'send' }, then: next });
}
