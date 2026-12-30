import { html } from 'lit';
import { icon, tag, note, link, tabs, title, external, tone } from './ui.js';
import { bar, investigation } from './rounds.js';
import { files, activity } from './reading.js';
function workflow(ctx) {
  const { data: d, route, select, round } = ctx;
  const current = ['DESIGNING', 'SPECIFYING', 'PLANNING'].includes(d.phase)
    ? 'Definition'
    : ['ACCEPTING', 'INTEGRATED', 'COMPLETE'].includes(d.phase)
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
    : edges.find((e) => e.status !== 'Unknown') || edges.find((e) => e.from === data.phase) || edges[0];
  const origin = edge?.from || data.phase;
  const nodes = [...new Set(edges.map((e) => e.from))];
  return html`<section class="block">
    <h2>State machine</h2>
    ${note(version || 'Model unavailable')}
    <div class="goalmark block">Observed · ${path.join(' → ')} · Now ${data.phase}</div>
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

function cellDetails(checks, select, round, pick) {
  return html`
    ${
      checks.length
        ? checks.map(
            (c) =>
              html`<article class="panel detail">
                <div class="spread">
                  <h2>${c.name}</h2>
                  ${tag(c.status, tone(c.status))}
                </div>
                ${note([c.provider, c.repo, c.obligation, c.attempt, c.rule, c.order ? 'Event ' + c.order : null, c.proof].filter(Boolean).join(' · '))}
                <p>${c.output || 'Output unavailable'}</p>
                ${c.items?.map((x) => html`<p>${x.title} · ${x.text}</p>`)}
                ${c.source ? link('Source proof', () => pick({ id: c.source }, c.name)) : null}
                ${c.trace ? link('Inspect attempt', () => select({ view: 'Activity', trace: c.trace, round: round.id })) : null}
              </article>`,
          )
        : note('No evidence for this check in the selected round.')
    }
  `;
}
export function overall(entries) {
  const rows = [...new Map(entries.map((c) => [c.repo, c])).values()];
  return (
    rows.find((c) => badStatus(c.status)) ||
    rows.find((c) => !['PASS', 'Reused', 'Inactive', 'Accepted exception'].includes(c.status)) ||
    rows.find((c) => c.status === 'Accepted exception') ||
    rows.at(-1)
  );
}
function badStatus(status) {
  return ['FAIL', 'Blocked'].includes(status);
}
function gates(ctx) {
  const { data, route, select, round } = ctx;
  const entries = (r) => [...r.checks, ...r.lanes];
  const names = [...new Set(data.rounds.flatMap((r) => entries(r).map((c) => c.name)))];
  const name = route.gate || names[0];
  const checks = entries(round).filter((c) => c.name === name);
  const pick = (r, gate) => select({ gate, round: r.id, finding: null });
  return html`<section class="block">
    <div class="spread">
      <h2>Checks by round</h2>
      ${link('Project gate catalog', () => select({ view: 'Catalog' }))}
    </div>
    <div class="scroll">
      <div class="matrix" style="grid-template-columns:135px repeat(${data.rounds.length},minmax(76px,1fr))">
        <div></div>
        ${data.rounds.map((r) => html`<button aria-pressed=${r === round} @click=${() => pick(r, name)}>R${r.number}</button>`)}
        ${names.map(
          (n) =>
            html`<b class="label">${n}</b>${data.rounds.map((r) => {
                const cell = overall(entries(r).filter((c) => c.name === n));
                return html`<button
                  class="cell ${tone(cell?.status)}"
                  aria-label=${n + ' R' + r.number + ' ' + (cell?.status || 'Unknown')}
                  aria-pressed=${r === round && n === name}
                  @click=${() => pick(r, n)}
                >
                  ${cell?.status || '—'}
                </button>`;
              })}`,
        )}
      </div>
    </div>
    ${bar(ctx)} ${cellDetails(checks, select, round, pick)}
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
  if (ctx.focus && selected === 'Files') return body;
  return html`${d.problem ? html`<p role="status" class="advice">${d.problem}</p>` : null}${title(d.title, d.repo + ' · ' + d.phase, html`<div class="line">${tag(d.goal, 'advice', 'flag')}<b>${d.next}</b></div>`)}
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
        >${link('Return to live', () => select({ round: null, finding: null, chapter: null, trace: null }))}
      </div>`
    : null;
}
