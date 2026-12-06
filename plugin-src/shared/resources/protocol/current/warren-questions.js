// Park notification channels (spec AC2, AC5, AC8): the Warren questions
// client, the GitHub comment and Slack DM transports, rendering, and secret
// handling. Every rendered surface passes the host redactor before it leaves
// this module; human notes are screened for secret patterns at entry.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { requireThat } from './contracts.js';
import { BUILT_IN } from './tripwires.js';
import { NOTE_REQUIRED, FALSE_BLOCK_LABEL } from './warren-park.js';

const run = promisify(execFile);
const QUESTION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u;
const REPOSITORY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u;

// Secret patterns (spec AC5 entry screening, AC8 redaction): the tripwire
// secret content rules plus Bearer credentials.
const SECRET_PATTERNS = [...BUILT_IN.secrets.content.map(([name, source, flags]) => [name, new RegExp(source, `${flags}g`)]),
  ['bearer-credential', /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/giu]];
export function secretPatternClass(value) {
  for (const [name, pattern] of SECRET_PATTERNS) { pattern.lastIndex = 0; if (pattern.test(String(value ?? ''))) return name; }
  return null;
}
// Values of secret-named environment variables (spec AC8): *TOKEN*, *SECRET*,
// *KEY*, *PASSWORD*, *CREDENTIAL*, *AUTH*.
export function environmentSecrets(env = process.env) {
  return Object.entries(env).filter(([name, value]) => /TOKEN|SECRET|KEY|PASSW|CREDENTIAL|AUTH/iu.test(name) && typeof value === 'string' && value.length >= 6)
    .map(([, value]) => value);
}
// Host redactor: exact secret values and private paths, then patterns.
export function hostRedactor({ values = [], paths = [] } = {}) {
  const exact = [...values.map(value => [value, '[redacted]']), ...paths.map(value => [value, '<private-path>'])]
    .filter(([value]) => typeof value === 'string' && value.length >= 4).sort((a, b) => b[0].length - a[0].length);
  return input => {
    let text = String(input ?? '');
    for (const [value, marker] of exact) text = text.split(value).join(marker);
    for (const [name, pattern] of SECRET_PATTERNS) { pattern.lastIndex = 0; text = text.replace(pattern, `[redacted:${name}]`); }
    return text;
  };
}
export function redactDeep(value, redact) {
  if (typeof value === 'string') return redact(value);
  if (Array.isArray(value)) return value.map(item => redactDeep(item, redact));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactDeep(item, redact)]));
  return value;
}

const LOOPBACK = ['127.0.0.1', 'localhost', '[::1]'];
const bareOrigin = url => url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password;
// The optional external console origin for human-facing links (#248): an
// HTTPS origin that is not loopback, such as a tailnet address. Null when unset.
export function consoleOrigin(consoleUrl) {
  if (consoleUrl === undefined || consoleUrl === null) return null;
  let url = null;
  try { url = new URL(consoleUrl); } catch { url = null; }
  requireThat(typeof consoleUrl === 'string' && url && url.protocol === 'https:' && bareOrigin(url) && !LOOPBACK.includes(url.hostname),
    'consoleUrl must be an https origin that other devices can open (no path, query or credentials, not loopback)');
  return url;
}

