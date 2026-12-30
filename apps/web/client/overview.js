import { html } from 'lit';
import { icon, time, tag, note, title, link } from './ui.js';
import { spark } from './rounds.js';
export function organized(projects, prefs) {
  const order = prefs.order || [];
  return projects
    .map((p) => {
      const state = prefs.projects?.[p.id] || {};
      const archived = state.archive === true || Boolean(p.merge && state.restored !== p.merge);
      return { ...p, state, archived, rank: order.includes(p.id) ? order.indexOf(p.id) : order.length };
    })
    .sort((a, b) => a.rank - b.rank);
}
function controls(p, index, { projects, save }) {
  const act = (action, value) => save({ id: p.id, action, value });
  return html`<div class="edit line">
    ${['pin', 'hide', 'archive'].map((action, i) => {
      const isOn = [p.state.pin, p.state.hide, p.archived][i];
      return html`<button @click=${() => act(action, !isOn)}>
        ${isOn ? ['Unpin', 'Reveal', 'Restore'][i] : ['Pin', 'Hide', 'Archive'][i]}
      </button>`;
    })}
    ${[-1, 1].map((d) => html`<button aria-label=${'Move ' + p.title + (d < 0 ? ' up' : ' down')} ?disabled=${!projects[index + d]} @click=${() => act('move', d)}>${icon(d < 0 ? 'up' : 'down')}</button>`)}
  </div>`;
}
export function sidebar(ctx) {
  const { projects, route, open, edit, toggleEdit } = ctx;
  const groups = edit ? ['All projects'] : ['Pins', 'Projects', 'Archive'];
  const group = (p) =>
    edit ? 'All projects' : p.state.hide ? null : p.state.pin ? 'Pins' : p.archived ? 'Archive' : 'Projects';
  return html`<aside aria-label="Projects">
    <button class="item ${!route.id ? 'on' : ''}" @click=${() => open({})}>${icon('grid')}Overview</button>
    <div class="spread sidehead">
      <b>Projects</b><button class="tool" @click=${toggleEdit}>${edit ? 'Done' : 'Edit'}</button>
    </div>
    ${groups.map((label) => {
      const items = projects.filter((p) => group(p) === label);
      return !items.length
        ? null
        : html`${label === 'Projects' ? null : html`<div class="eyebrow sidehead">${label}</div>`}
          ${items.map(
            (p) =>
              html`<button
                  class="item proj ${p.id === route.id ? 'on' : ''}"
                  @click=${() => open({ id: p.id, ...p.state.context })}
                >
                  ${p.title}
                  <small
                    >${p.repo} · ${p.problem ? 'Unavailable' : p.archived ? 'Archived' : p.phase}</small
                  ></button
                >${edit ? controls(p, projects.indexOf(p), ctx) : null}`,
          )}`;
    })}
  </aside>`;
}
function row(p, open, attention) {
  const why = p.requests[0]?.text || p.advice[0]?.text || p.next;
  return html`<div class="projectRow">
    <button class="task" @click=${() => open({ id: p.id, ...p.state.context })}>
      <span class="sign ${attention ? 'bad' : p.advice.length ? 'advice' : 'ok'}"
        >${icon(attention ? 'flag' : 'pulse')}</span
      >
      <span><b>${p.title}</b><small>${p.repo} · ${p.phase}${p.archived ? ' · Archived' : ''}</small></span>
      <span class="taskinfo"
        >${p.problem || why}${p.requests.length > 1 ? ' +' + (p.requests.length - 1) : ''}<small
          >${p.problem ? 'Last observed' : 'Observed'} · ${time(p.time)}</small
        ></span
      >${icon('next')}
    </button>
    ${p.incomplete ? html`<div class="line advice">${p.incomplete}</div>` : null}
    ${p.requests.map((r, i) => html`<div class="line">${tag(r.blocking ? 'Blocking' : 'Action', 'bad')}${i || p.problem ? r.text : ''} ${r.url ? html`<a href=${r.url} rel="noreferrer" target="_blank">Respond on GitHub</a>` : note('Respond in the originating workflow')}</div>`)}
    ${p.advice.map((a) => html`<div class="line">${tag('Advisory', 'advice', 'pulse')}${link(a.text, () => open({ id: p.id, view: a.gate ? 'Gates' : 'Convergence', ...a }))}</div>`)}
    ${
      p.trend.length
        ? html`<button class="story" @click=${() => open({ id: p.id, view: 'Convergence' })}>
            ${spark(p.trend)}<span
              ><b>Review blockers</b><small>${p.trend.map((x) => x.count ?? '—').join(' · ')}</small></span
            >${icon('arrow')}
          </button>`
        : null
    }
  </div>`;
}
export function overview({ projects, open, problems }) {
  const needs = projects.filter(
    (p) => p.requests.length && (!p.problem || p.requests.some((r) => r.uncertain)),
  );
  const rest = projects.filter((p) => !needs.includes(p) && (!p.archived || p.problem || p.incomplete));
  const groups = [
    needs,
    rest.filter((p) => p.advice.length && !p.problem),
    rest.filter((p) => !p.advice.length || p.problem),
  ];
  const partial = problems.length || projects.some((p) => p.problem || p.incomplete);
  return html`${title(needs.length === 1 ? 'One project needs you' : needs.length ? needs.length + ' projects need you' : partial ? 'Partial coverage' : 'No pending requests', 'Overview · ' + projects.length + ' projects', note('Decisions and reviews first. Follow the evidence to respond.'))}
  ${partial ? html`<p class="bad">Incomplete observation · ${problems.join(' · ') || 'Some records are unavailable'}</p>` : null}
  ${groups.map((items, j) =>
    !items.length
      ? null
      : html`<section class="block">
          <h2>${['Needs you', 'Worth watching', 'In progress'][j]}</h2>
          ${items.map((p) => row(p, open, !j))}
        </section>`,
  )}`;
}
