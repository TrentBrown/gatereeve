// Repeats the #184 scenario: spawn `workflow.js metrics run -- node -e ready+setInterval`,
// SIGTERM the wrapper on readiness, and check whether the wrapped child is orphaned.
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const [repo, iterations = '200', parallel = '8'] = process.argv.slice(2);
const store = mkdtempSync(join(realpathSync(tmpdir()), 'perf-race-'));
let orphans = 0, wrapperSignalOk = 0, other = 0, done = 0;
async function once() {
  const p = spawn(process.execPath, [join(repo, 'cli/bin/workflow.js'), 'metrics', 'run', '--', process.execPath, '-e', "console.log('ready '+process.pid);setInterval(()=>{},1000)"], { env: { ...process.env, GATEREEVE_METRICS_DIR: store }, stdio: ['ignore', 'pipe', 'pipe'] });
  const pid = await new Promise((res, rej) => { p.stdout.once('data', d => res(Number(/ready (\d+)/.exec(String(d))?.[1]))); p.once('exit', () => rej(new Error('early exit'))); });
  p.kill('SIGTERM');
  const result = await new Promise(res => p.once('exit', (code, signal) => res({ code, signal })));
  p.stdout.destroy(); p.stderr.destroy();
  let alive = false; for (let i = 0; i < 50; i++) { try { process.kill(pid, 0); alive = true; } catch { alive = false; break; } await new Promise(r => setTimeout(r, 20)); }
  if (alive) { orphans++; console.log(`ORPHAN child ${pid}; wrapper ${JSON.stringify(result)}`); try { process.kill(pid, 'SIGKILL'); } catch {} }
  else if (result.signal === 'SIGTERM') wrapperSignalOk++; else { other++; console.log('other', result); }
}
await Promise.all(Array.from({ length: Number(parallel) }, async () => { while (done < Number(iterations)) { done++; await once().catch(e => { other++; console.log('error', e.message); }); } }));
console.log(JSON.stringify({ iterations: done, orphans, wrapperSignalOk, other }));
