import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { withScratch, scratchEnvironment } from '../../storage/scratch.js';
import { createClaudeCodeAgentAdapter, createCodexAgentAdapter, findExecutable } from '../local-agent-adapters.js';
import { ProtocolError } from '../errors.js';
import { HIGH_CAPABILITY_PROFILE, validateEvaluatorCapability } from '../agent-workflow.js';
import { requireThat, text } from './contracts.js';

const execute = promisify(execFile);
function configurationError(category, message, details) {
  return new ProtocolError('AGENT_PROVIDER_CONFIGURATION', message, { ...details, category });
}

// Resolve once per dispatch. Keep the launcher's own path (a symlink or
// wrapper can be significant) and never accept a path or environment from
// the request. Discovery exposes neither the environment nor raw CLI output.
export async function discoverReviewer(provider, environment = process.env) {
  requireThat(['codex', 'claude-code'].includes(provider), 'Select codex or claude-code for reviewer discovery');
  const executable = findExecutable(provider === 'codex' ? 'codex' : 'claude', environment.PATH);
  if (!executable) throw configurationError('missing-executable', `Reviewer unavailable. Check the GateReeve host PATH for ${provider}.`, { provider });
  return withScratch({ purpose: 'reviewer-discovery' }, async scratch => {
    const options = { cwd: scratch.path, env: await scratchEnvironment(scratch, environment),
      timeout: 15000, maxBuffer: 16 * 1024 * 1024, killSignal: 'SIGKILL' };
    let version;
    try {
      const { stdout } = await execute(executable, ['--version'], options);
      version = stdout.trim().match(/^(?:codex-cli )?(\d+\.\d+\.\d+[-.\w]*)/u)?.[1];
      if (!version) throw new Error();
    } catch {
      throw configurationError('version-unavailable', `Cannot identify ${provider} at ${executable}. Check the installation and PATH on the GateReeve host.`, { provider, executable });
    }
    const runtime = { provider, executable, version };
    // Claude Code does not expose a corresponding account model catalog.
    if (provider === 'claude-code') return { ...runtime, models: null };
    try {
      const { stdout } = await execute(executable, ['debug', 'models'], options);
      const models = JSON.parse(stdout).models.map(row => ({
        model: row.slug, visibility: row.visibility,
        reasoningEfforts: row.supported_reasoning_levels.map(level => level.effort),
      }));
      if (!models.length || models.some(row => typeof row.model !== 'string'
        || row.reasoningEfforts.some(value => typeof value !== 'string'))) throw new Error();
      return { ...runtime, models };
    } catch {
      throw configurationError('catalog-unavailable', `Cannot read the Codex model catalog from ${executable} (${version}). Check the CLI version, account and PATH, then run gatereeve review discover codex.`, runtime);
    }
  });
}

export async function prepareReviewer(runtime, { provider, model, reasoningEffort = 'high' }) {
  const supplied = runtime.evaluators?.[provider] ?? runtime.evaluator;
  if (supplied) return supplied;
  requireThat(!runtime.warrenCheckpoint, 'Managed Warren reviews require the qualified scoped native host transport');
  text(model, 'Evaluator model');
  validateEvaluatorCapability(HIGH_CAPABILITY_PROFILE, reasoningEffort);
  const environment = { ...process.env };
  const { executable, version, models } = await discoverReviewer(provider, environment);
  const source = `${provider} ${version} at ${executable}`;
  const details = { provider, executable, version, model, reasoningEffort };
  if (models) {
    const entry = models.find(row => row.model === model);
    const remedy = 'Check the CLI version, account and PATH with gatereeve review discover codex before retrying.';
    if (!entry) throw configurationError('unsupported-model', `Evaluator unavailable: unsupported-model. ${source} does not list ${model}. ${remedy}`, details);
    if (!entry.reasoningEfforts.includes(reasoningEffort)) throw configurationError('unsupported-effort',
      `Evaluator unavailable: unsupported-effort. ${source} does not list ${reasoningEffort} for ${model}. ${remedy}`, details);
  }
  const create = provider === 'codex' ? createCodexAgentAdapter : createClaudeCodeAgentAdapter;
  const adapter = create({ executable, environment, model, reasoningEffort });
  return { ...adapter, async runStage(...args) {
    try { return await adapter.runStage(...args); }
    catch (error) {
      if (error.code !== 'AGENT_PROVIDER_CONFIGURATION') throw error;
      const message = `${error.message} Requested ${model} (${reasoningEffort}) through ${source}. Check account access and rerun gatereeve review discover ${provider}.`;
      const failure = configurationError(error.providerFailure?.category ?? 'configuration-or-execution', message, details);
      failure.providerFailure = error.providerFailure;
      throw failure;
    }
  } };
}
