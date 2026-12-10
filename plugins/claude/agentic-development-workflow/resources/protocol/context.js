import { execFile } from 'node:child_process';
import { readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import {
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from 'node:path';
import { promisify } from 'node:util';

import { ProtocolError } from './errors.js';

const executeFile = promisify(execFile);
const CONFIG_NAME = '.agentic-workflow.json';
const SCHEMA_VERSION = 1;
const IDENTIFIER = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/u;
const resolutions = new WeakMap();
const OBJECT_ID = /^[0-9a-fA-F]{40,64}$/u;

// Client or project names never written into filed follow-up issues (#148).
function followUpRedactions(value, label) {
  if (!Array.isArray(value) || value.length > 256 || !value.every(item => typeof item === 'string' && item.trim().length > 1 && item.length <= 200)) {
    throw new Error(`${label} must be a list of at most 256 names, each 2 to 200 characters`);
  }
  return [...value];
}
function reviewerPreferences(value, label) {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return Object.fromEntries(Object.entries(value).map(([provider, entries]) => {
    if (!['codex', 'claude-code'].includes(provider) || !Array.isArray(entries)) {
      throw new Error(`${label} requires arrays for supported native providers`);
    }
    const models = new Set();
    return [provider, entries.map(entry => {
      if (!entry || typeof entry !== 'object' || Object.keys(entry).some(key => !['model', 'reasoningEffort'].includes(key))
        || typeof entry.model !== 'string' || !entry.model.trim() || models.has(entry.model)
        || (entry.reasoningEffort !== undefined && (typeof entry.reasoningEffort !== 'string' || !entry.reasoningEffort.trim()))) {
        throw new Error(`${label}.${provider} requires distinct model IDs and optional reasoning efforts`);
      }
      models.add(entry.model);
      return { ...entry };
    })];
  }));
}

function mutationAdvisory(value, label) {
  if (value === undefined || value === false) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !['packages', 'timeoutMs'].includes(key))) {
    throw new Error(`${label} must be false or an object with packages and timeoutMs`);
  }
  const { packages = [], timeoutMs = 900000 } = value;
  if (!Array.isArray(packages) || packages.some(pkg => typeof pkg !== 'string' || !pkg.trim() || pkg.startsWith('-'))
    || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647) {
    throw new Error(`${label} requires package names or paths and a positive timeout in milliseconds`);
  }
  return { packages: [...packages], timeoutMs };
}

function expandUser(path, environment) {
  if (path === '~') return environment.HOME ?? homedir();
  if (path.startsWith(`~${sep}`)) {
    return resolve(environment.HOME ?? homedir(), path.slice(2));
  }
  return path;
}

