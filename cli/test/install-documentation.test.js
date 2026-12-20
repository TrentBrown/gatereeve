import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const repositoryRoot = resolve(import.meta.dirname, '../..');

function normalizeWhitespace(value) {
  return value.replace(/\\\s*\n/g, ' ').replace(/\s+/g, ' ').trim();
}

test('documents the verified native plugin lifecycle for both managers', async () => {
  const guide = await readFile(resolve(repositoryRoot, 'INSTALL.md'), 'utf8');
  const contracts = JSON.parse(
    await readFile(
      resolve(repositoryRoot, 'plugin-src/contracts/platform-contracts.json'),
      'utf8'
    )
  );
  const normalizedGuide = normalizeWhitespace(guide);

  const requiredCommands = [
    contracts.codex.commands.marketplaceAdd,
    contracts.codex.commands.marketplaceUpdate,
    contracts.codex.commands.marketplaceRemove,
    contracts.codex.commands.pluginInstallOrRefresh,
    contracts.codex.commands.pluginRemove,
    contracts.claudeCode.commands.marketplaceAdd,
    contracts.claudeCode.commands.marketplaceUpdate,
    contracts.claudeCode.commands.marketplaceRemove,
    contracts.claudeCode.commands.pluginInstall,
    contracts.claudeCode.commands.pluginUpdate,
    contracts.claudeCode.commands.pluginRemove,
  ];

  for (const command of requiredCommands) {
    assert.ok(
      normalizedGuide.includes(command.join(' ')),
      `INSTALL.md must document: ${command.join(' ')}`
    );
  }

  for (const heading of [
    'Pause or resume the workflow at any time',
    'Choose your platform and agent',
    'Easy install from a ZIP',
    'Trust the Codex activation hook',
    'Configure the workflow once',
    'Run doctor in each installed agent',
    'Roll back an upgrade',
    'Uninstall',
  ]) {
    assert.match(guide, new RegExp(`^## .*${heading}`, 'm'));
  }

  assert.doesNotMatch(guide, /legacy\/install\.sh/);
  assert.match(guide, /### macOS/);
  assert.match(guide, /### Ubuntu or Ubuntu on WSL/);
  assert.match(guide, /Codex,\s*Claude Code, or both/);
  assert.match(
    guide,
    /claude plugin disable agentic-development-workflow@quality-code --scope user/
  );
  assert.match(
    guide,
    /claude plugin enable agentic-development-workflow@quality-code --scope user/
  );
  assert.match(guide, /Plugins Directory in the Codex desktop application/);
  assert.match(guide, /### Alternative: private Git-backed marketplace/);
  assert.match(
    guide,
    /does not require access to\s+the plugin source repository/
  );
  assert.match(guide, /Unpacking the ZIP does \*\*not\*\* install the plugin/);
  assert.match(
    guide,
    /do not require this exact\s+`~\/\.local\/share\/quality-code` path/
  );
  assert.match(
    guide,
    /Continue with section 5 to perform the separate marketplace\s+registration and plugin installation steps/
  );
  assert.match(guide, /codex plugin marketplace add "\$MARKETPLACE_ROOT"/);
  assert.match(
    guide,
    /claude plugin marketplace add "\$MARKETPLACE_ROOT" --scope user/
  );
  assert.match(guide, /docs\/PLUGIN-SMOKE-TEST\.md/);
  assert.ok(
    normalizedGuide.includes(
      'Do not manually delete plugin caches, create skill symlinks'
    )
  );
});

test('keeps every documented bash block syntactically valid', async () => {
  const documents = await Promise.all([
    readFile(resolve(repositoryRoot, 'INSTALL.md'), 'utf8'),
    readFile(resolve(repositoryRoot, 'docs/PLUGIN-SMOKE-TEST.md'), 'utf8'),
  ]);
  const blocks = documents.flatMap((document) =>
    [...document.matchAll(/```bash\n([\s\S]*?)```/g)].map(
      (match) => match[1].replace(/<[A-Z_]+>/g, 'documented-placeholder')
    )
  );

  assert.ok(blocks.length >= 10, 'expected the install guide command blocks');
  for (const [index, block] of blocks.entries()) {
    const result = spawnSync('bash', ['-n'], {
      input: block,
      encoding: 'utf8',
    });
    assert.equal(
      result.status,
      0,
      `bash block ${index + 1} is invalid: ${result.stderr}`
    );
  }
});

test('connects installation, operational guidance, and visual orientation', async () => {
  const [readme, installGuide, userGuide] = await Promise.all([
    readFile(resolve(repositoryRoot, 'README.md'), 'utf8'),
    readFile(resolve(repositoryRoot, 'INSTALL.md'), 'utf8'),
    readFile(resolve(repositoryRoot, 'USER-GUIDE.md'), 'utf8'),
  ]);

  assert.match(readme, /\[`USER-GUIDE\.md`\]\(USER-GUIDE\.md\)/);
  assert.match(
    installGuide,
    /\[first-feature walkthrough in `USER-GUIDE\.md`\]\(USER-GUIDE\.md#your-first-feature\)/
  );
  assert.match(userGuide, /^# Using the Agentic Development Workflow$/m);
  assert.match(userGuide, /^## Your first feature$/m);
  assert.match(userGuide, /Optional visual orientation/);
  assert.match(userGuide, /\[`workflow site`\]\(workflow-site\/index\.html\)/);
  assert.match(userGuide, /human on the loop/i);
  assert.match(userGuide, /docs\/issues\/<featureId>\//);
  assert.match(userGuide, /Run the workflow boundary for this slice/);
  assert.match(userGuide, /New\s+runs default to local slice delivery/);
  assert.match(userGuide, /gatereeve slice integrate/);
  assert.match(userGuide, /--slice-delivery hosted/);
});


test('operational guidance separates local slice authority from hosted PR actions in both rigors', async () => {
  const resource = path => readFile(resolve(repositoryRoot, 'plugin-src/shared/resources', path), 'utf8');
  const [light, boundary, review, workflow, workspace, protocol] = await Promise.all([
    resource('commands/light-run.md'), resource('commands/pr-boundary.md'), resource('commands/pr-review.md'),
    resource('policy/WORKFLOW.md'), resource('policy/WORKSPACE-CONTEXT.md'), resource('PROTOCOL.md'),
  ]);
  assert.match(light, /New runs default to `sliceDelivery: local`/u);
  // Delivery follows the procedure the core names (issue #220).
  assert.match(light, /the core chooses it from the run's recorded state, never the agent/u);
  assert.match(light, /`delivery-local-slice\.md` for a `SLICE` under local slice delivery[\s\S]*?`slice\.integrate`;[\s\S]*?no intermediate PR, hosted CI, `review\.publish` or `merge\.prepare`/u);
  assert.match(light, /`delivery-hosted\.md` for a standalone hosted SLICE or final FEATURE:[\s\S]*?`review\.publish`/u);
  assert.match(light, /## 6\. Merge \(hosted delivery only\)/u);
  // pr-boundary.md holds requirements only and defers delivery to the named procedure.
  assert.match(boundary, /follow\s+the procedure that `next` \(or `status`\) names in `delivery\.procedure`/u);
  for (const step of [/candidate.ready|readiness/u, /review\.select and review\.execute/u, /dependency-scan/u, /round policy/u, /purpose: "code-health"/u, /delivery\.resume/u, /never authorizes the final release\s+merge/u])
    assert.match(boundary, step);
  for (const delivery of [/push once/iu, /open or update the PR/iu, /keepPullRequestsClosed/u, /closed PR/iu, /merge\.execute/u, /review\.publish/u])
    assert.doesNotMatch(boundary, delivery);
  const [local, hosted, managed] = await Promise.all(['local-slice', 'hosted', 'warren-managed'].map(mode => resource(`commands/delivery-${mode}.md`)));
  for (const step of [/`slice\.integrate`/u, /`slice\.read`/u, /`slice\.tag`/u, /`slice\.backup`[\s\S]*?explicit human authorization/u, /next slice/u, /Do not push \(the only push is a `slice\.backup`/u])
    assert.match(local, step);
  for (const step of [/push the exact candidate head once/u, /one `ci` Verification/u, /re-run the `code-health` check in that final `ci`/u, /one\s+paired delta round/u,
    /`review\.publish`/u, /Lead with the GitHub PR link/u, /managed labels/u, /`authorize-merge`/u, /`EXTERNAL_BLOCKER`/u, /\*\*before\*\* publishing/u, /`ready`/u, /`goal\.park`/u, /PR watcher/u])
    assert.match(hosted, step);
  for (const step of [/`warren handoff --cwd <workspace>`/u, /`await-delivery`/u, /original passing local code-health receipt/u, /`unsupported`/u,
    /Never push, open, update or merge a PR, run `review\.publish`/u, /record `goal\.park` without `pr`/u, /Do\s+not open a PR to park behind/u, /delivery-local-slice\.md/u])
    assert.match(managed, step);
  assert.doesNotMatch(managed, /re-run the `code-health` check/u);
  assert.match(review, /a local SLICE retains them in the workflow store for\s+`slice\.integrate`/u);
  assert.match(workflow, /`delivery-local-slice\.md`[\s\S]*?`delivery-hosted\.md`[\s\S]*?`delivery-warren-managed\.md`/u);
  assert.match(workflow, /Under local slice delivery, `slice.integrate`[\s\S]*?Under hosted[\s\S]*?`delegation.apply`/u);
  assert.match(workspace, /For local slice delivery, keep the feature\/integration branch[\s\S]*?For hosted slice delivery/u);
  assert.match(protocol, /Under recorded local slice delivery, `slice.integrate`[\s\S]*?In hosted[\s\S]*?`delegation.apply`/u);
  const ciProcedure = protocol.split('**CI after review convergence.**')[1].split('Every Verification result')[0];
  assert.match(ciProcedure, /For a `SLICE` under recorded local[\s\S]*?do not push or record hosted CI merely for that slice/u);
  assert.match(ciProcedure, /For standalone hosted SLICE or final FEATURE delivery, after the scope converges,\s+push once[\s\S]*?in a Warren-managed workload the agent never\s+pushes/u);
  assert.match(ciProcedure, /A local SLICE defers that requirement to the final[\s\S]*?FEATURE boundary/u);
  const done = await resource('protocol/DEFINITION-OF-DONE.md');
  assert.match(done, /For hosted SLICE and final FEATURE delivery,[\s\S]*?hosted CI planned/u);
  assert.match(done, /For a local SLICE,[\s\S]*?hosted CI is deferred to the[\s\S]*?final FEATURE boundary/u);
  const goalSkill = await readFile(resolve(repositoryRoot, 'plugin-src/shared/skills/goal/SKILL.md'), 'utf8');
  for (const text of [goalSkill, workflow]) {
    assert.match(text, /local[\s\S]*?verification or independent reviews[\s\S]*?review\.progress/u);
    assert.match(text, /hosted[\s\S]*?CI or review bots[\s\S]*?on an existing PR, wait with a PR watcher/iu);
  }
});
