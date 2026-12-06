// Minimal host policy file (spec AC6, design D9 and Change C1). A hand-edited,
// private JSON file named by the host config's `policyFile` pre-authorizes
// three kinds of authority question at dispatch, and may name the dispatch
// model (warren#7). Dispatch reads and validates
// the live file once and snapshots it into the workflow ledger outside the
// admission identity; the sweep and coordinator only ever read that snapshot.
import { lstat, realpath, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { requireThat, identity, digest } from './contracts.js';

export const POLICY_MAX_BYTES = 64 * 1024;
const TOP = ['schemaVersion', 'authority', 'continuationAllowance', 'codeHealthOptOut', 'ciRemedies', 'model'];
const REPOSITORY = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/u;
const MODEL = /^[A-Za-z0-9._-]{1,100}$/u;
// Trent's decision, 2026-12-06: "Opus 5.5 default" for Warren dispatch.
export const DEFAULT_DISPATCH_MODEL = 'claude-opus-5-5';
export const validModel = value => typeof value === 'string' && MODEL.test(value);

function fail(file, key, message) {
  requireThat(false, `Policy file ${file}: ${key}: ${message}`);
}
function keys(file, path, value, allowed, required = allowed) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(file, path, 'must be an object');
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail(file, `${path}.${key}`, 'unknown key');
  for (const key of required) if (value[key] === undefined) fail(file, `${path}.${key}`, 'is required');
}
const nonEmpty = (file, path, value, max = 4000) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(file, path, `must be 1-${max} characters`);
  return value;
};

function validateAllowance(file, rule) {
  keys(file, 'continuationAllowance', rule, ['autoExtendBy', 'maxTotal']);
  if (!Number.isSafeInteger(rule.autoExtendBy) || rule.autoExtendBy < 1 || rule.autoExtendBy > 10) fail(file, 'continuationAllowance.autoExtendBy', 'must be an integer 1-10');
  if (!Number.isSafeInteger(rule.maxTotal) || rule.maxTotal < 1 || rule.maxTotal > 100) fail(file, 'continuationAllowance.maxTotal', 'must be an integer 1-100');
}
function validateOptOut(file, rule) {
  keys(file, 'codeHealthOptOut', rule, ['repositories']);
  const list = rule.repositories;
  if (!Array.isArray(list) || !list.length || list.length > 100 || !list.every(item => typeof item === 'string' && REPOSITORY.test(item)))
    fail(file, 'codeHealthOptOut.repositories', 'must list 1-100 owner/name repositories');
}
function validateRemedies(file, list) {
  if (!Array.isArray(list) || !list.length || list.length > 100) fail(file, 'ciRemedies', 'must list 1-100 entries');
  list.forEach((entry, index) => {
    const path = `ciRemedies[${index}]`;
    keys(file, path, entry, ['repository', 'failedJob', 'failedStep', 'remedy']);
    if (typeof entry.repository !== 'string' || !REPOSITORY.test(entry.repository)) fail(file, `${path}.repository`, 'must be owner/name');
    nonEmpty(file, `${path}.failedJob`, entry.failedJob, 200);
    nonEmpty(file, `${path}.failedStep`, entry.failedStep, 200);
    nonEmpty(file, `${path}.remedy`, entry.remedy);
  });
}
// Validate parsed policy content; `file` only labels errors.
export function validatePolicy(value, file = 'policy') {
  keys(file, '$', value, TOP, ['schemaVersion', 'authority']);
  if (value.schemaVersion !== 1) fail(file, 'schemaVersion', 'must be 1');
  keys(file, 'authority', value.authority, ['instruction', 'context']);
  nonEmpty(file, 'authority.instruction', value.authority.instruction);
  nonEmpty(file, 'authority.context', value.authority.context);
  if (value.continuationAllowance !== undefined) validateAllowance(file, value.continuationAllowance);
  if (value.codeHealthOptOut !== undefined) validateOptOut(file, value.codeHealthOptOut);
  if (value.ciRemedies !== undefined) validateRemedies(file, value.ciRemedies);
  if (value.model !== undefined && !validModel(value.model)) fail(file, 'model', 'must be a model name of 1-100 letters, digits, dots, dashes or underscores');
  return structuredClone(value);
}

