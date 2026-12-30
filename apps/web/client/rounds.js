import { html, svg } from 'lit';
import { icon, tag, link, note, tabs, bad, tone } from './ui.js';
function series(rounds, key) {
  const values = rounds.map((r) => r[key]);
  const scale = Math.max(1, ...values.map((v) => v || 0));
  return values.map((v, i) => ({
    v,
    gap: i > 0 && (rounds[i - 1].scope !== rounds[i].scope || rounds[i - 1].number + 1 !== rounds[i].number),
    x: ((i + 0.5) * 100) / values.length,
    y: !Number.isFinite(v) ? null : 100 - (90 * v) / scale,
    rise:
      key === 'count' &&
      i > 0 &&
      rounds[i - 1].scope === rounds[i].scope &&
      rounds[i - 1].number + 1 === rounds[i].number &&
      Number.isFinite(values[i - 1]) &&
      v > values[i - 1],
  }));
}
function lines(points) {
  return points.map(({ x, y, rise }, i) => {
    const prev = points[i - 1];
    if (points[i].gap || !Number.isFinite(prev?.y) || !Number.isFinite(y)) return null;
    return svg`<line x1=${prev.x} y1=${prev.y} x2=${x} y2=${y} stroke=${rise ? 'var(--rust)' : 'var(--teal)'} stroke-width="2" vector-effect="non-scaling-stroke"/>`;
  });
}
export function spark(rounds) {
  const pts = series(rounds, 'count');
  return html`<svg
    width="107"
    height="38"
    viewBox="0 0 100 110"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    ${lines(pts)}${pts.map((p) => (Number.isFinite(p.y) ? svg`<ellipse cx=${p.x} cy=${p.y} rx="2.6" ry="7" fill=${p.rise ? 'var(--rust)' : 'var(--teal)'}/>` : null))}
  </svg>`;
}
function chart({ data, route, select, round }) {
  const duration = route.metric === 'Duration';
  const pts = series(data.rounds, duration ? 'minutes' : 'count');
  return html`<div class="spread">
      <h2>${duration ? 'Minutes per round' : 'Distinct review blockers'}</h2>
      ${tabs(['Blockers', 'Duration'], route.metric || 'Blockers', (metric) => select({ metric }), 'Metric', 'toggle')}
    </div>
    <div class="scroll">
      <div class="chart" style="min-width:${pts.length * 40}px">
        <svg viewBox="0 0 100 105" preserveAspectRatio="none" aria-hidden="true">${lines(pts)}</svg>
        ${pts.map(({ v, y, rise }, j) => {
          const r = data.rounds[j],
            chosen = r.id === round.id;
          return html`<button
            class="point"
            aria-label=${'Round ' + r.number + ' · ' + (v ?? 'unknown') + (duration ? ' minutes' : ' blockers') + (rise ? ' · increase' : '')}
            aria-pressed=${chosen}
            style="width:${100 / pts.length}%;left:${(j * 100) / pts.length}%"
            @click=${() => select({ round: r.id, finding: null })}
          >
            <span class="val" style="top:${(y ?? 40) + 4}px">${rise ? icon('up', 15) : null}${v ?? '—'}</span>
            ${!Number.isFinite(v) ? null : html`<span class="dot ${rise ? 'bad' : 'ok'}" style="top:${y + 32 - (chosen ? 7.5 : 6)}px"></span>`}<em
              >R${r.number}</em
            >
          </button>`;
        })}
      </div>
    </div>`;
}
export function bar({ data, round, select, route }) {
  const pos = data.rounds.indexOf(round);
  return html`<div class="roundhead spread">
    <div class="line">
      <h2>Round ${round.number}</h2>
      <code>${round.rev}</code
      ><span class="sub">${!Number.isFinite(round.minutes) ? 'Time unknown' : round.minutes + ' min'}</span>
    </div>
    <div class="line">
      ${route.round ? null : tag('Following live')}
      ${[-1, 1].map((d) => html`<button class="square" ?disabled=${!data.rounds[pos + d]} aria-label=${d < 0 ? 'Previous round' : 'Next round'} @click=${() => select({ round: data.rounds[pos + d].id, finding: null })}>${icon(d < 0 ? 'prev' : 'next')}</button>`)}
    </div>
  </div>`;
}
function lane(item, k, go) {
  const status = item?.status || 'Pending';
  return html`<button
    class="node judge ${tone(status)}"
    style="left:47%;top:${k ? 82 : 13}px"
    ?disabled=${!item}
    @click=${() => go(item.name)}
  >
    <span>${item?.name || 'Reviewer'}</span><small>${status === 'FAIL' ? 'Fix needed' : status}</small>
  </button>`;
}

