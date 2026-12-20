import { checkIdentity } from './coverage.js';

export const verificationTest = item => item.purpose !== 'code-health';

// Match the runner's verification checks, including repeated commands.
// Health has its own verdict and cannot fill a missing test slot.
function completeTests(checks,receipts) {
  const key = ({repository,command,args = [],purpose}) => JSON.stringify([repository,command,args,purpose]);
  const pending = new Map();
  for (const check of checks) {
    const id = key(check);
    pending.set(id,(pending.get(id) ?? 0)+1);
  }
  for (const receipt of receipts) {
    const id = key(receipt);
    if (receipt.outcome !== 'PASS' || !pending.get(id)) return false;
    pending.set(id,pending.get(id)-1);
  }
  return receipts.length === checks.length;
}

export function isolatedLocalPass(input,runner,alias,outcome,head) {
  if (!Array.isArray(input.configuration?.checks) || !Array.isArray(runner.receipts)) return false;
  const expected = input.configuration.checks.filter(verificationTest);
  const actual = runner.receipts.filter(verificationTest);
  const own = item => !item.repository || item.repository === alias;
  if (head && actual.some(item => own(item) && item.evaluatedSource !== head)) return false;
  if (!completeTests(expected.filter(own),actual.filter(own))) return false;
  if (outcome === 'PASS') return true;
  if (input.configuration.validation?.kind === 'ci' && runner.hostedFailure === true) return true;
  // A partial runner can retain receipts even after a global postflight
  // failure. Only isolate sibling gaps after the environment check.
  const other = item => !own(item);
  return runner.environmentCheck === 'unchanged' && !completeTests(expected.filter(other),actual.filter(other));
}

// Advisory credit follows the last attempt at each command, including a
// missing receipt. This map never creates or clears a delivery obligation.
export function recordLocalAttempts(attempts,input,runner,outcome,repositories) {
  const declared = input.configuration?.checks;
  if (!Array.isArray(declared)) return;
  const passes = new Map();
  for (const check of [...declared,...(runner?.receipts ?? [])]) {
    if (!check?.repository || !check.command || !verificationTest(check)) continue;
    const alias = check.repository;
    if (!passes.has(alias)) {
      const head = repositories.find(repo => repo.alias === alias)?.head;
      passes.set(alias,Boolean(runner && isolatedLocalPass(input,runner,alias,outcome,head)));
    }
    attempts.set(checkIdentity({...check,args:check.args ?? []}),passes.get(alias));
  }
}