// Read the live file: absolute canonical path, private (0600), single link,
// regular file, at most 64 KiB, valid JSON and schema. Never partly applied.
export async function loadPolicyFile(path) {
  requireThat(typeof path === 'string' && path.startsWith('/') && resolve(path) === path, `Policy file ${path}: path must be absolute and canonical`);
  let info;
  try { info = await lstat(path); } catch (error) { fail(path, '$', `unreadable (${error.code})`); }
  if (!info.isFile() || info.isSymbolicLink()) fail(path, '$', 'must be a regular file');
  if (info.nlink !== 1) fail(path, '$', 'must have a single link');
  if ((info.mode & 0o777) !== 0o600) fail(path, '$', `mode must be 0600 (is ${(info.mode & 0o777).toString(8)})`);
  if (await realpath(path) !== path) fail(path, '$', 'path must be canonical');
  if (info.size > POLICY_MAX_BYTES) fail(path, '$', `must be at most ${POLICY_MAX_BYTES} bytes`);
  const bytes = await readFile(path);
  let parsed;
  try { parsed = JSON.parse(bytes.toString('utf8')); } catch (error) { fail(path, '$', `malformed JSON (${error.message})`); }
  const policy = validatePolicy(parsed, path);
  return { digest: digest(bytes), policy };
}

// The authority each policy-derived decision carries: the human statement in
// the file, bound to the exact snapshot digest.
export function policyAuthority(snapshot) {
  return { kind: 'human-confirmed', instruction: snapshot.policy.authority.instruction,
    context: `${snapshot.policy.authority.context} (host policy file snapshot ${snapshot.digest})` };
}

// Code-health opt-out applies at dispatch only (#216 option B, design C1).
// The model a new dispatch pins in its admission: the grant's, else the
// policy file's, else the default. Every new dispatch names one explicitly.
export function resolveDispatchModel({ grant = null, policy = null } = {}) {
  const model = grant?.model ?? policy?.policy.model ?? DEFAULT_DISPATCH_MODEL;
  requireThat(validModel(model), 'Dispatch model must be a model name of 1-100 letters, digits, dots, dashes or underscores');
  return model;
}

export function policyOptsOutCodeHealth(snapshot, repository) {
  const list = snapshot?.policy.codeHealthOptOut?.repositories ?? [];
  return list.some(item => item.toLowerCase() === String(repository).toLowerCase());
}

// Auto-extension after exhaustion (spec AC6 Allowance). Returns the new total,
// or null: never lowers, never exceeds maxTotal, nothing once maxTotal is met.
export function autoExtendedAllowance(snapshot, current) {
  const rule = snapshot?.policy.continuationAllowance;
  if (!rule || !Number.isSafeInteger(current) || current >= rule.maxTotal) return null;
  return Math.min(current + rule.autoExtendBy, rule.maxTotal);
}

// A matching CI remedy in the `--ci-remedy-policy` shape. An explicit
// per-workflow policy for the same job/step wins (precedence).
export function policyCiRemedy(snapshot, { workflowId, repository, failedJob, failedStep, explicit = null }) {
  if (explicit && explicit.failedJob === failedJob && explicit.failedStep === failedStep) return explicit;
  const entry = (snapshot?.policy.ciRemedies ?? []).find(item => item.repository.toLowerCase() === String(repository).toLowerCase()
    && item.failedJob === failedJob && item.failedStep === failedStep);
  if (!entry) return explicit;
  return { workflowId, failedJob, failedStep, remedy: entry.remedy, authority: policyAuthority(snapshot) };
}

// Paste-ready snippet (spec AC7, Change C1): only for answers a policy kind
// can express. Returns null for every other answer.
export function policySnippet(fragment, { repository, allowance = null } = {}) {
  let body = null;
  if (fragment?.kind === 'extend-allowance') {
    const total = Number.isSafeInteger(allowance) ? allowance + fragment.by : fragment.by;
    body = { continuationAllowance: { autoExtendBy: fragment.by, maxTotal: total } };
  } else if (fragment?.kind === 'code-health-opt-out') {
    body = { codeHealthOptOut: { repositories: [repository] } };
  } else if (fragment?.kind === 'remedy' && fragment.ci) {
    body = { ciRemedies: [{ repository, failedJob: fragment.ci.failedJob, failedStep: fragment.ci.failedStep, remedy: fragment.text }] };
  }
  if (!body) return null;
  const snippet = { schemaVersion: 1, authority: { instruction: '<your standing instruction>', context: '<why this is pre-authorized>' }, ...body };
  validatePolicy(snippet, 'snippet');
  return { json: JSON.stringify(snippet, null, 2), keys: Object.keys(body) };
}

export const policySnapshotId = snapshot => identity({ digest: snapshot.digest });
