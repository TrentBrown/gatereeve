// Trusted local Warren runtime source locator. Warren's local provider now
// uses a private per-run git directory with project objects as alternates.
// Neither the workload's candidate pins nor an issue choose the host path.
import { lstat,realpath } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { requireThat } from './contracts.js';
import { sourceGit } from './git-source.js';
import { githubRepository } from './github-issues.js';
import { requireGovernedDeliveryCapability } from './warren-api.js';

const ID=/^run_[A-Za-z0-9]+$/u;
async function directory(path){
  const info=await lstat(path);
  requireThat(info.isDirectory()&&!info.isSymbolicLink()&&await realpath(path)===path,
    'Warren local runtime directory is not the expected real path');
  return path;
}
export async function observeWarrenLocalRepository({client,ledger,workflowId,writer,dataRoot,alias='app'}){
  const {admission,lifecycle}=ledger.status(workflowId),p=admission.preparation;
  requireThat(!lifecycle.cancelled&&lifecycle.active===writer.runId
    && lifecycle.workloads.at(-1)?.requestId===writer.requestId&&ID.test(writer.runId),
  'Warren local source requires an active admitted workload');
  const instance=await client.instance();
  requireGovernedDeliveryCapability(instance);
  requireThat(instance.runtime==='local','Only the qualified Warren local runtime source layout is supported');
  const {run}=await client.run(writer.runId);
  const sandbox='local-'+writer.runId;
  requireThat(run?.id===writer.runId&&run.projectId===admission.warren.projectId
    && run.sandboxId===sandbox&&run.deliveryMode==='governed'
    && run.agentEndedAt===null&&run.state==='running'&&run.workspaceReadyAt
    && run.branch===p.source.branch&&run.ref===p.source.target,
  'Warren did not identify the exact active local sandbox');
  const root=await directory(resolve(dataRoot));
  const local=await directory(join(root,'local'));
  const path=await directory(join(await directory(join(local,'workspaces')),sandbox));
  const expectedCommon=await directory(join(await directory(join(local,'gitdirs')),sandbox));
  const repository={alias,path,remote:'origin'};
  requireThat((await sourceGit(repository,['rev-parse','--show-toplevel'])).trim()===path
    && await realpath(resolve(path,(await sourceGit(repository,['rev-parse','--git-common-dir'])).trim()))===expectedCommon,
  'Warren local workspace does not resolve to its own private git directory');
  const remote=(await sourceGit(repository,['config','--get','remote.origin.url'])).trim();
  requireThat(githubRepository(remote,path)===p.repository,'Warren local workspace remote differs from admission');
  const current=ledger.status(workflowId).lifecycle;
  requireThat(!current.cancelled&&current.active===writer.runId&&current.workloads.at(-1)?.requestId===writer.requestId,
    'Warren local source association changed during observation');
  return repository;
}