// Warren questions API client (spec AC5). Same transport rules as the
// lifecycle client: trusted HTTPS or loopback, no redirects, bounded time.
// Human-facing page links use `consoleUrl`, else a non-loopback `baseUrl`;
// with neither, `pageUrl` is null rather than a link only the host can open.
export function warrenQuestionsClient({ baseUrl, token, consoleUrl = null, fetcher = fetch, timeoutMs = 15000 }) {
  const origin = new URL(baseUrl);
  requireThat(bareOrigin(origin) && (origin.protocol === 'https:' || (origin.protocol === 'http:' && LOOPBACK.includes(origin.hostname))),
  'Warren endpoint must be a trusted HTTPS origin or host-local loopback');
  const pages = consoleOrigin(consoleUrl) ?? (LOOPBACK.includes(origin.hostname) ? null : origin);
  requireThat(typeof token === 'string' && token.length > 0, 'Warren operator credential is required');
  const call = async (path, { method = 'GET', body } = {}) => {
    const response = await fetcher(new URL(path, origin), { method, redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
      headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await response.text();
    if (!response.ok) throw Object.assign(new Error(`Warren ${method} ${path.split('?')[0]} returned HTTP ${response.status}`), { status: response.status });
    requireThat(text.length <= 4 * 1024 * 1024, 'Warren response exceeds the questions limit');
    return JSON.parse(text);
  };
  const id = value => { requireThat(typeof value === 'string' && QUESTION_ID.test(value), 'Invalid Warren question id'); return value; };
  const question = result => { requireThat(result?.question && typeof result.question.id === 'string', 'Unexpected Warren question response'); return result.question; };
  return {
    async available() {
      try { return (await call('/instance'))?.capabilities?.questions === true; } catch { return false; }
    },
    create: async body => question(await call('/questions', { method: 'POST', body })),
    get: async questionId => question(await call(`/questions/${id(questionId)}`)),
    list: async ({ state, projectId } = {}) => (await call(`/questions?${new URLSearchParams({ ...(state ? { state } : {}), ...(projectId ? { projectId } : {}) })}`)).questions ?? [],
    answer: async (questionId, body) => question(await call(`/questions/${id(questionId)}/answer`, { method: 'POST', body })),
    withdraw: async (questionId, body) => question(await call(`/questions/${id(questionId)}/withdraw`, { method: 'POST', body })),
    outcome: async (questionId, body) => question(await call(`/questions/${id(questionId)}/outcome`, { method: 'POST', body })),
    pageUrl: questionId => { id(questionId); return pages ? new URL(`/questions/${questionId}`, pages).href : null; },
  };
}

// GitHub comment transport: a narrow `gh api` allow-list (list comments for a
// marker, then post). The marker makes a retry after an uncertain post safe.
export function githubComments({ exec = args => run('gh', args, { maxBuffer: 16 * 1024 * 1024, timeout: 15000 }) } = {}) {
  const target = (repository, number) => {
    requireThat(REPOSITORY.test(repository) && Number.isSafeInteger(number) && number > 0, 'Invalid GitHub comment target');
    return `repos/${repository}/issues/${number}/comments`;
  };
  return {
    async find(repository, number, marker) {
      const { stdout } = await exec(['api', '--paginate', `${target(repository, number)}?per_page=100`, '--jq', '.[] | {url: .html_url, body: .body}']);
      for (const line of stdout.split('\n').filter(Boolean)) {
        const row = JSON.parse(line);
        if (String(row.body).includes(marker)) return row.url;
      }
      return null;
    },
    async post(repository, number, body) {
      const { stdout } = await exec(['api', '--method', 'POST', target(repository, number), '-f', `body=${body}`, '--jq', '.html_url']);
      return stdout.trim();
    },
  };
}

// Slack DM through chat.postMessage (Fleet SlackNotifier pattern). Never
// throws: a failure is a receipt, and workflow state never depends on it.
// `beforeSend` runs immediately before the request, so a caller can record
// that a send may have happened (#241).
export function slackSender({ token = process.env.SLACK_BOT_TOKEN, userId = process.env.SLACK_TARGET_USER_ID, fetcher = fetch, timeoutMs = 15000 } = {}) {
  return async (text, { beforeSend = () => {} } = {}) => {
    if (!token || !userId) return { status: 'not-configured' };
    if (/\s/u.test(token) || !/^[UW][A-Z0-9]{2,20}$/u.test(userId)) return { status: 'failed', reason: 'invalid_configuration' };
    await beforeSend();
    let response;
    try {
      response = await fetcher('https://slack.com/api/chat.postMessage', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ channel: userId, text, unfurl_links: false, unfurl_media: false }) });
    } catch (error) {
      // A timeout may have delivered the message: uncertain, never retried
      // (spec R3). Only a refused connection is a retryable failure.
      if (['TimeoutError', 'AbortError'].includes(error?.name)) return { status: 'uncertain', reason: 'timeout' };
      return { status: 'failed', reason: 'unreachable' };
    }
    return slackReceipt(response);
  };
}
// The receipt for a Slack response that arrived.
async function slackReceipt(response) {
  let body;
  try { body = await response.json(); } catch { return { status: 'uncertain', reason: 'unreadable_response' }; }
  if (response.ok && body?.ok === true) return { status: 'sent' };
  return { status: 'failed', reason: String(body?.error ?? `http_${response.status}`).replace(/[^a-z_0-9]/gu, '').slice(0, 64) || 'unknown' };
}

