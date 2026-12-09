// Shared schema-v2 hosted-publication fixture: a trusted lifecycle, its
// Plugin candidate, final DMG and native evidence (moved from
// hosted-publication-v2.test.js for reuse by the CLI package tests).
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  aggregateNativeTrustEvidenceV2,
  NATIVE_TRUST_REQUIRED_CHECKS_V2,
  trustDigest,
} from '../../src/plugin/native-trust-evidence-v2.js';
import { buildTrustedReleaseLifecycleV2 } from '../../src/plugin/trusted-release-lifecycle-v2.js';
import { writePluginCandidateFixture } from './plugin-candidate.js';

export const source = {
  repository: 'https://github.com/TrentBrown/gatereeve',
  tag: 'v0.1.0-rc.9',
  commit: '1234567890abcdef1234567890abcdef12345678',
};

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

export async function hostedPublicationFixture() {
  const root = await mkdtemp(join(tmpdir(), 'gatereeve-hosted-publication-'));
  const pluginRoot = join(root, 'plugin');
  const pluginIntegrityPath = await writePluginCandidateFixture({ root: pluginRoot, source });
  const dmgContent = Buffer.from('final trusted universal dmg\n');
  const dmgPath = join(root, `GateReeve-${source.tag.slice(1)}-macos-universal.dmg`);
  await writeFile(dmgPath, dmgContent);
  const submittedArtifact = {
    filename: dmgPath.split('/').at(-1),
    bytes: 20,
    sha256: 'b'.repeat(64),
  };
  const artifact = {
    filename: dmgPath.split('/').at(-1),
    bytes: dmgContent.length,
    sha256: sha256(dmgContent),
  };
  const notarization = {
    attemptId: '11111111-1111-1111-1111-111111111111',
    requestId: '22222222-2222-2222-2222-222222222222',
    status: 'Accepted',
  };
  const trust = {
    status: 'developer-id-notarized',
    identity: 'Developer ID Application: Trent Brown (ABCDEFGHIJ)',
    teamId: 'ABCDEFGHIJ',
    hardenedRuntime: true,
    secureTimestamp: true,
    notarizationId: notarization.requestId,
    notarizationStatus: 'Accepted',
    stapled: true,
    gatekeeperAccepted: true,
    evidence: [
      'codesign:Developer ID Application: Trent Brown (ABCDEFGHIJ)',
      `notarytool:${notarization.requestId}`,
      'stapler:validated',
      'spctl:accepted',
    ],
  };
  const appleTrust = {
    schemaVersion: 2,
    kind: 'gatereeve-apple-trust',
    status: 'developer-id-notarized',
    source: { tag: source.tag, commit: source.commit },
    candidate: {
      id: `gatereeve-${source.tag}`,
      version: source.tag.slice(1),
      sourceCommit: source.commit,
    },
    submittedArtifact,
    artifact,
    signature: {
      identity: trust.identity,
      teamId: trust.teamId,
      hardenedRuntime: true,
      secureTimestamp: true,
    },
    notarization: { ...notarization, submittedArtifactSha256: submittedArtifact.sha256 },
    staple: { validated: true },
    gatekeeper: { diskImage: 'accepted' },
    verifiedAt: '2026-08-30T20:00:00.000Z',
  };
  const evidencePaths = [];
  const evidence = [];
  for (const [index, architecture] of ['arm64', 'x64'].entries()) {
    const checks = Object.fromEntries(NATIVE_TRUST_REQUIRED_CHECKS_V2.map((name) => [name, true]));
    checks.universalSlices = ['arm64', 'x86_64'];
    const document = {
      schemaVersion: 2,
      kind: 'gatereeve-native-trust-verification',
      source: appleTrust.source,
      candidate: appleTrust.candidate,
      artifact,
      notarization,
      appleTrustEvidenceSha256: trustDigest(appleTrust),
      runner: {
        operatingSystem: 'darwin',
        architecture,
        native: true,
        processArchitecture: architecture,
        rosettaTranslated: false,
      },
      checks,
      trust,
      verifiedAt: `2026-08-30T20:0${index + 1}:00.000Z`,
    };
    const path = join(root, `desktop-${architecture}.json`);
    await writeFile(path, `${JSON.stringify(document, null, 2)}\n`);
    evidence.push(document);
    evidencePaths.push(path);
  }
  const nativeAggregate = aggregateNativeTrustEvidenceV2({ appleTrust, evidence });
  const trusted = await buildTrustedReleaseLifecycleV2({
    source,
    pluginRoot,
    pluginIntegrityPath,
    appleTrust,
    nativeAggregate,
    now: () => new Date('2026-08-30T20:03:00.000Z'),
  });
  const trustedRecordPath = join(root, 'trusted-release.json');
  await writeFile(trustedRecordPath, `${JSON.stringify(trusted, null, 2)}\n`);
  const currentUpdateManifestPath = join(root, 'desktop.json');
  await writeFile(currentUpdateManifestPath, `${JSON.stringify({
    schemaVersion: 1,
    product: 'gatereeve-desktop',
    generatedAt: null,
    channels: { stable: null, rc: null },
  }, null, 2)}\n`);
  return {
    root,
    pluginRoot,
    pluginIntegrityPath,
    dmgPath,
    evidencePaths,
    trustedRecordPath,
    currentUpdateManifestPath,
    outputRoot: join(root, 'packet'),
  };
}
