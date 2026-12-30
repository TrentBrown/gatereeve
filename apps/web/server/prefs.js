import { readFile, writeFile, rename } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
const choices = {
  view: ['Workflow', 'Convergence', 'Files', 'Gates', 'Activity', 'State machine', 'Catalog'],
  metric: ['Blockers', 'Duration'],
  chapter: ['Definition', 'Implementation', 'Handoff'],
  diff: ['Unified', 'Side by side'],
};
const fields = [
  'run',
  'view',
  'round',
  'metric',
  'finding',
  'gate',
  'file',
  'heading',
  'compare',
  'diff',
  'trace',
  'edge',
  'chapter',
];
export function change(prefs, projects, input) {
  const { id, action, value } = input;
  const p = projects.find((x) => x.id === id);
  if (!p || p.problem) throw Error();
  const state = (prefs.projects[id] ??= {});
  if (action === 'context') {
    if (
      !value ||
      value.run !== p.run ||
      Object.keys(value).some(
        (k) =>
          !fields.includes(k) ||
          (choices[k] && !choices[k].includes(value[k])) ||
          typeof value[k] !== 'string' ||
          !/^[\w .:@·-]{1,150}$/.test(value[k]),
      )
    )
      throw Error();
    state.context = value;
    prefs.last = id;
  } else if (action === 'move' && [1, -1].includes(value)) {
    const order = [...new Set([...prefs.order, ...projects.map((x) => x.id)])];
    const active = order.filter((i) => projects.some((x) => x.id === i));
    const index = active.indexOf(id);
    const target = order.indexOf(active[index + value]);
    if (target < 0) throw Error();
    order.splice(order.indexOf(id), 1);
    order.splice(target, 0, id);
    prefs.order = order;
  } else if (['pin', 'hide', 'archive'].includes(action) && typeof value === 'boolean') {
    state[action] = value;
    if (action === 'archive') state.restored = value ? null : p.merge;
  } else throw Error();
  return prefs;
}
export function preferences(path) {
  let tail = Promise.resolve();
  async function read() {
    try {
      return JSON.parse(await readFile(path, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      return { projects: {}, order: [] };
    }
  }
  return {
    read,
    update(projects, body) {
      const updated = tail.then(async () => {
        const prefs = change(await read(), projects, body);
        const temp = path + '.' + randomUUID();
        await writeFile(temp, JSON.stringify(prefs), { mode: 0o600, flag: 'wx' });
        await rename(temp, path);
        return prefs;
      });
      tail = updated.catch(() => {});
      return updated;
    },
  };
}
