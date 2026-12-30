import { realpath, lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { service } from './http.js';
import { preferences } from './prefs.js';
import { observer } from './observe.js';

process.env.GATEREEVE_METRICS = 'off';
process.env.GIT_OPTIONAL_LOCKS = '0';
const { GATEREEVE_WEB_HOME: home, GATEREEVE_WEB_USER: identity, GATEREEVE_WEB_ORIGIN: origin } = process.env;
const roots = await Promise.all(process.argv.slice(2).map((p) => realpath(p)));
if (!home || !roots.length || roots.includes('/'))
  throw Error('Set a private state directory and supply development roots');
const stat = await lstat(home);
if (
  !stat.isDirectory() ||
  stat.uid !== process.getuid() ||
  stat.mode & 0o077 ||
  (await realpath(home)) !== home
)
  throw Error('Use a private, owner-only directory');
process.umask(0o077);
let links = [];
try {
  links = JSON.parse(await readFile(join(home, 'links.json'), 'utf8'));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
if (!Array.isArray(links)) throw Error('Invalid links file');
const server = service({
  identity,
  origin,
  prefs: preferences(join(home, 'preferences.json')),
  observe: observer(roots, links),
});
server.listen(join(home, 'observer.sock'));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close());