export function verdictFor(r) {
  const required = r.checks.filter((c) => !c.historical && c.required !== false);
  const latest = [...new Map(required.map((c) => [c.name + '@' + (c.repo || ''), c])).values()];
  const failed = latest.find((c) => bad(c.status));
  const blocked = r.count > 0 || failed || r.lanes.some((l) => bad(l.status));
  const cleared =
    r.qualified !== false &&
    !r.pending &&
    r.count === 0 &&
    (r.required || []).every((name) => latest.some((c) => c.name === name)) &&
    r.lanes.every((l) => l.status === 'PASS') &&
    latest.length &&
    !r.invalidated &&
    latest.every((c) => ['PASS', 'Reused', 'Accepted exception', 'Inactive'].includes(c.status));
  const verdict = blocked ? 'Blocked' : cleared ? 'PASS' : 'Unknown';

  return { failed, blocked, cleared, verdict };
}
export function loop({ round: r, select }) {
  const { failed, blocked, cleared, verdict } = verdictFor(r);
  const go = (gate) => select({ view: 'Gates', gate, round: r.id });
  return html`<div class="loop">
    <svg class="wires" preserveAspectRatio="none" viewBox="0 0 500 188" aria-hidden="true">
      <path
        d="M88 75H196 M194 75H208Q221 75 221 58T235 41H260 M194 75H208Q221 75 221 92T235 109H260 M343 41H360Q374 41 374 58T389 75 M343 109H360Q374 109 374 92T389 75H421"
        fill="none"
        stroke="var(--rule)"
        stroke-width="1.4"
      />
      ${blocked ? svg`<path d="M438 109V141Q438 156 422 156H78Q62 156 62 141V112M54 121L62 112L70 121" stroke="var(--rust)" stroke-width="1.5" fill="none" stroke-dasharray="4 3"/>` : null}
    </svg>
    <button class="node" style="left:4%" @click=${() => select({ view: 'Activity', round: r.id })}>
      ${icon('code', 19)}Code
    </button>
    <button
      class="node ${failed ? 'bad' : ''}"
      style="left:24%"
      @click=${() => go(failed?.name || r.checks[0]?.name)}
    >
      ${icon('shield', 19)}Checks
    </button>
    ${[0, 1].map((k) => lane(r.lanes[k], k, go))}
    <button
      class="node ${tone(verdict)}"
      style="left:79%"
      @click=${() => go(failed?.name || r.lanes.find((l) => bad(l.status))?.name)}
    >
      ${icon(blocked ? 'warn' : 'logo', 19)}${verdict}
    </button>
    <span class="looplabel ${tone(verdict)}"
      >${r.invalidated ? 'Superseded proof' : blocked ? 'Repair and recheck' : cleared ? 'Review cleared' : 'Evidence incomplete'}</span
    >
  </div>`;
}
function report({ data, round, select }, item) {
  if (!item) return note('No matching retained finding in this round.');
  return html`<section class="detail panel">
    <div class="spread">
      <h2>${item.title}</h2>
      ${tag(item.state, tone(item.state))}
    </div>
    <div class="trail">
      ${data.rounds.map((r) => {
        const f = item.key && r.findings.find((x) => x.key === item.key && r.scope === round.scope);
        return f
          ? html`<button aria-pressed=${r === round} @click=${() => select({ round: r.id, finding: f.id })}>
              R${r.number} · ${f.state}
            </button>`
          : null;
      })}
    </div>
    ${item.reports.map((m) => html`<p><b>${m.name}</b> · ${m.text}</p>`)}
    <div class="links">
      ${item.file ? link('Read ' + (item.heading || 'evidence'), () => select({ view: 'Files', file: item.file, heading: item.heading, round: round.id, finding: item.id })) : null}
      ${link('Inspect checks', () => select({ view: 'Gates', round: round.id, finding: item.id }))}
    </div>
  </section>`;
}
export function investigation(ctx, withTrend = true) {
  const { round: r, route, select } = ctx;
  const items = r.findings.toSorted(
    (a, b) => Number(b.state === 'Reopened') - Number(a.state === 'Reopened'),
  );
  const current = route.finding ? items.find((x) => x.id === route.finding) : items[0];
  return html`<div class="block">
    ${withTrend ? chart(ctx) : null}${bar(ctx)}
    <div class="split">
      <div>
        ${loop(ctx)}
        <div class="spread">
          ${r.lanes.map((l) => note(l.name + ' · ' + (l.items?.filter((x) => x.blocking).length ?? 'unknown') + (l.items?.filter((x) => x.blocking).length === 1 ? ' blocker' : ' blockers')))}
        </div>
      </div>
      <div>
        <div class="spread">
          <h2>Findings</h2>
          ${note(!Number.isFinite(r.count) ? 'Distinct count unknown' : r.count + (r.count === 1 ? ' distinct blocker' : ' distinct blockers'))}
        </div>
        ${items.map((x) => html`<button class="finding" aria-pressed=${current === x} @click=${() => select({ finding: x.id, round: r.id })}><span class="${tone(x.state)}">${x.state}</span>${x.title}${icon('next', 13)}</button>`)}
        ${!items.length ? note(r.count === 0 ? 'Both reviews cleared.' : 'No findings available.') : null}
      </div>
    </div>
    ${current || route.finding ? report(ctx, current) : null}
  </div>`;
}
