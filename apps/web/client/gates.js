import { html } from 'lit';
import { tag, tone, note, link } from './ui.js';
import { bar } from './rounds.js';
function cellDetails(checks, select, round) {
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
                ${c.recheck ? link('Compare previous failure', () => select({ view: 'Activity', ...c.recheck })) : null}
                ${c.retested?.round ? link('Read passing recheck', () => select({ view: 'Activity', ...c.retested })) : null}
                ${c.source ? link('Source proof', () => select({ view: 'Activity', round: c.source, trace: c.proof })) : null}
                ${c.trace ? link('Inspect attempt', () => select({ view: 'Activity', trace: c.trace, round: round.id })) : null}
              </article>`,
          )
        : note('No evidence for this check in the selected round.')
    }
  `;
}
export function overall(entries) {
  const current = entries.filter((c) => !c.historical);
  const rows = [...new Map((current.length ? current : entries).map((c) => [c.repo, c])).values()];
  return (
    rows.find((c) => badStatus(c.status)) ||
    rows.find(
      (c) => !['PASS', 'Reused', 'Inactive', 'Accepted exception', 'Adjudicated'].includes(c.status),
    ) ||
    rows.find((c) => ['Accepted exception', 'Adjudicated'].includes(c.status)) ||
    rows.at(-1)
  );
}
function badStatus(status) {
  return ['FAIL', 'Blocked'].includes(status);
}
export function gates(ctx) {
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
