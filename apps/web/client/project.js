import { gates } from './gates.js';
import { html } from 'lit';
import { icon, tag, note, link, tabs, title, external, tone } from './ui.js';
import { investigation } from './rounds.js';
import { files, activity } from './reading.js';
function workflow(ctx) {
  const { data: d, route, select, round } = ctx;
  const current = ['DESIGNING', 'SPECIFYING', 'PLANNING'].includes(d.phase)
    ? 'Definition'
    : d.ready || ['ACCEPTING', 'INTEGRATED', 'COMPLETE'].includes(d.phase)
      ? 'Handoff'
      : 'Implementation';
  const chapter = route.chapter || (route.round ? 'Implementation' : current);
  const docs = d.files.map((f) => f.name);
  return html`<div class="block">
      ${tabs(['Definition', 'Implementation', 'Handoff'], chapter, (chapter) => select({ chapter }), 'Chapter', 'toggle')}
    </div>
    ${
      chapter === 'Definition'
        ? html`<div class="block">
            <h2>Definition</h2>
            ${[...new Set(docs)].map((name) => html`<button class="entry" @click=${() => select({ view: 'Files', file: d.files.find((f) => f.name === name).id })}>${icon('file')}${name} ${icon('arrow')}</button>`)}
            ${d.decisions?.map((x) => html`<p class="divider">${x}</p>`)}${link('Implementation conditions', () => select({ view: 'State machine', edge: 'implementation' }))}
          </div>`
        : chapter === 'Implementation'
          ? round
            ? investigation(ctx, false)
            : note('No completed review rounds. See Activity for current attempts.')
          : html`<div class="panel block">
              <h2>${d.next}</h2>
              ${d.handoff?.map((text) => html`<p class="divider">${text}</p>`)}
              ${link('Inspect exit conditions', () => select({ view: 'State machine' }))}
            </div>`
    }`;
}
export function catalog(entries) {
  return html`<section class="block">
    <h2>Gate catalog</h2>
    ${note('Observer host · Executable presence does not establish access. Suggested order is advisory.')}
    ${entries.map(
      (c) =>
        html`<div class="divider">
          <div class="spread">
            <h3>${c.name}</h3>
            ${tag(c.status, 'advice')}
          </div>
          <p>${c.purpose}</p>
          ${note([c.provider, c.version, c.reason, c.config].filter(Boolean).join(' · '))}
          <p>Requires · ${c.requires || 'No recorded prerequisite'}</p>
          ${note('Suggested · ' + (c.suggest || 'Agent judgment'))}
          ${c.actual ? note('Latest round · ' + c.actual) : null}
        </div>`,
    )}
    ${entries.length ? null : note('Installation details unavailable.')}
  </section>`;
}
function states({ data, select, route }) {
  const { edges, path, version } = data.model;
  const edge = route.edge
    ? edges.find((e) => e.id === route.edge)
    : edges.find((e) => e.from === path.at(-1) && e.status !== 'Unknown') ||
      edges.find((e) => e.from === path.at(-1)) ||
      edges.find((e) => e.from === data.phase) ||
      edges[0];
  const origin = edge?.from || data.phase;
  const nodes = [...new Set(edges.map((e) => e.from))];
  return html`<section class="block">
    <h2>State machine</h2>
    ${note(version || 'Model unavailable')}
    <div class="goalmark block">Observed · ${path.join(' → ')} · Now ${path.at(-1) || data.phase}</div>
    ${data.model.authority?.map((x) => tag(x, 'advice'))}
    ${tabs(nodes, origin, (from) => select({ edge: edges.find((e) => e.from === from).id }), 'Inspect transitions from')}
    <div class="states">
      ${edges.filter((e) => e.from === origin).map((e) => html`<button class="${tone(e.status)}" @click=${() => select({ edge: e.id })} aria-pressed=${e === edge}>${e.from} → ${e.to}<small>${e.label} · ${e.status}</small></button>`)}
    </div>
    ${
      edge
        ? html`<div class="panel detail">
            <h2>${edge.label}</h2>
            <b>${edge.from} → ${edge.to} · ${edge.status}</b>${note(edge.rule)}
            ${edge.conditions.map((c) => html`<p>${c}</p>`)}
          </div>`
        : note('No transition evidence retained.')
    }
  </section>`;
}

function viewsFor(d) {
  const views = {
    Workflow: workflow,
    ...(d.rounds.length ? { Convergence: investigation } : {}),
    Gates: (c) => (c.round ? gates(c) : catalog(d.catalog)),
    Files: files,
    'State machine': states,
    Activity: activity,
    Catalog: () => catalog(d.catalog),
  };

  return views;
}
function selectedRound(d, route) {
  return route.round ? d.rounds.find((x) => x.id === route.round) : d.rounds.at(-1);
}
export function project(ctx) {
  const { data: d, route, select } = ctx;
  const round = selectedRound(d, route);
  const selected = route.view || 'Workflow';

  const views = viewsFor(d);
  const missing = (route.round && !round) || !Object.hasOwn(views, selected);
  const body = missing
    ? html`<p>Evidence unavailable · ${route.round || selected}</p>
        ${link('Return to live', () => ctx.open({ id: d.id }))}`
    : views[selected]({ ...ctx, round });
  if (ctx.focus && selected === 'Files') return html`${comparison(d, route, round, select)}${body}`;
  return html`${d.incomplete ? note(d.incomplete) : null}${d.warning ? note(d.warning) : null}${d.problem ? html`<p role="status" class="advice">${d.problem}</p>` : null}${title(d.title, d.repo + ' · ' + d.phase, html`<div class="line">${tag(d.goal, 'advice', 'flag')}<b>${d.next}</b></div>`)}
    <div class="links">${d.links.map(external)}</div>
    ${d.requests.map((a) => html`<div class="panel spread"><b>${a.text}</b>${a.url ? external({ ...a, text: 'Respond' }) : note('Respond in the originating workflow')}</div>`)}
    ${comparison(d, route, round, select)}
    ${tabs(
      Object.keys(views).filter((v) => v !== 'Catalog'),
      selected,
      (view) => select({ view }),
      'Project views',
    )}
    ${body}`;
}

function comparison(d, route, round, select) {
  const live = {
    view: route.view === 'Files' && d.rounds.length ? 'Convergence' : route.view,
    round: null,
    finding: null,
    chapter: null,
    edge: null,
    diff: null,
  };
  return route.round
    ? html`<div class="spread current" aria-live="polite">
        <span
          >Inspecting R${round?.number || '?'} · ${round?.rev}　 Latest R${d.rounds.at(-1)?.number} ·
          ${d.rounds.at(-1)?.rev} ·
          ${d.rounds
            .at(-1)
            ?.lanes.map((l) => l.name + ' ' + l.status)
            .join(' · ')}
          · ${d.next}</span
        >${link('Return to live', () => select(live))}
      </div>`
    : null;
}
