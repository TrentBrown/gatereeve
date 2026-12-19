import { spawn } from 'node:child_process';
import { observe, currentSpan } from './observe.js';
import { MetricsStore } from './store.js';
const FORWARDED = ['SIGINT','SIGTERM','SIGHUP'];
export async function runMeasured(command, args = [], options = {}) {
  if (typeof command !== 'string' || !command || !Array.isArray(args) || args.some(v => typeof v !== 'string')) throw new Error('Expected command argv');
  const store = options.store ?? new MetricsStore();
  // Own the termination signals before the first await, not after spawn. A
  // signal that arrived between the child starting and a later registration
  // met Node's default handler: the wrapper died and the child was orphaned,
  // still holding the caller's pipes (#184). Now every signal is accounted for:
  // before the child exists it cancels the launch; while the child runs it is
  // forwarded (the child's own result stands); after the child's exit it is
  // returned, so the caller still ends by it.
  let child = null, exited = false, received = null, late = null;
  const forward = Object.fromEntries(FORWARDED.map(signal => [signal, () => {
    received ??= signal;
    if (exited) late ??= signal; else child?.kill(signal);
  }]));
  for (const [signal, fn] of Object.entries(forward)) process.on(signal,fn);
  try {
    const result = await observe({ id:options.execution, category:options.category ?? 'manual', project:options.project ?? options.cwd ?? process.cwd(), feature:options.feature,
      command:JSON.stringify([command,args]), reason:options.reason, scope:options.scope, worker:true }, async () => {
      const env = { ...process.env, ...options.env, GATEREEVE_METRICS_PARENT:currentSpan() ?? '' };
      if (!(await store.config().catch(() => ({ enabled:true }))).enabled) env.GATEREEVE_METRICS = 'off';
      if (received) return { outcome:'CANCELLED', code:null, signal:received };
      child = spawn(command,args,{ cwd:options.cwd, env, stdio:options.stdio ?? 'inherit', shell:false });
      return await new Promise(resolve => {
        child.once('error', error => { exited = true; resolve({ outcome:'UNAVAILABLE', code:127, signal:null, launchCode:error.code }); });
        child.once('exit',(code,signal) => { exited = true; resolve({ outcome:signal ? 'CANCELLED' : code === 0 ? 'PASS' : 'FAIL', code, signal }); });
      });
    },store);
    return late && !result.signal ? { ...result, signal:late } : result;
  } finally { for (const [signal,fn] of Object.entries(forward)) process.removeListener(signal,fn); }
}
