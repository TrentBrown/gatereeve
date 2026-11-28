// Standalone reproduction of the libuv SIGABRT in uv__epoll_ctl_flush
// (Linux, Node >= 20.3, whose libuv batches epoll_ctl through io_uring).
// See libuv-abort.md next to this file.
//
//   node libuv-abort-repro.mjs            churn child usually dies with SIGABRT in seconds
//   node libuv-abort-repro.mjs --no-read  control: same churn, no fdinfo reader; it survives
//
// The child registers a steady stream of new child-process pipes with its event
// loop. Two reader processes repeatedly read the child's
// /proc/PID/fdinfo/<epoll fd>, which takes that epoll instance's mutex, as lsof
// does for every descriptor it lists.
import { spawn } from 'node:child_process';
import { readdirSync, readlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

if (process.argv[2] === 'churn') {
  const until = Date.now() + 30_000;
  const worker = async () => {
    while (Date.now() < until) await new Promise(resolve => {
      const child = spawn('echo', ['hi'], { stdio: ['pipe', 'pipe', 'pipe'] });
      child.stdout.resume(); child.stderr.resume(); child.on('close', resolve);
    });
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  process.exit(0);
}

const churn = spawn(process.execPath, [fileURLToPath(import.meta.url), 'churn'], { stdio: 'inherit' });
if (!process.argv.includes('--no-read')) {
  await new Promise(resolve => setTimeout(resolve, 300));
  const fds = `/proc/${churn.pid}/fd`;
  // The default loop's epoll descriptor is the highest-numbered eventpoll.
  const [epoll] = readdirSync(fds).filter(fd => {
    try { return readlinkSync(`${fds}/${fd}`) === 'anon_inode:[eventpoll]'; } catch { return false; }
  }).map(Number).sort((a, b) => b - a);
  const info = JSON.stringify(`/proc/${churn.pid}/fdinfo/${epoll}`);
  for (let reader = 0; reader < 2; reader++) {
    spawn(process.execPath, ['-e', `const fs = require('fs'); for (;;) { try { fs.readFileSync(${info}); } catch { process.exit(0); } }`], { stdio: 'ignore' });
  }
}
churn.on('exit', (code, signal) => {
  console.log(`churn exited: code=${code} signal=${signal}`);
  process.exit(signal === 'SIGABRT' ? 1 : 0);
});
