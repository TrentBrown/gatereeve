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

export function isolatedLocalPass(input,runner,alias,outcome) {
  if (!Array.isArray(input.configuration?.checks) || !Array.isArray(runner.receipts)) return false;
  const expected = input.configuration.checks.filter(verificationTest);
  const actual = runner.receipts.filter(verificationTest);
  const own = item => !item.repository || item.repository === alias;
  if (!completeTests(expected.filter(own),actual.filter(own))) return false;
  if (outcome === 'PASS') return true;
  if (input.configuration.validation?.kind === 'ci' && runner.hostedFailure === true) return true;
  // A partial runner can retain receipts even after a global postflight
  // failure. Only isolate sibling gaps after the environment check.
  const other = item => !own(item);
  return runner.environmentCheck === 'unchanged' && !completeTests(expected.filter(other),actual.filter(other));
}
