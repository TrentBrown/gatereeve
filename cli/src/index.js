import { metricsCommands } from './commands/metrics.js';
import { codeHealthCommands } from './commands/code-health.js';
import { Command } from 'commander';
import { readFileSync } from 'node:fs';

import { pluginCommands } from './commands/plugin.js';
import { currentCommands } from './commands/current.js';
import { addTreeCommand } from './help-tree.js';
import { cleanupCommands } from './commands/cleanup.js';
import { worktreeCommands } from './commands/worktree.js';
import { storeCommands } from './commands/store.js';
import { githubCommands } from './commands/github.js';
import { warrenCommands } from './commands/warren.js';

// The installed package's own version: the stamped release version (for
// example 0.1.0-rc.46) in a package built by pack:release, the base version
// in a source checkout (#272).
const packageVersion = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version;

export function createProgram() {
  const program = new Command().enablePositionalOptions();

  program
    .name('gatereeve')
    .description('Observe and enforce the GateReeve workflow protocol')
    .version(packageVersion)
    .showHelpAfterError();

  program.addCommand(metricsCommands());
  program.addCommand(codeHealthCommands());
  for (const command of currentCommands()) program.addCommand(command);
  program.addCommand(pluginCommands());
  for (const command of cleanupCommands()) program.addCommand(command);
  program.addCommand(worktreeCommands());
  program.addCommand(storeCommands());
  program.addCommand(githubCommands());
  program.addCommand(warrenCommands());
  addTreeCommand(program, { cliName: 'GateReeve CLI' });

  return program;
}

export async function main(argv) {
  const program = createProgram();

  try {
    await program.parseAsync(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!error?.reported) console.error(`Error: ${message}`);
    process.exitCode = Number.isInteger(error?.exitCode) ? error.exitCode : 1;
  }
}
