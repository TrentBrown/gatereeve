import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import { createCoordinatedPublicationAdapters } from '../src/plugin/coordinated-publication.js';
import { assertCoordinatedRelease, PUBLICATION_SURFACES } from '../src/plugin/coordinated-release.js';
import { finalizeHostedPublicationV2, verifyHostedPublicationPacket } from '../src/plugin/hosted-publication-v2.js';
import { writeCliPackage } from './helpers/cli-package-fixture.js';
import { hostedPublicationFixture, sha256, source } from './helpers/hosted-publication-fixture.js';

const run = promisify(execFile);
const cliBin = resolve(import.meta.dirname, '../bin/workflow.js');
const now = () => new Date('2026-08-30T20:04:00.000Z');

async function finalize(value, cliPackagePath) {
  return finalizeHostedPublicationV2({
    trustedRecordPath: value.trustedRecordPath,
    pluginRoot: value.pluginRoot,
    pluginIntegrityPath: value.pluginIntegrityPath,
    desktopDmgPath: value.dmgPath,
    desktopEvidencePaths: value.evidencePaths,
    currentUpdateManifestPath: value.currentUpdateManifestPath,
    outputRoot: value.outputRoot,
    cliPackagePath,
    now,
  });
}

// The plan template before #271, kept literally: a record without a CLI
// package must still render exactly this text.
function planBefore271(record) {
  return [
    `# GateReeve ${record.source.tag} publication plan`, '',
    `- Release ID: \`${record.releaseId}\``,
    `- Version: \`${record.version}\``,
    `- Source commit: \`${record.source.commit}\``,
    `- Plugin candidate SHA-256: \`${record.candidates.plugin.artifact.sha256}\``,
    `- Desktop DMG SHA-256: \`${record.candidates.desktop.artifact.sha256}\``,
    ...record.candidates.desktop.verification.evidence.map((item) => `- Desktop ${item.architecture} evidence SHA-256: \`${item.sha256}\``),
    `- Desktop trust: \`${record.candidates.desktop.trust.status}\``,
    ...record.candidates.desktop.trust.evidence.map((item) => `- Trust evidence: \`${item}\``),
    `- Checksum asset SHA-256: \`${record.publication.outputs.checksums.sha256}\``,
    `- Update manifest SHA-256: \`${record.publication.outputs.updateManifest.sha256}\``,
    `- Update manifest base SHA-256: \`${record.publication.inputs.updateManifest.sha256}\``,
    '- GitHub release: public prerelease with the exact DMG and SHA256SUMS assets',
    '- Update destination: `TrentBrown/gatereeve:main/workflow-site/releases/desktop.json` via an exact generated pull request',
    '- Early Access verification: `https://gatereeve.pages.dev/releases/desktop.json`',
    '', '## Deterministic publication order', '',
    ...PUBLICATION_SURFACES.map((surface, index) => `${index + 1}. ${surface}`), '',
    'Retries must converge this exact tag, source commit, and candidate identity. Completed surfaces are never deleted, replaced, or republished.', '',
  ].join('\n');
}

