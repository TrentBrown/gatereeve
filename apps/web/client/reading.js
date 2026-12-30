import { html } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { diffLines } from 'diff';
import hljs from 'highlight.js/lib/common';
import { note, link, tabs, excerpt } from './ui.js';

// Translate the flowchart subset used by workflow documents to inert text nodes.
function diagram(source) {
  if (source.length > 8192) return null;
  const edges = source
    .split(/[\n;]/)
    .flatMap((line) =>
      line.trim().match(/^[\w -]+(?:\[[^\]]+\])?\s*-->\s*[\w -]+(?:\[[^\]]+\])?$/) ? [line.split('-->')] : [],
    );
  if (!edges.length) return null;
  const graph = document.createElement('figure');
  graph.className = 'graph';
  for (const [left, right] of edges) {
    const row = document.createElement('div');
    row.textContent = left.trim() + ' → ' + right.trim();
    graph.append(row);
  }
  return graph;
}

function sanitized(body) {
  const clean = DOMPurify.sanitize(marked.parse(body), {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      'p',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'ol',
      'ul',
      'li',
      'em',
      'del',
      'strong',
      'table',
      'thead',
      'tbody',
      'tr',
      'td',
      'th',
      'pre',
      'code',
      'blockquote',
      'hr',
      'br',
      'a',
    ],
    ALLOWED_ATTR: ['class'],
    ALLOW_DATA_ATTR: false,
  });
  for (const el of clean.querySelectorAll('[class]')) {
    if (el.tagName !== 'CODE' || !/^language-[\w-]+$/.test(el.className)) el.removeAttribute('class');
  }

  return clean;
}
function markdown(body) {
  const clean = sanitized(body);
  const headings = [];
  for (const h of clean.querySelectorAll('h1,h2,h3,h4,h5,h6,tbody tr > td:first-child')) {
    h.id = 'part-' + headings.length;
    headings.push(h.textContent);
  }
  for (const code of clean.querySelectorAll('pre code')) {
    const language = code.className.replace('language-', '');
    if (language === 'mermaid') {
      const graph = diagram(code.textContent);
      if (graph) code.parentNode.before(graph);
    } else if (code.textContent.length < 16384 && hljs.getLanguage(language)) hljs.highlightElement(code);
  }
  const container = document.createElement('div');
  container.append(clean);
  return { headings, markup: container.innerHTML };
}
function compare(a, b, unified) {
  if (typeof a.body !== 'string' || typeof b.body !== 'string')
    return note('Comparison unavailable. Missing retained bytes.');
  const changes = diffLines(a.body, b.body, { timeout: 250, maxEditLength: 3000 });
  if (!changes) return note('Too many changes for an inline comparison.');
  return html`<p>${a.label} · ${excerpt(a.hash)} → ${b.label} · ${excerpt(b.hash)}</p>
    <div class="diff ${unified ? '' : 'pair'}">
      ${(unified ? [0] : [-1, 1]).map(
        (side) =>
          html`<pre>
${changes.map((c) => {
              if ((side < 0 && c.added) || (side > 0 && c.removed)) return null;
              return html`<span class=${c.added ? 'change ok' : c.removed ? 'change bad' : ''}
                >${c.added ? '+ ' : c.removed ? '− ' : ''}${c.value}</span
              >`;
            })}</pre>`,
      )}
    </div>`;
}
function matchesRound(file, round) {
  return round && (!file.rounds || file.rounds.includes(round.start));
}
function reader(ctx, file) {
  const { route, select, data } = ctx;
  if (typeof file.body !== 'string') return note('Unavailable · ' + file.hash);
  const { headings, markup } = markdown(file.body);
  const versions = data.files.filter((x) => x.name === file.name && x.id !== file.id);
  const other = versions.find((x) => x.id === route.compare);
  const jump = (j) => document.getElementById('part-' + j)?.scrollIntoView();
  const index = headings.findIndex(
    (x) => x.trim() === route.heading || x.trim().split(/[\s.:·–—]+/u)[0] === route.heading,
  );
  if (route.heading && index >= 0 && document.querySelector('article') === null)
    requestAnimationFrame(() => jump(index));
  return html`<div class="spread">
      <h2>${file.name} · ${file.label}</h2>
      ${link(ctx.focus ? 'Exit focus' : 'Focus reading', ctx.toggleFocus)}
    </div>
    ${note(file.hash)} ${file.labels?.map((label) => note(label))}
    <div class="links">
      ${versions.map((x) => link('Compare with ' + x.label, () => select({ compare: x.id })))}
    </div>
    ${
      route.compare
        ? html`${tabs(['Unified', 'Side by side'], route.diff || 'Unified', (diff) => select({ diff }), 'Comparison', 'toggle')}
          ${link('Close comparison', () => select({ compare: null }))}
          ${other ? compare(file, other, route.diff !== 'Side by side') : note('Compared revision unavailable.')}`
        : html`<div class="outline">
              ${headings.map((heading, j) => html`<button class="tool" @click=${() => jump(j)}>${heading}</button>`)}
            </div>
            ${route.heading && index < 0 ? note('Linked paragraph unavailable · ' + route.heading) : null}
            <article>${unsafeHTML(markup)}</article>`
    }
    ${file.decision ? note(file.decision) : null}
    ${matchesRound(file, ctx.round) ? html`<div class="links">${link('Review R' + ctx.round.number, () => select({ view: 'Convergence' }))} ${link('Gates', () => select({ view: 'Gates' }))}</div>` : null}`;
}
export function files(ctx) {
  const { route, select, data, focus } = ctx;
  const file = route.file ? data.files.find((f) => f.id === route.file) : data.files[0];
  return html`<div class="block ${focus ? '' : 'reading'}">
    ${
      focus
        ? null
        : html`<div>
            ${data.files.map(
              (f) =>
                html`<button
                  class="entry"
                  aria-pressed=${file === f}
                  @click=${() => select({ file: f.id, heading: null, compare: null })}
                >
                  <span>${f.name}<small>${f.label} · ${excerpt(f.hash)}</small></span>
                </button>`,
            )}
          </div>`
    }
    <section>
      ${file ? reader(ctx, file) : note('Document unavailable · ' + (route.file || 'No retained documents'))}
    </section>
  </div>`;
}
export function activity({ data, route, select }) {
  const matches = (l) => !route.round || route.round === l.round;
  const chosen = route.trace
    ? data.log.find((l) => l.id === route.trace && matches(l))
    : data.log.findLast(matches);
  return html`<div class="block">
    <h2>Activity · current run</h2>
    ${route.round ? note('Inspecting retained activity for this round') : null}
    ${data.progress?.filter(matches).map((p) => html`<div class="panel">${p.trace ? link(p.text, () => select({ trace: p.trace, round: p.round || null })) : p.text}</div>`)}
    ${
      chosen
        ? html`<div class="panel detail block">
            <h3>${chosen.title}</h3>
            ${note(chosen.at)}${chosen.result ? link('Open result', () => select({ trace: chosen.result })) : null}
            <pre>${chosen.text || 'Detail unavailable or withheld'}</pre>
            ${note('Only safe retained fields are shown.')}
          </div>`
        : note('Attempt unavailable')
    }
    <h2 class="block">Timeline</h2>
    ${data.log.map((l) => html`<button class="entry" aria-pressed=${l === chosen} @click=${() => select({ trace: l.id, round: l.round || null, finding: null })}><span>${l.title}</span><small>${l.at}</small></button>`)}
  </div>`;
}