// ---- Rendering (redaction is applied by the caller's redactor) ----
export const parkMarker = key => `<!-- gatereeve-park:${key} -->`;
const optionLine = (option, recommended) => `- **${option.label}**${option.id === recommended ? ' (recommended)' : ''}: ${option.consequences} \`${option.id}\``;
export function answerCommand(workflowId, option) {
  return `gatereeve warren answer ${workflowId} --host-config <host.json> --option ${option.id}${NOTE_REQUIRED.includes(option.authorizes.kind) ? ' --note "<your note>"' : ''}`;
}
export function warrenQuestionBody(record, { workflowId, replaces = null }) {
  return [
    ...(replaces ? [`_This replaces question ${replaces}, whose answer could not be applied._`, ''] : []),
    record.question, '', `**Workflow:** ${workflowId} · **Reason:** ${record.reasonClass} (${record.classifiedBy})`,
    '', '**Blockers**', ...record.context.blockers.map(item => `- ${item}`),
    '', `**Recommended:** ${record.recommended.option}: ${record.recommended.reason}`,
  ].join('\n');
}
export function warrenQuestionRequest(record, { workflowId, projectId, runId, key, links, replaces = null }) {
  return {
    projectId, ...(runId ? { runId } : {}), externalKey: key, title: record.question.slice(0, 200),
    body: warrenQuestionBody(record, { workflowId, replaces }),
    options: record.options.map(option => ({ id: option.id, label: option.label, description: option.consequences,
      ...(NOTE_REQUIRED.includes(option.authorizes.kind) ? { noteRequired: true } : {}) })),
    recommendedOptionId: record.recommended.option, labels: [FALSE_BLOCK_LABEL], links,
  };
}
export function parkComment(record, { key, workflowId, owner, questionUrl = null, questionId = null, replaces = null }) {
  return [
    parkMarker(key), `@${owner} a GateReeve workflow parked and needs your answer.`, '',
    ...(replaces ? [`_This replaces the earlier question ${replaces}, whose answer could not be applied._`, ''] : []),
    `> ${record.question}`, '', `**Workflow:** \`${workflowId}\` · **Run:** \`${record.context.runId}\` · **Reason:** ${record.reasonClass}`,
    '', '**Blockers**', ...record.context.blockers.map(item => `- ${item}`),
    '', '**Options**', ...record.options.map(option => optionLine(option, record.recommended.option)),
    '', `**Recommended:** ${record.recommended.option}: ${record.recommended.reason}`, '',
    questionUrl ? `**Answer in the Warren inbox:** ${questionUrl}`
      : [questionId
        ? `**Answer in the Warren inbox:** question \`${questionId}\`. This host has no external console address, so there is no link; set \`consoleUrl\` in the host configuration to add one. On the host you can also answer with:`
        : '**The Warren inbox is unavailable. Answer on the host with:**',
      '```', ...record.options.map(option => answerCommand(workflowId, option)), '```'].join('\n'),
  ].join('\n');
}
export const slackLine = (record, { workflowId, link, replaces = null }) =>
  `${replaces ? 'Replacement question: ' : ''}GateReeve ${workflowId} parked (${record.reasonClass}): ${record.question.slice(0, 160)} ${link}`;
export function followUpComment({ key, answer, effect, snippet }) {
  return [
    parkMarker(`${key}:answer`), `**Answered:** ${answer.label}${answer.note ? `\n\n> ${answer.note.split('\n').join('\n> ')}` : ''}`, '',
    `**Effect:** ${effect.summary}`, `**Provenance:** ${answer.provenance}`,
    ...(answer.labels?.includes('false-block') ? ['', '**Reclassified:** GateReeve false block'] : []),
    ...(snippet ? ['', 'Policy snippet that would have pre-authorized this answer:', '```json', snippet.json, '```'] : []),
  ].join('\n');
}
export function amendmentComment({ key, note, diff, question }) {
  return [parkMarker(`${key}:amendment`), `**Amendment recorded** for question ${question}.`, '', `> ${note.split('\n').join('\n> ')}`, '',
    '**Spec diff**', '```diff', diff, '```'].join('\n');
}
export function digestText(rows, now) {
  const age = at => `${Math.floor((now - Date.parse(at)) / 3600000)}h`;
  return ['GateReeve open questions:', ...rows.map(row => `- ${row.workflowId} (${age(row.at)}${row.needsT3 ? ', needs T3' : ''}): ${row.question.slice(0, 120)} ${row.link ?? ''}`.trim())].join('\n');
}