async function info(path) {
  try {
    return await stat(path);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

async function canonicalStart(path, environment) {
  const absolute = resolve(expandUser(path, environment));
  const pathInfo = await info(absolute);
  const directory = pathInfo?.isFile() ? dirname(await realpath(absolute)) : absolute;
  return (await info(directory)) === null ? directory : realpath(directory);
}

function isWithin(path, parent) {
  const local = relative(parent, path);
  return local === '' || (!local.startsWith(`..${sep}`) && local !== '..' && !isAbsolute(local));
}

function validateIdentifier(value, label) {
  if (typeof value !== 'string' || !IDENTIFIER.test(value)) {
    throw new Error(
      `${label} must be a nonempty portable slug containing only letters, ` +
      'numbers, dots, underscores, and hyphens'
    );
  }
  if (value === '.' || value === '..' || value.includes('..') || value.endsWith('.lock')) {
    throw new Error(`${label} is not a safe Git-compatible slug: ${value}`);
  }
  return value;
}

export function validateFeatureId(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('featureId must be a nonempty Git-compatible name');
  }
  if (/\s|[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error('featureId must not contain whitespace or control characters');
  }
  const invalidFragments = ['..', '//', '@{', '\\', '~', '^', ':', '?', '*', '['];
  if (
    value === '@'
    || value.startsWith('/')
    || value.startsWith('.')
    || value.startsWith('-')
    || value.endsWith('/')
    || value.endsWith('.')
    || invalidFragments.some((fragment) => value.includes(fragment))
    || value.split('/').some((part) => part.startsWith('.') || part.endsWith('.lock'))
  ) {
    throw new Error(`featureId is not a safe Git-compatible name: ${value}`);
  }
  return value;
}

function validateBranchName(value, label) {
  try {
    return validateFeatureId(value);
  } catch (error) {
    throw new Error(`${label} is invalid: ${error.message}`, { cause: error });
  }
}

function requiredString(mapping, key, label) {
  const value = mapping[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label}.${key} must be a nonempty string`);
  }
  return value.trim();
}

function parseExternalTask(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('externalTask must be an object');
  }
  const taskId = value.id;
  const url = value.url;
  if (taskId !== undefined && taskId !== null && (
    typeof taskId !== 'string' || taskId.trim().length === 0
  )) {
    throw new Error('externalTask.id must be a nonempty string');
  }
  if (url !== undefined && url !== null && (
    typeof url !== 'string' || url.trim().length === 0
  )) {
    throw new Error('externalTask.url must be a nonempty string');
  }
  if ((taskId === undefined || taskId === null) && (url === undefined || url === null)) {
    throw new Error('externalTask must define id or url');
  }
  return {
    id: typeof taskId === 'string' ? taskId.trim() : null,
    url: typeof url === 'string' ? url.trim() : null,
  };
}

async function parseRepositories(value, workspaceRoot, environment) {
  if (
    value === null
    || typeof value !== 'object'
    || Array.isArray(value)
    || Object.keys(value).length === 0
  ) {
    throw new Error('repositories must be a nonempty object');
  }

  const repositories = [];
  const paths = new Map();
  for (const [rawAlias, rawRepository] of Object.entries(value)) {
    const alias = validateIdentifier(rawAlias, 'repository alias');
    if (
      rawRepository === null
      || typeof rawRepository !== 'object'
      || Array.isArray(rawRepository)
    ) {
      throw new Error(`repositories.${alias} must be an object`);
    }
    const rawPath = requiredString(rawRepository, 'path', `repositories.${alias}`);
    const expandedPath = expandUser(rawPath, environment);
    if (isAbsolute(expandedPath)) {
      throw new Error(`repositories.${alias}.path must be workspace-relative`);
    }
    const unresolvedPath = resolve(workspaceRoot, expandedPath);
    if (!isWithin(unresolvedPath, workspaceRoot)) {
      throw new Error(`repositories.${alias}.path escapes the workspace root`);
    }
    const pathInfo = await info(unresolvedPath);
    if (!pathInfo?.isDirectory()) {
      throw new Error(
        `repositories.${alias}.path does not identify an existing directory: ${unresolvedPath}`
      );
    }
    const path = await realpath(unresolvedPath);
    if (!isWithin(path, workspaceRoot)) {
      throw new Error(`repositories.${alias}.path escapes the workspace root`);
    }
    if (paths.has(path)) {
      throw new Error(
        `repositories.${alias} and repositories.${paths.get(path)} resolve to the same path`
      );
    }
    paths.set(path, alias);
    const remote = validateIdentifier(
      rawRepository.remote ?? 'origin',
      `repositories.${alias}.remote`
    );
    const integrationBranch = validateBranchName(
      requiredString(rawRepository, 'integrationBranch', `repositories.${alias}`),
      `repositories.${alias}.integrationBranch`
    );
    if (Object.hasOwn(rawRepository, 'sliceBoundaryMode')) {
      throw new Error(`repositories.${alias}.sliceBoundaryMode is retired; remove it (slices are local checkpoints or open PRs)`);
    }
    // Closed-PR delivery is retired (#209). Existing configurations carry
    // false, which is accepted and ignored; true is refused.
    if (Object.hasOwn(rawRepository, 'keepPullRequestsClosed')) {
      if (typeof rawRepository.keepPullRequestsClosed !== 'boolean') {
        throw new Error(`repositories.${alias}.keepPullRequestsClosed must be boolean`);
      }
      if (rawRepository.keepPullRequestsClosed) {
        throw new Error(`repositories.${alias}.keepPullRequestsClosed is retired: closed-PR delivery was removed (#209); remove the key, PRs stay open (draft or ready)`);
      }
    }
    const releaseBranch = validateBranchName(
      rawRepository.releaseBranch ?? integrationBranch,
      `repositories.${alias}.releaseBranch`
    );
    const rawFeatureBase = rawRepository.featureBaseSha;
    let featureBaseSha = null;
    if (rawFeatureBase !== undefined && rawFeatureBase !== null) {
      if (typeof rawFeatureBase !== 'string' || !OBJECT_ID.test(rawFeatureBase)) {
        throw new Error(
          `repositories.${alias}.featureBaseSha must be a full hexadecimal object ID`
        );
      }
      featureBaseSha = rawFeatureBase.toLowerCase();
    }
    repositories.push({
      alias,
      path,
      remote,
      integrationBranch,
      releaseBranch,
      ...(rawRepository.reviewerPreferences === undefined ? {} : {
        reviewerPreferences: reviewerPreferences(rawRepository.reviewerPreferences, `repositories.${alias}.reviewerPreferences`),
      }),
      ...(rawRepository.mutationAdvisory === undefined ? {} : {
        mutationAdvisory: mutationAdvisory(rawRepository.mutationAdvisory, `repositories.${alias}.mutationAdvisory`),
      }),
      ...(rawRepository.followUpRedactions === undefined ? {} : {
        followUpRedactions: followUpRedactions(rawRepository.followUpRedactions, `repositories.${alias}.followUpRedactions`),
      }),
      featureBaseSha,
    });
  }
  return repositories;
}

