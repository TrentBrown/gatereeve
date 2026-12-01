// @ts-check

export const MACOS_PRODUCT = Object.freeze({
  name: 'GateReeve',
  bundleIdentifier: 'com.trentbrown.gatereeve.desktop',
  architecture: 'universal',
  electronVersion: '43.2.0',
  category: 'public.app-category.developer-tools',
  volumeName: 'GateReeve',
  iconSource: 'assets/branding/gatereeve-rolling-vale.png',
  iconSha256: '7ff177774041fa451edbbaca4e1409f6f46bc782df24cd3ea7345b9f89529cb7',
});

export const ICONSET_ENTRIES = Object.freeze([
  ['icon_16x16.png', 16],
  ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32],
  ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128],
  ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256],
  ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512],
  ['icon_512x512@2x.png', 1024],
]);

export const STAGED_DIRECTORIES = Object.freeze([
  'main',
  'preload',
  'renderer',
  'resources',
  'shared',
]);

export const RUNTIME_DEPENDENCIES = Object.freeze({
  '@xterm/addon-fit': '0.11.0',
  '@xterm/xterm': '6.0.0',
  'linkedom': '0.18.12',
  'node-pty': '1.2.0-beta.15',
});

export const STAGED_RUNTIME_PACKAGES = Object.freeze([
  '@xterm/addon-fit',
  '@xterm/xterm',
  'boolbase',
  'css-select',
  'css-what',
  'cssom',
  'dom-serializer',
  'domelementtype',
  'domhandler',
  'domutils',
  'entities',
  'html-escaper',
  'htmlparser2',
  'linkedom',
  'node-addon-api',
  'node-pty',
  'nth-check',
  'uhyphen',
]);

export const STAGED_PYTHON_RUNTIME_PATHS = Object.freeze([
  '/resources/scripts/bootstrap_branch_docs.py',
  '/resources/scripts/boundary_context.py',
  '/resources/scripts/decision_record.py',
  '/resources/scripts/decision_triage.py',
  '/resources/scripts/gate_triage.py',
  '/resources/scripts/pr_lifecycle.py',
  '/resources/scripts/session_start.py',
  '/resources/scripts/validate_branch_docs.py',
  '/resources/scripts/workflow_doctor.py',
  '/resources/scripts/workflow_setup.py',
  '/resources/scripts/pr_context.py',
  '/resources/scripts/lint_spec.py',
  '/resources/scripts/lint_issues.py',
  '/resources/scripts/lint_tracker.py',
  '/resources/scripts/pattern_tool.py',
  '/resources/scripts/planning_lint.py',
  '/resources/scripts/merge_verified.py',
  '/resources/scripts/workflow_common.py',
  '/resources/scripts/workflow_context.py',
  '/resources/scripts/pattern/__init__.py',
  '/resources/scripts/pattern/buckets.py',
  '/resources/scripts/pattern/git_context.py',
  '/resources/scripts/pattern/harvest.py',
  '/resources/scripts/pattern/learning_events.py',
  '/resources/scripts/pattern/rules.py',
  '/resources/scripts/pattern/simple_yaml.py',
  '/resources/scripts/pattern/status.py',
  '/resources/scripts/code_health_doctor.py',
  // The code-health preset's vendored Habit Hooks sensor, copied into a
  // project by `code-health init`; the app never executes it.
  '/resources/code-health/preset/habit-hooks/gatereeve/sensors/ruff_s110.py',
]);

export const STAGED_PROVIDER_PATHS = Object.freeze([
  '/main/providers/gatereeve-release-conductor.json',
  '/main/providers/release-conductor-provider.mjs',
]);

export const REQUIRED_ASAR_PATHS = Object.freeze([
  '/main/index.js',
  '/main/provider-allowlist.json',
  ...STAGED_PROVIDER_PATHS,
  '/preload/index.cjs',
  '/renderer/index.html',
  '/renderer/generated/markdown-renderer.js',
  '/node_modules/@xterm/addon-fit/lib/addon-fit.mjs',
  '/node_modules/@xterm/xterm/css/xterm.css',
  '/node_modules/@xterm/xterm/lib/xterm.mjs',
  '/node_modules/linkedom/esm/index.js',
  '/node_modules/node-pty/lib/index.js',
  '/node_modules/node-pty/prebuilds/darwin-arm64/pty.node',
  '/node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper',
  '/node_modules/node-pty/prebuilds/darwin-x64/pty.node',
  '/node_modules/node-pty/prebuilds/darwin-x64/spawn-helper',
  '/resources/desktop-projection.json',
  '/resources/protocol/context.js',
  ...STAGED_PYTHON_RUNTIME_PATHS,
  '/shared/setup-compatibility.json',
  `/${MACOS_PRODUCT.iconSource}`,
]);

/** @param {string} version */
export function dmgFilename(version) {
  if (!/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u.test(version)) {
    throw new Error(`Invalid Desktop version: ${version}`);
  }
  return `${MACOS_PRODUCT.name}-${version}-macos-universal.dmg`;
}

/** @param {string} version */
export function macosBundleVersion(version) {
  dmgFilename(version);
  return version.split(/[+-]/u, 1)[0];
}

/** @param {string} version */
export function stagedPackage(version) {
  return {
    name: '@quality-code/gatereeve-desktop-runtime',
    productName: MACOS_PRODUCT.name,
    version,
    private: true,
    type: 'module',
    main: 'main/index.js',
    dependencies: RUNTIME_DEPENDENCIES,
  };
}

/**
 * @param {{stageRoot: string, outputRoot: string, iconPath: string, version: string,
 *   signingIdentity?: string, keychain?: string}} options
 */
export function electronPackagerOptions(options) {
  const developerId = options.signingIdentity !== undefined;
  return {
    dir: options.stageRoot,
    out: options.outputRoot,
    name: MACOS_PRODUCT.name,
    platform: 'darwin',
    arch: MACOS_PRODUCT.architecture,
    electronVersion: MACOS_PRODUCT.electronVersion,
    appVersion: macosBundleVersion(options.version),
    appBundleId: MACOS_PRODUCT.bundleIdentifier,
    appCategoryType: MACOS_PRODUCT.category,
    icon: options.iconPath,
    asar: {
      unpack: '{**/node_modules/node-pty/prebuilds/**/*,**/main/providers/**/*,**/resources/scripts/**/*,**/resources/code-health/**/*}',
    },
    osxUniversal: {
      mergeASARs: true,
      singleArchFiles: 'node_modules/node-pty/prebuilds/darwin-*/**/*',
    },
    overwrite: true,
    prune: false,
    osxSign: {
      identity: options.signingIdentity ?? '-',
      identityValidation: developerId,
      continueOnError: false,
      keychain: options.keychain,
      preAutoEntitlements: developerId,
      preEmbedProvisioningProfile: false,
      optionsForFile: () => developerId
        ? ({ hardenedRuntime: true })
        : ({ hardenedRuntime: false, timestamp: 'none' }),
    },
  };
}
