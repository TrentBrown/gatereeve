const integrity = 'sha512-' + Buffer.alloc(64, 42).toString('base64');
export const registry = (id, metadata = {}) => [id, '', metadata, integrity];

export function sample(runtime = false) {
  const dependencies = { left: '1', right: '~1.0', host: '^1.0.0' };
  const devDependencies = { tooling: 'latest', shared: '*' };
  (runtime ? dependencies : devDependencies).promoted = '1.0.0';
  const root = { name: 'app', dependencies, devDependencies, optionalDependencies: { extra: '^1' } };
  // Reach shared through both a development and an optional path.
  root.peerDependencies = { plugin: '^1' };
  root.optionalPeers = ['plugin'];
  const packages = {
    left: registry('left@1.0.0', { dependencies: { '@scope/util': '^2.0.2' },
      peerDependencies: { host: '>= 1 <2', absent: '^0.1 || ^1' }, optionalPeers: ['absent'] }),
    right: registry('right@1.0.0', { dependencies: { '@scope/util': '^2.0.2' }, peerDependencies: { peer: '*' } }),
    'left/@scope/util': registry('@scope/util@2.0.3', { dependencies: { left: '>=1' } }),
    '@scope/util': registry('@scope/util@2.0.4', { bin: { util: 'bin/tool.js' } }),
    host: registry('host@1.0.0'),
    peer: registry('peer@1.0.0'),
    extra: registry('extra@1.0.0', { os: 'linux', cpu: 'none', dependencies: { shared: '*' },
      optionalDependencies: { binary: '=1' } }),
    binary: registry('binary@1.0.0', { os: 'none', cpu: 'arm64' }),
    shared: registry('shared@1.0.0'),
    tooling: registry('tooling@2.0.0', { dependencies: { host: '^1' } }),
    promoted: registry('promoted@1.0.0'),
  };
  const manifest = structuredClone(root);
  delete manifest.optionalPeers;
  manifest.peerDependenciesMeta = { plugin: { optional: true } };
  return { manifest: { ...manifest, version: '1.0.0', description: 'literal ,} and ,]', scripts: { install: 'exit 1' } },
    lock: { lockfileVersion: 1, workspaces: { '': root }, packages } };
}

export function bunFiles(runtime = false) {
  const { manifest, lock } = sample(runtime);
  return { 'package.json': JSON.stringify(manifest, null, 2) + '\n', 'bun.lock': JSON.stringify(lock).slice(0, -1) + ',\n}' };
}
