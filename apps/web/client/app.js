import { render, html } from 'lit';
import './app.css';
import { icon, note, time, link } from './ui.js';
import { organized, overview, sidebar } from './overview.js';
import { project, catalog } from './project.js';

const root = document.querySelector('#gr');
const small = matchMedia('(max-width: 974px)');
const fields = [
  'id',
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
let route = readRoute(),
  drawer = !small.matches,
  edit = false,
  focus = false;
let replaced = false,
  list,
  data,
  error = '',
  loading = false,
  serial = 0,
  timer,
  write = Promise.resolve();
function readRoute() {
  const query = new URLSearchParams(location.hash.slice(1));
  return Object.fromEntries(fields.filter((k) => query.has(k)).map((k) => [k, query.get(k)]));
}
function save(update) {
  write = write
    .then(async () => {
      const response = await fetch('/preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(update),
      });
      if (response.status === 403) {
        serial++;
        list = null;
        data = null;
        clearTimeout(timer);
        timer = setTimeout(refresh, 5000);
      }
      if (!response.ok) throw Error('Preferences changed or access expired. Refresh the selection.');
      if (list) list.prefs = await response.json();
      paint();
    })
    .catch((e) => {
      error = e.message;
      paint();
    });
}
function open(next, preserve = false) {
  replaced = false;
  const previous = route;
  const p = list?.projects.find((x) => x.id === next.id);
  route = Object.fromEntries(fields.filter((k) => next[k] != null).map((k) => [k, next[k]]));
  if (p) route.run ??= p.run;
  if (p && route.run === p.run && !p.problem) {
    const { id, ...context } = route;
    save({ id, action: 'context', value: context });
  }
  if (small.matches) drawer = false;
  if (route.view !== 'Files') focus = false;
  history.pushState(null, '', '#' + new URLSearchParams(route));
  if (!preserve) window.scrollTo(0, 0);
  if (route.id !== previous.id || route.run !== previous.run) {
    data = null;
    refresh();
  } else paint();
}
function select(delta) {
  if ('round' in delta && delta.round !== route.round)
    delta = { trace: null, gate: null, heading: null, file: null, compare: null, ...delta };
  open({ ...route, ...delta }, !delta.view || delta.view === route.view);
}
function paint() {
  const projects = organized(list?.projects || [], list?.prefs || {});
  const ctx = {
    projects,
    route,
    open,
    select,
    edit,
    save,
    data,
    focus,
    problems: list?.problems || [],
    toggleEdit() {
      edit = !edit;
      paint();
    },
    toggleFocus() {
      focus = !focus;
      paint();
    },
  };
  const body = route.id
    ? data
      ? project(ctx)
      : note(loading ? 'Opening project…' : 'Project unavailable. Select a current project.')
    : route.view === 'Catalog'
      ? catalog(list?.catalog || [])
      : overview(ctx);
  render(
    html`<header class="spread">
        <div class="line">
          <button class="brand" @click=${() => open({})}>${icon('logo', 23)} GateReeve</button>
          ${!focus ? html`<span class="slash">/</span>${link('Overview', () => open({}))}` : null}
        </div>
        <div class="line">
          ${
            focus
              ? link('Exit focus', ctx.toggleFocus)
              : html`<button class="tool" @click=${() => open({ view: 'Catalog' })}>
                    ${icon('grid')} Gate catalog
                  </button>
                  <button
                    class="tool"
                    aria-expanded=${drawer}
                    @click=${() => {
                      drawer = !drawer;
                      paint();
                    }}
                  >
                    ${icon('pane')} Projects
                  </button>`
          }
        </div>
      </header>
      <div class="frame ${drawer && !focus ? '' : 'wide'}">
        ${drawer && !focus ? sidebar(ctx) : null}
        <main>
          ${replaced ? note('This effort has a different run. Showing the current summary.') : null}${error ? html`<div role="alert" class="bad">${error}</div>` : null}${list ? body : note(loading ? 'Observing projects…' : 'No current observations.')}
        </main>
      </div>
      <footer class="spread quiet">
        GateReeve · Observer <span>${list ? 'Updated ' + time(list.time) : ''}</span>
      </footer>`,
    root,
  );
}
async function refresh() {
  clearTimeout(timer);
  const ticket = ++serial;
  const id = route.id;
  loading = true;
  paint();
  try {
    const response = await fetch('/observe' + (id ? '?id=' + encodeURIComponent(id) : ''), {
      cache: 'no-store',
    });
    if (ticket !== serial) return;
    if (!response.ok) throw Error('Observation unavailable. Check private access.');
    const incoming = await response.json();
    if (ticket !== serial) return;
    if (incoming.detail?.id && incoming.detail.id !== id) throw Error();
    list = incoming;
    data = incoming.detail;
    error = '';
    if (data && !route.run) {
      route.run = data.run;
      history.replaceState(null, '', '#' + new URLSearchParams(route));
    }
    if (data && route.run && route.run !== data.run) {
      route = { id, run: data.run, view: 'Workflow' };
      history.replaceState(null, '', '#' + new URLSearchParams(route));
      replaced = true;
    }
  } catch {
    if (ticket !== serial) return;
    list = null;
    data = null;
    error = 'Private access unavailable. Waiting to reconnect.';
  } finally {
    if (ticket === serial) {
      loading = false;
      paint();
      timer = setTimeout(refresh, 5000);
    }
  }
}
addEventListener('popstate', () => {
  route = readRoute();
  focus = false;
  data = null;
  refresh();
});
small.addEventListener('change', () => {
  drawer = !small.matches;
  paint();
});
refresh();
