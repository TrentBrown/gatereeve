import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/app.css', ['app.css', 'text/css']],
]);
const policy =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
async function payload(req) {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 4096) throw Error();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks));
}

function headers(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', policy);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}
async function route(req, res, api, fail) {
  const { origin, observe, prefs } = api;
  try {
    const { pathname, searchParams } = new URL(req.url, origin);
    const get = req.method === 'GET';
    if (get && assets.has(pathname)) {
      const [name, type] = assets.get(pathname);
      const bytes = await readFile(new URL('../public/' + name, import.meta.url));
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
      res.end(bytes);
      return;
    }
    let response;
    if (get && pathname === '/observe') {
      const snapshot = await observe(searchParams.get('id'));
      api.inventory = snapshot.projects;
      response = { ...snapshot, prefs: await prefs.read() };
    } else if (
      req.method === 'POST' &&
      pathname === '/preferences' &&
      req.headers.origin === origin &&
      req.headers['content-type'] === 'application/json'
    ) {
      response = await prefs.update(api.inventory, await payload(req));
    } else return fail(404);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(response));
  } catch {
    fail(400);
  }
}
export function service({ origin, identity, observe, prefs }) {
  if (!identity || !origin || new URL(origin).protocol !== 'https:' || new URL(origin).origin !== origin)
    throw Error('Private identity and origin required');
  const host = new URL(origin).host;

  const api = { origin, observe, prefs, inventory: [] };
  return createServer((req, res) => {
    const fail = (code) => {
      res.writeHead(code);
      res.end('Unavailable');
    };

    headers(res);
    // Accept the Serve identity only across the owner-only Unix socket.
    if (
      req.headers.host !== host ||
      req.headers['tailscale-user-login'] !== identity ||
      (req.headers.origin && req.headers.origin !== origin)
    )
      return fail(403);
    void route(req, res, api, fail).catch(() => fail(400));
  });
}
