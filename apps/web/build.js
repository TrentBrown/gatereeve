import { build } from 'esbuild';
import { copyFile } from 'node:fs/promises';
await build({
  entryPoints: ['client/app.js'],
  bundle: true,
  format: 'esm',
  outdir: 'public',
  minify: true,
  legalComments: 'inline',
});
await copyFile('client/index.html', 'public/index.html');
