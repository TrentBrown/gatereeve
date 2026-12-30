import { fields, readRoute } from './navigation.js';
import { layout } from './layout.js';
import './app.css';
import { note } from './ui.js';
import { organized, overview } from './overview.js';
import { project, catalog } from './project.js';

const root = document.querySelector('#gr');
const small = matchMedia('(max-width: 974px)');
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
        timer = setTimeout(() => void refresh(), 5000);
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
  route = Object.fromEntries(
    fields.filter((k) => next[k] !== null && next[k] !== undefined).map((k) => [k, next[k]]),
  );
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
    void refresh();
  } else paint();
}
function select(delta) {
  if ('round' in delta && delta.round !== route.round)
    delta = { trace: null, gate: null, heading: null, file: null, compare: null, ...delta };
  open({ ...route, ...delta }, !delta.view || delta.view === route.view);
}

function content(ctx) {
  const body = route.id
    ? data
      ? project(ctx)
      : note(loading ? 'Opening project…' : 'Project unavailable. Select a current project.')
    : route.view === 'Catalog'
      ? catalog(list?.catalog || [])
      : overview(ctx);
  return body;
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

  layout(ctx, content(ctx), root, {
    drawer,
    replaced,
    error,
    list,
    loading,
    toggleDrawer() {
      drawer = !drawer;
      paint();
    },
  });
}
function applyObservation(incoming, id) {
  if (incoming.detail?.id && incoming.detail.id !== id) throw Error();
  list = incoming;
  if (
    !incoming.detail &&
    data?.id === id &&
    route.round &&
    incoming.projects.some((p) => p.id === id && p.run === route.run && p.problem)
  ) {
    error = 'Showing the last observation. Waiting for current evidence.';
    return;
  }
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
    if ([401, 403].includes(response.status) || response.redirected) {
      list = null;
      data = null;
    }
    if (!response.ok || response.redirected) throw Error('Observation unavailable. Check private access.');
    const incoming = await response.json();
    if (ticket !== serial) return;

    applyObservation(incoming, id);
  } catch {
    if (ticket !== serial) return;
    error = list
      ? 'Offline · Last observation only. Waiting to reconnect.'
      : 'Private access unavailable. Waiting to reconnect.';
  } finally {
    if (ticket === serial) {
      loading = false;
      paint();
      timer = setTimeout(() => void refresh(), 5000);
    }
  }
}
addEventListener('popstate', () => {
  route = readRoute();
  focus = false;
  data = null;
  void refresh();
});
small.addEventListener('change', () => {
  drawer = !small.matches;
  paint();
});
void refresh();