test('R4 finalization seals the stamped CLI package, its digest in the plan and an unchanged SHA256SUMS', async () => {
  const value = await hostedPublicationFixture();
  try {
    const path = await writeCliPackage(join(value.root, 'cli-package'), { tag: source.tag, sourceCommit: source.commit });
    const bytes = await readFile(path);
    const result = await finalize(value, path);
    const { projected } = await verifyHostedPublicationPacket(result.recordPath);
    const filename = 'quality-code-gatereeve-0.1.0-rc.9.tgz';
    assert.deepEqual(projected.candidates.cli, {
      path: `cli/${filename}`, filename, bytes: bytes.length, sha256: sha256(bytes), version: '0.1.0-rc.9',
    });
    assert.deepEqual(await readFile(join(result.outputRoot, 'cli', filename)), bytes);
    const plan = await readFile(result.planPath, 'utf8');
    assert.match(plan, new RegExp(`- CLI package SHA-256: \`${sha256(bytes)}\` \\(\`${filename.replaceAll('.', '\\.')}\`\\)`, 'u'));
    assert.match(plan, /exact DMG, CLI package and SHA256SUMS assets/u);
    const sums = await readFile(join(result.outputRoot, 'publication/SHA256SUMS'), 'utf8');
    assert.equal(sums, `${projected.candidates.desktop.artifact.sha256}  ${projected.candidates.desktop.artifact.filename}\n`);
    await writeFile(join(result.outputRoot, 'cli', filename), 'changed');
    await assert.rejects(verifyHostedPublicationPacket(result.recordPath), /packet changed: cli\//u);
    const malformed = structuredClone(projected);
    malformed.candidates.cli.path = 'desktop/other.tgz';
    assert.throws(() => assertCoordinatedRelease(malformed), /CLI package candidate is invalid/u);
  } finally {
    await rm(value.root, { recursive: true, force: true });
  }
});

test('R4 a record without a CLI package renders the plan text from before #271 and verifies', async () => {
  const value = await hostedPublicationFixture();
  try {
    const result = await finalize(value, null);
    const { projected } = await verifyHostedPublicationPacket(result.recordPath);
    assert.equal('cli' in projected.candidates, false);
    assert.equal(await readFile(result.planPath, 'utf8'), planBefore271(projected));
    const sums = await readFile(join(result.outputRoot, 'publication/SHA256SUMS'), 'utf8');
    assert.equal(sums.trim().split('\n').length, 1);
  } finally {
    await rm(value.root, { recursive: true, force: true });
  }
});

test('R4 a mismatched CLI package stops finalization before anything is sealed', async () => {
  const value = await hostedPublicationFixture();
  try {
    const path = await writeCliPackage(join(value.root, 'cli-package'), {
      tag: source.tag, sourceCommit: source.commit, record: { schemaVersion: 1, tag: source.tag, version: '0.1.0-rc.9', sourceCommit: 'f'.repeat(40) },
    });
    await assert.rejects(finalize(value, path), /release record does not name/u);
    await assert.rejects(readFile(join(value.outputRoot, 'release-record.json')), { code: 'ENOENT' });
  } finally {
    await rm(value.root, { recursive: true, force: true });
  }
});

test('R4 the Desktop prerelease uploads the CLI package and refuses a release whose CLI asset differs', async () => {
  const value = await hostedPublicationFixture();
  try {
    const path = await writeCliPackage(join(value.root, 'cli-package'), { tag: source.tag, sourceCommit: source.commit });
    const result = await finalize(value, path);
    const { projected, root } = await verifyHostedPublicationPacket(result.recordPath);
    const cli = projected.candidates.cli;
    const asset = (identity, digest = identity.sha256) => ({ name: identity.filename, size: identity.bytes, digest: `sha256:${digest}` });
    const published = {
      tag_name: source.tag, prerelease: true, target_commitish: source.commit, html_url: 'https://example.test/release',
      assets: [asset(projected.candidates.desktop.artifact), asset(projected.publication.outputs.checksums), asset(cli)],
    };
    let release = null;
    const commands = [];
    const adapters = createCoordinatedPublicationAdapters({
      record: projected, repositoryRoot: root, workspaceRoot: root, planSha256: 'a'.repeat(64),
      request: async ({ endpoint }) => { assert.match(endpoint, /releases\/tags\//u); return release; },
      runner: (executable, args) => { commands.push([executable, ...args]); release = published; },
    });
    await adapters.desktopPrerelease.converge({ record: projected });
    assert.equal(commands.length, 1);
    assert.ok(commands[0].includes(resolve(root, cli.path)), 'gh release create uploads the CLI package');
    release = { ...published, assets: [published.assets[0], published.assets[1], asset(cli, 'f'.repeat(64))] };
    await assert.rejects(adapters.desktopPrerelease.preflight(projected), new RegExp(`Existing GitHub asset differs: ${cli.filename.replaceAll('.', '\\.')}`, 'u'));
  } finally {
    await rm(value.root, { recursive: true, force: true });
  }
});

test('R4 plugin release finalize-hosted --cli-package seals the package through the command', async () => {
  const value = await hostedPublicationFixture();
  try {
    const path = await writeCliPackage(join(value.root, 'cli-package'), { tag: source.tag, sourceCommit: source.commit });
    const { stdout } = await run(process.execPath, [cliBin, 'plugin', 'release', 'finalize-hosted',
      '--trusted-record', value.trustedRecordPath, '--plugin-root', value.pluginRoot,
      '--plugin-integrity', value.pluginIntegrityPath, '--desktop-dmg', value.dmgPath,
      '--desktop-evidence', ...value.evidencePaths, '--current-update-manifest', value.currentUpdateManifestPath,
      '--output-root', value.outputRoot, '--cli-package', path, '--json']);
    const result = JSON.parse(stdout);
    const { projected } = await verifyHostedPublicationPacket(result.recordPath);
    assert.equal(projected.candidates.cli.sha256, sha256(await readFile(path)));
    assert.match(await readFile(result.planPath, 'utf8'), /CLI package SHA-256/u);
  } finally {
    await rm(value.root, { recursive: true, force: true });
  }
});
