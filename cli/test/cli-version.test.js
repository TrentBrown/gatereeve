import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createProgram } from '../src/index.js';

test('R5 gatereeve --version reports the CLI package.json version, not a constant', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(createProgram().version(), manifest.version);
  const source = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\.version\('\d/u);
});
