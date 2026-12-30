import { html, render } from 'lit';
import { icon, note, time, link } from './ui.js';
import { sidebar } from './overview.js';
export function layout(ctx, body, root, flags) {
  const { open, focus } = ctx;
  const { drawer, toggleDrawer, replaced, error, list, loading } = flags;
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
                      toggleDrawer();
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
