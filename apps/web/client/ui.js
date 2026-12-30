import { html } from 'lit';
import { icons } from './icons.js';
export const icon = (name, n = 16) =>
  html`<svg
    aria-hidden="true"
    width=${n}
    height=${n}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path d=${icons[name] || icons.circle}></path>
  </svg>`;
export const tag = (text, c = 'ok', mark = 'circle') =>
  html`<span class="tag ${c}">${icon(mark, 13)}${text}</span>`;
export const note = (text) => html`<div class="quiet">${text}</div>`;
export const link = (text, fn) =>
  html`<button class="tool ok" @click=${fn}>${text} ${icon('arrow', 13)}</button>`;
export const external = (item) =>
  item.url
    ? html`<a href=${item.url} target="_blank" rel="noopener noreferrer"
        >${item.text} ${icon('arrow', 13)}</a
      >`
    : item.text;
export const bad = (status) => ['FAIL', 'Blocked', 'Blocking', 'Reopened'].includes(status);
export const tone = (s) =>
  bad(s) ? 'bad' : ['PASS', 'Verified', 'Ready', 'Permitted'].includes(s) ? 'ok' : '';
export const title = (heading, topic, body) =>
  html`<div class="hero">
    <div class="eyebrow">${topic}</div>
    <h1>${heading}</h1>
    ${body}
  </div>`;
export function tabs(options, current, choose, name, cls = 'nav') {
  return html`<nav aria-label=${name} class=${cls}>
    ${options.map((label) => html`<button aria-pressed=${current === label} @click=${() => choose(label)}>${label}</button>`)}
  </nav>`;
}
export const time = (iso) => (iso ? new Date(iso).toLocaleString() : 'unknown');
export const excerpt = (value) =>
  String(value || '')
    .replace(/^sha256:/, '')
    .slice(0, 10);
export const source = (r, name) => r.checks.concat(r.lanes).find((c) => c.name === name);