function selectRepository(repositories, start, repositoryAlias) {
  if (repositoryAlias !== null) {
    const repository = repositories.find((item) => item.alias === repositoryAlias);
    if (repository) return repository;
    const known = repositories.map((item) => item.alias).join(', ');
    throw new Error(
      `Unknown repository alias ${JSON.stringify(repositoryAlias)}; configured aliases: ${known}`
    );
  }
  if (repositories.length === 1) return repositories[0];

  const matches = repositories
    .filter((item) => isWithin(start, item.path))
    .sort((left, right) => right.path.split(sep).length - left.path.split(sep).length);
  if (matches.length === 0) {
    throw new Error(
      'Current path does not identify a configured repository; pass a repository alias'
    );
  }
  return matches[0];
}

async function findWorkspaceConfig(start) {
  let current = start;
  while (true) {
    const candidate = resolve(current, CONFIG_NAME);
    if ((await info(candidate))?.isFile()) return candidate;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

async function runGit(args, cwd, { gitExecutable, environment, exec }) {
  if (typeof gitExecutable !== 'string' || gitExecutable.length === 0) {
    throw new Error('Git executable is unavailable for legacy workflow-context resolution');
  }
  try {
    const result = await exec(gitExecutable, ['-C', cwd, ...args], {
      encoding: 'utf8',
      env: { ...environment },
      maxBuffer: 10 * 1024 * 1024,
      timeout: 20_000,
    });
    return result.stdout.trim();
  } catch (error) {
    throw new Error(
      error?.stderr?.trim() || error?.stdout?.trim() || error?.message || 'Git command failed',
      { cause: error }
    );
  }
}

async function legacyContext(start, options) {
  const root = await realpath(await runGit(
    ['rev-parse', '--show-toplevel'],
    start,
    options
  ));
  const branch = await runGit(['branch', '--show-current'], root, options);
  if (branch.length === 0) {
    throw new Error(`Cannot derive legacy feature identity from detached HEAD in ${root}`);
  }
  const repository = {
    alias: 'repository',
    path: root,
    remote: 'origin',
    integrationBranch: '',
    releaseBranch: '',
    featureBaseSha: null,
  };
  return {
    schemaVersion: SCHEMA_VERSION,
    mode: 'legacy',
    workspaceRoot: root,
    configPath: null,
    featureId: branch,
    featureHome: resolve(root, 'docs', 'issues', branch),
    externalTask: null,
    multiRepository: false,
    repository,
    repositories: [repository],
  };
}

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read JSON file ${path}: ${error.message}`, { cause: error });
  }
}

// Keep discovery inputs private so the public context JSON contract stays identical.
// Capture the parsed meaning at resolution time, not a later read of mutable data.
function authorityContext(context) {
  return JSON.stringify({
    mode: context.mode, workspaceRoot: context.workspaceRoot, configPath: context.configPath,
    featureId: context.featureId, featureHome: context.featureHome,
    selected: context.repository?.alias,
    repositories: [...context.repositories].sort((a, b) => a.alias.localeCompare(b.alias)).map(item => ({
      alias: item.alias, path: item.path, remote: item.remote ?? 'origin',
      integrationBranch: item.integrationBranch ?? null,
      releaseBranch: item.releaseBranch ?? item.integrationBranch ?? null,
      reviewerPreferences: item.reviewerPreferences ?? {}, mutationAdvisory: item.mutationAdvisory ?? null, featureBaseSha: item.featureBaseSha ?? null,
    })),
  });
}

export function workflowContextGuard(context) {
  const resolution = resolutions.get(context);
  // Direct embedders may supply an explicit in-memory context. Resolved contexts
  // must preserve their discovery provenance; cloning one is not a live resolver.
  if (!resolution) return async () => {
    if (context.mode || context.configPath) throw new ProtocolError('WORKFLOW_CONTEXT_ERROR',
      'Workflow context discovery is unavailable; resolve the original request again');
  };
  return async (gitExecutable = resolution.options.gitExecutable) => {
    const current = await resolveWorkflowContext({ ...resolution.options, gitExecutable });
    if (authorityContext(context) !== resolution.identity || authorityContext(current) !== resolution.identity) {
      throw new ProtocolError('WORKFLOW_CONTEXT_ERROR',
        'Workspace configuration changed; resolve the original request and review current authority again');
    }
  };
}

// Resolve a discovered context again with its original options, for example
// after GateReeve itself wrote the workspace configuration (run.start).
export async function reresolveWorkflowContext(context) {
  const resolution = resolutions.get(context);
  if (!resolution) throw new ProtocolError('WORKFLOW_CONTEXT_ERROR',
    'Workflow context discovery is unavailable; resolve the original request again');
  return resolveWorkflowContext(resolution.options);
}

export async function resolveWorkflowContext({
  cwd = process.cwd(),
  repository = null,
  gitExecutable = 'git',
  environment = process.env,
  exec = executeFile,
} = {}) {
  const requestedPath = resolve(expandUser(cwd, environment));
  const retain = context => {
    resolutions.set(context, { identity: authorityContext(context),
      options: { cwd: requestedPath, repository, gitExecutable, environment, exec } });
    return context;
  };
  try {
    const start = await canonicalStart(requestedPath, environment);
    const configPath = await findWorkspaceConfig(start);
    if (configPath === null) {
      return retain(await legacyContext(start, { gitExecutable, environment, exec }));
    }

    const raw = await readJson(configPath);
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`${configPath} must contain a JSON object`);
    }
    if (raw.schemaVersion !== SCHEMA_VERSION) {
      throw new Error(`${configPath} schemaVersion must be ${SCHEMA_VERSION}`);
    }
    const workspaceRoot = await realpath(dirname(configPath));
    const canonicalConfigPath = await realpath(configPath);
    const featureId = validateFeatureId(raw.featureId);
    const repositories = await parseRepositories(
      raw.repositories,
      workspaceRoot,
      environment
    );
    const selectedRepository = selectRepository(repositories, start, repository);
    return retain({
      schemaVersion: SCHEMA_VERSION,
      mode: 'configured',
      workspaceRoot,
      configPath: canonicalConfigPath,
      featureId,
      featureHome: resolve(workspaceRoot, 'docs', 'issues', featureId),
      externalTask: parseExternalTask(raw.externalTask),
      multiRepository: repositories.length > 1,
      repository: selectedRepository,
      repositories,
    });
  } catch (error) {
    if (error instanceof ProtocolError) throw error;
    throw new ProtocolError(
      'WORKFLOW_CONTEXT_ERROR',
      error?.message || 'Cannot resolve workflow context',
      { cwd: requestedPath, repository },
      { cause: error }
    );
  }
}
